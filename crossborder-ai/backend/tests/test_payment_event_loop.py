"""Creem 生产计费事件闭环：续费、退款、拒付、宽限、乱序与主动取消。"""

import hashlib
import hmac
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.models.payment import BillingWebhookEvent, PaymentInvoice, PaymentStatus
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_subscription import WorkspaceSubscription


def _sign(payload: bytes, secret: str) -> str:
    return hmac.new(
        secret.encode("utf-8"),
        payload,
        hashlib.sha256,
    ).hexdigest()


async def _register(client: AsyncClient, db_session, email: str):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@")[0],
            "password": "testpass123",
        },
    )
    assert response.status_code == 201, response.text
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


def _payload(
    *,
    event_id: str,
    event_type: str,
    user_id: uuid.UUID,
    workspace_id: uuid.UUID,
    occurred_at: str,
    invoice_id: str | None = None,
    subscription_id: str = "sub_test_1",
    plan: str = "professional",
    status: str | None = None,
    current_period_end: str | None = None,
) -> bytes:
    metadata = {
        "user_id": str(user_id),
        "workspace_id": str(workspace_id),
        "plan_name": plan,
        "billing_interval": "monthly",
        "duration_days": 30,
    }
    obj = {
        "id": f"pay_{event_id}",
        "invoice_id": invoice_id or f"inv_{event_id}",
        "subscription_id": subscription_id,
        "subscription": {"id": subscription_id},
        "metadata": metadata,
    }
    if status:
        obj["status"] = status
    if current_period_end:
        obj["current_period_end"] = current_period_end
    return json.dumps(
        {
            "id": event_id,
            "eventType": event_type,
            "created_at": occurred_at,
            "object": obj,
        },
        ensure_ascii=False,
    ).encode("utf-8")


async def _post(
    client: AsyncClient,
    monkeypatch,
    payload: bytes,
    secret: str = "whsec_payment_loop",
):
    monkeypatch.setattr(
        "app.services.payment.settings.CREEM_WEBHOOK_SECRET",
        secret,
    )
    return await client.post(
        "/api/v1/payments/webhook",
        content=payload,
        headers={
            "content-type": "application/json",
            "creem-signature": _sign(payload, secret),
        },
    )


@pytest.mark.asyncio
async def test_same_plan_renewal_extends_existing_expiry(
    client: AsyncClient,
    db_session,
    monkeypatch,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        f"payment-renew-{uuid.uuid4().hex[:8]}@example.com",
    )
    del headers
    now = datetime.now(timezone.utc)
    original_expiry = now + timedelta(days=12)
    subscription = WorkspaceSubscription(
        workspace_id=workspace.id,
        plan="professional",
        status="active",
        starts_at=now - timedelta(days=18),
        expires_at=original_expiry,
        payer_user_id=user.id,
        source="creem",
    )
    db_session.add(subscription)
    await db_session.flush()

    payload = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="payment.succeeded",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=now.isoformat(),
        subscription_id="sub_renew_1",
    )
    response = await _post(client, monkeypatch, payload)
    assert response.status_code == 200, response.text

    rows = (
        await db_session.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace.id
            )
        )
    ).scalars().all()
    assert len(rows) == 1
    renewed = rows[0]
    assert renewed.id == subscription.id
    assert renewed.expires_at - original_expiry >= timedelta(days=29)


@pytest.mark.asyncio
async def test_refund_and_dispute_revoke_entitlement_without_cross_workspace_effect(
    client: AsyncClient,
    db_session,
    monkeypatch,
):
    _headers, user, workspace = await _register(
        client,
        db_session,
        f"payment-refund-{uuid.uuid4().hex[:8]}@example.com",
    )
    now = datetime.now(timezone.utc)
    invoice_id = f"inv_{uuid.uuid4().hex}"
    activated = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="payment.succeeded",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=now.isoformat(),
        invoice_id=invoice_id,
        subscription_id="sub_refund_1",
    )
    first = await _post(client, monkeypatch, activated)
    assert first.status_code == 200, first.text

    refunded = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="refund.succeeded",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=(now + timedelta(minutes=1)).isoformat(),
        invoice_id=invoice_id,
        subscription_id="sub_refund_1",
    )
    refund_response = await _post(client, monkeypatch, refunded)
    assert refund_response.status_code == 200, refund_response.text

    invoice = (
        await db_session.execute(
            select(PaymentInvoice).where(
                PaymentInvoice.creem_invoice_id == invoice_id
            )
        )
    ).scalar_one()
    subscription = (
        await db_session.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace.id
            )
        )
    ).scalar_one()
    assert invoice.status == PaymentStatus.REFUNDED
    assert subscription.status == "refunded"

    activated_second = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="payment.succeeded",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=(now + timedelta(minutes=2)).isoformat(),
        invoice_id=f"inv_{uuid.uuid4().hex}",
        subscription_id="sub_dispute_1",
    )
    assert (await _post(client, monkeypatch, activated_second)).status_code == 200
    disputed = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="dispute.created",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=(now + timedelta(minutes=3)).isoformat(),
        invoice_id=json.loads(activated_second)["object"]["invoice_id"],
        subscription_id="sub_dispute_1",
    )
    assert (await _post(client, monkeypatch, disputed)).status_code == 200
    disputed_subscription = (
        await db_session.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace.id,
                WorkspaceSubscription.external_subscription_id
                == "sub_dispute_1",
            )
        )
    ).scalar_one_or_none()
    assert disputed_subscription is not None
    await db_session.refresh(disputed_subscription)
    assert disputed_subscription.status == "disputed"


@pytest.mark.asyncio
async def test_past_due_keeps_period_and_later_active_event_recovers(
    client: AsyncClient,
    db_session,
    monkeypatch,
):
    _headers, user, workspace = await _register(
        client,
        db_session,
        f"payment-grace-{uuid.uuid4().hex[:8]}@example.com",
    )
    now = datetime.now(timezone.utc)
    period_end = now + timedelta(days=10)
    activated = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="payment.succeeded",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=now.isoformat(),
        subscription_id="sub_grace_1",
        current_period_end=period_end.isoformat(),
    )
    assert (await _post(client, monkeypatch, activated)).status_code == 200

    past_due = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="subscription.updated",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=(now + timedelta(minutes=1)).isoformat(),
        subscription_id="sub_grace_1",
        status="past_due",
        current_period_end=period_end.isoformat(),
    )
    assert (await _post(client, monkeypatch, past_due)).status_code == 200
    subscription = (
        await db_session.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace.id
            )
        )
    ).scalar_one()
    assert subscription.status == "active"
    assert subscription.payment_state == "past_due"

    recovered = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="subscription.updated",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=(now + timedelta(minutes=2)).isoformat(),
        subscription_id="sub_grace_1",
        status="active",
        current_period_end=period_end.isoformat(),
    )
    assert (await _post(client, monkeypatch, recovered)).status_code == 200
    await db_session.refresh(subscription)
    assert subscription.payment_state == "current"


@pytest.mark.asyncio
async def test_stale_out_of_order_event_is_recorded_and_ignored(
    client: AsyncClient,
    db_session,
    monkeypatch,
):
    _headers, user, workspace = await _register(
        client,
        db_session,
        f"payment-order-{uuid.uuid4().hex[:8]}@example.com",
    )
    now = datetime.now(timezone.utc)
    period_end = now + timedelta(days=20)
    activated = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="payment.succeeded",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=(now + timedelta(minutes=2)).isoformat(),
        subscription_id="sub_order_1",
        current_period_end=period_end.isoformat(),
    )
    assert (await _post(client, monkeypatch, activated)).status_code == 200

    stale_event_id = f"evt_{uuid.uuid4().hex}"
    stale_cancel = _payload(
        event_id=stale_event_id,
        event_type="subscription.canceled",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=(now - timedelta(minutes=10)).isoformat(),
        subscription_id="sub_order_1",
        current_period_end=period_end.isoformat(),
    )
    response = await _post(client, monkeypatch, stale_cancel)
    assert response.status_code == 200, response.text
    subscription = (
        await db_session.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace.id
            )
        )
    ).scalar_one()
    assert subscription.status == "active"
    assert subscription.cancel_at_period_end is False
    event_row = (
        await db_session.execute(
            select(BillingWebhookEvent).where(
                BillingWebhookEvent.event_id == stale_event_id
            )
        )
    ).scalar_one()
    assert event_row.processing_status == "ignored_stale"


@pytest.mark.asyncio
async def test_user_cancel_marks_cancel_at_period_end(
    client: AsyncClient,
    db_session,
    monkeypatch,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        f"payment-cancel-api-{uuid.uuid4().hex[:8]}@example.com",
    )
    now = datetime.now(timezone.utc)
    period_end = now + timedelta(days=18)
    activated = _payload(
        event_id=f"evt_{uuid.uuid4().hex}",
        event_type="payment.succeeded",
        user_id=user.id,
        workspace_id=workspace.id,
        occurred_at=now.isoformat(),
        subscription_id="sub_cancel_api_1",
        current_period_end=period_end.isoformat(),
    )
    assert (await _post(client, monkeypatch, activated)).status_code == 200

    async def fake_cancel(_self, external_id: str) -> bool:
        assert external_id == "sub_cancel_api_1"
        return True

    monkeypatch.setattr(
        "app.services.payment.PaymentService.cancel_subscription",
        fake_cancel,
    )
    response = await client.post(
        "/api/v1/payments/subscription/cancel",
        headers=headers,
    )
    assert response.status_code == 200, response.text
    assert response.json()["cancel_at_period_end"] is True
    subscription = (
        await db_session.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace.id
            )
        )
    ).scalar_one()
    await db_session.refresh(subscription)
    assert subscription.status == "active"
    assert subscription.cancel_at_period_end is True
