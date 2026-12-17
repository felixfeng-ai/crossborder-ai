"""营销决策中心 P0 API。"""

import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.marketing_analytics import MarketingDecisionRecommendation
from app.models.market_validation import MarketValidationExperiment
from app.models.user import User
from app.models.validation_evidence import (
    ValidationDecisionSnapshot,
    ValidationEvidenceEvent,
)
from app.services.market_validation_evidence import (
    serialize_decision_snapshot,
    summarize_validation_evidence,
)
from app.services.market_validation_delivery import summarize_validation_delivery
from app.services.marketing_decision_service import (
    generate_marketing_decisions,
    serialize_decision,
)
from app.services.marketing_metrics_service import (
    build_marketing_overview,
    get_or_create_reporting_settings,
    refresh_marketing_facts,
    serialize_reporting_settings,
)
from app.services.workspace_scope import workspace_access_filter


router = APIRouter(prefix="/marketing", tags=["营销决策"])


class ReportingSettingsUpdate(BaseModel):
    base_currency: str | None = Field(default=None, min_length=3, max_length=10)
    report_timezone: str | None = Field(default=None, min_length=1, max_length=64)
    attribution_window_days: int | None = Field(default=None, ge=1, le=90)
    default_cac_ceiling: float | None = Field(default=None, ge=0)
    default_roas_floor: float | None = Field(default=None, ge=0, le=100)
    minimum_sample_clicks: int | None = Field(
        default=None, ge=1, le=1_000_000
    )
    minimum_sample_impressions: int | None = Field(
        default=None, ge=1, le=100_000_000
    )


class DecisionUpdate(BaseModel):
    status: Literal["accepted", "rejected"]


async def _validation_contexts_by_campaign(
    db: AsyncSession,
    *,
    current_user: User,
    context: WorkspaceContext,
    campaign_ids: set[uuid.UUID],
) -> dict[uuid.UUID, dict]:
    """批量读取活动关联的验证实验、证据摘要和最近决策。"""

    if not campaign_ids:
        return {}
    experiments = (
        await db.execute(
            select(MarketValidationExperiment).where(
                MarketValidationExperiment.user_id == current_user.id,
                workspace_access_filter(MarketValidationExperiment, context),
                MarketValidationExperiment.campaign_id.in_(campaign_ids),
            )
        )
    ).scalars().all()
    if not experiments:
        return {}

    experiment_ids = [item.id for item in experiments]
    events = (
        await db.execute(
            select(ValidationEvidenceEvent).where(
                ValidationEvidenceEvent.experiment_id.in_(experiment_ids)
            )
        )
    ).scalars().all()
    events_by_experiment: dict[uuid.UUID, list[ValidationEvidenceEvent]] = {}
    for event in events:
        events_by_experiment.setdefault(event.experiment_id, []).append(event)

    snapshots = (
        await db.execute(
            select(ValidationDecisionSnapshot)
            .where(ValidationDecisionSnapshot.experiment_id.in_(experiment_ids))
            .order_by(
                ValidationDecisionSnapshot.created_at.desc(),
                ValidationDecisionSnapshot.id.desc(),
            )
        )
    ).scalars().all()
    latest_by_experiment: dict[uuid.UUID, ValidationDecisionSnapshot] = {}
    for snapshot in snapshots:
        latest_by_experiment.setdefault(snapshot.experiment_id, snapshot)

    result: dict[uuid.UUID, dict] = {}
    for experiment in experiments:
        if experiment.campaign_id is None:
            continue
        delivery = await summarize_validation_delivery(db, experiment)
        summary = summarize_validation_evidence(
            experiment,
            events_by_experiment.get(experiment.id, []),
            delivery,
        )
        latest = latest_by_experiment.get(experiment.id)
        result[experiment.campaign_id] = {
            "experiment_id": str(experiment.id),
            "product_name": experiment.product_name,
            "market": experiment.market,
            "status": experiment.status,
            "delivery": delivery,
            "evidence_summary": summary,
            "latest_decision": (
                serialize_decision_snapshot(latest) if latest else None
            ),
        }
    return result


@router.get("/overview")
async def get_marketing_overview(
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取跨活动营销结果、渠道拆分和数据健康。"""

    overview = await build_marketing_overview(
        db,
        current_user=current_user,
        context=context,
    )
    pending_count = (
        await db.execute(
            select(MarketingDecisionRecommendation).where(
                MarketingDecisionRecommendation.workspace_id == context.workspace.id,
                MarketingDecisionRecommendation.status == "pending",
                workspace_access_filter(
                    MarketingDecisionRecommendation,
                    context,
                ),
            )
        )
    ).scalars().all()
    overview["pending_decision_count"] = len(pending_count)
    return overview


@router.get("/decisions")
async def list_marketing_decisions(
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """列出决策建议，待处理项优先。"""

    records = (
        await db.execute(
            select(MarketingDecisionRecommendation)
            .where(
                MarketingDecisionRecommendation.workspace_id == context.workspace.id,
                workspace_access_filter(
                    MarketingDecisionRecommendation,
                    context,
                ),
            )
            .order_by(
                MarketingDecisionRecommendation.status,
                desc(MarketingDecisionRecommendation.created_at),
            )
            .limit(100)
        )
    ).scalars().all()
    validation_contexts = await _validation_contexts_by_campaign(
        db,
        current_user=current_user,
        context=context,
        campaign_ids={
            record.marketing_campaign_id
            for record in records
            if record.marketing_campaign_id is not None
        },
    )
    items = []
    for record in records:
        payload = serialize_decision(record)
        payload["validation"] = (
            validation_contexts.get(record.marketing_campaign_id)
            if record.marketing_campaign_id is not None
            else None
        )
        items.append(payload)
    return {
        "total": len(records),
        "items": items,
    }


@router.post("/decisions/refresh")
async def refresh_marketing_decision_center(
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """回填旧快照、刷新事实和规则决策。"""

    settings = await get_or_create_reporting_settings(db, context)
    fact_stats = await refresh_marketing_facts(
        db,
        current_user=current_user,
        context=context,
    )
    decision_stats = await generate_marketing_decisions(
        db,
        current_user=current_user,
        context=context,
        settings=settings,
    )
    return {**fact_stats, **decision_stats}


@router.patch("/decisions/{decision_id}")
async def update_marketing_decision(
    decision_id: str,
    payload: DecisionUpdate,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """接受或拒绝建议；本轮只记录确认，不修改真实广告。"""

    try:
        parsed_id = uuid.UUID(decision_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="营销决策不存在") from exc
    record = (
        await db.execute(
            select(MarketingDecisionRecommendation).where(
                MarketingDecisionRecommendation.id == parsed_id,
                MarketingDecisionRecommendation.workspace_id == context.workspace.id,
                workspace_access_filter(
                    MarketingDecisionRecommendation,
                    context,
                ),
            )
        )
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=404, detail="营销决策不存在")
    record.status = payload.status
    record.confirmed_by = current_user.id
    record.confirmed_at = datetime.now(timezone.utc)
    await db.flush()
    await db.refresh(record)
    return serialize_decision(record)


@router.get("/settings")
async def get_marketing_reporting_settings(
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取工作区营销报表口径。"""

    settings = await get_or_create_reporting_settings(db, context)
    return serialize_reporting_settings(settings)


@router.patch("/settings")
async def update_marketing_reporting_settings(
    payload: ReportingSettingsUpdate,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """更新工作区币种、时区、归因和样本门槛。"""

    settings = await get_or_create_reporting_settings(db, context)
    if payload.base_currency is not None:
        settings.base_currency = payload.base_currency.strip().upper()
    if payload.report_timezone is not None:
        settings.report_timezone = payload.report_timezone.strip()
    if payload.attribution_window_days is not None:
        settings.attribution_window_days = payload.attribution_window_days
    if payload.default_cac_ceiling is not None:
        settings.default_cac_ceiling = payload.default_cac_ceiling
    if payload.default_roas_floor is not None:
        settings.default_roas_floor = payload.default_roas_floor
    if payload.minimum_sample_clicks is not None:
        settings.minimum_sample_clicks = payload.minimum_sample_clicks
    if payload.minimum_sample_impressions is not None:
        settings.minimum_sample_impressions = payload.minimum_sample_impressions
    await db.flush()
    await db.refresh(settings)
    return serialize_reporting_settings(settings)

