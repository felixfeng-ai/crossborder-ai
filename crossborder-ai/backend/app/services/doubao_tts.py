"""火山引擎豆包 V3 语音合成服务。

营销视频配音通过单向流式 SSE 接收音频分片，全部成功后再返回完整 MP3。
对卖家的错误文案保持可行动但不暴露密钥、资源 ID 等服务端配置细节。
"""

import base64
import binascii
import json
import logging
from collections.abc import AsyncIterator
from typing import Any

import httpx

from app.core.config import settings
from app.services import provider_config


_LOGGER = logging.getLogger(__name__)
UNAVAILABLE_MESSAGE = "AI 配音暂不可用，请稍后重试"
GENERATION_FAILED_MESSAGE = "AI 配音生成失败，请稍后重试"


class DoubaoTTSNotConfigured(RuntimeError):
    """豆包语音合成缺少必要配置。"""


class DoubaoTTSRequestError(RuntimeError):
    """豆包语音合成请求、流式响应或音频解析失败。"""


def _doubao_tts_sse_url(base_url: str) -> str:
    """兼容 Base URL 与完整接口地址两种后台配置写法。"""

    normalized = base_url.strip().rstrip("/")
    if normalized.endswith("/tts/unidirectional/sse"):
        return normalized
    if normalized.endswith("/tts/unidirectional"):
        return f"{normalized}/sse"
    return f"{normalized}/tts/unidirectional/sse"


def get_doubao_tts_capabilities() -> dict[str, Any]:
    """返回不含密钥的配音能力状态，普通卖家只看到可理解的结果。"""

    api_key = provider_config.get("doubao_tts", "api_key").strip()
    resource_id = provider_config.get(
        "doubao_tts",
        "resource_id",
        settings.DOUBAO_TTS_RESOURCE_ID,
    ).strip()
    voice_id = provider_config.get(
        "doubao_tts",
        "voice_id",
        settings.DOUBAO_TTS_VOICE_ID,
    ).strip()
    if not api_key:
        return {
            "enabled": False,
            "provider": "doubao",
            "reason": UNAVAILABLE_MESSAGE,
            "model": resource_id,
            "voice_id": voice_id,
        }
    return {
        "enabled": True,
        "provider": "doubao",
        "reason": "",
        "model": resource_id,
        "voice_id": voice_id,
    }


def build_doubao_tts_request(
    text: str,
    *,
    voice_id: str,
) -> dict[str, Any]:
    """构造豆包 V3 TTS 请求体，不在业务负载中携带任何密钥。"""

    clean_text = " ".join(str(text or "").split()).strip()
    if not clean_text:
        raise ValueError("配音文本不能为空")
    return {
        "user": {"uid": "veya-ship"},
        "req_params": {
            "text": clean_text[:5_000],
            "speaker": voice_id,
            "audio_params": {
                "format": "mp3",
                "sample_rate": 24_000,
            },
        },
    }


async def _iter_sse_events(
    response: httpx.Response,
) -> AsyncIterator[tuple[str, str]]:
    """逐条解析标准 SSE 事件，合并同一事件的多行 data。"""

    event_name = ""
    data_lines: list[str] = []
    async for raw_line in response.aiter_lines():
        line = raw_line.rstrip("\r")
        if not line:
            if data_lines:
                yield event_name, "\n".join(data_lines)
            event_name = ""
            data_lines = []
            continue
        if line.startswith(":"):
            continue
        field, separator, value = line.partition(":")
        if not separator:
            continue
        if value.startswith(" "):
            value = value[1:]
        if field == "event":
            event_name = value.strip()
        elif field == "data":
            data_lines.append(value)
    if data_lines:
        yield event_name, "\n".join(data_lines)


def _decode_sse_payload(
    raw_data: str,
    *,
    event_name: str,
) -> dict[str, Any]:
    """解析单个 SSE JSON 事件并校验豆包业务状态码。"""

    try:
        payload = json.loads(raw_data)
    except json.JSONDecodeError as exc:
        raise DoubaoTTSRequestError(GENERATION_FAILED_MESSAGE) from exc
    if not isinstance(payload, dict):
        raise DoubaoTTSRequestError(GENERATION_FAILED_MESSAGE)

    raw_code = payload.get("code", -1)
    try:
        code = int(raw_code)
    except (TypeError, ValueError):
        code = -1
    if code not in {0, 20_000_000}:
        _LOGGER.warning(
            "豆包 TTS 返回业务错误：event=%s code=%s",
            event_name or "unknown",
            code,
        )
        raise DoubaoTTSRequestError(GENERATION_FAILED_MESSAGE)
    return payload


async def synthesize_doubao_tts(
    text: str,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> tuple[bytes, str]:
    """调用豆包 V3 SSE 合成 MP3；任何失败都由调用方决定不扣积分。"""

    capabilities = get_doubao_tts_capabilities()
    if not capabilities["enabled"]:
        raise DoubaoTTSNotConfigured(UNAVAILABLE_MESSAGE)

    api_key = provider_config.get("doubao_tts", "api_key").strip()
    resource_id = provider_config.get(
        "doubao_tts",
        "resource_id",
        settings.DOUBAO_TTS_RESOURCE_ID,
    ).strip()
    base_url = provider_config.get(
        "doubao_tts",
        "base_url",
        settings.DOUBAO_TTS_BASE_URL,
    )
    payload = build_doubao_tts_request(
        text,
        voice_id=capabilities["voice_id"],
    )
    url = _doubao_tts_sse_url(base_url)
    audio_chunks: list[bytes] = []

    try:
        timeout = httpx.Timeout(
            settings.DOUBAO_TTS_TIMEOUT_SECONDS,
            connect=min(10.0, settings.DOUBAO_TTS_TIMEOUT_SECONDS),
        )
        async with httpx.AsyncClient(
            timeout=timeout,
            transport=transport,
        ) as client:
            async with client.stream(
                "POST",
                url,
                headers={
                    "X-Api-Key": api_key,
                    "X-Api-Resource-Id": resource_id,
                    "Content-Type": "application/json",
                    "Accept": "text/event-stream",
                },
                json=payload,
            ) as response:
                if response.status_code >= 400:
                    _LOGGER.warning(
                        "豆包 TTS HTTP 请求失败：status=%s",
                        response.status_code,
                    )
                    raise DoubaoTTSRequestError(GENERATION_FAILED_MESSAGE)

                async for event_name, raw_data in _iter_sse_events(response):
                    if not raw_data.strip():
                        continue
                    event_payload = _decode_sse_payload(
                        raw_data,
                        event_name=event_name,
                    )
                    encoded = event_payload.get("data")
                    if event_name == "352" and isinstance(encoded, str):
                        compact = "".join(encoded.split())
                        if not compact:
                            continue
                        try:
                            audio_chunks.append(
                                base64.b64decode(compact, validate=True)
                            )
                        except (binascii.Error, ValueError) as exc:
                            raise DoubaoTTSRequestError(
                                GENERATION_FAILED_MESSAGE
                            ) from exc
                    elif event_name == "152":
                        # 152 是会话完成事件；后续没有音频数据时应自然结束。
                        continue
    except DoubaoTTSRequestError:
        raise
    except (httpx.TimeoutException, httpx.HTTPError) as exc:
        _LOGGER.warning("豆包 TTS 网络请求失败：%s", type(exc).__name__)
        raise DoubaoTTSRequestError(GENERATION_FAILED_MESSAGE) from exc

    audio = b"".join(audio_chunks)
    if not audio:
        _LOGGER.warning("豆包 TTS 返回成功但未包含音频分片")
        raise DoubaoTTSRequestError(GENERATION_FAILED_MESSAGE)
    return audio, "audio/mpeg"
