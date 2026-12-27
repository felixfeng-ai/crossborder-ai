"""link execution quotes to tasks and credit ledger

Revision ID: 093_quote_settlement_links
Revises: 092_execution_quotes
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "093_quote_settlement_links"
down_revision: Union[str, None] = "092_execution_quotes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


TABLES = (
    ("credit_transactions", "quote_id"),
    ("image_generation_tasks", "execution_quote_id"),
    ("video_generation_tasks", "execution_quote_id"),
    ("marketing_video_projects", "execution_quote_id"),
    ("agent_tasks", "execution_quote_id"),
    ("batch_jobs", "execution_quote_id"),
)


def upgrade() -> None:
    """为积分流水和各类任务补充执行报价引用，形成可对账链路。"""

    inspector = sa.inspect(op.get_bind())
    existing_tables = set(inspector.get_table_names())
    for table, column in TABLES:
        # 历史库可能被错误 stamp 到 021 后由修复迁移补齐，部分旧表仍不存在；
        # 缺失表不应阻断报价字段迁移，已有字段也不应重复添加。
        if table not in existing_tables:
            continue
        existing_columns = {
            item["name"] for item in inspector.get_columns(table)
        }
        if column in existing_columns:
            continue
        with op.batch_alter_table(table) as batch_op:
            batch_op.add_column(sa.Column(column, sa.Uuid(), nullable=True))
            batch_op.create_foreign_key(
                f"fk_{table}_{column}",
                "execution_quotes",
                [column],
                ["id"],
                ondelete="SET NULL",
            )
            batch_op.create_index(
                op.f(f"ix_{table}_{column}"),
                [column],
                unique=False,
            )


def downgrade() -> None:
    """移除任务和积分流水的报价关联。"""

    inspector = sa.inspect(op.get_bind())
    existing_tables = set(inspector.get_table_names())
    for table, column in reversed(TABLES):
        if table not in existing_tables:
            continue
        existing_columns = {
            item["name"] for item in inspector.get_columns(table)
        }
        if column not in existing_columns:
            continue
        with op.batch_alter_table(table) as batch_op:
            batch_op.drop_index(op.f(f"ix_{table}_{column}"))
            batch_op.drop_constraint(
                f"fk_{table}_{column}",
                type_="foreignkey",
            )
            batch_op.drop_column(column)
