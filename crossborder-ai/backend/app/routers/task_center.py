"""统一任务中心 API。"""

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.user import User
from app.schemas.task_center import TaskCenterResponse
from app.services.task_center import build_task_center


router = APIRouter(prefix="/task-center", tags=["Task Center"])


@router.get("", response_model=TaskCenterResponse)
async def list_task_center(
    source_type: str | None = Query(default=None),
    status: str | None = Query(default=None),
    product_id: str | None = Query(default=None),
    date_from: datetime | None = Query(default=None),
    date_to: datetime | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取当前工作区的统一任务视图。"""

    # 来源是固定枚举，拒绝任意字符串，避免把拼写错误误当成空任务列表。
    if source_type and source_type not in {
        "agent",
        "image",
        "video",
        "marketing_video",
        "batch",
        "listing",
        "compliance",
        "publication",
        "product_launch",
    }:
        raise HTTPException(status_code=400, detail="无效的任务来源")
    return await build_task_center(
        db,
        context=context,
        source_type=source_type,
        status=status,
        product_id=product_id,
        date_from=date_from,
        date_to=date_to,
        page=page,
        page_size=page_size,
    )


@router.post("/{source_type}/{source_id}/retry")
async def retry_task_center_item(
    source_type: str,
    source_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """只允许复用 Agent 和批量任务的安全重试入口。"""

    # 复用现有路由服务，保留其幂等键、积分预留和工作项回写逻辑。
    if source_type == "agent":
        from app.routers.agent import retry_agent_task

        return await retry_agent_task(
            source_id,
            current_user=current_user,
            context=context,
            db=db,
        )
    if source_type == "batch":
        from app.routers.batch import process_job

        return await process_job(
            source_id,
            current_user=current_user,
            context=context,
            db=db,
        )
    # 计费图片、视频和外部发布不能在任务中心绕过报价确认。
    raise HTTPException(
        status_code=409,
        detail="该任务需要在原工作台重新提交并确认报价，不能在任务中心直接重试",
    )
