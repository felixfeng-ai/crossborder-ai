"""R11 验证实验到 YouTube 受控投放闭环测试。"""

import json
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.core.crypto import encrypt_value
from app.models.action_run import ActionRun
from app.models.ad_launch import AdLaunchDraft
from app.models.image_asset import ImageAsset
from app.models.marketing_profit import (
    MarketingAdMetricDailyFact,
    MarketingAttributionTouch,
)
from app.models.marketing_video import MarketingVideoProject
from app.models.market_validation import MarketValidationExperiment
from app.models.platform_connection import PlatformConnection
from app.models.user import User
from app.models.validation_evidence import ValidationLandingPage
from app.models.workspace_credit_wallet import WorkspaceCreditWallet
from app.services.action_runtime import ActionExecution
from app.services.marketing_video_agent import build_fallback_marketing_plan
from app.services.youtube_ad_action_adapter import YouTubeAdActionAdapter
from app.services.workspaces import ensure_personal_workspace


def _experiment_payload(**overrides) -> dict:
    """返回面向 YouTube 的验证实验默认输入。"""

    payload = {
        "product_id": None,
        "product_name": "Northwind 便携咖啡萃取器",
        "product_type": "hardware",
        "market": "US",
        "language": "en",
        "price_amount": 129,
        "price_currency": "USD",
        "target_customer": "每天通勤的咖啡爱好者",
        "hypothesis": "用户愿意支付 129 美元获得稳定通勤咖啡体验",
        "evidence_target": "refundable_reservation",
        "primary_channel": "youtube",
        "test_budget": 1000,
        "test_budget_currency": "USD",
    }
    payload.update(overrides)
    return payload


def _landing_payload() -> dict:
    """返回公开验证页默认内容。"""

    return {
        "title": "Northwind 便携咖啡萃取器",
        "headline": "通勤路上也能稳定喝到好咖啡",
        "description": "留下联系方式，确认价格与条款后再开放首批体验。",
        "cta_label": "申请抢先体验",
        "cta_type": "refundable_reservation",
        "privacy_note": "联系方式仅用于本次产品验证。",
    }


def _draft_payload(
    project_id: str,
    experiment_id: str,
    **overrides,
) -> dict:
    """返回关联验证实验的投放草稿输入。"""

    payload = {
        "channel": "youtube",
        "title": "Northwind 通勤场景验证",
        "objective": "traffic",
        "creative_video_project_id": project_id,
        "validation_experiment_id": experiment_id,
        "market": "US",
        "language": "en",
        "daily_budget": 50,
        "currency": "USD",
        "duration_days": 2,
        "audience": {
            "country_codes": ["US"],
            "age_min": 24,
            "age_max": 54,
            "languages": ["en"],
            "interests": ["coffee"],
            "exclusions": [],
        },
        "budget_confirmed": True,
        "audience_confirmed": True,
    }
    payload.update(overrides)
    return payload


async def _seed_validation_delivery(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
    *,
    budget: float = 1000,
):
    """创建已发布验证页、关联活动和已完成视频。"""

    created = await client.post(
        "/api/v1/market-validations",
        json=_experiment_payload(test_budget=budget),
        headers={
            **auth_headers,
            "Idempotency-Key": f"r11-{uuid.uuid4().hex}",
        },
    )
    assert created.status_code == 201, created.text
    experiment_id = created.json()["id"]
    campaign = await client.post(
        f"/api/v1/market-validations/{experiment_id}/campaign",
        headers=auth_headers,
    )
    assert campaign.status_code == 201, campaign.text
    page = await client.put(
        f"/api/v1/market-validations/{experiment_id}/landing-page",
        json=_landing_payload(),
        headers=auth_headers,
    )
    assert page.status_code == 200, page.text
    published = await client.post(
        f"/api/v1/market-validations/{experiment_id}/landing-page/publish",
        headers=auth_headers,
    )
    assert published.status_code == 200, published.text
    experiment = await db_session.get(
        MarketValidationExperiment,
        uuid.UUID(experiment_id),
    )
    assert experiment is not None
    project = MarketingVideoProject(
        user_id=experiment.user_id,
        workspace_id=experiment.workspace_id,
        campaign_id=experiment.campaign_id,
        title="Northwind 通勤咖啡验证视频",
        product_name="Northwind 便携咖啡萃取器",
        idea="展示通勤路上稳定萃取一杯浓缩咖啡",
        platform="youtube",
        market="US",
        language="en",
        duration=15,
        template_id="presenter_demo",
        mode="creative",
        model="test-video-model",
        resolution="480P",
        status="succeeded",
        brief_json="{}",
        final_storage_key="preview/northwind.mp4",
    )
    db_session.add(project)
    await db_session.commit()
    await db_session.refresh(project)
    return {
        "experiment_id": experiment_id,
        "campaign_id": campaign.json()["id"],
        "public_id": page.json()["public_id"],
        "project_id": str(project.id),
        "workspace_id": experiment.workspace_id,
        "user_id": experiment.user_id,
    }


async def _create_linked_draft(
    client: AsyncClient,
    auth_headers: dict,
    seed: dict,
    **overrides,
) -> dict:
    """创建关联验证实验的投放草稿。"""

    response = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(
            seed["project_id"],
            seed["experiment_id"],
            **overrides,
        ),
        headers={
            **auth_headers,
            "Idempotency-Key": f"draft-{uuid.uuid4().hex}",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def _seed_provider_connection(
    db_session,
    *,
    user_id,
    workspace_id,
) -> PlatformConnection:
    """写入一个已选 Google Ads 账户的测试连接。"""

    connection = PlatformConnection(
        user_id=user_id,
        platform="youtube_ads",
        account_name="Northwind YouTube",
        external_account_id="channel-r11",
        credentials=encrypt_value(
            '{"access_token":"token-r11","refresh_token":"refresh-r11","expires_at":9999999999}'
        ),
        status="active",
        metadata_json=json.dumps(
            {
                "workspace_id": str(workspace_id),
                "selected_channel_id": "channel-r11",
                "selected_customer_id": "1234567890",
                "ads_accounts": [
                    {"id": "1234567890", "currency_code": "USD"}
                ],
            },
            ensure_ascii=False,
        ),
    )
    db_session.add(connection)
    return connection


@pytest.mark.asyncio
async def test_linked_draft_enforces_validation_market_currency_and_budget(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    """投放草稿关联实验并受市场、币种和总预算硬约束。"""

    seed = await _seed_validation_delivery(
        client,
        db_session,
        auth_headers,
        budget=300,
    )
    first = await _create_linked_draft(client, auth_headers, seed)
    assert first["validation_experiment_id"] == seed["experiment_id"]
    assert first["marketing_campaign_id"] == seed["campaign_id"]
    assert first["validation"]["remaining_budget"] == 200

    wrong_currency = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(seed["project_id"], seed["experiment_id"], currency="EUR"),
        headers={
            **auth_headers,
            "Idempotency-Key": f"draft-currency-{uuid.uuid4().hex}",
        },
    )
    assert wrong_currency.status_code == 400
    assert "币种" in wrong_currency.json()["detail"]

    over_budget = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(
            seed["project_id"],
            seed["experiment_id"],
            daily_budget=120,
            duration_days=2,
        ),
        headers={
            **auth_headers,
            "Idempotency-Key": f"draft-budget-{uuid.uuid4().hex}",
        },
    )
    assert over_budget.status_code == 409
    assert "预算" in over_budget.json()["detail"]

    detail = await client.get(
        f"/api/v1/ad-launches/{first['id']}",
        headers=auth_headers,
    )
    assert detail.status_code == 200
    assert detail.json()["validation"]["experiment_id"] == seed["experiment_id"]
    listed = await client.get(
        "/api/v1/ad-launches",
        params={"validation_experiment_id": seed["experiment_id"]},
        headers=auth_headers,
    )
    assert [item["id"] for item in listed.json()["items"]] == [first["id"]]

    experiment_detail = await client.get(
        f"/api/v1/market-validations/{seed['experiment_id']}",
        headers=auth_headers,
    )
    delivery = experiment_detail.json()["delivery"]
    assert delivery["linked_draft_count"] == 1
    assert delivery["committed_budget"] == 100
    assert delivery["remaining_budget"] == 200


@pytest.mark.asyncio
async def test_marketing_video_project_persists_validation_campaign(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
    monkeypatch,
):
    """视频工作台携带验证实验直接创建项目并保存活动关联。"""

    seed = await _seed_validation_delivery(client, db_session, auth_headers)
    user = (
        await db_session.execute(select(User).where(User.email == "test@example.com"))
    ).scalar_one()
    user.plan = "professional"
    personal = await ensure_personal_workspace(db_session, user)
    wallet = await db_session.get(WorkspaceCreditWallet, personal.id)
    assert wallet is not None
    wallet.plan_credits = 20
    wallet.purchased_credits = 0
    asset = ImageAsset(
        user_id=user.id,
        workspace_id=seed["workspace_id"],
        name="Northwind 主图",
        kind="upload",
        storage_key=f"{user.id}/northwind.png",
        content_type="image/png",
        width=800,
        height=800,
        file_size=1024,
    )
    db_session.add(asset)
    await db_session.commit()
    await db_session.refresh(asset)

    async def fake_plan(**kwargs):
        return build_fallback_marketing_plan(
            idea=kwargs["idea"],
            product_name=kwargs["product_name"],
            platform=kwargs["platform"],
            market=kwargs["market"],
            language=kwargs["language"],
            duration=kwargs["duration"],
            template_id=kwargs["template_id"],
        )

    monkeypatch.setattr(
        "app.routers.marketing_videos.generate_marketing_plan",
        fake_plan,
    )
    response = await client.post(
        "/api/v1/marketing-videos/projects",
        json={
            "source_asset_id": str(asset.id),
            "idea": "直接为验证实验生成通勤咖啡视频",
            "product_name": "Northwind 便携咖啡萃取器",
            "platform": "youtube",
            "market": "US",
            "language": "en",
            "duration": 15,
            "template_id": "presenter_demo",
            "validation_experiment_id": seed["experiment_id"],
        },
        headers={
            **auth_headers,
            "Idempotency-Key": f"video-r11-{uuid.uuid4().hex}",
        },
    )
    assert response.status_code == 201, response.text
    body = response.json()
    assert body["campaign_id"] == seed["campaign_id"]
    project = await db_session.get(MarketingVideoProject, uuid.UUID(body["id"]))
    assert project is not None
    assert str(project.campaign_id) == seed["campaign_id"]


@pytest.mark.asyncio
async def test_youtube_build_uses_published_validation_page_and_tracking(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
    monkeypatch,
):
    """暂停草稿必须落到已发布验证页，并经过第一方点击入口。"""

    seed = await _seed_validation_delivery(client, db_session, auth_headers)
    draft_response = await _create_linked_draft(client, auth_headers, seed)
    draft = await db_session.get(AdLaunchDraft, uuid.UUID(draft_response["id"]))
    assert draft is not None
    draft.external_creative_id = "youtube-video-r11"
    draft.status = "video_uploaded"
    _seed_provider_connection(
        db_session,
        user_id=seed["user_id"],
        workspace_id=seed["workspace_id"],
    )
    await db_session.commit()
    captured: dict = {}

    async def fake_mutate(**kwargs):
        captured.update(kwargs)
        return {
            "mutateOperationResponses": [
                {
                    "campaignResult": {
                        "resourceName": "customers/1234567890/campaigns/9001"
                    }
                },
                {
                    "adGroupResult": {
                        "resourceName": "customers/1234567890/adGroups/8001"
                    }
                },
            ]
        }

    async def fake_token(*args, **kwargs):
        return "token-r11"

    monkeypatch.setattr("app.routers.youtube_ads.mutate_google_ads", fake_mutate)
    monkeypatch.setattr("app.routers.youtube_ads._valid_access_token", fake_token)
    built = await client.post(
        "/api/v1/ad-launches/youtube/build",
        json={"draft_id": draft_response["id"], "mode": "paused"},
        headers=auth_headers,
    )
    assert built.status_code == 200, built.text
    assert built.json()["campaign_id"] == "9001"
    campaign_statuses = [
        operation["campaignOperation"]["create"]["status"]
        for operation in captured["operations"]
        if "campaignOperation" in operation
    ]
    assert campaign_statuses == ["PAUSED"]
    touch = (
        await db_session.execute(
            select(MarketingAttributionTouch).where(
                MarketingAttributionTouch.ad_launch_id == draft.id
            )
        )
    ).scalar_one()
    assert touch.destination_url.endswith(f"/v/{seed['public_id']}")

    page = (
        await db_session.execute(
            select(ValidationLandingPage).where(
                ValidationLandingPage.experiment_id
                == uuid.UUID(seed["experiment_id"])
            )
        )
    ).scalar_one()
    page.status = "draft"
    draft.status = "video_uploaded"
    draft.external_campaign_id = None
    await db_session.commit()
    hidden = await client.post(
        "/api/v1/ad-launches/youtube/build",
        json={"draft_id": draft_response["id"], "mode": "paused"},
        headers=auth_headers,
    )
    assert hidden.status_code == 400
    assert "验证页" in hidden.json()["detail"]


@pytest.mark.asyncio
async def test_activation_action_is_idempotent_and_budget_guarded(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    """启用与改预算走 ActionRun，预算超限在创建动作前拒绝。"""

    seed = await _seed_validation_delivery(client, db_session, auth_headers)
    draft_response = await _create_linked_draft(client, auth_headers, seed)
    draft = await db_session.get(AdLaunchDraft, uuid.UUID(draft_response["id"]))
    assert draft is not None
    draft.status = "paused_ready"
    draft.provider_status = "PAUSED"
    draft.external_campaign_id = "9001"
    draft.external_ad_group_id = "8001"
    draft.external_creative_id = "youtube-video-r11"
    await db_session.commit()

    key = f"activate-{uuid.uuid4().hex}"
    headers = {**auth_headers, "Idempotency-Key": key}
    payload = {
        "action": "activate",
        "budget_confirmed": True,
        "audience_confirmed": True,
        "confirm": True,
    }
    first = await client.post(
        f"/api/v1/ad-launches/{draft_response['id']}/actions",
        json=payload,
        headers=headers,
    )
    replay = await client.post(
        f"/api/v1/ad-launches/{draft_response['id']}/actions",
        json=payload,
        headers=headers,
    )
    assert first.status_code == 202, first.text
    assert replay.status_code == 202, replay.text
    assert replay.json()["action_run_id"] == first.json()["action_run_id"]
    assert first.json()["status"] == "queued"
    run = await db_session.get(ActionRun, uuid.UUID(first.json()["action_run_id"]))
    assert run is not None
    assert run.confirmed_by_user_id == seed["user_id"]
    data = json.loads(run.input_json)
    assert data["daily_budget_cap"] == "50"
    assert data["validation_experiment_id"] == seed["experiment_id"]

    too_high = await client.post(
        f"/api/v1/ad-launches/{draft_response['id']}/actions",
        json={
            "action": "update_budget",
            "daily_budget": 600,
            "max_daily_budget": 600,
            "budget_confirmed": True,
            "audience_confirmed": True,
            "confirm": True,
        },
        headers={
            **auth_headers,
            "Idempotency-Key": f"budget-high-{uuid.uuid4().hex}",
        },
    )
    assert too_high.status_code == 409
    assert "预算" in too_high.json()["detail"]


@pytest.mark.asyncio
async def test_sync_status_and_provider_verification_update_draft(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
    monkeypatch,
):
    """状态同步和动作回读都必须更新草稿真实平台状态。"""

    seed = await _seed_validation_delivery(client, db_session, auth_headers)
    draft_response = await _create_linked_draft(client, auth_headers, seed)
    draft = await db_session.get(AdLaunchDraft, uuid.UUID(draft_response["id"]))
    assert draft is not None
    draft.status = "paused_ready"
    draft.provider_status = "PAUSED"
    draft.external_campaign_id = "9001"
    _seed_provider_connection(
        db_session,
        user_id=seed["user_id"],
        workspace_id=seed["workspace_id"],
    )
    await db_session.commit()

    async def fake_read_status(self, target_id):
        return {
            "campaign_id": "9001",
            "campaign_resource_name": "customers/1234567890/campaigns/9001",
            "status": "ENABLED",
            "budget_resource_name": "customers/1234567890/campaignBudgets/7001",
            "daily_budget_micros": "50000000",
        }

    monkeypatch.setattr(YouTubeAdActionAdapter, "read_status", fake_read_status)
    async def fake_read_google_ads_state(**kwargs):
        return {
            "campaign_id": "9001",
            "campaign_resource_name": "customers/1234567890/campaigns/9001",
            "status": "ENABLED",
            "budget_resource_name": "customers/1234567890/campaignBudgets/7001",
            "daily_budget_micros": "50000000",
        }

    monkeypatch.setattr(
        "app.services.youtube_ad_action_adapter.read_google_ads_campaign_state",
        fake_read_google_ads_state,
    )
    synced = await client.post(
        f"/api/v1/ad-launches/{draft_response['id']}/sync-status",
        headers=auth_headers,
    )
    assert synced.status_code == 200, synced.text
    assert synced.json()["status"] == "active"
    assert synced.json()["provider_status"] == "ENABLED"
    assert synced.json()["status_synced_at"]

    draft.status = "paused_ready"
    draft.provider_status = "PAUSED"
    await db_session.commit()
    adapter = YouTubeAdActionAdapter(
        db_session,
        user_id=seed["user_id"],
        workspace_id=seed["workspace_id"],
    )
    verification = await adapter.verify(
        action_id="ads.campaign.resume",
        target_id=str(draft.id),
        execution=ActionExecution(external_id="verify-r11", output={}),
    )
    assert verification.matched is True
    await db_session.refresh(draft)
    assert draft.status == "active"
    assert draft.provider_status == "ENABLED"


@pytest.mark.asyncio
async def test_validation_delivery_spend_avoids_manual_ad_double_count(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    """平台消耗与人工其他成本合并，重复人工广告费用不再次计数。"""

    seed = await _seed_validation_delivery(client, db_session, auth_headers)
    draft_response = await _create_linked_draft(client, auth_headers, seed)
    draft = await db_session.get(AdLaunchDraft, uuid.UUID(draft_response["id"]))
    assert draft is not None
    db_session.add(
        MarketingAdMetricDailyFact(
            user_id=seed["user_id"],
            workspace_id=seed["workspace_id"],
            provider="youtube",
            source="r11_test",
            account_id="1234567890",
            campaign_external_id="9001",
            creative_id="creative-r11",
            marketing_campaign_id=draft.marketing_campaign_id,
            ad_launch_id=draft.id,
            video_project_id=draft.creative_video_project_id,
            report_date=date.today(),
            report_timezone="UTC",
            market="US",
            currency="USD",
            base_currency="USD",
            exchange_rate=Decimal("1"),
            impressions=1000,
            clicks=25,
            spend=Decimal("300"),
            spend_base=Decimal("300"),
        )
    )
    await db_session.commit()
    for key, cost, kind in (
        ("manual-ad", 120, "ad_spend"),
        ("manual-other", 20, "other"),
    ):
        response = await client.post(
            f"/api/v1/market-validations/{seed['experiment_id']}/evidence",
            json={
                "event_type": "lead",
                "cost_amount": cost,
                "cost_currency": "USD",
                "cost_kind": kind,
            },
            headers={
                **auth_headers,
                "Idempotency-Key": f"{key}-{uuid.uuid4().hex}",
            },
        )
        assert response.status_code == 201, response.text

    detail = await client.get(
        f"/api/v1/market-validations/{seed['experiment_id']}",
        headers=auth_headers,
    )
    delivery = detail.json()["delivery"]
    assert delivery["provider_spend"] == 300
    assert delivery["impressions"] == 1000
    assert delivery["clicks"] == 25
    assert delivery["committed_budget"] == 100
    assert delivery["remaining_budget"] == 700
    assert detail.json()["evidence_summary"]["budget_spent"] == 320


@pytest.mark.asyncio
async def test_scheduled_youtube_status_sync_updates_linked_drafts(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
    monkeypatch,
):
    """周期任务只回读有外部 Campaign 的 YouTube 草稿并隔离失败。"""

    from app.services.ad_launch_action_service import (
        sync_youtube_ad_launch_statuses,
    )

    seed = await _seed_validation_delivery(client, db_session, auth_headers)
    draft_response = await _create_linked_draft(client, auth_headers, seed)
    draft = await db_session.get(AdLaunchDraft, uuid.UUID(draft_response["id"]))
    assert draft is not None
    draft.status = "paused_ready"
    draft.provider_status = "PAUSED"
    draft.external_campaign_id = "9001"
    _seed_provider_connection(
        db_session,
        user_id=seed["user_id"],
        workspace_id=seed["workspace_id"],
    )
    await db_session.commit()

    async def fake_status(self, target_id):
        return {
            "campaign_id": "9001",
            "campaign_resource_name": "customers/1234567890/campaigns/9001",
            "status": "ENABLED",
            "budget_resource_name": "customers/1234567890/campaignBudgets/7001",
            "daily_budget_micros": "50000000",
        }

    monkeypatch.setattr(YouTubeAdActionAdapter, "read_status", fake_status)
    result = await sync_youtube_ad_launch_statuses(db_session)
    await db_session.commit()
    await db_session.refresh(draft)
    assert result["checked"] == 1
    assert result["synced"] == 1
    assert result["failed"] == 0
    assert draft.status == "active"
    assert draft.provider_status == "ENABLED"
