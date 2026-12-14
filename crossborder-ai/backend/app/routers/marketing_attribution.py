"""公开营销点击归因入口。"""

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.services.marketing_attribution_service import (
    AttributionLinkError,
    record_tracking_click,
)


router = APIRouter(prefix="/marketing/attribution", tags=["营销归因"])


@router.get("/click/{click_id}", status_code=302)
async def marketing_click_redirect(
    click_id: str,
    db: AsyncSession = Depends(get_db),
):
    """记录第一方点击后跳转卖家落地页，不暴露任何工作区私有数据。"""

    try:
        _touch, target = await record_tracking_click(db, click_id=click_id)
    except AttributionLinkError as exc:
        message = str(exc)
        raise HTTPException(
            status_code=410 if "过期" in message else 404,
            detail=message,
        ) from exc
    return RedirectResponse(target, status_code=302)
