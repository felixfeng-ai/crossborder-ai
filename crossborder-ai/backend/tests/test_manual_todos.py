"""手动待办 API、时区、今日计划合并与权限边界测试。"""

from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

from app.models.agent_work import WorkItem
from app.models.user import User


async def _workspace_id(client, headers) -> str:
    response = await client.get("/api/mobile/v1/bootstrap", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["workspaces"][0]["id"]


async def _create_todo(
    client,
    headers,
    workspace_id: str,
    *,
    title: str,
    due_date,
    due_time: str | None = None,
    priority: str = "normal",
    key: str | None = None,
):
    return await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos",
        headers={
            **headers,
            "Idempotency-Key": key or str(uuid4()),
        },
        json={
            "title": title,
            "notes": "这是用户自己记录的工作。",
            "due_date": due_date.isoformat() if due_date else None,
            "due_time": due_time,
            "priority": priority,
        },
    )


@pytest.mark.asyncio
async def test_manual_todo_create_is_idempotent_and_uses_workspace_timezone(
    client,
    db_session,
    auth_headers,
):
    workspace_id = await _workspace_id(client, auth_headers)
    due_date = datetime.now(ZoneInfo("Asia/Shanghai")).date() + timedelta(days=3)
    key = "manual-todo-create-1"

    created = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        title="跟进工厂打样",
        due_date=due_date,
        due_time="09:30",
        priority="attention",
        key=key,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    expected_utc = datetime(
        due_date.year,
        due_date.month,
        due_date.day,
        9,
        30,
        tzinfo=ZoneInfo("Asia/Shanghai"),
    ).astimezone(timezone.utc)
    assert datetime.fromisoformat(body["due_at"]).astimezone(timezone.utc) == expected_utc
    assert body["due_date"] == due_date.isoformat()
    assert body["due_time"] == "09:30"
    assert body["due_precision"] == "datetime"
    assert body["status"] == "waiting_user"
    assert body["priority"] == "attention"
    assert body["analysis"]["status"] == "not_requested"

    repeated = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        title="跟进工厂打样",
        due_date=due_date,
        due_time="09:30",
        priority="attention",
        key=key,
    )
    assert repeated.status_code == 201
    assert repeated.json()["id"] == body["id"]

    rows = (
        await db_session.execute(
            select(WorkItem).where(WorkItem.id == UUID(body["work_item_id"]))
        )
    ).scalars().all()
    assert len(rows) == 1
    assert rows[0].source == "manual"
    assert rows[0].kind == "manual_todo"
    assert rows[0].requires_action == "none"


@pytest.mark.asyncio
async def test_manual_todo_appears_only_on_due_day_and_overdue(
    client,
    auth_headers,
):
    workspace_id = await _workspace_id(client, auth_headers)
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    future = today + timedelta(days=5)
    yesterday = today - timedelta(days=1)

    future_created = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        title="下周确认报价",
        due_date=future,
    )
    overdue_created = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        title="昨天的物流跟进",
        due_date=yesterday,
    )
    assert future_created.status_code == 201
    assert overdue_created.status_code == 201

    today_plan = await client.get(
        f"/api/mobile/v1/workspaces/{workspace_id}/daily-plan",
        params={"date": today.isoformat()},
        headers=auth_headers,
    )
    assert today_plan.status_code == 200, today_plan.text
    today_ids = {item["id"] for item in today_plan.json()["manual_items"]}
    assert overdue_created.json()["id"] in today_ids
    assert future_created.json()["id"] not in today_ids
    overdue_item = next(
        item
        for item in today_plan.json()["manual_items"]
        if item["id"] == overdue_created.json()["id"]
    )
    assert overdue_item["is_overdue"] is True
    assert today_plan.json()["manual_overdue_count"] == 1

    future_plan = await client.get(
        f"/api/mobile/v1/workspaces/{workspace_id}/daily-plan",
        params={"date": future.isoformat()},
        headers=auth_headers,
    )
    assert future_plan.status_code == 200
    assert future_created.json()["id"] in {
        item["id"] for item in future_plan.json()["manual_items"]
    }


@pytest.mark.asyncio
async def test_manual_todo_added_after_morning_snapshot_appears_immediately(
    client,
    auth_headers,
):
    workspace_id = await _workspace_id(client, auth_headers)
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()

    first_plan = await client.get(
        f"/api/mobile/v1/workspaces/{workspace_id}/daily-plan",
        params={"date": today.isoformat()},
        headers=auth_headers,
    )
    assert first_plan.status_code == 200
    created = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        title="今天下午确认物流",
        due_date=today,
        due_time="15:00",
    )
    assert created.status_code == 201

    refreshed = await client.get(
        f"/api/mobile/v1/workspaces/{workspace_id}/daily-plan",
        params={"date": today.isoformat()},
        headers=auth_headers,
    )
    assert refreshed.status_code == 200
    assert created.json()["id"] in {
        item["id"] for item in refreshed.json()["manual_items"]
    }
    timeline = await client.get(
        f"/api/mobile/v1/workspaces/{workspace_id}/timeline",
        params={"date": today.isoformat()},
        headers=auth_headers,
    )
    assert timeline.status_code == 200
    assert created.json()["id"] not in {
        item["id"] for item in timeline.json()["items"]
    }


@pytest.mark.asyncio
async def test_manual_todo_lifecycle_uses_versions_without_charging_credits(
    client,
    db_session,
    auth_headers,
):
    workspace_id = await _workspace_id(client, auth_headers)
    user = (
        await db_session.execute(
            select(User).where(User.email == "test@example.com")
        )
    ).scalar_one()
    initial_credits = user.credits
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    created = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        title="检查库存",
        due_date=today,
    )
    assert created.status_code == 201
    item = created.json()

    updated = await client.patch(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos/{item['id']}",
        headers=auth_headers,
        json={
            "title": "检查低库存 SKU",
            "priority": "urgent",
            "expected_version": item["version"],
        },
    )
    assert updated.status_code == 200, updated.text
    item = updated.json()
    assert item["title"] == "检查低库存 SKU"
    assert item["version"] == 2

    completed = await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos/{item['id']}/complete",
        headers=auth_headers,
        json={"expected_version": item["version"]},
    )
    assert completed.status_code == 200
    item = completed.json()
    assert item["status"] == "succeeded"
    assert item["completed_at"] is not None

    reopened = await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos/{item['id']}/reopen",
        headers=auth_headers,
        json={"expected_version": item["version"]},
    )
    assert reopened.status_code == 200
    item = reopened.json()
    assert item["status"] == "waiting_user"
    assert item["completed_at"] is None

    rescheduled = await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos/{item['id']}/reschedule",
        headers=auth_headers,
        json={
            "due_date": (today + timedelta(days=2)).isoformat(),
            "expected_version": item["version"],
            "reason": "等待供应商回复",
        },
    )
    assert rescheduled.status_code == 200
    item = rescheduled.json()
    assert item["due_date"] == (today + timedelta(days=2)).isoformat()

    stale = await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos/{item['id']}/complete",
        headers=auth_headers,
        json={"expected_version": 1},
    )
    assert stale.status_code == 409

    deleted = await client.delete(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos/{item['id']}",
        params={"expected_version": item["version"]},
        headers=auth_headers,
    )
    assert deleted.status_code == 204
    await db_session.refresh(user)
    assert user.credits == initial_credits


@pytest.mark.asyncio
async def test_manual_todo_is_scoped_to_workspace_and_owner(
    client,
    auth_headers,
):
    workspace_id = await _workspace_id(client, auth_headers)
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    created = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        title="只属于当前用户",
        due_date=today,
    )
    assert created.status_code == 201

    register = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "other-manual@example.com",
            "username": "other-manual",
            "password": "testpass123",
        },
    )
    assert register.status_code == 201
    other_headers = {
        "Authorization": f"Bearer {register.json()['access_token']}"
    }
    hidden = await client.get(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos",
        headers=other_headers,
    )
    assert hidden.status_code == 404
