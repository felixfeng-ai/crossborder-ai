"""营销广告动作的确认、预检、执行和回读测试。"""

import json
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.core.crypto import encrypt_value
from app.models.ad_launch import AdLaunchDraft
from app.models.platform_connection import PlatformConnection
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.services.action_runtime import (
    ActionExecution,
    ActionVerification,
    get_action_definition,
)
from app.services.youtube_ad_action_adapter import YouTubeAdActionAdapter


async def _context(db_session, email: str = "test@example.com"):
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    membership = (
        await db_session.execute(
            select(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
        )
    ).scalar_one()
    launch = AdLaunchDraft(
        user_id=user.id,
        workspace_id=membership.workspace_id,
        channel="youtube",
        status="paused_ready",
        title="暂停动作测试",
        objective="conversion",
        creative_video_project_id=None,
        marketing_campaign_id=None,
        market="US",
        language="en",
        daily_budget=Decimal("20"),
        currency="USD",
        duration_days=7,
        audience_json="{}",
        confirmation_json="{}",
        confirmation_fingerprint="action-fingerprint",
        external_campaign_id="campaign-action",
        idempotency_key="launch-action",
    )
    connection = PlatformConnection(
        user_id=user.id,
        platform="youtube_ads",
        account_name="Action Channel",
        external_account_id="channel-action",
        credentials=encrypt_value(
            '{"access_token":"token","refresh_token":"refresh","expires_at":9999999999}'
        ),
        status="active",
        metadata_json='{"selected_customer_id":"1234567890"}',
    )
    db_session.add_all([launch, connection])
    await db_session.commit()
    return user, membership.workspace_id, launch


def test_ad_action_definitions_require_confirmation():
    pause = get_action_definition("ads.campaign.pause")
    resume = get_action_definition("ads.campaign.resume")
    budget = get_action_definition("ads.campaign.budget.update")

    assert pause.requires_confirmation is True
    assert resume.requires_confirmation is True
    assert budget.requires_confirmation is True
    assert budget.risk_level == "high"


@pytest.mark.asyncio
async def test_youtube_action_adapter_pause_preflight_execute_and_verify(
    db_session,
    auth_headers,
    monkeypatch,
):
    from app.services import youtube_ad_action_adapter as module

    user, workspace_id, launch = await _context(db_session)
    adapter = YouTubeAdActionAdapter(
        db_session,
        user_id=user.id,
        workspace_id=workspace_id,
    )
    calls: list[str] = []

    async def fake_read_state(**kwargs):
        calls.append("read")
        return {
            "campaign_id": "campaign-action",
            "campaign_resource_name": (
                "customers/1234567890/campaigns/campaign-action"
            ),
            "status": "PAUSED",
            "budget_resource_name": (
                "customers/1234567890/campaignBudgets/budget-action"
            ),
            "daily_budget_micros": "20000000",
        }

    async def fake_mutate(**kwargs):
        calls.append("mutate")
        assert kwargs["operations"][0]["campaignOperation"]["update"]["status"]
        return {"requestId": "request-1"}

    monkeypatch.setattr(module, "read_google_ads_campaign_state", fake_read_state)
    monkeypatch.setattr(module, "mutate_google_ads", fake_mutate)

    preflight = await adapter.preflight(
        action_id="ads.campaign.pause",
        target_id=str(launch.id),
        input_data={},
    )
    execution = await adapter.execute(
        action_id="ads.campaign.pause",
        target_id=str(launch.id),
        input_data={},
        idempotency_key="pause-once",
    )
    verification = await adapter.verify(
        action_id="ads.campaign.pause",
        target_id=str(launch.id),
        execution=execution,
    )

    assert preflight["status"] == "PAUSED"
    assert isinstance(execution, ActionExecution)
    assert isinstance(verification, ActionVerification)
    assert verification.matched is True
    assert calls == ["read", "read", "mutate", "read"]


@pytest.mark.asyncio
async def test_youtube_budget_action_requires_explicit_cap(
    db_session,
    auth_headers,
):
    user, workspace_id, launch = await _context(db_session)
    adapter = YouTubeAdActionAdapter(
        db_session,
        user_id=user.id,
        workspace_id=workspace_id,
    )

    with pytest.raises(ValueError, match="预算"):
        await adapter.preflight(
            action_id="ads.campaign.budget.update",
            target_id=str(launch.id),
            input_data={},
        )


@pytest.mark.asyncio
async def test_youtube_budget_action_execute_and_verify(
    db_session,
    auth_headers,
    monkeypatch,
):
    from app.services import youtube_ad_action_adapter as module

    user, workspace_id, launch = await _context(db_session)
    adapter = YouTubeAdActionAdapter(
        db_session,
        user_id=user.id,
        workspace_id=workspace_id,
    )
    current_budget = {"micros": "20000000"}

    async def fake_read_state(**kwargs):
        return {
            "campaign_id": "campaign-action",
            "campaign_resource_name": (
                "customers/1234567890/campaigns/campaign-action"
            ),
            "status": "PAUSED",
            "budget_resource_name": (
                "customers/1234567890/campaignBudgets/budget-action"
            ),
            "daily_budget_micros": current_budget["micros"],
        }

    async def fake_mutate(**kwargs):
        current_budget["micros"] = kwargs["operations"][0][
            "campaignBudgetOperation"
        ]["update"]["amountMicros"]
        return {"requestId": "budget-request"}

    monkeypatch.setattr(module, "read_google_ads_campaign_state", fake_read_state)
    monkeypatch.setattr(module, "mutate_google_ads", fake_mutate)

    execution = await adapter.execute(
        action_id="ads.campaign.budget.update",
        target_id=str(launch.id),
        input_data={"daily_budget": 25, "max_daily_budget": 30},
        idempotency_key="budget-once",
    )
    verification = await adapter.verify(
        action_id="ads.campaign.budget.update",
        target_id=str(launch.id),
        execution=execution,
    )

    assert current_budget["micros"] == "25000000"
    assert verification.matched is True


@pytest.mark.asyncio
async def test_youtube_adapter_refreshes_expired_token(
    db_session,
    auth_headers,
    monkeypatch,
):
    from app.core.crypto import decrypt_value, encrypt_value
    from app.services import youtube_ad_action_adapter as module

    user, workspace_id, _launch = await _context(db_session)
    connection = (
        await db_session.execute(
            select(PlatformConnection).where(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "youtube_ads",
            )
        )
    ).scalar_one()
    connection.credentials = encrypt_value(
        '{"access_token":"expired","refresh_token":"refresh",'
        '"expires_at":1,"token_type":"Bearer","scope":"adwords"}'
    )
    await db_session.commit()

    async def fake_refresh(refresh_token):
        assert refresh_token == "refresh"
        return {
            "access_token": "fresh",
            "expires_in": 3600,
            "scope": "adwords",
            "token_type": "Bearer",
        }

    monkeypatch.setattr(module, "refresh_google_access_token", fake_refresh)
    token = await module._valid_token(db_session, connection)
    credentials = json.loads(decrypt_value(connection.credentials))

    assert token == "fresh"
    assert credentials["access_token"] == "fresh"
