"""注册邮箱所有权验证与登录门禁测试。"""

from urllib.parse import parse_qs, urlsplit

import pytest
from sqlalchemy import func, select

from app.core.config import settings
from app.models.email_verification_token import EmailVerificationToken
from app.models.user import User


class FakeSystemEmailSender:
    def __init__(self):
        self.verification_messages: list[dict] = []

    async def send_email_verification(
        self,
        *,
        to_email: str,
        verification_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str:
        self.verification_messages.append(
            {
                "to_email": to_email,
                "verification_url": verification_url,
                "expires_minutes": expires_minutes,
                "idempotency_key": idempotency_key,
            }
        )
        return "fake-verification-message"


class FailingSystemEmailSender:
    async def send_email_verification(self, **kwargs) -> str:
        raise RuntimeError("provider unavailable")


def _token_from_url(url: str) -> str:
    return parse_qs(urlsplit(url).fragment)["token"][0]


@pytest.mark.asyncio
async def test_register_requires_verification_then_login_is_unlocked(
    client,
    db_session,
    monkeypatch,
):
    sender = FakeSystemEmailSender()
    monkeypatch.setattr(settings, "EMAIL_VERIFICATION_REQUIRED", True)
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: sender,
    )
    email = "verify-owner@example.com"
    password = "strong-verify-password-9!"

    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": "verify_owner",
            "password": password,
        },
    )
    assert registered.status_code == 201
    payload = registered.json()
    assert payload["verification_required"] is True
    assert payload["email"] == email
    assert "access_token" not in payload
    assert len(sender.verification_messages) == 1

    user = (
        await db_session.execute(
            select(User).where(func.lower(User.email) == email)
        )
    ).scalar_one()
    assert user.email_verified_at is None
    token = (
        await db_session.execute(
            select(EmailVerificationToken).where(
                EmailVerificationToken.user_id == user.id
            )
        )
    ).scalar_one()
    assert token.provider_message_id == "fake-verification-message"

    blocked = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert blocked.status_code == 403
    assert blocked.json()["code"] == "email_not_verified"

    raw_token = _token_from_url(
        sender.verification_messages[0]["verification_url"]
    )
    confirmed = await client.post(
        "/api/v1/auth/email-verification/confirm",
        json={"token": raw_token},
    )
    assert confirmed.status_code == 200

    logged_in = await client.post(
        "/api/v1/auth/login",
        json={"email": email, "password": password},
    )
    assert logged_in.status_code == 200
    assert logged_in.json()["access_token"]

    replay = await client.post(
        "/api/v1/auth/email-verification/confirm",
        json={"token": raw_token},
    )
    assert replay.status_code == 400


@pytest.mark.asyncio
async def test_verification_resend_is_enumeration_safe(
    client,
    monkeypatch,
):
    sender = FakeSystemEmailSender()
    monkeypatch.setattr(settings, "EMAIL_VERIFICATION_REQUIRED", True)
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: sender,
    )

    response = await client.post(
        "/api/v1/auth/email-verification/request",
        json={"email": "missing-verify@example.com"},
    )

    assert response.status_code == 202
    assert response.json()["message"]
    assert sender.verification_messages == []


@pytest.mark.asyncio
async def test_registration_rolls_back_when_verification_email_fails(
    client,
    db_session,
    monkeypatch,
):
    monkeypatch.setattr(settings, "EMAIL_VERIFICATION_REQUIRED", True)
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: FailingSystemEmailSender(),
    )

    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "mail-failure@example.com",
            "username": "mail_failure",
            "password": "strong-verify-password-9!",
        },
    )

    assert response.status_code == 503
    count = await db_session.scalar(
        select(func.count())
        .select_from(User)
        .where(User.email == "mail-failure@example.com")
    )
    assert count == 0
