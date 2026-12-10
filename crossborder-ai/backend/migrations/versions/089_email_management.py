"""add email ownership source and change targets

Revision ID: 089_email_management
Revises: 088_email_verification
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "089_email_management"
down_revision: Union[str, None] = "088_email_verification"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    user_columns = {
        column["name"] for column in inspector.get_columns("users")
    }
    if "email_verification_source" not in user_columns:
        op.add_column(
            "users",
            sa.Column(
                "email_verification_source",
                sa.String(32),
                nullable=False,
                server_default="legacy_backfill",
            ),
        )

    token_columns = {
        column["name"]
        for column in inspector.get_columns("email_verification_tokens")
    }
    if "purpose" not in token_columns:
        op.add_column(
            "email_verification_tokens",
            sa.Column(
                "purpose",
                sa.String(32),
                nullable=False,
                server_default="registration",
            ),
        )
        op.create_index(
            "ix_email_verification_tokens_purpose",
            "email_verification_tokens",
            ["purpose"],
        )
    if "target_email" not in token_columns:
        op.add_column(
            "email_verification_tokens",
            sa.Column("target_email", sa.String(255), nullable=True),
        )

    op.execute(
        "UPDATE email_verification_tokens "
        "SET target_email = ("
        "SELECT users.email FROM users "
        "WHERE users.id = email_verification_tokens.user_id"
        ") "
        "WHERE target_email IS NULL"
    )


def downgrade() -> None:
    op.drop_column("email_verification_tokens", "target_email")
    op.drop_index(
        "ix_email_verification_tokens_purpose",
        table_name="email_verification_tokens",
    )
    op.drop_column("email_verification_tokens", "purpose")
    op.drop_column("users", "email_verification_source")
