"""add market validation experiments

Revision ID: 085_market_validation
Revises: 084_ad_launch_drafts
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "085_market_validation"
down_revision: Union[str, None] = "084_ad_launch_drafts"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """创建出海机会验证实验表。"""

    op.create_table(
        "market_validation_experiments",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=True),
        sa.Column("product_name", sa.String(length=500), nullable=False),
        sa.Column("product_type", sa.String(length=40), nullable=False),
        sa.Column("market", sa.String(length=50), nullable=False),
        sa.Column("language", sa.String(length=30), nullable=False),
        sa.Column("price_amount", sa.Numeric(12, 2), nullable=False),
        sa.Column("price_currency", sa.String(length=8), nullable=False),
        sa.Column("target_customer", sa.Text(), nullable=False),
        sa.Column("hypothesis", sa.Text(), nullable=False),
        sa.Column("evidence_target", sa.String(length=50), nullable=False),
        sa.Column(
            "primary_channel",
            sa.String(length=20),
            server_default="both",
            nullable=False,
        ),
        sa.Column("test_budget", sa.Numeric(12, 2), nullable=False),
        sa.Column(
            "test_budget_currency",
            sa.String(length=8),
            server_default="USD",
            nullable=False,
        ),
        sa.Column(
            "status",
            sa.String(length=30),
            server_default="planned",
            nullable=False,
        ),
        sa.Column("plan_json", sa.Text(), nullable=False),
        sa.Column("result_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column("confirmation_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("idempotency_key", sa.String(length=100), nullable=False),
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
            ["product_id"],
            ["products.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "user_id",
            "idempotency_key",
            name="uq_market_validation_workspace_user_idempotency",
        ),
    )
    op.create_index(
        op.f("ix_market_validation_experiments_user_id"),
        "market_validation_experiments",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_market_validation_experiments_workspace_id"),
        "market_validation_experiments",
        ["workspace_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_market_validation_experiments_product_id"),
        "market_validation_experiments",
        ["product_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_market_validation_experiments_product_type"),
        "market_validation_experiments",
        ["product_type"],
        unique=False,
    )
    op.create_index(
        op.f("ix_market_validation_experiments_evidence_target"),
        "market_validation_experiments",
        ["evidence_target"],
        unique=False,
    )
    op.create_index(
        op.f("ix_market_validation_experiments_status"),
        "market_validation_experiments",
        ["status"],
        unique=False,
    )


def downgrade() -> None:
    """移除出海验证实验表。"""

    op.drop_index(
        op.f("ix_market_validation_experiments_status"),
        table_name="market_validation_experiments",
    )
    op.drop_index(
        op.f("ix_market_validation_experiments_evidence_target"),
        table_name="market_validation_experiments",
    )
    op.drop_index(
        op.f("ix_market_validation_experiments_product_type"),
        table_name="market_validation_experiments",
    )
    op.drop_index(
        op.f("ix_market_validation_experiments_product_id"),
        table_name="market_validation_experiments",
    )
    op.drop_index(
        op.f("ix_market_validation_experiments_workspace_id"),
        table_name="market_validation_experiments",
    )
    op.drop_index(
        op.f("ix_market_validation_experiments_user_id"),
        table_name="market_validation_experiments",
    )
    op.drop_table("market_validation_experiments")

