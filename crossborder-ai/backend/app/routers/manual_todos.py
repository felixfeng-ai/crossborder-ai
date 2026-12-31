"""用户手动待办 API。"""

from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.rate_limit import RateLimit
from app.dependencies import (
    WorkspaceContext,
    get_current_workspace,
    require_workspace_role,
)
from app.schemas.manual_todos import (
    ManualTodoCreateRequest,
    ManualTodoListResponse,
    ManualTodoRescheduleRequest,
    ManualTodoScope,
    ManualTodoSummary,
    ManualTodoUpdateRequest,
    ManualTodoVersionRequest,
)
from app.services.manual_todo_analysis import analyze_manual_todo
from app.services.manual_todos import (
    ManualTodoNotFound,
    ManualTodoStateError,
    ManualTodoValidationError,
    ManualTodoVersionConflict,
    cancel_manual_todo,
    complete_manual_todo,
    create_manual_todo,
    get_owned_manual_todo,
    list_manual_todos,
    reopen_manual_todo,
    reschedule_manual_todo,
    serialize_manual_todo,
    update_manual_todo,
)
from app.services.workspace_time import get_workspace_timezone


router = APIRouter(prefix="/api/mobile/v1", tags=["Manual Todos"])


def _raise_manual_todo_error(exc: Exception) -> None:
    """把手动待办领域错误映射成稳定的 HTTP 响应。"""

    if isinstance(exc, ManualTodoNotFound):
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    if isinstance(exc, ManualTodoVersionConflict):
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if isinstance(exc, ManualTodoStateError):
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if isinstance(exc, ManualTodoValidationError):
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    raise exc


@router.get(
    "/workspaces/{workspace_id}/manual-todos",
    response_model=ManualTodoListResponse,
)
async def get_manual_todos(
    scope: ManualTodoScope = Query(default="today"),
    context: WorkspaceContext = Depends(get_current_workspace),
    db: AsyncSession = Depends(get_db),
):
    """按当前用户读取手动待办，不与同工作区其他成员混合。"""

    items, counts, timezone_name, business_date = await list_manual_todos(
        db,
        context=context,
        user_id=context.membership.user_id,
        scope=scope,
    )
    return ManualTodoListResponse(
        business_date=business_date.isoformat(),
        timezone=timezone_name,
        scope=scope,
        items=items,
        **counts,
    )


@router.post(
    "/workspaces/{workspace_id}/manual-todos",
    response_model=ManualTodoSummary,
    status_code=201,
)
async def create_manual_todo_api(
    payload: ManualTodoCreateRequest,
    idempotency_key: str = Header(..., alias="Idempotency-Key"),
    context: WorkspaceContext = Depends(
        require_workspace_role("owner", "admin", "operator")
    ),
    db: AsyncSession = Depends(get_db),
):
    """创建手动待办；Idempotency-Key 防止重复点击产生多条记录。"""

    if not idempotency_key.strip():
        raise HTTPException(status_code=400, detail="缺少幂等键")
    try:
        result = await create_manual_todo(
            db,
            context=context,
            user_id=context.membership.user_id,
            payload=payload,
            idempotency_key=idempotency_key,
        )
        await db.commit()
        return result
    except Exception as exc:
        await db.rollback()
        _raise_manual_todo_error(exc)


@router.patch(
    "/workspaces/{workspace_id}/manual-todos/{work_item_id}",
    response_model=ManualTodoSummary,
)
async def update_manual_todo_api(
    work_item_id: UUID,
    payload: ManualTodoUpdateRequest,
    context: WorkspaceContext = Depends(
        require_workspace_role("owner", "admin", "operator")
    ),
    db: AsyncSession = Depends(get_db),
):
    """修改待办标题、备注、日期、优先级或关联对象。"""

    try:
        result = await update_manual_todo(
            db,
            context=context,
            user_id=context.membership.user_id,
            work_item_id=work_item_id,
            payload=payload,
        )
        await db.commit()
        return result
    except Exception as exc:
        await db.rollback()
        _raise_manual_todo_error(exc)


@router.post(
    "/workspaces/{workspace_id}/manual-todos/{work_item_id}/complete",
    response_model=ManualTodoSummary,
)
async def complete_manual_todo_api(
    work_item_id: UUID,
    payload: ManualTodoVersionRequest,
    context: WorkspaceContext = Depends(
        require_workspace_role("owner", "admin", "operator")
    ),
    db: AsyncSession = Depends(get_db),
):
    """完成手动待办，不产生 Agent 动作和积分扣费。"""

    try:
        result = await complete_manual_todo(
            db,
            context=context,
            user_id=context.membership.user_id,
            work_item_id=work_item_id,
            expected_version=payload.expected_version,
        )
        await db.commit()
        return result
    except Exception as exc:
        await db.rollback()
        _raise_manual_todo_error(exc)


@router.post(
    "/workspaces/{workspace_id}/manual-todos/{work_item_id}/reopen",
    response_model=ManualTodoSummary,
)
async def reopen_manual_todo_api(
    work_item_id: UUID,
    payload: ManualTodoVersionRequest,
    context: WorkspaceContext = Depends(
        require_workspace_role("owner", "admin", "operator")
    ),
    db: AsyncSession = Depends(get_db),
):
    """重新打开已完成待办。"""

    try:
        result = await reopen_manual_todo(
            db,
            context=context,
            user_id=context.membership.user_id,
            work_item_id=work_item_id,
            expected_version=payload.expected_version,
        )
        await db.commit()
        return result
    except Exception as exc:
        await db.rollback()
        _raise_manual_todo_error(exc)


@router.post(
    "/workspaces/{workspace_id}/manual-todos/{work_item_id}/reschedule",
    response_model=ManualTodoSummary,
)
async def reschedule_manual_todo_api(
    work_item_id: UUID,
    payload: ManualTodoRescheduleRequest,
    context: WorkspaceContext = Depends(
        require_workspace_role("owner", "admin", "operator")
    ),
    db: AsyncSession = Depends(get_db),
):
    """把待办延期到新的工作区日期。"""

    try:
        result = await reschedule_manual_todo(
            db,
            context=context,
            user_id=context.membership.user_id,
            work_item_id=work_item_id,
            payload=payload,
        )
        await db.commit()
        return result
    except Exception as exc:
        await db.rollback()
        _raise_manual_todo_error(exc)


@router.delete(
    "/workspaces/{workspace_id}/manual-todos/{work_item_id}",
    status_code=204,
)
async def cancel_manual_todo_api(
    work_item_id: UUID,
    expected_version: int = Query(..., ge=1),
    context: WorkspaceContext = Depends(
        require_workspace_role("owner", "admin", "operator")
    ),
    db: AsyncSession = Depends(get_db),
):
    """软删除待办，保留操作审计。"""

    try:
        await cancel_manual_todo(
            db,
            context=context,
            user_id=context.membership.user_id,
            work_item_id=work_item_id,
            expected_version=expected_version,
        )
        await db.commit()
    except Exception as exc:
        await db.rollback()
        _raise_manual_todo_error(exc)
    return None


@router.post(
    "/workspaces/{workspace_id}/manual-todos/{work_item_id}/analyze",
    response_model=ManualTodoSummary,
)
async def analyze_manual_todo_api(
    work_item_id: UUID,
    context: WorkspaceContext = Depends(
        require_workspace_role("owner", "admin", "operator")
    ),
    _rate_limit: None = Depends(RateLimit("ai_generate")),
    db: AsyncSession = Depends(get_db),
):
    """异步式只读分析：返回更新后的待办，异常时也不会删除原记录。"""

    try:
        item = await get_owned_manual_todo(
            db,
            context=context,
            user_id=context.membership.user_id,
            work_item_id=work_item_id,
        )
        timezone_name = await get_workspace_timezone(db, context.workspace)
        await analyze_manual_todo(
            db,
            context=context,
            item=item,
            timezone_name=timezone_name,
        )
        await db.commit()
        await db.refresh(item)
        return serialize_manual_todo(item, timezone_name=timezone_name)
    except Exception as exc:
        await db.rollback()
        _raise_manual_todo_error(exc)
