"""App 语音业务热词清洗测试。"""

import pytest

from app.models.marketing_campaign import MarketingCampaign
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.shopify_channel import ShopifyChannel
from app.models.user import User
from app.services.speech_context import (
    build_speech_hotwords,
    normalize_speech_hotwords,
)
from app.services.workspaces import ensure_personal_workspace


def test_hotwords_dedupe_limit_and_reject_personal_contacts():
    words = normalize_speech_hotwords(
        ["Shopify", "shopify", "buyer@example.com", "13800138000"],
        [f"keyword-{index}" for index in range(40)],
    )

    assert words[0] == "Shopify"
    assert "shopify" not in words
    assert "buyer@example.com" not in words
    assert "13800138000" not in words
    assert len(words) <= 32


def test_hotwords_keep_business_skus_and_reject_urls():
    words = normalize_speech_hotwords(
        ["SKU-001", "Pet Water Fountain", "https://example.com/item"],
    )
    assert words == ["SKU-001", "Pet Water Fountain"]


def test_rate_limit_defaults_include_voice_windows():
    from app.core.rate_limit import DEFAULT_LIMITS

    assert DEFAULT_LIMITS["voice_transcribe_minute"] == (6, 60)
    assert DEFAULT_LIMITS["voice_transcribe_daily"] == (60, 86400)


@pytest.mark.asyncio
async def test_build_hotwords_reads_only_workspace_business_context(
    db_session,
):
    owner = User(
        email="speech-context@example.com",
        username="speech-context",
        password_hash="not-used",
    )
    db_session.add(owner)
    await db_session.commit()
    workspace = await ensure_personal_workspace(db_session, owner)
    campaign = MarketingCampaign(
        user_id=owner.id,
        workspace_id=workspace.id,
        product_id=None,
        title="Summer Water Fountain",
        objective="conversion",
        platform="tiktok",
        market="US",
        language="en",
        status="planning",
        budget_credits=0,
        spent_credits=0,
        brief_json="{}",
    )
    db_session.add(campaign)
    await db_session.flush()
    db_session.add(
        ShopifyChannel(
            user_id=owner.id,
            workspace_id=workspace.id,
            shop_name="Shop Alpha",
            access_token="encrypted",
            is_active=True,
        )
    )
    product = Product(
        user_id=owner.id,
        workspace_id=workspace.id,
        url="https://example.com/fountain",
        origin_type="own",
        title="Pet Water Fountain",
        image_urls="[]",
        cost_currency="CNY",
    )
    db_session.add(product)
    await db_session.flush()
    db_session.add(
        ProductVariant(
            user_id=owner.id,
            workspace_id=workspace.id,
            product_id=product.id,
            sku="SKU-001",
            is_active=True,
        )
    )
    await db_session.commit()

    hotwords = await build_speech_hotwords(
        db_session,
        workspace_id=workspace.id,
        user_id=owner.id,
        campaign_id=campaign.id,
    )

    assert {"Shopify", "Summer Water Fountain", "Shop Alpha", "Pet Water Fountain", "SKU-001"} <= set(
        hotwords
    )
    assert len(hotwords) <= 32
