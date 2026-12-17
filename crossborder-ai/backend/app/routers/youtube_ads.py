"""YouTube 广告 OAuth、上传和 Google Ads 暂停草稿接口。"""

from __future__ import annotations

import json
import secrets
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import Literal
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import case, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.crypto import decrypt_value, encrypt_value
from app.core.security import create_access_token, decode_token_safe
from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.ad_launch import AdLaunchDraft
from app.models.marketing_video import MarketingVideoProject
from app.models.marketing_analytics import MarketingReportingSettings
from app.models.marketing_profit import MarketingFxRate
from app.models.market_validation import MarketValidationExperiment
from app.models.platform_connection import PlatformConnection
from app.models.user import User
from app.services.marketing_video_executor import _video_path
from app.services.market_validation_delivery import (
    ValidationDeliveryError,
    validate_validation_budget_proposal,
)
from app.services.workspace_scope import workspace_access_filter
from app.services.youtube_ads import (
    GOOGLE_OAUTH_SCOPES,
    YouTubeAdsError,
    build_demand_gen_operations,
    build_google_oauth_url,
    exchange_google_authorization_code,
    extract_google_ads_resource_ids,
    fetch_google_ads_customer_details,
    fetch_youtube_channels,
    json_credentials,
    list_accessible_google_ads_customers,
    mutate_google_ads,
    normalize_customer_id,
    refresh_google_access_token,
    resolve_connection_selection,
    revoke_google_token,
    token_credentials,
    token_needs_refresh,
    upload_youtube_video,
)
from app.services.youtube_ads_reporting import (
    fetch_google_ads_daily_metrics,
    upsert_youtube_ad_metric_rows,
)
from app.services.marketing_attribution_service import create_tracking_link


router = APIRouter(prefix="/ad-launches/youtube", tags=["YouTube 广告"])
OAUTH_STATE_TTL_MINUTES = 10


class YouTubeUploadRequest(BaseModel):
    draft_id: str
    description: str = Field(default="", max_length=5000)
    tags: list[str] = Field(default_factory=list, max_length=15)


class YouTubeDraftBuildRequest(BaseModel):
    draft_id: str
    mode: Literal["validate", "paused"] = "validate"


class YouTubeMetricSyncRequest(BaseModel):
    start_date: date
    end_date: date
    currency: str = Field(default="USD", min_length=3, max_length=10)


class YouTubeConnectionSelectRequest(BaseModel):
    channel_id: str = Field(min_length=1, max_length=255)
    customer_id: str

    @field_validator("channel_id")
    @classmethod
    def normalize_channel_id(cls, value: str) -> str:
        channel_id = value.strip()
        if not channel_id:
            raise ValueError("请选择 YouTube 频道")
        return channel_id

    @field_validator("customer_id")
    @classmethod
    def normalize_customer(cls, value: str) -> str:
        return normalize_customer_id(value)


def _safe_return_to(value: str) -> str:
    """只允许站内投放页返回路径，避免 OAuth 回调开放跳转。"""

    candidate = str(value or "").strip()
    if (
        not candidate.startswith("/app/")
        or candidate.startswith("//")
        or urlsplit(candidate).scheme
        or urlsplit(candidate).netloc
    ):
        return "/app/advertising"
    return candidate


def _frontend_redirect(return_to: str = "", **params: str) -> RedirectResponse:
    base = (settings.APP_URL or "https://veyaship.com").rstrip("/")
    safe_return_to = _safe_return_to(return_to)
    parsed = urlsplit(safe_return_to)
    query = dict(parse_qsl(parsed.query, keep_blank_values=True))
    query.update({key: value for key, value in params.items() if value})
    target_path = urlunsplit(("", "", parsed.path, urlencode(query), ""))
    return RedirectResponse(f"{base}{target_path}", status_code=302)


async def _latest_connection(
    db: AsyncSession,
    user_id,
) -> PlatformConnection | None:
    """读取最近一次 Google 连接，包括等待用户选择的状态。"""

    return (
        await db.execute(
            select(PlatformConnection)
            .where(
                PlatformConnection.user_id == user_id,
                PlatformConnection.platform == "youtube_ads",
                PlatformConnection.status.not_in({"revoked", "superseded"}),
            )
            .order_by(
                case(
                    (PlatformConnection.status == "pending_selection", 0),
                    (PlatformConnection.status == "needs_ads_account", 1),
                    (PlatformConnection.status == "active", 2),
                    else_=3,
                ),
                PlatformConnection.updated_at.desc(),
            )
            .limit(1)
        )
    ).scalar_one_or_none()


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


async def _supersede_other_connections(
    db: AsyncSession,
    *,
    user_id,
    keep_id,
) -> None:
    """同一用户只保留一个当前 Google 连接，旧连接保留记录但不再生效。"""

    records = (
        await db.execute(
            select(PlatformConnection).where(
                PlatformConnection.user_id == user_id,
                PlatformConnection.platform == "youtube_ads",
                PlatformConnection.id != keep_id,
                PlatformConnection.status.not_in({"revoked", "superseded"}),
            )
        )
    ).scalars().all()
    for record in records:
        record.status = "superseded"


def _decrypt_credentials(connection: PlatformConnection) -> dict:
    try:
        credentials = json.loads(decrypt_value(connection.credentials))
    except (TypeError, ValueError, json.JSONDecodeError) as exc:
        raise YouTubeAdsError("YouTube 授权数据损坏，请重新连接") from exc
    if not credentials.get("access_token"):
        raise YouTubeAdsError("YouTube 授权缺少 Access Token，请重新连接")
    return credentials


def _configured_customer_id(connection: PlatformConnection) -> str:
    """优先使用用户选中的账户，其次使用显式配置和候选账户。"""

    try:
        metadata = json.loads(connection.metadata_json or "{}")
    except (TypeError, ValueError, json.JSONDecodeError):
        metadata = {}
    selected = str(metadata.get("selected_customer_id") or "").strip()
    if selected:
        return normalize_customer_id(selected)
    configured = (settings.GOOGLE_ADS_CUSTOMER_ID or "").strip()
    if configured:
        return normalize_customer_id(configured)
    customer_ids = metadata.get("customer_ids") or []
    if customer_ids:
        return normalize_customer_id(str(customer_ids[0]))
    return ""


def _selected_account_currency(
    connection: PlatformConnection,
    fallback: str = "USD",
) -> str:
    """读取当前 Google Ads 账户币种，避免混用其他账户设置。"""

    try:
        metadata = json.loads(connection.metadata_json or "{}")
    except (TypeError, ValueError, json.JSONDecodeError):
        metadata = {}
    selected = str(metadata.get("selected_customer_id") or "")
    for item in metadata.get("ads_accounts") or []:
        if str(item.get("id") or "") == selected:
            return str(item.get("currency_code") or fallback).upper()
    return fallback.upper()


def _connection_payload(connection: PlatformConnection | None) -> dict:
    """序列化连接状态和候选资源，永不返回 Token。"""

    if connection is None:
        return {
            "connected": False,
            "status": "not_connected",
            "access_state": "not_connected",
            "channel_id": None,
            "channel_title": None,
            "channels": [],
            "customer_ids": [],
            "selected_channel_id": None,
            "selected_customer_id": None,
            "ads_account_error": None,
        }
    try:
        metadata = json.loads(connection.metadata_json or "{}")
    except (TypeError, ValueError, json.JSONDecodeError):
        metadata = {}
    stored_status = connection.status
    status = "connected" if stored_status == "active" else stored_status
    access_state = status
    customer_ids = metadata.get("customer_ids") or []
    selected_customer_id = metadata.get("selected_customer_id")
    if not selected_customer_id and stored_status == "active" and customer_ids:
        selected_customer_id = customer_ids[0]
    selected_channel_id = metadata.get("selected_channel_id")
    if not selected_channel_id and stored_status == "active":
        selected_channel_id = connection.external_account_id
    channels = metadata.get("channels") or []
    if not channels and stored_status == "active":
        channels = [
            {
                "id": connection.external_account_id,
                "title": connection.account_name,
            }
        ]
    ads_accounts = metadata.get("ads_accounts") or []
    if not ads_accounts and customer_ids:
        ads_accounts = [
            {
                "id": customer_id,
                "name": f"Google Ads {customer_id}",
                "currency_code": "",
                "time_zone": "",
                "manager": False,
                "status": "",
            }
            for customer_id in customer_ids
        ]
    return {
        "connected": stored_status == "active",
        "status": status,
        "access_state": access_state,
        "channel_id": selected_channel_id if stored_status == "active" else None,
        "channel_title": connection.account_name if stored_status == "active" else None,
        "channels": channels,
        "customer_ids": customer_ids,
        "ads_accounts": ads_accounts,
        "selected_channel_id": selected_channel_id,
        "selected_customer_id": selected_customer_id,
        "scopes": metadata.get("scopes", []),
        "token_expires_at": metadata.get("token_expires_at"),
        "ads_account_error": metadata.get("ads_account_error"),
    }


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
    try:
        draft_uuid = uuid.UUID(str(draft_id))
    except (TypeError, ValueError) as exc:
        raise HTTPException(status_code=404, detail="投放草稿不存在") from exc
    record = (
        await db.execute(
            select(AdLaunchDraft).where(
                AdLaunchDraft.id == draft_uuid,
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
    return_to: str = "",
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
            "return_to": _safe_return_to(return_to),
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

    payload = decode_token_safe(state)
    return_to = (
        _safe_return_to(str(payload.get("return_to") or ""))
        if payload and payload.get("type") == "youtube_ads_oauth_state"
        else "/app/advertising"
    )
    if error:
        return _frontend_redirect(return_to, youtube_error=error)
    if not payload or payload.get("type") != "youtube_ads_oauth_state":
        return _frontend_redirect(return_to, youtube_error="invalid_state")
    if not code:
        return _frontend_redirect(return_to, youtube_error="missing_code")
    try:
        user_id = uuid.UUID(str(payload.get("sub") or ""))
    except (ValueError, TypeError):
        return _frontend_redirect(return_to, youtube_error="invalid_state")
    workspace_id = payload.get("workspace_id")
    user = (
        await db.execute(select(User).where(User.id == user_id))
    ).scalar_one_or_none()
    if user is None or not workspace_id:
        return _frontend_redirect(return_to, youtube_error="invalid_state")
    try:
        token_data = await exchange_google_authorization_code(code)
        credentials = token_credentials(token_data)
        channels = await fetch_youtube_channels(credentials["access_token"])
        ads_account_error = ""
        try:
            customer_ids = await list_accessible_google_ads_customers(
                credentials["access_token"]
            )
        except YouTubeAdsError as exc:
            customer_ids = []
            ads_account_error = str(exc)
    except YouTubeAdsError as exc:
        return _frontend_redirect(return_to, youtube_error=str(exc))
    try:
        customer_ids = list(
            dict.fromkeys(normalize_customer_id(item) for item in customer_ids)
        )
        ads_accounts = await fetch_google_ads_customer_details(
            credentials["access_token"],
            customer_ids,
        )
        selection = resolve_connection_selection(
            channels=channels,
            customer_ids=customer_ids,
        )
    except YouTubeAdsError as exc:
        return _frontend_redirect(return_to, youtube_error=str(exc))

    selected_channel_id = selection["selected_channel_id"]
    selected_channel = next(
        (item for item in channels if item["id"] == selected_channel_id),
        None,
    )
    existing = await _latest_connection(db, user.id)
    if selected_channel_id:
        channel_connection = (
            await db.execute(
                select(PlatformConnection).where(
                    PlatformConnection.user_id == user.id,
                    PlatformConnection.platform == "youtube_ads",
                    PlatformConnection.external_account_id == selected_channel_id,
                )
            )
        ).scalar_one_or_none()
        if channel_connection is not None:
            existing = channel_connection
    metadata = {
        "workspace_id": workspace_id,
        "channels": channels,
        "selected_channel_id": selected_channel_id,
        "selected_customer_id": selection["selected_customer_id"],
        "scopes": credentials["scope"].split(),
        "token_expires_at": credentials["expires_at"],
        "customer_ids": customer_ids,
        "ads_accounts": ads_accounts,
        "ads_account_error": ads_account_error,
    }
    connection_status = selection["status"]
    external_account_id = (
        selected_channel_id
        if connection_status == "active" and selected_channel_id
        else f"pending-{user.id}"
    )
    account_name = (
        selected_channel["title"]
        if selected_channel
        else "Google 授权待确认"
    )
    if existing is None:
        existing = PlatformConnection(
            user_id=user.id,
            platform="youtube_ads",
            account_name=account_name,
            external_account_id=external_account_id,
            credentials=encrypt_value(json_credentials(credentials)),
            status=connection_status,
            metadata_json=json.dumps(metadata, ensure_ascii=False),
        )
        db.add(existing)
    else:
        existing.account_name = account_name
        existing.external_account_id = external_account_id
        existing.credentials = encrypt_value(json_credentials(credentials))
        existing.status = connection_status
        existing.metadata_json = json.dumps(metadata, ensure_ascii=False)
    await db.flush()
    await _supersede_other_connections(
        db,
        user_id=user.id,
        keep_id=existing.id,
    )
    await db.commit()
    if connection_status == "pending_selection":
        return _frontend_redirect(return_to, youtube_selection="required")
    if connection_status == "needs_ads_account":
        return _frontend_redirect(return_to, youtube_ads_account="missing")
    return _frontend_redirect(return_to, youtube_connected="1")


@router.get("/connection")
async def youtube_connection(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """读取当前用户的 YouTube 连接状态，不返回任何 Token。"""

    connection = await _latest_connection(db, current_user.id)
    return _connection_payload(connection)


@router.post("/refresh")
async def youtube_refresh_connection(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """使用已保存 Token 重新发现频道和广告账户，不触发新的授权弹窗。"""

    connection = await _latest_connection(db, current_user.id)
    if connection is None:
        raise HTTPException(status_code=400, detail="请先连接 Google 账号")
    try:
        metadata = json.loads(connection.metadata_json or "{}")
    except (TypeError, ValueError, json.JSONDecodeError):
        metadata = {}
    try:
        access_token = await _valid_access_token(db, connection)
        channels = await fetch_youtube_channels(access_token)
        customer_ids = list(
            dict.fromkeys(
                normalize_customer_id(item)
                for item in await list_accessible_google_ads_customers(access_token)
            )
        )
        ads_accounts = await fetch_google_ads_customer_details(
            access_token,
            customer_ids,
        )
        selection = resolve_connection_selection(
            channels=channels,
            customer_ids=customer_ids,
            preferred_channel_id=str(metadata.get("selected_channel_id") or ""),
            preferred_customer_id=str(metadata.get("selected_customer_id") or ""),
        )
    except YouTubeAdsError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    selected_channel_id = selection["selected_channel_id"]
    selected_channel = next(
        (item for item in channels if item["id"] == selected_channel_id),
        None,
    )
    metadata.update(
        {
            "channels": channels,
            "customer_ids": customer_ids,
            "ads_accounts": ads_accounts,
            "selected_channel_id": selected_channel_id,
            "selected_customer_id": selection["selected_customer_id"],
            "ads_account_error": "",
        }
    )
    connection.status = selection["status"]
    connection.external_account_id = (
        selected_channel_id
        if selection["status"] == "active" and selected_channel_id
        else f"pending-{current_user.id}"
    )
    connection.account_name = (
        selected_channel["title"]
        if selected_channel
        else "Google 授权待确认"
    )
    connection.metadata_json = json.dumps(metadata, ensure_ascii=False)
    await _supersede_other_connections(
        db,
        user_id=current_user.id,
        keep_id=connection.id,
    )
    await db.commit()
    return _connection_payload(connection)


@router.post("/select")
async def youtube_select_connection(
    payload: YouTubeConnectionSelectRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """保存用户明确选择的频道与 Google Ads 账户。"""

    connection = await _latest_connection(db, current_user.id)
    if connection is None:
        raise HTTPException(status_code=400, detail="请先完成 Google 授权")
    if connection.status != "pending_selection":
        raise HTTPException(status_code=409, detail="当前连接不需要重新选择账户")
    try:
        metadata = json.loads(connection.metadata_json or "{}")
    except (TypeError, ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=400, detail="Google 授权候选数据损坏，请重新连接") from exc
    channels = metadata.get("channels") or []
    customer_ids = metadata.get("customer_ids") or []
    channel = next(
        (item for item in channels if str(item.get("id")) == payload.channel_id),
        None,
    )
    if channel is None:
        raise HTTPException(status_code=400, detail="所选 YouTube 频道不在本次授权结果中")
    if payload.customer_id not in customer_ids:
        raise HTTPException(status_code=400, detail="所选 Google Ads 账户不在本次授权结果中")
    try:
        selection = resolve_connection_selection(
            channels=channels,
            customer_ids=customer_ids,
            preferred_channel_id=payload.channel_id,
            preferred_customer_id=payload.customer_id,
        )
    except YouTubeAdsError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if selection["status"] != "active":
        raise HTTPException(status_code=400, detail="频道或 Google Ads 账户选择不完整")
    metadata["selected_channel_id"] = selection["selected_channel_id"]
    metadata["selected_customer_id"] = selection["selected_customer_id"]
    connection.external_account_id = selection["selected_channel_id"]
    connection.account_name = str(channel.get("title") or "YouTube Channel")
    connection.status = "active"
    connection.metadata_json = json.dumps(metadata, ensure_ascii=False)
    await _supersede_other_connections(
        db,
        user_id=current_user.id,
        keep_id=connection.id,
    )
    await db.commit()
    return _connection_payload(connection)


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
                PlatformConnection.status.not_in({"revoked", "superseded"}),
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
    destination_url = settings.GOOGLE_ADS_FINAL_URL or settings.APP_URL
    if draft.marketing_campaign_id is not None:
        experiment = (
            await db.execute(
                select(MarketValidationExperiment).where(
                    MarketValidationExperiment.workspace_id
                    == context.workspace.id,
                    MarketValidationExperiment.campaign_id
                    == draft.marketing_campaign_id,
                )
            )
        ).scalars().first()
        if experiment is not None:
            try:
                delivery = await validate_validation_budget_proposal(
                    db,
                    experiment,
                    proposed_total=(
                        Decimal(str(draft.daily_budget))
                        * int(draft.duration_days or 0)
                    ),
                    exclude_draft_id=draft.id,
                )
            except ValidationDeliveryError as exc:
                draft.status = "build_failed"
                draft.error = str(exc)
                await db.commit()
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            destination_url = (
                f"{settings.APP_URL.rstrip('/')}{delivery['public_path']}"
            )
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
        attribution = (
            await db.execute(
                select(MarketingReportingSettings).where(
                    MarketingReportingSettings.workspace_id
                    == context.workspace.id
                )
            )
        ).scalar_one_or_none()
        tracking = await create_tracking_link(
            db,
            user=current_user,
            workspace_id=context.workspace.id,
            launch=draft,
            destination_url=destination_url,
            attribution_window_days=(
                attribution.attribution_window_days if attribution else 7
            ),
        )
        operations = build_demand_gen_operations(
            customer_id=customer_id,
            title=draft.title,
            daily_budget=float(draft.daily_budget),
            duration_days=int(draft.duration_days),
            video_id=video_id,
            final_url=tracking["tracking_url"],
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
        draft.provider_status = "PAUSED"
        draft.status_synced_at = datetime.now(timezone.utc)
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


@router.post("/sync-metrics")
async def youtube_sync_metrics(
    payload: YouTubeMetricSyncRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """拉取 Google Ads 日级报表并幂等写入利润闭环事实。"""

    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="结束日期不能早于开始日期")
    if (payload.end_date - payload.start_date).days + 1 > 366:
        raise HTTPException(status_code=400, detail="单次同步不能超过 366 天")
    connection = await _active_connection(db, current_user.id)
    if connection is None:
        raise HTTPException(status_code=400, detail="请先连接 YouTube 广告账号")
    customer_id = _configured_customer_id(connection)
    if not customer_id:
        raise HTTPException(status_code=400, detail="缺少 Google Ads Customer ID")
    access_token = await _valid_access_token(db, connection)
    reporting = (
        await db.execute(
            select(MarketingReportingSettings).where(
                MarketingReportingSettings.workspace_id == context.workspace.id
            )
        )
    ).scalar_one_or_none()
    base_currency = (reporting.base_currency if reporting else "USD").upper()
    currency = (payload.currency or _selected_account_currency(connection)).upper()
    if currency == base_currency:
        exchange_rate = Decimal("1")
    else:
        fx = (
            await db.execute(
                select(MarketingFxRate)
                .where(
                    MarketingFxRate.workspace_id == context.workspace.id,
                    MarketingFxRate.source_currency == currency,
                    MarketingFxRate.target_currency == base_currency,
                    MarketingFxRate.rate_date <= payload.end_date,
                )
                .order_by(
                    MarketingFxRate.rate_date.desc(),
                    MarketingFxRate.created_at.desc(),
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        exchange_rate = fx.rate if fx is not None else Decimal("0")
    try:
        rows = await fetch_google_ads_daily_metrics(
            access_token=access_token,
            customer_id=customer_id,
            start_date=payload.start_date,
            end_date=payload.end_date,
            currency=currency,
        )
    except YouTubeAdsError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    result = await upsert_youtube_ad_metric_rows(
        db,
        user=current_user,
        workspace_id=context.workspace.id,
        rows=rows,
        base_currency=base_currency,
        exchange_rate=exchange_rate,
    )
    await db.commit()
    return {
        **result,
        "customer_id": customer_id,
        "currency": currency,
        "base_currency": base_currency,
        "exchange_rate": float(exchange_rate),
        "start_date": payload.start_date.isoformat(),
        "end_date": payload.end_date.isoformat(),
    }
