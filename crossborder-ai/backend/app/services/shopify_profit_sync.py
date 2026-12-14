"""把 Shopify 订单写入营销利润事实层，并完成唯一主归因。"""

from __future__ import annotations

import json
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.crypto import decrypt_value
from app.models.marketing_analytics import MarketingReportingSettings
from app.models.marketing_profit import (
    MarketingAttributionTouch,
    MarketingCommerceOrderFact,
    MarketingFxRate,
    MarketingProductCostSnapshot,
    MarketingProfitSettings,
)
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.shopify_channel import ShopifyChannel
from app.models.user import User
from app.services.marketing_profit_service import (
    OrderProfitInput,
    calculate_order_profit,
)
from app.services.workspaces import ensure_personal_workspace


def _decimal(value: Any) -> Decimal | None:
    """把平台字符串金额安全转换为 Decimal。"""

    if value in (None, ""):
        return None
    try:
        return Decimal(str(value))
    except (TypeError, ValueError):
        return None


def _parse_datetime(value: Any) -> datetime:
    """解析 Shopify ISO 时间，并统一为 UTC 时区。"""

    if isinstance(value, datetime):
        parsed = value
    else:
        text = str(value or "").strip().replace("Z", "+00:00")
        parsed = datetime.fromisoformat(text) if text else datetime.now(timezone.utc)
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def _money_set(value: dict | None) -> Decimal | None:
    """读取 Shopify MoneySet。"""

    if not isinstance(value, dict):
        return None
    money = value.get("shop_money") or value.get("presentment_money") or {}
    return _decimal(money.get("amount")) if isinstance(money, dict) else None


def _refund_total(order: dict) -> Decimal:
    """汇总成功退款交易，避免把失败交易算入退款。"""

    total = Decimal("0")
    for refund in order.get("refunds") or []:
        for transaction in refund.get("transactions") or []:
            if str(transaction.get("kind") or "") != "refund":
                continue
            if str(transaction.get("status") or "success") != "success":
                continue
            total += _decimal(transaction.get("amount")) or Decimal("0")
    return total


def _click_id(order: dict) -> str:
    """从 Checkout 属性读取第一方点击标识。"""

    for item in order.get("note_attributes") or []:
        if str(item.get("name") or "") == "veya_click_id":
            return str(item.get("value") or "").strip()
    query = parse_qs(urlsplit(str(order.get("landing_site") or "")).query)
    values = query.get("veya_click_id") or []
    if values:
        return str(values[0]).strip()
    return ""


async def fetch_shopify_order_by_id(
    channel: ShopifyChannel,
    *,
    order_id: str,
) -> dict | None:
    """按订单 ID 读取用于退款和更新事件的完整利润字段。"""

    domain = str(channel.shop_domain or "").strip()
    if not domain:
        domain = (
            f"{(channel.shop_name or '').replace('.myshopify.com', '').strip()}"
            ".myshopify.com"
        )
    url = (
        f"https://{domain}/admin/api/{settings.SHOPIFY_API_VERSION}"
        f"/orders/{order_id}.json"
    )
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=10)) as client:
            response = await client.get(
                url,
                headers={
                    "X-Shopify-Access-Token": decrypt_value(channel.access_token),
                    "Content-Type": "application/json",
                },
                params={
                    "fields": (
                        "id,created_at,line_items,financial_status,cancelled_at,"
                        "currency,note_attributes,refunds,total_discounts,"
                        "total_tax,total_shipping_price_set,current_total_price,"
                        "landing_site"
                    )
                },
            )
    except httpx.HTTPError as exc:
        raise ValueError("读取 Shopify 订单失败") from exc
    if response.status_code == 404:
        return None
    if response.status_code != 200:
        raise ValueError(
            f"读取 Shopify 订单失败：{response.text[:200]}"
        )
    order = response.json().get("order")
    return order if isinstance(order, dict) else None


async def _fx_rate(
    db: AsyncSession,
    *,
    workspace_id,
    source_currency: str,
    target_currency: str,
    report_date: date,
) -> Decimal | None:
    """读取交易日或最近历史汇率；同币种直接返回 1。"""

    source = source_currency.upper()
    target = target_currency.upper()
    if source == target:
        return Decimal("1")
    row = (
        await db.execute(
            select(MarketingFxRate)
            .where(
                MarketingFxRate.workspace_id == workspace_id,
                MarketingFxRate.source_currency == source,
                MarketingFxRate.target_currency == target,
                MarketingFxRate.rate_date <= report_date,
            )
            .order_by(desc(MarketingFxRate.rate_date), desc(MarketingFxRate.created_at))
            .limit(1)
        )
    ).scalar_one_or_none()
    return row.rate if row is not None else None


async def _sku_cost(
    db: AsyncSession,
    *,
    user: User,
    workspace_id,
    sku: str,
    occurred_at: datetime,
) -> tuple[Decimal, Decimal, str] | None:
    """按订单时间读取有效成本快照，再兼容旧 SKU 当前成本。"""

    snapshot = (
        await db.execute(
            select(MarketingProductCostSnapshot)
            .where(
                MarketingProductCostSnapshot.workspace_id == workspace_id,
                MarketingProductCostSnapshot.sku == sku,
                MarketingProductCostSnapshot.effective_from <= occurred_at,
            )
            .order_by(desc(MarketingProductCostSnapshot.effective_from))
        )
    ).scalars().all()
    for item in snapshot:
        if item.effective_to is None or item.effective_to >= occurred_at:
            return (
                item.unit_cogs,
                item.inbound_shipping + item.packaging + item.other_cost,
                item.currency,
            )

    variant = (
        await db.execute(
            select(ProductVariant).where(
                ProductVariant.user_id == user.id,
                ProductVariant.sku == sku,
                ProductVariant.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if variant is None or variant.cost_price is None:
        return None
    product = await db.get(Product, variant.product_id)
    currency = product.cost_currency if product is not None else "CNY"
    return Decimal(str(variant.cost_price)), Decimal("0"), currency


async def _profit_settings(
    db: AsyncSession,
    *,
    workspace_id,
) -> MarketingProfitSettings | None:
    """读取工作区费用规则；未配置时不伪造零费用。"""

    return (
        await db.execute(
            select(MarketingProfitSettings).where(
                MarketingProfitSettings.workspace_id == workspace_id
            )
        )
    ).scalar_one_or_none()


async def upsert_shopify_order_facts(
    db: AsyncSession,
    *,
    user: User,
    channel: ShopifyChannel,
    orders: list[dict],
) -> dict:
    """幂等写入订单利润事实，一个订单只保存一个主归因。"""

    workspace_id = channel.workspace_id or (await ensure_personal_workspace(db, user)).id
    reporting = (
        await db.execute(
            select(MarketingReportingSettings).where(
                MarketingReportingSettings.workspace_id == workspace_id
            )
        )
    ).scalar_one_or_none()
    base_currency = reporting.base_currency if reporting else "USD"
    settings = await _profit_settings(db, workspace_id=workspace_id)
    upserted = 0
    incomplete = 0

    for order in orders:
        external_order_id = str(order.get("id") or "").strip()
        if not external_order_id:
            continue
        occurred_at = _parse_datetime(order.get("created_at"))
        report_date = occurred_at.date()
        currency = str(order.get("currency") or "USD").upper()
        existing = (
            await db.execute(
                select(MarketingCommerceOrderFact).where(
                    MarketingCommerceOrderFact.workspace_id == workspace_id,
                    MarketingCommerceOrderFact.channel == "shopify",
                    MarketingCommerceOrderFact.external_order_id
                    == external_order_id,
                )
            )
        ).scalar_one_or_none()

        click_id = _click_id(order)
        touch = (
            await db.execute(
                select(MarketingAttributionTouch).where(
                    MarketingAttributionTouch.workspace_id == workspace_id,
                    MarketingAttributionTouch.click_id == click_id,
                    MarketingAttributionTouch.expires_at >= occurred_at,
                )
            )
        ).scalar_one_or_none() if click_id else None

        gross_revenue = Decimal("0")
        cogs_original = Decimal("0")
        inbound_original = Decimal("0")
        cost_currency = "CNY"
        missing_cost = False
        for line in order.get("line_items") or []:
            quantity = max(0, int(line.get("quantity") or 0))
            price = _decimal(line.get("price")) or Decimal("0")
            gross_revenue += price * quantity
            sku = str(line.get("sku") or "").strip()
            cost = await _sku_cost(
                db,
                user=user,
                workspace_id=workspace_id,
                sku=sku,
                occurred_at=occurred_at,
            )
            if cost is None:
                missing_cost = True
                continue
            unit_cogs, inbound, sku_currency = cost
            if cost_currency == "CNY":
                cost_currency = sku_currency
            if sku_currency.upper() != cost_currency.upper():
                missing_cost = True
                continue
            cogs_original += unit_cogs * quantity
            inbound_original += inbound * quantity

        shipping_revenue = _money_set(
            order.get("total_shipping_price_set")
        ) or Decimal("0")
        discount_amount = _decimal(order.get("total_discounts")) or Decimal("0")
        tax_amount = _decimal(order.get("total_tax")) or Decimal("0")
        refund_amount = _refund_total(order)
        revenue_rate = await _fx_rate(
            db,
            workspace_id=workspace_id,
            source_currency=currency,
            target_currency=base_currency,
            report_date=report_date,
        )
        cost_rate = await _fx_rate(
            db,
            workspace_id=workspace_id,
            source_currency=cost_currency,
            target_currency=base_currency,
            report_date=report_date,
        )

        platform_fee = (
            (gross_revenue * settings.platform_fee_rate)
            if settings is not None
            else None
        )
        payment_fee = (
            (
                (gross_revenue + shipping_revenue - discount_amount)
                * settings.payment_fee_rate
                + settings.payment_fee_fixed
            )
            if settings is not None
            else None
        )
        profit = calculate_order_profit(
            OrderProfitInput(
                gross_revenue=gross_revenue,
                shipping_revenue=shipping_revenue,
                discount_amount=discount_amount,
                tax_amount=tax_amount,
                refund_amount=refund_amount,
                cogs_original=None if missing_cost else cogs_original,
                inbound_cost_original=None if missing_cost else inbound_original,
                fulfillment_cost=(
                    settings.default_fulfillment_cost if settings is not None else None
                ),
                platform_fee=platform_fee,
                payment_fee=payment_fee,
                other_cost=(
                    settings.default_other_cost if settings is not None else None
                ),
                revenue_currency=currency,
                cost_currency=cost_currency,
                base_currency=base_currency,
                revenue_exchange_rate=revenue_rate or Decimal("0"),
                cost_exchange_rate=cost_rate or Decimal("0"),
                has_complete_cost=not missing_cost,
                has_complete_fx=revenue_rate is not None and cost_rate is not None,
            )
        )
        warnings = list(profit.warnings)
        if settings is None:
            warnings.append("missing_fee_policy")
        warning_values = sorted(dict.fromkeys(warnings))

        fact = existing or MarketingCommerceOrderFact(
            user_id=user.id,
            workspace_id=workspace_id,
            channel="shopify",
            external_order_id=external_order_id,
            order_created_at=occurred_at,
            report_date=report_date,
        )
        fact.order_created_at = occurred_at
        fact.report_date = report_date
        fact.currency = currency
        fact.base_currency = base_currency
        fact.exchange_rate = revenue_rate or Decimal("0")
        fact.gross_revenue = gross_revenue
        fact.shipping_revenue = shipping_revenue
        fact.discount_amount = discount_amount
        fact.tax_amount = tax_amount
        fact.refund_amount = refund_amount
        fact.cogs_amount = (
            None
            if missing_cost
            else (
                profit.cost_breakdown["cogs"]
                if profit.cost_breakdown["cogs"] is not None
                else None
            )
        )
        fact.inbound_cost_amount = (
            None
            if missing_cost
            else profit.cost_breakdown["inbound_shipping"]
        )
        fact.fulfillment_cost_amount = profit.cost_breakdown["fulfillment"]
        fact.platform_fee_amount = profit.cost_breakdown["platform_fee"]
        fact.payment_fee_amount = profit.cost_breakdown["payment_fee"]
        fact.other_cost_amount = profit.cost_breakdown["other_cost"]
        fact.net_revenue = profit.net_revenue
        fact.variable_profit_before_ads = profit.variable_profit_before_ads
        fact.attribution_type = "confirmed" if touch is not None else "unattributed"
        fact.attribution_status = "attributed" if touch is not None else "unattributed"
        fact.marketing_campaign_id = touch.marketing_campaign_id if touch else None
        fact.ad_launch_id = touch.ad_launch_id if touch else None
        fact.video_project_id = touch.video_project_id if touch else None
        fact.creative_id = touch.creative_id if touch else ""
        fact.click_id = click_id or None
        fact.data_quality = "complete" if not warning_values else "incomplete"
        fact.warnings_json = json.dumps(warning_values, ensure_ascii=False)
        fact.metadata_json = json.dumps(
            {
                "shopify_channel_id": str(channel.id),
                "financial_status": order.get("financial_status"),
                "cost_currency": cost_currency,
            },
            ensure_ascii=False,
            sort_keys=True,
        )
        db.add(fact)
        upserted += 1
        if fact.data_quality != "complete":
            incomplete += 1

    await db.flush()
    return {"upserted": upserted, "incomplete": incomplete}
