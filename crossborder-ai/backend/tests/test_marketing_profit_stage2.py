"""营销利润生产闭环第二阶段行为测试。"""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal

import pytest
from sqlalchemy import func, select

from app.models.marketing_campaign import MarketingCampaign
from app.dependencies import WorkspaceContext
from app.models.workspace import Workspace
from app.models.marketing_profit import (
    MarketingAdMetricDailyFact,
    MarketingAttributionTouch,
    MarketingCommerceOrderFact,
    MarketingFxRate,
    MarketingProductCostSnapshot,
    MarketingProfitDailyFact,
    MarketingProfitSettings,
)
from app.models.shopify_channel import ShopifyChannel
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.services.integration_events import (
    process_pending_integration_events,
    record_integration_event,
)
from app.services.marketing_profit_materialization import (
    materialize_marketing_profit_facts,
)
from app.services.marketing_profit_decision_service import (
    generate_profit_decisions,
)
from app.services.scheduler import SchedulerService


async def _context(db_session, email: str = "test@example.com"):
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    membership = (
        await db_session.execute(
            select(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
        )
    ).scalar_one()
    channel = ShopifyChannel(
        user_id=user.id,
        workspace_id=membership.workspace_id,
        shop_name="stage2-store",
        shop_domain="stage2-store.myshopify.com",
        access_token="encrypted-test-token",
        is_active=True,
    )
    db_session.add(channel)
    await db_session.flush()
    return user, membership.workspace_id, channel


async def _seed_profit_inputs(db_session, user, workspace_id, campaign_id):
    db_session.add_all(
        [
            MarketingProfitSettings(
                workspace_id=workspace_id,
                platform_fee_rate=Decimal("0.15"),
                payment_fee_rate=Decimal("0.03"),
                payment_fee_fixed=Decimal("0.30"),
                default_fulfillment_cost=Decimal("6"),
                default_other_cost=Decimal("0"),
            ),
            MarketingFxRate(
                workspace_id=workspace_id,
                source_currency="CNY",
                target_currency="USD",
                rate_date=date(2026, 12, 13),
                rate=Decimal("7.2"),
                source="manual",
            ),
            MarketingProductCostSnapshot(
                workspace_id=workspace_id,
                sku="STAGE2-SKU",
                currency="CNY",
                unit_cogs=Decimal("120"),
                inbound_shipping=Decimal("20"),
                packaging=Decimal("0"),
                other_cost=Decimal("0"),
                effective_from=datetime(2026, 1, 1, tzinfo=timezone.utc),
            ),
            MarketingAttributionTouch(
                workspace_id=workspace_id,
                click_id="stage2-click",
                marketing_campaign_id=campaign_id,
                provider="youtube",
                account_id="1234567890",
                campaign_external_id="stage2-campaign",
                ad_external_id="stage2-ad",
                creative_id="stage2-creative",
                occurred_at=datetime(2026, 12, 13, 9, tzinfo=timezone.utc),
                expires_at=datetime(2026, 12, 20, 9, tzinfo=timezone.utc),
            ),
        ]
    )
    await db_session.flush()


def _order_payload(order_id: str = "stage2-order-1") -> dict:
    return {
        "id": order_id,
        "created_at": "2026-12-13T10:00:00Z",
        "currency": "USD",
        "financial_status": "paid",
        "current_total_price": "67.00",
        "total_discounts": "10.00",
        "total_tax": "8.00",
        "total_shipping_price_set": {
            "shop_money": {"amount": "5.00", "currency_code": "USD"}
        },
        "note_attributes": [
            {"name": "veya_click_id", "value": "stage2-click"},
        ],
        "line_items": [
            {
                "sku": "STAGE2-SKU",
                "quantity": 1,
                "price": "100.00",
                "product_id": 8801,
            }
        ],
        "refunds": [],
    }


@pytest.mark.asyncio
async def test_paid_order_webhook_creates_profit_fact_immediately(
    db_session,
    auth_headers,
):
    user, workspace_id, channel = await _context(db_session)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="第二阶段订单事件",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    await _seed_profit_inputs(db_session, user, workspace_id, campaign.id)
    event, _created = await record_integration_event(
        db_session,
        workspace_id=workspace_id,
        channel_id=str(channel.id),
        provider="shopify",
        external_event_id="stage2-order-event-1",
        event_type="orders/paid",
        external_resource_id="stage2-order-1",
        payload=_order_payload(),
        fingerprint="shopify:stage2:order:1",
        signature_verified=True,
    )
    await db_session.commit()

    result = await process_pending_integration_events(db_session)
    await db_session.commit()
    await db_session.refresh(event)
    fact = (
        await db_session.execute(
            select(MarketingCommerceOrderFact).where(
                MarketingCommerceOrderFact.external_order_id
                == "stage2-order-1"
            )
        )
    ).scalar_one()

    assert result["processed"] == 1
    assert event.status == "normalized"
    assert fact.marketing_campaign_id == campaign.id
    assert fact.variable_profit_before_ads == Decimal("43.4000")


@pytest.mark.asyncio
async def test_refund_webhook_fetches_order_and_updates_same_fact(
    db_session,
    auth_headers,
    monkeypatch,
):
    from app.services import integration_events as module

    user, workspace_id, channel = await _context(db_session)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="退款事件",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    await _seed_profit_inputs(db_session, user, workspace_id, campaign.id)
    order = _order_payload("stage2-refund-order")
    order["refunds"] = [
        {
            "transactions": [
                {"kind": "refund", "status": "success", "amount": "20.00"}
            ]
        }
    ]

    async def fake_fetch_order(**kwargs):
        assert kwargs["order_id"] == "stage2-refund-order"
        return order

    monkeypatch.setattr(module, "fetch_shopify_order_by_id", fake_fetch_order)
    await record_integration_event(
        db_session,
        workspace_id=workspace_id,
        channel_id=str(channel.id),
        provider="shopify",
        external_event_id="stage2-refund-event-1",
        event_type="refunds/create",
        external_resource_id="refund-1",
        payload={"id": "refund-1", "order_id": "stage2-refund-order"},
        fingerprint="shopify:stage2:refund:1",
        signature_verified=True,
    )
    await db_session.commit()

    result = await process_pending_integration_events(db_session)
    await db_session.commit()
    count = (
        await db_session.execute(
            select(func.count()).select_from(MarketingCommerceOrderFact)
        )
    ).scalar_one()
    fact = (
        await db_session.execute(select(MarketingCommerceOrderFact))
    ).scalar_one()

    assert result["processed"] == 1
    assert count == 1
    assert fact.refund_amount == Decimal("20.0000")


@pytest.mark.asyncio
async def test_profit_daily_fact_materialization_is_idempotent(
    db_session,
    auth_headers,
):
    user, workspace_id, _channel = await _context(db_session)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="日利润物化",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace_id,
                provider="youtube",
                source="youtube_ads_api",
                account_id="1234567890",
                campaign_external_id="stage2-materialize",
                ad_group_external_id="adgroup",
                ad_external_id="ad",
                creative_id="creative",
                marketing_campaign_id=campaign.id,
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                spend=Decimal("40"),
                spend_base=Decimal("40"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="stage2-materialize-order",
                order_created_at=datetime(
                    2026, 12, 13, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("200"),
                net_revenue=Decimal("200"),
                variable_profit_before_ads=Decimal("100"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=campaign.id,
                creative_id="creative",
                data_quality="complete",
            ),
        ]
    )
    await db_session.commit()

    first = await materialize_marketing_profit_facts(
        db_session,
        workspace_id=workspace_id,
        from_date=date(2026, 12, 13),
        to_date=date(2026, 12, 13),
    )
    second = await materialize_marketing_profit_facts(
        db_session,
        workspace_id=workspace_id,
        from_date=date(2026, 12, 13),
        to_date=date(2026, 12, 13),
    )
    await db_session.commit()
    count = (
        await db_session.execute(
            select(func.count()).select_from(MarketingProfitDailyFact)
        )
    ).scalar_one()
    fact = (
        await db_session.execute(select(MarketingProfitDailyFact))
    ).scalar_one()

    assert first["upserted"] == 1
    assert second["upserted"] == 1
    assert count == 1
    assert fact.contribution_profit == Decimal("60.0000")


@pytest.mark.asyncio
async def test_profit_stale_and_decision_apis(
    client,
    db_session,
    auth_headers,
):
    user, workspace_id, _channel = await _context(db_session)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="亏损活动",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    old_time = datetime.now(timezone.utc) - timedelta(hours=12)
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace_id,
                provider="youtube",
                source="youtube_ads_api",
                account_id="1234567890",
                campaign_external_id="loss-campaign",
                ad_group_external_id="loss-adgroup",
                ad_external_id="loss-ad",
                creative_id="loss-creative",
                marketing_campaign_id=campaign.id,
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                impressions=5000,
                clicks=150,
                spend=Decimal("100"),
                spend_base=Decimal("100"),
                updated_at=old_time,
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="loss-order",
                order_created_at=datetime(
                    2026, 12, 13, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("80"),
                net_revenue=Decimal("80"),
                variable_profit_before_ads=Decimal("40"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=campaign.id,
                creative_id="loss-creative",
                data_quality="complete",
                updated_at=old_time,
            ),
        ]
    )
    await db_session.commit()

    overview = await client.get(
        "/api/v1/marketing/profit/overview",
        params={"from": "2026-12-13", "to": "2026-12-13"},
        headers=auth_headers,
    )
    refreshed = await client.post(
        "/api/v1/marketing/profit/decisions/refresh",
        json={"from": "2026-12-13", "to": "2026-12-13"},
        headers=auth_headers,
    )
    refreshed_again = await client.post(
        "/api/v1/marketing/profit/decisions/refresh",
        json={"from": "2026-12-13", "to": "2026-12-13"},
        headers=auth_headers,
    )
    decisions = await client.get(
        "/api/v1/marketing/profit/decisions",
        params={"from": "2026-12-13", "to": "2026-12-13"},
        headers=auth_headers,
    )

    assert overview.status_code == 200
    assert overview.json()["data_quality"]["status"] == "stale"
    assert refreshed.status_code == 200
    assert refreshed.json()["created"] >= 1
    assert refreshed_again.json()["created"] == 0
    assert refreshed_again.json()["updated"] >= 1
    assert any(
        item["decision_type"] == "profit_pause"
        for item in decisions.json()["items"]
    )
    assert decisions.json()["total"] == 1


@pytest.mark.asyncio
async def test_scheduler_registers_profit_materialization():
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

    assert "marketing_profit_materialize" in job_ids


@pytest.mark.asyncio
async def test_app_profit_summary_returns_one_headline_and_bounded_actions(
    client,
    db_session,
    auth_headers,
):
    user, workspace_id, _channel = await _context(db_session)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="App 摘要活动",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace_id,
                provider="youtube",
                source="youtube_ads_api",
                account_id="1234567890",
                campaign_external_id="app-campaign",
                ad_group_external_id="app-adgroup",
                ad_external_id="app-ad",
                creative_id="app-creative",
                marketing_campaign_id=campaign.id,
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                spend=Decimal("80"),
                spend_base=Decimal("80"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="app-order",
                order_created_at=datetime(
                    2026, 12, 13, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("130"),
                net_revenue=Decimal("130"),
                variable_profit_before_ads=Decimal("100"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=campaign.id,
                creative_id="app-creative",
                data_quality="complete",
            ),
        ]
    )
    await db_session.commit()

    response = await client.get(
        "/api/v1/marketing/profit/app-summary",
        params={"from": "2026-12-13", "to": "2026-12-13"},
        headers=auth_headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert body["headline"]
    assert body["metrics"]["contribution_profit"] == 20.0
    assert len(body["actions"]) <= 2


@pytest.mark.asyncio
async def test_profit_scale_decision_and_incomplete_data_guard(
    client,
    db_session,
    auth_headers,
):
    user, workspace_id, _channel = await _context(db_session)
    winner = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="高 ROI 活动",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    incomplete = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="不完整活动",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add_all([winner, incomplete])
    await db_session.flush()
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace_id,
                provider="youtube",
                source="youtube_ads_api",
                account_id="1234567890",
                campaign_external_id="winner-campaign",
                ad_group_external_id="winner-adgroup",
                ad_external_id="winner-ad",
                creative_id="winner-creative",
                marketing_campaign_id=winner.id,
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                spend=Decimal("50"),
                spend_base=Decimal("50"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="winner-order",
                order_created_at=datetime(
                    2026, 12, 13, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("200"),
                net_revenue=Decimal("200"),
                variable_profit_before_ads=Decimal("100"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=winner.id,
                creative_id="winner-creative",
                data_quality="complete",
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="incomplete-order",
                order_created_at=datetime(
                    2026, 12, 13, 11, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("100"),
                net_revenue=Decimal("100"),
                variable_profit_before_ads=None,
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=incomplete.id,
                creative_id="incomplete-creative",
                data_quality="incomplete",
                warnings_json='["missing_cost"]',
            ),
        ]
    )
    await db_session.commit()

    await client.post(
        "/api/v1/marketing/profit/decisions/refresh",
        json={"from": "2026-12-13", "to": "2026-12-13"},
        headers=auth_headers,
    )
    decisions = await client.get(
        "/api/v1/marketing/profit/decisions",
        params={"from": "2026-12-13", "to": "2026-12-13"},
        headers=auth_headers,
    )

    items = decisions.json()["items"]
    assert any(item["decision_type"] == "profit_scale" for item in items)
    assert all(item["title"] != "不完整活动" for item in items)


@pytest.mark.asyncio
async def test_generate_profit_decisions_directly_is_idempotent(
    db_session,
    auth_headers,
):
    user, workspace_id, _channel = await _context(db_session)
    membership = (
        await db_session.execute(
            select(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
        )
    ).scalar_one()
    workspace = await db_session.get(Workspace, workspace_id)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="直接建议测试",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace_id,
                provider="youtube",
                source="youtube_ads_api",
                account_id="1234567890",
                campaign_external_id="direct-campaign",
                ad_group_external_id="direct-adgroup",
                ad_external_id="direct-ad",
                creative_id="direct-creative",
                marketing_campaign_id=campaign.id,
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                spend=Decimal("90"),
                spend_base=Decimal("90"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace_id,
                channel="shopify",
                external_order_id="direct-order",
                order_created_at=datetime(
                    2026, 12, 13, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("50"),
                net_revenue=Decimal("50"),
                variable_profit_before_ads=Decimal("20"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=campaign.id,
                creative_id="direct-creative",
                data_quality="complete",
            ),
        ]
    )
    await db_session.commit()
    context = WorkspaceContext(
        workspace=workspace,
        membership=membership,
        explicit=True,
    )

    first = await generate_profit_decisions(
        db_session,
        current_user=user,
        context=context,
        from_date=date(2026, 12, 13),
        to_date=date(2026, 12, 13),
    )
    second = await generate_profit_decisions(
        db_session,
        current_user=user,
        context=context,
        from_date=date(2026, 12, 13),
        to_date=date(2026, 12, 13),
    )
    await db_session.commit()

    assert first["created"] == 1
    assert second["created"] == 0
    assert second["updated"] == 1
