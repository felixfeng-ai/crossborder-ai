"""统一合规报告：聚合、幂等、复检、人工复核与工作区隔离。"""

import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.models.listing_draft import ListingDraft
from app.models.compliance import ComplianceReport
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_copy import MarketingCopyAsset
from app.models.product import Product
from app.models.user import User
from app.models.workspace import Workspace
from app.services.compliance_service import recheck_due_compliance_reports
from app.services.ai.agent_orchestrator import AgentOrchestrator


async def _register_user(client: AsyncClient, email: str):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@")[0],
            "password": "testpass123",
        },
    )
    assert response.status_code == 201, response.text
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    return headers, response.json().get("user")


async def _workspace_context(db_session, email: str):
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
    product = Product(
        user_id=user.id,
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        url=f"https://detail.1688.com/offer/{uuid.uuid4().hex}.html",
        title="统一合规测试商品",
        description="用于合规快照测试。",
        price=39.9,
    )
    db_session.add(product)
    await db_session.flush()
    return user, workspace, product


async def _create_listing(
    db_session,
    *,
    user: User,
    workspace: Workspace,
    product: Product,
    title: str,
    description: str = "Clean product description.",
) -> ListingDraft:
    listing = ListingDraft(
        user_id=user.id,
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        product_id=product.id,
        platform="amazon",
        language="en",
        tone="professional",
        status="ready",
        title=title,
        description=description,
        bullet_points=json.dumps(["Comfortable earbuds"]),
        seo_title=title,
        seo_description=description,
        version=1,
        content_hash="a" * 64,
        compliance_status="unknown",
    )
    db_session.add(listing)
    await db_session.flush()
    return listing


@pytest.mark.asyncio
async def test_create_report_aggregates_sources_and_reuses_same_snapshot(
    client: AsyncClient,
    db_session,
):
    email = f"compliance-{uuid.uuid4().hex[:8]}@example.com"
    headers, _ = await _register_user(client, email)
    user, workspace, product = await _workspace_context(db_session, email)
    listing = await _create_listing(
        db_session,
        user=user,
        workspace=workspace,
        product=product,
        title="全网最低价无线耳机",
    )

    first = await client.post(
        "/api/v1/compliance/reports",
        json={"subject_type": "listing", "subject_id": str(listing.id)},
        headers=headers,
    )
    assert first.status_code in {200, 201}, first.text
    report = first.json()
    assert report["subject_type"] == "listing"
    assert report["status"] == "blocked"
    assert report["risk_level"] == "high"
    assert report["finding_count"] >= 1
    assert report["ruleset_version"].startswith("compliance-v1")
    assert report["coverage"]["listing_text"] == "checked"
    assert report["coverage"]["ip_text"] == "checked"
    assert any(
        item["code"] == "LISTING_PROHIBITED_TERM"
        for item in report["findings"]
    )

    second = await client.post(
        "/api/v1/compliance/reports",
        json={"subject_type": "listing", "subject_id": str(listing.id)},
        headers=headers,
    )
    assert second.status_code in {200, 201}, second.text
    assert second.json()["id"] == report["id"]

    listed = await client.get("/api/v1/compliance/reports", headers=headers)
    assert listed.status_code == 200, listed.text
    assert listed.json()["total"] == 1


@pytest.mark.asyncio
async def test_recheck_after_source_change_supersedes_old_report(
    client: AsyncClient,
    db_session,
):
    email = f"compliance-recheck-{uuid.uuid4().hex[:8]}@example.com"
    headers, _ = await _register_user(client, email)
    user, workspace, product = await _workspace_context(db_session, email)
    listing = await _create_listing(
        db_session,
        user=user,
        workspace=workspace,
        product=product,
        title="全网最低价无线耳机",
    )
    created = await client.post(
        "/api/v1/compliance/reports",
        json={"subject_type": "listing", "subject_id": str(listing.id)},
        headers=headers,
    )
    assert created.status_code in {200, 201}, created.text
    old_id = created.json()["id"]

    listing.title = "Premium wireless earbuds"
    listing.description = "Clean product description."
    listing.version = 2
    listing.content_hash = "b" * 64
    await db_session.flush()

    rechecked = await client.post(
        f"/api/v1/compliance/reports/{old_id}/recheck",
        headers=headers,
    )
    assert rechecked.status_code == 200, rechecked.text
    fresh = rechecked.json()
    assert fresh["id"] != old_id
    assert fresh["subject_version"] == 2
    assert fresh["is_current"] is True

    old_detail = await client.get(
        f"/api/v1/compliance/reports/{old_id}",
        headers=headers,
    )
    assert old_detail.status_code == 200, old_detail.text
    assert old_detail.json()["is_current"] is False


@pytest.mark.asyncio
async def test_medium_risk_can_be_reviewed_but_hard_block_cannot(
    client: AsyncClient,
    db_session,
):
    email = f"compliance-review-{uuid.uuid4().hex[:8]}@example.com"
    headers, _ = await _register_user(client, email)
    user, workspace, product = await _workspace_context(db_session, email)
    listing = await _create_listing(
        db_session,
        user=user,
        workspace=workspace,
        product=product,
        title="CE certified wireless earbuds",
    )
    created = await client.post(
        "/api/v1/compliance/reports",
        json={"subject_type": "listing", "subject_id": str(listing.id)},
        headers=headers,
    )
    assert created.status_code in {200, 201}, created.text
    report = created.json()
    assert report["status"] == "needs_review"
    assert report["manual_review_status"] == "pending"

    approved = await client.post(
        f"/api/v1/compliance/reports/{report['id']}/review",
        json={
            "decision": "approve",
            "note": "已核对 CE 证书编号与有效期，本次允许继续。",
        },
        headers=headers,
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "pass"
    assert approved.json()["manual_review_status"] == "approved"
    assert approved.json()["reviewed_at"]

    blocked_listing = await _create_listing(
        db_session,
        user=user,
        workspace=workspace,
        product=product,
        title="全网最低价无线耳机",
    )
    blocked = await client.post(
        "/api/v1/compliance/reports",
        json={"subject_type": "listing", "subject_id": str(blocked_listing.id)},
        headers=headers,
    )
    assert blocked.status_code in {200, 201}, blocked.text
    assert blocked.json()["status"] == "blocked"
    refused = await client.post(
        f"/api/v1/compliance/reports/{blocked.json()['id']}/review",
        json={"decision": "approve", "note": "希望直接放行"},
        headers=headers,
    )
    assert refused.status_code == 409
    assert "阻断" in refused.json()["detail"]


@pytest.mark.asyncio
async def test_marketing_copy_and_other_workspace_are_supported_and_isolated(
    client: AsyncClient,
    db_session,
):
    email = f"compliance-copy-{uuid.uuid4().hex[:8]}@example.com"
    headers, _ = await _register_user(client, email)
    user, workspace, product = await _workspace_context(db_session, email)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace.id,
        product_id=product.id,
        title="合规文案活动",
        platform="tiktok",
        market="US",
        language="en",
    )
    db_session.add(campaign)
    await db_session.flush()
    asset = MarketingCopyAsset(
        batch_id=uuid.uuid4(),
        user_id=user.id,
        workspace_id=workspace.id,
        campaign_id=campaign.id,
        platform="tiktok",
        variant_key="A",
        language="en",
        headline="全网最低价无线耳机",
        body="Limited offer.",
        cta="Shop now",
    )
    db_session.add(asset)
    await db_session.flush()

    report = await client.post(
        "/api/v1/compliance/reports",
        json={"subject_type": "marketing_copy", "subject_id": str(asset.id)},
        headers=headers,
    )
    assert report.status_code in {200, 201}, report.text
    assert report.json()["status"] == "blocked"
    assert report.json()["subject_type"] == "marketing_copy"
    assert report.json()["finding_count"] == 1
    assert "全网最低价" in report.json()["findings"][0]["detail"]

    other_headers, _ = await _register_user(
        client,
        f"compliance-other-{uuid.uuid4().hex[:8]}@example.com",
    )
    denied = await client.get(
        f"/api/v1/compliance/reports/{report.json()['id']}",
        headers=other_headers,
    )
    assert denied.status_code == 404


@pytest.mark.asyncio
async def test_due_report_is_rechecked_without_duplicate_snapshot(
    client: AsyncClient,
    db_session,
):
    email = f"compliance-due-{uuid.uuid4().hex[:8]}@example.com"
    headers, _ = await _register_user(client, email)
    user, workspace, product = await _workspace_context(db_session, email)
    listing = await _create_listing(
        db_session,
        user=user,
        workspace=workspace,
        product=product,
        title="Premium wireless earbuds",
    )
    created = await client.post(
        "/api/v1/compliance/reports",
        json={"subject_type": "listing", "subject_id": str(listing.id)},
        headers=headers,
    )
    assert created.status_code in {200, 201}, created.text
    report = await db_session.get(ComplianceReport, uuid.UUID(created.json()["id"]))
    assert report is not None
    report.recheck_due_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await db_session.flush()

    result = await recheck_due_compliance_reports(db_session, limit=20)
    assert result["due"] >= 1
    assert result["refreshed"] >= 1
    rows = (
        await db_session.execute(
            select(ComplianceReport).where(
                ComplianceReport.workspace_id == workspace.id
            )
        )
    ).scalars().all()
    assert len(rows) == 1
    await db_session.refresh(rows[0])
    due_at = rows[0].recheck_due_at
    if due_at.tzinfo is None:
        due_at = due_at.replace(tzinfo=timezone.utc)
    assert due_at > datetime.now(timezone.utc)


@pytest.mark.asyncio
async def test_agent_tool_uses_unified_compliance_service(
    client: AsyncClient,
    db_session,
):
    email = f"compliance-agent-{uuid.uuid4().hex[:8]}@example.com"
    await _register_user(client, email)
    user, workspace, product = await _workspace_context(db_session, email)
    listing = await _create_listing(
        db_session,
        user=user,
        workspace=workspace,
        product=product,
        title="Premium wireless earbuds",
    )
    orchestrator = AgentOrchestrator(
        user,
        db_session,
        workspace_id=workspace.id,
    )

    result = await orchestrator._do_build_compliance_report(
        {
            "subject_type": "listing",
            "subject_id": str(listing.id),
        }
    )

    assert result["action"] == "build_compliance_report"
    assert result["status"] == "success"
    assert result["data"]["subject_type"] == "listing"
    assert result["links"][0]["href"].startswith("/app/compliance")
