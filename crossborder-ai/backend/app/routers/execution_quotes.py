"""统一执行报价 API。"""

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.user import User
from app.schemas.execution_quote import ExecutionQuoteCreate
from app.services.execution_quote_service import (
    ExecutionQuoteError,
    cancel_execution_quote,
    confirm_execution_quote,
    get_execution_quote,
    issue_execution_quote,
    serialize_execution_quote,
)


router = APIRouter(prefix="/execution-quotes", tags=["执行报价"])


def _quote_id(raw: str) -> UUID:
    try:
        return UUID(raw)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=404, detail="执行报价不存在") from exc


def _raise_quote_http(exc: ExecutionQuoteError) -> None:
    raise HTTPException(
        status_code=getattr(exc, "status_code", 400),
        detail=str(exc),
    ) from exc


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_execution_quote(
    payload: ExecutionQuoteCreate,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """创建一次性执行报价，不扣积分且不触发外部副作用。"""

    try:
        quote = await issue_execution_quote(
            db,
            user=current_user,
            workspace_id=context.workspace.id,
            capability=payload.capability,
            target_id=payload.target_id,
            parameters=payload.parameters,
            idempotency_key=payload.idempotency_key,
        )
        await db.commit()
        return serialize_execution_quote(quote)
    except ExecutionQuoteError as exc:
        await db.rollback()
        _raise_quote_http(exc)
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{quote_id}")
async def read_execution_quote(
    quote_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取当前用户在当前工作区的报价状态。"""

    try:
        quote = await get_execution_quote(
            db,
            quote_id=_quote_id(quote_id),
            user_id=current_user.id,
            workspace_id=context.workspace.id,
        )
        return serialize_execution_quote(quote)
    except ExecutionQuoteError as exc:
        _raise_quote_http(exc)


@router.post("/{quote_id}/confirm")
async def confirm_quote(
    quote_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """确认报价并记录确认人；执行阶段仍需再次校验并消费。"""

    try:
        quote = await confirm_execution_quote(
            db,
            quote_id=_quote_id(quote_id),
            user=current_user,
            workspace_id=context.workspace.id,
        )
        await db.commit()
        return serialize_execution_quote(quote)
    except ExecutionQuoteError as exc:
        await db.rollback()
        _raise_quote_http(exc)


@router.post("/{quote_id}/cancel")
async def cancel_quote(
    quote_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """取消尚未执行的报价。"""

    try:
        quote = await cancel_execution_quote(
            db,
            quote_id=_quote_id(quote_id),
            user_id=current_user.id,
            workspace_id=context.workspace.id,
        )
        await db.commit()
        return serialize_execution_quote(quote)
    except ExecutionQuoteError as exc:
        await db.rollback()
        _raise_quote_http(exc)
