"""Creem 在线支付闭环：结账、幂等开通与取消。"""

import hashlib
import hmac
import json
import uuid

import pytest
from sqlalchemy import func, select

from app.models.payment import PaymentInvoice, PaymentStatus
from app.models.plan_upgrade import PlanUpgradeRequest
from app.models.user import User
from app.models.workspace import Workspace
from app.models.workspace_credit_wallet import WorkspaceCreditWallet
from app.models.workspace_subscription import WorkspaceSubscription


def _sign(payload: bytes, secret: str) -> str:
    return hmac.new(
        secret.encode("utf-8"),
        payload,
        hashlib.sha256,
    ).hexdigest()


async def _register(client, db_session, email: str):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@")[0],
            "password": "testpass123",
        },
    )
    assert response.status_code == 201, response.text
    headers = {
        "Authorization": f"Bearer {response.json()['access_token']}",
    }
    user = (
        await db_session.execute(
            select(User).where(User.email == email)
        )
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


def _payment_event(
    *,
    event_id: str,
    user_id: uuid.UUID,
    workspace_id: uuid.UUID,
    plan: str = "professional",
    event_type: str = "payment.succeeded",
    amount: float = 249,
) -> bytes:
    return json.dumps(
        {
            "id": event_id,
            "eventType": event_type,
            "object": {
                "id": f"pay_{event_id}",
                "invoice_id": f"inv_{event_id}",
                "amount": amount,
                "currency": "CNY",
                "metadata": {
                    "user_id": str(user_id),
                    "workspace_id": str(workspace_id),
                    "plan_name": plan,
                    "billing_interval": "monthly",
                    "duration_days": 30,
                },
            },
        },
        ensure_ascii=False,
    ).encode("utf-8")


@pytest.mark.asyncio
async def test_auto_payment_disabled_by_default_keeps_manual_flow(
    client,
    db_session,
    monkeypatch,
):
    headers, _user, _workspace = await _register(
        client,
        db_session,
        f"payment-disabled-{uuid.uuid4().hex[:8]}@example.com",
    )
    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.settings.CREEM_API_KEY",
        "creem-test-key",
    )
    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.settings.CREEM_PRODUCT_PROFESSIONAL_MONTHLY",
        "prod_professional_monthly",
    )

    async def forbidden_checkout(*_args, **_kwargs):
        raise AssertionError("自动支付关闭时不能创建 checkout")

    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.PaymentService.create_checkout_session",
        forbidden_checkout,
    )
    response = await client.post(
        "/api/v1/payments/create-checkout",
        headers=headers,
        json={
            "plan_name": "professional",
            "billing_interval": "monthly",
        },
    )

    assert response.status_code == 503
    assert "未开启" in response.json()["detail"]


@pytest.mark.asyncio
async def test_campaign_exposes_auto_payment_switch(
    client,
    db_session,
    monkeypatch,
):
    headers, _user, _workspace = await _register(
        client,
        db_session,
        f"payment-switch-{uuid.uuid4().hex[:8]}@example.com",
    )

    disabled = await client.get(
        "/api/v1/billing/campaign",
        headers=headers,
    )
    assert disabled.status_code == 200
    assert disabled.json()["auto_payment_enabled"] is False

    monkeypatch.setattr(
        "app.routers.billing.settings.AUTO_PAYMENT_ENABLED",
        True,
    )
    enabled = await client.get(
        "/api/v1/billing/campaign",
        headers=headers,
    )
    assert enabled.status_code == 200
    assert enabled.json()["auto_payment_enabled"] is True


@pytest.mark.asyncio
async def test_checkout_fails_honestly_without_creem_product(
    client,
    db_session,
    monkeypatch,
):
    headers, _user, _workspace = await _register(
        client,
        db_session,
        f"payment-config-{uuid.uuid4().hex[:8]}@example.com",
    )
    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.settings.CREEM_API_KEY",
        "creem-test-key",
    )
    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.settings.AUTO_PAYMENT_ENABLED",
        True,
    )
    response = await client.post(
        "/api/v1/payments/create-checkout",
        headers=headers,
        json={
            "plan_name": "professional",
            "billing_interval": "monthly",
            "success_url": "https://veyaship.com/app/billing?ok=1",
            "cancel_url": "https://veyaship.com/app/billing?cancel=1",
        },
    )

    assert response.status_code == 503
    assert "支付" in response.json()["detail"]


@pytest.mark.asyncio
async def test_checkout_uses_current_workspace_and_creem_product(
    client,
    db_session,
    monkeypatch,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        f"payment-checkout-{uuid.uuid4().hex[:8]}@example.com",
    )
    captured: dict = {}

    async def fake_checkout(self, **kwargs):
        captured.update(kwargs)
        return {
            "id": "ch_test_1",
            "checkout_url": "https://checkout.creem.io/ch_test_1",
        }

    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.settings.CREEM_API_KEY",
        "creem-test-key",
    )
    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.settings.AUTO_PAYMENT_ENABLED",
        True,
    )
    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.settings.CREEM_PRODUCT_PROFESSIONAL_MONTHLY",
        "prod_professional_monthly",
    )
    monkeypatch.setattr(
        "app.api.v1.endpoints.payments.PaymentService.create_checkout_session",
        fake_checkout,
    )

    response = await client.post(
        "/api/v1/payments/create-checkout",
        headers=headers,
        json={
            "plan_name": "professional",
            "billing_interval": "monthly",
        },
    )

    assert response.status_code == 200, response.text
    assert response.json() == {
        "checkout_url": "https://checkout.creem.io/ch_test_1",
        "session_id": "ch_test_1",
    }
    assert captured["product_id"] == "prod_professional_monthly"
    assert captured["metadata"]["user_id"] == str(user.id)
    assert captured["metadata"]["workspace_id"] == str(workspace.id)
    assert captured["metadata"]["plan_name"] == "professional"


@pytest.mark.asyncio
async def test_payment_webhook_activates_workspace_plan_idempotently(
    client,
    db_session,
    monkeypatch,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        f"payment-activate-{uuid.uuid4().hex[:8]}@example.com",
    )
    del headers
    secret = "whsec_payment_automation"
    event_id = f"evt_{uuid.uuid4().hex}"
    payload = _payment_event(
        event_id=event_id,
        user_id=user.id,
        workspace_id=workspace.id,
    )
    monkeypatch.setattr(
        "app.services.payment.settings.CREEM_WEBHOOK_SECRET",
        secret,
    )
    request_headers = {
        "content-type": "application/json",
        "creem-signature": _sign(payload, secret),
    }

    first = await client.post(
        "/api/v1/payments/webhook",
        content=payload,
        headers=request_headers,
    )
    second = await client.post(
        "/api/v1/payments/webhook",
        content=payload,
        headers=request_headers,
    )

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    subscription = (
        await db_session.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace.id,
                WorkspaceSubscription.status == "active",
            )
        )
    ).scalar_one()
    assert subscription.plan == "professional"
    assert subscription.source == "creem"
    wallet = (
        await db_session.execute(
            select(WorkspaceCreditWallet).where(
                WorkspaceCreditWallet.workspace_id == workspace.id
            )
        )
    ).scalar_one()
    assert wallet.plan_credits == 3000
    request_count = await db_session.scalar(
        select(func.count()).select_from(PlanUpgradeRequest).where(
            PlanUpgradeRequest.workspace_id == workspace.id
        )
    )
    invoice_count = await db_session.scalar(
        select(func.count()).select_from(PaymentInvoice).where(
            PaymentInvoice.user_id == user.id
        )
    )
    assert request_count == 1
    assert invoice_count == 1
    invoice = (
        await db_session.execute(
            select(PaymentInvoice).where(
                PaymentInvoice.user_id == user.id
            )
        )
    ).scalar_one()
    assert invoice.status == PaymentStatus.SUCCEEDED
    await db_session.refresh(user)
    assert user.plan == "professional"


@pytest.mark.asyncio
async def test_subscription_cancel_webhook_updates_workspace(
    client,
    db_session,
    monkeypatch,
):
    _headers, user, workspace = await _register(
        client,
        db_session,
        f"payment-cancel-{uuid.uuid4().hex[:8]}@example.com",
    )
    secret = "whsec_payment_cancel"
    monkeypatch.setattr(
        "app.services.payment.settings.CREEM_WEBHOOK_SECRET",
        secret,
    )
    activate_payload = _payment_event(
        event_id=f"evt_{uuid.uuid4().hex}",
        user_id=user.id,
        workspace_id=workspace.id,
    )
    activate = await client.post(
        "/api/v1/payments/webhook",
        content=activate_payload,
        headers={
            "content-type": "application/json",
            "creem-signature": _sign(activate_payload, secret),
        },
    )
    assert activate.status_code == 200, activate.text

    cancel_payload = json.dumps(
        {
            "id": f"evt_{uuid.uuid4().hex}",
            "eventType": "subscription.canceled",
            "object": {
                "id": "sub_cancel_1",
                "metadata": {
                    "user_id": str(user.id),
                    "workspace_id": str(workspace.id),
                    "plan_name": "professional",
                    "billing_interval": "monthly",
                },
            },
        },
        ensure_ascii=False,
    ).encode("utf-8")
    response = await client.post(
        "/api/v1/payments/webhook",
        content=cancel_payload,
        headers={
            "content-type": "application/json",
            "creem-signature": _sign(cancel_payload, secret),
        },
    )

    assert response.status_code == 200, response.text
    subscription = (
        await db_session.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace.id,
            )
        )
    ).scalar_one()
    assert subscription.status == "canceled"
