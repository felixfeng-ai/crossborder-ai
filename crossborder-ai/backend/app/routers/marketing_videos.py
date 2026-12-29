"""AI 营销视频路由：生成营销方案、专业分镜、成片、字幕与配音。"""

import json
import math
import re
import uuid
from datetime import datetime
from pathlib import Path
from typing import Literal, Optional
from urllib.parse import quote

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.concurrency import run_in_threadpool

from app.core.access_control import check_feature_access
from app.core.config import settings
from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.image_asset import ImageAsset
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_video import MarketingVideoProject, MarketingVideoShot
from app.models.market_validation import MarketValidationExperiment
from app.models.user import InsufficientCreditsError, User
from app.models.video_generation_task import VideoGenerationTask
from app.services.ai.persona_kit import build_persona_kit, fetch_persona, format_persona_block
from app.services.doubao_tts import (
    DoubaoTTSNotConfigured,
    DoubaoTTSRequestError,
    get_doubao_tts_capabilities,
    synthesize_doubao_tts,
)
from app.services.marketing_video_agent import (
    MARKETING_TEMPLATES,
    PLATFORM_OPTIONS,
    generate_marketing_plan,
)
from app.services.marketing_video_executor import (
    cancel_marketing_project,
    start_marketing_project,
)
from app.services.marketing_subtitles import build_marketing_srt
from app.services.media_tokens import media_token_matches, sign_media_path
from app.services.professional_storyboard import (
    MAX_SCRIPT_CHARS,
    parse_professional_storyboard,
    provider_render_duration,
)
from app.services.video_quality import (
    compile_i2va_prompt,
    compile_ref2va_prompt,
    estimate_quality_credits,
    get_style_preset,
    list_quality_tiers,
    list_style_presets,
    resolve_quality_tier,
)
from app.services.video_provider import get_video_capabilities_summary
from app.services.video_thumbnail import ensure_video_thumbnail
from app.services.workspace_scope import workspace_access_filter


router = APIRouter(prefix="/marketing-videos", tags=["AI 营销视频"])

SUPPORTED_DURATIONS = {15, 20, 30}
REFERENCE_ROLES = {
    "front",
    "back",
    "detail",
    "package",
    "structure",
    "logo",
    "scale",
    "lifestyle",
}


class ProductReferenceAssetInput(BaseModel):
    """商品参考图及用途，供供应商多图参考提示词使用。"""

    asset_id: str
    role: Literal[
        "front",
        "back",
        "detail",
        "package",
        "structure",
        "logo",
        "scale",
        "lifestyle",
    ] = "detail"


class ProductReferenceAssetResponse(BaseModel):
    """返回给前端的商品参考图与主图标记。"""

    asset_id: str
    role: str
    is_primary: bool


class CreateMarketingProjectRequest(BaseModel):
    """创建营销视频方案的参数。"""

    source_asset_id: str
    reference_assets: list[ProductReferenceAssetInput] = Field(default_factory=list)
    continuity_mode: Literal["natural"] = "natural"
    quality_tier: str = "draft"
    style_preset: str = "premium_luxury"
    idea: str = Field(..., min_length=3, max_length=3000)
    product_name: str = Field(..., min_length=1, max_length=255)
    platform: str = "tiktok"
    market: str = Field("US", min_length=2, max_length=50)
    language: str = Field("en", min_length=2, max_length=30)
    duration: int = 15
    template_id: str = "presenter_demo"
    model: str = "MiniMax-H3-Lite"
    resolution: str = "480P"
    campaign_id: str | None = None
    validation_experiment_id: str | None = None


class StoryboardPreviewRequest(BaseModel):
    """专业脚本分镜预览请求。"""

    script: str = Field(..., min_length=1, max_length=MAX_SCRIPT_CHARS)


class CreateStoryboardProjectRequest(StoryboardPreviewRequest):
    """确认预览后创建专业分镜项目。"""

    source_asset_id: str
    reference_assets: list[ProductReferenceAssetInput] = Field(default_factory=list)
    continuity_mode: Literal["natural"] = "natural"
    quality_tier: str = "draft"
    style_preset: str = "premium_luxury"
    product_name: str = Field(..., min_length=1, max_length=255)
    platform: str = "tiktok"
    market: str = Field("US", min_length=2, max_length=50)
    language: str = Field("en", min_length=2, max_length=30)
    model: str = "MiniMax-H3-Lite"
    resolution: str = "480P"
    campaign_id: str | None = None
    validation_experiment_id: str | None = None


class MarketingShotResponse(BaseModel):
    """单个分镜镜头的公开状态。"""

    position: int
    title: str
    purpose: str
    prompt: str
    source_text: Optional[str] = None
    start_seconds: int = 0
    end_seconds: int = 0
    duration: int
    status: str
    video_url: Optional[str] = None
    error: Optional[str] = None


class MarketingProjectResponse(BaseModel):
    """营销视频项目及其分镜、积分和下载状态的统一响应。"""

    id: str
    title: str
    product_name: str
    idea: str
    platform: str
    market: str
    language: str
    duration: int
    template_id: str
    campaign_id: Optional[str] = None
    mode: str = "creative"
    reference_assets: list[ProductReferenceAssetResponse] = Field(default_factory=list)
    continuity_mode: str = "natural"
    quality_tier: str = "draft"
    style_preset: str = "premium_luxury"
    provider: str = "minimax"
    credits_per_second: int = 0
    script_text: Optional[str] = None
    continuity: dict = Field(default_factory=dict)
    model: str
    resolution: str
    status: str
    brief: dict
    shots: list[MarketingShotResponse]
    credits_estimated: int
    credits_charged: int
    credits_refunded: int
    video_available: bool = False
    final_video_url: Optional[str] = None
    video_stream_url: Optional[str] = None
    thumbnail_url: Optional[str] = None
    subtitle_url: Optional[str] = None
    subtitles_burned_in: bool = False
    error: Optional[str] = None
    created_at: str
    finished_at: Optional[str] = None


async def _asset_owned(
    db: AsyncSession,
    source_asset_id: str,
    user_id,
    context: WorkspaceContext,
) -> ImageAsset:
    """校验商品首帧属于当前用户和工作区。"""

    try:
        asset_id = uuid.UUID(source_asset_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="商品首帧不存在")
    asset = (
        await db.execute(
            select(ImageAsset).where(
                ImageAsset.id == asset_id,
                ImageAsset.user_id == user_id,
                workspace_access_filter(ImageAsset, context),
            )
        )
    ).scalar_one_or_none()
    if asset is None:
        raise HTTPException(status_code=404, detail="商品首帧不存在")
    return asset


async def _resolve_project_campaign(
    db: AsyncSession,
    *,
    current_user: User,
    context: WorkspaceContext,
    campaign_id: str | None,
    validation_experiment_id: str | None,
) -> uuid.UUID | None:
    """校验视频项目关联的营销活动或验证实验。"""

    resolved_from_experiment: uuid.UUID | None = None
    if validation_experiment_id:
        try:
            experiment_id = uuid.UUID(validation_experiment_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail="验证实验不存在") from exc
        experiment = (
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
        if experiment is None:
            raise HTTPException(status_code=404, detail="验证实验不存在")
        if experiment.campaign_id is None:
            raise HTTPException(
                status_code=400,
                detail="请先为验证实验准备营销活动",
            )
        resolved_from_experiment = experiment.campaign_id

    resolved_from_campaign: uuid.UUID | None = None
    if campaign_id:
        try:
            campaign_uuid = uuid.UUID(campaign_id)
        except ValueError as exc:
            raise HTTPException(status_code=404, detail="营销活动不存在") from exc
        campaign = (
            await db.execute(
                select(MarketingCampaign).where(
                    MarketingCampaign.id == campaign_uuid,
                    workspace_access_filter(MarketingCampaign, context),
                )
            )
        ).scalar_one_or_none()
        if campaign is None:
            raise HTTPException(status_code=404, detail="营销活动不存在")
        resolved_from_campaign = campaign.id

    if (
        resolved_from_experiment is not None
        and resolved_from_campaign is not None
        and resolved_from_experiment != resolved_from_campaign
    ):
        raise HTTPException(
            status_code=409,
            detail="验证实验与营销活动不一致",
        )
    return resolved_from_experiment or resolved_from_campaign


async def _normalize_reference_assets(
    db: AsyncSession,
    primary_asset_id: str,
    references: list[ProductReferenceAssetInput],
    user_id,
    context: WorkspaceContext,
) -> list[dict]:
    """校验主图与参考图归属、数量和用途，并生成稳定的发送顺序。"""
    try:
        primary_id = uuid.UUID(primary_asset_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="商品主图不存在")

    reference_ids: list[uuid.UUID] = []
    for item in references:
        try:
            reference_ids.append(uuid.UUID(item.asset_id))
        except ValueError:
            raise HTTPException(status_code=404, detail="商品参考图不存在")
    if primary_id in reference_ids:
        raise HTTPException(status_code=400, detail="主图不能重复作为参考图")
    if len({str(asset_id) for asset_id in reference_ids}) != len(reference_ids):
        raise HTTPException(status_code=400, detail="商品参考图不能重复")
    if len(reference_ids) + 1 > 9:
        raise HTTPException(status_code=400, detail="商品主图和参考图合计最多支持 9 张")

    if reference_ids:
        assets = (
            await db.execute(
                select(ImageAsset).where(
                    ImageAsset.id.in_(reference_ids),
                    ImageAsset.user_id == user_id,
                    workspace_access_filter(ImageAsset, context),
                )
            )
        ).scalars().all()
        if len(assets) != len(reference_ids):
            raise HTTPException(status_code=404, detail="商品参考图不存在")

    normalized = [
        {
            "asset_id": str(primary_id),
            "role": "front",
            "is_primary": True,
        }
    ]
    normalized.extend(
        {
            "asset_id": str(item.asset_id),
            "role": item.role,
            "is_primary": False,
        }
        for item in references
    )
    return normalized


async def _owned_project(
    db: AsyncSession,
    project_id: str,
    user_id,
    context: WorkspaceContext,
) -> MarketingVideoProject:
    """按用户和工作区读取营销视频项目。"""

    try:
        parsed_id = uuid.UUID(project_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="营销视频项目不存在")
    project = (
        await db.execute(
            select(MarketingVideoProject).where(
                MarketingVideoProject.id == parsed_id,
                MarketingVideoProject.user_id == user_id,
                workspace_access_filter(MarketingVideoProject, context),
            )
        )
    ).scalar_one_or_none()
    if project is None:
        raise HTTPException(status_code=404, detail="营销视频项目不存在")
    return project


def _project_file_path(storage_key: str) -> Path:
    """解析成片存储路径并阻止目录穿越。"""

    base = Path(settings.VIDEO_STORAGE_DIR).resolve()
    target = (base / storage_key).resolve()
    if target != base and base not in target.parents:
        raise HTTPException(status_code=404, detail="营销成片不存在")
    return target


def _safe_filename_part(value: str, fallback: str) -> str:
    """清理文件名中的系统非法字符，并限制过长的商品名称。"""
    cleaned = re.sub(r'[\\/:*?"<>|\x00-\x1f]+', "-", value or "")
    cleaned = re.sub(r"\s*-\s*", "-", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip("-. ")
    return cleaned[:80] or fallback


def _marketing_download_filename(
    project: MarketingVideoProject,
    extension: Literal["mp4", "srt", "mp3"],
) -> str:
    """使用商品名和平台生成用户可读的下载文件名。"""
    product = _safe_filename_part(project.product_name or project.title, "商品视频")
    platform = _safe_filename_part(project.platform, "video")
    labels = {
        "mp4": "营销成片",
        "srt": "营销成片字幕",
        "mp3": "AI配音",
    }
    return f"{product}-{platform}-{labels[extension]}.{extension}"


def _attachment_disposition(filename: str) -> str:
    """按 RFC 5987 编码中文文件名，避免响应头出现编码异常。"""
    return f"attachment; filename*=UTF-8''{quote(filename)}"


def _parse_brief(project: MarketingVideoProject) -> dict:
    """解析项目 brief；损坏 JSON 返回空对象而不是中断详情。"""

    try:
        value = json.loads(project.brief_json)
        return value if isinstance(value, dict) else {}
    except (json.JSONDecodeError, TypeError):
        return {}


def _parse_reference_assets(project: MarketingVideoProject) -> list[dict]:
    """读取项目商品参考图；损坏或空值回退为空列表。"""
    try:
        value = json.loads(project.reference_assets_json or "[]")
    except (json.JSONDecodeError, TypeError):
        return []
    return value if isinstance(value, list) else []


def _compile_shot_prompt(
    *,
    product_name: str,
    direction: str,
    duration: int,
    style_preset: str,
    reference_assets: list[dict],
    previous_title: str | None = None,
    next_title: str | None = None,
) -> str:
    """按参考图数量选择 H3 单帧或多参考图官方结构。"""
    if len(reference_assets) > 1:
        return compile_ref2va_prompt(
            product_name=product_name,
            direction=direction,
            duration=duration,
            style_id=style_preset,
            reference_assets=reference_assets,
            previous_title=previous_title,
            next_title=next_title,
        )
    return compile_i2va_prompt(
        product_name=product_name,
        direction=direction,
        duration=duration,
        style_id=style_preset,
        previous_title=previous_title,
        next_title=next_title,
    )


def _estimate_storyboard_quality_credits(
    shots,
    quality_tier: dict,
) -> int:
    """按供应商最短镜头时长和质量档位估算整项目积分。"""
    total = 0
    for shot in shots:
        duration = (
            shot.duration
            if hasattr(shot, "duration")
            else int(shot.get("duration") or 0)
        )
        render_duration = provider_render_duration(
            str(quality_tier["model"]),
            duration,
            provider_name=str(quality_tier["provider"]),
        )
        total += estimate_quality_credits(
            str(quality_tier["id"]),
            render_duration,
        )
    return total


async def _serialize_project(
    db: AsyncSession,
    project: MarketingVideoProject,
) -> MarketingProjectResponse:
    """组装项目、分镜、时间轴和成片可用性，供 App 与 Web 共用。"""

    shots = (
        await db.execute(
            select(MarketingVideoShot)
            .where(MarketingVideoShot.project_id == project.id)
            .order_by(MarketingVideoShot.position)
        )
    ).scalars().all()
    task_ids = [shot.video_task_id for shot in shots if shot.video_task_id]
    tasks = (
        await db.execute(
            select(VideoGenerationTask).where(VideoGenerationTask.id.in_(task_ids))
        )
    ).scalars().all() if task_ids else []
    task_by_id = {task.id: task for task in tasks}

    shot_items = []
    cursor_seconds = 0
    for shot in shots:
        task = task_by_id.get(shot.video_task_id)
        start_seconds = cursor_seconds
        end_seconds = start_seconds + shot.duration
        cursor_seconds = end_seconds
        shot_items.append(
            MarketingShotResponse(
                position=shot.position,
                title=shot.title,
                purpose=shot.purpose,
                prompt=shot.prompt,
                source_text=shot.source_text,
                start_seconds=start_seconds,
                end_seconds=end_seconds,
                duration=shot.duration,
                status=shot.status,
                video_url=(
                    f"{settings.API_V1_PREFIX}/videos/tasks/{task.id}/file"
                    if task and task.status == "succeeded"
                    else None
                ),
                error=shot.error,
            )
        )
    brief = _parse_brief(project)
    try:
        continuity = json.loads(project.continuity_json or "{}")
    except (json.JSONDecodeError, TypeError):
        continuity = {}
    video_available = bool(
        project.status == "succeeded"
        and project.final_storage_key
        and _project_file_path(project.final_storage_key).is_file()
    )
    return MarketingProjectResponse(
        id=str(project.id),
        title=project.title,
        product_name=project.product_name,
        idea=project.idea,
        platform=project.platform,
        market=project.market,
        language=project.language,
        duration=project.duration,
        template_id=project.template_id,
        campaign_id=str(project.campaign_id) if project.campaign_id else None,
        mode=project.mode or "creative",
        reference_assets=_parse_reference_assets(project),
        continuity_mode=(
            "strict" if continuity.get("mode") == "strict" else "natural"
        ),
        quality_tier=project.quality_tier,
        style_preset=project.style_preset,
        provider=project.provider or "minimax",
        credits_per_second=project.credits_per_second,
        script_text=project.script_text,
        continuity=continuity if isinstance(continuity, dict) else {},
        model=project.model,
        resolution=project.resolution,
        status=project.status,
        brief=brief,
        shots=shot_items,
        credits_estimated=project.credits_estimated,
        credits_charged=project.credits_charged,
        credits_refunded=project.credits_refunded,
        video_available=video_available,
        final_video_url=(
            f"{settings.API_V1_PREFIX}/marketing-videos/projects/{project.id}/file"
            if video_available
            else None
        ),
        video_stream_url=(
            sign_media_path(
                f"{settings.API_V1_PREFIX}/marketing-videos/projects/"
                f"{project.id}/stream",
                resource_type="marketing_video_stream",
                resource_id=project.id,
                user_id=project.user_id,
                workspace_id=project.workspace_id,
            )
            if video_available
            else None
        ),
        thumbnail_url=(
            sign_media_path(
                f"{settings.API_V1_PREFIX}/marketing-videos/projects/"
                f"{project.id}/thumbnail",
                resource_type="marketing_video_thumbnail",
                resource_id=project.id,
                user_id=project.user_id,
                workspace_id=project.workspace_id,
            )
            if video_available
            else None
        ),
        subtitle_url=(
            None
            if project.mode == "script" or brief.get("no_subtitles")
            else (
                f"{settings.API_V1_PREFIX}/marketing-videos/projects/"
                f"{project.id}/subtitles"
            )
        ),
        subtitles_burned_in=bool(project.subtitles_burned_in),
        error=project.error,
        created_at=str(project.created_at),
        finished_at=str(project.finished_at) if project.finished_at else None,
    )


@router.get("/capabilities")
async def marketing_video_capabilities():
    """返回供应商、模板、质量档和积分规则，不暴露密钥。"""

    video = get_video_capabilities_summary()
    provider_names = {
        str(provider["provider"])
        for provider in video["providers"]
    }
    return {
        **video,
        "voice": get_doubao_tts_capabilities(),
        "platforms": list(PLATFORM_OPTIONS),
        "marketing_templates": list(MARKETING_TEMPLATES),
        "durations": sorted(SUPPORTED_DURATIONS),
        "quality_tiers": list_quality_tiers(provider_names),
        "style_presets": list_style_presets(),
    }


@router.post("/storyboards/preview")
async def preview_professional_storyboard(
    payload: StoryboardPreviewRequest,
    current_user: User = Depends(get_current_user),
):
    """解析专业脚本文案，不调用 LLM，也不扣积分。"""
    if not check_feature_access(current_user, "ai_video"):
        raise HTTPException(status_code=403, detail="专业分镜仅限专业版套餐使用")
    try:
        storyboard = parse_professional_storyboard(payload.script)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return storyboard.to_dict()


@router.post("/storyboards/projects", response_model=MarketingProjectResponse, status_code=201)
async def create_professional_storyboard_project(
    payload: CreateStoryboardProjectRequest,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """原样保存用户分镜并创建可逐镜头渲染的专业项目。"""
    if not check_feature_access(current_user, "ai_video"):
        raise HTTPException(status_code=403, detail="专业分镜仅限专业版套餐使用")
    if not any(item["id"] == payload.platform for item in PLATFORM_OPTIONS):
        raise HTTPException(status_code=400, detail="目标平台不支持")
    try:
        storyboard = parse_professional_storyboard(payload.script)
        quality_tier = resolve_quality_tier(payload.quality_tier)
        get_style_preset(payload.style_preset)
        credits = _estimate_storyboard_quality_credits(
            storyboard.shots,
            quality_tier,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    campaign_uuid = await _resolve_project_campaign(
        db,
        current_user=current_user,
        context=context,
        campaign_id=payload.campaign_id,
        validation_experiment_id=payload.validation_experiment_id,
    )
    await _asset_owned(
        db,
        payload.source_asset_id,
        current_user.id,
        context,
    )
    reference_assets = await _normalize_reference_assets(
        db,
        payload.source_asset_id,
        payload.reference_assets,
        current_user.id,
        context,
    )
    await db.execute(
        select(User).where(User.id == current_user.id).with_for_update()
    )
    key = (idempotency_key or "").strip()[:100] or None
    if key:
        existing = (
            await db.execute(
                select(MarketingVideoProject).where(
                    MarketingVideoProject.user_id == current_user.id,
                    MarketingVideoProject.idempotency_key == key,
                    workspace_access_filter(
                        MarketingVideoProject,
                        context,
                    ),
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return await _serialize_project(db, existing)

    continuity = {
        "mode": payload.continuity_mode,
        "global_constraints": storyboard.global_constraints,
        "no_dialogue": storyboard.no_dialogue,
        "no_subtitles": storyboard.no_subtitles,
        "no_watermark": storyboard.no_watermark,
        "preamble": storyboard.preamble,
    }
    title = (
        f"{payload.product_name} · {storyboard.title}"
        if storyboard.title != "专业脚本分镜"
        else f"{payload.product_name} · 专业分镜"
    )
    brief = {
        **storyboard.to_dict(),
        "mode": "script",
        "title": title,
        "hook": storyboard.shots[0].title,
        "script": "",
        "cta": "",
    }
    project = MarketingVideoProject(
        user_id=current_user.id,
        workspace_id=context.workspace.id,
        campaign_id=campaign_uuid,
        source_asset_id=uuid.UUID(payload.source_asset_id),
        reference_assets_json=json.dumps(reference_assets, ensure_ascii=False),
        title=title[:255],
        product_name=payload.product_name,
        idea=f"专业脚本分镜 · {storyboard.shot_count} 个镜头",
        platform=payload.platform,
        market=payload.market,
        language=payload.language,
        duration=storyboard.total_duration,
        template_id="professional_script",
        mode="script",
        script_text=payload.script,
        continuity_json=json.dumps(continuity, ensure_ascii=False),
        quality_tier=payload.quality_tier,
        style_preset=payload.style_preset,
        provider=str(quality_tier["provider"]),
        credits_per_second=int(quality_tier["credits_per_second"]),
        model=str(quality_tier["model"]),
        resolution=str(quality_tier["resolution"]),
        status="brief_ready",
        brief_json=json.dumps(brief, ensure_ascii=False),
        credits_estimated=credits,
        idempotency_key=key,
    )
    db.add(project)
    await db.flush()
    for index, shot in enumerate(storyboard.shots):
        direction = shot.source_text
        if storyboard.global_constraints:
            direction = (
                f"{direction}\nProject continuity: {storyboard.global_constraints}"
            )
        db.add(
            MarketingVideoShot(
                project_id=project.id,
                position=shot.position,
                title=shot.title,
                purpose=shot.purpose,
                prompt=_compile_shot_prompt(
                    product_name=payload.product_name,
                    direction=direction,
                    duration=shot.duration,
                    style_preset=payload.style_preset,
                    reference_assets=reference_assets,
                    previous_title=(
                        storyboard.shots[index - 1].title
                        if index > 0
                        else None
                    ),
                    next_title=(
                        storyboard.shots[index + 1].title
                        if index + 1 < storyboard.shot_count
                        else None
                    ),
                ),
                source_text=shot.source_text,
                duration=shot.duration,
                status="planned",
            )
        )
    await db.flush()
    return await _serialize_project(db, project)


@router.post("/projects", response_model=MarketingProjectResponse, status_code=201)
async def create_marketing_project(
    payload: CreateMarketingProjectRequest,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """生成营销方案与分镜，不调用视频供应商。"""
    if not check_feature_access(current_user, "ai_video"):
        raise HTTPException(status_code=403, detail="AI 营销视频仅限专业版套餐使用")
    if payload.duration not in SUPPORTED_DURATIONS:
        raise HTTPException(status_code=400, detail="营销视频时长仅支持 15、20、30 秒")
    if not any(item["id"] == payload.platform for item in PLATFORM_OPTIONS):
        raise HTTPException(status_code=400, detail="目标平台不支持")
    if not any(item["id"] == payload.template_id for item in MARKETING_TEMPLATES):
        raise HTTPException(status_code=400, detail="营销视频模板不存在")
    if current_user.credits < 1:
        raise HTTPException(status_code=402, detail="积分不足，生成营销方案需要 1 积分")
    try:
        quality_tier = resolve_quality_tier(payload.quality_tier)
        get_style_preset(payload.style_preset)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    campaign_uuid = await _resolve_project_campaign(
        db,
        current_user=current_user,
        context=context,
        campaign_id=payload.campaign_id,
        validation_experiment_id=payload.validation_experiment_id,
    )
    await _asset_owned(
        db,
        payload.source_asset_id,
        current_user.id,
        context,
    )
    reference_assets = await _normalize_reference_assets(
        db,
        payload.source_asset_id,
        payload.reference_assets,
        current_user.id,
        context,
    )
    (
        await db.execute(
            select(User).where(User.id == current_user.id).with_for_update()
        )
    ).scalar_one()
    key = (idempotency_key or "").strip()[:100] or None
    if key:
        existing = (
            await db.execute(
                select(MarketingVideoProject).where(
                    MarketingVideoProject.user_id == current_user.id,
                    MarketingVideoProject.idempotency_key == key,
                    workspace_access_filter(
                        MarketingVideoProject,
                        context,
                    ),
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            return await _serialize_project(db, existing)

    persona = await fetch_persona(
        db,
        current_user.id,
        context.workspace.id,
        include_legacy_workspace=not context.explicit,
    )
    brand_context = format_persona_block(build_persona_kit(persona)) if persona else None
    plan = await generate_marketing_plan(
        idea=payload.idea,
        product_name=payload.product_name,
        platform=payload.platform,
        market=payload.market,
        language=payload.language,
        duration=payload.duration,
        template_id=payload.template_id,
        brand_context=brand_context,
    )
    credits = _estimate_storyboard_quality_credits(
        plan["shots"],
        quality_tier,
    )

    project = MarketingVideoProject(
        user_id=current_user.id,
        workspace_id=context.workspace.id,
        campaign_id=campaign_uuid,
        source_asset_id=uuid.UUID(payload.source_asset_id),
        reference_assets_json=json.dumps(reference_assets, ensure_ascii=False),
        title=plan["title"],
        product_name=payload.product_name,
        idea=payload.idea,
        platform=payload.platform,
        market=payload.market,
        language=payload.language,
        duration=payload.duration,
        template_id=payload.template_id,
        mode="creative",
        continuity_json="{}",
        quality_tier=payload.quality_tier,
        style_preset=payload.style_preset,
        provider=str(quality_tier["provider"]),
        credits_per_second=int(quality_tier["credits_per_second"]),
        model=str(quality_tier["model"]),
        resolution=str(quality_tier["resolution"]),
        status="brief_ready",
        brief_json=json.dumps(plan, ensure_ascii=False),
        credits_estimated=credits,
        idempotency_key=key,
    )
    db.add(project)
    await db.flush()
    for index, item in enumerate(plan["shots"]):
        source_text = item["prompt"]
        compiled_prompt = _compile_shot_prompt(
            product_name=payload.product_name,
            direction=source_text,
            duration=item["duration"],
            style_preset=payload.style_preset,
            reference_assets=reference_assets,
            previous_title=(
                plan["shots"][index - 1]["title"] if index > 0 else None
            ),
            next_title=(
                plan["shots"][index + 1]["title"]
                if index + 1 < len(plan["shots"])
                else None
            ),
        )
        db.add(
            MarketingVideoShot(
                project_id=project.id,
                position=item["position"],
                title=item["title"],
                purpose=item["purpose"],
                prompt=compiled_prompt,
                source_text=source_text,
                duration=item["duration"],
                status="planned",
            )
        )
    await current_user.deduct_credits(
        db,
        1,
        feature="marketing_video_plan",
        reference_type="marketing_video_project",
        reference_id=str(project.id),
        description="AI 营销方案与分镜",
    )
    await db.flush()
    return await _serialize_project(db, project)


@router.get("/projects", response_model=list[MarketingProjectResponse])
async def list_marketing_projects(
    limit: int = Query(20, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """列出当前工作区营销项目，支持按状态和数量筛选。"""

    projects = (
        await db.execute(
            select(MarketingVideoProject)
            .where(
                MarketingVideoProject.user_id == current_user.id,
                workspace_access_filter(MarketingVideoProject, context),
            )
            .order_by(
                desc(MarketingVideoProject.created_at),
                desc(MarketingVideoProject.id),
            )
            .limit(limit)
        )
    ).scalars().all()
    return [await _serialize_project(db, project) for project in projects]


@router.get("/projects/{project_id}", response_model=MarketingProjectResponse)
async def get_marketing_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取单个营销项目并返回可继续处理的完整状态。"""

    project = await _owned_project(
        db,
        project_id,
        current_user.id,
        context,
    )
    return await _serialize_project(db, project)


@router.post(
    "/projects/{project_id}/render",
    response_model=MarketingProjectResponse,
    status_code=202,
)
async def render_marketing_project(
    project_id: str,
    request: Request,
    execution_quote_id: str | None = Header(
        None,
        alias="X-Execution-Quote-Id",
    ),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """确认分镜后启动成片渲染；返回排队状态而非伪造完成。"""
    from app.services.execution_quote_service import (
        ExecutionQuoteError,
        consume_optional_execution_quote,
        parse_quote_header,
        require_web_execution_quote,
        validate_optional_execution_quote,
    )

    try:
        require_web_execution_quote(request, execution_quote_id)
    except ExecutionQuoteError as exc:
        raise HTTPException(
            status_code=exc.status_code,
            detail=str(exc),
        ) from exc
    project = await _owned_project(
        db,
        project_id,
        current_user.id,
        context,
    )
    quote_uuid = None
    if execution_quote_id:
        try:
            quote_uuid = parse_quote_header(execution_quote_id)
            await validate_optional_execution_quote(
                db,
                execution_quote_id,
                user=current_user,
                workspace_id=context.workspace.id,
                capability="marketing.video_render",
                target_id=str(project.id),
                parameters={},
            )
        except ExecutionQuoteError as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=str(exc),
            ) from exc
    try:
        await start_marketing_project(
            db,
            project,
            current_user,
            execution_quote_id=quote_uuid,
        )
    except InsufficientCreditsError:
        raise
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    if execution_quote_id:
        try:
            await consume_optional_execution_quote(
                db,
                execution_quote_id,
                user=current_user,
                workspace_id=context.workspace.id,
                capability="marketing.video_render",
                target_id=str(project.id),
                parameters={},
                reference_type="marketing_video_project",
                reference_id=str(project.id),
            )
        except ExecutionQuoteError as exc:
            raise HTTPException(
                status_code=exc.status_code,
                detail=str(exc),
            ) from exc
    return await _serialize_project(db, project)


@router.post("/projects/{project_id}/cancel", response_model=MarketingProjectResponse)
async def cancel_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """取消营销渲染并按执行阶段回写最新项目状态。"""

    project = await _owned_project(
        db,
        project_id,
        current_user.id,
        context,
    )
    if not await cancel_marketing_project(db, project):
        raise HTTPException(status_code=409, detail="当前营销视频项目无法取消")
    return await _serialize_project(db, project)


@router.delete("/projects/{project_id}", status_code=204)
async def delete_marketing_project(
    project_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """删除终态营销项目，并清理项目镜头与本地视频文件。"""
    project = await _owned_project(
        db,
        project_id,
        current_user.id,
        context,
    )
    if project.status == "rendering":
        raise HTTPException(status_code=409, detail="营销视频仍在生成，暂时不能删除")
    shots = await _project_shots(db, project)
    task_ids = [shot.video_task_id for shot in shots if shot.video_task_id]
    tasks = (
        await db.execute(
            select(VideoGenerationTask).where(
                VideoGenerationTask.id.in_(task_ids),
                VideoGenerationTask.user_id == current_user.id,
                workspace_access_filter(VideoGenerationTask, context),
            )
        )
    ).scalars().all() if task_ids else []
    paths: list[Path] = []
    if project.final_storage_key:
        final_path = _project_file_path(project.final_storage_key)
        paths.extend([final_path, final_path.with_suffix(".cover.jpg")])
    for task in tasks:
        if task.storage_key:
            paths.append(_project_file_path(task.storage_key))

    for shot in shots:
        await db.delete(shot)
    await db.flush()
    await db.delete(project)
    await db.flush()
    for task in tasks:
        await db.delete(task)
    await db.flush()
    for path in paths:
        if path.is_file():
            path.unlink()
    return None


@router.get("/projects/{project_id}/file")
async def get_marketing_project_file(
    project_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """下载已完成成片，未完成或无文件时返回真实错误。"""

    project = await _owned_project(
        db,
        project_id,
        current_user.id,
        context,
    )
    if project.status != "succeeded" or not project.final_storage_key:
        raise HTTPException(status_code=404, detail="营销成片不存在")
    path = _project_file_path(project.final_storage_key)
    if not path.is_file():
        raise HTTPException(
            status_code=404,
            detail="营销成片文件缺失，请重新生成或联系管理员",
        )
    return FileResponse(
        path,
        media_type=project.mime or "video/mp4",
        filename=_marketing_download_filename(project, "mp4"),
    )


@router.get("/projects/{project_id}/stream")
async def stream_marketing_project_file(
    project_id: str,
    token: Optional[str] = Query(None, description="短时媒体访问令牌"),
    db: AsyncSession = Depends(get_db),
):
    """校验短时签名后直接流式返回成片，避免浏览器先下载完整 Blob。"""

    try:
        parsed_id = uuid.UUID(project_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="营销成片不存在")
    project = (
        await db.execute(
            select(MarketingVideoProject).where(
                MarketingVideoProject.id == parsed_id,
                MarketingVideoProject.status == "succeeded",
            )
        )
    ).scalar_one_or_none()
    if project is None or not project.final_storage_key:
        raise HTTPException(status_code=404, detail="营销成片不存在")
    if not media_token_matches(
        token,
        resource_type="marketing_video_stream",
        resource_id=project.id,
        user_id=project.user_id,
        workspace_id=project.workspace_id,
    ):
        raise HTTPException(status_code=401, detail="视频播放令牌无效或已过期")
    path = _project_file_path(project.final_storage_key)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="营销成片文件缺失")
    return FileResponse(
        path,
        media_type=project.mime or "video/mp4",
        headers={"Cache-Control": "private, max-age=900"},
    )


@router.get("/projects/{project_id}/thumbnail")
async def get_marketing_project_thumbnail(
    project_id: str,
    token: Optional[str] = Query(None, description="短时媒体访问令牌"),
    db: AsyncSession = Depends(get_db),
):
    """校验短时签名后提供营销成片封面，历史成片按需提取。"""
    try:
        parsed_id = uuid.UUID(project_id)
    except ValueError:
        raise HTTPException(status_code=404, detail="视频封面不存在")
    project = (
        await db.execute(
            select(MarketingVideoProject).where(
                MarketingVideoProject.id == parsed_id,
                MarketingVideoProject.status == "succeeded",
            )
        )
    ).scalar_one_or_none()
    if project is None or not project.final_storage_key:
        raise HTTPException(status_code=404, detail="视频封面不存在")
    if not media_token_matches(
        token,
        resource_type="marketing_video_thumbnail",
        resource_id=project.id,
        user_id=project.user_id,
        workspace_id=project.workspace_id,
    ):
        raise HTTPException(status_code=401, detail="视频封面令牌无效或已过期")
    video_path = _project_file_path(project.final_storage_key)
    try:
        cover_path = await run_in_threadpool(ensure_video_thumbnail, video_path)
    except (FileNotFoundError, RuntimeError):
        raise HTTPException(status_code=404, detail="视频封面不存在")
    return FileResponse(
        cover_path,
        media_type="image/jpeg",
        filename=f"{_marketing_download_filename(project, 'mp4')}.cover.jpg",
    )


async def _project_shots(
    db: AsyncSession,
    project: MarketingVideoProject,
) -> list[MarketingVideoShot]:
    return list(
        (
            await db.execute(
                select(MarketingVideoShot)
                .where(MarketingVideoShot.project_id == project.id)
                .order_by(MarketingVideoShot.position)
            )
        ).scalars().all()
    )


@router.get("/projects/{project_id}/subtitles")
async def download_marketing_subtitles(
    project_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """按项目分镜实时生成 SRT，避免字幕与用户修改后的方案脱节。"""
    project = await _owned_project(
        db,
        project_id,
        current_user.id,
        context,
    )
    brief = _parse_brief(project)
    if project.mode == "script" or brief.get("no_subtitles"):
        raise HTTPException(
            status_code=409,
            detail="专业分镜没有结构化字幕文本，不自动编造 SRT",
        )
    shots = await _project_shots(db, project)
    content = build_marketing_srt(
        brief,
        [
            {
                "position": shot.position,
                "title": shot.title,
                "duration": shot.duration,
            }
            for shot in shots
        ],
    )
    if not content:
        raise HTTPException(status_code=404, detail="当前项目没有可生成的字幕")
    return Response(
        content=content.encode("utf-8"),
        media_type="application/x-subrip; charset=utf-8",
        headers={
            "Content-Disposition": _attachment_disposition(
                _marketing_download_filename(project, "srt")
            )
        },
    )


@router.post("/projects/{project_id}/voiceover")
async def generate_marketing_voiceover(
    project_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """为项目脚本生成配音；供应商失败时不扣积分。"""
    project = await _owned_project(
        db,
        project_id,
        current_user.id,
        context,
    )
    brief = _parse_brief(project)
    if project.mode == "script" or brief.get("no_dialogue"):
        raise HTTPException(
            status_code=409,
            detail="专业分镜没有结构化旁白文本，不自动编造配音",
        )
    narration = " ".join(
        item
        for item in (
            str(brief.get("hook") or "").strip(),
            str(brief.get("script") or "").strip(),
            str(brief.get("cta") or "").strip(),
        )
        if item
    )
    if not narration:
        raise HTTPException(status_code=400, detail="当前项目没有可配音的脚本")
    credits_cost = max(3, math.ceil(len(narration) / 100))
    if current_user.credits < credits_cost:
        raise HTTPException(
            status_code=402,
            detail=f"积分不足，本次配音生成需要 {credits_cost} 积分",
        )
    try:
        audio, media_type = await synthesize_doubao_tts(narration)
    except DoubaoTTSNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    except DoubaoTTSRequestError as exc:
        raise HTTPException(status_code=502, detail=str(exc))
    await current_user.deduct_credits(
        db,
        credits_cost,
        feature="marketing_voiceover",
        reference_type="marketing_video_project",
        reference_id=str(project.id),
        description="营销视频 AI 配音",
    )
    return Response(
        content=audio,
        media_type=media_type,
        headers={
            "Content-Disposition": _attachment_disposition(
                _marketing_download_filename(project, "mp3")
            ),
            "X-Credits-Charged": str(credits_cost),
        },
    )
