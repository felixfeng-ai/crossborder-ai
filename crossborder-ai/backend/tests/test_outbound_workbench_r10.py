"""R10 验证投放准备、积分确认和经营决策联动测试。"""

import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select

from app.models.agent_task import AgentTask
from app.models.marketing_analytics import MarketingDecisionRecommendation
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_profit import MarketingAttributionTouch
from app.models.market_validation import MarketValidationExperiment
from app.models.user import User
from app.models.validation_evidence import ValidationEvidenceEvent
from app.models.workspace_credit_wallet import WorkspaceCreditWallet
from app.services.workspaces import ensure_personal_workspace


def _experiment_payload(**overrides) -> dict:
    """返回可复用的验证实验输入。"""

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
    """返回公开验证页的默认输入。"""

    payload = {
        "title": "便携式咖啡萃取器",
        "headline": "通勤也能稳定喝到一杯好咖啡",
        "description": "留下联系方式，我们会在确认价格与条款后再与你联系。",
        "cta_label": "申请抢先体验",
        "cta_type": "refundable_reservation",
        "privacy_note": "联系方式仅用于本次产品验证。",
    }
    payload.update(overrides)
    return payload


async def _create_experiment(
    client: AsyncClient,
    headers: dict,
    *,
    key: str | None = None,
) -> dict:
    """创建实验并返回响应体。"""

    response = await client.post(
        "/api/v1/market-validations",
        json=_experiment_payload(),
        headers={
            **headers,
            "Idempotency-Key": key or f"r10-{uuid.uuid4().hex}",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


async def _publish_page(
    client: AsyncClient,
    headers: dict,
    experiment_id: str,
) -> dict:
    """生成并发布验证页。"""

    page = await client.put(
        f"/api/v1/market-validations/{experiment_id}/landing-page",
        json=_landing_payload(),
        headers=headers,
    )
    assert page.status_code == 200, page.text
    published = await client.post(
        f"/api/v1/market-validations/{experiment_id}/landing-page/publish",
        headers=headers,
    )
    assert published.status_code == 200, published.text
    return page.json()


@pytest.mark.asyncio
async def test_planned_experiment_is_editable_then_locks_evidence_and_budget(
    client: AsyncClient,
    auth_headers: dict,
):
    """计划态可以调整，进入 running 后目标证据和预算被锁定。"""

    experiment = await _create_experiment(client, auth_headers)
    url = f"/api/v1/market-validations/{experiment['id']}"
    updated = await client.patch(
        url,
        json={
            "product_name": "第二代便携式咖啡萃取器",
            "target_customer": "经常差旅的咖啡爱好者",
            "evidence_target": "preorder",
            "test_budget": 880,
        },
        headers=auth_headers,
    )
    assert updated.status_code == 200, updated.text
    body = updated.json()
    assert body["product_name"] == "第二代便携式咖啡萃取器"
    assert body["evidence_target"] == "preorder"
    assert body["test_budget"] == 880
    assert body["status"] == "planned"

    await _publish_page(client, auth_headers, experiment["id"])
    running = await client.get(url, headers=auth_headers)
    assert running.json()["status"] == "running"

    locked_budget = await client.patch(
        url,
        json={"test_budget": 1000},
        headers=auth_headers,
    )
    locked_evidence = await client.patch(
        url,
        json={"evidence_target": "purchase"},
        headers=auth_headers,
    )
    assert locked_budget.status_code == 409
    assert locked_evidence.status_code == 409
    assert "锁定" in locked_budget.json()["detail"]

    editable = await client.patch(
        url,
        json={"target_customer": "需要稳定通勤咖啡体验的上班族"},
        headers=auth_headers,
    )
    assert editable.status_code == 200


@pytest.mark.asyncio
async def test_validation_campaign_link_is_idempotent_and_workspace_isolated(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    """同一实验重复准备活动只返回同一个活动，其他用户不可访问。"""

    experiment = await _create_experiment(client, auth_headers)
    url = f"/api/v1/market-validations/{experiment['id']}/campaign"

    first = await client.post(url, headers=auth_headers)
    replay = await client.post(url, headers=auth_headers)
    assert first.status_code == 201, first.text
    assert replay.status_code == 200, replay.text
    campaign = first.json()
    assert replay.json()["id"] == campaign["id"]
    assert campaign["objective"] == "market_validation"
    assert campaign["market"] == "US"
    assert campaign["brief"]["validation_experiment_id"] == experiment["id"]

    detail = await client.get(
        f"/api/v1/market-validations/{experiment['id']}",
        headers=auth_headers,
    )
    assert detail.json()["campaign_id"] == campaign["id"]
    campaigns = (
        await db_session.execute(
            select(func.count()).select_from(MarketingCampaign)
        )
    ).scalar_one()
    assert campaigns == 1

    other = await client.post(
        "/api/v1/auth/register",
        json={
            "email": f"other-{uuid.uuid4().hex[:8]}@example.com",
            "username": f"other{uuid.uuid4().hex[:6]}",
            "password": "testpass123",
        },
    )
    assert other.status_code == 201
    forbidden = await client.post(
        url,
        headers={"Authorization": f"Bearer {other.json()['access_token']}"},
    )
    assert forbidden.status_code == 404


@pytest.mark.asyncio
async def test_public_event_keeps_only_valid_same_campaign_click_id(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    """公开事件只保存同工作区、同活动且未过期的真实点击标识。"""

    experiment = await _create_experiment(client, auth_headers)
    campaign_response = await client.post(
        f"/api/v1/market-validations/{experiment['id']}/campaign",
        headers=auth_headers,
    )
    campaign_id = uuid.UUID(campaign_response.json()["id"])
    record = await db_session.get(
        MarketValidationExperiment,
        uuid.UUID(experiment["id"]),
    )
    assert record is not None
    now = datetime.now(timezone.utc)

    second_campaign_response = await client.post(
        "/api/v1/marketing-campaigns",
        json={"title": "另一个营销活动"},
        headers=auth_headers,
    )
    assert second_campaign_response.status_code == 201
    second_campaign_id = uuid.UUID(second_campaign_response.json()["id"])

    for click_id, linked_campaign, expires_at in (
        ("valid-click", campaign_id, now + timedelta(days=2)),
        ("wrong-campaign-click", second_campaign_id, now + timedelta(days=2)),
        ("expired-click", campaign_id, now - timedelta(minutes=1)),
    ):
        db_session.add(
            MarketingAttributionTouch(
                workspace_id=record.workspace_id,
                click_id=click_id,
                marketing_campaign_id=linked_campaign,
                provider="youtube",
                landing_url="https://example.com/v/demo",
                occurred_at=now - timedelta(hours=1),
                expires_at=expires_at,
            )
        )
    await db_session.commit()

    page = await _publish_page(client, auth_headers, experiment["id"])
    events_url = (
        f"/api/v1/public/validations/{page['public_id']}/events"
    )
    for event_type, key, click_id in (
        ("page_view", "valid-view", "valid-click"),
        ("cta_click", "wrong-click", "wrong-campaign-click"),
        ("lead", "expired-click-event", "expired-click"),
        ("lead", "unknown-click-event", "does-not-exist"),
    ):
        response = await client.post(
            events_url,
            json={
                "event_type": event_type,
                "idempotency_key": key,
                "click_id": click_id,
            },
        )
        assert response.status_code == 201, response.text

    stored = {
        event.idempotency_key: event
        for event in (
            await db_session.execute(
                select(ValidationEvidenceEvent).where(
                    ValidationEvidenceEvent.experiment_id == record.id
                )
            )
        ).scalars().all()
    }
    assert stored["valid-view"].click_id == "valid-click"
    assert stored["wrong-click"].click_id is None
    assert stored["expired-click-event"].click_id is None
    assert stored["unknown-click-event"].click_id is None


@pytest.mark.asyncio
async def test_agent_quote_is_side_effect_free_and_run_rechecks_access(
    client: AsyncClient,
    db_session,
):
    """报价不创建任务，套餐和余额变化由真实提交再次校验。"""

    email = f"quote-{uuid.uuid4().hex[:8]}@example.com"
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": f"quote{uuid.uuid4().hex[:6]}",
            "password": "testpass123",
        },
    )
    assert registered.status_code == 201
    headers = {
        "Authorization": f"Bearer {registered.json()['access_token']}"
    }
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    personal_workspace = await ensure_personal_workspace(db_session, user)
    wallet = await db_session.get(
        WorkspaceCreditWallet,
        personal_workspace.id,
    )
    assert wallet is not None

    free_quote = await client.post(
        "/api/v1/agent/quote",
        json={"instruction": "分析咖啡萃取器的出海机会"},
        headers=headers,
    )
    assert free_quote.status_code == 200, free_quote.text
    assert free_quote.json()["estimated_credits"] == 1
    assert free_quote.json()["entitled"] is False
    assert free_quote.json()["can_execute"] is False

    user.plan = "standard"
    user.credits = 0
    wallet.plan_credits = 0
    await db_session.commit()
    no_credit = await client.post(
        "/api/v1/agent/quote",
        json={"instruction": "分析咖啡萃取器的出海机会"},
        headers=headers,
    )
    assert no_credit.json()["entitled"] is True
    assert no_credit.json()["sufficient_credits"] is False
    assert no_credit.json()["can_execute"] is False

    user.credits = 2
    wallet.plan_credits = 2
    await db_session.commit()
    ready = await client.post(
        "/api/v1/agent/quote",
        json={"instruction": "分析咖啡萃取器的出海机会"},
        headers=headers,
    )
    assert ready.json()["available_credits"] == 2
    assert ready.json()["can_execute"] is True
    task_count = (
        await db_session.execute(
            select(func.count()).select_from(AgentTask)
        )
    ).scalar_one()
    assert task_count == 0

    user.credits = 0
    wallet.plan_credits = 0
    await db_session.commit()
    rejected = await client.post(
        "/api/v1/agent/run",
        json={"instruction": "分析咖啡萃取器的出海机会"},
        headers=headers,
    )
    assert rejected.status_code == 402


@pytest.mark.asyncio
async def test_marketing_decision_includes_linked_validation_conclusion(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    """营销决策响应附带实验证据、最近结论和可跳回实验的标识。"""

    experiment = await _create_experiment(client, auth_headers)
    campaign = (
        await client.post(
            f"/api/v1/market-validations/{experiment['id']}/campaign",
            headers=auth_headers,
        )
    ).json()
    page = await _publish_page(client, auth_headers, experiment["id"])
    lead = await client.post(
        f"/api/v1/public/validations/{page['public_id']}/events",
        json={
            "event_type": "lead",
            "idempotency_key": "decision-link-lead",
        },
    )
    assert lead.status_code == 201
    decision_snapshot = await client.post(
        f"/api/v1/market-validations/{experiment['id']}/decisions",
        headers=auth_headers,
    )
    assert decision_snapshot.status_code == 201

    user = (
        await db_session.execute(
            select(User).where(User.email == "test@example.com")
        )
    ).scalar_one()
    record = await db_session.get(
        MarketValidationExperiment,
        uuid.UUID(experiment["id"]),
    )
    assert record is not None
    recommendation = MarketingDecisionRecommendation(
        user_id=user.id,
        workspace_id=record.workspace_id,
        dedupe_key=f"campaign:{campaign['id']}:collect_more_data",
        entity_type="campaign",
        entity_id=campaign["id"],
        marketing_campaign_id=uuid.UUID(campaign["id"]),
        decision_type="collect_more_data",
        severity="info",
        confidence="low",
        status="pending",
        title="便携式咖啡萃取器",
        reason="样本不足",
        recommended_action="继续积累样本",
        evidence_json=json.dumps({"metrics": {}}, ensure_ascii=False),
    )
    db_session.add(recommendation)
    await db_session.commit()

    response = await client.get(
        "/api/v1/marketing/decisions",
        headers=auth_headers,
    )
    assert response.status_code == 200, response.text
    item = next(
        entry
        for entry in response.json()["items"]
        if entry["id"] == str(recommendation.id)
    )
    assert item["validation"]["experiment_id"] == experiment["id"]
    assert item["validation"]["latest_decision"]["decision"] == "adjust"
    assert item["validation"]["evidence_summary"]["total_events"] == 1
