"""正式版本公告读取接口。"""

from fastapi import APIRouter, Depends, HTTPException

from app.dependencies import get_current_user
from app.models.user import User
from app.services.release_notes import (
    get_release,
    load_latest_release,
    load_releases,
)


router = APIRouter(prefix="/releases", tags=["版本公告"])


@router.get("")
async def list_releases(
    current_user: User = Depends(get_current_user),
):
    """列出当前正式版本摘要。"""

    items = [
        {
            "id": item["id"],
            "version": item["version"],
            "released_at": item["released_at"],
            "title": item["title"],
            "summary": item["summary"],
        }
        for item in load_releases()
    ]
    return {"items": items}


@router.get("/latest")
async def latest_release(
    current_user: User = Depends(get_current_user),
):
    """读取最新正式版本完整内容。"""

    release = load_latest_release()
    if release is None:
        raise HTTPException(status_code=404, detail="暂无正式版本公告")
    return release


@router.get("/{version}")
async def release_detail(
    version: str,
    current_user: User = Depends(get_current_user),
):
    """按版本号读取公告详情。"""

    release = get_release(version)
    if release is None:
        raise HTTPException(status_code=404, detail="版本公告不存在")
    return release
