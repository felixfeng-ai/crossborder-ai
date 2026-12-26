"""管理员报价审计与异常对账接口。"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import require_admin
from app.models.user import User
from app.services.admin_execution_quotes import (
    build_execution_quote_audit,
    get_execution_quote_audit_detail,
)


router = APIRouter(prefix="/admin/execution-quotes", tags=["管理员报价审计"])


@router.get("")
async def list_execution_quote_audits(
    days: int = Query(30, ge=1, le=180),
    status: str = "",
    capability: str = "",
    anomaly: str = "",
    user_id: str = "",
    limit: int = Query(100, ge=1, le=200),
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """返回报价汇总、异常队列和筛选后的报价列表。"""

    return await build_execution_quote_audit(
        db,
        days=days,
        status=status,
        capability=capability,
        anomaly=anomaly,
        user_id=user_id,
        limit=limit,
    )


@router.get("/{quote_id}")
async def read_execution_quote_audit(
    quote_id: str,
    _admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """返回单笔报价的脱敏快照、关联任务和积分流水。"""

    try:
        parsed_quote_id = UUID(quote_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="无效的报价 ID") from exc
    detail = await get_execution_quote_audit_detail(
        db,
        quote_id=parsed_quote_id,
    )
    if detail is None:
        raise HTTPException(status_code=404, detail="执行报价不存在")
    return detail
