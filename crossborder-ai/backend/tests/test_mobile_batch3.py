"""随身 Agent App 批次三：验证、投放状态和设备注销接口。"""

from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

import pytest
from sqlalchemy import select

from app.models.action_run import ActionRun
from app.models.ad_launch import AdLaunchDraft
from app.models.notification import MobileDevice
from app.models.user import User
from app.models.validation_evidence import ValidationEvidenceEvent
from app.services.work_items import create_work_item
from app.services.workspaces import ensure_personal_workspace


async def _register(
    client,
    db_session,
    *,
    email: str,
    username: str,
):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "password": "testpass123",
        },
    )
    assert response.status_code == 201
    headers = {
        "Authorization": f"Bearer {response.json()['access_token']}",
    }
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    workspace = await ensure_personal_workspace(db_session, user)
    await db_session.commit()
    return headers, user, workspace


def _validation_payload() -> dict:
    return {
        "product_id": None,
        "product_name": "便携式咖啡萃取器",
        "product_type": "hardware",
        "market": "US",
        "language": "en",
        "price_amount": 129,
        "price_currency": "USD",
        "target_customer": "通勤上班族",
        "hypothesis": "用户愿意为通勤场景中的稳定浓缩咖啡体验付费",
        "evidence_target": "refundable_reservation",
        "primary_channel": "both",
        "test_budget": 1200,
        "test_budget_currency": "USD",
    }


@pytest.mark.asyncio
async def test_mobile_validation_list_detail_and_idempotent_decision(
    client,
    db_session,
):
    headers, _owner, workspace = await _register(
        client,
        db_session,
        email="mobile-batch3-validation@example.com",
        username="batch3validation",
    )
    created = await client.post(
        "/api/v1/market-validations",
        json=_validation_payload(),
        headers={**headers, "Idempotency-Key": "batch3-validation"},
    )
    assert created.status_code == 201
    experiment_id = created.json()["id"]
    db_session.add(
        ValidationEvidenceEvent(
            user_id=_owner.id,
            workspace_id=workspace.id,
            experiment_id=UUID(experiment_id),
            event_type="page_view",
            source="public_page",
            idempotency_key="batch3-private-evidence",
            occurred_at=datetime.now(timezone.utc),
            verification_status="recorded",
            proof_url="https://private.example.com/proof",
            note="内部证据备注不应下发到 App 缓存",
        )
    )
    await db_session.commit()

    listing = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/validations",
        headers=headers,
    )
    assert listing.status_code == 200
    payload = listing.json()
    assert payload["total"] == 1
    assert payload["items"][0]["id"] == experiment_id
    assert payload["items"][0]["product_name"] == "便携式咖啡萃取器"
    assert payload["items"][0]["latest_decision"] is None

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/validations/{experiment_id}",
        headers=headers,
    )
    assert detail.status_code == 200
    detail_payload = detail.json()
    assert detail_payload["evidence_summary"]["target_level"] == "E3"
    assert detail_payload["evidence_summary"]["target_met"] is False
    assert detail_payload["delivery"]["remaining_budget"] == 1200
    assert detail_payload["latest_decision"] is None
    assert detail_payload["recent_evidence"]
    assert "proof_url" not in detail_payload["recent_evidence"][0]
    assert "note" not in detail_payload["recent_evidence"][0]

    first = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/validations/{experiment_id}/decisions",
        headers=headers,
    )
    second = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/validations/{experiment_id}/decisions",
        headers=headers,
    )
    assert first.status_code == 201
    assert second.status_code == 200
    assert first.json()["id"] == second.json()["id"]
    assert first.json()["decision"] == "insufficient_data"

    refreshed = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/validations/{experiment_id}",
        headers=headers,
    )
    assert refreshed.json()["latest_decision"]["decision"] == "insufficient_data"

    other_headers, _other, _other_workspace = await _register(
        client,
        db_session,
        email="mobile-batch3-validation-other@example.com",
        username="batch3other",
    )
    foreign = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/validations",
        headers=other_headers,
    )
    assert foreign.status_code == 404


@pytest.mark.asyncio
async def test_mobile_ad_launch_list_returns_status_and_pending_work_item(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        email="mobile-batch3-ads@example.com",
        username="batch3ads",
    )
    now = datetime.now(timezone.utc)
    draft = AdLaunchDraft(
        user_id=user.id,
        workspace_id=workspace.id,
        channel="youtube",
        status="active",
        title="节日护理场景验证",
        objective="leads",
        market="US",
        language="en",
        daily_budget=Decimal("25"),
        currency="USD",
        duration_days=4,
        audience_json="{}",
        confirmation_json="{}",
        confirmation_fingerprint="a" * 64,
        idempotency_key="batch3-ad-draft",
        provider_status="ENABLED",
        status_synced_at=now,
    )
    db_session.add(draft)
    await db_session.flush()
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=user.id,
        kind="ad_launch_action",
        source="ad_launch",
        title="确认暂停 YouTube 投放",
        summary="节日护理场景验证",
        status="waiting_user",
        requires_action="none",
        source_type="ad_launch",
        source_id=str(draft.id),
    )
    run = ActionRun(
        workspace_id=workspace.id,
        work_item_id=item.id,
        action_id="ads.campaign.pause",
        platform="google_ads",
        target_type="ad_launch",
        target_id=str(draft.id),
        input_json="{}",
        status="awaiting_confirmation",
        idempotency_key="batch3-ad-action",
    )
    db_session.add(run)
    await db_session.commit()

    response = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/ad-launch-drafts",
        headers=headers,
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["total"] == 1
    mobile_draft = payload["items"][0]
    assert mobile_draft["id"] == str(draft.id)
    assert mobile_draft["status"] == "active"
    assert mobile_draft["daily_budget"] == 25
    assert mobile_draft["total_budget"] == 100
    assert mobile_draft["latest_action_status"] == "awaiting_confirmation"
    assert mobile_draft["pending_work_item_id"] == str(item.id)
    assert mobile_draft["can_pause"] is True


@pytest.mark.asyncio
async def test_mobile_device_unregister_is_owner_scoped(
    client,
    db_session,
):
    headers, _owner, _workspace = await _register(
        client,
        db_session,
        email="mobile-batch3-device@example.com",
        username="batch3device",
    )
    registered = await client.post(
        "/api/mobile/v1/devices",
        headers=headers,
        json={
            "expo_push_token": "ExponentPushToken[batch3-device]",
            "platform": "ios",
            "device_name": "iPhone",
        },
    )
    assert registered.status_code == 201
    device_id = registered.json()["id"]

    revoked = await client.delete(
        f"/api/mobile/v1/devices/{device_id}",
        headers=headers,
    )
    assert revoked.status_code == 200
    device = await db_session.get(MobileDevice, UUID(device_id))
    assert device is not None
    assert device.status == "revoked"

    other_headers, _other, _other_workspace = await _register(
        client,
        db_session,
        email="mobile-batch3-device-other@example.com",
        username="batch3deviceother",
    )
    registered_again = await client.post(
        "/api/mobile/v1/devices",
        headers=headers,
        json={
            "expo_push_token": "ExponentPushToken[batch3-device-2]",
            "platform": "android",
            "device_name": "Android",
        },
    )
    assert registered_again.status_code == 201
    foreign_delete = await client.delete(
        f"/api/mobile/v1/devices/{registered_again.json()['id']}",
        headers=other_headers,
    )
    assert foreign_delete.status_code == 404

    registered_for_logout = await client.post(
        "/api/mobile/v1/devices",
        headers=headers,
        json={
            "expo_push_token": "ExponentPushToken[batch3-logout-device]",
            "platform": "android",
            "device_name": "Logout Android",
        },
    )
    assert registered_for_logout.status_code == 201
    logout_device_id = registered_for_logout.json()["id"]
    logout = await client.post(
        f"/api/v1/auth/logout?device_id={logout_device_id}",
        headers=headers,
    )
    assert logout.status_code == 204
    logout_device = await db_session.get(
        MobileDevice,
        UUID(logout_device_id),
    )
    assert logout_device is not None
    assert logout_device.status == "revoked"
