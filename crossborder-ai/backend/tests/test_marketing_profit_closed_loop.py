"""营销利润闭环的后端行为测试。"""

from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_profit import (
    MarketingAdMetricDailyFact,
    MarketingCommerceOrderFact,
)
from app.models.marketing_distribution import MarketingPerformanceSnapshot
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.services.marketing_profit_service import (
    OrderProfitInput,
    calculate_order_profit,
)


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
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    return campaign


def test_contribution_profit_uses_refunds_costs_and_fx():
    result = calculate_order_profit(
        OrderProfitInput(
            gross_revenue=Decimal("100"),
            shipping_revenue=Decimal("5"),
            discount_amount=Decimal("10"),
            tax_amount=Decimal("8"),
            refund_amount=Decimal("20"),
            cogs_original=Decimal("120"),
            inbound_cost_original=Decimal("20"),
            fulfillment_cost=Decimal("6"),
            platform_fee=Decimal("15"),
            payment_fee=Decimal("3"),
            other_cost=Decimal("0"),
            revenue_currency="USD",
            cost_currency="CNY",
            base_currency="USD",
            revenue_exchange_rate=Decimal("1"),
            cost_exchange_rate=Decimal("7.2"),
            has_complete_cost=True,
            has_complete_fx=True,
        )
    )

    assert result.net_revenue == Decimal("67.00")
    assert result.variable_profit_before_ads == Decimal("23.55")
    assert result.revenue_exchange_rate == Decimal("1")
    assert result.cost_exchange_rate == Decimal("7.2")
    assert result.data_quality == "complete"


def test_missing_cost_never_becomes_zero_profit():
    result = calculate_order_profit(
        OrderProfitInput(
            gross_revenue=Decimal("100"),
            shipping_revenue=Decimal("0"),
            discount_amount=Decimal("0"),
            tax_amount=Decimal("0"),
            refund_amount=Decimal("0"),
            cogs_original=None,
            inbound_cost_original=None,
            fulfillment_cost=Decimal("5"),
            platform_fee=Decimal("10"),
            payment_fee=Decimal("2"),
            other_cost=Decimal("0"),
            revenue_currency="USD",
            cost_currency="USD",
            base_currency="USD",
            revenue_exchange_rate=Decimal("1"),
            cost_exchange_rate=Decimal("1"),
            has_complete_cost=False,
            has_complete_fx=True,
        )
    )

    assert result.net_revenue == Decimal("100.00")
    assert result.variable_profit_before_ads is None
    assert result.data_quality == "incomplete"
    assert "missing_cost" in result.warnings


@pytest.mark.asyncio
async def test_profit_overview_requires_bounded_dates(
    client: AsyncClient,
    auth_headers: dict,
):
    response = await client.get(
        "/api/v1/marketing/profit/overview",
        headers=auth_headers,
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_profit_overview_aggregates_only_requested_dates(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _workspace(db_session)
    campaign = await _campaign(db_session, user, workspace_id, "YouTube 利润闭环")
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace_id,
                provider="youtube",
                source="youtube_ads_api",
                account_id="1234567890",
                campaign_external_id="campaign-1",
                ad_group_external_id="adgroup-1",
                ad_external_id="ad-1",
                creative_id="creative-1",
                marketing_campaign_id=campaign.id,
                report_date=date(2026, 12, 10),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                impressions=1000,
                clicks=50,
                spend=Decimal("100"),
                spend_base=Decimal("100"),
                platform_reported_revenue=Decimal("300"),
                platform_reported_revenue_base=Decimal("300"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="order-1",
                order_created_at=datetime(
                    2026, 12, 10, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 10),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("200"),
                shipping_revenue=Decimal("0"),
                discount_amount=Decimal("0"),
                tax_amount=Decimal("0"),
                refund_amount=Decimal("0"),
                cogs_amount=Decimal("50"),
                inbound_cost_amount=Decimal("10"),
                fulfillment_cost_amount=Decimal("10"),
                platform_fee_amount=Decimal("20"),
                payment_fee_amount=Decimal("5"),
                other_cost_amount=Decimal("5"),
                net_revenue=Decimal("200"),
                variable_profit_before_ads=Decimal("100"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=campaign.id,
                data_quality="complete",
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="order-outside",
                order_created_at=datetime(
                    2026, 11, 1, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 11, 1),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("999"),
                net_revenue=Decimal("999"),
                variable_profit_before_ads=Decimal("500"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=campaign.id,
                data_quality="complete",
            ),
        ]
    )
    await db_session.commit()

    response = await client.get(
        "/api/v1/marketing/profit/overview",
        params={"from": "2026-12-10", "to": "2026-12-10"},
        headers=auth_headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["totals"]["spend"] == 100.0
    assert body["totals"]["net_revenue"] == 200.0
    assert body["totals"]["contribution_profit"] == 0.0
    assert body["totals"]["roas"] == 2.0
    assert body["totals"]["roi"] == 0.0
    assert body["data_quality"]["status"] == "ready"
    assert body["by_campaign"][0]["campaign_id"] == str(campaign.id)
    assert body["by_campaign"][0]["contribution_profit"] == 0.0
    assert body["by_creative"][0]["creative_id"] == "creative-1"


@pytest.mark.asyncio
async def test_profit_overview_marks_incomplete_cost(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _workspace(db_session)
    campaign = await _campaign(db_session, user, workspace_id, "缺失成本活动")
    db_session.add(
        MarketingCommerceOrderFact(
            user_id=user.id,
            workspace_id=workspace_id,
            channel="shopify",
            external_order_id="order-missing-cost",
            order_created_at=datetime(
                2026, 12, 11, 10, tzinfo=timezone.utc
            ),
            report_date=date(2026, 12, 11),
            currency="USD",
            base_currency="USD",
            exchange_rate=Decimal("1"),
            gross_revenue=Decimal("80"),
            net_revenue=Decimal("80"),
            variable_profit_before_ads=None,
            attribution_type="confirmed",
            attribution_status="attributed",
            marketing_campaign_id=campaign.id,
            data_quality="incomplete",
            warnings_json='["missing_cost"]',
        )
    )
    await db_session.commit()

    response = await client.get(
        "/api/v1/marketing/profit/overview",
        params={"from": "2026-12-11", "to": "2026-12-11"},
        headers=auth_headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["totals"]["contribution_profit"] is None
    assert body["data_quality"]["status"] == "incomplete"
    assert body["data_quality"]["missing_cost_order_count"] == 1


@pytest.mark.asyncio
async def test_profit_overview_blocks_profit_when_ad_fx_is_missing(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _workspace(db_session)
    campaign = await _campaign(db_session, user, workspace_id, "广告汇率缺失")
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace_id,
                provider="youtube",
                source="youtube_ads_api",
                account_id="1234567890",
                campaign_external_id="campaign-fx",
                ad_group_external_id="adgroup-fx",
                ad_external_id="ad-fx",
                creative_id="creative-fx",
                marketing_campaign_id=campaign.id,
                report_date=date(2026, 12, 12),
                currency="EUR",
                base_currency="USD",
                exchange_rate=Decimal("0"),
                spend=Decimal("100"),
                spend_base=Decimal("0"),
                warnings_json='["missing_fx"]',
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="order-fx",
                order_created_at=datetime(
                    2026, 12, 12, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 12),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("100"),
                net_revenue=Decimal("100"),
                variable_profit_before_ads=Decimal("60"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=campaign.id,
                data_quality="complete",
            ),
        ]
    )
    await db_session.commit()

    response = await client.get(
        "/api/v1/marketing/profit/overview",
        params={"from": "2026-12-12", "to": "2026-12-12"},
        headers=auth_headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["totals"]["contribution_profit"] is None
    assert body["data_quality"]["status"] == "incomplete"
    assert body["data_quality"]["missing_fx_ad_fact_count"] == 1


@pytest.mark.asyncio
async def test_profit_settings_fx_and_cost_are_workspace_scoped(
    client: AsyncClient,
    auth_headers: dict,
):
    settings = await client.get(
        "/api/v1/marketing/profit/settings",
        headers=auth_headers,
    )
    assert settings.status_code == 200
    assert settings.json()["platform_fee_rate"] == 0.0
    assert settings.json()["auto_sync_orders"] is True

    updated = await client.put(
        "/api/v1/marketing/profit/settings",
        json={
            "platform_fee_rate": 0.15,
            "payment_fee_rate": 0.03,
            "payment_fee_fixed": 0.3,
            "default_fulfillment_cost": 6,
            "default_other_cost": 0,
            "auto_sync_orders": True,
        },
        headers=auth_headers,
    )
    assert updated.status_code == 200
    assert updated.json()["platform_fee_rate"] == 0.15

    fx = await client.put(
        "/api/v1/marketing/profit/fx-rates",
        json={
            "source_currency": "CNY",
            "target_currency": "USD",
            "rate_date": "2026-12-10",
            "rate": 7.2,
            "source": "manual",
        },
        headers=auth_headers,
    )
    assert fx.status_code == 200
    assert fx.json()["rate"] == 7.2

    cost = await client.post(
        "/api/v1/marketing/profit/costs",
        json={
            "sku": "PET-CUP",
            "currency": "CNY",
            "unit_cogs": 120,
            "inbound_shipping": 20,
            "packaging": 0,
            "other_cost": 0,
            "effective_from": "2026-01-01T00:00:00Z",
        },
        headers=auth_headers,
    )
    assert cost.status_code == 201
    assert cost.json()["sku"] == "PET-CUP"

    costs = await client.get(
        "/api/v1/marketing/profit/costs",
        headers=auth_headers,
    )
    assert costs.status_code == 200
    assert costs.json()["total"] == 1


@pytest.mark.asyncio
async def test_legacy_refresh_ignores_cumulative_shopify_snapshots(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _workspace(db_session)
    campaign = await _campaign(db_session, user, workspace_id, "旧累计快照")
    db_session.add(
        MarketingPerformanceSnapshot(
            user_id=user.id,
            workspace_id=workspace_id,
            campaign_id=campaign.id,
            platform="shopify",
            source="shopify_orders",
            scope_key="",
            period_start=datetime(2026, 11, 11, tzinfo=timezone.utc),
            period_end=datetime(2026, 12, 10, 23, 59, 59, tzinfo=timezone.utc),
            orders=100,
            conversions=100,
            spend=0,
            revenue=Decimal("9999"),
            currency="USD",
            metadata_json="{}",
        )
    )
    await db_session.commit()

    refreshed = await client.post(
        "/api/v1/marketing/decisions/refresh",
        headers=auth_headers,
    )
    overview = await client.get(
        "/api/v1/marketing/overview",
        headers=auth_headers,
    )

    assert refreshed.status_code == 200
    assert refreshed.json()["facts_upserted"] == 0
    assert overview.json()["totals"]["revenue"] == 0
