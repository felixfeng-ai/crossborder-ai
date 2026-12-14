"""营销点击归因链接创建与点击回写。"""

from __future__ import annotations

import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.ad_launch import AdLaunchDraft
from app.models.marketing_profit import MarketingAttributionTouch
from app.models.user import User


class AttributionLinkError(ValueError):
    """可安全返回给用户的归因链接错误。"""


def _tracking_base() -> str:
    """返回公开点击入口的站点根地址。"""

    return (settings.APP_URL or "https://veyaship.com").rstrip("/")


async def create_tracking_link(
    db: AsyncSession,
    *,
    user: User,
    workspace_id,
    launch: AdLaunchDraft,
    destination_url: str,
    attribution_window_days: int = 7,
) -> dict:
    """为投放草稿创建稳定点击标识和第一方跳转链接。"""

    destination = str(destination_url or "").strip()
    parsed = urlsplit(destination)
    if parsed.scheme not in {"https", "http"} or not parsed.netloc:
        raise AttributionLinkError("广告最终落地页必须是完整 HTTP(S) 地址")
    existing = (
        await db.execute(
            select(MarketingAttributionTouch)
            .where(
                MarketingAttributionTouch.workspace_id == workspace_id,
                MarketingAttributionTouch.ad_launch_id == launch.id,
                MarketingAttributionTouch.expires_at > datetime.now(timezone.utc),
            )
            .order_by(MarketingAttributionTouch.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if existing is not None:
        existing.destination_url = destination
        existing.expires_at = now + timedelta(
            days=max(1, int(attribution_window_days))
        )
        touch = existing
    else:
        click_id = secrets.token_urlsafe(24)
        touch = MarketingAttributionTouch(
            workspace_id=workspace_id,
            click_id=click_id,
            marketing_campaign_id=launch.marketing_campaign_id,
            ad_launch_id=launch.id,
            video_project_id=launch.creative_video_project_id,
            provider=launch.channel,
            account_id="",
            campaign_external_id=launch.external_campaign_id or "",
            ad_external_id="",
            creative_id=launch.external_creative_id or "",
            utm_source=launch.channel,
            utm_campaign=str(launch.marketing_campaign_id or launch.id),
            destination_url=destination,
            landing_url="",
            occurred_at=now,
            expires_at=now + timedelta(days=max(1, int(attribution_window_days))),
        )
        db.add(touch)
    await db.flush()
    return {
        "click_id": touch.click_id,
        "tracking_url": (
            f"{_tracking_base()}/api/v1/marketing/attribution/click/"
            f"{touch.click_id}"
        ),
        "destination_url": destination,
        "expires_at": touch.expires_at.isoformat(),
    }


def build_redirect_url(touch: MarketingAttributionTouch) -> str:
    """把点击标识和 UTM 参数附加到卖家最终落地页。"""

    parsed = urlsplit(touch.destination_url)
    query = dict(parse_qsl(parsed.query, keep_blank_values=True))
    query.update(
        {
            "veya_click_id": touch.click_id,
            "utm_source": touch.utm_source or touch.provider,
            "utm_campaign": touch.utm_campaign,
            "utm_content": touch.creative_id,
        }
    )
    return urlunsplit(
        (
            parsed.scheme,
            parsed.netloc,
            parsed.path,
            urlencode(query),
            parsed.fragment,
        )
    )


async def record_tracking_click(
    db: AsyncSession,
    *,
    click_id: str,
) -> tuple[MarketingAttributionTouch, str]:
    """记录公开点击并返回真实落地页；过期链接明确拒绝。"""

    touch = (
        await db.execute(
            select(MarketingAttributionTouch).where(
                MarketingAttributionTouch.click_id == click_id
            )
        )
    ).scalar_one_or_none()
    if touch is None:
        raise AttributionLinkError("归因链接不存在")
    now = datetime.now(timezone.utc)
    expires_at = touch.expires_at
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at <= now:
        raise AttributionLinkError("归因链接已过期")
    touch.click_count += 1
    touch.last_clicked_at = now
    touch.occurred_at = now
    touch.landing_url = touch.destination_url
    return touch, build_redirect_url(touch)
