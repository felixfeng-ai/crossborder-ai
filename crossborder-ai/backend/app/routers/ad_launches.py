"""广告投放中心的渠道状态与投放草稿接口。"""

import hashlib
import json
import uuid
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import desc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.action_run import ActionRun
from app.models.ad_launch import AdLaunchDraft
from app.models.market_validation import MarketValidationExperiment
from app.models.marketing_video import MarketingVideoProject
from app.models.user import User
from app.services.ad_launch_action_service import (
    AdLaunchActionError,
    AdLaunchBudgetError,
    AdLaunchConflictError,
    create_ad_launch_action_run,
    serialize_action_run,
)
from app.services.ad_launch_lifecycle import apply_provider_snapshot
from app.services.ad_launch_catalog import build_ad_channel_catalog
from app.services.market_validation_delivery import (
    ValidationDeliveryError,
    summarize_validation_delivery,
    validate_validation_budget_proposal,
)
from app.services.workspace_scope import workspace_access_filter
from app.services.youtube_ad_action_adapter import (
    YouTubeAdActionAdapter,
    YouTubeAdActionError,
)
from app.services.youtube_ads import YouTubeAdsError


router = APIRouter(prefix="/ad-launches", tags=["广告投放"])


class AdAudience(BaseModel):
    """提交给渠道前的规范化受众配置。"""

    country_codes: list[str] = Field(min_length=1)
    age_min: int = Field(default=18, ge=13, le=65)
    age_max: int = Field(default=65, ge=13, le=65)
    languages: list[str] = Field(default_factory=list)
    interests: list[str] = Field(default_factory=list)
    exclusions: list[str] = Field(default_factory=list)

    @field_validator("country_codes", "languages", "interests", "exclusions")
    @classmethod
    def normalize_values(cls, values: list[str]) -> list[str]:
        """去除空值并稳定去重，避免同一受众因空格产生不同确认快照。"""

        return list(dict.fromkeys(item.strip() for item in values if item.strip()))

    @model_validator(mode="after")
    def validate_age_range(self) -> "AdAudience":
        """广告平台要求最小年龄不能高于最大年龄。"""

        if self.age_min > self.age_max:
            raise ValueError("受众最小年龄不能高于最大年龄")
        return self


class AdLaunchDraftCreate(BaseModel):
    """创建投放草稿的输入。"""

    channel: str
    title: str = Field(min_length=1, max_length=255)
    objective: str = Field(min_length=1, max_length=50)
    creative_video_project_id: str | None = None
    validation_experiment_id: str | None = None
    market: str = Field(min_length=2, max_length=50)
    language: str = Field(min_length=2, max_length=30)
    daily_budget: Decimal = Field(gt=0, le=1_000_000)
    currency: str = Field(default="USD", min_length=3, max_length=8)
    duration_days: int = Field(ge=1, le=365)
    audience: AdAudience
    budget_confirmed: bool = False
    audience_confirmed: bool = False

    @field_validator("channel")
    @classmethod
    def validate_channel(cls, value: str) -> str:
        """渠道白名单必须与权限目录一致。"""

        channel = value.strip().lower()
        if channel not in {"meta", "youtube"}:
            raise ValueError("暂不支持该广告渠道")
        return channel

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        """币种使用大写 ISO 编码。"""

        return value.strip().upper()


class AdLaunchActionRequest(BaseModel):
    """投放中心对已有平台草稿发起受控动作的输入。"""

    action: Literal["activate", "pause", "update_budget"]
    daily_budget: Decimal | None = Field(default=None, gt=0, le=1_000_000)
    max_daily_budget: Decimal | None = Field(default=None, gt=0, le=1_000_000)
    budget_confirmed: bool = False
    audience_confirmed: bool = False
    confirm: bool = False


def _canonical_payload(payload: AdLaunchDraftCreate) -> dict:
    """生成确认快照使用的稳定数据，避免同键请求因 JSON 顺序误判冲突。"""

    return payload.model_dump(
        mode="json",
        exclude={"budget_confirmed", "audience_confirmed"},
    )


def _fingerprint(payload: AdLaunchDraftCreate) -> str:
    """对完整投放参数做哈希，用于幂等冲突检测和确认审计。"""

    canonical = json.dumps(
        _canonical_payload(payload),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _missing_requirements(record: AdLaunchDraft) -> list[str]:
    """按顺序返回草稿真正缺失的条件。"""

    missing: list[str] = []
    if record.creative_video_project_id is None:
        missing.append("creative")
    if record.channel == "youtube":
        if not record.external_creative_id:
            missing.append("video_upload")
    else:
        # Meta 连接适配器尚未接入，继续明确保留用户授权缺口。
        missing.append("connection")
    return missing


def _activation_blockers(
    record: AdLaunchDraft,
    *,
    validation: dict | None = None,
    delivery: dict | None = None,
) -> list[str]:
    """返回启用投放前仍缺失的本地条件。"""

    blockers: list[str] = []
    if record.channel != "youtube":
        blockers.append("channel_permission_pending")
        return blockers
    if not record.external_campaign_id:
        blockers.append("campaign_not_ready")
    if record.status not in {"paused_ready", "paused"}:
        blockers.append("draft_not_paused_ready")
    if (
        record.status in {"paused_ready", "paused"}
        and record.provider_status
        not in {None, "", "PAUSED"}
    ):
        blockers.append("provider_state_mismatch")
    if validation is not None:
        if validation.get("status") != "running":
            blockers.append("experiment_not_running")
        if delivery is not None and not delivery.get("landing_page_published"):
            blockers.append("landing_page_missing")
        if (
            delivery is not None
            and str(record.currency).upper()
            != str(delivery.get("budget_currency") or "").upper()
        ):
            blockers.append("currency_mismatch")
    return blockers


def _serialize_draft(
    record: AdLaunchDraft,
    *,
    validation: dict | None = None,
    delivery: dict | None = None,
    latest_action: ActionRun | None = None,
) -> dict:
    """把草稿转换为前端可读取的稳定结构。"""

    audience = json.loads(record.audience_json or "{}")
    confirmation = json.loads(record.confirmation_json or "{}")
    daily_budget = float(record.daily_budget)
    total_budget = round(daily_budget * record.duration_days, 2)
    blockers = _activation_blockers(
        record,
        validation=validation,
        delivery=delivery,
    )
    can_activate = (
        record.channel == "youtube"
        and record.status in {"paused_ready", "paused"}
        and not blockers
    )
    available_actions: list[str] = []
    if can_activate:
        available_actions.append("activate")
    if record.channel == "youtube" and (
        record.status == "active" or record.provider_status == "ENABLED"
    ):
        available_actions.append("pause")
    if (
        record.channel == "youtube"
        and record.external_campaign_id
        and record.status in {"paused_ready", "paused", "active"}
    ):
        available_actions.extend(["update_budget", "sync_status"])
    return {
        "id": str(record.id),
        "channel": record.channel,
        "status": record.status,
        "provider_status": record.provider_status,
        "provider_version": int(record.provider_version or 1),
        "status_synced_at": (
            record.status_synced_at.isoformat()
            if record.status_synced_at
            else None
        ),
        "title": record.title,
        "objective": record.objective,
        "creative_video_project_id": (
            str(record.creative_video_project_id)
            if record.creative_video_project_id
            else None
        ),
        "marketing_campaign_id": (
            str(record.marketing_campaign_id)
            if record.marketing_campaign_id
            else None
        ),
        "validation_experiment_id": (
            validation.get("experiment_id") if validation else None
        ),
        "validation": validation,
        "delivery": delivery,
        "market": record.market,
        "language": record.language,
        "daily_budget": daily_budget,
        "currency": record.currency,
        "duration_days": record.duration_days,
        "total_budget": total_budget,
        "audience": audience,
        "confirmation": confirmation,
        "missing_requirements": _missing_requirements(record),
        "activation_blockers": blockers,
        "activation_ready": can_activate,
        "available_actions": available_actions,
        "latest_action": serialize_action_run(latest_action),
        "external_campaign_id": record.external_campaign_id,
        "external_ad_group_id": record.external_ad_group_id,
        "external_creative_id": record.external_creative_id,
        "external_url": record.external_url,
        "error": record.error,
        "created_at": record.created_at.isoformat(),
        "updated_at": record.updated_at.isoformat(),
    }


async def _serialize_draft_with_context(
    db: AsyncSession,
    record: AdLaunchDraft,
) -> dict:
    """补充验证实验、投放预算和最近动作上下文。"""

    experiment = None
    delivery = None
    if record.marketing_campaign_id is not None:
        experiment = (
            await db.execute(
                select(MarketValidationExperiment).where(
                    MarketValidationExperiment.workspace_id
                    == record.workspace_id,
                    MarketValidationExperiment.campaign_id
                    == record.marketing_campaign_id,
                )
            )
        ).scalars().first()
    if experiment is not None:
        delivery = await summarize_validation_delivery(db, experiment)
    latest_action = (
        await db.execute(
            select(ActionRun)
            .where(
                ActionRun.workspace_id == record.workspace_id,
                ActionRun.target_id == str(record.id),
                ActionRun.action_id.in_(
                    {
                        "ads.campaign.resume",
                        "ads.campaign.pause",
                        "ads.campaign.budget.update",
                    }
                ),
            )
            .order_by(ActionRun.created_at.desc(), ActionRun.id.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    validation = None
    if experiment is not None:
        validation = {
            "experiment_id": str(experiment.id),
            "product_name": experiment.product_name,
            "market": experiment.market,
            "language": experiment.language,
            "status": experiment.status,
            "test_budget": float(experiment.test_budget),
            "budget_currency": experiment.test_budget_currency,
            "committed_budget": (
                delivery["committed_budget"] if delivery else 0
            ),
            "provider_spend": delivery["provider_spend"] if delivery else 0,
            "remaining_budget": (
                delivery["remaining_budget"] if delivery else 0
            ),
        }
    return _serialize_draft(
        record,
        validation=validation,
        delivery=delivery,
        latest_action=latest_action,
    )


@router.get("/overview")
async def get_ad_launch_overview(
    current_user: User = Depends(get_current_user),
):
    """返回渠道申请权限与发布能力，不暴露任何应用密钥。"""

    channels = build_ad_channel_catalog(settings)
    return {
        "channels": channels,
        "total_channels": len(channels),
        "live_channels": sum(
            1 for item in channels if item["live_publish_enabled"]
        ),
    }


@router.get("")
async def list_ad_launch_drafts(
    validation_experiment_id: str | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """只列出当前工作区的广告投放草稿。"""

    experiment = None
    if validation_experiment_id:
        try:
            experiment_uuid = uuid.UUID(validation_experiment_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail="验证实验不存在") from exc
        experiment = (
            await db.execute(
                select(MarketValidationExperiment).where(
                    MarketValidationExperiment.id == experiment_uuid,
                    MarketValidationExperiment.user_id == current_user.id,
                    workspace_access_filter(
                        MarketValidationExperiment,
                        context,
                    ),
                )
            )
        ).scalar_one_or_none()
        if experiment is None:
            raise HTTPException(status_code=404, detail="验证实验不存在")

    query = select(AdLaunchDraft).where(
        AdLaunchDraft.user_id == current_user.id,
        workspace_access_filter(AdLaunchDraft, context),
    )
    if experiment is not None:
        if experiment.campaign_id is None:
            return {"total": 0, "items": []}
        query = query.where(
            AdLaunchDraft.marketing_campaign_id == experiment.campaign_id
        )
    records = (
        await db.execute(
            query
            .order_by(desc(AdLaunchDraft.created_at), desc(AdLaunchDraft.id))
            .limit(100)
        )
    ).scalars().all()
    return {
        "total": len(records),
        "items": [
            await _serialize_draft_with_context(db, item)
            for item in records
        ],
    }


async def _owned_draft(
    db: AsyncSession,
    draft_id: str,
    current_user: User,
    context: WorkspaceContext,
) -> AdLaunchDraft:
    """读取当前用户的投放草稿，越权统一返回不存在。"""

    try:
        parsed_id = uuid.UUID(draft_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="投放草稿不存在") from exc
    record = (
        await db.execute(
            select(AdLaunchDraft).where(
                AdLaunchDraft.id == parsed_id,
                AdLaunchDraft.user_id == current_user.id,
                workspace_access_filter(AdLaunchDraft, context),
            )
        )
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=404, detail="投放草稿不存在")
    return record


@router.get("/{draft_id}")
async def get_ad_launch_draft(
    draft_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取单个投放草稿、验证预算和最近动作。"""

    record = await _owned_draft(db, draft_id, current_user, context)
    return await _serialize_draft_with_context(db, record)


@router.post("", status_code=201)
async def create_ad_launch_draft(
    payload: AdLaunchDraftCreate,
    response: Response,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
    idempotency_key: str = Header(default="", alias="Idempotency-Key"),
):
    """保存投放草稿；预算和受众必须由用户明确确认。"""

    key = idempotency_key.strip()
    if not key:
        raise HTTPException(status_code=400, detail="缺少 Idempotency-Key")
    if not payload.budget_confirmed:
        raise HTTPException(status_code=400, detail="请先确认日预算和总预算")
    if not payload.audience_confirmed:
        raise HTTPException(status_code=400, detail="请先确认投放受众")

    fingerprint = _fingerprint(payload)
    existing = (
        await db.execute(
            select(AdLaunchDraft).where(
                AdLaunchDraft.user_id == current_user.id,
                AdLaunchDraft.workspace_id == context.workspace.id,
                AdLaunchDraft.idempotency_key == key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        if existing.confirmation_fingerprint != fingerprint:
            raise HTTPException(
                status_code=409,
                detail="相同幂等键对应了不同投放参数",
            )
        response.status_code = 200
        return await _serialize_draft_with_context(db, existing)

    creative_id: uuid.UUID | None = None
    creative: MarketingVideoProject | None = None
    marketing_campaign_id: uuid.UUID | None = None
    validation_experiment: MarketValidationExperiment | None = None
    if payload.validation_experiment_id:
        try:
            experiment_id = uuid.UUID(payload.validation_experiment_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail="验证实验不存在") from exc
        validation_experiment = (
            await db.execute(
                select(MarketValidationExperiment).where(
                    MarketValidationExperiment.id == experiment_id,
                    MarketValidationExperiment.user_id == current_user.id,
                    workspace_access_filter(
                        MarketValidationExperiment,
                        context,
                    ),
                )
            )
        ).scalar_one_or_none()
        if validation_experiment is None:
            raise HTTPException(status_code=404, detail="验证实验不存在")
        if validation_experiment.campaign_id is None:
            raise HTTPException(
                status_code=400,
                detail="请先为验证实验准备营销活动",
            )
        if validation_experiment.status != "running":
            raise HTTPException(
                status_code=400,
                detail="验证实验启动后才能创建关联投放",
            )

    if payload.creative_video_project_id:
        try:
            creative_id = uuid.UUID(payload.creative_video_project_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="视频项目 ID 无效") from exc
        creative = (
            await db.execute(
                select(MarketingVideoProject).where(
                    MarketingVideoProject.id == creative_id,
                    MarketingVideoProject.user_id == current_user.id,
                    MarketingVideoProject.status == "succeeded",
                    workspace_access_filter(MarketingVideoProject, context),
                )
            )
        ).scalar_one_or_none()
        if creative is None:
            raise HTTPException(status_code=404, detail="视频不存在或尚未生成完成")
        marketing_campaign_id = creative.campaign_id
    if validation_experiment is not None:
        if creative is None:
            raise HTTPException(
                status_code=400,
                detail="请先选择已完成的验证视频",
            )
        if (
            creative.campaign_id is not None
            and creative.campaign_id != validation_experiment.campaign_id
        ):
            raise HTTPException(
                status_code=409,
                detail="视频不属于当前验证实验的营销活动",
            )
        if creative.campaign_id is None:
            creative.campaign_id = validation_experiment.campaign_id
        marketing_campaign_id = validation_experiment.campaign_id
        if (
            payload.currency.upper()
            != validation_experiment.test_budget_currency.upper()
        ):
            raise HTTPException(
                status_code=400,
                detail="投放币种必须与验证实验预算币种一致",
            )
        if (
            payload.market.strip().upper()
            != validation_experiment.market.upper()
        ):
            raise HTTPException(
                status_code=400,
                detail="投放市场必须与验证实验目标市场一致",
            )
        if payload.language.strip() != validation_experiment.language:
            raise HTTPException(
                status_code=400,
                detail="投放语言必须与验证实验语言一致",
            )
        proposed_total = (
            Decimal(str(payload.daily_budget)) * payload.duration_days
        )
        try:
            await validate_validation_budget_proposal(
                db,
                validation_experiment,
                proposed_total=proposed_total,
            )
        except ValidationDeliveryError as exc:
            raise HTTPException(
                status_code=409 if "预算" in str(exc) else 400,
                detail=str(exc),
            ) from exc

    confirmation = {
        "budget_confirmed": True,
        "audience_confirmed": True,
        "fingerprint": fingerprint,
        "daily_budget": str(payload.daily_budget),
        "currency": payload.currency,
        "duration_days": payload.duration_days,
    }
    if validation_experiment is not None:
        confirmation["validation_experiment_id"] = str(validation_experiment.id)
    record = AdLaunchDraft(
        user_id=current_user.id,
        workspace_id=context.workspace.id,
        channel=payload.channel,
        status="draft",
        title=payload.title.strip(),
        objective=payload.objective.strip(),
        creative_video_project_id=creative_id,
        marketing_campaign_id=marketing_campaign_id,
        market=payload.market.strip().upper(),
        language=payload.language.strip(),
        daily_budget=payload.daily_budget,
        currency=payload.currency,
        duration_days=payload.duration_days,
        audience_json=json.dumps(
            payload.audience.model_dump(mode="json"),
            ensure_ascii=False,
            sort_keys=True,
        ),
        confirmation_json=json.dumps(
            confirmation,
            ensure_ascii=False,
            sort_keys=True,
        ),
        confirmation_fingerprint=fingerprint,
        idempotency_key=key,
    )
    db.add(record)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing = (
            await db.execute(
                select(AdLaunchDraft).where(
                    AdLaunchDraft.user_id == current_user.id,
                    AdLaunchDraft.workspace_id == context.workspace.id,
                    AdLaunchDraft.idempotency_key == key,
                )
            )
        ).scalar_one_or_none()
        if existing is None:
            raise
        if existing.confirmation_fingerprint != fingerprint:
            raise HTTPException(
                status_code=409,
                detail="相同幂等键对应了不同投放参数",
            )
        response.status_code = 200
        return await _serialize_draft_with_context(db, existing)
    await db.refresh(record)
    return await _serialize_draft_with_context(db, record)


@router.post("/{draft_id}/actions", status_code=202)
async def create_ad_launch_action(
    draft_id: str,
    payload: AdLaunchActionRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
    idempotency_key: str = Header(default="", alias="Idempotency-Key"),
):
    """为 YouTube 草稿创建启用、暂停或预算动作，并交给 ActionRun 执行。"""

    key = idempotency_key.strip()
    if not key:
        raise HTTPException(status_code=400, detail="缺少 Idempotency-Key")
    record = await _owned_draft(db, draft_id, current_user, context)
    try:
        run = await create_ad_launch_action_run(
            db,
            draft=record,
            actor_user_id=current_user.id,
            action=payload.action,
            idempotency_key=key,
            daily_budget=payload.daily_budget,
            max_daily_budget=payload.max_daily_budget,
            budget_confirmed=payload.budget_confirmed,
            audience_confirmed=payload.audience_confirmed,
            confirm=payload.confirm,
        )
    except (AdLaunchBudgetError, AdLaunchConflictError) as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except AdLaunchActionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    await db.commit()
    await db.refresh(run)
    action_payload = serialize_action_run(run)
    return {
        "action_run_id": str(run.id),
        "work_item_id": str(run.work_item_id),
        "status": run.status,
        "action_id": run.action_id,
        "preview": action_payload["preview"] if action_payload else None,
        "draft": await _serialize_draft_with_context(db, record),
    }


@router.post("/{draft_id}/sync-status")
async def sync_ad_launch_status(
    draft_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """回读 YouTube 投放计划真实状态并保存版本。"""

    record = await _owned_draft(db, draft_id, current_user, context)
    if record.channel != "youtube":
        raise HTTPException(status_code=400, detail="当前仅支持同步 YouTube 状态")
    if not record.external_campaign_id:
        raise HTTPException(status_code=400, detail="尚未创建 Google Ads 广告")
    adapter = YouTubeAdActionAdapter(
        db,
        user_id=record.user_id,
        workspace_id=record.workspace_id,
    )
    try:
        snapshot = await adapter.read_status(str(record.id))
    except (YouTubeAdActionError, YouTubeAdsError, ValueError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    apply_provider_snapshot(record, snapshot)
    await db.commit()
    await db.refresh(record)
    return await _serialize_draft_with_context(db, record)

