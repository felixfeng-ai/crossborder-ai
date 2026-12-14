"""广告投放草稿模型。

这里只保存用户在 VeyaShip 内确认过的投放意图和参数。外部广告平台的
Campaign、Ad Set、Ad ID 与状态在真实发布后回写，不能用平台积分代替广告费。
"""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class AdLaunchDraft(Base):
    """用户确认预算与受众后保存的广告投放草稿。"""

    __tablename__ = "ad_launch_drafts"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "user_id",
            "idempotency_key",
            name="uq_ad_launch_workspace_user_idempotency",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    channel: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    status: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
        default="draft",
        server_default="draft",
        index=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    objective: Mapped[str] = mapped_column(String(50), nullable=False)
    creative_video_project_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marketing_video_projects.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    marketing_campaign_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marketing_campaigns.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    market: Mapped[str] = mapped_column(String(50), nullable=False)
    language: Mapped[str] = mapped_column(String(30), nullable=False)
    daily_budget: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    currency: Mapped[str] = mapped_column(String(8), nullable=False)
    duration_days: Mapped[int] = mapped_column(Integer, nullable=False)
    audience_json: Mapped[str] = mapped_column(Text, nullable=False)
    confirmation_json: Mapped[str] = mapped_column(Text, nullable=False)
    confirmation_fingerprint: Mapped[str] = mapped_column(
        String(64), nullable=False
    )
    external_campaign_id: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True
    )
    external_ad_group_id: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True
    )
    external_creative_id: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True
    )
    external_url: Mapped[Optional[str]] = mapped_column(String(1000), nullable=True)
    provider_status: Mapped[Optional[str]] = mapped_column(
        String(50), nullable=True
    )
    provider_version: Mapped[int] = mapped_column(
        Integer, nullable=False, default=1, server_default="1"
    )
    status_synced_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    error: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    idempotency_key: Mapped[str] = mapped_column(String(100), nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

