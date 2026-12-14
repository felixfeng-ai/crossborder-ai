"""Shopify 订单进入营销利润事实层的行为测试。"""

from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy import func, select

from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_profit import (
    MarketingAttributionTouch,
    MarketingCommerceOrderFact,
    MarketingFxRate,
    MarketingProductCostSnapshot,
    MarketingProfitSettings,
)
from app.models.shopify_channel import ShopifyChannel
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.services.shopify_profit_sync import upsert_shopify_order_facts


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
        shop_name="profit-store",
        shop_domain="profit-store.myshopify.com",
        access_token="encrypted-test-token",
        is_active=True,
    )
    db_session.add(channel)
    await db_session.flush()
    return user, membership.workspace_id, channel


def _order(
    *,
    order_id: str,
    click_id: str,
    sku: str = "PET-CUP",
) -> dict:
    return {
        "id": order_id,
        "created_at": "2026-12-10T10:00:00Z",
        "currency": "USD",
        "financial_status": "paid",
        "current_total_price": "67.00",
        "total_discounts": "10.00",
        "total_tax": "8.00",
        "total_shipping_price_set": {
            "shop_money": {"amount": "5.00", "currency_code": "USD"}
        },
        "note_attributes": [
            {"name": "veya_click_id", "value": click_id},
        ],
        "line_items": [
            {
                "sku": sku,
                "quantity": 1,
                "price": "100.00",
                "product_id": 9988,
            }
        ],
        "refunds": [
            {
                "transactions": [
                    {
                        "kind": "refund",
                        "status": "success",
                        "amount": "20.00",
                    }
                ]
            }
        ],
    }


@pytest.mark.asyncio
async def test_shopify_order_fact_is_idempotent_and_uses_click_attribution(
    db_session,
    auth_headers,
):
    user, workspace_id, channel = await _context(db_session)
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace_id,
        title="宠物饮水机",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    db_session.add_all(
        [
            MarketingProfitSettings(
                workspace_id=workspace_id,
                platform_fee_rate=Decimal("0.15"),
                payment_fee_rate=Decimal("0.03"),
                payment_fee_fixed=Decimal("0.30"),
                default_fulfillment_cost=Decimal("6.00"),
                default_other_cost=Decimal("0.00"),
            ),
            MarketingFxRate(
                workspace_id=workspace_id,
                source_currency="CNY",
                target_currency="USD",
                rate_date=date(2026, 12, 10),
                rate=Decimal("7.2"),
                source="manual",
            ),
            MarketingProductCostSnapshot(
                workspace_id=workspace_id,
                sku="PET-CUP",
                currency="CNY",
                unit_cogs=Decimal("120"),
                inbound_shipping=Decimal("20"),
                packaging=Decimal("0"),
                other_cost=Decimal("0"),
                effective_from=datetime(2026, 1, 1, tzinfo=timezone.utc),
            ),
            MarketingAttributionTouch(
                workspace_id=workspace_id,
                click_id="click-1",
                marketing_campaign_id=campaign.id,
                provider="youtube",
                account_id="1234567890",
                campaign_external_id="campaign-1",
                ad_external_id="ad-1",
                creative_id="creative-1",
                occurred_at=datetime(2026, 12, 10, 9, tzinfo=timezone.utc),
                expires_at=datetime(2026, 12, 17, 9, tzinfo=timezone.utc),
            ),
        ]
    )
    await db_session.commit()

    first = await upsert_shopify_order_facts(
        db_session,
        user=user,
        channel=channel,
        orders=[_order(order_id="1001", click_id="click-1")],
    )
    second = await upsert_shopify_order_facts(
        db_session,
        user=user,
        channel=channel,
        orders=[_order(order_id="1001", click_id="click-1")],
    )
    await db_session.commit()

    count = (
        await db_session.execute(
            select(func.count()).select_from(MarketingCommerceOrderFact)
        )
    ).scalar_one()
    fact = (
        await db_session.execute(
            select(MarketingCommerceOrderFact).where(
                MarketingCommerceOrderFact.external_order_id == "1001"
            )
        )
    ).scalar_one()

    assert first["upserted"] == 1
    assert second["upserted"] == 1
    assert count == 1
    assert fact.marketing_campaign_id == campaign.id
    assert fact.attribution_type == "confirmed"
    assert fact.creative_id == "creative-1"
    assert fact.net_revenue == Decimal("67.0000")
    assert fact.variable_profit_before_ads == Decimal("23.40")
    assert fact.data_quality == "complete"


@pytest.mark.asyncio
async def test_shopify_order_with_missing_sku_cost_stays_incomplete(
    db_session,
    auth_headers,
):
    user, workspace_id, channel = await _context(db_session)
    db_session.add(
        MarketingProfitSettings(
            workspace_id=workspace_id,
            platform_fee_rate=Decimal("0.15"),
            payment_fee_rate=Decimal("0.03"),
            payment_fee_fixed=Decimal("0.30"),
            default_fulfillment_cost=Decimal("6.00"),
            default_other_cost=Decimal("0.00"),
        )
    )
    await db_session.commit()

    await upsert_shopify_order_facts(
        db_session,
        user=user,
        channel=channel,
        orders=[_order(order_id="1002", click_id="unknown", sku="NO-COST")],
    )
    await db_session.commit()

    fact = (
        await db_session.execute(
            select(MarketingCommerceOrderFact).where(
                MarketingCommerceOrderFact.external_order_id == "1002"
            )
        )
    ).scalar_one()
    assert fact.variable_profit_before_ads is None
    assert fact.data_quality == "incomplete"
    assert "missing_cost" in fact.warnings_json
