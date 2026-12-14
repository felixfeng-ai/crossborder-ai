"""YouTube/Google Ads 日级营销事实同步测试。"""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import func, select

from app.models.ad_launch import AdLaunchDraft
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_profit import MarketingAdMetricDailyFact
from app.models.platform_connection import PlatformConnection
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.services.youtube_ads_reporting import (
    fetch_google_ads_daily_metrics,
    GoogleAdsMetricRow,
    parse_google_ads_metric_rows,
    sync_all_youtube_ad_metrics,
    upsert_youtube_ad_metric_rows,
)
from app.services.scheduler import SchedulerService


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


def test_parse_google_ads_rows_keeps_creative_and_video_metrics():
    rows = [
        {
            "campaign": {"id": "campaign-1"},
            "adGroup": {"id": "adgroup-1"},
            "adGroupAd": {"ad": {"id": "ad-1"}},
            "segments": {"date": "2026-12-10"},
            "metrics": {
                "impressions": "1000",
                "clicks": "50",
                "costMicros": "100000000",
                "conversions": "3.5",
                "conversionsValue": "300",
                "videoViews": "420",
                "videoQuartileP25Rate": "0.5",
                "videoQuartileP50Rate": "0.3",
                "videoQuartileP75Rate": "0.2",
                "videoQuartileP100Rate": "0.1",
            },
        }
    ]

    parsed = parse_google_ads_metric_rows(
        rows,
        account_id="1234567890",
        currency="USD",
    )

    assert len(parsed) == 1
    item = parsed[0]
    assert item.report_date == date(2026, 12, 10)
    assert item.campaign_external_id == "campaign-1"
    assert item.ad_external_id == "ad-1"
    assert item.spend == Decimal("100.0000")
    assert item.platform_reported_revenue == Decimal("300.0000")
    assert item.video_views == 420
    assert item.video_quartile_25 == 210
    assert item.video_quartile_100 == 42


@pytest.mark.asyncio
async def test_youtube_metric_facts_are_idempotent(
    client,
    db_session,
    auth_headers,
):
    user, workspace_id = await _workspace(db_session)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="YouTube 投放利润",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    launch = AdLaunchDraft(
        user_id=user.id,
        workspace_id=workspace_id,
        channel="youtube",
        status="paused_ready",
        title="YouTube 投放利润",
        objective="conversion",
        creative_video_project_id=None,
        market="US",
        language="en",
        daily_budget=Decimal("20"),
        currency="USD",
        duration_days=7,
        audience_json="{}",
        confirmation_json="{}",
        confirmation_fingerprint="fingerprint",
        marketing_campaign_id=campaign.id,
        external_campaign_id="campaign-1",
        idempotency_key="launch-1",
    )
    db_session.add(launch)
    await db_session.commit()
    rows = parse_google_ads_metric_rows(
        [
            {
                "campaign": {"id": "campaign-1"},
                "adGroup": {"id": "adgroup-1"},
                "adGroupAd": {"ad": {"id": "ad-1"}},
                "segments": {"date": "2026-12-10"},
                "metrics": {
                    "impressions": "1000",
                    "clicks": "50",
                    "costMicros": "100000000",
                    "conversions": "3.5",
                    "conversionsValue": "300",
                    "videoViews": "420",
                },
            }
        ],
        account_id="1234567890",
        currency="USD",
    )
    result = await upsert_youtube_ad_metric_rows(
        db_session,
        user=user,
        workspace_id=workspace_id,
        rows=rows,
        base_currency="USD",
        exchange_rate=Decimal("1"),
    )
    await db_session.commit()
    result_again = await upsert_youtube_ad_metric_rows(
        db_session,
        user=user,
        workspace_id=workspace_id,
        rows=rows,
        base_currency="USD",
        exchange_rate=Decimal("1"),
    )
    await db_session.commit()

    count = (
        await db_session.execute(
            select(func.count()).select_from(MarketingAdMetricDailyFact)
        )
    ).scalar_one()
    fact = (
        await db_session.execute(select(MarketingAdMetricDailyFact))
    ).scalar_one()

    assert result["upserted"] == 1
    assert result_again["upserted"] == 1
    assert count == 1
    assert fact.marketing_campaign_id == campaign.id
    assert fact.ad_launch_id == launch.id
    assert fact.spend == Decimal("100.0000")
    assert fact.spend_base == Decimal("100.0000")
    assert fact.video_views == 420


@pytest.mark.asyncio
async def test_youtube_metric_sync_route_uses_active_connection(
    client,
    db_session,
    auth_headers,
    monkeypatch,
):
    from app.core.crypto import encrypt_value
    from app.routers import youtube_ads as youtube_router

    user, workspace_id = await _workspace(db_session)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="同步 YouTube 报表",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    launch = AdLaunchDraft(
        user_id=user.id,
        workspace_id=workspace_id,
        channel="youtube",
        status="paused_ready",
        title="同步 YouTube 报表",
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
        confirmation_fingerprint="fingerprint-route",
        external_campaign_id="campaign-route",
        idempotency_key="launch-route",
    )
    connection = PlatformConnection(
        user_id=user.id,
        platform="youtube_ads",
        account_name="Test Channel",
        external_account_id="channel-1",
        credentials=encrypt_value(
            '{"access_token":"token","refresh_token":"refresh","expires_at":9999999999}'
        ),
        status="active",
        metadata_json=(
            '{"selected_customer_id":"1234567890",'
            '"ads_accounts":[{"id":"1234567890","currency_code":"USD"}]}'
        ),
    )
    db_session.add_all([launch, connection])
    await db_session.commit()

    async def fake_valid_access_token(db, connection):
        return "token"

    async def fake_fetch(**kwargs):
        assert kwargs["customer_id"] == "1234567890"
        return parse_google_ads_metric_rows(
            [
                {
                    "campaign": {"id": "campaign-route"},
                    "adGroup": {"id": "adgroup-route"},
                    "adGroupAd": {"ad": {"id": "ad-route"}},
                    "segments": {"date": "2026-12-10"},
                    "metrics": {
                        "impressions": "800",
                        "clicks": "40",
                        "costMicros": "50000000",
                        "conversions": "2",
                        "conversionsValue": "160",
                    },
                }
            ],
            account_id="1234567890",
            currency="USD",
        )

    monkeypatch.setattr(
        youtube_router,
        "_valid_access_token",
        fake_valid_access_token,
    )
    monkeypatch.setattr(
        youtube_router,
        "fetch_google_ads_daily_metrics",
        fake_fetch,
    )

    response = await client.post(
        "/api/v1/ad-launches/youtube/sync-metrics",
        json={
            "start_date": "2026-12-10",
            "end_date": "2026-12-10",
            "currency": "USD",
        },
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json()["upserted"] == 1


@pytest.mark.asyncio
async def test_scheduler_registers_youtube_metric_sync():
    service = SchedulerService()
    job_ids: list[str] = []

    class FakeScheduler:
        running = False

        def add_job(self, func, trigger, *, id, replace_existing, **kwargs):
            job_ids.append(id)

        def start(self):
            self.running = True

    service.scheduler = FakeScheduler()
    await service.start()

    assert "youtube_ads_metrics_sync" in job_ids


@pytest.mark.asyncio
async def test_sync_all_without_connections_is_safe(db_session):
    result = await sync_all_youtube_ad_metrics(db_session)

    assert result["connections_scanned"] == 0
    assert result["facts_upserted"] == 0


@pytest.mark.asyncio
async def test_fetch_google_ads_daily_metrics_parses_api_response(monkeypatch):
    from app.services import youtube_ads_reporting as module

    class FakeResponse:
        status_code = 200
        text = ""

        def json(self):
            return {
                "results": [
                    {
                        "campaign": {"id": "campaign-api"},
                        "adGroup": {"id": "adgroup-api"},
                        "adGroupAd": {"ad": {"id": "ad-api"}},
                        "segments": {"date": "2026-12-13"},
                        "metrics": {
                            "impressions": "500",
                            "clicks": "20",
                            "costMicros": "12000000",
                            "conversions": "1",
                            "conversionsValue": "80",
                            "videoViews": "120",
                        },
                    }
                ],
                "nextPageToken": "",
            }

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return None

        async def post(self, *args, **kwargs):
            return FakeResponse()

    monkeypatch.setattr(module.httpx, "AsyncClient", FakeClient)
    rows = await fetch_google_ads_daily_metrics(
        access_token="token",
        customer_id="1234567890",
        start_date=date(2026, 12, 13),
        end_date=date(2026, 12, 13),
        currency="USD",
    )

    assert len(rows) == 1
    assert rows[0].spend == Decimal("12.0000")
