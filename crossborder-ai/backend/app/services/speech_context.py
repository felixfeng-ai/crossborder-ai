"""App 语音识别的业务热词上下文。

只读取工作区内的非敏感业务名词，不查询客户姓名、邮箱、电话或地址。
"""

from __future__ import annotations

import re
from collections.abc import Iterable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.marketing_campaign import MarketingCampaign
from app.models.platform_connection import PlatformConnection
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.shopify_channel import ShopifyChannel


MAX_SPEECH_HOTWORDS = 32

STATIC_BUSINESS_HOTWORDS = (
    "Shopify",
    "Temu",
    "TikTok Shop",
    "Amazon",
    "1688",
    "SKU",
    "ASIN",
    "FBA",
    "FBM",
    "listing",
    "妥投",
    "履约",
)

_EMAIL_RE = re.compile(r"\S+@\S+")
_PHONE_RE = re.compile(r"^\+?\d{7,}$")
_URL_RE = re.compile(r"^[a-z][a-z0-9+.-]*://", re.IGNORECASE)


def _safe_hotword(value: object) -> str:
    """过滤联系方式、URL 和过长文本，保留可安全注入的短词。"""

    text = re.sub(r"\s+", " ", str(value or "")).strip()
    if len(text) < 2 or len(text) > 40:
        return ""
    if _EMAIL_RE.search(text) or _PHONE_RE.fullmatch(text) or _URL_RE.match(text):
        return ""
    return text


def normalize_speech_hotwords(*groups: Iterable[object]) -> list[str]:
    """合并、去重并限制热词数量，保持稳定顺序。"""

    words: list[str] = []
    seen: set[str] = set()
    for group in groups:
        for item in group:
            safe = _safe_hotword(item)
            key = safe.casefold()
            if not safe or key in seen:
                continue
            words.append(safe)
            seen.add(key)
            if len(words) >= MAX_SPEECH_HOTWORDS:
                return words
    return words


async def build_speech_hotwords(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    user_id: UUID,
    campaign_id: UUID | None = None,
) -> list[str]:
    """按当前工作区上下文构建安全热词，最多 32 个。"""

    campaign_terms: list[str] = []
    if campaign_id is not None:
        campaign_title = (
            await db.execute(
                select(MarketingCampaign.title).where(
                    MarketingCampaign.id == campaign_id,
                    MarketingCampaign.workspace_id == workspace_id,
                )
            )
        ).scalar_one_or_none()
        if campaign_title:
            campaign_terms.append(campaign_title)

    shop_terms = (
        await db.execute(
            select(ShopifyChannel.shop_name)
            .where(
                ShopifyChannel.workspace_id == workspace_id,
                ShopifyChannel.is_active.is_(True),
            )
            .order_by(ShopifyChannel.updated_at.desc())
            .limit(8)
        )
    ).scalars().all()
    product_terms = (
        await db.execute(
            select(Product.title)
            .where(
                Product.workspace_id == workspace_id,
                Product.title.is_not(None),
            )
            .order_by(Product.created_at.desc())
            .limit(12)
        )
    ).scalars().all()
    sku_terms = (
        await db.execute(
            select(ProductVariant.sku)
            .where(
                ProductVariant.workspace_id == workspace_id,
                ProductVariant.is_active.is_(True),
            )
            .order_by(ProductVariant.updated_at.desc())
            .limit(12)
        )
    ).scalars().all()
    connection_terms = (
        await db.execute(
            select(PlatformConnection.account_name)
            .where(
                PlatformConnection.user_id == user_id,
                PlatformConnection.status == "active",
            )
            .order_by(PlatformConnection.updated_at.desc())
            .limit(8)
        )
    ).scalars().all()

    return normalize_speech_hotwords(
        STATIC_BUSINESS_HOTWORDS,
        campaign_terms,
        shop_terms,
        product_terms,
        sku_terms,
        connection_terms,
    )
