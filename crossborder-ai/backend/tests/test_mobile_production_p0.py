"""移动端生产 P0：报价预留、时区、Agent 控制和账号自服务。"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, select

from app.models.agent_task import AgentTask
from app.models.agent_work import AgentTurn
from app.models.user import User
from app.models.workspace_credit_wallet import WorkspaceCreditWallet
from app.services.personal_billing import (
    get_or_create_personal_wallet,
)
from app.services.workspaces import ensure_personal_workspace


async def _register(
    client,
    db_session,
    *,
    email: str,
    username: str,
    plan: str = "standard",
    credits: int = 1,
):
    """注册并准备固定余额，返回鉴权头、用户和本人工作区。"""

    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "password": "testpass123",
        },
    )
    assert response.status_code == 201
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    workspace = await ensure_personal_workspace(db_session, user)
    user.plan = plan
    user.credits = credits
    wallet = await get_or_create_personal_wallet(
        db_session,
        user=user,
        workspace=workspace,
    )
    wallet.plan_credits = credits
    wallet.purchased_credits = 0
    await db_session.commit()
    return (
        {"Authorization": f"Bearer {response.json()['access_token']}"},
        user,
        workspace,
        wallet,
    )


async def _count(db_session, model) -> int:
    return int(
        (
            await db_session.execute(select(func.count()).select_from(model))
        ).scalar_one()
    )


@pytest.mark.asyncio
async def test_quote_and_submission_reserve_credits_before_task_creation(
    client,
    db_session,
):
    headers, _user, workspace, wallet = await _register(
        client,
        db_session,
        email="p0-quote-sufficient@example.com",
        username="p0quoteone",
        credits=1,
    )

    quote = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-quote",
        headers=headers,
    )
    assert quote.status_code == 200
    assert quote.json()["estimated_credits"] == 1
    assert quote.json()["available_credits"] == 1
    assert quote.json()["can_execute"] is True

    first = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "p0-reserve-first"},
        json={"input_type": "text", "text": "帮我整理今天的订单"},
    )
    assert first.status_code == 202
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key
                == f"mobile:{first.json()['agent_turn_id']}"
            )
        )
    ).scalar_one()
    await db_session.refresh(wallet)
    assert task.reserved_credits == 1
    assert wallet.reserved_credits == 1

    blocked_quote = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-quote",
        headers=headers,
    )
    assert blocked_quote.status_code == 200
    assert blocked_quote.json()["available_credits"] == 0
    assert blocked_quote.json()["reserved_credits"] == 1
    assert blocked_quote.json()["can_execute"] is False

    second = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "p0-reserve-second"},
        json={"input_type": "text", "text": "第二条不能创建"},
    )
    assert second.status_code == 402
    assert await _count(db_session, AgentTurn) == 1
    assert await _count(db_session, AgentTask) == 1


@pytest.mark.asyncio
async def test_zero_balance_submission_is_rejected_without_model_execution(
    client,
    db_session,
):
    headers, _user, workspace, _wallet = await _register(
        client,
        db_session,
        email="p0-quote-zero@example.com",
        username="p0zero",
        credits=0,
    )

    quote = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-quote",
        headers=headers,
    )
    assert quote.status_code == 200
    assert quote.json()["can_execute"] is False
    assert quote.json()["blocking_code"] == "insufficient_credits"

    submitted = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "p0-zero-submit"},
        json={"input_type": "text", "text": "余额为零不应创建任务"},
    )
    assert submitted.status_code == 402
    assert await _count(db_session, AgentTurn) == 0
    assert await _count(db_session, AgentTask) == 0


@pytest.mark.asyncio
async def test_cancel_releases_reservation_and_retry_reuses_conversation(
    client,
    db_session,
):
    headers, _user, workspace, wallet = await _register(
        client,
        db_session,
        email="p0-agent-control@example.com",
        username="p0control",
        credits=2,
    )
    created = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "p0-control-first"},
        json={"input_type": "text", "text": "可以取消的任务"},
    )
    assert created.status_code == 202
    turn_id = created.json()["agent_turn_id"]
    conversation_id = created.json()["conversation_id"]

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns/{turn_id}",
        headers=headers,
    )
    assert detail.status_code == 200
    assert detail.json()["task_id"]
    assert detail.json()["can_cancel"] is True

    cancelled = await client.post(
        (
            f"/api/mobile/v1/workspaces/{workspace.id}"
            f"/agent-turns/{turn_id}/cancel"
        ),
        headers=headers,
    )
    assert cancelled.status_code == 200
    assert cancelled.json()["status"] == "cancelled"
    await db_session.refresh(wallet)
    assert wallet.reserved_credits == 0
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key == f"mobile:{turn_id}"
            )
        )
    ).scalar_one()
    await db_session.refresh(task)
    assert task.status == "cancelled"
    assert task.reserved_credits == 0

    retried = await client.post(
        (
            f"/api/mobile/v1/workspaces/{workspace.id}"
            f"/agent-turns/{turn_id}/retry"
        ),
        headers={**headers, "Idempotency-Key": "p0-control-retry"},
    )
    assert retried.status_code == 202
    retried_payload = retried.json()
    assert retried_payload["agent_turn_id"] != turn_id
    assert retried_payload["conversation_id"] == conversation_id
    assert await _count(db_session, AgentTask) == 2

    repeated = await client.post(
        (
            f"/api/mobile/v1/workspaces/{workspace.id}"
            f"/agent-turns/{turn_id}/retry"
        ),
        headers={**headers, "Idempotency-Key": "p0-control-retry"},
    )
    assert repeated.status_code == 202
    assert (
        repeated.json()["agent_turn_id"]
        == retried_payload["agent_turn_id"]
    )
    assert await _count(db_session, AgentTask) == 2


@pytest.mark.asyncio
async def test_workspace_timezone_overrides_device_timezone(
    client,
    db_session,
):
    headers, _user, workspace, _wallet = await _register(
        client,
        db_session,
        email="p0-timezone@example.com",
        username="p0timezone",
        credits=1,
    )
    workspace.settings_json = json.dumps(
        {"timezone": "America/New_York"},
        ensure_ascii=False,
    )
    await db_session.commit()
    before = datetime.now(ZoneInfo("America/New_York")).date()

    timeline = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/timeline",
        headers=headers,
        params={"timezone": "Asia/Shanghai"},
    )
    plan = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/daily-plan",
        headers=headers,
        params={"timezone": "Asia/Shanghai"},
    )
    after = datetime.now(ZoneInfo("America/New_York")).date()

    assert timeline.status_code == 200
    assert plan.status_code == 200
    assert timeline.json()["timezone"] == "America/New_York"
    assert plan.json()["timezone"] == "America/New_York"
    assert timeline.json()["business_date"] in {
        before.isoformat(),
        after.isoformat(),
    }
    assert plan.json()["business_date"] in {
        before.isoformat(),
        after.isoformat(),
    }


@pytest.mark.asyncio
async def test_password_reset_is_generic_one_time_and_changes_login(
    client,
    db_session,
):
    email = "p0-password-reset@example.com"
    await _register(
        client,
        db_session,
        email=email,
        username="p0reset",
        credits=1,
    )
    requested = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": email},
    )
    assert requested.status_code == 200
    assert "如果账号存在" in requested.json()["message"]
    token = requested.json()["reset_token"]
    assert token

    confirmed = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": token, "new_password": "newpass12345"},
    )
    assert confirmed.status_code == 204

    reused = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={"token": token, "new_password": "anotherpass123"},
    )
    assert reused.status_code == 400

    old_login = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "testpass123"},
    )
    assert old_login.status_code == 401
    new_login = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": "newpass12345"},
    )
    assert new_login.status_code == 200


@pytest.mark.asyncio
async def test_mobile_app_config_exposes_update_policy(client):
    response = await client.get("/api/mobile/v1/app-config")
    assert response.status_code == 200
    payload = response.json()
    assert payload["minimum_version"]
    assert payload["recommended_version"]
    assert payload["download_url"]
    assert "force_update_below" in payload
