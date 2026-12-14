"""广告投放中心的渠道状态与投放草稿接口。"""

import hashlib
import json
import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, Field, field_validator, model_validator
from sqlalchemy import desc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.ad_launch import AdLaunchDraft
from app.models.marketing_video import MarketingVideoProject
from app.models.user import User
from app.services.ad_launch_catalog import build_ad_channel_catalog
from app.services.workspace_scope import workspace_access_filter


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


def _serialize_draft(record: AdLaunchDraft) -> dict:
    """把草稿转换为前端可读取的稳定结构。"""

    audience = json.loads(record.audience_json or "{}")
    confirmation = json.loads(record.confirmation_json or "{}")
    daily_budget = float(record.daily_budget)
    total_budget = round(daily_budget * record.duration_days, 2)
    return {
        "id": str(record.id),
        "channel": record.channel,
        "status": record.status,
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
        "market": record.market,
        "language": record.language,
        "daily_budget": daily_budget,
        "currency": record.currency,
        "duration_days": record.duration_days,
        "total_budget": total_budget,
        "audience": audience,
        "confirmation": confirmation,
        "missing_requirements": _missing_requirements(record),
        "external_campaign_id": record.external_campaign_id,
        "external_ad_group_id": record.external_ad_group_id,
        "external_creative_id": record.external_creative_id,
        "external_url": record.external_url,
        "error": record.error,
        "created_at": record.created_at.isoformat(),
        "updated_at": record.updated_at.isoformat(),
    }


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
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """只列出当前工作区的广告投放草稿。"""

    records = (
        await db.execute(
            select(AdLaunchDraft)
            .where(
                AdLaunchDraft.user_id == current_user.id,
                workspace_access_filter(AdLaunchDraft, context),
            )
            .order_by(desc(AdLaunchDraft.created_at), desc(AdLaunchDraft.id))
            .limit(100)
        )
    ).scalars().all()
    return {
        "total": len(records),
        "items": [_serialize_draft(item) for item in records],
    }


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
        return _serialize_draft(existing)

    creative_id: uuid.UUID | None = None
    marketing_campaign_id: uuid.UUID | None = None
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

    confirmation = {
        "budget_confirmed": True,
        "audience_confirmed": True,
        "fingerprint": fingerprint,
        "daily_budget": str(payload.daily_budget),
        "currency": payload.currency,
        "duration_days": payload.duration_days,
    }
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
        return _serialize_draft(existing)
    await db.refresh(record)
    return _serialize_draft(record)

