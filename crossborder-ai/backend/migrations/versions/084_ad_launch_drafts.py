"""add ad launch drafts

Revision ID: 084_ad_launch_drafts
Revises: 083_marketing_creative_trends
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "084_ad_launch_drafts"
down_revision: Union[str, None] = "083_marketing_creative_trends"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """创建用户确认过预算与受众的投放草稿表。"""

    op.create_table(
        "ad_launch_drafts",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("channel", sa.String(length=20), nullable=False),
        sa.Column(
            "status",
            sa.String(length=30),
            server_default="draft",
            nullable=False,
        ),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("objective", sa.String(length=50), nullable=False),
        sa.Column("creative_video_project_id", sa.Uuid(), nullable=True),
        sa.Column("market", sa.String(length=50), nullable=False),
        sa.Column("language", sa.String(length=30), nullable=False),
        sa.Column("daily_budget", sa.Numeric(12, 2), nullable=False),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("duration_days", sa.Integer(), nullable=False),
        sa.Column("audience_json", sa.Text(), nullable=False),
        sa.Column("confirmation_json", sa.Text(), nullable=False),
        sa.Column("confirmation_fingerprint", sa.String(length=64), nullable=False),
        sa.Column("external_campaign_id", sa.String(length=255), nullable=True),
        sa.Column("external_ad_group_id", sa.String(length=255), nullable=True),
        sa.Column("external_creative_id", sa.String(length=255), nullable=True),
        sa.Column("external_url", sa.String(length=1000), nullable=True),
        sa.Column("error", sa.Text(), nullable=True),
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
            ["creative_video_project_id"],
            ["marketing_video_projects.id"],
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
            name="uq_ad_launch_workspace_user_idempotency",
        ),
    )
    op.create_index(
        op.f("ix_ad_launch_drafts_user_id"),
        "ad_launch_drafts",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_ad_launch_drafts_workspace_id"),
        "ad_launch_drafts",
        ["workspace_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_ad_launch_drafts_channel"),
        "ad_launch_drafts",
        ["channel"],
        unique=False,
    )
    op.create_index(
        op.f("ix_ad_launch_drafts_status"),
        "ad_launch_drafts",
        ["status"],
        unique=False,
    )
    op.create_index(
        op.f("ix_ad_launch_drafts_creative_video_project_id"),
        "ad_launch_drafts",
        ["creative_video_project_id"],
        unique=False,
    )


def downgrade() -> None:
    """移除投放草稿表。"""

    op.drop_index(
        op.f("ix_ad_launch_drafts_creative_video_project_id"),
        table_name="ad_launch_drafts",
    )
    op.drop_index(
        op.f("ix_ad_launch_drafts_status"),
        table_name="ad_launch_drafts",
    )
    op.drop_index(
        op.f("ix_ad_launch_drafts_channel"),
        table_name="ad_launch_drafts",
    )
    op.drop_index(
        op.f("ix_ad_launch_drafts_workspace_id"),
        table_name="ad_launch_drafts",
    )
    op.drop_index(
        op.f("ix_ad_launch_drafts_user_id"),
        table_name="ad_launch_drafts",
    )
    op.drop_table("ad_launch_drafts")

