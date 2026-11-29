"""营销决策中心 P0 的汇总、规则决策和确认行为测试。"""

from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_distribution import MarketingPerformanceSnapshot
from app.models.user import User
from app.models.workspace import WorkspaceMember


async def _workspace(db_session, email: str = "test@example.com"):
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    membership = (
        await db_session.execute(
            select(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
        )
    ).scalar_one()
    return user, membership.workspace_id


async def _campaign(db_session, user, workspace_id, title: str):
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title=title,
        product_id=None,
        market="US",
        language="en",
        platform="meta",
    )
    db_session.add(campaign)
    await db_session.flush()
    return campaign


def _snapshot(
    *,
    user_id,
    workspace_id,
    campaign_id,
    platform: str,
    spend: float,
    revenue: float,
    impressions: int,
    clicks: int,
    orders: int,
    day_offset: int = 0,
) -> MarketingPerformanceSnapshot:
    period_end = datetime.now(timezone.utc) - timedelta(days=day_offset)
    return MarketingPerformanceSnapshot(
        user_id=user_id,
        workspace_id=workspace_id,
        campaign_id=campaign_id,
        platform=platform,
        source=f"{platform}_ads_csv",
        scope_key="",
        period_start=period_end - timedelta(days=1),
        period_end=period_end,
        impressions=impressions,
        clicks=clicks,
        orders=orders,
        conversions=orders,
        spend=spend,
        revenue=revenue,
        currency="USD",
        metadata_json="{}",
    )


@pytest.mark.asyncio
async def test_refresh_aggregates_multiple_campaigns_and_channels(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _workspace(db_session)
    good = await _campaign(db_session, user, workspace_id, "放量活动")
    weak = await _campaign(db_session, user, workspace_id, "止损活动")
    db_session.add_all([
        _snapshot(
            user_id=user.id,
            workspace_id=workspace_id,
            campaign_id=good.id,
            platform="meta",
            spend=100,
            revenue=350,
            impressions=8000,
            clicks=240,
            orders=12,
        ),
        _snapshot(
            user_id=user.id,
            workspace_id=workspace_id,
            campaign_id=weak.id,
            platform="tiktok",
            spend=80,
            revenue=40,
            impressions=6000,
            clicks=180,
            orders=2,
        ),
    ])
    await db_session.commit()

    refreshed = await client.post(
        "/api/v1/marketing/decisions/refresh",
        headers=auth_headers,
    )
    assert refreshed.status_code == 200
    assert refreshed.json()["facts_upserted"] == 2

    overview = await client.get("/api/v1/marketing/overview", headers=auth_headers)
    assert overview.status_code == 200
    body = overview.json()
    assert body["totals"]["spend"] == 180
    assert body["totals"]["revenue"] == 390
    assert body["totals"]["roas"] == 2.17
    assert body["totals"]["orders"] == 14
    assert {item["channel"] for item in body["by_channel"]} == {"meta", "tiktok"}


@pytest.mark.asyncio
async def test_decision_rules_create_scale_and_pause_actions(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _workspace(db_session)
    winner = await _campaign(db_session, user, workspace_id, "高 ROAS")
    loser = await _campaign(db_session, user, workspace_id, "低 ROAS")
    db_session.add_all([
        _snapshot(
            user_id=user.id,
            workspace_id=workspace_id,
            campaign_id=winner.id,
            platform="meta",
            spend=50,
            revenue=200,
            impressions=5000,
            clicks=150,
            orders=8,
        ),
        _snapshot(
            user_id=user.id,
            workspace_id=workspace_id,
            campaign_id=loser.id,
            platform="meta",
            spend=90,
            revenue=30,
            impressions=5000,
            clicks=130,
            orders=1,
        ),
    ])
    await db_session.commit()

    refresh = await client.post(
        "/api/v1/marketing/decisions/refresh",
        headers=auth_headers,
    )
    assert refresh.status_code == 200

    response = await client.get("/api/v1/marketing/decisions", headers=auth_headers)
    assert response.status_code == 200
    decisions = response.json()["items"]
    types = {item["decision_type"] for item in decisions}
    assert "scale" in types
    assert "pause" in types
    assert all(item["evidence"] for item in decisions)
    assert all(item["confidence"] in {"low", "medium", "high"} for item in decisions)


@pytest.mark.asyncio
async def test_decision_can_be_accepted_without_executing_ads(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _workspace(db_session)
    campaign = await _campaign(db_session, user, workspace_id, "待处理活动")
    db_session.add(
        _snapshot(
            user_id=user.id,
            workspace_id=workspace_id,
            campaign_id=campaign.id,
            platform="meta",
            spend=100,
            revenue=20,
            impressions=7000,
            clicks=200,
            orders=1,
        )
    )
    await db_session.commit()
    await client.post("/api/v1/marketing/decisions/refresh", headers=auth_headers)
    decisions = (
        await client.get("/api/v1/marketing/decisions", headers=auth_headers)
    ).json()["items"]
    target = next(item for item in decisions if item["decision_type"] == "pause")

    accepted = await client.patch(
        f"/api/v1/marketing/decisions/{target['id']}",
        json={"status": "accepted"},
        headers=auth_headers,
    )
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "accepted"
    assert accepted.json()["confirmed_at"]
    assert accepted.json()["recommended_action"]


@pytest.mark.asyncio
async def test_empty_data_health_is_explicit(
    client: AsyncClient,
    auth_headers: dict,
):
    overview = await client.get("/api/v1/marketing/overview", headers=auth_headers)
    assert overview.status_code == 200
    body = overview.json()
    assert body["data_health"]["status"] == "empty"
    assert body["totals"]["spend"] == 0
    assert body["pending_decision_count"] == 0


@pytest.mark.asyncio
async def test_reporting_settings_have_safe_defaults_and_can_update(
    client: AsyncClient,
    auth_headers: dict,
):
    current = await client.get("/api/v1/marketing/settings", headers=auth_headers)
    assert current.status_code == 200
    assert current.json()["base_currency"] == "USD"
    assert current.json()["attribution_window_days"] == 7

    updated = await client.patch(
        "/api/v1/marketing/settings",
        json={
            "base_currency": "EUR",
            "report_timezone": "Europe/Berlin",
            "attribution_window_days": 14,
            "default_roas_floor": 2.0,
            "minimum_sample_clicks": 30,
            "minimum_sample_impressions": 800,
        },
        headers=auth_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["base_currency"] == "EUR"
    assert updated.json()["attribution_window_days"] == 14

