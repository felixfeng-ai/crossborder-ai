"""营销事实归一化、跨活动汇总与报表设置。"""

import json
from collections import defaultdict
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.marketing_analytics import (
    MarketingPerformanceDailyFact,
    MarketingReportingSettings,
)
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_distribution import MarketingPerformanceSnapshot
from app.models.user import User
from app.services.workspace_scope import workspace_access_filter


DEFAULT_SETTINGS = {
    "base_currency": "USD",
    "report_timezone": "UTC",
    "attribution_window_days": 7,
    "default_cac_ceiling": 0,
    "default_roas_floor": 1.5,
    "minimum_sample_clicks": 20,
    "minimum_sample_impressions": 500,
}


async def get_or_create_reporting_settings(
    db: AsyncSession,
    context: WorkspaceContext,
) -> MarketingReportingSettings:
    """读取工作区报表设置；首次访问时创建保守默认值。"""

    settings = (
        await db.execute(
            select(MarketingReportingSettings).where(
                MarketingReportingSettings.workspace_id == context.workspace.id
            )
        )
    ).scalar_one_or_none()
    if settings is None:
        settings = MarketingReportingSettings(
            workspace_id=context.workspace.id,
            **DEFAULT_SETTINGS,
        )
        db.add(settings)
        await db.flush()
    return settings


def serialize_reporting_settings(settings: MarketingReportingSettings) -> dict:
    """输出前端稳定报表设置契约。"""

    return {
        "base_currency": settings.base_currency,
        "report_timezone": settings.report_timezone,
        "attribution_window_days": settings.attribution_window_days,
        "default_cac_ceiling": settings.default_cac_ceiling,
        "default_roas_floor": settings.default_roas_floor,
        "minimum_sample_clicks": settings.minimum_sample_clicks,
        "minimum_sample_impressions": settings.minimum_sample_impressions,
        "updated_at": settings.updated_at.isoformat() if settings.updated_at else None,
    }


def aggregate_metrics(facts: list[MarketingPerformanceDailyFact]) -> dict[str, Any]:
    """统一计算营销指标，禁止调用方自行重复公式。"""

    impressions = sum(item.impressions for item in facts)
    clicks = sum(item.clicks for item in facts)
    spend = round(sum(item.spend for item in facts), 2)
    revenue = round(
        sum(
            item.platform_revenue + item.store_confirmed_revenue
            for item in facts
        ),
        2,
    )
    orders = sum(item.orders for item in facts)
    conversions = sum(item.conversions for item in facts)
    leads = sum(item.leads for item in facts)
    reservations = sum(item.reservations for item in facts)
    trials = sum(item.trials for item in facts)
    return {
        "impressions": impressions,
        "clicks": clicks,
        "spend": spend,
        "revenue": revenue,
        "orders": orders,
        "conversions": conversions,
        "leads": leads,
        "reservations": reservations,
        "trials": trials,
        "ctr": round(clicks / impressions * 100, 2) if impressions else 0,
        "cvr": round(orders / clicks * 100, 2) if clicks else 0,
        "roas": round(revenue / spend, 2) if spend else 0,
    }


async def refresh_marketing_facts(
    db: AsyncSession,
    *,
    current_user: User,
    context: WorkspaceContext,
) -> dict:
    """把旧的活动效果快照归一化并幂等写入统一事实表。"""

    snapshots = (
        await db.execute(
            select(MarketingPerformanceSnapshot).where(
                workspace_access_filter(MarketingPerformanceSnapshot, context),
                # Shopify 订单已进入利润事实层，旧的 30 天累计快照
                # 不能再伪装成日事实重复累加。
                MarketingPerformanceSnapshot.source != "shopify_orders",
            )
        )
    ).scalars().all()
    campaign_ids = {
        item.campaign_id for item in snapshots if item.campaign_id is not None
    }
    campaigns = {}
    if campaign_ids:
        campaign_rows = (
            await db.execute(
                select(MarketingCampaign).where(
                    MarketingCampaign.id.in_(campaign_ids),
                    workspace_access_filter(MarketingCampaign, context),
                )
            )
        ).scalars().all()
        campaigns = {item.id: item for item in campaign_rows}

    grouped: dict[tuple, dict] = defaultdict(
        lambda: {
            "impressions": 0,
            "clicks": 0,
            "spend": 0.0,
            "orders": 0,
            "conversions": 0,
            "revenue": 0.0,
        }
    )
    for snapshot in snapshots:
        report_date = snapshot.period_end.date()
        key = (
            snapshot.platform,
            snapshot.source,
            report_date,
            f"internal:{snapshot.campaign_id}",
            snapshot.scope_key or "",
            snapshot.currency,
            snapshot.campaign_id,
        )
        bucket = grouped[key]
        bucket["impressions"] += snapshot.impressions
        bucket["clicks"] += snapshot.clicks
        bucket["spend"] += snapshot.spend
        bucket["orders"] += snapshot.orders
        bucket["conversions"] += snapshot.conversions
        bucket["revenue"] += snapshot.revenue

    upserted = 0
    for key, values in grouped.items():
        (
            channel,
            source,
            report_date,
            campaign_external_id,
            creative_id,
            currency,
            campaign_id,
        ) = key
        existing = (
            await db.execute(
                select(MarketingPerformanceDailyFact).where(
                    MarketingPerformanceDailyFact.workspace_id == context.workspace.id,
                    MarketingPerformanceDailyFact.source == source,
                    MarketingPerformanceDailyFact.report_date == report_date,
                    MarketingPerformanceDailyFact.account_id == "",
                    MarketingPerformanceDailyFact.campaign_external_id
                    == campaign_external_id,
                    MarketingPerformanceDailyFact.ad_group_external_id == "",
                    MarketingPerformanceDailyFact.ad_external_id == "",
                    MarketingPerformanceDailyFact.creative_id == creative_id,
                    MarketingPerformanceDailyFact.currency == currency,
                )
            )
        ).scalar_one_or_none()
        campaign = campaigns.get(campaign_id)
        fact = existing or MarketingPerformanceDailyFact(
            user_id=current_user.id,
            workspace_id=context.workspace.id,
            report_date=report_date,
            report_timezone="UTC",
            channel=channel,
            source=source,
            account_id="",
            campaign_external_id=campaign_external_id,
            ad_group_external_id="",
            ad_external_id="",
            creative_type="copy" if creative_id else "unknown",
            creative_id=creative_id,
            marketing_campaign_id=campaign_id,
            market=campaign.market if campaign else "",
            product_id=campaign.product_id if campaign else None,
            currency=currency,
            metadata_json=json.dumps(
                {"legacy_snapshot": True},
                ensure_ascii=False,
                sort_keys=True,
            ),
        )
        fact.impressions = int(values["impressions"])
        fact.clicks = int(values["clicks"])
        fact.spend = round(float(values["spend"]), 2)
        fact.orders = int(values["orders"])
        fact.conversions = int(values["conversions"])
        fact.platform_revenue = round(float(values["revenue"]), 2)
        fact.store_confirmed_revenue = 0
        if existing is None:
            db.add(fact)
        upserted += 1
    await db.flush()
    return {
        "source_snapshots": len(snapshots),
        "facts_upserted": upserted,
    }


async def build_marketing_overview(
    db: AsyncSession,
    *,
    current_user: User,
    context: WorkspaceContext,
) -> dict:
    """生成跨活动、跨渠道的营销概览与数据健康状态。"""

    facts = (
        await db.execute(
            select(MarketingPerformanceDailyFact)
            .where(
                workspace_access_filter(MarketingPerformanceDailyFact, context),
            )
            .order_by(desc(MarketingPerformanceDailyFact.report_date))
        )
    ).scalars().all()
    totals = aggregate_metrics(list(facts))
    by_channel = []
    for channel in sorted({item.channel for item in facts}):
        channel_facts = [item for item in facts if item.channel == channel]
        by_channel.append({
            "channel": channel,
            **aggregate_metrics(channel_facts),
        })

    latest_updated = max(
        (item.updated_at for item in facts if item.updated_at),
        default=None,
    )
    if latest_updated is not None and latest_updated.tzinfo is None:
        latest_updated = latest_updated.replace(tzinfo=timezone.utc)
    warnings = []
    if not facts:
        status = "empty"
        warnings.append("尚无营销事实数据，请导入广告报表或录入效果")
    elif latest_updated and (
        datetime.now(timezone.utc) - latest_updated
    ).total_seconds() > 48 * 3600:
        status = "stale"
        warnings.append("营销数据超过 48 小时未更新")
    else:
        status = "healthy"

    return {
        "totals": totals,
        "by_channel": by_channel,
        "fact_count": len(facts),
        "data_health": {
            "status": status,
            "latest_synced_at": latest_updated.isoformat() if latest_updated else None,
            "warnings": warnings,
        },
    }

