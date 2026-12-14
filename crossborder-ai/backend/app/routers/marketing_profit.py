"""营销利润闭环查询与工作区配置接口。"""

from datetime import date, datetime
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.marketing_profit import (
    MarketingFxRate,
    MarketingProductCostSnapshot,
    MarketingProfitSettings,
)
from app.models.marketing_analytics import MarketingDecisionRecommendation
from app.models.product_variant import ProductVariant
from app.models.user import User
from app.services.marketing_profit_service import build_profit_overview
from app.services.marketing_profit_decision_service import (
    generate_profit_decisions,
)
from app.services.marketing_profit_materialization import (
    materialize_marketing_profit_facts,
)
from app.services.marketing_decision_service import serialize_decision


router = APIRouter(prefix="/marketing/profit", tags=["营销利润"])
MAX_REPORTING_DAYS = 366


class ProfitSettingsUpdate(BaseModel):
    platform_fee_rate: float = Field(ge=0, le=1)
    payment_fee_rate: float = Field(ge=0, le=1)
    payment_fee_fixed: float = Field(ge=0)
    default_fulfillment_cost: float = Field(ge=0)
    default_other_cost: float = Field(ge=0)
    auto_sync_orders: bool = True


class FxRateUpsert(BaseModel):
    source_currency: str = Field(min_length=3, max_length=10)
    target_currency: str = Field(min_length=3, max_length=10)
    rate_date: date
    rate: float = Field(gt=0)
    source: str = Field(default="manual", min_length=1, max_length=50)


class ProductCostCreate(BaseModel):
    sku: str = Field(min_length=1, max_length=100)
    currency: str = Field(default="CNY", min_length=3, max_length=10)
    unit_cogs: float = Field(ge=0)
    inbound_shipping: float = Field(default=0, ge=0)
    packaging: float = Field(default=0, ge=0)
    other_cost: float = Field(default=0, ge=0)
    effective_from: datetime
    effective_to: datetime | None = None


class ProfitDecisionRefreshRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")


class ProfitMaterializeRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")


def _serialize_settings(record: MarketingProfitSettings) -> dict:
    """输出前端稳定的利润费用配置。"""

    return {
        "platform_fee_rate": float(record.platform_fee_rate),
        "payment_fee_rate": float(record.payment_fee_rate),
        "payment_fee_fixed": float(record.payment_fee_fixed),
        "default_fulfillment_cost": float(record.default_fulfillment_cost),
        "default_other_cost": float(record.default_other_cost),
        "auto_sync_orders": record.auto_sync_orders,
        "updated_at": record.updated_at.isoformat(),
    }


def _serialize_fx(record: MarketingFxRate) -> dict:
    """输出可审计汇率记录。"""

    return {
        "id": str(record.id),
        "source_currency": record.source_currency,
        "target_currency": record.target_currency,
        "rate_date": record.rate_date.isoformat(),
        "rate": float(record.rate),
        "source": record.source,
    }


def _serialize_cost(record: MarketingProductCostSnapshot) -> dict:
    """输出 SKU 成本版本。"""

    return {
        "id": str(record.id),
        "sku": record.sku,
        "currency": record.currency,
        "unit_cogs": float(record.unit_cogs),
        "inbound_shipping": float(record.inbound_shipping),
        "packaging": float(record.packaging),
        "other_cost": float(record.other_cost),
        "effective_from": record.effective_from.isoformat(),
        "effective_to": (
            record.effective_to.isoformat() if record.effective_to else None
        ),
    }


async def _get_or_create_settings(
    db: AsyncSession,
    context: WorkspaceContext,
) -> MarketingProfitSettings:
    """读取工作区费用配置，首次访问创建保守零值。"""

    record = (
        await db.execute(
            select(MarketingProfitSettings).where(
                MarketingProfitSettings.workspace_id == context.workspace.id
            )
        )
    ).scalar_one_or_none()
    if record is None:
        record = MarketingProfitSettings(workspace_id=context.workspace.id)
        db.add(record)
        await db.flush()
        await db.refresh(record)
    return record


@router.get("/overview")
async def get_profit_overview(
    from_date: date = Query(alias="from"),
    to_date: date = Query(alias="to"),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取有界日期范围内的真实贡献利润，缺失值不伪装为零。"""

    if to_date < from_date:
        raise HTTPException(status_code=400, detail="结束日期不能早于开始日期")
    if (to_date - from_date).days + 1 > MAX_REPORTING_DAYS:
        raise HTTPException(status_code=400, detail="单次利润查询不能超过 366 天")
    return await build_profit_overview(
        db,
        context=context,
        from_date=from_date,
        to_date=to_date,
    )


@router.post("/materialize")
async def materialize_profit_facts(
    payload: ProfitMaterializeRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """手动重建指定日期范围的利润日事实。"""

    if payload.to_date < payload.from_date:
        raise HTTPException(status_code=400, detail="结束日期不能早于开始日期")
    if (payload.to_date - payload.from_date).days + 1 > 366:
        raise HTTPException(status_code=400, detail="单次重建不能超过 366 天")
    return await materialize_marketing_profit_facts(
        db,
        workspace_id=context.workspace.id,
        from_date=payload.from_date,
        to_date=payload.to_date,
    )


@router.get("/settings")
async def get_profit_settings(
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取工作区费用规则。"""

    return _serialize_settings(await _get_or_create_settings(db, context))


@router.put("/settings")
async def update_profit_settings(
    payload: ProfitSettingsUpdate,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """更新工作区费用规则；后续同步订单使用新版本估算。"""

    record = await _get_or_create_settings(db, context)
    record.platform_fee_rate = Decimal(str(payload.platform_fee_rate))
    record.payment_fee_rate = Decimal(str(payload.payment_fee_rate))
    record.payment_fee_fixed = Decimal(str(payload.payment_fee_fixed))
    record.default_fulfillment_cost = Decimal(
        str(payload.default_fulfillment_cost)
    )
    record.default_other_cost = Decimal(str(payload.default_other_cost))
    record.auto_sync_orders = payload.auto_sync_orders
    await db.flush()
    await db.refresh(record)
    return _serialize_settings(record)


@router.put("/fx-rates")
async def upsert_fx_rate(
    payload: FxRateUpsert,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """按币种、日期和来源幂等保存汇率。"""

    source_currency = payload.source_currency.strip().upper()
    target_currency = payload.target_currency.strip().upper()
    if source_currency == target_currency and payload.rate != 1:
        raise HTTPException(status_code=400, detail="同币种汇率必须为 1")
    record = (
        await db.execute(
            select(MarketingFxRate).where(
                MarketingFxRate.workspace_id == context.workspace.id,
                MarketingFxRate.source_currency == source_currency,
                MarketingFxRate.target_currency == target_currency,
                MarketingFxRate.rate_date == payload.rate_date,
                MarketingFxRate.source == payload.source.strip(),
            )
        )
    ).scalar_one_or_none()
    if record is None:
        record = MarketingFxRate(
            workspace_id=context.workspace.id,
            source_currency=source_currency,
            target_currency=target_currency,
            rate_date=payload.rate_date,
            source=payload.source.strip(),
            rate=Decimal(str(payload.rate)),
        )
        db.add(record)
    else:
        record.rate = Decimal(str(payload.rate))
    await db.flush()
    await db.refresh(record)
    return _serialize_fx(record)


@router.post("/costs", status_code=201)
async def create_product_cost(
    payload: ProductCostCreate,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """创建不可变 SKU 成本版本，历史订单不会因当前成本变化而重算。"""

    if payload.effective_to is not None and payload.effective_to <= payload.effective_from:
        raise HTTPException(status_code=400, detail="成本失效时间必须晚于生效时间")
    variant = (
        await db.execute(
            select(ProductVariant).where(
                ProductVariant.user_id == current_user.id,
                ProductVariant.sku == payload.sku.strip(),
            )
        )
    ).scalar_one_or_none()
    record = MarketingProductCostSnapshot(
        workspace_id=context.workspace.id,
        product_variant_id=variant.id if variant else None,
        sku=payload.sku.strip(),
        currency=payload.currency.strip().upper(),
        unit_cogs=Decimal(str(payload.unit_cogs)),
        inbound_shipping=Decimal(str(payload.inbound_shipping)),
        packaging=Decimal(str(payload.packaging)),
        other_cost=Decimal(str(payload.other_cost)),
        effective_from=payload.effective_from,
        effective_to=payload.effective_to,
    )
    db.add(record)
    await db.flush()
    await db.refresh(record)
    return _serialize_cost(record)


@router.get("/costs")
async def list_product_costs(
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """列出工作区 SKU 成本版本，最新版本优先。"""

    records = (
        await db.execute(
            select(MarketingProductCostSnapshot)
            .where(
                MarketingProductCostSnapshot.workspace_id
                == context.workspace.id
            )
            .order_by(
                desc(MarketingProductCostSnapshot.effective_from),
                desc(MarketingProductCostSnapshot.created_at),
            )
            .limit(500)
        )
    ).scalars().all()
    return {
        "total": len(records),
        "items": [_serialize_cost(item) for item in records],
    }


@router.get("/app-summary")
async def get_app_profit_summary(
    from_date: date = Query(alias="from"),
    to_date: date = Query(alias="to"),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """App 只返回一个经营结论、首要问题和最多两个建议动作。"""

    if to_date < from_date:
        raise HTTPException(status_code=400, detail="结束日期不能早于开始日期")
    overview = await build_profit_overview(
        db,
        context=context,
        from_date=from_date,
        to_date=to_date,
    )
    profit = overview["totals"]["contribution_profit"]
    currency = overview["base_currency"]
    if profit is None:
        headline = "投放利润待补全，先补齐成本、汇率或费用数据。"
    elif profit < 0:
        headline = f"本周期投放亏损 {abs(profit):.2f} {currency}。"
    else:
        headline = f"本周期投放贡献利润 {profit:.2f} {currency}。"
    actions = []
    for item in overview["by_campaign"]:
        item_profit = item.get("contribution_profit")
        if item_profit is None:
            continue
        if item_profit < 0:
            actions.append(
                {
                    "action": "pause",
                    "title": f"暂停 {item['title']}",
                    "detail": item.get("title") or "亏损活动",
                }
            )
        elif item.get("roi") is not None and item["roi"] >= 0.2:
            actions.append(
                {
                    "action": "scale",
                    "title": f"放量 {item['title']}",
                    "detail": "贡献利润和 ROI 已达到放量参考线。",
                }
            )
        if len(actions) >= 2:
            break
    return {
        "period": overview["period"],
        "base_currency": currency,
        "headline": headline,
        "metrics": overview["totals"],
        "primary_issue": (
            overview["data_quality"]["warnings"][0]
            if overview["data_quality"]["warnings"]
            else None
        ),
        "actions": actions,
        "data_quality": overview["data_quality"],
        "formula_version": overview["formula_version"],
    }


@router.post("/decisions/refresh")
async def refresh_profit_decisions(
    payload: ProfitDecisionRefreshRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """基于完整贡献利润刷新暂停和放量建议。"""

    if payload.to_date < payload.from_date:
        raise HTTPException(status_code=400, detail="结束日期不能早于开始日期")
    return await generate_profit_decisions(
        db,
        current_user=current_user,
        context=context,
        from_date=payload.from_date,
        to_date=payload.to_date,
    )


@router.get("/decisions")
async def list_profit_decisions(
    from_date: date = Query(alias="from"),
    to_date: date = Query(alias="to"),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """列出当前时间范围生成的利润建议。"""

    if to_date < from_date:
        raise HTTPException(status_code=400, detail="结束日期不能早于开始日期")
    records = (
        await db.execute(
            select(MarketingDecisionRecommendation)
            .where(
                MarketingDecisionRecommendation.workspace_id
                == context.workspace.id,
                MarketingDecisionRecommendation.dedupe_key.like(
                    f"profit:%:{from_date.isoformat()}:{to_date.isoformat()}"
                ),
            )
            .order_by(
                MarketingDecisionRecommendation.status,
                MarketingDecisionRecommendation.created_at.desc(),
            )
            .limit(100)
        )
    ).scalars().all()
    return {
        "total": len(records),
        "items": [serialize_decision(item) for item in records],
        "period": {"from": from_date.isoformat(), "to": to_date.isoformat()},
    }
