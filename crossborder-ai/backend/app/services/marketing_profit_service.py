"""营销贡献利润计算与日期范围汇总。"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, datetime, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.marketing_analytics import MarketingReportingSettings
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_profit import (
    MarketingAdMetricDailyFact,
    MarketingCommerceOrderFact,
)
from app.services.workspace_scope import workspace_access_filter


MONEY_QUANT = Decimal("0.01")
RATE_QUANT = Decimal("0.00000001")


def _money(value: Decimal | int | float | str | None) -> Decimal | None:
    """把金额统一为两位小数；空值保持为空，禁止静默转成零。"""

    if value is None:
        return None
    return Decimal(str(value)).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)


def _rate(value: Decimal | int | float | str | None) -> Decimal:
    """把汇率统一为八位小数，并拒绝非正数。"""

    parsed = Decimal(str(value if value is not None else "0"))
    if parsed <= 0:
        return Decimal("0")
    return parsed.quantize(RATE_QUANT, rounding=ROUND_HALF_UP)


def _convert_to_base(amount: Decimal | None, rate: Decimal) -> Decimal | None:
    """按“1 基准币等于多少原币”的口径换算金额。"""

    if amount is None or rate <= 0:
        return None
    return _money(amount / rate)


@dataclass(frozen=True)
class OrderProfitInput:
    """订单利润计算所需的完整输入。"""

    gross_revenue: Decimal | None
    shipping_revenue: Decimal | None
    discount_amount: Decimal | None
    tax_amount: Decimal | None
    refund_amount: Decimal | None
    cogs_original: Decimal | None
    inbound_cost_original: Decimal | None
    fulfillment_cost: Decimal | None
    platform_fee: Decimal | None
    payment_fee: Decimal | None
    other_cost: Decimal | None
    revenue_currency: str
    cost_currency: str
    base_currency: str
    revenue_exchange_rate: Decimal
    cost_exchange_rate: Decimal
    has_complete_cost: bool
    has_complete_fx: bool


@dataclass(frozen=True)
class OrderProfitResult:
    """订单利润计算结果及可审计质量信息。"""

    net_revenue: Decimal | None
    variable_profit_before_ads: Decimal | None
    revenue_exchange_rate: Decimal
    cost_exchange_rate: Decimal
    data_quality: str
    warnings: tuple[str, ...]
    cost_breakdown: dict[str, Decimal | None]


def calculate_order_profit(payload: OrderProfitInput) -> OrderProfitResult:
    """按贡献利润公式计算单笔订单，不把缺失成本或汇率当成零。"""

    warnings: list[str] = []
    revenue_rate = _rate(payload.revenue_exchange_rate)
    cost_rate = _rate(payload.cost_exchange_rate)
    if not payload.has_complete_fx or revenue_rate <= 0 or cost_rate <= 0:
        warnings.append("missing_fx")

    gross = _money(payload.gross_revenue) or Decimal("0.00")
    shipping = _money(payload.shipping_revenue) or Decimal("0.00")
    discount = _money(payload.discount_amount) or Decimal("0.00")
    tax = _money(payload.tax_amount) or Decimal("0.00")
    refund = _money(payload.refund_amount) or Decimal("0.00")
    net_revenue_original = gross + shipping - discount - tax - refund
    net_revenue = (
        _convert_to_base(net_revenue_original, revenue_rate)
        if revenue_rate > 0
        else None
    )

    has_missing_cost = (
        not payload.has_complete_cost
        or payload.cogs_original is None
        or payload.inbound_cost_original is None
        or payload.fulfillment_cost is None
        or payload.platform_fee is None
        or payload.payment_fee is None
        or payload.other_cost is None
    )
    if has_missing_cost:
        warnings.append("missing_cost")

    cogs = _convert_to_base(_money(payload.cogs_original), cost_rate)
    inbound = _convert_to_base(_money(payload.inbound_cost_original), cost_rate)
    fulfillment = _convert_to_base(_money(payload.fulfillment_cost), revenue_rate)
    platform_fee = _convert_to_base(_money(payload.platform_fee), revenue_rate)
    payment_fee = _convert_to_base(_money(payload.payment_fee), revenue_rate)
    other_cost = _convert_to_base(_money(payload.other_cost), revenue_rate)
    breakdown = {
        "cogs": cogs,
        "inbound_shipping": inbound,
        "fulfillment": fulfillment,
        "platform_fee": platform_fee,
        "payment_fee": payment_fee,
        "other_cost": other_cost,
    }

    variable_profit: Decimal | None = None
    if net_revenue is not None and not warnings:
        variable_profit = _money(
            net_revenue
            - (cogs or Decimal("0"))
            - (inbound or Decimal("0"))
            - (fulfillment or Decimal("0"))
            - (platform_fee or Decimal("0"))
            - (payment_fee or Decimal("0"))
            - (other_cost or Decimal("0"))
        )

    return OrderProfitResult(
        net_revenue=net_revenue,
        variable_profit_before_ads=variable_profit,
        revenue_exchange_rate=revenue_rate,
        cost_exchange_rate=cost_rate,
        data_quality="complete" if not warnings else "incomplete",
        warnings=tuple(warnings),
        cost_breakdown=breakdown,
    )


def _load_warnings(value: str | None) -> list[str]:
    """安全解析事实表里的质量告警。"""

    try:
        parsed = json.loads(value or "[]")
    except (TypeError, ValueError, json.JSONDecodeError):
        return []
    return [str(item) for item in parsed] if isinstance(parsed, list) else []


async def build_profit_overview(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    from_date: date,
    to_date: date,
) -> dict[str, Any]:
    """按有界日期范围汇总广告花费、订单利润和数据质量。"""

    settings = (
        await db.execute(
            select(MarketingReportingSettings).where(
                MarketingReportingSettings.workspace_id == context.workspace.id
            )
        )
    ).scalar_one_or_none()
    base_currency = settings.base_currency if settings else "USD"

    orders = (
        await db.execute(
            select(MarketingCommerceOrderFact).where(
                workspace_access_filter(MarketingCommerceOrderFact, context),
                MarketingCommerceOrderFact.report_date >= from_date,
                MarketingCommerceOrderFact.report_date <= to_date,
                MarketingCommerceOrderFact.base_currency == base_currency,
            )
        )
    ).scalars().all()
    ad_facts = (
        await db.execute(
            select(MarketingAdMetricDailyFact).where(
                workspace_access_filter(MarketingAdMetricDailyFact, context),
                MarketingAdMetricDailyFact.report_date >= from_date,
                MarketingAdMetricDailyFact.report_date <= to_date,
                MarketingAdMetricDailyFact.base_currency == base_currency,
            )
        )
    ).scalars().all()

    attributed_orders = [
        item
        for item in orders
        if item.attribution_status == "attributed"
        and item.marketing_campaign_id is not None
    ]
    complete_orders = [
        item for item in attributed_orders if item.data_quality == "complete"
    ]
    incomplete_orders = [
        item for item in attributed_orders if item.data_quality != "complete"
    ]
    incomplete_ad_facts = [
        item for item in ad_facts if _load_warnings(item.warnings_json)
    ]
    spend = sum((Decimal(str(item.spend_base or 0)) for item in ad_facts), Decimal("0"))
    net_revenue = sum(
        (Decimal(str(item.net_revenue or 0)) for item in attributed_orders),
        Decimal("0"),
    )
    variable_profit = sum(
        (
            Decimal(str(item.variable_profit_before_ads or 0))
            for item in complete_orders
        ),
        Decimal("0"),
    )

    contribution_profit: Decimal | None = None
    roi: Decimal | None = None
    margin: Decimal | None = None
    if not incomplete_orders and not incomplete_ad_facts:
        contribution_profit = _money(variable_profit - spend)
        if spend > 0:
            roi = (contribution_profit / spend).quantize(
                Decimal("0.0001"), rounding=ROUND_HALF_UP
            )
        if net_revenue > 0:
            margin = (contribution_profit / net_revenue).quantize(
                Decimal("0.0001"), rounding=ROUND_HALF_UP
            )

    roas = (
        (net_revenue / spend).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
        if spend > 0
        else Decimal("0")
    )
    order_count = len(orders)
    attribution_coverage = (
        round(len(attributed_orders) / order_count * 100, 2)
        if order_count
        else 0.0
    )
    missing_cost_orders = [
        item
        for item in incomplete_orders
        if "missing_cost" in _load_warnings(item.warnings_json)
    ]
    warnings: list[str] = []
    if incomplete_orders:
        warnings.append("存在成本或汇率不完整的订单，贡献利润暂不可用")
    if incomplete_ad_facts:
        warnings.append("存在汇率或费用不完整的广告事实，贡献利润暂不可用")
    if ad_facts and not attributed_orders:
        warnings.append("已有广告花费但没有已归因订单")
    if not ad_facts and attributed_orders:
        warnings.append("已有订单但没有匹配的广告花费")
    latest_ad_synced = max(
        (item.updated_at for item in ad_facts if item.updated_at),
        default=None,
    )
    latest_order_updated = max(
        (item.updated_at for item in orders if item.updated_at),
        default=None,
    )
    now = datetime.now(timezone.utc)
    stale_ad = bool(
        latest_ad_synced
        and (
            now
            - (
                latest_ad_synced
                if latest_ad_synced.tzinfo
                else latest_ad_synced.replace(tzinfo=timezone.utc)
            )
        ).total_seconds()
        > 6 * 3600
    )
    if stale_ad:
        warnings.append("广告数据超过 6 小时未更新")

    if not orders and not ad_facts:
        status = "empty"
    elif incomplete_orders or incomplete_ad_facts:
        status = "incomplete"
    elif stale_ad:
        status = "stale"
    elif not ad_facts or not attributed_orders:
        status = "partial"
    else:
        status = "ready"

    campaign_ids = {
        item.marketing_campaign_id
        for item in ad_facts + attributed_orders
        if item.marketing_campaign_id is not None
    }
    campaigns = (
        await db.execute(
            select(MarketingCampaign).where(
                MarketingCampaign.id.in_(campaign_ids),
                workspace_access_filter(MarketingCampaign, context),
            )
        )
    ).scalars().all() if campaign_ids else []
    campaign_titles = {item.id: item.title for item in campaigns}

    def grouped_summary(key_name: str) -> list[dict[str, Any]]:
        """按活动或创意聚合花费和订单利润，并保留组级完整性。"""

        keys = {
            str(getattr(item, key_name) or "")
            for item in ad_facts + attributed_orders
            if str(getattr(item, key_name) or "")
        }
        output: list[dict[str, Any]] = []
        for key in keys:
            group_ads = [
                item for item in ad_facts if str(getattr(item, key_name) or "") == key
            ]
            group_orders = [
                item
                for item in attributed_orders
                if str(getattr(item, key_name) or "") == key
            ]
            group_incomplete_orders = [
                item
                for item in group_orders
                if item.data_quality != "complete"
            ]
            group_incomplete_ads = [
                item for item in group_ads if _load_warnings(item.warnings_json)
            ]
            group_spend = sum(
                (Decimal(str(item.spend_base or 0)) for item in group_ads),
                Decimal("0"),
            )
            group_net_revenue = sum(
                (Decimal(str(item.net_revenue or 0)) for item in group_orders),
                Decimal("0"),
            )
            group_variable_profit = sum(
                (
                    Decimal(str(item.variable_profit_before_ads or 0))
                    for item in group_orders
                    if item.data_quality == "complete"
                ),
                Decimal("0"),
            )
            group_profit = (
                None
                if group_incomplete_orders or group_incomplete_ads
                else _money(group_variable_profit - group_spend)
            )
            group_roas = (
                (group_net_revenue / group_spend).quantize(
                    Decimal("0.0001"), rounding=ROUND_HALF_UP
                )
                if group_spend > 0
                else Decimal("0")
            )
            campaign_id = (
                str(group_orders[0].marketing_campaign_id)
                if group_orders and group_orders[0].marketing_campaign_id
                else (
                    str(group_ads[0].marketing_campaign_id)
                    if group_ads and group_ads[0].marketing_campaign_id
                    else None
                )
            )
            output.append(
                {
                    "campaign_id": campaign_id,
                    "creative_id": (
                        key
                        if key_name == "creative_id"
                        else (group_ads[0].creative_id if group_ads else "")
                    ),
                    "title": (
                        campaign_titles.get(
                            group_ads[0].marketing_campaign_id
                            if group_ads
                            else group_orders[0].marketing_campaign_id
                        )
                        if key_name == "marketing_campaign_id"
                        else key
                    )
                    or "未命名投放",
                    "spend": float(_money(group_spend) or 0),
                    "net_revenue": float(_money(group_net_revenue) or 0),
                    "contribution_profit": (
                        None if group_profit is None else float(group_profit)
                    ),
                    "roas": float(group_roas),
                    "roi": (
                        None
                        if group_profit is None or group_spend <= 0
                        else float(
                            (group_profit / group_spend).quantize(
                                Decimal("0.0001"), rounding=ROUND_HALF_UP
                            )
                        )
                    ),
                    "data_quality": (
                        "incomplete"
                        if group_incomplete_orders or group_incomplete_ads
                        else "complete"
                    ),
                    "order_count": len(group_orders),
                }
            )
        return sorted(
            output,
            key=lambda item: (
                item["contribution_profit"] is not None,
                item["contribution_profit"] or 0,
                item["spend"],
            ),
            reverse=True,
        )

    return {
        "period": {
            "from": from_date.isoformat(),
            "to": to_date.isoformat(),
            "timezone": settings.report_timezone if settings else "UTC",
        },
        "base_currency": base_currency,
        "totals": {
            "spend": float(_money(spend) or 0),
            "net_revenue": float(_money(net_revenue) or 0),
            "variable_profit_before_ads": (
                None if incomplete_orders else float(_money(variable_profit) or 0)
            ),
            "contribution_profit": (
                None
                if contribution_profit is None
                else float(contribution_profit)
            ),
            "contribution_margin_pct": (
                None
                if margin is None
                else float((margin * 100).quantize(Decimal("0.01")))
            ),
            "roas": float(roas),
            "roi": None if roi is None else float(roi),
            "order_count": len(attributed_orders),
        },
        "data_quality": {
            "status": status,
            "attribution_coverage_pct": attribution_coverage,
            "missing_cost_order_count": len(missing_cost_orders),
            "incomplete_order_count": len(incomplete_orders),
            "missing_fx_ad_fact_count": sum(
                1
                for item in incomplete_ad_facts
                if "missing_fx" in _load_warnings(item.warnings_json)
            ),
            "ad_fact_count": len(ad_facts),
            "order_fact_count": len(orders),
            "latest_ad_synced_at": (
                latest_ad_synced.isoformat() if latest_ad_synced else None
            ),
            "latest_order_updated_at": (
                latest_order_updated.isoformat()
                if latest_order_updated
                else None
            ),
            "warnings": warnings,
        },
        "by_campaign": grouped_summary("marketing_campaign_id"),
        "by_creative": grouped_summary("creative_id"),
        "formula_version": "profit-v1",
    }
