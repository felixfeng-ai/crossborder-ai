"""add validation evidence loop

Revision ID: 088_validation_evidence_loop
Revises: 087_marketing_profit
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "088_validation_evidence_loop"
down_revision: Union[str, None] = "087_marketing_profit"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """创建验证页、证据事件、决策快照并关联营销活动。"""

    with op.batch_alter_table("market_validation_experiments") as batch_op:
        batch_op.add_column(sa.Column("campaign_id", sa.Uuid(), nullable=True))
        batch_op.create_foreign_key(
            "fk_market_validation_experiments_campaign_id",
            "marketing_campaigns",
            ["campaign_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index(
            op.f("ix_market_validation_experiments_campaign_id"),
            ["campaign_id"],
            unique=False,
        )

    op.create_table(
        "validation_landing_pages",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("experiment_id", sa.Uuid(), nullable=False),
        sa.Column("public_id", sa.String(length=64), nullable=False),
        sa.Column("title", sa.String(length=500), nullable=False),
        sa.Column("headline", sa.Text(), nullable=False),
        sa.Column("description", sa.Text(), nullable=False),
        sa.Column("cta_label", sa.String(length=200), nullable=False),
        sa.Column("cta_type", sa.String(length=50), nullable=False),
        sa.Column(
            "privacy_note",
            sa.Text(),
            server_default="联系方式仅用于本次产品验证。",
            nullable=False,
        ),
        sa.Column("content_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column("status", sa.String(length=20), server_default="draft", nullable=False),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["experiment_id"],
            ["market_validation_experiments.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "experiment_id",
            name="uq_validation_landing_pages_experiment",
        ),
        sa.UniqueConstraint("public_id"),
    )
    for column in ("user_id", "workspace_id", "experiment_id", "public_id", "status"):
        op.create_index(
            op.f(f"ix_validation_landing_pages_{column}"),
            "validation_landing_pages",
            [column],
            unique=column == "public_id",
        )

    op.create_table(
        "validation_evidence_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("experiment_id", sa.Uuid(), nullable=False),
        sa.Column("landing_page_id", sa.Uuid(), nullable=True),
        sa.Column("event_type", sa.String(length=50), nullable=False),
        sa.Column("source", sa.String(length=30), server_default="manual", nullable=False),
        sa.Column("idempotency_key", sa.String(length=160), nullable=False),
        sa.Column(
            "occurred_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("value_amount", sa.Numeric(12, 2), nullable=True),
        sa.Column("currency", sa.String(length=8), nullable=True),
        sa.Column("cost_amount", sa.Numeric(12, 2), nullable=True),
        sa.Column("cost_currency", sa.String(length=8), nullable=True),
        sa.Column(
            "verification_status",
            sa.String(length=30),
            server_default="unverified",
            nullable=False,
        ),
        sa.Column("proof_url", sa.Text(), nullable=True),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column("metadata_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column("contact_encrypted", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["experiment_id"],
            ["market_validation_experiments.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["landing_page_id"],
            ["validation_landing_pages.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "experiment_id",
            "idempotency_key",
            name="uq_validation_evidence_experiment_idempotency",
        ),
    )
    for column in (
        "user_id",
        "workspace_id",
        "experiment_id",
        "landing_page_id",
        "event_type",
        "occurred_at",
        "verification_status",
    ):
        op.create_index(
            op.f(f"ix_validation_evidence_events_{column}"),
            "validation_evidence_events",
            [column],
            unique=False,
        )

    op.create_table(
        "validation_decision_snapshots",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("experiment_id", sa.Uuid(), nullable=False),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("decision", sa.String(length=30), nullable=False),
        sa.Column("rationale", sa.Text(), nullable=False),
        sa.Column("summary_json", sa.Text(), nullable=False),
        sa.Column(
            "rules_version",
            sa.String(length=30),
            server_default="validation-v1",
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["experiment_id"],
            ["market_validation_experiments.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in ("workspace_id", "experiment_id", "decision"):
        op.create_index(
            op.f(f"ix_validation_decision_snapshots_{column}"),
            "validation_decision_snapshots",
            [column],
            unique=False,
        )


def downgrade() -> None:
    """移除验证证据闭环表并保留原验证实验。"""

    op.drop_table("validation_decision_snapshots")
    op.drop_table("validation_evidence_events")
    op.drop_table("validation_landing_pages")
    with op.batch_alter_table("market_validation_experiments") as batch_op:
        batch_op.drop_index(
            op.f("ix_market_validation_experiments_campaign_id")
        )
        batch_op.drop_constraint(
            "fk_market_validation_experiments_campaign_id",
            type_="foreignkey",
        )
        batch_op.drop_column("campaign_id")
