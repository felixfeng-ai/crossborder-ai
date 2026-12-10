"""add email ownership verification

Revision ID: 088_email_verification
Revises: 087_password_reset_tokens
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql


revision: str = "088_email_verification"
down_revision: Union[str, None] = "087_password_reset_tokens"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _uuid_type():
    return (
        postgresql.UUID(as_uuid=True)
        if op.get_bind().dialect.name == "postgresql"
        else sa.String(36)
    )


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    user_columns = {
        column["name"] for column in inspector.get_columns("users")
    }
    if "email_verified_at" not in user_columns:
        op.add_column(
            "users",
            sa.Column(
                "email_verified_at",
                sa.DateTime(timezone=True),
                nullable=True,
            ),
        )
        op.create_index(
            "ix_users_email_verified_at",
            "users",
            ["email_verified_at"],
        )

    # 历史账号此前已经可以直接登录，迁移时视为可信账号，避免上线即全员锁定。
    now_sql = (
        "CURRENT_TIMESTAMP"
        if op.get_bind().dialect.name == "sqlite"
        else "NOW()"
    )
    op.execute(
        "UPDATE users SET email_verified_at = "
        f"COALESCE(created_at, {now_sql}) "
        "WHERE email_verified_at IS NULL"
    )

    if inspector.has_table("email_verification_tokens"):
        return
    op.create_table(
        "email_verification_tokens",
        sa.Column("id", _uuid_type(), primary_key=True),
        sa.Column(
            "user_id",
            _uuid_type(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "token_hash",
            sa.String(64),
            nullable=False,
            unique=True,
        ),
        sa.Column(
            "expires_at",
            sa.DateTime(timezone=True),
            nullable=False,
        ),
        sa.Column(
            "used_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.Column("requested_ip_hash", sa.String(64), nullable=True),
        sa.Column("provider_message_id", sa.String(160), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    for name, columns, unique in (
        ("ix_email_verification_tokens_user_id", ["user_id"], False),
        ("ix_email_verification_tokens_token_hash", ["token_hash"], True),
        ("ix_email_verification_tokens_expires_at", ["expires_at"], False),
        ("ix_email_verification_tokens_used_at", ["used_at"], False),
        ("ix_email_verification_tokens_created_at", ["created_at"], False),
    ):
        op.create_index(
            name,
            "email_verification_tokens",
            columns,
            unique=unique,
        )


def downgrade() -> None:
    op.drop_table("email_verification_tokens")
    op.drop_index("ix_users_email_verified_at", table_name="users")
    op.drop_column("users", "email_verified_at")
