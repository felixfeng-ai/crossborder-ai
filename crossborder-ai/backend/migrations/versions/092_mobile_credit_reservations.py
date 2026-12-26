"""add mobile agent credit reservations

Revision ID: 092_mobile_credit_reservations
Revises: 091_creem_billing_event_loop
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "092_mobile_credit_reservations"
down_revision: Union[str, None] = "091_creem_billing_event_loop"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """为工作区钱包和 Agent 任务增加积分预留字段。"""

    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    if "workspace_credit_wallets" in tables:
        columns = {
            column["name"]
            for column in inspector.get_columns("workspace_credit_wallets")
        }
        if "reserved_credits" not in columns:
            with op.batch_alter_table("workspace_credit_wallets") as batch_op:
                batch_op.add_column(
                    sa.Column(
                        "reserved_credits",
                        sa.Integer(),
                        server_default="0",
                        nullable=False,
                    )
                )
    if "agent_tasks" in tables:
        columns = {
            column["name"] for column in inspector.get_columns("agent_tasks")
        }
        if "reserved_credits" not in columns:
            with op.batch_alter_table("agent_tasks") as batch_op:
                batch_op.add_column(
                    sa.Column(
                        "reserved_credits",
                        sa.Integer(),
                        server_default="0",
                        nullable=False,
                    )
                )


def downgrade() -> None:
    """移除预留字段；历史任务与钱包总余额保持不变。"""

    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    if "agent_tasks" in tables:
        columns = {
            column["name"] for column in inspector.get_columns("agent_tasks")
        }
        if "reserved_credits" in columns:
            with op.batch_alter_table("agent_tasks") as batch_op:
                batch_op.drop_column("reserved_credits")
    if "workspace_credit_wallets" in tables:
        columns = {
            column["name"]
            for column in inspector.get_columns("workspace_credit_wallets")
        }
        if "reserved_credits" in columns:
            with op.batch_alter_table("workspace_credit_wallets") as batch_op:
                batch_op.drop_column("reserved_credits")
