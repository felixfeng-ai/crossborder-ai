"""商品全链路旅程与今日最佳动作契约测试。"""

from uuid import UUID

import pytest
from sqlalchemy import select

from app.models.listing_draft import ListingDraft
from app.models.product import Product
from app.models.shopify_channel import ShopifyChannel
from app.models.user import User
from app.models.workspace import Workspace


async def _register(client, db_session, email: str):
    """注册独立用户并返回个人工作区，避免测试间共享经营数据。"""

    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@", 1)[0],
            "password": "testpass123",
        },
    )
    assert response.status_code == 201
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    workspace = (
        await db_session.execute(
            select(Workspace).where(
                Workspace.owner_user_id == user.id,
                Workspace.type == "personal",
            )
        )
    ).scalar_one()
    return headers, user, workspace


def _product(
    *,
    user: User,
    workspace: Workspace,
    title: str | None,
    image: bool = True,
) -> Product:
    """构造最小真实商品，不写入前端演示字段。"""

    image_url = "https://cdn.example.com/product.jpg" if image else None
    return Product(
        user_id=user.id,
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        url=f"https://example.com/products/{title or 'untitled'}",
        title=title,
        main_image_url=image_url,
        image_urls=f'["{image_url}"]' if image_url else "[]",
    )


@pytest.mark.asyncio
async def test_product_journey_points_to_listing_when_product_data_is_ready(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        "journey-listing@example.com",
    )
    product = _product(
        user=user,
        workspace=workspace,
        title="便携咖啡杯",
    )
    db_session.add(product)
    await db_session.commit()

    response = await client.get(
        f"/api/v1/products/{product.id}/journey",
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    stages = {item["id"]: item for item in body["stages"]}
    assert stages["product_ready"]["status"] == "completed"
    assert stages["assets_ready"]["status"] == "completed"
    assert stages["listing_ready"]["status"] == "pending"
    assert stages["compliance_passed"]["status"] == "pending"
    assert body["completion_percent"] == 25
    assert body["next_action"]["id"] == "listing.create"
    assert f"product={product.id}" in body["next_action"]["href"]
    assert "Listing" in " ".join(body["missing_items"])


@pytest.mark.asyncio
async def test_product_journey_blocks_on_listing_compliance_and_hides_other_workspace(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        "journey-compliance@example.com",
    )
    product = _product(
        user=user,
        workspace=workspace,
        title="儿童益智积木",
    )
    db_session.add(product)
    await db_session.flush()
    listing = ListingDraft(
        user_id=user.id,
        workspace_id=workspace.id,
        created_by_user_id=user.id,
        product_id=product.id,
        platform="amazon",
        language="en",
        tone="professional",
        status="blocked",
        title="Best building blocks for kids",
        description="Unverified safety claim",
        bullet_points="[]",
        content_hash="a" * 64,
        compliance_status="block",
        compliance_violations='["极限词"]',
        version=2,
    )
    db_session.add(listing)
    await db_session.commit()

    response = await client.get(
        f"/api/v1/products/{product.id}/journey",
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    stages = {item["id"]: item for item in body["stages"]}
    assert stages["listing_ready"]["status"] == "completed"
    assert stages["compliance_passed"]["status"] == "blocked"
    assert body["next_action"]["id"] == "compliance.fix"
    assert body["next_action"]["blocking"] is True

    outsider_headers, _outsider, _outsider_workspace = await _register(
        client,
        db_session,
        "journey-outsider@example.com",
    )
    hidden = await client.get(
        f"/api/v1/products/{product.id}/journey",
        headers=outsider_headers,
    )
    assert hidden.status_code == 404


@pytest.mark.asyncio
async def test_daily_plan_exposes_ranked_product_next_actions(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        "journey-daily-plan@example.com",
    )
    product = _product(
        user=user,
        workspace=workspace,
        title="",
    )
    db_session.add(product)
    await db_session.commit()

    response = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/daily-plan",
        headers=headers,
    )

    assert response.status_code == 200
    body = response.json()
    assert len(body["next_actions"]) == 1
    action = body["next_actions"][0]
    assert action["id"] == "product.complete_title"
    assert action["product_id"] == str(product.id)
    assert action["kind"] == "decision"
    assert action["href"].endswith(f"/app/products/{product.id}")
    assert action["expected_outcome"]
    assert action["risk_note"]
    assert action["decision_prompt"]


@pytest.mark.asyncio
async def test_product_journey_counts_workspace_shopify_channel(
    client,
    db_session,
):
    """Shopify 店铺使用独立渠道表，旅程不能只看 PlatformConnection。"""

    headers, user, workspace = await _register(
        client,
        db_session,
        "journey-shopify-channel@example.com",
    )
    product = _product(
        user=user,
        workspace=workspace,
        title="独立站桌面收纳",
    )
    channel = ShopifyChannel(
        user_id=user.id,
        workspace_id=workspace.id,
        shop_name="storage-demo.myshopify.com",
        access_token="encrypted-test-token",
        is_active=True,
    )
    db_session.add_all([product, channel])
    await db_session.commit()

    response = await client.get(
        f"/api/v1/products/{product.id}/journey",
        headers=headers,
    )

    assert response.status_code == 200
    stages = {item["id"]: item for item in response.json()["stages"]}
    assert "SHOPIFY" in stages["channel_ready"]["detail"]


@pytest.mark.asyncio
async def test_daily_plan_offers_real_start_action_without_products(
    client,
    db_session,
):
    headers, _user, workspace = await _register(
        client,
        db_session,
        "journey-empty-daily-plan@example.com",
    )

    response = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/daily-plan",
        headers=headers,
    )

    assert response.status_code == 200
    actions = response.json()["next_actions"]
    assert len(actions) == 1
    assert actions[0]["id"] == "product.create_first"
    assert actions[0]["href"] == "/app/products"
    assert actions[0]["product_id"] is None
    assert actions[0]["expected_outcome"]
    assert actions[0]["decision_prompt"]
