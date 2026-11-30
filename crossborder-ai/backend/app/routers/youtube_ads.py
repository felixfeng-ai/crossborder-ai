"""YouTube 广告 OAuth、上传和 Google Ads 暂停草稿接口。"""

from __future__ import annotations

import json
import secrets
import uuid
from datetime import timedelta
from typing import Literal
from urllib.parse import urlencode

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.crypto import decrypt_value, encrypt_value
from app.core.security import create_access_token, decode_token_safe
from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.ad_launch import AdLaunchDraft
from app.models.marketing_video import MarketingVideoProject
from app.models.platform_connection import PlatformConnection
from app.models.user import User
from app.services.marketing_video_executor import _video_path
from app.services.workspace_scope import workspace_access_filter
from app.services.youtube_ads import (
    GOOGLE_OAUTH_SCOPES,
    YouTubeAdsError,
    build_demand_gen_operations,
    build_google_oauth_url,
    exchange_google_authorization_code,
    extract_google_ads_resource_ids,
    fetch_youtube_channel,
    json_credentials,
    list_accessible_google_ads_customers,
    mutate_google_ads,
    normalize_customer_id,
    refresh_google_access_token,
    revoke_google_token,
    token_credentials,
    token_needs_refresh,
    upload_youtube_video,
)


router = APIRouter(prefix="/ad-launches/youtube", tags=["YouTube 广告"])
OAUTH_STATE_TTL_MINUTES = 10


class YouTubeUploadRequest(BaseModel):
    draft_id: str
    description: str = Field(default="", max_length=5000)
    tags: list[str] = Field(default_factory=list, max_length=15)


class YouTubeDraftBuildRequest(BaseModel):
    draft_id: str
    mode: Literal["validate", "paused"] = "validate"


def _frontend_redirect(**params: str) -> RedirectResponse:
    base = (settings.APP_URL or "https://veyaship.com").rstrip("/")
    query = urlencode({key: value for key, value in params.items() if value})
    target = f"{base}/app/advertising"
    if query:
        target = f"{target}?{query}"
    return RedirectResponse(target, status_code=302)


async def _active_connection(
    db: AsyncSession,
    user_id,
) -> PlatformConnection | None:
    return (
        await db.execute(
            select(PlatformConnection)
            .where(
                PlatformConnection.user_id == user_id,
                PlatformConnection.platform == "youtube_ads",
                PlatformConnection.status == "active",
            )
            .order_by(PlatformConnection.updated_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


def _decrypt_credentials(connection: PlatformConnection) -> dict:
    try:
        credentials = json.loads(decrypt_value(connection.credentials))
    except (TypeError, ValueError, json.JSONDecodeError) as exc:
        raise YouTubeAdsError("YouTube 授权数据损坏，请重新连接") from exc
    if not credentials.get("access_token"):
        raise YouTubeAdsError("YouTube 授权缺少 Access Token，请重新连接")
    return credentials


def _configured_customer_id(connection: PlatformConnection) -> str:
    """优先使用显式配置，其次复用 OAuth 回调时缓存的账户 ID。"""

    configured = (settings.GOOGLE_ADS_CUSTOMER_ID or "").strip()
    if configured:
        return normalize_customer_id(configured)
    try:
        metadata = json.loads(connection.metadata_json or "{}")
    except (TypeError, ValueError, json.JSONDecodeError):
        metadata = {}
    customer_ids = metadata.get("customer_ids") or []
    if customer_ids:
        return normalize_customer_id(str(customer_ids[0]))
    return ""


def _draft_audience(draft: AdLaunchDraft) -> dict:
    """读取确认时的受众快照；损坏时给用户明确的重建提示。"""

    try:
        audience = json.loads(draft.audience_json or "{}")
    except (TypeError, ValueError, json.JSONDecodeError) as exc:
        raise YouTubeAdsError("投放受众数据损坏，请重新确认受众并保存草稿") from exc
    if not isinstance(audience, dict):
        raise YouTubeAdsError("投放受众数据格式异常，请重新确认受众并保存草稿")
    return audience


async def _valid_access_token(
    db: AsyncSession,
    connection: PlatformConnection,
) -> str:
    """返回可用 access token，必要时刷新并重新加密保存。"""

    credentials = _decrypt_credentials(connection)
    if token_needs_refresh(credentials):
        refresh_token = str(credentials.get("refresh_token") or "")
        if not refresh_token:
            connection.status = "needs_reconnect"
            await db.commit()
            raise YouTubeAdsError("YouTube 授权已过期，请重新连接")
        try:
            refreshed = await refresh_google_access_token(refresh_token)
        except YouTubeAdsError:
            connection.status = "needs_reconnect"
            await db.commit()
            raise
        credentials = token_credentials(
            refreshed,
            previous_refresh_token=refresh_token,
        )
        connection.credentials = encrypt_value(json_credentials(credentials))
        metadata = json.loads(connection.metadata_json or "{}")
        metadata["token_expires_at"] = credentials["expires_at"]
        connection.metadata_json = json.dumps(metadata, ensure_ascii=False)
        await db.flush()
    return str(credentials["access_token"])


async def _owned_draft(
    db: AsyncSession,
    draft_id: str,
    user: User,
    context: WorkspaceContext,
) -> AdLaunchDraft:
    record = (
        await db.execute(
            select(AdLaunchDraft).where(
                AdLaunchDraft.id == draft_id,
                AdLaunchDraft.user_id == user.id,
                workspace_access_filter(AdLaunchDraft, context),
            )
        )
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=404, detail="投放草稿不存在")
    if record.channel != "youtube":
        raise HTTPException(status_code=400, detail="该草稿不是 YouTube 投放")
    return record


@router.get("/authorize")
async def youtube_authorize(
    login_hint: str = "",
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
):
    """生成 Google OAuth 授权地址，state 绑定用户和工作区。"""

    state = create_access_token(
        subject=str(current_user.id),
        extra_claims={
            "type": "youtube_ads_oauth_state",
            "workspace_id": str(context.workspace.id),
            "nonce": secrets.token_urlsafe(16),
        },
        expires_delta=timedelta(minutes=OAUTH_STATE_TTL_MINUTES),
    )
    try:
        auth_url = build_google_oauth_url(state, login_hint=login_hint or None)
    except YouTubeAdsError as exc:
        raise HTTPException(status_code=400, detail=str(exc))
    return {
        "auth_url": auth_url,
        "expires_in": OAUTH_STATE_TTL_MINUTES * 60,
        "scopes": list(GOOGLE_OAUTH_SCOPES),
    }


@router.get("/callback")
async def youtube_callback(
    code: str = "",
    state: str = "",
    error: str = "",
    db: AsyncSession = Depends(get_db),
):
    """处理 Google OAuth 回调、频道读取、Token 加密保存和前端跳转。"""

    if error:
        return _frontend_redirect(youtube_error=error)
    payload = decode_token_safe(state)
    if not payload or payload.get("type") != "youtube_ads_oauth_state":
        return _frontend_redirect(youtube_error="invalid_state")
    if not code:
        return _frontend_redirect(youtube_error="missing_code")
    try:
        user_id = uuid.UUID(str(payload.get("sub") or ""))
    except (ValueError, TypeError):
        return _frontend_redirect(youtube_error="invalid_state")
    workspace_id = payload.get("workspace_id")
    user = (
        await db.execute(select(User).where(User.id == user_id))
    ).scalar_one_or_none()
    if user is None or not workspace_id:
        return _frontend_redirect(youtube_error="invalid_state")
    try:
        token_data = await exchange_google_authorization_code(code)
        credentials = token_credentials(token_data)
        channel = await fetch_youtube_channel(credentials["access_token"])
        try:
            customer_ids = await list_accessible_google_ads_customers(
                credentials["access_token"]
            )
        except YouTubeAdsError:
            customer_ids = []
    except YouTubeAdsError as exc:
        return _frontend_redirect(youtube_error=str(exc))
    existing = (
        await db.execute(
            select(PlatformConnection).where(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "youtube_ads",
                PlatformConnection.external_account_id == channel["id"],
            )
        )
    ).scalar_one_or_none()
    metadata = {
        "workspace_id": workspace_id,
        "channel_id": channel["id"],
        "channel_title": channel["title"],
        "scopes": credentials["scope"].split(),
        "token_expires_at": credentials["expires_at"],
        "customer_ids": customer_ids,
    }
    if existing is None:
        existing = PlatformConnection(
            user_id=user.id,
            platform="youtube_ads",
            account_name=channel["title"],
            external_account_id=channel["id"],
            credentials=encrypt_value(json_credentials(credentials)),
            status="active",
            metadata_json=json.dumps(metadata, ensure_ascii=False),
        )
        db.add(existing)
    else:
        existing.account_name = channel["title"]
        existing.credentials = encrypt_value(json_credentials(credentials))
        existing.status = "active"
        existing.metadata_json = json.dumps(metadata, ensure_ascii=False)
    await db.commit()
    return _frontend_redirect(youtube_connected="1")


@router.get("/connection")
async def youtube_connection(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """读取当前用户的 YouTube 连接状态，不返回任何 Token。"""

    connection = await _active_connection(db, current_user.id)
    if connection is None:
        return {
            "connected": False,
            "channel_id": None,
            "channel_title": None,
            "customer_ids": [],
        }
    metadata = json.loads(connection.metadata_json or "{}")
    return {
        "connected": True,
        "channel_id": connection.external_account_id,
        "channel_title": connection.account_name,
        "scopes": metadata.get("scopes", []),
        "customer_ids": metadata.get("customer_ids", []),
        "token_expires_at": metadata.get("token_expires_at"),
    }


@router.post("/disconnect")
async def youtube_disconnect(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """撤销 Google Token 并标记所有 YouTube 连接已断开。"""

    connections = (
        await db.execute(
            select(PlatformConnection).where(
                PlatformConnection.user_id == current_user.id,
                PlatformConnection.platform == "youtube_ads",
                PlatformConnection.status == "active",
            )
        )
    ).scalars().all()
    for connection in connections:
        try:
            credentials = _decrypt_credentials(connection)
            await revoke_google_token(
                str(credentials.get("refresh_token") or credentials["access_token"])
            )
        except YouTubeAdsError:
            pass
        connection.status = "revoked"
    await db.commit()
    return {"disconnected": len(connections)}


@router.post("/upload")
async def youtube_upload(
    payload: YouTubeUploadRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """把已完成营销成片上传为 YouTube unlisted 视频。"""

    draft = await _owned_draft(db, payload.draft_id, current_user, context)
    if draft.creative_video_project_id is None:
        raise HTTPException(status_code=400, detail="投放草稿尚未关联已完成视频")
    project = (
        await db.execute(
            select(MarketingVideoProject).where(
                MarketingVideoProject.id == draft.creative_video_project_id,
                MarketingVideoProject.user_id == current_user.id,
                workspace_access_filter(MarketingVideoProject, context),
            )
        )
    ).scalar_one_or_none()
    if project is None or project.status != "succeeded" or not project.final_storage_key:
        raise HTTPException(status_code=400, detail="营销成片尚未完成")
    connection = await _active_connection(db, current_user.id)
    if connection is None:
        raise HTTPException(status_code=400, detail="请先连接 YouTube")
    try:
        access_token = await _valid_access_token(db, connection)
        uploaded = await upload_youtube_video(
            access_token=access_token,
            file_path=_video_path(project.final_storage_key),
            title=draft.title or project.title,
            description=payload.description,
            tags=payload.tags,
            privacy_status="unlisted",
        )
    except YouTubeAdsError as exc:
        draft.error = str(exc)
        await db.commit()
        raise HTTPException(status_code=400, detail=str(exc))
    draft.external_creative_id = uploaded["video_id"]
    draft.external_url = uploaded["url"]
    draft.status = "video_uploaded"
    draft.error = None
    await db.commit()
    return {
        **uploaded,
        "draft_id": str(draft.id),
        "status": draft.status,
    }


@router.post("/build")
async def youtube_build(
    payload: YouTubeDraftBuildRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """验证或创建暂停的 Demand Gen 草稿；不存在启用广告路径。"""

    draft = await _owned_draft(db, payload.draft_id, current_user, context)
    video_id = (draft.external_creative_id or "").strip()
    if not video_id:
        raise HTTPException(status_code=400, detail="请先上传 YouTube 视频")
    connection = await _active_connection(db, current_user.id)
    if connection is None:
        raise HTTPException(status_code=400, detail="请先连接 YouTube")
    try:
        customer_id = _configured_customer_id(connection)
        # 已完成暂停草稿的请求直接复用原结果，避免用户重复点击产生第二套广告结构。
        if (
            payload.mode == "paused"
            and draft.status == "paused_ready"
            and draft.external_campaign_id
        ):
            return {
                "mode": payload.mode,
                "customer_id": customer_id,
                "campaign_id": draft.external_campaign_id,
                "live_publish_enabled": False,
                "status": draft.status,
                "campaign_paused": True,
                "operations_count": 0,
                "idempotent_replay": True,
                "response": {},
            }
        access_token = await _valid_access_token(db, connection)
        if not customer_id:
            customer_ids = await list_accessible_google_ads_customers(access_token)
            if not customer_ids:
                raise YouTubeAdsError("当前 Google 账号没有可访问的 Google Ads 账户")
            customer_id = customer_ids[0]
        operations = build_demand_gen_operations(
            customer_id=customer_id,
            title=draft.title,
            daily_budget=float(draft.daily_budget),
            duration_days=int(draft.duration_days),
            video_id=video_id,
            final_url=settings.GOOGLE_ADS_FINAL_URL or settings.APP_URL,
            business_name=settings.GOOGLE_ADS_BUSINESS_NAME,
            audience=_draft_audience(draft),
            language=draft.language,
        )
        response = await mutate_google_ads(
            access_token=access_token,
            customer_id=customer_id,
            operations=operations,
            validate_only=payload.mode == "validate",
        )
    except YouTubeAdsError as exc:
        draft.status = "build_failed"
        draft.error = str(exc)
        await db.commit()
        raise HTTPException(status_code=400, detail=str(exc))
    if payload.mode == "validate":
        draft.status = "validated"
    else:
        resource_ids = extract_google_ads_resource_ids(response)
        draft.external_campaign_id = resource_ids["campaign_id"] or None
        draft.external_ad_group_id = resource_ids["ad_group_id"] or None
        draft.status = "paused_ready"
    draft.error = None
    await db.commit()
    return {
        "mode": payload.mode,
        "customer_id": customer_id,
        "campaign_id": draft.external_campaign_id,
        "live_publish_enabled": False,
        "status": draft.status,
        "campaign_paused": True,
        "operations_count": len(operations),
        "idempotent_replay": False,
        "response": response,
    }
