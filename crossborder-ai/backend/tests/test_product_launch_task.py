"""商品上架可恢复任务闭环测试。"""

import json
from uuid import UUID, uuid4

import pytest
from sqlalchemy import select

from app.models.agent_work import WorkItem, WorkItemEvent
from app.models.listing_draft import ListingDraft
from app.models.product import Product
from app.models.user import User
from app.models.workspace import Workspace
from app.services.product_launch_service import (
    sync_product_launch_after_agent_task,
)


async def _register(client, db_session, email: str):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@", 1)[0],
            "password": "testpass123",
        },
    )
    assert response.status_code == 201
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    workspace = (
        await db_session.execute(
            select(Workspace).where(
                Workspace.owner_user_id == user.id,
                Workspace.type == "personal",
            )
        )
    ).scalar_one()
    return (
        {"Authorization": f"Bearer {response.json()['access_token']}"},
        user,
        workspace,
    )


async def _create_manual_product(client, headers: dict[str, str]) -> dict:
    response = await client.post(
        "/api/v1/products/manual",
        headers=headers,
        json={
            "title": "可恢复任务保温杯",
            "description": "用于验证商品上架任务持久化。",
            # 上传接口返回站内相对地址，任务必须把它识别为有效商品图。
            "main_image_url": "/api/v1/images/assets/example/file",
            "price": 39.0,
            "origin_type": "own",
            "url": "https://example.com/own/recoverable-cup",
            "sku": "CUP-001",
            "stock_quantity": 10,
        },
    )
    assert response.status_code == 201
    return response.json()["product"]


@pytest.mark.asyncio
async def test_manual_product_creates_single_recoverable_launch_task(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        "launch-task-create@example.com",
    )
    product = await _create_manual_product(client, headers)
    product_id = product["id"]

    items = (
        await db_session.execute(
            select(WorkItem).where(
                WorkItem.workspace_id == workspace.id,
                WorkItem.kind == "product_launch",
                WorkItem.source_type == "product",
                WorkItem.source_id == product_id,
            )
        )
    ).scalars().all()
    assert len(items) == 1
    task = items[0]
    assert task.status == "waiting_user"
    assert task.current_step == "生成首条平台 Listing"
    snapshot = json.loads(task.result_json or "{}")
    assert snapshot["product_id"] == product_id
    assert snapshot["next_action"]["id"] == "listing.create"
    assert snapshot["next_action"]["estimated_credits"] == 1
    assert snapshot["completion_percent"] == 25
    assert task.result_json
    initial_version = task.version

    first = await client.get(
        f"/api/v1/products/{product_id}/journey",
        headers=headers,
    )
    second = await client.get(
        f"/api/v1/products/{product_id}/journey",
        headers=headers,
    )
    assert first.status_code == 200
    assert second.status_code == 200
    assert first.json()["launch_task"]["id"] == str(task.id)
    assert second.json()["launch_task"]["id"] == str(task.id)
    await db_session.refresh(task)
    assert task.version == initial_version

    count = len(
        (
            await db_session.execute(
                select(WorkItem).where(
                    WorkItem.workspace_id == workspace.id,
                    WorkItem.kind == "product_launch",
                    WorkItem.source_id == product_id,
                )
            )
        ).scalars().all()
    )
    assert count == 1
    assert task.workspace_id == workspace.id
    assert task.source_id == product_id
    assert user.id is not None


@pytest.mark.asyncio
async def test_launch_task_snapshot_updates_when_listing_progress_changes(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        "launch-task-update@example.com",
    )
    product_data = await _create_manual_product(client, headers)
    product = await db_session.get(Product, UUID(product_data["id"]))
    assert product is not None
    task = (
        await db_session.execute(
            select(WorkItem).where(
                WorkItem.workspace_id == workspace.id,
                WorkItem.kind == "product_launch",
                WorkItem.source_id == str(product.id),
            )
        )
    ).scalar_one()
    original_version = task.version

    db_session.add(
        ListingDraft(
            user_id=user.id,
            workspace_id=workspace.id,
            created_by_user_id=user.id,
            product_id=product.id,
            platform="amazon",
            language="en",
            tone="professional",
            status="ready",
            title="Recoverable Launch Cup",
            description="Listing created after the launch task.",
            bullet_points="[]",
            content_hash="c" * 64,
            compliance_status="pass",
            compliance_violations="[]",
            version=1,
        )
    )
    await db_session.commit()

    response = await client.get(
        f"/api/v1/products/{product.id}/journey",
        headers=headers,
    )
    assert response.status_code == 200
    await db_session.refresh(task)
    snapshot = json.loads(task.result_json or "{}")
    assert task.version > original_version
    assert snapshot["next_action"]["id"] in {
        "compliance.ip_screen",
        "compliance.recheck",
    }
    event_types = (
        await db_session.execute(
            select(WorkItemEvent.event_type).where(
                WorkItemEvent.work_item_id == task.id
            )
        )
    ).scalars().all()
    assert "product_launch.updated" in event_types


@pytest.mark.asyncio
async def test_agent_task_result_is_written_back_to_launch_task(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        "launch-task-agent-sync@example.com",
    )
    product_data = await _create_manual_product(client, headers)
    agent_task_id = uuid4()

    updated = await sync_product_launch_after_agent_task(
        db_session,
        workspace_id=workspace.id,
        user_id=user.id,
        agent_task_id=agent_task_id,
        status="succeeded",
        summary="已完成当前商品的 Listing 检查",
        error=None,
        page_context={"product_id": product_data["id"]},
        task_result={
            "summary": "已完成当前商品的 Listing 检查",
            "steps": [{"action": "get_listing", "status": "success"}],
        },
    )
    await db_session.commit()
    assert len(updated) == 1
    task = updated[0]
    snapshot = json.loads(task.result_json or "{}")
    assert snapshot["last_agent_task"]["task_id"] == str(agent_task_id)
    assert snapshot["last_agent_task"]["status"] == "succeeded"
    assert snapshot["last_agent_task"]["summary"] == "已完成当前商品的 Listing 检查"
    assert task.source_id == product_data["id"]
