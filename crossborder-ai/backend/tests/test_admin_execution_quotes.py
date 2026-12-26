"""管理员报价审计、异常发现与脱敏详情测试。"""

import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select

from app.models.credit_transaction import CreditTransaction
from app.models.execution_quote import ExecutionQuote
from app.models.image_generation_task import ImageGenerationTask
from app.models.user import User
from app.models.video_generation_task import VideoGenerationTask
from app.services.execution_quote_service import (
    confirm_execution_quote,
    consume_execution_quote,
    issue_execution_quote,
)
from app.services.plan_service import activate_paid_plan
from app.services.workspaces import ensure_personal_workspace


async def _register(client: AsyncClient, email: str) -> dict[str, str]:
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@")[0],
            "password": "testpass123",
        },
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


@pytest.mark.asyncio
async def test_admin_execution_quote_audit_detects_and_redacts_anomalies(
    client: AsyncClient,
    db_session,
):
    admin_headers = await _register(client, "admin@veyaship.com")
    await _register(client, "quote-audit-user@example.com")
    user = (
        await db_session.execute(
            select(User).where(User.email == "quote-audit-user@example.com")
        )
    ).scalar_one()
    await activate_paid_plan(
        db_session,
        user,
        "professional",
        source="test_activation",
    )
    workspace = await ensure_personal_workspace(db_session, user)

    image_task_id = uuid.uuid4()
    image_quote = await issue_execution_quote(
        db_session,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_image",
        parameters={
            "mode": "free_creation",
            "quality_tier": "fast",
            "num_outputs": 1,
            "reference_asset_ids": [],
        },
    )
    await confirm_execution_quote(
        db_session,
        quote_id=image_quote.id,
        user=user,
        workspace_id=workspace.id,
    )
    await consume_execution_quote(
        db_session,
        quote_id=image_quote.id,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_image",
        parameters={
            "mode": "free_creation",
            "quality_tier": "fast",
            "num_outputs": 1,
            "reference_asset_ids": [],
        },
        reference_type="image_generation_task",
        reference_id=str(image_task_id),
    )
    image_task = ImageGenerationTask(
        id=image_task_id,
        user_id=user.id,
        workspace_id=workspace.id,
        prompt="clean product image",
        mode="free_creation",
        quality_tier="fast",
        status="completed",
        credits_cost=image_quote.total_credits,
        credits_charged=image_quote.total_credits,
        execution_quote_id=image_quote.id,
    )
    db_session.add(image_task)
    await user.deduct_credits(
        db_session,
        image_quote.total_credits,
        feature="ai_image",
        reference_type="image_task",
        reference_id=str(image_task_id),
        quote_id=image_quote.id,
        description="测试图片结算",
    )

    video_task_id = uuid.uuid4()
    video_quote = await issue_execution_quote(
        db_session,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_direct_video",
        target_id="source-asset",
        parameters={
            "quality_tier": "draft",
            "duration": 4,
            "api_key": "must-not-leak",
        },
    )
    await confirm_execution_quote(
        db_session,
        quote_id=video_quote.id,
        user=user,
        workspace_id=workspace.id,
    )
    await consume_execution_quote(
        db_session,
        quote_id=video_quote.id,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_direct_video",
        target_id="source-asset",
        parameters={
            "quality_tier": "draft",
            "duration": 4,
            "api_key": "must-not-leak",
        },
        reference_type="video_generation_task",
        reference_id=str(video_task_id),
    )
    video_task = VideoGenerationTask(
        id=video_task_id,
        user_id=user.id,
        workspace_id=workspace.id,
        provider="minimax",
        model="MiniMax-H3-Lite",
        resolution="480P",
        duration=4,
        ratio="9:16",
        prompt="failed product video",
        status="failed",
        credits_cost=video_quote.total_credits,
        credits_charged=video_quote.total_credits,
        credits_refunded=0,
        execution_quote_id=video_quote.id,
    )
    db_session.add(video_task)
    await user.deduct_credits(
        db_session,
        video_quote.total_credits,
        feature="ai_video",
        reference_type="video_task",
        reference_id=str(video_task_id),
        quote_id=video_quote.id,
        description="测试失败未退款",
    )

    credits_before_unlinked = int(user.credits)
    await user.deduct_credits(
        db_session,
        3,
        feature="ai_image",
        reference_type="image_task",
        reference_id=str(uuid.uuid4()),
        description="历史无报价扣款测试",
    )
    unlinked_transaction = (
        await db_session.execute(
            select(CreditTransaction).where(
                CreditTransaction.description == "历史无报价扣款测试"
            )
        )
    ).scalar_one()

    expired_quote = await issue_execution_quote(
        db_session,
        user=user,
        workspace_id=workspace.id,
        capability="agent.run",
        target_id="agent-confirm",
        parameters={"instruction": "分析今日待办"},
    )
    await confirm_execution_quote(
        db_session,
        quote_id=expired_quote.id,
        user=user,
        workspace_id=workspace.id,
    )
    expired_quote.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await db_session.commit()

    denied = await client.get(
        "/api/v1/admin/execution-quotes",
        headers={"Authorization": "Bearer invalid"},
    )
    assert denied.status_code == 401

    listing = await client.get(
        "/api/v1/admin/execution-quotes",
        headers=admin_headers,
    )
    assert listing.status_code == 200, listing.text
    payload = listing.json()
    assert payload["summary"]["total"] >= 3
    assert payload["summary"]["anomaly_quote_count"] >= 2
    assert payload["unlinked_summary"]["count"] >= 1
    assert payload["unlinked_summary"]["deducted_credits"] >= 3
    unlinked_item = next(
        item
        for item in payload["unlinked_deductions"]
        if item["id"] == str(unlinked_transaction.id)
    )
    assert unlinked_item["refunded"] is False

    by_id = {item["id"]: item for item in payload["items"]}
    assert by_id[str(image_quote.id)]["anomalies"] == []
    failed_codes = {
        finding["code"]
        for finding in by_id[str(video_quote.id)]["anomalies"]
    }
    assert "failed_without_refund" in failed_codes
    expired_codes = {
        finding["code"]
        for finding in by_id[str(expired_quote.id)]["anomalies"]
    }
    assert "confirmed_not_consumed" in expired_codes

    filtered = await client.get(
        "/api/v1/admin/execution-quotes",
        params={"anomaly": "failed_without_refund"},
        headers=admin_headers,
    )
    assert filtered.status_code == 200
    assert [item["id"] for item in filtered.json()["items"]] == [str(video_quote.id)]

    detail = await client.get(
        f"/api/v1/admin/execution-quotes/{video_quote.id}",
        headers=admin_headers,
    )
    assert detail.status_code == 200, detail.text
    detail_payload = detail.json()
    assert detail_payload["quote"]["parameters"]["api_key"] == "[已脱敏]"
    assert detail_payload["references"][0]["status"] == "failed"
    assert detail_payload["transactions"][0]["delta"] < 0

    ledger_rows = (
        await db_session.execute(
            select(CreditTransaction).where(
                CreditTransaction.quote_id == video_quote.id
            )
        )
    ).scalars().all()
    assert len(ledger_rows) == 1
    stored_quote = await db_session.get(ExecutionQuote, video_quote.id)
    assert stored_quote is not None
    assert stored_quote.status == "consumed"

    refunded = await client.post(
        (
            "/api/v1/admin/execution-quotes/unlinked-transactions/"
            f"{unlinked_transaction.id}/refund"
        ),
        json={"note": "历史无报价扣款补偿测试"},
        headers=admin_headers,
    )
    assert refunded.status_code == 200, refunded.text
    refund_payload = refunded.json()
    assert refund_payload["refunded"] is True
    assert refund_payload["already_refunded"] is False
    assert refund_payload["amount"] == 3
    await db_session.refresh(user)
    assert int(user.credits) == credits_before_unlinked

    repeated = await client.post(
        (
            "/api/v1/admin/execution-quotes/unlinked-transactions/"
            f"{unlinked_transaction.id}/refund"
        ),
        json={"note": "重复请求"},
        headers=admin_headers,
    )
    assert repeated.status_code == 200, repeated.text
    assert repeated.json()["already_refunded"] is True
    refund_count = await db_session.scalar(
        select(func.count(CreditTransaction.id)).where(
            CreditTransaction.feature == "quote_unlinked_refund",
            CreditTransaction.reference_id == str(unlinked_transaction.id),
        )
    )
    assert refund_count == 1
