"""一次性密码重置令牌的签发、校验和消费。"""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import hash_password
from app.models.password_reset_token import PasswordResetToken
from app.models.user import User
from app.services.auth_sessions import revoke_all_sessions


class PasswordResetRejected(ValueError):
    """令牌无效、过期或已经被使用。"""


def hash_reset_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


async def issue_password_reset_token(
    db: AsyncSession,
    *,
    user: User,
    requested_ip_hash: str | None,
) -> tuple[str, PasswordResetToken] | None:
    """签发令牌；冷却期内重复申请返回 None。"""

    now = datetime.now(timezone.utc)
    latest = (
        await db.execute(
            select(PasswordResetToken)
            .where(PasswordResetToken.user_id == user.id)
            .order_by(PasswordResetToken.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if latest is not None and now - _utc(latest.created_at) < timedelta(
        seconds=settings.PASSWORD_RESET_REQUEST_COOLDOWN_SECONDS
    ):
        return None

    await db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.user_id == user.id,
            PasswordResetToken.used_at.is_(None),
        )
        .values(used_at=now)
        .execution_options(synchronize_session=False)
    )

    raw_token = secrets.token_urlsafe(32)
    token = PasswordResetToken(
        user_id=user.id,
        token_hash=hash_reset_token(raw_token),
        expires_at=now
        + timedelta(minutes=settings.PASSWORD_RESET_TOKEN_TTL_MINUTES),
        requested_ip_hash=requested_ip_hash,
    )
    db.add(token)
    await db.flush()
    return raw_token, token


async def invalidate_password_reset_token(
    db: AsyncSession,
    *,
    token: PasswordResetToken,
) -> None:
    token.used_at = datetime.now(timezone.utc)
    await db.flush()


async def consume_password_reset_token(
    db: AsyncSession,
    *,
    raw_token: str,
    new_password: str,
) -> User:
    """原子消费令牌，更新密码并撤销全部设备会话。"""

    digest = hash_reset_token(raw_token)
    now = datetime.now(timezone.utc)
    token = (
        await db.execute(
            select(PasswordResetToken).where(
                PasswordResetToken.token_hash == digest
            )
        )
    ).scalar_one_or_none()
    if (
        token is None
        or token.used_at is not None
        or _utc(token.expires_at) <= now
    ):
        raise PasswordResetRejected("链接无效或已过期")

    user = (
        await db.execute(
            select(User)
            .where(User.id == token.user_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if user is None or user.deleted_at is not None:
        raise PasswordResetRejected("链接无效或已过期")

    consumed = await db.execute(
        update(PasswordResetToken)
        .where(
            PasswordResetToken.id == token.id,
            PasswordResetToken.used_at.is_(None),
            PasswordResetToken.expires_at > now,
        )
        .values(used_at=now)
        .execution_options(synchronize_session=False)
    )
    if consumed.rowcount != 1:
        raise PasswordResetRejected("链接无效或已过期")

    user.password_hash = hash_password(new_password)
    await revoke_all_sessions(
        db,
        user_id=user.id,
        reason="password_reset",
    )
    await db.flush()
    return user
