"""豆包大模型流式语音识别 Provider。

协议依据火山引擎「大模型流式语音识别 API」WebSocket 二进制协议实现：
4 字节 header +（可选）4 字节 sequence + 4 字节 payload size + payload。
业务层只依赖 ``DoubaoStreamingProvider`` 和 ``StreamProviderEvent``，
不直接接触供应商二进制格式，方便后续替换其他流式 ASR。
"""

from __future__ import annotations

import gzip
import json
import struct
import uuid
from dataclasses import dataclass
from typing import Any, Awaitable, Callable

import websockets

from app.core.config import settings
from app.services.language_service import detect_language


PROTOCOL_VERSION = 0b0001
HEADER_SIZE = 0b0001
MSG_FULL_CLIENT_REQUEST = 0b0001
MSG_AUDIO_ONLY_REQUEST = 0b0010
MSG_FULL_SERVER_RESPONSE = 0b1001
MSG_SERVER_ERROR = 0b1111

FLAGS_NO_SEQUENCE = 0b0000
FLAGS_POS_SEQUENCE = 0b0001
FLAGS_LAST_NO_SEQUENCE = 0b0010
FLAGS_LAST_WITH_SEQUENCE = 0b0011

SERIALIZATION_NONE = 0b0000
SERIALIZATION_JSON = 0b0001

COMPRESSION_NONE = 0b0000
COMPRESSION_GZIP = 0b0001

PROVIDER_NAME = "doubao_stream_asr"


class SpeechStreamProviderError(RuntimeError):
    """可安全映射到移动端 WebSocket 的流式 Provider 错误。"""

    def __init__(
        self,
        message: str,
        *,
        code: str = "ASR_STREAM_UNAVAILABLE",
        retryable: bool = True,
        allow_fallback: bool = True,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.retryable = retryable
        self.allow_fallback = allow_fallback


@dataclass(frozen=True)
class StreamProviderEvent:
    """统一后的流式识别事件，partial 与 final 走同一模型。"""

    text: str
    is_final: bool
    provider: str = PROVIDER_NAME
    model: str = ""
    language: str | None = None


@dataclass(frozen=True)
class DecodedServerFrame:
    payload: dict[str, Any] | None
    sequence: int | None
    is_final: bool
    error_code: int | None = None
    error_message: str | None = None


def _header(message_type: int, flags: int, serialization: int, compression: int) -> bytes:
    return bytes(
        [
            (PROTOCOL_VERSION << 4) | HEADER_SIZE,
            (message_type << 4) | flags,
            (serialization << 4) | compression,
            0x00,
        ]
    )


def encode_full_client_request(payload: dict[str, Any]) -> bytes:
    """编码建连后的第一条 full client request。"""

    body = gzip.compress(
        json.dumps(payload, ensure_ascii=False).encode("utf-8")
    )
    frame = bytearray(
        _header(
            MSG_FULL_CLIENT_REQUEST,
            FLAGS_NO_SEQUENCE,
            SERIALIZATION_JSON,
            COMPRESSION_GZIP,
        )
    )
    frame.extend(struct.pack(">I", len(body)))
    frame.extend(body)
    return bytes(frame)


def encode_audio_request(
    sequence: int,
    audio: bytes,
    *,
    last: bool = False,
) -> bytes:
    """编码音频帧；负包使用带负序号的最后一包标志。"""

    flags = FLAGS_LAST_WITH_SEQUENCE if last else FLAGS_POS_SEQUENCE
    signed_sequence = -abs(sequence) if last else abs(sequence)
    body = gzip.compress(audio) if audio else gzip.compress(b"")
    frame = bytearray(
        _header(
            MSG_AUDIO_ONLY_REQUEST,
            flags,
            SERIALIZATION_NONE,
            COMPRESSION_GZIP,
        )
    )
    frame.extend(struct.pack(">i", signed_sequence))
    frame.extend(struct.pack(">I", len(body)))
    frame.extend(body)
    return bytes(frame)


def _decode_payload(payload: bytes, compression: int) -> bytes:
    if compression == COMPRESSION_GZIP:
        try:
            return gzip.decompress(payload)
        except OSError:
            return payload
    return payload


def decode_server_frame(frame: bytes) -> DecodedServerFrame:
    """解析火山流式 ASR 的 full server response / error frame。"""

    if len(frame) < 4:
        raise SpeechStreamProviderError(
            "流式语音响应格式异常",
            code="ASR_STREAM_UNAVAILABLE",
            allow_fallback=True,
        )
    message_type = (frame[1] >> 4) & 0x0F
    flags = frame[1] & 0x0F
    serialization = (frame[2] >> 4) & 0x0F
    compression = frame[2] & 0x0F
    offset = 4

    if message_type == MSG_SERVER_ERROR:
        if len(frame) < offset + 8:
            raise SpeechStreamProviderError(
                "流式语音错误帧格式异常",
                code="ASR_STREAM_UNAVAILABLE",
                allow_fallback=True,
            )
        error_code = struct.unpack(">I", frame[offset : offset + 4])[0]
        size = struct.unpack(">I", frame[offset + 4 : offset + 8])[0]
        message_bytes = frame[offset + 8 : offset + 8 + size]
        message = message_bytes.decode("utf-8", errors="replace")
        return DecodedServerFrame(
            payload=None,
            sequence=None,
            is_final=True,
            error_code=error_code,
            error_message=message,
        )

    if message_type != MSG_FULL_SERVER_RESPONSE:
        return DecodedServerFrame(
            payload=None,
            sequence=None,
            is_final=False,
        )

    sequence: int | None = None
    if flags in {FLAGS_POS_SEQUENCE, FLAGS_LAST_WITH_SEQUENCE}:
        if len(frame) < offset + 4:
            raise SpeechStreamProviderError(
                "流式语音序号缺失",
                code="ASR_STREAM_UNAVAILABLE",
                allow_fallback=True,
            )
        sequence = struct.unpack(">i", frame[offset : offset + 4])[0]
        offset += 4
    if len(frame) < offset + 4:
        raise SpeechStreamProviderError(
            "流式语音 payload 长度缺失",
            code="ASR_STREAM_UNAVAILABLE",
            allow_fallback=True,
        )
    size = struct.unpack(">I", frame[offset : offset + 4])[0]
    offset += 4
    body = _decode_payload(frame[offset : offset + size], compression)
    payload: dict[str, Any] = {}
    if serialization == SERIALIZATION_JSON or body.startswith(b"{"):
        try:
            decoded = json.loads(body.decode("utf-8"))
            if isinstance(decoded, dict):
                payload = decoded
        except (UnicodeDecodeError, json.JSONDecodeError):
            payload = {}
    return DecodedServerFrame(
        payload=payload,
        sequence=sequence,
        is_final=flags in {
            FLAGS_LAST_NO_SEQUENCE,
            FLAGS_LAST_WITH_SEQUENCE,
        },
    )


def extract_stream_text(payload: dict[str, Any]) -> str:
    """兼容 result 为对象或分句列表的响应结构。"""

    result = payload.get("result")
    if isinstance(result, dict):
        text = result.get("text")
        if isinstance(text, str) and text:
            return text
        utterances = result.get("utterances")
        if isinstance(utterances, list):
            return "".join(
                item["text"]
                for item in utterances
                if isinstance(item, dict) and isinstance(item.get("text"), str)
            )
    if isinstance(result, list):
        parts: list[str] = []
        for item in result:
            if not isinstance(item, dict):
                continue
            text = item.get("text")
            if isinstance(text, str):
                parts.append(text)
            utterances = item.get("utterances")
            if isinstance(utterances, list):
                parts.extend(
                    utterance["text"]
                    for utterance in utterances
                    if isinstance(utterance, dict)
                    and isinstance(utterance.get("text"), str)
                )
        return "".join(parts)
    return ""


def _map_provider_error_code(code: int, message: str) -> SpeechStreamProviderError:
    if code == 45000002:
        return SpeechStreamProviderError(
            "没有检测到清晰的人声",
            code="NO_SPEECH",
            retryable=False,
            allow_fallback=False,
        )
    if code in {45000001, 45000151}:
        return SpeechStreamProviderError(
            "录音格式或识别参数无效",
            code="AUDIO_INVALID",
            retryable=False,
            allow_fallback=False,
        )
    return SpeechStreamProviderError(
        "流式语音服务暂时不可用，请稍后重试",
        code="ASR_STREAM_UNAVAILABLE",
        retryable=True,
        allow_fallback=True,
    )


class DoubaoStreamConnection:
    """一条已经建连的豆包流式 ASR 会话。"""

    def __init__(
        self,
        websocket: Any,
        *,
        model: str,
    ) -> None:
        self._websocket = websocket
        self.model = model
        self._sequence = 1
        self._closed = False

    async def send_audio(self, audio: bytes, *, last: bool = False) -> None:
        self._sequence += 1
        try:
            await self._websocket.send(
                encode_audio_request(
                    self._sequence,
                    audio,
                    last=last,
                )
            )
        except Exception as exc:  # noqa: BLE001 - 上游连接异常统一降级
            raise SpeechStreamProviderError(
                "流式语音连接已中断",
                code="ASR_STREAM_UNAVAILABLE",
                retryable=True,
                allow_fallback=True,
            ) from exc

    async def receive(self) -> StreamProviderEvent:
        while True:
            try:
                raw = await self._websocket.recv()
            except Exception as exc:  # noqa: BLE001
                raise SpeechStreamProviderError(
                    "流式语音连接已中断",
                    code="ASR_STREAM_UNAVAILABLE",
                    retryable=True,
                    allow_fallback=True,
                ) from exc
            if not isinstance(raw, (bytes, bytearray)):
                continue
            decoded = decode_server_frame(bytes(raw))
            if decoded.error_code is not None:
                raise _map_provider_error_code(
                    decoded.error_code,
                    decoded.error_message or "",
                )
            text = extract_stream_text(decoded.payload or {})
            if not text:
                if decoded.is_final:
                    raise SpeechStreamProviderError(
                        "没有检测到清晰的人声",
                        code="NO_SPEECH",
                        retryable=False,
                        allow_fallback=False,
                    )
                continue
            return StreamProviderEvent(
                text=text.strip(),
                is_final=decoded.is_final,
                provider=PROVIDER_NAME,
                model=self.model,
                language=detect_language(text)
                if decoded.is_final
                else None,
            )

    async def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        try:
            await self._websocket.close()
        except Exception:  # noqa: BLE001 - 关闭阶段忽略上游异常
            pass


class DoubaoStreamingProvider:
    """连接豆包流式 ASR；测试可注入 connect_factory。"""

    def __init__(
        self,
        *,
        api_key: str = "",
        app_key: str = "",
        access_key: str = "",
        ws_url: str | None = None,
        resource_id: str | None = None,
        model: str | None = None,
        timeout_seconds: float | None = None,
        connect_factory: Callable[..., Awaitable[Any]] | None = None,
    ) -> None:
        self.api_key = api_key.strip()
        self.app_key = app_key.strip()
        self.access_key = access_key.strip()
        self.ws_url = (ws_url or settings.DOUBAO_STREAM_ASR_WS_URL).rstrip("/")
        self.resource_id = (
            resource_id or settings.DOUBAO_STREAM_ASR_RESOURCE_ID
        ).strip()
        self.model = (model or settings.DOUBAO_STREAM_ASR_MODEL).strip()
        self.timeout_seconds = (
            timeout_seconds
            if timeout_seconds is not None
            else settings.VOICE_STREAM_IDLE_TIMEOUT_SECONDS
        )
        self._connect_factory = connect_factory or websockets.connect

    def _build_headers(self) -> dict[str, str]:
        headers = {
            "X-Api-Resource-Id": self.resource_id,
            "X-Api-Request-Id": str(uuid.uuid4()),
            "X-Api-Connect-Id": str(uuid.uuid4()),
            "X-Api-Sequence": "-1",
        }
        if self.api_key:
            headers["X-Api-Key"] = self.api_key
        else:
            headers["X-Api-App-Key"] = self.app_key
            headers["X-Api-Access-Key"] = self.access_key
        return headers

    async def connect(
        self,
        *,
        user_id: str,
        hotwords: tuple[str, ...] | list[str] | None = None,
    ) -> DoubaoStreamConnection:
        if not self.api_key and not (self.app_key and self.access_key):
            raise SpeechStreamProviderError(
                "流式语音识别服务尚未配置",
                code="ASR_STREAM_NOT_CONFIGURED",
                retryable=False,
                allow_fallback=True,
            )
        if not self.resource_id:
            raise SpeechStreamProviderError(
                "流式语音识别资源尚未配置",
                code="ASR_STREAM_NOT_CONFIGURED",
                retryable=False,
                allow_fallback=True,
            )
        headers = self._build_headers()
        try:
            websocket = await self._connect_factory(
                self.ws_url,
                additional_headers=headers,
                open_timeout=max(1.0, self.timeout_seconds),
                max_size=4 * 1024 * 1024,
            )
        except Exception as exc:  # noqa: BLE001
            raise SpeechStreamProviderError(
                "流式语音服务暂时不可用，请稍后重试",
                code="ASR_STREAM_UNAVAILABLE",
                retryable=True,
                allow_fallback=True,
            ) from exc

        payload: dict[str, Any] = {
            "user": {"uid": user_id},
            "audio": {
                "format": "pcm",
                "codec": "raw",
                "rate": 16000,
                "bits": 16,
                "channel": 1,
            },
            "request": {
                "model_name": self.model,
                "enable_itn": True,
                "enable_punc": True,
                "enable_ddc": False,
                "show_utterances": True,
                "result_type": "full",
            },
        }
        words = [word for word in (hotwords or ()) if word.strip()]
        if words:
            payload["request"]["corpus"] = {
                "context": json.dumps(
                    {"hotwords": [{"word": word} for word in words]},
                    ensure_ascii=False,
                )
            }
        try:
            await websocket.send(encode_full_client_request(payload))
        except Exception as exc:  # noqa: BLE001
            try:
                await websocket.close()
            except Exception:  # noqa: BLE001
                pass
            raise SpeechStreamProviderError(
                "流式语音连接建立失败",
                code="ASR_STREAM_UNAVAILABLE",
                retryable=True,
                allow_fallback=True,
            ) from exc
        return DoubaoStreamConnection(websocket, model=self.model)

