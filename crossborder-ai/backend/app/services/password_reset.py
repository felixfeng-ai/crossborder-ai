"""账号找回密码令牌与邮件投递。"""

from __future__ import annotations

import hashlib
import logging
from datetime import timedelta

import httpx

from app.core.config import settings
from app.core.security import create_access_token
from app.models.user import User


logger = logging.getLogger("veyaship")
PASSWORD_RESET_PURPOSE = "password_reset"
PASSWORD_RESET_TTL_MINUTES = 30


def _password_fingerprint(user: User) -> str:
    """密码变更后让旧重置令牌自动失效。"""

    return hashlib.sha256(
        str(user.password_hash).encode("utf-8")
    ).hexdigest()[:20]


def create_password_reset_token(user: User) -> str:
    """生成短时、一次性的密码重置令牌。"""

    return create_access_token(
        subject=str(user.id),
        extra_claims={
            "purpose": PASSWORD_RESET_PURPOSE,
            "password_fingerprint": _password_fingerprint(user),
        },
        expires_delta=timedelta(minutes=PASSWORD_RESET_TTL_MINUTES),
    )


def reset_token_matches_user(payload: dict, user: User) -> bool:
    """校验用途和密码指纹，防止令牌重放或跨账号使用。"""

    return (
        payload.get("purpose") == PASSWORD_RESET_PURPOSE
        and str(payload.get("sub") or "") == str(user.id)
        and str(payload.get("password_fingerprint") or "")
        == _password_fingerprint(user)
    )


async def send_password_reset_email(
    *,
    email: str,
    token: str,
) -> bool:
    """优先通过 Resend 投递；未配置时记录告警而不泄露给调用方。"""

    api_key = (settings.RESEND_API_KEY or "").strip()
    if not api_key:
        logger.warning(
            "密码重置邮件未发送：RESEND_API_KEY 未配置"
        )
        return False
    reset_url = (
        f"{settings.PUBLIC_APP_URL.rstrip('/')}/reset-password"
        f"?token={token}"
    )
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            response = await client.post(
                "https://api.resend.com/emails",
                headers={"Authorization": f"Bearer {api_key}"},
                json={
                    "from": settings.PASSWORD_RESET_FROM_EMAIL,
                    "to": [email],
                    "subject": "重置你的 VeyaShip 密码",
                    "text": (
                        "请在 30 分钟内打开以下链接重置密码：\n"
                        f"{reset_url}\n\n"
                        "如果不是你发起的操作，可以忽略这封邮件。"
                    ),
                },
            )
            response.raise_for_status()
        return True
    except Exception as exc:
        # 对调用方保持统一响应，避免通过错误差异枚举账号。
        logger.warning("密码重置邮件发送失败：%s", str(exc)[:200])
        return False
