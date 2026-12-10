"""账号安全页邮箱验证与换绑流程测试。"""

from urllib.parse import parse_qs, urlsplit

import pytest
from sqlalchemy import func, select

from app.models.user import User


class FakeSystemEmailSender:
    def __init__(self):
        self.messages: list[dict] = []

    async def send_email_verification(
        self,
        *,
        to_email: str,
        verification_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str:
        self.messages.append(
            {
                "kind": "verify_current",
                "to_email": to_email,
                "url": verification_url,
            }
        )
        return "verify-current-message"

    async def send_email_change(
        self,
        *,
        to_email: str,
        verification_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str:
        self.messages.append(
            {
                "kind": "change_email",
                "to_email": to_email,
                "url": verification_url,
            }
        )
        return "change-email-message"


def _token(url: str) -> str:
    return parse_qs(urlsplit(url).fragment)["token"][0]


async def _register(client, email: str, password: str):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@", 1)[0][:12],
            "password": password,
        },
    )
    assert response.status_code == 201, response.text
    payload = response.json()
    return payload, {
        "Authorization": f"Bearer {payload['access_token']}"
    }


@pytest.mark.asyncio
async def test_legacy_email_can_be_reverified_from_account_security(
    client,
    db_session,
    monkeypatch,
):
    sender = FakeSystemEmailSender()
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: sender,
    )
    email = "legacy-email@example.com"
    registered, headers = await _register(client, email, "legacy-pass-123")
    user = (
        await db_session.execute(
            select(User).where(func.lower(User.email) == email)
        )
    ).scalar_one()
    user.email_verification_source = "legacy_backfill"
    await db_session.commit()

    status = await client.get("/api/v1/auth/email/status", headers=headers)
    assert status.status_code == 200
    assert status.json()["verification_source"] == "legacy_backfill"

    requested = await client.post(
        "/api/v1/auth/email/current/verify",
        headers=headers,
    )
    assert requested.status_code == 202
    assert sender.messages[0]["to_email"] == email

    confirmed = await client.post(
        "/api/v1/auth/email-verification/confirm",
        json={"token": _token(sender.messages[0]["url"])},
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["purpose"] == "verify_current"

    refreshed = await client.get("/api/v1/auth/email/status", headers=headers)
    assert refreshed.status_code == 401
    await db_session.refresh(user)
    assert user.email_verification_source == "email_link"


@pytest.mark.asyncio
async def test_change_email_requires_password_and_switches_login_identity(
    client,
    db_session,
    monkeypatch,
):
    sender = FakeSystemEmailSender()
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: sender,
    )
    password = "change-mail-password-9!"
    old_email = "mail-before@example.com"
    new_email = "mail-after@example.com"
    registered, headers = await _register(client, old_email, password)

    rejected = await client.post(
        "/api/v1/auth/email/change/request",
        json={
            "current_password": "wrong-password",
            "new_email": new_email,
        },
        headers=headers,
    )
    assert rejected.status_code == 400

    requested = await client.post(
        "/api/v1/auth/email/change/request",
        json={
            "current_password": password,
            "new_email": new_email,
        },
        headers=headers,
    )
    assert requested.status_code == 202
    assert requested.json()["pending_email"] == new_email

    status = await client.get("/api/v1/auth/email/status", headers=headers)
    assert status.status_code == 200
    assert status.json()["pending_email"] == new_email

    confirmed = await client.post(
        "/api/v1/auth/email-verification/confirm",
        json={"token": _token(sender.messages[0]["url"])},
    )
    assert confirmed.status_code == 200
    assert confirmed.json()["purpose"] == "change_email"
    assert confirmed.json()["email"] == new_email

    old_session = await client.get(
        "/api/v1/auth/me",
        headers=headers,
    )
    old_login = await client.post(
        "/api/v1/auth/login",
        json={"email": old_email, "password": password},
    )
    new_login = await client.post(
        "/api/v1/auth/login",
        json={"email": new_email, "password": password},
    )
    assert old_session.status_code == 401
    assert old_login.status_code == 401
    assert new_login.status_code == 200

    user = (
        await db_session.execute(
            select(User).where(func.lower(User.email) == new_email)
        )
    ).scalar_one()
    assert user.email_verification_source == "email_link"
