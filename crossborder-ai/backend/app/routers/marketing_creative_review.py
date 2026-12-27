"""营销素材复盘 API。"""

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.marketing_analytics import MarketingDecisionRecommendation
from app.models.user import User
from app.services.marketing_creative_review import (
    accept_creative_review as accept_creative_review_service,
    generate_creative_reviews,
)
from app.services.marketing_decision_service import serialize_decision


router = APIRouter(
    prefix="/marketing/creative-reviews",
    tags=["营销素材复盘"],
)
MAX_REVIEW_DAYS = 366


class CreativeReviewRunRequest(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    from_date: date = Field(alias="from")
    to_date: date = Field(alias="to")


def _validate_period(from_date: date, to_date: date) -> None:
    if to_date < from_date:
        raise HTTPException(status_code=400, detail="结束日期不能早于开始日期")
    if (to_date - from_date).days + 1 > MAX_REVIEW_DAYS:
        raise HTTPException(status_code=400, detail="单次素材复盘不能超过 366 天")


@router.post("/run")
async def run_creative_reviews(
    payload: CreativeReviewRunRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """按日期范围重新计算素材复盘建议。"""

    _validate_period(payload.from_date, payload.to_date)
    return await generate_creative_reviews(
        db,
        current_user=current_user,
        context=context,
        from_date=payload.from_date,
        to_date=payload.to_date,
    )


@router.get("")
async def list_creative_reviews(
    from_date: date = Query(alias="from"),
    to_date: date = Query(alias="to"),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """列出指定周期的素材复盘建议。"""

    _validate_period(from_date, to_date)
    records = (
        await db.execute(
            select(MarketingDecisionRecommendation)
            .where(
                MarketingDecisionRecommendation.workspace_id
                == context.workspace.id,
                MarketingDecisionRecommendation.entity_type == "creative_asset",
                MarketingDecisionRecommendation.dedupe_key.like(
                    f"creative_review:{from_date.isoformat()}:"
                    f"{to_date.isoformat()}:%"
                ),
            )
            .order_by(
                MarketingDecisionRecommendation.status,
                desc(MarketingDecisionRecommendation.created_at),
            )
            .limit(100)
        )
    ).scalars().all()
    return {
        "total": len(records),
        "items": [serialize_decision(item) for item in records],
        "period": {"from": from_date.isoformat(), "to": to_date.isoformat()},
    }


@router.post("/{recommendation_id}/accept")
async def accept_creative_review(
    recommendation_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """接受建议并创建下一轮素材工作项，不自动扣费。"""

    try:
        from uuid import UUID

        parsed_id = UUID(recommendation_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="无效的建议 ID") from exc
    try:
        return await accept_creative_review_service(
            db,
            current_user=current_user,
            context=context,
            recommendation_id=parsed_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
