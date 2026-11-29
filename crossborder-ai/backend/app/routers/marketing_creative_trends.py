"""营销活动 Facebook 公共内容创意趋势 API。"""

import json
import uuid
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.access_control import check_feature_access
from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.marketing_creative_trend import MarketingCreativeTrendAnalysis
from app.models.product import Product
from app.models.user import User
from app.routers.marketing_campaigns import get_owned_campaign
from app.services.marketing_creative_trends import (
    CreativeTrendAuthorizationError,
    CreativeTrendNotConfigured,
    CreativeTrendRequestError,
    build_runtime_creative_trend_service,
    persist_creative_trend_analysis,
)
from app.services.workspace_scope import workspace_access_filter


router = APIRouter(prefix="/marketing-campaigns", tags=["营销 Agent"])
preview_router = APIRouter(prefix="/creative-trends", tags=["营销 Agent"])


class AnalyzeCreativeTrendsRequest(BaseModel):
    """一次公开内容分析的可控输入。"""

    keyword: str = Field("", max_length=160)
    window_days: int = Field(14, ge=1, le=30)
    max_posts: int = Field(20, ge=1, le=30)
    comments_per_post: int = Field(10, ge=0, le=20)


class PreviewCreativeTrendsRequest(BaseModel):
    """视频工作台直接分析输入，不依赖营销活动。"""

    keyword: str = Field(..., min_length=2, max_length=160)
    market: str = Field("US", min_length=2, max_length=20)
    language: str = Field("en", min_length=2, max_length=20)
    window_days: int = Field(14, ge=1, le=30)


def _parse_dict(raw: str | None) -> dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
        return parsed if isinstance(parsed, dict) else {}
    except (json.JSONDecodeError, TypeError):
        return {}


def serialize_creative_trend(
    analysis: MarketingCreativeTrendAnalysis,
    *,
    include_result: bool = True,
) -> dict[str, Any]:
    """输出活动快照；列表接口可省略较大的完整结果。"""

    payload = {
        "id": str(analysis.id),
        "campaign_id": str(analysis.campaign_id),
        "keyword": analysis.keyword,
        "market": analysis.market,
        "language": analysis.language,
        "platform": analysis.platform,
        "window": {
            "start": analysis.window_start.isoformat(),
            "end": analysis.window_end.isoformat(),
        },
        "status": analysis.status,
        "source_provider": analysis.source_provider,
        "source_count": analysis.source_count,
        "request": _parse_dict(analysis.request_json),
        "created_at": str(analysis.created_at),
    }
    if include_result:
        payload["result"] = _parse_dict(analysis.result_json)
    return payload


async def _owned_analysis(
    db: AsyncSession,
    *,
    campaign_id: uuid.UUID,
    analysis_id: uuid.UUID,
    user_id,
    context: WorkspaceContext,
) -> MarketingCreativeTrendAnalysis | None:
    return (
        await db.execute(
            select(MarketingCreativeTrendAnalysis).where(
                MarketingCreativeTrendAnalysis.id == analysis_id,
                MarketingCreativeTrendAnalysis.campaign_id == campaign_id,
                MarketingCreativeTrendAnalysis.user_id == user_id,
                workspace_access_filter(MarketingCreativeTrendAnalysis, context),
            )
        )
    ).scalar_one_or_none()


@router.post(
    "/{campaign_id}/creative-trends/analyze",
    status_code=201,
)
async def analyze_creative_trends(
    campaign_id: str,
    payload: AnalyzeCreativeTrendsRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """抓取 Facebook 公开内容并保存当前活动的趋势快照。"""

    campaign = await get_owned_campaign(
        db,
        current_user.id,
        campaign_id,
        context,
    )
    if campaign is None:
        raise HTTPException(status_code=404, detail="营销活动不存在")
    if not check_feature_access(current_user, "agent"):
        raise HTTPException(
            status_code=403,
            detail="创意趋势分析仅限 Standard 及以上套餐使用",
        )
    product = (
        await db.get(Product, campaign.product_id)
        if campaign.product_id
        else None
    )
    keyword = payload.keyword.strip() or (
        (product.title or "").strip() if product is not None else ""
    )
    if len(keyword) < 2:
        raise HTTPException(
            status_code=400,
            detail="营销活动缺少可搜索的商品标题或关键词",
        )

    service = build_runtime_creative_trend_service()
    try:
        result = await service.analyze(
            keyword=keyword,
            market=campaign.market,
            language=campaign.language,
            window_days=payload.window_days,
            max_posts=payload.max_posts,
            comments_per_post=payload.comments_per_post,
        )
    except CreativeTrendNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except CreativeTrendAuthorizationError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except CreativeTrendRequestError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc

    analysis = await persist_creative_trend_analysis(
        db,
        user_id=current_user.id,
        workspace_id=campaign.workspace_id,
        campaign_id=campaign.id,
        keyword=keyword,
        market=campaign.market,
        language=campaign.language,
        result=result,
        request_params={
            "keyword": keyword,
            "window_days": payload.window_days,
            "max_posts": payload.max_posts,
            "comments_per_post": payload.comments_per_post,
        },
    )
    return serialize_creative_trend(analysis)


@router.get("/{campaign_id}/creative-trends")
async def list_creative_trends(
    campaign_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """按活动倒序列出趋势快照，不返回完整的大结果。"""

    campaign = await get_owned_campaign(
        db,
        current_user.id,
        campaign_id,
        context,
    )
    if campaign is None:
        raise HTTPException(status_code=404, detail="营销活动不存在")
    rows = (
        await db.execute(
            select(MarketingCreativeTrendAnalysis)
            .where(
                MarketingCreativeTrendAnalysis.campaign_id == campaign.id,
                MarketingCreativeTrendAnalysis.user_id == current_user.id,
                workspace_access_filter(
                    MarketingCreativeTrendAnalysis,
                    context,
                ),
            )
            .order_by(desc(MarketingCreativeTrendAnalysis.created_at))
            .limit(20)
        )
    ).scalars().all()
    return {
        "total": len(rows),
        "items": [
            serialize_creative_trend(row, include_result=False)
            for row in rows
        ],
    }


@router.get("/{campaign_id}/creative-trends/{analysis_id}")
async def get_creative_trend(
    campaign_id: str,
    analysis_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取当前活动下的一次完整趋势快照。"""

    campaign = await get_owned_campaign(
        db,
        current_user.id,
        campaign_id,
        context,
    )
    if campaign is None:
        raise HTTPException(status_code=404, detail="营销活动不存在")
    try:
        parsed_analysis_id = uuid.UUID(analysis_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="趋势分析不存在") from exc
    analysis = await _owned_analysis(
        db,
        campaign_id=campaign.id,
        analysis_id=parsed_analysis_id,
        user_id=current_user.id,
        context=context,
    )
    if analysis is None:
        raise HTTPException(status_code=404, detail="趋势分析不存在")
    return serialize_creative_trend(analysis)


@preview_router.post("/analyze")
async def preview_creative_trends(
    payload: PreviewCreativeTrendsRequest,
    current_user: User = Depends(get_current_user),
):
    """视频工作台直接生成趋势结果，不写活动快照。"""

    if not check_feature_access(current_user, "agent"):
        raise HTTPException(
            status_code=403,
            detail="创意趋势分析仅限 Standard 及以上套餐使用",
        )
    keyword = payload.keyword.strip()
    service = build_runtime_creative_trend_service()
    try:
        result = await service.analyze(
            keyword=keyword,
            market=payload.market.strip().upper(),
            language=payload.language.strip(),
            window_days=payload.window_days,
            max_posts=20,
            comments_per_post=10,
        )
    except CreativeTrendNotConfigured as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except CreativeTrendAuthorizationError as exc:
        raise HTTPException(status_code=403, detail=str(exc)) from exc
    except CreativeTrendRequestError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc
    return {
        "keyword": keyword,
        "market": payload.market.strip().upper(),
        "language": payload.language.strip(),
        "result": result,
    }
