"""出海验证的公开页、证据回收和决策快照闭环测试。"""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.models.market_validation import MarketValidationExperiment
def _payload(**overrides) -> dict:
    """返回一条硬件出海验证实验的默认输入。"""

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


def _landing_payload(**overrides) -> dict:
    """返回验证页内容的默认输入。"""

    payload = {
        "title": "便携式咖啡萃取器 · 美国市场验证",
        "headline": "通勤也能稳定喝到一杯好咖啡",
        "description": "我们正在验证通勤人群是否愿意为便携浓缩咖啡体验付费。",
        "cta_label": "申请可退款预订",
        "cta_type": "refundable_reservation",
        "privacy_note": "联系方式仅用于本次产品验证。",
    }
    payload.update(overrides)
    return payload


async def _create_experiment(
    client: AsyncClient,
    auth_headers: dict,
    *,
    key: str = "validation-evidence-experiment",
    **overrides,
) -> dict:
    """创建一个验证实验并返回响应体。"""

    response = await client.post(
        "/api/v1/market-validations",
        json=_payload(**overrides),
        headers={**auth_headers, "Idempotency-Key": key},
    )
    assert response.status_code == 201
    return response.json()


@pytest.mark.asyncio
async def test_landing_page_publish_public_events_and_detail_summary(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    """生成验证页、发布、回收公开事件后，工作区能看到完整证据摘要。"""

    experiment = await _create_experiment(client, auth_headers)
    experiment_id = experiment["id"]

    landing = await client.put(
        f"/api/v1/market-validations/{experiment_id}/landing-page",
        json=_landing_payload(
            hero_image_url="https://cdn.example.com/coffee.webp"
        ),
        headers=auth_headers,
    )
    assert landing.status_code == 200
    page = landing.json()
    assert page["status"] == "draft"
    assert page["public_path"] == f"/v/{page['public_id']}"

    hidden = await client.get(
        f"/api/v1/public/validations/{page['public_id']}"
    )
    assert hidden.status_code == 404

    published = await client.post(
        f"/api/v1/market-validations/{experiment_id}/landing-page/publish",
        headers=auth_headers,
    )
    assert published.status_code == 200
    assert published.json()["status"] == "published"

    public_page = await client.get(
        f"/api/v1/public/validations/{page['public_id']}"
    )
    assert public_page.status_code == 200
    public_payload = public_page.json()
    assert public_payload["title"] == _landing_payload()["title"]
    assert public_payload["experiment_id"] == experiment_id
    assert public_payload["language"] == "en"
    assert (
        public_payload["hero_image_url"]
        == "https://cdn.example.com/coffee.webp"
    )
    assert "workspace_id" not in public_payload

    first_view = await client.post(
        f"/api/v1/public/validations/{page['public_id']}/events",
        json={
            "event_type": "page_view",
            "idempotency_key": "view-1",
        },
    )
    replay_view = await client.post(
        f"/api/v1/public/validations/{page['public_id']}/events",
        json={
            "event_type": "page_view",
            "idempotency_key": "view-1",
        },
    )
    click = await client.post(
        f"/api/v1/public/validations/{page['public_id']}/events",
        json={
            "event_type": "cta_click",
            "idempotency_key": "click-1",
        },
    )
    lead_email = "buyer@example.com"
    lead = await client.post(
        f"/api/v1/public/validations/{page['public_id']}/events",
        json={
            "event_type": "lead",
            "idempotency_key": "lead-1",
            "contact_email": lead_email,
            "contact_name": "Alex",
            "contact_message": "愿意参加首批试用",
        },
    )
    assert first_view.status_code == 201
    assert replay_view.status_code == 200
    assert replay_view.json()["id"] == first_view.json()["id"]
    assert click.status_code == 201
    assert lead.status_code == 201
    assert lead_email not in lead.text

    from app.models.validation_evidence import ValidationEvidenceEvent

    stored_event = (
        await db_session.execute(
            select(ValidationEvidenceEvent).where(
                ValidationEvidenceEvent.idempotency_key == "lead-1"
            )
        )
    ).scalar_one()
    assert stored_event.contact_encrypted != lead_email
    assert stored_event.contact_encrypted.startswith("enc:")

    evidence = await client.get(
        f"/api/v1/market-validations/{experiment_id}/evidence",
        headers=auth_headers,
    )
    assert evidence.status_code == 200
    evidence_body = evidence.json()
    assert evidence_body["summary"]["total_events"] == 3
    assert evidence_body["summary"]["by_level"]["E0"] == 1
    assert evidence_body["summary"]["by_level"]["E1"] == 1
    assert evidence_body["summary"]["by_level"]["E2"] == 1
    assert lead_email not in evidence.text

    detail = await client.get(
        f"/api/v1/market-validations/{experiment_id}",
        headers=auth_headers,
    )
    assert detail.status_code == 200
    assert detail.json()["landing_page"]["status"] == "published"
    assert detail.json()["evidence_summary"]["total_events"] == 3


@pytest.mark.asyncio
async def test_manual_proof_unlocks_target_and_decision_snapshot(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    """人工证据必须先有凭证才计入目标，决策快照要持久化。"""

    experiment = await _create_experiment(
        client,
        auth_headers,
        key="manual-proof-experiment",
    )
    experiment_id = experiment["id"]

    unverified = await client.post(
        f"/api/v1/market-validations/{experiment_id}/evidence",
        json={
            "event_type": "refundable_reservation",
            "cost_amount": 180,
            "cost_currency": "USD",
            "note": "线下口述，尚未上传凭证",
        },
        headers={
            **auth_headers,
            "Idempotency-Key": "manual-unverified",
        },
    )
    assert unverified.status_code == 201
    assert unverified.json()["verification_status"] == "unverified"

    first_decision = await client.post(
        f"/api/v1/market-validations/{experiment_id}/decisions",
        headers=auth_headers,
    )
    assert first_decision.status_code == 201
    assert first_decision.json()["decision"] == "insufficient_data"

    documented = await client.post(
        f"/api/v1/market-validations/{experiment_id}/evidence",
        json={
            "event_type": "refundable_reservation",
            "cost_amount": 180,
            "cost_currency": "USD",
            "proof_url": "https://example.com/order-proof.png",
            "note": "已收到一笔可退款预订",
        },
        headers={
            **auth_headers,
            "Idempotency-Key": "manual-documented",
        },
    )
    assert documented.status_code == 201
    assert documented.json()["verification_status"] == "documented"

    second_decision = await client.post(
        f"/api/v1/market-validations/{experiment_id}/decisions",
        headers=auth_headers,
    )
    assert second_decision.status_code == 201
    decision = second_decision.json()
    assert decision["decision"] == "continue"
    assert decision["summary"]["target_met"] is True
    assert decision["summary"]["qualified_events"] == 1
    assert "目标证据" in decision["rationale"]

    from app.models.validation_evidence import ValidationDecisionSnapshot

    stored_experiment = (
        await db_session.execute(
            select(MarketValidationExperiment).where(
                MarketValidationExperiment.id == uuid.UUID(experiment_id)
            )
        )
    ).scalar_one()
    assert stored_experiment.status == "completed"
    stored_decision = (
        await db_session.execute(
            select(ValidationDecisionSnapshot).where(
                ValidationDecisionSnapshot.experiment_id
                == uuid.UUID(experiment_id)
            )
        )
    ).scalars().all()
    assert len(stored_decision) == 2


@pytest.mark.asyncio
async def test_budget_exhaustion_without_target_returns_stop(
    client: AsyncClient,
    auth_headers: dict,
):
    """预算耗尽但未达到付费证据门槛时，应明确建议停止。"""

    experiment = await _create_experiment(
        client,
        auth_headers,
        key="budget-stop-experiment",
        evidence_target="purchase",
    )
    experiment_id = experiment["id"]

    evidence = await client.post(
        f"/api/v1/market-validations/{experiment_id}/evidence",
        json={
            "event_type": "lead",
            "cost_amount": 1200,
            "cost_currency": "USD",
            "proof_url": "https://example.com/ad-spend.png",
            "note": "测试预算已用完，仅有留资",
        },
        headers={
            **auth_headers,
            "Idempotency-Key": "budget-spent-lead",
        },
    )
    assert evidence.status_code == 201

    decision = await client.post(
        f"/api/v1/market-validations/{experiment_id}/decisions",
        headers=auth_headers,
    )
    assert decision.status_code == 201
    body = decision.json()
    assert body["decision"] == "stop"
    assert body["summary"]["budget_spent"] == 1200
    assert "预算" in body["rationale"]


@pytest.mark.asyncio
async def test_validation_evidence_is_workspace_isolated_and_unpublish_hides_page(
    client: AsyncClient,
    auth_headers: dict,
):
    """其他账号不能读取实验，下架后公开页立即不可访问。"""

    experiment = await _create_experiment(
        client,
        auth_headers,
        key="isolation-experiment",
    )
    experiment_id = experiment["id"]
    landing = await client.put(
        f"/api/v1/market-validations/{experiment_id}/landing-page",
        json=_landing_payload(),
        headers=auth_headers,
    )
    public_id = landing.json()["public_id"]
    await client.post(
        f"/api/v1/market-validations/{experiment_id}/landing-page/publish",
        headers=auth_headers,
    )

    second_user = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "other@example.com",
            "username": "otheruser",
            "password": "testpass123",
        },
    )
    assert second_user.status_code == 201
    other_headers = {
        "Authorization": f"Bearer {second_user.json()['access_token']}"
    }

    hidden_evidence = await client.get(
        f"/api/v1/market-validations/{experiment_id}/evidence",
        headers=other_headers,
    )
    assert hidden_evidence.status_code == 404

    unpublished = await client.post(
        f"/api/v1/market-validations/{experiment_id}/landing-page/unpublish",
        headers=auth_headers,
    )
    assert unpublished.status_code == 200
    assert unpublished.json()["status"] == "draft"

    hidden_page = await client.get(
        f"/api/v1/public/validations/{public_id}"
    )
    hidden_event = await client.post(
        f"/api/v1/public/validations/{public_id}/events",
        json={
            "event_type": "page_view",
            "idempotency_key": "after-unpublish",
        },
    )
    assert hidden_page.status_code == 404
    assert hidden_event.status_code == 404


@pytest.mark.asyncio
async def test_public_event_rejects_non_public_event_type(
    client: AsyncClient,
    auth_headers: dict,
):
    """公开页不能提交购买或预订等高级证据，避免伪造自动转化。"""

    experiment = await _create_experiment(
        client,
        auth_headers,
        key="public-event-whitelist",
    )
    page = await client.put(
        f"/api/v1/market-validations/{experiment['id']}/landing-page",
        json=_landing_payload(),
        headers=auth_headers,
    )
    await client.post(
        f"/api/v1/market-validations/{experiment['id']}/landing-page/publish",
        headers=auth_headers,
    )

    response = await client.post(
        f"/api/v1/public/validations/{page.json()['public_id']}/events",
        json={
            "event_type": "purchase",
            "idempotency_key": "forged-purchase",
        },
    )
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_manual_evidence_idempotency_and_validation_rules(
    client: AsyncClient,
    auth_headers: dict,
):
    """人工补录必须带幂等键，并区分重放与同键冲突。"""

    experiment = await _create_experiment(
        client,
        auth_headers,
        key="manual-idempotency-experiment",
    )
    url = f"/api/v1/market-validations/{experiment['id']}/evidence"

    missing_key = await client.post(
        url,
        json={"event_type": "preorder"},
        headers=auth_headers,
    )
    assert missing_key.status_code == 400

    invalid_proof = await client.post(
        url,
        json={
            "event_type": "preorder",
            "proof_url": "javascript:alert(1)",
        },
        headers={**auth_headers, "Idempotency-Key": "invalid-proof"},
    )
    assert invalid_proof.status_code == 422

    headers = {**auth_headers, "Idempotency-Key": "manual-preorder-1"}
    created = await client.post(
        url,
        json={"event_type": "preorder", "note": "已登记预购"},
        headers=headers,
    )
    replayed = await client.post(
        url,
        json={"event_type": "preorder", "note": "已登记预购"},
        headers=headers,
    )
    conflict = await client.post(
        url,
        json={"event_type": "purchase", "note": "同键不同证据"},
        headers=headers,
    )
    assert created.status_code == 201
    assert replayed.status_code == 200
    assert replayed.json()["id"] == created.json()["id"]
    assert conflict.status_code == 409


@pytest.mark.asyncio
async def test_public_event_rejects_contact_on_view_and_same_key_event_conflict(
    client: AsyncClient,
    auth_headers: dict,
):
    """浏览事件不能夹带联系方式，同幂等键不能改写成另一种事件。"""

    experiment = await _create_experiment(
        client,
        auth_headers,
        key="public-event-edge-experiment",
    )
    page = await client.put(
        f"/api/v1/market-validations/{experiment['id']}/landing-page",
        json=_landing_payload(),
        headers=auth_headers,
    )
    await client.post(
        f"/api/v1/market-validations/{experiment['id']}/landing-page/publish",
        headers=auth_headers,
    )
    url = f"/api/v1/public/validations/{page.json()['public_id']}/events"

    contact_on_view = await client.post(
        url,
        json={
            "event_type": "page_view",
            "idempotency_key": "view-with-contact",
            "contact_email": "buyer@example.com",
        },
    )
    first = await client.post(
        url,
        json={
            "event_type": "page_view",
            "idempotency_key": "same-public-key",
        },
    )
    conflict = await client.post(
        url,
        json={
            "event_type": "cta_click",
            "idempotency_key": "same-public-key",
        },
    )
    assert contact_on_view.status_code == 422
    assert first.status_code == 201
    assert conflict.status_code == 409


@pytest.mark.asyncio
async def test_landing_page_requires_generation_before_publish_and_valid_cta(
    client: AsyncClient,
    auth_headers: dict,
):
    """未生成验证页时不能发布，CTA 类型必须来自平台白名单。"""

    experiment = await _create_experiment(
        client,
        auth_headers,
        key="landing-page-edge-experiment",
    )
    base = f"/api/v1/market-validations/{experiment['id']}/landing-page"

    publish_missing = await client.post(
        f"{base}/publish",
        headers=auth_headers,
    )
    unpublish_missing = await client.post(
        f"{base}/unpublish",
        headers=auth_headers,
    )
    invalid_cta = await client.put(
        base,
        json=_landing_payload(cta_type="free_money"),
        headers=auth_headers,
    )
    invalid_hero = await client.put(
        base,
        json=_landing_payload(hero_image_url="javascript:alert(1)"),
        headers=auth_headers,
    )
    assert publish_missing.status_code == 404
    assert unpublish_missing.status_code == 404
    assert invalid_cta.status_code == 422
    assert invalid_hero.status_code == 422


@pytest.mark.asyncio
async def test_decision_engine_suggests_adjust_for_early_interest(
    client: AsyncClient,
    auth_headers: dict,
):
    """有留资但尚未达到付费证据时，只建议调整，不夸大成交结论。"""

    experiment = await _create_experiment(
        client,
        auth_headers,
        key="early-interest-experiment",
        evidence_target="purchase",
    )
    page = await client.put(
        f"/api/v1/market-validations/{experiment['id']}/landing-page",
        json=_landing_payload(cta_type="purchase"),
        headers=auth_headers,
    )
    await client.post(
        f"/api/v1/market-validations/{experiment['id']}/landing-page/publish",
        headers=auth_headers,
    )
    await client.post(
        f"/api/v1/public/validations/{page.json()['public_id']}/events",
        json={
            "event_type": "lead",
            "idempotency_key": "early-interest-lead",
            "contact_email": "interest@example.com",
        },
    )

    decision = await client.post(
        f"/api/v1/market-validations/{experiment['id']}/decisions",
        headers=auth_headers,
    )
    assert decision.status_code == 201
    assert decision.json()["decision"] == "adjust"
    assert "初步兴趣" in decision.json()["rationale"]
