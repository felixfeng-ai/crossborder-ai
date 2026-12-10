"""密码找回和密码修改的端到端认证测试。"""

import hashlib
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlsplit

import pytest
from sqlalchemy import text


class FakeSystemEmailSender:
    def __init__(self):
        self.messages: list[dict] = []

    async def send_password_reset(
        self,
        *,
        to_email: str,
        reset_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str:
        self.messages.append(
            {
                "to_email": to_email,
                "reset_url": reset_url,
                "expires_minutes": expires_minutes,
                "idempotency_key": idempotency_key,
            }
        )
        return "fake-message-id"


class FailingSystemEmailSender:
    async def send_password_reset(self, **kwargs) -> str:
        raise RuntimeError("provider unavailable")


def _token_from_url(reset_url: str) -> str:
    fragment = urlsplit(reset_url).fragment
    values = parse_qs(fragment)
    return values["token"][0]


@pytest.mark.asyncio
async def test_password_reset_request_is_enumeration_safe_without_email(
    client,
    monkeypatch,
):
    sender = FakeSystemEmailSender()
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: sender,
        raising=False,
    )

    unknown = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": "unknown-reset@example.com"},
    )

    assert unknown.status_code == 202
    assert sender.messages == []
    assert unknown.json()["message"]


@pytest.mark.asyncio
async def test_password_reset_revokes_sessions_and_rejects_token_replay(
    client,
    auth_headers,
    monkeypatch,
):
    sender = FakeSystemEmailSender()
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: sender,
        raising=False,
    )

    requested = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": "test@example.com"},
    )
    assert requested.status_code == 202
    assert len(sender.messages) == 1
    token = _token_from_url(sender.messages[0]["reset_url"])

    reset = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={
            "token": token,
            "new_password": "A-strong-reset-password-9!",
        },
    )
    assert reset.status_code == 204

    old_session = await client.get("/api/v1/auth/me", headers=auth_headers)
    assert old_session.status_code == 401

    old_password = await client.post(
        "/api/v1/auth/login",
        json={"email": "test@example.com", "password": "testpass123"},
    )
    new_password = await client.post(
        "/api/v1/auth/login",
        json={
            "email": "test@example.com",
            "password": "A-strong-reset-password-9!",
        },
    )
    assert old_password.status_code == 401
    assert new_password.status_code == 200

    replay = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={
            "token": token,
            "new_password": "A-different-password-8!",
        },
    )
    assert replay.status_code == 400


@pytest.mark.asyncio
async def test_password_reset_rejects_expired_token(
    client,
    auth_headers,
    db_session,
    monkeypatch,
):
    sender = FakeSystemEmailSender()
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: sender,
        raising=False,
    )

    requested = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": "test@example.com"},
    )
    assert requested.status_code == 202
    token = _token_from_url(sender.messages[0]["reset_url"])
    token_hash = hashlib.sha256(token.encode("utf-8")).hexdigest()

    await db_session.execute(
        text(
            "UPDATE password_reset_tokens "
            "SET expires_at = :expires_at "
            "WHERE token_hash = :token_hash"
        ),
        {
            "expires_at": datetime.now(timezone.utc) - timedelta(minutes=1),
            "token_hash": token_hash,
        },
    )
    await db_session.commit()

    expired = await client.post(
        "/api/v1/auth/password-reset/confirm",
        json={
            "token": token,
            "new_password": "A-strong-reset-password-9!",
        },
    )
    assert expired.status_code == 400


@pytest.mark.asyncio
async def test_email_failure_invalidates_token_and_stays_enumeration_safe(
    client,
    auth_headers,
    db_session,
    monkeypatch,
):
    monkeypatch.setattr(
        "app.routers.auth.get_system_email_sender",
        lambda: FailingSystemEmailSender(),
        raising=False,
    )

    response = await client.post(
        "/api/v1/auth/password-reset/request",
        json={"email": "test@example.com"},
    )
    assert response.status_code == 202

    row = (
        await db_session.execute(
            text(
                "SELECT used_at, provider_message_id "
                "FROM password_reset_tokens LIMIT 1"
            )
        )
    ).one()
    assert row.used_at is not None
    assert row.provider_message_id is None


@pytest.mark.asyncio
async def test_change_password_rejects_reusing_current_password(
    client,
):
    current_password = "testpass12345"
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "change-password-same@example.com",
            "username": "change_same",
            "password": current_password,
        },
    )
    assert registered.status_code == 201
    auth_headers = {
        "Authorization": f"Bearer {registered.json()['access_token']}"
    }

    response = await client.post(
        "/api/v1/auth/change-password",
        json={
            "current_password": current_password,
            "new_password": current_password,
        },
        headers=auth_headers,
    )

    assert response.status_code == 400
    assert "当前密码相同" in response.json()["detail"]
