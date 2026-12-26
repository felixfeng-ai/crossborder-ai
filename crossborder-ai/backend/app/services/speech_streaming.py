"""流式语音会话编排与音频素材落库。

这里不直接依赖 FastAPI 路由，方便用假 WebSocket / 假 Provider 做协议单测。
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import struct
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.models.audio_asset import AudioAsset
from app.services.audio_storage import get_audio_storage
from app.services.language_service import detect_language
from app.services.speech_stream_provider import (
    PROVIDER_NAME,
    SpeechStreamProviderError,
    StreamProviderEvent,
)
from app.services.speech_transcription import (
    SpeechErrorCode,
    SpeechTranscriptionError,
)

logger = logging.getLogger(__name__)


class ClientWebSocketLike(Protocol):
    async def send_json(self, payload: dict[str, Any]) -> None: ...

    async def receive(self) -> dict[str, Any]: ...

    async def close(self, code: int = 1000) -> None: ...


class StreamProviderConnection(Protocol):
    model: str

    async def send_audio(self, audio: bytes, *, last: bool = False) -> None: ...

    async def receive(self) -> StreamProviderEvent: ...

    async def close(self) -> None: ...


def _wav_header(
    *,
    data_size: int,
    sample_rate: int,
    channels: int,
) -> bytes:
    bits = 16
    block_align = channels * bits // 8
    byte_rate = sample_rate * block_align
    return struct.pack(
        "<4sI4s4sIHHIIHH4sI",
        b"RIFF",
        36 + data_size,
        b"WAVE",
        b"fmt ",
        16,
        1,
        channels,
        sample_rate,
        byte_rate,
        block_align,
        bits,
        b"data",
        data_size,
    )


class VoiceStreamAccumulator:
    """累计 PCM16 音频并转换成可审计的 WAV。"""

    def __init__(
        self,
        *,
        max_bytes: int,
        sample_rate: int = 16000,
        channels: int = 1,
    ) -> None:
        self.max_bytes = max(1, max_bytes)
        self.sample_rate = sample_rate
        self.channels = channels
        self._pcm = bytearray()

    @property
    def byte_count(self) -> int:
        return len(self._pcm)

    @property
    def duration_ms(self) -> int:
        if not self._pcm:
            return 0
        bytes_per_second = self.sample_rate * self.channels * 2
        return max(
            1,
            int(round(len(self._pcm) / bytes_per_second * 1000)),
        )

    def append(self, chunk: bytes) -> None:
        if not chunk:
            return
        if len(self._pcm) + len(chunk) > self.max_bytes:
            raise SpeechTranscriptionError(
                "语音超过 60 秒限制",
                code=SpeechErrorCode.AUDIO_TOO_LARGE,
                http_status=413,
                retryable=False,
            )
        self._pcm.extend(chunk)

    def to_wav(self) -> bytes:
        pcm = bytes(self._pcm)
        return (
            _wav_header(
                data_size=len(pcm),
                sample_rate=self.sample_rate,
                channels=self.channels,
            )
            + pcm
        )


async def persist_voice_stream_asset(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    user_id: UUID,
    session_id: str,
    accumulator: VoiceStreamAccumulator,
    transcript: str,
    language: str | None,
    provider: str,
    model: str,
) -> AudioAsset:
    """将流式 PCM 封装成 WAV 并写入现有 AudioAsset。"""

    wav = accumulator.to_wav()
    digest = hashlib.sha256(wav).hexdigest()
    asset_id = uuid.uuid4()
    relative_key = f"mobile/{workspace_id.hex}/{asset_id.hex}.wav"
    prefix = settings.AUDIO_OBJECT_PREFIX.strip("/")
    storage_key = f"{prefix}/{relative_key}" if prefix else relative_key
    audio_storage = None
    try:
        audio_storage = await asyncio.to_thread(get_audio_storage)
        await audio_storage.put_bytes(
            storage_key,
            wav,
            content_type="audio/wav",
        )
    except (RuntimeError, ValueError, OSError) as exc:
        raise SpeechTranscriptionError(
            "语音存储暂时不可用",
            code=SpeechErrorCode.AUDIO_STORAGE_UNAVAILABLE,
            http_status=503,
            retryable=True,
        ) from exc

    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(
        hours=max(settings.AUDIO_RETENTION_HOURS, 1)
    )
    asset = AudioAsset(
        id=asset_id,
        user_id=user_id,
        workspace_id=workspace_id,
        original_name=f"voice-stream-{session_id[:32]}.wav",
        storage_key=storage_key,
        content_type="audio/wav",
        duration_ms=max(1, accumulator.duration_ms),
        file_size=len(wav),
        sha256=digest,
        transcript=transcript,
        detected_language=language or detect_language(transcript),
        provider=provider,
        model=model or "bigmodel",
        status="ready",
        idempotency_key=f"voice-stream-{session_id}",
        expires_at=expires_at,
        created_at=now,
        updated_at=now,
    )
    db.add(asset)
    try:
        await db.flush()
        await db.commit()
    except Exception:
        await db.rollback()
        if audio_storage is not None:
            try:
                await audio_storage.delete(storage_key)
            except Exception:  # noqa: BLE001 - 清理失败不覆盖主异常
                pass
        raise
    return asset


def _error_payload(exc: SpeechStreamProviderError) -> dict[str, Any]:
    return {
        "type": "stream.error",
        "code": exc.code,
        "message": str(exc),
        "retryable": exc.retryable,
        "allow_fallback": exc.allow_fallback,
        "fallback": "batch" if exc.allow_fallback else None,
    }


async def run_voice_stream_session(
    websocket: ClientWebSocketLike,
    provider: StreamProviderConnection,
    db: AsyncSession,
    *,
    workspace_id: UUID,
    user_id: UUID,
    session_id: str,
    sample_rate: int = 16000,
    channels: int = 1,
    max_duration_seconds: float | None = None,
    final_timeout_seconds: float | None = None,
    idle_timeout_seconds: float | None = None,
) -> None:
    """驱动一次双向流式 ASR 会话，直到定稿、取消或断开。"""

    max_duration = (
        max_duration_seconds
        if max_duration_seconds is not None
        else settings.MOBILE_VOICE_MAX_DURATION_MS / 1000
    )
    final_timeout = (
        final_timeout_seconds
        if final_timeout_seconds is not None
        else settings.VOICE_STREAM_FINAL_TIMEOUT_SECONDS
    )
    idle_timeout = (
        idle_timeout_seconds
        if idle_timeout_seconds is not None
        else settings.VOICE_STREAM_IDLE_TIMEOUT_SECONDS
    )
    max_pcm_bytes = min(
        settings.MOBILE_VOICE_MAX_BYTES,
        int(sample_rate * channels * 2 * max_duration),
    )
    accumulator = VoiceStreamAccumulator(
        max_bytes=max_pcm_bytes,
        sample_rate=sample_rate,
        channels=channels,
    )
    loop = asyncio.get_running_loop()
    deadline = loop.time() + max_duration
    send_lock = asyncio.Lock()
    send_failed = False

    async def safe_send(payload: dict[str, Any]) -> bool:
        nonlocal send_failed
        async with send_lock:
            if send_failed:
                return False
            try:
                await websocket.send_json(payload)
                return True
            except Exception:  # noqa: BLE001 - 客户端已断开
                send_failed = True
                return False

    provider_name = PROVIDER_NAME
    provider_model = getattr(provider, "model", "") or "bigmodel"
    await safe_send(
        {
            "type": "session.ready",
            "session_id": session_id,
            "provider": provider_name,
            "model": provider_model,
            "sample_rate": sample_rate,
            "channels": channels,
            "encoding": "pcm_s16le",
            "chunk_ms": settings.VOICE_STREAM_CHUNK_MS,
            "max_duration_ms": int(max_duration * 1000),
        }
    )
    if send_failed:
        await provider.close()
        return

    final_result: StreamProviderEvent | None = None
    provider_error: SpeechStreamProviderError | None = None
    provider_done = asyncio.Event()
    last_partial_text = ""
    last_partial_at = 0.0
    revision = 0

    async def pump_provider() -> None:
        nonlocal final_result, provider_error, last_partial_text
        nonlocal last_partial_at, revision
        try:
            while True:
                event = await provider.receive()
                text = (event.text or "").strip()
                if not text:
                    continue
                if event.is_final:
                    final_result = event
                    return
                now = loop.time()
                if (
                    text != last_partial_text
                    and now - last_partial_at >= 0.25
                ):
                    revision += 1
                    last_partial_text = text
                    last_partial_at = now
                    await safe_send(
                        {
                            "type": "transcript.partial",
                            "revision": revision,
                            "text": text,
                        }
                    )
        except SpeechStreamProviderError as exc:
            provider_error = exc
        except asyncio.CancelledError:
            raise
        except Exception:  # noqa: BLE001
            provider_error = SpeechStreamProviderError(
                "流式语音服务暂时不可用",
                code="ASR_STREAM_UNAVAILABLE",
                retryable=True,
                allow_fallback=True,
            )
        finally:
            provider_done.set()

    pump_task = asyncio.create_task(pump_provider())
    pending_audio = b""
    cancelled = False
    try:
        while True:
            remaining = deadline - loop.time()
            if remaining <= 0:
                await safe_send(
                    _error_payload(
                        SpeechStreamProviderError(
                            "语音超过 60 秒限制",
                            code="AUDIO_TOO_LARGE",
                            retryable=False,
                            allow_fallback=False,
                        )
                    )
                )
                break
            try:
                message = await asyncio.wait_for(
                    websocket.receive(),
                    timeout=min(idle_timeout, remaining),
                )
            except asyncio.TimeoutError:
                timed_out = loop.time() >= deadline - 0.1
                await safe_send(
                    _error_payload(
                        SpeechStreamProviderError(
                            "语音超过 60 秒限制"
                            if timed_out
                            else "语音流长时间没有数据",
                            code="AUDIO_TOO_LARGE"
                            if timed_out
                            else "STREAM_TIMEOUT",
                            retryable=True,
                            allow_fallback=not timed_out,
                        )
                    )
                )
                break
            except Exception:  # noqa: BLE001 - 客户端断开
                break

            if message.get("type") == "websocket.disconnect":
                break
            raw_bytes = message.get("bytes")
            if raw_bytes is not None:
                chunk = bytes(raw_bytes)
                if not chunk:
                    continue
                if len(chunk) > 64 * 1024:
                    await safe_send(
                        _error_payload(
                            SpeechStreamProviderError(
                                "单个音频帧过大",
                                code="AUDIO_INVALID",
                                retryable=False,
                                allow_fallback=False,
                            )
                        )
                    )
                    break
                try:
                    accumulator.append(chunk)
                except SpeechTranscriptionError as exc:
                    await safe_send(
                        _error_payload(
                            SpeechStreamProviderError(
                                str(exc),
                                code=exc.code.value,
                                retryable=False,
                                allow_fallback=False,
                            )
                        )
                    )
                    break
                if pending_audio:
                    try:
                        await provider.send_audio(
                            pending_audio,
                            last=False,
                        )
                    except SpeechStreamProviderError as exc:
                        provider_error = exc
                        await safe_send(_error_payload(exc))
                        break
                pending_audio = chunk
                continue

            text = message.get("text")
            if text is None:
                continue
            try:
                control = json.loads(text)
            except json.JSONDecodeError:
                await safe_send(
                    _error_payload(
                        SpeechStreamProviderError(
                            "不支持的控制消息",
                            code="INVALID_FRAME",
                            retryable=False,
                            allow_fallback=False,
                        )
                    )
                )
                break
            message_type = control.get("type")
            if message_type == "ping":
                await safe_send({"type": "pong"})
                continue
            if message_type == "audio.cancel":
                cancelled = True
                break
            if message_type != "audio.end":
                await safe_send(
                    _error_payload(
                        SpeechStreamProviderError(
                            "不支持的控制消息",
                            code="INVALID_FRAME",
                            retryable=False,
                            allow_fallback=False,
                        )
                    )
                )
                break

            try:
                await provider.send_audio(pending_audio, last=True)
            except SpeechStreamProviderError as exc:
                provider_error = exc
            pending_audio = b""
            if provider_error is None:
                try:
                    await asyncio.wait_for(
                        provider_done.wait(),
                        timeout=final_timeout,
                    )
                except asyncio.TimeoutError:
                    provider_error = SpeechStreamProviderError(
                        "流式语音定稿超时",
                        code="STREAM_TIMEOUT",
                        retryable=True,
                        allow_fallback=True,
                    )
            if provider_error is not None:
                await safe_send(_error_payload(provider_error))
                break
            if final_result is None:
                await safe_send(
                    _error_payload(
                        SpeechStreamProviderError(
                            "流式语音服务没有返回结果",
                            code="ASR_STREAM_UNAVAILABLE",
                            retryable=True,
                            allow_fallback=True,
                        )
                    )
                )
                break
            if accumulator.byte_count == 0:
                await safe_send(
                    _error_payload(
                        SpeechStreamProviderError(
                            "没有收到有效语音",
                            code="AUDIO_INVALID",
                            retryable=False,
                            allow_fallback=False,
                        )
                    )
                )
                break
            try:
                asset = await persist_voice_stream_asset(
                    db,
                    workspace_id=workspace_id,
                    user_id=user_id,
                    session_id=session_id,
                    accumulator=accumulator,
                    transcript=final_result.text.strip(),
                    language=final_result.language,
                    provider=final_result.provider or provider_name,
                    model=final_result.model or provider_model,
                )
            except SpeechTranscriptionError as exc:
                await safe_send(
                    _error_payload(
                        SpeechStreamProviderError(
                            str(exc),
                            code=exc.code.value,
                            retryable=exc.retryable,
                            allow_fallback=exc.retryable,
                        )
                    )
                )
                break
            revision += 1
            await safe_send(
                {
                    "type": "transcript.final",
                    "revision": revision,
                    "transcript": asset.transcript,
                    "asset_id": str(asset.id),
                    "language": asset.detected_language,
                    "duration_ms": asset.duration_ms,
                    "expires_at": asset.expires_at.isoformat(),
                    "provider": asset.provider,
                    "model": asset.model,
                }
            )
            break
    finally:
        pump_task.cancel()
        try:
            await pump_task
        except asyncio.CancelledError:
            pass
        except Exception:  # noqa: BLE001
            pass
        await provider.close()
        if not send_failed and not cancelled:
            try:
                await websocket.close(code=1000)
            except Exception:  # noqa: BLE001
                pass

