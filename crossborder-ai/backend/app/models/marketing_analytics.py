"""营销决策中心的统一事实、规则决策与报表设置。"""

import uuid
from datetime import date, datetime
from typing import Optional

from sqlalchemy import (
    Date,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.core.database import Base


class MarketingPerformanceDailyFact(Base):
    """跨渠道营销效果事实，按日、活动与创意粒度归一化。"""

    __tablename__ = "marketing_performance_daily_facts"
    __table_args__ = (
        UniqueConstraint(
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

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    report_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    report_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, default="UTC", server_default="UTC"
    )
    channel: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    source: Mapped[str] = mapped_column(String(50), nullable=False, index=True)
    account_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    campaign_external_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    ad_group_external_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    ad_external_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    creative_type: Mapped[str] = mapped_column(
        String(30), nullable=False, default="unknown", server_default="unknown"
    )
    creative_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    marketing_campaign_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marketing_campaigns.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    ad_launch_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("ad_launch_drafts.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    validation_experiment_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("market_validation_experiments.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    product_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("products.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    market: Mapped[str] = mapped_column(
        String(50), nullable=False, default="", server_default=""
    )
    currency: Mapped[str] = mapped_column(
        String(10), nullable=False, default="USD", server_default="USD"
    )
    impressions: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    clicks: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    spend: Mapped[float] = mapped_column(
        Float, nullable=False, default=0, server_default="0"
    )
    leads: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    reservations: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    trials: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    orders: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    conversions: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    platform_revenue: Mapped[float] = mapped_column(
        Float, nullable=False, default=0, server_default="0"
    )
    store_confirmed_revenue: Mapped[float] = mapped_column(
        Float, nullable=False, default=0, server_default="0"
    )
    refunds: Mapped[float] = mapped_column(
        Float, nullable=False, default=0, server_default="0"
    )
    metadata_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="{}", server_default="{}"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class MarketingDecisionRecommendation(Base):
    """规则生成的营销决策及用户确认状态。"""

    __tablename__ = "marketing_decision_recommendations"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "dedupe_key",
            name="uq_marketing_decision_workspace_dedupe",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    dedupe_key: Mapped[str] = mapped_column(String(180), nullable=False)
    entity_type: Mapped[str] = mapped_column(String(30), nullable=False)
    entity_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    marketing_campaign_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marketing_campaigns.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    decision_type: Mapped[str] = mapped_column(
        String(40), nullable=False, index=True
    )
    severity: Mapped[str] = mapped_column(
        String(20), nullable=False, default="info", server_default="info"
    )
    confidence: Mapped[str] = mapped_column(
        String(20), nullable=False, default="low", server_default="low"
    )
    status: Mapped[str] = mapped_column(
        String(20), nullable=False, default="pending", server_default="pending"
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    reason: Mapped[str] = mapped_column(Text, nullable=False)
    recommended_action: Mapped[str] = mapped_column(Text, nullable=False)
    evidence_json: Mapped[str] = mapped_column(Text, nullable=False)
    confirmed_by: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    confirmed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class MarketingReportingSettings(Base):
    """工作区级营销报表币种、时区和样本门槛。"""

    __tablename__ = "marketing_reporting_settings"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
        index=True,
    )
    base_currency: Mapped[str] = mapped_column(
        String(10), nullable=False, default="USD", server_default="USD"
    )
    report_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, default="UTC", server_default="UTC"
    )
    attribution_window_days: Mapped[int] = mapped_column(
        Integer, nullable=False, default=7, server_default="7"
    )
    default_cac_ceiling: Mapped[float] = mapped_column(
        Float, nullable=False, default=0, server_default="0"
    )
    default_roas_floor: Mapped[float] = mapped_column(
        Float, nullable=False, default=1.5, server_default="1.5"
    )
    minimum_sample_clicks: Mapped[int] = mapped_column(
        Integer, nullable=False, default=20, server_default="20"
    )
    minimum_sample_impressions: Mapped[int] = mapped_column(
        Integer, nullable=False, default=500, server_default="500"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )

