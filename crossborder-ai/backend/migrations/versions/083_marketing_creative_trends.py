"""add marketing creative trend analyses

Revision ID: 083_marketing_creative_trends
Revises: 082_user_avatar
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "083_marketing_creative_trends"
down_revision: Union[str, None] = "082_user_avatar"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """保存 Facebook 公开内容趋势的查询、证据和结论。"""

    op.create_table(
        "marketing_creative_trend_analyses",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("user_id", sa.Uuid(), nullable=True),
        sa.Column("workspace_id", sa.Uuid(), nullable=True),
        sa.Column("campaign_id", sa.Uuid(), nullable=False),
        sa.Column("keyword", sa.String(length=200), nullable=False),
        sa.Column(
            "market",
            sa.String(length=20),
            server_default="US",
            nullable=False,
        ),
        sa.Column(
            "language",
            sa.String(length=20),
            server_default="en",
            nullable=False,
        ),
        sa.Column(
            "platform",
            sa.String(length=30),
            server_default="facebook",
            nullable=False,
        ),
        sa.Column("window_start", sa.Date(), nullable=False),
        sa.Column("window_end", sa.Date(), nullable=False),
        sa.Column("status", sa.String(length=30), nullable=False),
        sa.Column(
            "source_provider",
            sa.String(length=50),
            nullable=False,
        ),
        sa.Column(
            "source_count",
            sa.Integer(),
            server_default="0",
            nullable=False,
        ),
        sa.Column(
            "request_json",
            sa.Text(),
            server_default="{}",
            nullable=False,
        ),
        sa.Column("result_json", sa.Text(), nullable=False),
        sa.Column("model_used", sa.String(length=100), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["campaign_id"],
            ["marketing_campaigns.id"],
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["user_id"],
            ["users.id"],
            ondelete="SET NULL",
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"],
            ["workspaces.id"],
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        op.f("ix_marketing_creative_trend_analyses_campaign_id"),
        "marketing_creative_trend_analyses",
        ["campaign_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_marketing_creative_trend_analyses_status"),
        "marketing_creative_trend_analyses",
        ["status"],
        unique=False,
    )
    op.create_index(
        op.f("ix_marketing_creative_trend_analyses_user_id"),
        "marketing_creative_trend_analyses",
        ["user_id"],
        unique=False,
    )
    op.create_index(
        op.f("ix_marketing_creative_trend_analyses_workspace_id"),
        "marketing_creative_trend_analyses",
        ["workspace_id"],
        unique=False,
    )


def downgrade() -> None:
    """移除公开内容趋势快照。"""

    op.drop_index(
        op.f("ix_marketing_creative_trend_analyses_workspace_id"),
        table_name="marketing_creative_trend_analyses",
    )
    op.drop_index(
        op.f("ix_marketing_creative_trend_analyses_user_id"),
        table_name="marketing_creative_trend_analyses",
    )
    op.drop_index(
        op.f("ix_marketing_creative_trend_analyses_status"),
        table_name="marketing_creative_trend_analyses",
    )
    op.drop_index(
        op.f("ix_marketing_creative_trend_analyses_campaign_id"),
        table_name="marketing_creative_trend_analyses",
    )
    op.drop_table("marketing_creative_trend_analyses")
