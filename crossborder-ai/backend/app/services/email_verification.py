"""邮箱所有权验证令牌的签发、重发和消费。"""

import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from uuid import UUID

from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.email_verification_token import EmailVerificationToken
from app.models.user import User
from app.services.auth_sessions import revoke_all_sessions


class EmailVerificationRejected(ValueError):
    """验证令牌无效、过期或已经被使用。"""


class EmailAlreadyInUse(EmailVerificationRejected):
    """目标邮箱已被其他账号占用。"""


def hash_email_verification_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def _utc(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


async def issue_email_verification_token(
    db: AsyncSession,
    *,
    user: User,
    requested_ip_hash: str | None,
    purpose: str = "registration",
    target_email: str | None = None,
) -> tuple[str, EmailVerificationToken] | None:
    """签发令牌；冷却期内重复申请返回 None。"""

    now = datetime.now(timezone.utc)
    latest = (
        await db.execute(
            select(EmailVerificationToken)
            .where(
                EmailVerificationToken.user_id == user.id,
                EmailVerificationToken.purpose == purpose,
            )
            .order_by(EmailVerificationToken.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    if latest is not None and now - _utc(latest.created_at) < timedelta(
        seconds=settings.EMAIL_VERIFICATION_REQUEST_COOLDOWN_SECONDS
    ):
        return None

    await db.execute(
        update(EmailVerificationToken)
        .where(
            EmailVerificationToken.user_id == user.id,
            EmailVerificationToken.purpose == purpose,
            EmailVerificationToken.used_at.is_(None),
        )
        .values(used_at=now)
        .execution_options(synchronize_session=False)
    )

    raw_token = secrets.token_urlsafe(32)
    token = EmailVerificationToken(
        user_id=user.id,
        token_hash=hash_email_verification_token(raw_token),
        purpose=purpose,
        target_email=(target_email or user.email).strip().lower(),
        expires_at=now
        + timedelta(minutes=settings.EMAIL_VERIFICATION_TOKEN_TTL_MINUTES),
        requested_ip_hash=requested_ip_hash,
    )
    db.add(token)
    await db.flush()
    return raw_token, token


async def invalidate_email_verification_token(
    db: AsyncSession,
    *,
    token: EmailVerificationToken,
) -> None:
    token.used_at = datetime.now(timezone.utc)
    await db.flush()


async def consume_email_verification_token(
    db: AsyncSession,
    *,
    raw_token: str,
) -> tuple[User, str, str]:
    """原子消费验证令牌，并标记邮箱已验证。"""

    digest = hash_email_verification_token(raw_token)
    now = datetime.now(timezone.utc)
    token = (
        await db.execute(
            select(EmailVerificationToken).where(
                EmailVerificationToken.token_hash == digest
            )
        )
    ).scalar_one_or_none()
    if (
        token is None
        or token.used_at is not None
        or _utc(token.expires_at) <= now
    ):
        raise EmailVerificationRejected("链接无效或已过期")

    user = (
        await db.execute(
            select(User)
            .where(User.id == token.user_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if user is None or user.deleted_at is not None:
        raise EmailVerificationRejected("链接无效或已过期")

    consumed = await db.execute(
        update(EmailVerificationToken)
        .where(
            EmailVerificationToken.id == token.id,
            EmailVerificationToken.used_at.is_(None),
            EmailVerificationToken.expires_at > now,
        )
        .values(used_at=now)
        .execution_options(synchronize_session=False)
    )
    if consumed.rowcount != 1:
        raise EmailVerificationRejected("链接无效或已过期")

    purpose = token.purpose or "registration"
    target_email = (token.target_email or user.email).strip().lower()
    if purpose == "change_email":
        conflict = (
            await db.execute(
                select(User.id)
                .where(
                    func.lower(User.email) == target_email,
                    User.id != user.id,
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        if conflict is not None:
            raise EmailAlreadyInUse("该邮箱已被其他账号使用")
        user.email = target_email

    user.email_verified_at = now
    user.email_verification_source = "email_link"
    await revoke_all_sessions(
        db,
        user_id=user.id,
        reason="email_verified",
    )
    await db.flush()
    return user, purpose, target_email


async def get_pending_email_change(
    db: AsyncSession,
    *,
    user_id: UUID,
) -> EmailVerificationToken | None:
    """返回仍未使用且有效的换绑目标，用于账号安全页展示。"""

    now = datetime.now(timezone.utc)
    return (
        await db.execute(
            select(EmailVerificationToken)
            .where(
                EmailVerificationToken.user_id == user_id,
                EmailVerificationToken.purpose == "change_email",
                EmailVerificationToken.used_at.is_(None),
                EmailVerificationToken.expires_at > now,
            )
            .order_by(EmailVerificationToken.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
