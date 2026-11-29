"""出海机会验证实验的行为测试。"""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.models.product import Product
from app.models.user import User
from app.models.workspace import WorkspaceMember


def _payload(**overrides) -> dict:
    payload = {
        "product_id": None,
        "product_name": "便携式咖啡萃取器",
        "product_type": "hardware",
        "market": "US",
        "language": "en",
        "price_amount": 129,
        "price_currency": "USD",
        "target_customer": "每天通勤但不想放弃手冲咖啡的上班族",
        "hypothesis": "用户愿意为通勤场景中的稳定浓缩咖啡体验支付 129 美元",
        "evidence_target": "refundable_reservation",
        "primary_channel": "both",
        "test_budget": 1200,
        "test_budget_currency": "USD",
    }
    payload.update(overrides)
    return payload


async def _user_and_workspace(db_session, email: str = "test@example.com"):
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    membership = (
        await db_session.execute(
            select(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
        )
    ).scalar_one()
    return user, membership.workspace_id


@pytest.mark.asyncio
async def test_create_hardware_validation_generates_typed_plan(
    client: AsyncClient,
    auth_headers: dict,
):
    response = await client.post(
        "/api/v1/market-validations",
        json=_payload(),
        headers={**auth_headers, "Idempotency-Key": "hardware-validation-1"},
    )

    assert response.status_code == 201
    experiment = response.json()
    assert experiment["status"] == "planned"
    assert experiment["evidence_target"] == "refundable_reservation"
    assert experiment["plan"]["evidence_level"] == "E3"
    assert experiment["plan"]["primary_action"] == "可退款预订"
    assert len(experiment["plan"]["creative_angles"]) == 3
    assert experiment["plan"]["stop_condition"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("product_type", "primary_action"),
    [
        ("physical_product", "预购或购买"),
        ("beauty", "样品申请或预购"),
        ("software", "试用激活或预约演示"),
        ("service", "预约咨询或试点申请"),
    ],
)
async def test_product_type_selects_matching_action(
    client: AsyncClient,
    auth_headers: dict,
    product_type: str,
    primary_action: str,
):
    response = await client.post(
        "/api/v1/market-validations",
        json=_payload(product_type=product_type),
        headers={
            **auth_headers,
            "Idempotency-Key": f"type-{product_type}",
        },
    )

    assert response.status_code == 201
    assert response.json()["plan"]["primary_action"] == primary_action


@pytest.mark.asyncio
async def test_same_idempotency_key_returns_existing_experiment(
    client: AsyncClient,
    auth_headers: dict,
):
    headers = {**auth_headers, "Idempotency-Key": "validation-stable-key"}
    first = await client.post(
        "/api/v1/market-validations",
        json=_payload(),
        headers=headers,
    )
    second = await client.post(
        "/api/v1/market-validations",
        json=_payload(),
        headers=headers,
    )

    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json()["id"] == first.json()["id"]


@pytest.mark.asyncio
async def test_same_key_with_different_content_conflicts(
    client: AsyncClient,
    auth_headers: dict,
):
    headers = {**auth_headers, "Idempotency-Key": "validation-conflict-key"}
    first = await client.post(
        "/api/v1/market-validations",
        json=_payload(),
        headers=headers,
    )
    second = await client.post(
        "/api/v1/market-validations",
        json=_payload(test_budget=3000),
        headers=headers,
    )

    assert first.status_code == 201
    assert second.status_code == 409


@pytest.mark.asyncio
async def test_owned_product_can_be_attached_and_listed(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _user_and_workspace(db_session)
    product = Product(
        user_id=user.id,
        workspace_id=workspace_id,
        created_by_user_id=user.id,
        url=f"https://example.com/{uuid.uuid4()}",
        title="便携式咖啡萃取器",
        price=520,
        cost_currency="CNY",
    )
    db_session.add(product)
    await db_session.commit()
    await db_session.refresh(product)

    created = await client.post(
        "/api/v1/market-validations",
        json=_payload(product_id=str(product.id)),
        headers={**auth_headers, "Idempotency-Key": "owned-product"},
    )
    assert created.status_code == 201
    assert created.json()["product_id"] == str(product.id)

    listed = await client.get("/api/v1/market-validations", headers=auth_headers)
    assert listed.status_code == 200
    assert listed.json()["total"] == 1

    detail = await client.get(
        f"/api/v1/market-validations/{created.json()['id']}",
        headers=auth_headers,
    )
    assert detail.status_code == 200
    assert detail.json()["product_name"] == product.title


@pytest.mark.asyncio
async def test_unknown_product_is_rejected(
    client: AsyncClient,
    auth_headers: dict,
):
    response = await client.post(
        "/api/v1/market-validations",
        json=_payload(product_id=str(uuid.uuid4())),
        headers={**auth_headers, "Idempotency-Key": "unknown-product"},
    )

    assert response.status_code == 404
    assert "商品" in response.json()["detail"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("payload", "headers", "status_code"),
    [
        (
            _payload(evidence_target="invalid"),
            {"Idempotency-Key": "invalid-evidence"},
            422,
        ),
        (
            _payload(test_budget=0),
            {"Idempotency-Key": "invalid-budget"},
            422,
        ),
        (_payload(), {}, 400),
    ],
)
async def test_invalid_validation_input_is_rejected(
    client: AsyncClient,
    auth_headers: dict,
    payload: dict,
    headers: dict,
    status_code: int,
):
    response = await client.post(
        "/api/v1/market-validations",
        json=payload,
        headers={**auth_headers, **headers},
    )

    assert response.status_code == status_code

