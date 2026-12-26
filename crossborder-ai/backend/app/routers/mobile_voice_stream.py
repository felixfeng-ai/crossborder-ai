"""移动 App 语音流式转写 BFF。

HTTP 负责签发 60 秒临时票据；WebSocket 负责双向转发 PCM 音频与识别事件。
长期 access token 不进入 WebSocket URL，客户端通过 subprotocol 携带票据。
"""

from __future__ import annotations

import logging
import uuid
from datetime import datetime, timedelta, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, WebSocket, WebSocketDisconnect, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import RateLimit
from app.core.security import create_access_token, decode_token_safe
from app.dependencies import WorkspaceContext, require_workspace_role
from app.models.marketing_campaign import MarketingCampaign
from app.schemas.mobile_voice_stream import VoiceStreamTicketResponse
from app.services import provider_config
from app.services.speech_context import build_speech_hotwords
from app.services.speech_stream_provider import (
    DoubaoStreamingProvider,
    SpeechStreamProviderError,
)
from app.services.speech_streaming import run_voice_stream_session
from app.services.workspaces import get_workspace_membership

logger = logging.getLogger(__name__)

VOICE_STREAM_SUBPROTOCOL = "veyaship.voice.v1"
TICKET_PREFIX = "ticket."

http_router = APIRouter(
    prefix="/api/mobile/v1",
    tags=["Mobile Voice Stream"],
)
ws_router = APIRouter(
    prefix="/ws/mobile/v1",
    tags=["Mobile Voice Stream"],
)


def stream_provider_configured() -> bool:
    """只有启用了开关且配置了流式资源时才允许申请票据。"""

    if not settings.MOBILE_VOICE_STREAMING_ENABLED:
        return False
    resource_id = provider_config.get(
        "doubao_stream_asr",
        "resource_id",
        settings.DOUBAO_STREAM_ASR_RESOURCE_ID,
    ).strip()
    if not resource_id:
        return False
    api_key = provider_config.get("doubao_stream_asr", "api_key").strip()
    app_key = provider_config.get("doubao_stream_asr", "app_key").strip()
    access_key = provider_config.get(
        "doubao_stream_asr",
        "access_key",
    ).strip()
    return bool((api_key) or (app_key and access_key))


def _build_stream_provider() -> DoubaoStreamingProvider:
    return DoubaoStreamingProvider(
        api_key=provider_config.get("doubao_stream_asr", "api_key"),
        app_key=provider_config.get("doubao_stream_asr", "app_key"),
        access_key=provider_config.get("doubao_stream_asr", "access_key"),
        ws_url=provider_config.get(
            "doubao_stream_asr",
            "ws_url",
            settings.DOUBAO_STREAM_ASR_WS_URL,
        ),
        resource_id=provider_config.get(
            "doubao_stream_asr",
            "resource_id",
            settings.DOUBAO_STREAM_ASR_RESOURCE_ID,
        ),
        model=provider_config.get(
            "doubao_stream_asr",
            "model",
            settings.DOUBAO_STREAM_ASR_MODEL,
        ),
    )


def _error_detail(code: str, message: str, retryable: bool) -> dict:
    return {
        "code": code,
        "message": message,
        "retryable": retryable,
    }


@http_router.post(
    "/workspaces/{workspace_id}/audio/stream-tickets",
    response_model=VoiceStreamTicketResponse,
)
async def create_voice_stream_ticket(
    campaign_id: UUID | None = Query(default=None),
    context: WorkspaceContext = Depends(
        require_workspace_role("owner", "admin", "operator")
    ),
    _minute_limit: None = Depends(
        RateLimit("voice_stream_minute", error_code="RATE_LIMITED")
    ),
    _daily_limit: None = Depends(
        RateLimit("voice_stream_daily", error_code="RATE_LIMITED")
    ),
    db: AsyncSession = Depends(get_db),
) -> VoiceStreamTicketResponse:
    """签发短期 WebSocket 票据，不把长期登录令牌暴露到 URL。"""

    if not stream_provider_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=_error_detail(
                "ASR_STREAM_NOT_CONFIGURED",
                "流式语音服务尚未配置",
                False,
            ),
        )
    if campaign_id is not None:
        campaign = (
            await db.execute(
                select(MarketingCampaign.id).where(
                    MarketingCampaign.id == campaign_id,
                    MarketingCampaign.workspace_id == context.workspace.id,
                )
            )
        ).scalar_one_or_none()
        if campaign is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=_error_detail(
                    "CAMPAIGN_NOT_FOUND",
                    "当前营销活动不存在",
                    False,
                ),
            )
    ttl = max(10, settings.VOICE_STREAM_TICKET_TTL_SECONDS)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=ttl)
    claims = {
        "scope": "voice_stream",
        "workspace_id": str(context.workspace.id),
        "jti": str(uuid.uuid4()),
    }
    if campaign_id is not None:
        claims["campaign_id"] = str(campaign_id)
    ticket = create_access_token(
        str(context.membership.user_id),
        extra_claims=claims,
        expires_delta=timedelta(seconds=ttl),
    )
    ws_path = (
        f"/ws/mobile/v1/workspaces/{context.workspace.id}/audio/stream"
    )
    return VoiceStreamTicketResponse(
        ticket=ticket,
        ws_path=ws_path,
        subprotocol=VOICE_STREAM_SUBPROTOCOL,
        expires_at=expires_at,
        sample_rate=16000,
        channels=1,
        encoding="pcm_s16le",
        chunk_ms=max(50, min(200, settings.VOICE_STREAM_CHUNK_MS)),
        max_duration_ms=settings.MOBILE_VOICE_MAX_DURATION_MS,
    )


async def _close_with_error(
    websocket: WebSocket,
    *,
    code: str,
    message: str,
    retryable: bool,
    allow_fallback: bool,
    close_code: int,
) -> None:
    try:
        await websocket.send_json(
            {
                "type": "stream.error",
                "code": code,
                "message": message,
                "retryable": retryable,
                "allow_fallback": allow_fallback,
                "fallback": "batch" if allow_fallback else None,
            }
        )
    except Exception:  # noqa: BLE001 - 客户端已断开
        pass
    try:
        await websocket.close(code=close_code)
    except Exception:  # noqa: BLE001
        pass


@ws_router.websocket("/workspaces/{workspace_id}/audio/stream")
async def stream_voice_audio(
    websocket: WebSocket,
    workspace_id: UUID,
    db: AsyncSession = Depends(get_db),
) -> None:
    """鉴权后进行流式语音双向转发，会话结束统一落 AudioAsset。"""

    protocols = [
        str(item)
        for item in (websocket.scope.get("subprotocols") or [])
    ]
    selected_subprotocol = (
        VOICE_STREAM_SUBPROTOCOL
        if VOICE_STREAM_SUBPROTOCOL in protocols
        else None
    )
    await websocket.accept(subprotocol=selected_subprotocol)
    ticket = next(
        (
            item[len(TICKET_PREFIX) :]
            for item in protocols
            if item.startswith(TICKET_PREFIX)
        ),
        "",
    )
    payload = decode_token_safe(ticket) if ticket else None
    if not payload or payload.get("scope") != "voice_stream":
        await _close_with_error(
            websocket,
            code="STREAM_TICKET_INVALID",
            message="语音流票据无效或已过期",
            retryable=False,
            allow_fallback=True,
            close_code=4401,
        )
        return
    try:
        user_id = UUID(str(payload.get("sub")))
        ticket_workspace_id = UUID(str(payload.get("workspace_id")))
        campaign_id = (
            UUID(str(payload["campaign_id"]))
            if payload.get("campaign_id")
            else None
        )
    except (TypeError, ValueError):
        await _close_with_error(
            websocket,
            code="STREAM_TICKET_INVALID",
            message="语音流票据内容无效",
            retryable=False,
            allow_fallback=True,
            close_code=4401,
        )
        return
    if ticket_workspace_id != workspace_id:
        await _close_with_error(
            websocket,
            code="STREAM_TICKET_INVALID",
            message="语音流票据与工作区不匹配",
            retryable=False,
            allow_fallback=True,
            close_code=4403,
        )
        return
    membership = await get_workspace_membership(
        db,
        workspace_id=workspace_id,
        user_id=user_id,
    )
    if membership is None or membership.role not in {
        "owner",
        "admin",
        "operator",
    }:
        await _close_with_error(
            websocket,
            code="STREAM_FORBIDDEN",
            message="当前账号没有语音流权限",
            retryable=False,
            allow_fallback=False,
            close_code=4403,
        )
        return
    if not stream_provider_configured():
        await _close_with_error(
            websocket,
            code="ASR_STREAM_NOT_CONFIGURED",
            message="流式语音服务尚未配置",
            retryable=False,
            allow_fallback=True,
            close_code=1013,
        )
        return

    hotwords = None
    try:
        hotwords = await build_speech_hotwords(
            db,
            workspace_id=workspace_id,
            user_id=user_id,
            campaign_id=campaign_id,
        )
    except Exception:  # noqa: BLE001 - 热词失败不能阻断语音
        hotwords = None
    session_id = str(uuid.uuid4())
    try:
        connection = await _build_stream_provider().connect(
            user_id=str(user_id),
            hotwords=hotwords,
        )
    except SpeechStreamProviderError as exc:
        await _close_with_error(
            websocket,
            code=exc.code,
            message=str(exc),
            retryable=exc.retryable,
            allow_fallback=exc.allow_fallback,
            close_code=1013,
        )
        return
    except Exception:  # noqa: BLE001
        await _close_with_error(
            websocket,
            code="ASR_STREAM_UNAVAILABLE",
            message="流式语音服务暂时不可用",
            retryable=True,
            allow_fallback=True,
            close_code=1011,
        )
        return

    try:
        await run_voice_stream_session(
            websocket,
            connection,
            db,
            workspace_id=workspace_id,
            user_id=user_id,
            session_id=session_id,
        )
    except WebSocketDisconnect:
        return
    except Exception:  # noqa: BLE001 - 不把内部异常暴露给客户端
        logger.exception("voice stream session failed")
        await _close_with_error(
            websocket,
            code="ASR_STREAM_UNAVAILABLE",
            message="流式语音会话异常中断",
            retryable=True,
            allow_fallback=True,
            close_code=1011,
        )
