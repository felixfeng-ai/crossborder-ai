"""add Creem billing event loop

Revision ID: 091_creem_billing_event_loop
Revises: 090_unified_compliance_reports
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "091_creem_billing_event_loop"
down_revision: Union[str, None] = "090_unified_compliance_reports"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """扩展订阅事件状态，并新增不含原始报文的计费事件账本。"""

    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    if "payment_invoices" in tables:
        with op.batch_alter_table("payment_invoices") as batch_op:
            batch_op.add_column(sa.Column("workspace_id", sa.Uuid(), nullable=True))
            batch_op.create_foreign_key(
                "fk_payment_invoices_workspace_id",
                "workspaces",
                ["workspace_id"],
                ["id"],
                ondelete="SET NULL",
            )
            batch_op.create_index(
                op.f("ix_payment_invoices_workspace_id"),
                ["workspace_id"],
                unique=False,
            )

    if "workspace_subscriptions" in tables:
        with op.batch_alter_table("workspace_subscriptions") as batch_op:
            batch_op.add_column(
                sa.Column(
                    "external_subscription_id",
                    sa.String(length=255),
                    nullable=True,
                )
            )
            batch_op.add_column(
                sa.Column(
                    "payment_state",
                    sa.String(length=20),
                    server_default="current",
                    nullable=False,
                )
            )
            batch_op.add_column(
                sa.Column(
                    "cancel_at_period_end",
                    sa.Boolean(),
                    server_default=sa.false(),
                    nullable=False,
                )
            )
            batch_op.add_column(
                sa.Column("canceled_at", sa.DateTime(timezone=True), nullable=True)
            )
            batch_op.add_column(
                sa.Column(
                    "last_provider_event_at",
                    sa.DateTime(timezone=True),
                    nullable=True,
                )
            )
            batch_op.add_column(
                sa.Column(
                    "last_provider_event_id",
                    sa.String(length=255),
                    nullable=True,
                )
            )
            batch_op.create_index(
                op.f("ix_workspace_subscriptions_external_subscription_id"),
                ["external_subscription_id"],
                unique=False,
            )

    op.create_table(
        "billing_webhook_events",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=True),
        sa.Column(
            "provider",
            sa.String(length=30),
            server_default="creem",
            nullable=False,
        ),
        sa.Column("event_id", sa.String(length=255), nullable=False),
        sa.Column("event_type", sa.String(length=80), nullable=False),
        sa.Column(
            "external_subscription_id",
            sa.String(length=255),
            nullable=True,
        ),
        sa.Column("external_invoice_id", sa.String(length=255), nullable=True),
        sa.Column("external_payment_id", sa.String(length=255), nullable=True),
        sa.Column("payload_hash", sa.String(length=64), nullable=False),
        sa.Column(
            "event_created_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
        sa.Column(
            "processing_status",
            sa.String(length=30),
            server_default="processing",
            nullable=False,
        ),
        sa.Column(
            "result_json",
            sa.Text(),
            server_default="{}",
            nullable=False,
        ),
        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("processed_at", sa.DateTime(timezone=True), nullable=True),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "provider",
            "event_id",
            name="uq_billing_webhook_provider_event",
        ),
    )
    for column in (
        "workspace_id",
        "event_id",
        "external_subscription_id",
    ):
        op.create_index(
            op.f(f"ix_billing_webhook_events_{column}"),
            "billing_webhook_events",
            [column],
            unique=False,
        )


def downgrade() -> None:
    """回滚计费事件账本和订阅扩展字段。"""

    op.drop_table("billing_webhook_events")
    inspector = sa.inspect(op.get_bind())
    tables = set(inspector.get_table_names())
    if "workspace_subscriptions" in tables:
        with op.batch_alter_table("workspace_subscriptions") as batch_op:
            batch_op.drop_index(
                op.f("ix_workspace_subscriptions_external_subscription_id")
            )
            batch_op.drop_column("last_provider_event_id")
            batch_op.drop_column("last_provider_event_at")
            batch_op.drop_column("canceled_at")
            batch_op.drop_column("cancel_at_period_end")
            batch_op.drop_column("payment_state")
            batch_op.drop_column("external_subscription_id")
    if "payment_invoices" in tables:
        with op.batch_alter_table("payment_invoices") as batch_op:
            batch_op.drop_index(op.f("ix_payment_invoices_workspace_id"))
            batch_op.drop_constraint(
                "fk_payment_invoices_workspace_id",
                type_="foreignkey",
            )
            batch_op.drop_column("workspace_id")
