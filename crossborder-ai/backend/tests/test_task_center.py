"""统一任务中心聚合契约测试。"""

import json
from datetime import datetime, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models.agent_task import AgentTask
from app.models.batch_job import BatchJob
from app.models.compliance import ComplianceReport
from app.models.image_generation_task import ImageGenerationTask
from app.models.listing_draft import ListingDraft
from app.models.marketing_video import MarketingVideoProject
from app.models.product import Product
from app.models.publication import Publication
from app.models.user import User
from app.models.video_generation_task import VideoGenerationTask
from app.models.workspace import Workspace
from app.services.work_items import create_work_item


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


@pytest.mark.asyncio
async def test_task_center_aggregates_sources_filters_workspace_and_retry_safety(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        "task-center@example.com",
    )
    product = Product(
        user_id=user.id,
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        url="https://example.com/task-center-product",
        title="任务中心保温杯",
        main_image_url="/api/v1/images/assets/cover/file",
    )
    db_session.add(product)
    await db_session.flush()
    listing = ListingDraft(
        user_id=user.id,
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        product_id=product.id,
        platform="amazon",
        language="en",
        tone="professional",
        status="ready",
        title="Task Center Listing",
        description="Task center",
        bullet_points="[]",
        content_hash="a" * 64,
        compliance_status="pass",
        compliance_violations="[]",
        version=1,
    )
    db_session.add(listing)
    await db_session.flush()
    db_session.add_all(
        [
            AgentTask(
                user_id=user.id,
                workspace_id=workspace.id,
                task_type="agent_run",
                status="failed",
                input=json.dumps(
                    {
                        "instruction": "检查当前商品",
                        "page_context": {"product_id": str(product.id)},
                    },
                    ensure_ascii=False,
                ),
                error="模型连接超时",
                cost=1,
            ),
            ImageGenerationTask(
                user_id=user.id,
                workspace_id=workspace.id,
                prompt="生成商品主图",
                status="failed",
                error="图片服务超时",
            ),
            VideoGenerationTask(
                user_id=user.id,
                workspace_id=workspace.id,
                model="MiniMax-H3-Lite",
                resolution="480P",
                duration=4,
                prompt="生成商品视频",
                status="failed",
                error="视频服务超时",
            ),
            MarketingVideoProject(
                user_id=user.id,
                workspace_id=workspace.id,
                title="营销成片任务",
                product_name="任务中心保温杯",
                idea="展示冬季通勤场景",
                platform="tiktok",
                duration=15,
                template_id="clean_product",
                model="MiniMax-H3-Lite",
                resolution="480P",
                status="failed",
                brief_json="{}",
                error="镜头渲染失败",
            ),
            BatchJob(
                user_id=user.id,
                workspace_id=workspace.id,
                title="批量任务行 1",
                status="failed",
                error="CSV 价格格式无效",
                product_id=product.id,
            ),
            Publication(
                user_id=user.id,
                workspace_id=workspace.id,
                listing_id=listing.id,
                platform="shopify",
                idempotency_key="task-center-publication",
                status="failed",
                error="店铺授权失效",
            ),
            ComplianceReport(
                workspace_id=workspace.id,
                created_by_user_id=user.id,
                subject_type="listing",
                subject_id=listing.id,
                subject_version=1,
                product_id=product.id,
                title="Listing 合规报告",
                status="blocked",
                risk_level="high",
                ruleset_version="test-1",
                policy_sources_json="[]",
                coverage_json="{}",
                evidence_json="{}",
                summary_json="{}",
                input_hash="b" * 64,
                finding_count=1,
                blocking_count=1,
                is_current=True,
            ),
        ]
    )
    await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=user.id,
        kind="product_launch",
        source="agent",
        title="完成商品上架",
        source_type="product",
        source_id=str(product.id),
    )
    await db_session.commit()

    response = await client.get("/api/v1/task-center", headers=headers)
    assert response.status_code == 200
    body = response.json()
    assert body["total"] >= 8
    source_types = {item["source_type"] for item in body["items"]}
    assert {
        "agent",
        "image",
        "video",
        "marketing_video",
        "batch",
        "listing",
        "compliance",
        "publication",
        "product_launch",
    } <= source_types
    assert body["summary"]["failed"] >= 5
    assert body["partial_errors"] == []

    filtered = await client.get(
        "/api/v1/task-center",
        headers=headers,
        params={"source_type": "image", "status": "failed"},
    )
    assert filtered.status_code == 200
    assert filtered.json()["total"] == 1
    assert filtered.json()["items"][0]["source_type"] == "image"

    by_product = await client.get(
        "/api/v1/task-center",
        headers=headers,
        params={"product_id": str(product.id)},
    )
    assert by_product.status_code == 200
    assert any(
        item["product_id"] == str(product.id)
        for item in by_product.json()["items"]
    )

    image_task_id = next(
        item["id"]
        for item in body["items"]
        if item["source_type"] == "image"
    )
    blocked_retry = await client.post(
        f"/api/v1/task-center/image/{image_task_id}/retry",
        headers=headers,
    )
    assert blocked_retry.status_code == 409

    outsider_headers, _outsider, _elsewhere = await _register(
        client,
        db_session,
        "task-center-outsider@example.com",
    )
    hidden = await client.get(
        "/api/v1/task-center",
        headers=outsider_headers,
    )
    assert hidden.status_code == 200
    assert hidden.json()["total"] == 0
