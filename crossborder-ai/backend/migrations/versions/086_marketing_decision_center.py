"""add marketing decision center

Revision ID: 086_marketing_decision
Revises: 085_market_validation
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "086_marketing_decision"
down_revision: Union[str, None] = "085_market_validation"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """创建营销事实、决策建议和报表设置表。"""

    op.create_table(
        "marketing_performance_daily_facts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("report_date", sa.Date(), nullable=False),
        sa.Column(
            "report_timezone",
            sa.String(length=64),
            server_default="UTC",
            nullable=False,
        ),
        sa.Column("channel", sa.String(length=30), nullable=False),
        sa.Column("source", sa.String(length=50), nullable=False),
        sa.Column("account_id", sa.String(length=255), server_default="", nullable=False),
        sa.Column(
            "campaign_external_id",
            sa.String(length=255),
            server_default="",
            nullable=False,
        ),
        sa.Column(
            "ad_group_external_id",
            sa.String(length=255),
            server_default="",
            nullable=False,
        ),
        sa.Column(
            "ad_external_id",
            sa.String(length=255),
            server_default="",
            nullable=False,
        ),
        sa.Column(
            "creative_type",
            sa.String(length=30),
            server_default="unknown",
            nullable=False,
        ),
        sa.Column("creative_id", sa.String(length=255), server_default="", nullable=False),
        sa.Column("marketing_campaign_id", sa.Uuid(), nullable=True),
        sa.Column("ad_launch_id", sa.Uuid(), nullable=True),
        sa.Column("validation_experiment_id", sa.Uuid(), nullable=True),
        sa.Column("product_id", sa.Uuid(), nullable=True),
        sa.Column("market", sa.String(length=50), server_default="", nullable=False),
        sa.Column("currency", sa.String(length=10), server_default="USD", nullable=False),
        sa.Column("impressions", sa.Integer(), server_default="0", nullable=False),
        sa.Column("clicks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("spend", sa.Float(), server_default="0", nullable=False),
        sa.Column("leads", sa.Integer(), server_default="0", nullable=False),
        sa.Column("reservations", sa.Integer(), server_default="0", nullable=False),
        sa.Column("trials", sa.Integer(), server_default="0", nullable=False),
        sa.Column("orders", sa.Integer(), server_default="0", nullable=False),
        sa.Column("conversions", sa.Integer(), server_default="0", nullable=False),
        sa.Column("platform_revenue", sa.Float(), server_default="0", nullable=False),
        sa.Column(
            "store_confirmed_revenue",
            sa.Float(),
            server_default="0",
            nullable=False,
        ),
        sa.Column("refunds", sa.Float(), server_default="0", nullable=False),
        sa.Column("metadata_json", sa.Text(), server_default="{}", nullable=False),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["marketing_campaign_id"],
            ["marketing_campaigns.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["ad_launch_id"],
            ["ad_launch_drafts.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["validation_experiment_id"],
            ["market_validation_experiments.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(["product_id"], ["products.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "source",
            "report_date",
            "account_id",
            "campaign_external_id",
            "ad_group_external_id",
            "ad_external_id",
            "creative_id",
            "currency",
            name="uq_marketing_fact_source_daily_scope",
        ),
    )
    for column in (
        "user_id",
        "report_date",
        "channel",
        "source",
        "marketing_campaign_id",
        "ad_launch_id",
        "validation_experiment_id",
        "product_id",
    ):
        op.create_index(
            op.f(f"ix_marketing_performance_daily_facts_{column}"),
            "marketing_performance_daily_facts",
            [column],
            unique=False,
        )

    op.create_table(
        "marketing_decision_recommendations",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("dedupe_key", sa.String(length=180), nullable=False),
        sa.Column("entity_type", sa.String(length=30), nullable=False),
        sa.Column("entity_id", sa.String(length=64), nullable=False),
        sa.Column("marketing_campaign_id", sa.Uuid(), nullable=True),
        sa.Column("decision_type", sa.String(length=40), nullable=False),
        sa.Column("severity", sa.String(length=20), server_default="info", nullable=False),
        sa.Column("confidence", sa.String(length=20), server_default="low", nullable=False),
        sa.Column("status", sa.String(length=20), server_default="pending", nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("reason", sa.Text(), nullable=False),
        sa.Column("recommended_action", sa.Text(), nullable=False),
        sa.Column("evidence_json", sa.Text(), nullable=False),
        sa.Column("confirmed_by", sa.Uuid(), nullable=True),
        sa.Column("confirmed_at", sa.DateTime(timezone=True), nullable=True),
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
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["marketing_campaign_id"],
            ["marketing_campaigns.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(["confirmed_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "dedupe_key",
            name="uq_marketing_decision_workspace_dedupe",
        ),
    )
    for column in (
        "user_id",
        "workspace_id",
        "entity_id",
        "marketing_campaign_id",
        "decision_type",
    ):
        op.create_index(
            op.f(f"ix_marketing_decision_recommendations_{column}"),
            "marketing_decision_recommendations",
            [column],
            unique=False,
        )

    op.create_table(
        "marketing_reporting_settings",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("base_currency", sa.String(length=10), server_default="USD", nullable=False),
        sa.Column("report_timezone", sa.String(length=64), server_default="UTC", nullable=False),
        sa.Column(
            "attribution_window_days",
            sa.Integer(),
            server_default="7",
            nullable=False,
        ),
        sa.Column(
            "default_cac_ceiling",
            sa.Float(),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "default_roas_floor",
            sa.Float(),
            server_default="1.5",
            nullable=False,
        ),
        sa.Column(
            "minimum_sample_clicks",
            sa.Integer(),
            server_default="20",
            nullable=False,
        ),
        sa.Column(
            "minimum_sample_impressions",
            sa.Integer(),
            server_default="500",
            nullable=False,
        ),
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
            ["workspace_id"],
            ["workspaces.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("workspace_id"),
    )
    op.create_index(
        op.f("ix_marketing_reporting_settings_workspace_id"),
        "marketing_reporting_settings",
        ["workspace_id"],
        unique=True,
    )


def downgrade() -> None:
    """移除营销决策中心 P0 表。"""

    op.drop_index(
        op.f("ix_marketing_reporting_settings_workspace_id"),
        table_name="marketing_reporting_settings",
    )
    op.drop_table("marketing_reporting_settings")
    for column in (
        "decision_type",
        "marketing_campaign_id",
        "entity_id",
        "workspace_id",
        "user_id",
    ):
        op.drop_index(
            op.f(f"ix_marketing_decision_recommendations_{column}"),
            table_name="marketing_decision_recommendations",
        )
    op.drop_table("marketing_decision_recommendations")
    for column in (
        "product_id",
        "validation_experiment_id",
        "ad_launch_id",
        "marketing_campaign_id",
        "source",
        "channel",
        "report_date",
        "user_id",
    ):
        op.drop_index(
            op.f(f"ix_marketing_performance_daily_facts_{column}"),
            table_name="marketing_performance_daily_facts",
        )
    op.drop_table("marketing_performance_daily_facts")

