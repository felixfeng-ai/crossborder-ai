"""给验证证据事件增加广告点击归因标识。

Revision ID: 089_validation_click_link
Revises: 088_validation_evidence_loop
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "089_validation_click_link"
down_revision: Union[str, None] = "088_validation_evidence_loop"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """为公开验证事件保存经校验的第一方点击标识。"""

    with op.batch_alter_table("validation_evidence_events") as batch_op:
        batch_op.add_column(
            sa.Column("click_id", sa.String(length=255), nullable=True)
        )
        batch_op.create_index(
            op.f("ix_validation_evidence_events_click_id"),
            ["click_id"],
            unique=False,
        )


def downgrade() -> None:
    """移除验证事件上的点击归因字段。"""

    with op.batch_alter_table("validation_evidence_events") as batch_op:
        batch_op.drop_index(
            op.f("ix_validation_evidence_events_click_id")
        )
        batch_op.drop_column("click_id")
