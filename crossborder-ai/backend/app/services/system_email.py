"""平台级事务邮件发送，不复用卖家客服邮箱渠道。"""

import html
from pathlib import Path
from string import Template
from typing import Protocol

import httpx

from app.core.config import settings


class SystemEmailUnavailable(RuntimeError):
    """系统邮件通道未配置。"""


class SystemEmailSender(Protocol):
    async def send_password_reset(
        self,
        *,
        to_email: str,
        reset_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str | None: ...

    async def send_email_verification(
        self,
        *,
        to_email: str,
        verification_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str | None: ...

    async def send_email_change(
        self,
        *,
        to_email: str,
        verification_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str | None: ...


def _template(name: str) -> str:
    path = Path(__file__).resolve().parents[1] / "templates" / "email" / name
    return path.read_text(encoding="utf-8")


class ResendSystemEmailSender:
    endpoint = "https://api.resend.com/emails"

    def __init__(self, *, api_key: str, from_email: str, reply_to: str = ""):
        self.api_key = api_key
        self.from_email = from_email
        self.reply_to = reply_to

    async def _send(
        self,
        *,
        to_email: str,
        subject: str,
        text: str,
        html_body: str,
        idempotency_key: str,
    ) -> str | None:
        payload = {
            "from": self.from_email,
            "to": [to_email],
            "subject": subject,
            "text": text,
            "html": html_body,
        }
        if self.reply_to:
            payload["reply_to"] = self.reply_to
        async with httpx.AsyncClient(
            timeout=settings.SYSTEM_EMAIL_TIMEOUT_SECONDS
        ) as client:
            response = await client.post(
                self.endpoint,
                headers={
                    "Authorization": f"Bearer {self.api_key}",
                    "Content-Type": "application/json",
                    "Idempotency-Key": idempotency_key,
                },
                json=payload,
            )
        response.raise_for_status()
        body = response.json()
        return body.get("id") if isinstance(body, dict) else None

    async def send_password_reset(
        self,
        *,
        to_email: str,
        reset_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str | None:
        safe_url = html.escape(reset_url, quote=True)
        text = Template(_template("password_reset.txt")).safe_substitute(
            reset_url=reset_url,
            expires_minutes=expires_minutes,
        )
        html_body = Template(_template("password_reset.html")).safe_substitute(
            reset_url=safe_url,
            expires_minutes=expires_minutes,
        )
        return await self._send(
            to_email=to_email,
            subject="重置你的 VeyaShip 密码",
            text=text,
            html_body=html_body,
            idempotency_key=idempotency_key,
        )

    async def send_email_verification(
        self,
        *,
        to_email: str,
        verification_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str | None:
        safe_url = html.escape(verification_url, quote=True)
        text = Template(_template("email_verification.txt")).safe_substitute(
            verification_url=verification_url,
            expires_minutes=expires_minutes,
        )
        html_body = Template(_template("email_verification.html")).safe_substitute(
            verification_url=safe_url,
            expires_minutes=expires_minutes,
        )
        return await self._send(
            to_email=to_email,
            subject="验证你的 VeyaShip 邮箱",
            text=text,
            html_body=html_body,
            idempotency_key=idempotency_key,
        )

    async def send_email_change(
        self,
        *,
        to_email: str,
        verification_url: str,
        expires_minutes: int,
        idempotency_key: str,
    ) -> str | None:
        safe_url = html.escape(verification_url, quote=True)
        text = Template(_template("email_change.txt")).safe_substitute(
            verification_url=verification_url,
            expires_minutes=expires_minutes,
        )
        html_body = Template(_template("email_change.html")).safe_substitute(
            verification_url=safe_url,
            expires_minutes=expires_minutes,
        )
        return await self._send(
            to_email=to_email,
            subject="确认你的 VeyaShip 新邮箱",
            text=text,
            html_body=html_body,
            idempotency_key=idempotency_key,
        )


def get_system_email_sender() -> SystemEmailSender:
    api_key = settings.RESEND_API_KEY.strip()
    from_email = settings.AUTH_EMAIL_FROM.strip()
    if not api_key or not from_email:
        raise SystemEmailUnavailable("系统邮件发送尚未配置")
    return ResendSystemEmailSender(
        api_key=api_key,
        from_email=from_email,
        reply_to=settings.AUTH_EMAIL_REPLY_TO.strip(),
    )
