"""add marketing profit closed loop

Revision ID: 087_marketing_profit
Revises: 086_marketing_decision
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "087_marketing_profit"
down_revision: Union[str, None] = "086_marketing_decision"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """创建利润事实、归因、成本、汇率和费用配置表。"""

    with op.batch_alter_table("ad_launch_drafts") as batch_op:
        batch_op.add_column(
            sa.Column("marketing_campaign_id", sa.Uuid(), nullable=True)
        )
        batch_op.add_column(
            sa.Column("provider_status", sa.String(length=50), nullable=True)
        )
        batch_op.add_column(
            sa.Column(
                "provider_version",
                sa.Integer(),
                server_default="1",
                nullable=False,
            )
        )
        batch_op.add_column(
            sa.Column(
                "status_synced_at",
                sa.DateTime(timezone=True),
                nullable=True,
            )
        )
        batch_op.create_foreign_key(
            "fk_ad_launch_drafts_marketing_campaign_id",
            "marketing_campaigns",
            ["marketing_campaign_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index(
            op.f("ix_ad_launch_drafts_marketing_campaign_id"),
            ["marketing_campaign_id"],
            unique=False,
        )

    op.create_table(
        "marketing_ad_metric_daily_facts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("provider", sa.String(length=30), nullable=False),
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
        sa.Column("creative_id", sa.String(length=255), server_default="", nullable=False),
        sa.Column("marketing_campaign_id", sa.Uuid(), nullable=True),
        sa.Column("ad_launch_id", sa.Uuid(), nullable=True),
        sa.Column("video_project_id", sa.Uuid(), nullable=True),
        sa.Column("report_date", sa.Date(), nullable=False),
        sa.Column(
            "report_timezone",
            sa.String(length=64),
            server_default="UTC",
            nullable=False,
        ),
        sa.Column("market", sa.String(length=50), server_default="", nullable=False),
        sa.Column("currency", sa.String(length=10), server_default="USD", nullable=False),
        sa.Column(
            "base_currency",
            sa.String(length=10),
            server_default="USD",
            nullable=False,
        ),
        sa.Column(
            "exchange_rate",
            sa.Numeric(18, 8),
            server_default="1",
            nullable=False,
        ),
        sa.Column("impressions", sa.Integer(), server_default="0", nullable=False),
        sa.Column("clicks", sa.Integer(), server_default="0", nullable=False),
        sa.Column("spend", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column("spend_base", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column(
            "platform_reported_conversions",
            sa.Integer(),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "platform_reported_revenue",
            sa.Numeric(18, 4),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "platform_reported_revenue_base",
            sa.Numeric(18, 4),
            server_default="0",
            nullable=False,
        ),
        sa.Column("video_views", sa.Integer(), server_default="0", nullable=False),
        sa.Column("video_views_3s", sa.Integer(), server_default="0", nullable=False),
        sa.Column(
            "video_complete_views",
            sa.Integer(),
            server_default="0",
            nullable=False,
        ),
        sa.Column("video_quartile_25", sa.Integer(), server_default="0", nullable=False),
        sa.Column("video_quartile_50", sa.Integer(), server_default="0", nullable=False),
        sa.Column("video_quartile_75", sa.Integer(), server_default="0", nullable=False),
        sa.Column("video_quartile_100", sa.Integer(), server_default="0", nullable=False),
        sa.Column("metadata_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column("warnings_json", sa.Text(), server_default="[]", nullable=False),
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
            ["video_project_id"],
            ["marketing_video_projects.id"],
            ondelete="SET NULL",
        ),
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
            name="uq_marketing_ad_metric_daily_scope",
        ),
    )
    for column in (
        "user_id",
        "workspace_id",
        "provider",
        "source",
        "marketing_campaign_id",
        "ad_launch_id",
        "video_project_id",
        "report_date",
    ):
        op.create_index(
            op.f(f"ix_marketing_ad_metric_daily_facts_{column}"),
            "marketing_ad_metric_daily_facts",
            [column],
            unique=False,
        )

    op.create_table(
        "marketing_commerce_order_facts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("channel", sa.String(length=30), nullable=False),
        sa.Column("external_order_id", sa.String(length=255), nullable=False),
        sa.Column("order_created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("report_date", sa.Date(), nullable=False),
        sa.Column(
            "timezone",
            sa.String(length=64),
            server_default="UTC",
            nullable=False,
        ),
        sa.Column("market", sa.String(length=50), server_default="", nullable=False),
        sa.Column("currency", sa.String(length=10), server_default="USD", nullable=False),
        sa.Column(
            "base_currency",
            sa.String(length=10),
            server_default="USD",
            nullable=False,
        ),
        sa.Column(
            "exchange_rate",
            sa.Numeric(18, 8),
            server_default="1",
            nullable=False,
        ),
        sa.Column("gross_revenue", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column(
            "shipping_revenue",
            sa.Numeric(18, 4),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "discount_amount",
            sa.Numeric(18, 4),
            server_default="0",
            nullable=False,
        ),
        sa.Column("tax_amount", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column("refund_amount", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column("cogs_amount", sa.Numeric(18, 4), nullable=True),
        sa.Column("inbound_cost_amount", sa.Numeric(18, 4), nullable=True),
        sa.Column("fulfillment_cost_amount", sa.Numeric(18, 4), nullable=True),
        sa.Column("platform_fee_amount", sa.Numeric(18, 4), nullable=True),
        sa.Column("payment_fee_amount", sa.Numeric(18, 4), nullable=True),
        sa.Column("other_cost_amount", sa.Numeric(18, 4), nullable=True),
        sa.Column("net_revenue", sa.Numeric(18, 4), nullable=True),
        sa.Column("variable_profit_before_ads", sa.Numeric(18, 4), nullable=True),
        sa.Column(
            "attribution_type",
            sa.String(length=30),
            server_default="unattributed",
            nullable=False,
        ),
        sa.Column(
            "attribution_status",
            sa.String(length=30),
            server_default="unattributed",
            nullable=False,
        ),
        sa.Column("marketing_campaign_id", sa.Uuid(), nullable=True),
        sa.Column("ad_launch_id", sa.Uuid(), nullable=True),
        sa.Column("video_project_id", sa.Uuid(), nullable=True),
        sa.Column("creative_id", sa.String(length=255), server_default="", nullable=False),
        sa.Column("click_id", sa.String(length=255), nullable=True),
        sa.Column(
            "data_quality",
            sa.String(length=30),
            server_default="incomplete",
            nullable=False,
        ),
        sa.Column("warnings_json", sa.Text(), server_default="[]", nullable=False),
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
            ["video_project_id"],
            ["marketing_video_projects.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "channel",
            "external_order_id",
            name="uq_marketing_commerce_order_external",
        ),
    )
    for column in (
        "user_id",
        "workspace_id",
        "channel",
        "external_order_id",
        "order_created_at",
        "report_date",
        "marketing_campaign_id",
        "ad_launch_id",
        "video_project_id",
        "click_id",
    ):
        op.create_index(
            op.f(f"ix_marketing_commerce_order_facts_{column}"),
            "marketing_commerce_order_facts",
            [column],
            unique=False,
        )

    op.create_table(
        "marketing_attribution_touches",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("click_id", sa.String(length=255), nullable=False),
        sa.Column("marketing_campaign_id", sa.Uuid(), nullable=True),
        sa.Column("ad_launch_id", sa.Uuid(), nullable=True),
        sa.Column("video_project_id", sa.Uuid(), nullable=True),
        sa.Column("provider", sa.String(length=30), nullable=False),
        sa.Column("account_id", sa.String(length=255), server_default="", nullable=False),
        sa.Column(
            "campaign_external_id",
            sa.String(length=255),
            server_default="",
            nullable=False,
        ),
        sa.Column("ad_external_id", sa.String(length=255), server_default="", nullable=False),
        sa.Column("creative_id", sa.String(length=255), server_default="", nullable=False),
        sa.Column("utm_source", sa.String(length=100), server_default="", nullable=False),
        sa.Column(
            "utm_campaign",
            sa.String(length=255),
            server_default="",
            nullable=False,
        ),
        sa.Column("destination_url", sa.Text(), server_default="", nullable=False),
        sa.Column("landing_url", sa.Text(), nullable=False),
        sa.Column("occurred_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("click_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("last_clicked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("metadata_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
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
            ["video_project_id"],
            ["marketing_video_projects.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in (
        "workspace_id",
        "click_id",
        "marketing_campaign_id",
        "ad_launch_id",
        "video_project_id",
        "occurred_at",
        "expires_at",
        "last_clicked_at",
    ):
        op.create_index(
            op.f(f"ix_marketing_attribution_touches_{column}"),
            "marketing_attribution_touches",
            [column],
            unique=column == "click_id",
        )

    op.create_table(
        "marketing_fx_rates",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("source_currency", sa.String(length=10), nullable=False),
        sa.Column("target_currency", sa.String(length=10), nullable=False),
        sa.Column("rate_date", sa.Date(), nullable=False),
        sa.Column("rate", sa.Numeric(18, 8), nullable=False),
        sa.Column("source", sa.String(length=50), server_default="manual", nullable=False),
        sa.Column(
            "created_at",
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
        sa.UniqueConstraint(
            "workspace_id",
            "source_currency",
            "target_currency",
            "rate_date",
            "source",
            name="uq_marketing_fx_rate_daily_source",
        ),
    )
    op.create_index(
        op.f("ix_marketing_fx_rates_workspace_id"),
        "marketing_fx_rates",
        ["workspace_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_marketing_fx_rates_rate_date"),
        "marketing_fx_rates",
        ["rate_date"],
        unique=False,
    )

    op.create_table(
        "marketing_profit_settings",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column(
            "platform_fee_rate",
            sa.Numeric(10, 6),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "payment_fee_rate",
            sa.Numeric(10, 6),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "payment_fee_fixed",
            sa.Numeric(18, 4),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "default_fulfillment_cost",
            sa.Numeric(18, 4),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "default_other_cost",
            sa.Numeric(18, 4),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "auto_sync_orders",
            sa.Boolean(),
            server_default=sa.true(),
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
        op.f("ix_marketing_profit_settings_workspace_id"),
        "marketing_profit_settings",
        ["workspace_id"],
        unique=True,
    )

    op.create_table(
        "marketing_product_cost_snapshots",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("product_variant_id", sa.Uuid(), nullable=True),
        sa.Column("sku", sa.String(length=100), nullable=False),
        sa.Column("currency", sa.String(length=10), server_default="CNY", nullable=False),
        sa.Column("unit_cogs", sa.Numeric(18, 4), nullable=False),
        sa.Column(
            "inbound_shipping",
            sa.Numeric(18, 4),
            server_default="0",
            nullable=False,
        ),
        sa.Column("packaging", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column("other_cost", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column("effective_from", sa.DateTime(timezone=True), nullable=False),
        sa.Column("effective_to", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["product_variant_id"],
            ["product_variants.id"],
            ondelete="SET NULL",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in ("workspace_id", "product_variant_id", "sku", "effective_from", "effective_to"):
        op.create_index(
            op.f(f"ix_marketing_product_cost_snapshots_{column}"),
            "marketing_product_cost_snapshots",
            [column],
            unique=False,
        )

    op.create_table(
        "marketing_profit_daily_facts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("marketing_campaign_id", sa.Uuid(), nullable=True),
        sa.Column("ad_launch_id", sa.Uuid(), nullable=True),
        sa.Column("creative_id", sa.String(length=255), server_default="", nullable=False),
        sa.Column("report_date", sa.Date(), nullable=False),
        sa.Column("base_currency", sa.String(length=10), nullable=False),
        sa.Column("spend", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column("net_revenue", sa.Numeric(18, 4), server_default="0", nullable=False),
        sa.Column(
            "variable_profit_before_ads",
            sa.Numeric(18, 4),
            nullable=True,
        ),
        sa.Column(
            "contribution_profit",
            sa.Numeric(18, 4),
            nullable=True,
        ),
        sa.Column("roas", sa.Numeric(18, 4), nullable=True),
        sa.Column("roi", sa.Numeric(18, 4), nullable=True),
        sa.Column(
            "data_quality",
            sa.String(length=30),
            server_default="incomplete",
            nullable=False,
        ),
        sa.Column("warnings_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column(
            "formula_version",
            sa.String(length=20),
            server_default="profit-v1",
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
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "workspace_id",
            "marketing_campaign_id",
            "ad_launch_id",
            "creative_id",
            "report_date",
            "base_currency",
            name="uq_marketing_profit_daily_scope",
        ),
    )
    for column in (
        "workspace_id",
        "marketing_campaign_id",
        "ad_launch_id",
        "report_date",
    ):
        op.create_index(
            op.f(f"ix_marketing_profit_daily_facts_{column}"),
            "marketing_profit_daily_facts",
            [column],
            unique=False,
        )


def downgrade() -> None:
    """移除营销利润闭环表和投放草稿关联字段。"""

    op.drop_table("marketing_profit_daily_facts")
    op.drop_table("marketing_product_cost_snapshots")
    op.drop_table("marketing_profit_settings")
    op.drop_table("marketing_fx_rates")
    op.drop_table("marketing_attribution_touches")
    op.drop_table("marketing_commerce_order_facts")
    op.drop_table("marketing_ad_metric_daily_facts")
    with op.batch_alter_table("ad_launch_drafts") as batch_op:
        batch_op.drop_index(
            op.f("ix_ad_launch_drafts_marketing_campaign_id")
        )
        batch_op.drop_constraint(
            "fk_ad_launch_drafts_marketing_campaign_id",
            type_="foreignkey",
        )
        batch_op.drop_column("status_synced_at")
        batch_op.drop_column("provider_version")
        batch_op.drop_column("provider_status")
        batch_op.drop_column("marketing_campaign_id")
