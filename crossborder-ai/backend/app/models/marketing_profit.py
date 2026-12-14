"""营销利润闭环：广告花费、订单、归因、汇率、成本和日级利润事实。"""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import (
    Boolean,
    Date,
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


class MarketingAdMetricDailyFact(Base):
    """广告平台按日、账户、广告和创意归一化后的真实指标。"""

    __tablename__ = "marketing_ad_metric_daily_facts"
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
            name="uq_marketing_ad_metric_daily_scope",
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
    provider: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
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
    video_project_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marketing_video_projects.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    report_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    report_timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, default="UTC", server_default="UTC"
    )
    market: Mapped[str] = mapped_column(
        String(50), nullable=False, default="", server_default=""
    )
    currency: Mapped[str] = mapped_column(
        String(10), nullable=False, default="USD", server_default="USD"
    )
    base_currency: Mapped[str] = mapped_column(
        String(10), nullable=False, default="USD", server_default="USD"
    )
    exchange_rate: Mapped[Decimal] = mapped_column(
        Numeric(18, 8), nullable=False, default=Decimal("1"), server_default="1"
    )
    impressions: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    clicks: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    spend: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    spend_base: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    platform_reported_conversions: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    platform_reported_revenue: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    platform_reported_revenue_base: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    video_views: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    video_views_3s: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    video_complete_views: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    video_quartile_25: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    video_quartile_50: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    video_quartile_75: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    video_quartile_100: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    metadata_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="{}", server_default="{}"
    )
    warnings_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="[]", server_default="[]"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class MarketingCommerceOrderFact(Base):
    """一笔交易平台订单的利润事实，只保留唯一主归因。"""

    __tablename__ = "marketing_commerce_order_facts"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "channel",
            "external_order_id",
            name="uq_marketing_commerce_order_external",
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
    channel: Mapped[str] = mapped_column(String(30), nullable=False, index=True)
    external_order_id: Mapped[str] = mapped_column(
        String(255), nullable=False, index=True
    )
    order_created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    report_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    timezone: Mapped[str] = mapped_column(
        String(64), nullable=False, default="UTC", server_default="UTC"
    )
    market: Mapped[str] = mapped_column(
        String(50), nullable=False, default="", server_default=""
    )
    currency: Mapped[str] = mapped_column(
        String(10), nullable=False, default="USD", server_default="USD"
    )
    base_currency: Mapped[str] = mapped_column(
        String(10), nullable=False, default="USD", server_default="USD"
    )
    exchange_rate: Mapped[Decimal] = mapped_column(
        Numeric(18, 8), nullable=False, default=Decimal("1"), server_default="1"
    )
    gross_revenue: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    shipping_revenue: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    discount_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    tax_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    refund_amount: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    cogs_amount: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    inbound_cost_amount: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    fulfillment_cost_amount: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    platform_fee_amount: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    payment_fee_amount: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    other_cost_amount: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    net_revenue: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    variable_profit_before_ads: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    attribution_type: Mapped[str] = mapped_column(
        String(30), nullable=False, default="unattributed", server_default="unattributed"
    )
    attribution_status: Mapped[str] = mapped_column(
        String(30), nullable=False, default="unattributed", server_default="unattributed"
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
    video_project_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marketing_video_projects.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    creative_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    click_id: Mapped[Optional[str]] = mapped_column(
        String(255), nullable=True, index=True
    )
    data_quality: Mapped[str] = mapped_column(
        String(30), nullable=False, default="incomplete", server_default="incomplete"
    )
    warnings_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="[]", server_default="[]"
    )
    metadata_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="{}", server_default="{}"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class MarketingAttributionTouch(Base):
    """点击级归因触点，使用第一方点击标识保护隐私并避免重复归因。"""

    __tablename__ = "marketing_attribution_touches"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    click_id: Mapped[str] = mapped_column(
        String(255), nullable=False, unique=True, index=True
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
    video_project_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("marketing_video_projects.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    provider: Mapped[str] = mapped_column(String(30), nullable=False)
    account_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    campaign_external_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    ad_external_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    creative_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    utm_source: Mapped[str] = mapped_column(
        String(100), nullable=False, default="", server_default=""
    )
    utm_campaign: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    destination_url: Mapped[str] = mapped_column(
        Text, nullable=False, default="", server_default=""
    )
    landing_url: Mapped[str] = mapped_column(Text, nullable=False, default="")
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    expires_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    click_count: Mapped[int] = mapped_column(
        Integer, nullable=False, default=0, server_default="0"
    )
    last_clicked_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    metadata_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="{}", server_default="{}"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class MarketingFxRate(Base):
    """工作区可审计的日汇率。"""

    __tablename__ = "marketing_fx_rates"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "source_currency",
            "target_currency",
            "rate_date",
            "source",
            name="uq_marketing_fx_rate_daily_source",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    source_currency: Mapped[str] = mapped_column(String(10), nullable=False)
    target_currency: Mapped[str] = mapped_column(String(10), nullable=False)
    rate_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    rate: Mapped[Decimal] = mapped_column(Numeric(18, 8), nullable=False)
    source: Mapped[str] = mapped_column(
        String(50), nullable=False, default="manual", server_default="manual"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class MarketingProfitSettings(Base):
    """工作区级费用估算规则；真实结算数据接入后可逐单覆盖。"""

    __tablename__ = "marketing_profit_settings"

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
    platform_fee_rate: Mapped[Decimal] = mapped_column(
        Numeric(10, 6), nullable=False, default=Decimal("0"), server_default="0"
    )
    payment_fee_rate: Mapped[Decimal] = mapped_column(
        Numeric(10, 6), nullable=False, default=Decimal("0"), server_default="0"
    )
    payment_fee_fixed: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    default_fulfillment_cost: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    default_other_cost: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    auto_sync_orders: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False, default=True, server_default="true"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class MarketingProductCostSnapshot(Base):
    """SKU 在某段有效期内的单件成本快照。"""

    __tablename__ = "marketing_product_cost_snapshots"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    product_variant_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("product_variants.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    sku: Mapped[str] = mapped_column(String(100), nullable=False, index=True)
    currency: Mapped[str] = mapped_column(
        String(10), nullable=False, default="CNY", server_default="CNY"
    )
    unit_cogs: Mapped[Decimal] = mapped_column(Numeric(18, 4), nullable=False)
    inbound_shipping: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    packaging: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    other_cost: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    effective_from: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, index=True
    )
    effective_to: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True), nullable=True, index=True
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )


class MarketingProfitDailyFact(Base):
    """按日期和创意沉淀的广告贡献利润事实。"""

    __tablename__ = "marketing_profit_daily_facts"
    __table_args__ = (
        UniqueConstraint(
            "workspace_id",
            "marketing_campaign_id",
            "ad_launch_id",
            "creative_id",
            "report_date",
            "base_currency",
            name="uq_marketing_profit_daily_scope",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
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
    creative_id: Mapped[str] = mapped_column(
        String(255), nullable=False, default="", server_default=""
    )
    report_date: Mapped[date] = mapped_column(Date, nullable=False, index=True)
    base_currency: Mapped[str] = mapped_column(String(10), nullable=False)
    spend: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    net_revenue: Mapped[Decimal] = mapped_column(
        Numeric(18, 4), nullable=False, default=Decimal("0"), server_default="0"
    )
    variable_profit_before_ads: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    contribution_profit: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    roas: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    roi: Mapped[Optional[Decimal]] = mapped_column(
        Numeric(18, 4), nullable=True
    )
    data_quality: Mapped[str] = mapped_column(
        String(30), nullable=False, default="incomplete", server_default="incomplete"
    )
    warnings_json: Mapped[str] = mapped_column(
        Text, nullable=False, default="[]", server_default="[]"
    )
    formula_version: Mapped[str] = mapped_column(
        String(20), nullable=False, default="profit-v1", server_default="profit-v1"
    )
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), nullable=False
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )
