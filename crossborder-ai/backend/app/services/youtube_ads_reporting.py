"""Google Ads 日级报表拉取、解析与营销事实落库。"""

from __future__ import annotations

import json
from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.ad_launch import AdLaunchDraft
from app.models.marketing_profit import MarketingAdMetricDailyFact
from app.models.marketing_analytics import MarketingReportingSettings
from app.models.marketing_profit import MarketingFxRate
from app.models.platform_connection import PlatformConnection
from app.models.user import User
from app.services.youtube_ads import (
    GOOGLE_ADS_BASE_URL,
    YouTubeAdsError,
    _google_ads_headers,
    normalize_customer_id,
)
from app.services.youtube_ad_action_adapter import _valid_token


MONEY_QUANT = Decimal("0.0001")


def _decimal(value: Any) -> Decimal:
    """解析 Google Ads 字符串数值，空值为零但缺失由上层质量字段表达。"""

    try:
        return Decimal(str(value or "0"))
    except (TypeError, ValueError):
        return Decimal("0")


def _integer(value: Any) -> int:
    """把平台数值转为非负整数。"""

    try:
        return max(0, int(round(float(value or 0))))
    except (TypeError, ValueError):
        return 0


@dataclass(frozen=True)
class GoogleAdsMetricRow:
    """Google Ads 日级报表解析后的稳定结构。"""

    report_date: date
    account_id: str
    campaign_external_id: str
    ad_group_external_id: str
    ad_external_id: str
    impressions: int
    clicks: int
    spend: Decimal
    conversions: int
    platform_reported_revenue: Decimal
    currency: str
    video_views: int
    video_quartile_25: int
    video_quartile_50: int
    video_quartile_75: int
    video_quartile_100: int
    metadata: dict


def parse_google_ads_metric_rows(
    rows: list[dict],
    *,
    account_id: str,
    currency: str,
) -> list[GoogleAdsMetricRow]:
    """把 Google Ads REST 响应转换为不含店铺收入的广告事实。"""

    parsed: list[GoogleAdsMetricRow] = []
    for row in rows:
        segment_date = str((row.get("segments") or {}).get("date") or "").strip()
        if not segment_date:
            continue
        metrics = row.get("metrics") or {}
        video_views = _integer(metrics.get("videoViews"))
        parsed.append(
            GoogleAdsMetricRow(
                report_date=date.fromisoformat(segment_date),
                account_id=normalize_customer_id(account_id),
                campaign_external_id=str(
                    (row.get("campaign") or {}).get("id") or ""
                ),
                ad_group_external_id=str(
                    (row.get("adGroup") or {}).get("id") or ""
                ),
                ad_external_id=str(
                    ((row.get("adGroupAd") or {}).get("ad") or {}).get("id")
                    or ""
                ),
                impressions=_integer(metrics.get("impressions")),
                clicks=_integer(metrics.get("clicks")),
                spend=(
                    _decimal(metrics.get("costMicros")) / Decimal("1000000")
                ).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP),
                conversions=_integer(metrics.get("conversions")),
                platform_reported_revenue=_decimal(
                    metrics.get("conversionsValue")
                ).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP),
                currency=currency.upper()[:10] or "USD",
                video_views=video_views,
                video_quartile_25=_integer(
                    _decimal(metrics.get("videoQuartileP25Rate"))
                    * Decimal(video_views)
                ),
                video_quartile_50=_integer(
                    _decimal(metrics.get("videoQuartileP50Rate"))
                    * Decimal(video_views)
                ),
                video_quartile_75=_integer(
                    _decimal(metrics.get("videoQuartileP75Rate"))
                    * Decimal(video_views)
                ),
                video_quartile_100=_integer(
                    _decimal(metrics.get("videoQuartileP100Rate"))
                    * Decimal(video_views)
                ),
                metadata={
                    "raw_date": segment_date,
                    "conversions": str(metrics.get("conversions") or "0"),
                },
            )
        )
    return parsed


async def fetch_google_ads_daily_metrics(
    *,
    access_token: str,
    customer_id: str,
    start_date: date,
    end_date: date,
    currency: str,
) -> list[GoogleAdsMetricRow]:
    """通过 Google Ads search 接口读取日级、广告级指标。"""

    normalized_customer = normalize_customer_id(customer_id)
    query = (
        "SELECT campaign.id, ad_group.id, ad_group_ad.ad.id, segments.date, "
        "metrics.impressions, metrics.clicks, metrics.cost_micros, "
        "metrics.conversions, metrics.conversions_value, metrics.video_views, "
        "metrics.video_quartile_p25_rate, metrics.video_quartile_p50_rate, "
        "metrics.video_quartile_p75_rate, metrics.video_quartile_p100_rate "
        "FROM ad_group_ad "
        f"WHERE segments.date BETWEEN '{start_date.isoformat()}' "
        f"AND '{end_date.isoformat()}'"
    )
    version = (settings.GOOGLE_ADS_API_VERSION or "v26").strip()
    url = (
        f"{GOOGLE_ADS_BASE_URL}/{version}/customers/"
        f"{normalized_customer}/googleAds:search"
    )
    rows: list[dict] = []
    page_token = ""
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(60, connect=20)) as client:
            while True:
                payload: dict[str, Any] = {"query": query}
                if page_token:
                    payload["pageToken"] = page_token
                response = await client.post(
                    url,
                    headers=_google_ads_headers(access_token),
                    json=payload,
                )
                if response.status_code != 200:
                    raise YouTubeAdsError(
                        f"读取 Google Ads 报表失败：{response.text[:240]}"
                    )
                body = response.json()
                rows.extend(body.get("results") or [])
                page_token = str(body.get("nextPageToken") or "")
                if not page_token:
                    break
    except httpx.HTTPError as exc:
        raise YouTubeAdsError("连接 Google Ads 报表接口失败") from exc
    return parse_google_ads_metric_rows(
        rows,
        account_id=normalized_customer,
        currency=currency,
    )


async def upsert_youtube_ad_metric_rows(
    db: AsyncSession,
    *,
    user: User,
    workspace_id,
    rows: list[GoogleAdsMetricRow],
    base_currency: str,
    exchange_rate: Decimal,
) -> dict:
    """幂等写入 YouTube 广告事实，并关联投放草稿和营销活动。"""

    campaign_ids = sorted(
        {row.campaign_external_id for row in rows if row.campaign_external_id}
    )
    launches = (
        await db.execute(
            select(AdLaunchDraft).where(
                AdLaunchDraft.user_id == user.id,
                AdLaunchDraft.workspace_id == workspace_id,
                AdLaunchDraft.channel == "youtube",
                AdLaunchDraft.external_campaign_id.in_(campaign_ids),
            )
        )
    ).scalars().all() if campaign_ids else []
    launch_by_campaign = {
        str(item.external_campaign_id): item
        for item in launches
        if item.external_campaign_id
    }
    upserted = 0
    incomplete = 0
    base = base_currency.upper()
    safe_rate = exchange_rate if exchange_rate and exchange_rate > 0 else Decimal("0")

    for row in rows:
        launch = launch_by_campaign.get(row.campaign_external_id)
        source = "youtube_ads_api"
        creative_id = (
            launch.external_creative_id
            if launch is not None and launch.external_creative_id
            else row.ad_external_id
        )
        existing = (
            await db.execute(
                select(MarketingAdMetricDailyFact).where(
                    MarketingAdMetricDailyFact.workspace_id == workspace_id,
                    MarketingAdMetricDailyFact.source == source,
                    MarketingAdMetricDailyFact.report_date == row.report_date,
                    MarketingAdMetricDailyFact.account_id == row.account_id,
                    MarketingAdMetricDailyFact.campaign_external_id
                    == row.campaign_external_id,
                    MarketingAdMetricDailyFact.ad_group_external_id
                    == row.ad_group_external_id,
                    MarketingAdMetricDailyFact.ad_external_id
                    == row.ad_external_id,
                    MarketingAdMetricDailyFact.creative_id == creative_id,
                    MarketingAdMetricDailyFact.currency == row.currency,
                )
            )
        ).scalar_one_or_none()
        warnings: list[str] = []
        if safe_rate <= 0 and row.currency.upper() != base:
            warnings.append("missing_fx")
        fact = existing or MarketingAdMetricDailyFact(
            user_id=user.id,
            workspace_id=workspace_id,
            provider="youtube",
            source=source,
            account_id=row.account_id,
            campaign_external_id=row.campaign_external_id,
            ad_group_external_id=row.ad_group_external_id,
            ad_external_id=row.ad_external_id,
            creative_id=creative_id,
            report_date=row.report_date,
            currency=row.currency,
        )
        fact.marketing_campaign_id = launch.marketing_campaign_id if launch else None
        fact.ad_launch_id = launch.id if launch else None
        fact.video_project_id = (
            launch.creative_video_project_id if launch else None
        )
        fact.base_currency = base
        fact.exchange_rate = safe_rate or Decimal("1")
        fact.impressions = row.impressions
        fact.clicks = row.clicks
        fact.spend = row.spend
        fact.spend_base = (
            (row.spend / safe_rate).quantize(MONEY_QUANT, rounding=ROUND_HALF_UP)
            if safe_rate > 0
            else Decimal("0")
        )
        fact.platform_reported_conversions = row.conversions
        fact.platform_reported_revenue = row.platform_reported_revenue
        fact.platform_reported_revenue_base = (
            (row.platform_reported_revenue / safe_rate).quantize(
                MONEY_QUANT, rounding=ROUND_HALF_UP
            )
            if safe_rate > 0
            else Decimal("0")
        )
        fact.video_views = row.video_views
        fact.video_views_3s = 0
        fact.video_complete_views = row.video_quartile_100
        fact.video_quartile_25 = row.video_quartile_25
        fact.video_quartile_50 = row.video_quartile_50
        fact.video_quartile_75 = row.video_quartile_75
        fact.video_quartile_100 = row.video_quartile_100
        fact.metadata_json = json.dumps(
            row.metadata, ensure_ascii=False, sort_keys=True
        )
        fact.warnings_json = json.dumps(warnings, ensure_ascii=False)
        db.add(fact)
        upserted += 1
        if warnings:
            incomplete += 1

    await db.flush()
    return {"upserted": upserted, "incomplete": incomplete}


async def sync_all_youtube_ad_metrics(
    db: AsyncSession,
    *,
    days: int = 2,
) -> dict:
    """调度器增量同步所有启用的 YouTube 广告账户，并隔离单账户失败。"""

    connections = (
        await db.execute(
            select(PlatformConnection).where(
                PlatformConnection.platform == "youtube_ads",
                PlatformConnection.status == "active",
            )
        )
    ).scalars().all()
    end_date = datetime.now(timezone.utc).date()
    start_date = end_date - timedelta(days=max(1, min(int(days), 30)) - 1)
    summary = {
        "connections_scanned": len(connections),
        "connections_succeeded": 0,
        "connections_failed": 0,
        "facts_upserted": 0,
        "failures": [],
    }
    for connection in connections:
        try:
            metadata = json.loads(connection.metadata_json or "{}")
            customer_id = str(metadata.get("selected_customer_id") or "").strip()
            workspace_id = metadata.get("workspace_id")
            if not customer_id or not workspace_id:
                raise YouTubeAdsError("缺少客户账户或工作区绑定")
            user = await db.get(User, connection.user_id)
            if user is None:
                raise YouTubeAdsError("广告连接所属用户不存在")
            reporting = (
                await db.execute(
                    select(MarketingReportingSettings).where(
                        MarketingReportingSettings.workspace_id == workspace_id
                    )
                )
            ).scalar_one_or_none()
            base_currency = (reporting.base_currency if reporting else "USD").upper()
            currency = _selected_currency(metadata, base_currency)
            if currency == base_currency:
                exchange_rate = Decimal("1")
            else:
                fx = (
                    await db.execute(
                        select(MarketingFxRate)
                        .where(
                            MarketingFxRate.workspace_id == workspace_id,
                            MarketingFxRate.source_currency == currency,
                            MarketingFxRate.target_currency == base_currency,
                            MarketingFxRate.rate_date <= end_date,
                        )
                        .order_by(
                            MarketingFxRate.rate_date.desc(),
                            MarketingFxRate.created_at.desc(),
                        )
                        .limit(1)
                    )
                ).scalar_one_or_none()
                exchange_rate = fx.rate if fx is not None else Decimal("0")
            token = await _valid_token(db, connection)
            rows = await fetch_google_ads_daily_metrics(
                access_token=token,
                customer_id=customer_id,
                start_date=start_date,
                end_date=end_date,
                currency=currency,
            )
            result = await upsert_youtube_ad_metric_rows(
                db,
                user=user,
                workspace_id=workspace_id,
                rows=rows,
                base_currency=base_currency,
                exchange_rate=exchange_rate,
            )
            await db.commit()
            summary["connections_succeeded"] += 1
            summary["facts_upserted"] += int(result["upserted"])
        except Exception as exc:
            await db.rollback()
            summary["connections_failed"] += 1
            summary["failures"].append(
                {
                    "connection_id": str(connection.id),
                    "error": str(exc)[:300],
                }
            )
    return summary


def _selected_currency(metadata: dict, fallback: str) -> str:
    """读取当前选中 Google Ads 账户币种。"""

    selected = str(metadata.get("selected_customer_id") or "")
    for item in metadata.get("ads_accounts") or []:
        if str(item.get("id") or "") == selected:
            return str(item.get("currency_code") or fallback).upper()
    return fallback.upper()
