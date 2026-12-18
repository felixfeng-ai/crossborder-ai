"""add unified compliance reports

Revision ID: 090_unified_compliance_reports
Revises: 089_validation_click_link
"""

from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op


revision: str = "090_unified_compliance_reports"
down_revision: Union[str, None] = "089_validation_click_link"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """创建统一合规快照、发现项和人工复核表。"""

    op.create_table(
        "compliance_reports",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("created_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("subject_type", sa.String(length=30), nullable=False),
        sa.Column("subject_id", sa.Uuid(), nullable=False),
        sa.Column("subject_version", sa.Integer(), nullable=False),
        sa.Column("product_id", sa.Uuid(), nullable=True),
        sa.Column("title", sa.String(length=500), nullable=False),
        sa.Column("status", sa.String(length=20), nullable=False),
        sa.Column("risk_level", sa.String(length=20), nullable=False),
        sa.Column("ruleset_version", sa.String(length=160), nullable=False),
        sa.Column("policy_manifest_version", sa.String(length=80), nullable=True),
        sa.Column("policy_sources_json", sa.Text(), server_default="[]", nullable=False),
        sa.Column("coverage_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column("evidence_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column("summary_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column("input_hash", sa.String(length=64), nullable=False),
        sa.Column("finding_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column("blocking_count", sa.Integer(), server_default="0", nullable=False),
        sa.Column(
            "manual_review_status",
            sa.String(length=30),
            server_default="not_required",
            nullable=False,
        ),
        sa.Column("manual_review_note", sa.Text(), nullable=True),
        sa.Column("reviewed_by_user_id", sa.Uuid(), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "is_current",
            sa.Boolean(),
            server_default=sa.true(),
            nullable=False,
        ),
        sa.Column(
            "checked_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column("recheck_due_at", sa.DateTime(timezone=True), nullable=True),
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
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["created_by_user_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["reviewed_by_user_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["product_id"], ["products.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in (
        "workspace_id",
        "created_by_user_id",
        "subject_type",
        "subject_id",
        "product_id",
        "status",
        "input_hash",
        "is_current",
        "recheck_due_at",
    ):
        op.create_index(
            op.f(f"ix_compliance_reports_{column}"),
            "compliance_reports",
            [column],
            unique=False,
        )
    op.create_index(
        "ix_compliance_reports_workspace_current",
        "compliance_reports",
        ["workspace_id", "is_current", "created_at"],
        unique=False,
    )

    op.create_table(
        "compliance_findings",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("report_id", sa.Uuid(), nullable=False),
        sa.Column("code", sa.String(length=100), nullable=False),
        sa.Column("category", sa.String(length=50), nullable=False),
        sa.Column("severity", sa.String(length=20), nullable=False),
        sa.Column("status", sa.String(length=20), server_default="open", nullable=False),
        sa.Column("title", sa.String(length=255), nullable=False),
        sa.Column("detail", sa.Text(), nullable=False),
        sa.Column("remediation", sa.Text(), nullable=False),
        sa.Column("source", sa.String(length=40), nullable=False),
        sa.Column("source_ref_id", sa.String(length=120), nullable=True),
        sa.Column("evidence_json", sa.Text(), server_default="{}", nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["report_id"], ["compliance_reports.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in ("report_id", "severity"):
        op.create_index(
            op.f(f"ix_compliance_findings_{column}"),
            "compliance_findings",
            [column],
            unique=False,
        )

    op.create_table(
        "compliance_reviews",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("workspace_id", sa.Uuid(), nullable=False),
        sa.Column("report_id", sa.Uuid(), nullable=False),
        sa.Column("reviewer_user_id", sa.Uuid(), nullable=True),
        sa.Column("decision", sa.String(length=30), nullable=False),
        sa.Column("note", sa.Text(), nullable=False),
        sa.Column(
            "evidence_snapshot_json",
            sa.Text(),
            server_default="{}",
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
            ["report_id"], ["compliance_reports.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(
            ["reviewer_user_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    for column in ("workspace_id", "report_id"):
        op.create_index(
            op.f(f"ix_compliance_reviews_{column}"),
            "compliance_reviews",
            [column],
            unique=False,
        )


def downgrade() -> None:
    """删除统一合规三张表，原有 Listing/IP 报告不受影响。"""

    op.drop_table("compliance_reviews")
    op.drop_table("compliance_findings")
    op.drop_table("compliance_reports")
