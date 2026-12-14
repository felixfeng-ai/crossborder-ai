"""把广告和订单利润事实物化为可查询的日级利润事实。"""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.marketing_profit import (
    MarketingAdMetricDailyFact,
    MarketingCommerceOrderFact,
    MarketingProfitDailyFact,
)


MONEY_QUANT = Decimal("0.0001")


def _warnings(value: str | None) -> list[str]:
    """解析事实质量告警。"""

    try:
        parsed = json.loads(value or "[]")
    except (TypeError, ValueError, json.JSONDecodeError):
        return []
    return [str(item) for item in parsed] if isinstance(parsed, list) else []


async def materialize_marketing_profit_facts(
    db: AsyncSession,
    *,
    workspace_id,
    from_date: date,
    to_date: date,
) -> dict:
    """按活动、投放、创意和日期幂等生成贡献利润日事实。"""

    if to_date < from_date:
        raise ValueError("结束日期不能早于开始日期")
    ad_facts = (
        await db.execute(
            select(MarketingAdMetricDailyFact).where(
                MarketingAdMetricDailyFact.workspace_id == workspace_id,
                MarketingAdMetricDailyFact.report_date >= from_date,
                MarketingAdMetricDailyFact.report_date <= to_date,
            )
        )
    ).scalars().all()
    orders = (
        await db.execute(
            select(MarketingCommerceOrderFact).where(
                MarketingCommerceOrderFact.workspace_id == workspace_id,
                MarketingCommerceOrderFact.report_date >= from_date,
                MarketingCommerceOrderFact.report_date <= to_date,
                MarketingCommerceOrderFact.attribution_status == "attributed",
            )
        )
    ).scalars().all()

    grouped: dict[tuple, dict] = defaultdict(
        lambda: {
            "spend": Decimal("0"),
            "net_revenue": Decimal("0"),
            "variable_profit": Decimal("0"),
            "warnings": set(),
            "incomplete": False,
            "base_currency": "USD",
        }
    )
    for item in ad_facts:
        key = (
            item.marketing_campaign_id,
            item.ad_launch_id,
            item.creative_id,
            item.report_date,
        )
        bucket = grouped[key]
        bucket["spend"] += Decimal(str(item.spend_base or 0))
        bucket["base_currency"] = item.base_currency
        warnings = _warnings(item.warnings_json)
        bucket["warnings"].update(warnings)
        bucket["incomplete"] = bucket["incomplete"] or bool(warnings)
    for item in orders:
        key = (
            item.marketing_campaign_id,
            item.ad_launch_id,
            item.creative_id,
            item.report_date,
        )
        bucket = grouped[key]
        bucket["net_revenue"] += Decimal(str(item.net_revenue or 0))
        bucket["base_currency"] = item.base_currency
        warnings = _warnings(item.warnings_json)
        bucket["warnings"].update(warnings)
        bucket["incomplete"] = bucket["incomplete"] or item.data_quality != "complete"
        if item.variable_profit_before_ads is not None:
            bucket["variable_profit"] += Decimal(
                str(item.variable_profit_before_ads)
            )

    active_keys: set[tuple] = set()
    upserted = 0
    incomplete = 0
    for key, values in grouped.items():
        campaign_id, ad_launch_id, creative_id, report_date = key
        if campaign_id is None:
            continue
        active_keys.add(key)
        conditions = [
            MarketingProfitDailyFact.workspace_id == workspace_id,
            MarketingProfitDailyFact.marketing_campaign_id == campaign_id,
            MarketingProfitDailyFact.report_date == report_date,
            MarketingProfitDailyFact.creative_id == creative_id,
            MarketingProfitDailyFact.base_currency == values["base_currency"],
        ]
        conditions.append(
            MarketingProfitDailyFact.ad_launch_id.is_(None)
            if ad_launch_id is None
            else MarketingProfitDailyFact.ad_launch_id == ad_launch_id
        )
        fact = (
            await db.execute(
                select(MarketingProfitDailyFact).where(*conditions)
            )
        ).scalar_one_or_none()
        fact = fact or MarketingProfitDailyFact(
            workspace_id=workspace_id,
            marketing_campaign_id=campaign_id,
            ad_launch_id=ad_launch_id,
            creative_id=creative_id,
            report_date=report_date,
            base_currency=values["base_currency"],
        )
        spend = values["spend"].quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
        net_revenue = values["net_revenue"].quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        variable_profit = values["variable_profit"].quantize(
            MONEY_QUANT, rounding=ROUND_HALF_UP
        )
        contribution = (
            None
            if values["incomplete"]
            else (variable_profit - spend).quantize(
                MONEY_QUANT, rounding=ROUND_HALF_UP
            )
        )
        fact.spend = spend
        fact.net_revenue = net_revenue
        fact.variable_profit_before_ads = (
            None if values["incomplete"] else variable_profit
        )
        fact.contribution_profit = contribution
        fact.roas = (
            (net_revenue / spend).quantize(
                MONEY_QUANT, rounding=ROUND_HALF_UP
            )
            if spend > 0
            else Decimal("0")
        )
        fact.roi = (
            (contribution / spend).quantize(
                MONEY_QUANT, rounding=ROUND_HALF_UP
            )
            if contribution is not None and spend > 0
            else None
        )
        fact.data_quality = "incomplete" if values["incomplete"] else "complete"
        fact.warnings_json = json.dumps(
            sorted(values["warnings"]), ensure_ascii=False
        )
        fact.formula_version = "profit-v1"
        db.add(fact)
        upserted += 1
        if values["incomplete"]:
            incomplete += 1

    existing_rows = (
        await db.execute(
            select(MarketingProfitDailyFact).where(
                MarketingProfitDailyFact.workspace_id == workspace_id,
                MarketingProfitDailyFact.report_date >= from_date,
                MarketingProfitDailyFact.report_date <= to_date,
            )
        )
    ).scalars().all()
    removed = 0
    for row in existing_rows:
        key = (
            row.marketing_campaign_id,
            row.ad_launch_id,
            row.creative_id,
            row.report_date,
        )
        if key not in active_keys:
            await db.delete(row)
            removed += 1
    await db.flush()
    return {
        "upserted": upserted,
        "incomplete": incomplete,
        "removed": removed,
        "from_date": from_date.isoformat(),
        "to_date": to_date.isoformat(),
    }
