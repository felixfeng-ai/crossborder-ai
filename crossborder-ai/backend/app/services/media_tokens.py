"""私有媒体短时签名令牌。

浏览器和原生图片组件无法稳定携带 Authorization 头，因此媒体文件使用
绑定资源、用户和工作区的短时 JWT 查询参数；数据库主键不再承担访问控制。
"""

from datetime import datetime, timezone
from urllib.parse import urlencode

from jose import jwt

from app.core.config import settings
from app.core.security import decode_token_safe


MEDIA_ACCESS_BUCKET_MINUTES = 15


def _utc_now() -> datetime:
    """集中获取当前 UTC 时间，便于测试固定时间桶行为。"""

    return datetime.now(timezone.utc)


def media_token_expires_at(now: datetime | None = None) -> datetime:
    """返回当前十五分钟桶的过期时刻，保证桶内签名地址稳定。"""

    current = now or _utc_now()
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    bucket_seconds = MEDIA_ACCESS_BUCKET_MINUTES * 60
    now_seconds = int(current.timestamp())
    # 当前桶结束后再多保留一个完整桶，使有效期保持在 15～30 分钟。
    expires_seconds = (
        now_seconds // bucket_seconds + 2
    ) * bucket_seconds
    return datetime.fromtimestamp(expires_seconds, tz=timezone.utc)


def sign_media_path(
    path: str,
    *,
    resource_type: str,
    resource_id,
    user_id,
    workspace_id,
) -> str:
    """为单个媒体资源生成时间桶内稳定、可过期访问的 URL。"""

    payload = {
        "sub": str(user_id),
        "exp": media_token_expires_at(),
        # 不写 iat：同一时间桶内同资源必须得到完全相同的 URL，浏览器才能复用缓存。
        "type": "media_access",
        "resource_type": resource_type,
        "resource_id": str(resource_id),
        "workspace_id": str(workspace_id or ""),
    }
    token = jwt.encode(
        payload,
        settings.JWT_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )
    return f"{path}?{urlencode({'token': token})}"


def media_token_matches(
    token: str | None,
    *,
    resource_type: str,
    resource_id,
    user_id,
    workspace_id,
) -> bool:
    """校验媒体令牌的资源、用户和工作区归属。"""

    if not token:
        return False
    payload = decode_token_safe(token)
    if not payload or payload.get("type") != "media_access":
        return False
    return (
        str(payload.get("sub") or "") == str(user_id or "")
        and str(payload.get("resource_type") or "") == resource_type
        and str(payload.get("resource_id") or "") == str(resource_id)
        and str(payload.get("workspace_id") or "")
        == str(workspace_id or "")
    )
