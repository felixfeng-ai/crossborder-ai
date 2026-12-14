"""营销点击归因触点与公开跳转测试。"""

from datetime import datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.models.ad_launch import AdLaunchDraft
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_profit import MarketingAttributionTouch
from app.models.platform_connection import PlatformConnection
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.services.marketing_attribution_service import (
    AttributionLinkError,
    create_tracking_link,
    record_tracking_click,
)


async def _context(db_session, email: str = "test@example.com"):
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    membership = (
        await db_session.execute(
            select(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
        )
    ).scalar_one()
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=membership.workspace_id,
        title="点击归因活动",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    launch = AdLaunchDraft(
        user_id=user.id,
        workspace_id=membership.workspace_id,
        channel="youtube",
        status="paused_ready",
        title="点击归因活动",
        objective="conversion",
        creative_video_project_id=None,
        marketing_campaign_id=campaign.id,
        market="US",
        language="en",
        daily_budget=Decimal("20"),
        currency="USD",
        duration_days=7,
        audience_json="{}",
        confirmation_json="{}",
        confirmation_fingerprint="attribution-fingerprint",
        external_campaign_id="campaign-click",
        idempotency_key="launch-click",
    )
    db_session.add(launch)
    await db_session.commit()
    return user, membership.workspace_id, campaign, launch


@pytest.mark.asyncio
async def test_public_click_redirect_records_touch_and_passes_click_id(
    client,
    db_session,
    auth_headers,
):
    user, workspace_id, campaign, launch = await _context(db_session)
    link = await create_tracking_link(
        db_session,
        user=user,
        workspace_id=workspace_id,
        launch=launch,
        destination_url="https://shop.example.com/products/pet-cup",
        attribution_window_days=7,
    )
    await db_session.commit()

    response = await client.get(
        f"/api/v1/marketing/attribution/click/{link['click_id']}",
        follow_redirects=False,
    )

    assert response.status_code in {302, 307}
    location = response.headers["location"]
    assert "shop.example.com/products/pet-cup" in location
    assert f"veya_click_id={link['click_id']}" in location
    touch = (
        await db_session.execute(
            select(MarketingAttributionTouch).where(
                MarketingAttributionTouch.click_id == link["click_id"]
            )
        )
    ).scalar_one()
    assert touch.click_count == 1
    assert touch.last_clicked_at is not None
    assert touch.marketing_campaign_id == campaign.id


@pytest.mark.asyncio
async def test_expired_tracking_link_does_not_redirect(
    client,
    db_session,
    auth_headers,
):
    user, workspace_id, _campaign, launch = await _context(db_session)
    link = await create_tracking_link(
        db_session,
        user=user,
        workspace_id=workspace_id,
        launch=launch,
        destination_url="https://shop.example.com/products/pet-cup",
        attribution_window_days=7,
    )
    touch = (
        await db_session.execute(
            select(MarketingAttributionTouch).where(
                MarketingAttributionTouch.click_id == link["click_id"]
            )
        )
    ).scalar_one()
    touch.expires_at = datetime(2020, 1, 1, tzinfo=timezone.utc)
    await db_session.commit()

    response = await client.get(
        f"/api/v1/marketing/attribution/click/{link['click_id']}",
        follow_redirects=False,
    )

    assert response.status_code == 410


@pytest.mark.asyncio
async def test_unknown_tracking_link_returns_not_found(client):
    response = await client.get(
        "/api/v1/marketing/attribution/click/not-a-real-click",
        follow_redirects=False,
    )

    assert response.status_code == 404


@pytest.mark.asyncio
async def test_record_unknown_click_raises_business_error(db_session):
    with pytest.raises(AttributionLinkError, match="不存在"):
        await record_tracking_click(db_session, click_id="missing-click")


@pytest.mark.asyncio
async def test_youtube_build_uses_first_party_tracking_url(
    client,
    db_session,
    auth_headers,
    monkeypatch,
):
    from app.core.crypto import encrypt_value
    from app.routers import youtube_ads as youtube_router

    user, workspace_id, _campaign, launch = await _context(db_session)
    launch.external_creative_id = "video-1"
    launch.external_campaign_id = None
    launch.status = "validated"
    connection = PlatformConnection(
        user_id=user.id,
        platform="youtube_ads",
        account_name="Tracking Channel",
        external_account_id="channel-tracking",
        credentials=encrypt_value(
            '{"access_token":"token","refresh_token":"refresh","expires_at":9999999999}'
        ),
        status="active",
        metadata_json='{"selected_customer_id":"1234567890"}',
    )
    db_session.add(connection)
    await db_session.commit()
    captured: dict = {}

    async def fake_valid_access_token(db, connection):
        return "token"

    def fake_build_operations(**kwargs):
        captured.update(kwargs)
        return []

    async def fake_mutate(**kwargs):
        return {"mutateOperationResponses": []}

    def fake_resource_ids(response):
        return {
            "campaign_id": "campaign-created",
            "ad_group_id": "adgroup-created",
            "creative_id": "creative-created",
        }

    monkeypatch.setattr(
        youtube_router,
        "_valid_access_token",
        fake_valid_access_token,
    )
    monkeypatch.setattr(
        youtube_router,
        "build_demand_gen_operations",
        fake_build_operations,
    )
    monkeypatch.setattr(youtube_router, "mutate_google_ads", fake_mutate)
    monkeypatch.setattr(
        youtube_router,
        "extract_google_ads_resource_ids",
        fake_resource_ids,
    )

    response = await client.post(
        "/api/v1/ad-launches/youtube/build",
        json={"draft_id": str(launch.id), "mode": "paused"},
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert "/api/v1/marketing/attribution/click/" in captured["final_url"]


@pytest.mark.asyncio
async def test_tracking_link_reuses_existing_touch_and_rejects_invalid_url(
    db_session,
    auth_headers,
):
    user, workspace_id, _campaign, launch = await _context(db_session)
    first = await create_tracking_link(
        db_session,
        user=user,
        workspace_id=workspace_id,
        launch=launch,
        destination_url="https://shop.example.com/a",
    )
    second = await create_tracking_link(
        db_session,
        user=user,
        workspace_id=workspace_id,
        launch=launch,
        destination_url="https://shop.example.com/b",
    )
    await db_session.commit()

    assert second["click_id"] == first["click_id"]
    assert second["destination_url"].endswith("/b")
    with pytest.raises(AttributionLinkError, match="落地页"):
        await create_tracking_link(
            db_session,
            user=user,
            workspace_id=workspace_id,
            launch=launch,
            destination_url="javascript:alert(1)",
        )
