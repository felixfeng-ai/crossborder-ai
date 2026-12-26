"""管理员报价审计与异常对账接口。"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import require_admin
from app.models.user import User
from app.services.admin_execution_quotes import (
    build_execution_quote_audit,
    get_execution_quote_audit_detail,
    refund_unlinked_credit_deduction,
)


router = APIRouter(prefix="/admin/execution-quotes", tags=["管理员报价审计"])


class UnlinkedChargeRefundRequest(BaseModel):
    """补偿历史无报价扣款时记录管理员说明。"""

    note: str = Field(default="", max_length=300)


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


@router.post("/unlinked-transactions/{transaction_id}/refund")
async def refund_unlinked_charge(
    transaction_id: str,
    payload: UnlinkedChargeRefundRequest,
    admin: User = Depends(require_admin),
    db: AsyncSession = Depends(get_db),
):
    """对无报价历史扣款执行幂等积分补偿并写入管理员审计。"""

    try:
        parsed_transaction_id = UUID(transaction_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="无效的积分流水 ID") from exc
    try:
        result = await refund_unlinked_credit_deduction(
            db,
            transaction_id=parsed_transaction_id,
            admin=admin,
            note=payload.note,
        )
        await db.commit()
        return result
    except LookupError as exc:
        await db.rollback()
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc
