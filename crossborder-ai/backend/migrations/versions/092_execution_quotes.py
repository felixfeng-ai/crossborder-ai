"""add execution quotes for paid and side-effect confirmations

Revision ID: 092_execution_quotes
Revises: 091_creem_billing_event_loop
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "092_execution_quotes"
down_revision: Union[str, None] = "091_creem_billing_event_loop"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """创建统一执行报价表，记录费用、副作用、确认和消费状态。"""

    op.create_table(
        "execution_quotes",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("capability", sa.String(length=80), nullable=False),
        sa.Column(
            "target_id",
            sa.String(length=200),
            server_default="",
            nullable=False,
        ),
        sa.Column(
            "quote_version",
            sa.String(length=20),
            server_default="1.0",
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.String(length=30),
            server_default="awaiting_confirmation",
            nullable=False,
        ),
        sa.Column("parameter_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "parameters_json",
            sa.Text(),
            server_default="{}",
            nullable=False,
        ),
        sa.Column(
            "snapshot_json",
            sa.Text(),
            server_default="{}",
            nullable=False,
        ),
        sa.Column(
            "total_credits",
            sa.Integer(),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "available_credits",
            sa.Integer(),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "sufficient_credits",
            sa.Boolean(),
            server_default=sa.true(),
            nullable=False,
        ),
        sa.Column(
            "charge_mode",
            sa.String(length=30),
            server_default="free",
            nullable=False,
        ),
        sa.Column(
            "refund_policy",
            sa.String(length=30),
            server_default="none",
            nullable=False,
        ),
        sa.Column("estimated_duration_seconds", sa.Integer(), nullable=True),
        sa.Column("idempotency_key", sa.String(length=160), nullable=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("reference_type", sa.String(length=64), nullable=True),
        sa.Column("reference_id", sa.String(length=128), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["confirmed_by_user_id"],
            ["users.id"],
            name="fk_execution_quotes_confirmed_by_user_id",
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            name="fk_execution_quotes_user_id",
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            name="fk_execution_quotes_workspace_id",
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "capability",
            "idempotency_key",
            name="uq_execution_quotes_workspace_capability_idem",
        ),
    )
    op.create_index(
        op.f("ix_execution_quotes_capability"),
        "execution_quotes",
        ["capability"],
        unique=False,
    )
    op.create_index(
        op.f("ix_execution_quotes_expires_at"),
        "execution_quotes",
        ["expires_at"],
        unique=False,
    )
    op.create_index(
        op.f("ix_execution_quotes_reference_id"),
        "execution_quotes",
        ["reference_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_execution_quotes_status"),
        "execution_quotes",
        ["status"],
        unique=False,
    )
    op.create_index(
        op.f("ix_execution_quotes_user_id"),
        "execution_quotes",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_execution_quotes_workspace_id"),
        "execution_quotes",
        ["workspace_id"],
        unique=False,
    )
    op.create_index(
        "ix_execution_quotes_workspace_status",
        "execution_quotes",
        ["workspace_id", "status"],
        unique=False,
    )
    op.create_index(
        "ix_execution_quotes_user_status",
        "execution_quotes",
        ["user_id", "status"],
        unique=False,
    )
    with op.batch_alter_table("action_runs") as batch_op:
        batch_op.add_column(
            sa.Column("execution_quote_id", sa.Uuid(), nullable=True)
        )
        batch_op.create_foreign_key(
            "fk_action_runs_execution_quote_id",
            "execution_quotes",
            ["execution_quote_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index(
            op.f("ix_action_runs_execution_quote_id"),
            ["execution_quote_id"],
            unique=False,
        )


def downgrade() -> None:
    """删除统一执行报价表。"""

    with op.batch_alter_table("action_runs") as batch_op:
        batch_op.drop_index(op.f("ix_action_runs_execution_quote_id"))
        batch_op.drop_constraint(
            "fk_action_runs_execution_quote_id",
            type_="foreignkey",
        )
        batch_op.drop_column("execution_quote_id")
    op.drop_table("execution_quotes")
