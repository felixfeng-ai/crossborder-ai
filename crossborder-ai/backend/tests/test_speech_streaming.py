"""第二阶段流式语音协议、Provider 与会话编排测试。"""

import asyncio
import gzip
import json
import struct
from uuid import UUID

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.core.security import decode_token_safe
from app.models.audio_asset import AudioAsset
from app.services import speech_stream_provider as provider_module
from app.services import speech_streaming as streaming_module
from app.services.speech_stream_provider import (
    SpeechStreamProviderError,
    StreamProviderEvent,
    decode_server_frame,
    encode_audio_request,
    encode_full_client_request,
)


def _build_server_frame(
    payload: dict,
    *,
    sequence: int = 1,
    last: bool = False,
) -> bytes:
    """按火山流式 ASR 二进制协议构造测试响应帧。"""

    body = gzip.compress(json.dumps(payload).encode("utf-8"))
    header = bytes(
        [
            0x11,
            0x90 | (0x03 if last else 0x01),
            0x11,
            0x00,
        ]
    )
    return (
        header
        + struct.pack(">i", sequence)
        + struct.pack(">I", len(body))
        + body
    )


def _build_error_frame(code: int, message: str) -> bytes:
    body = message.encode("utf-8")
    return (
        bytes([0x11, 0xF0, 0x00, 0x00])
        + struct.pack(">I", code)
        + struct.pack(">I", len(body))
        + body
    )


def _decode_client_request(frame: bytes) -> tuple[dict, bytes]:
    """解出客户端 full request 的 header 与 gzip JSON。"""

    assert frame[:4] == bytes([0x11, 0x10, 0x11, 0x00])
    size = struct.unpack(">I", frame[4:8])[0]
    assert len(frame[8:]) == size
    return json.loads(gzip.decompress(frame[8:])), frame[:4]


def _decode_audio_request(frame: bytes) -> tuple[int, bytes, bytes]:
    """解出 audio-only 请求的 header、带符号序号和音频字节。"""

    header = frame[:4]
    sequence = struct.unpack(">i", frame[4:8])[0]
    size = struct.unpack(">I", frame[8:12])[0]
    return sequence, gzip.decompress(frame[12:]), header


def test_doubao_stream_codec_roundtrip() -> None:
    payload = {
        "audio": {
            "format": "pcm",
            "codec": "raw",
            "rate": 16000,
            "bits": 16,
            "channel": 1,
        },
        "request": {"model_name": "bigmodel"},
    }
    decoded, header = _decode_client_request(
        encode_full_client_request(payload)
    )
    assert header == bytes([0x11, 0x10, 0x11, 0x00])
    assert decoded["request"]["model_name"] == "bigmodel"

    pcm = b"\x01\x02" * 1600
    first_sequence, first_audio, first_header = _decode_audio_request(
        encode_audio_request(2, pcm, last=False)
    )
    assert first_sequence == 2
    assert first_audio == pcm
    assert first_header[1] == 0x21

    last_sequence, last_audio, last_header = _decode_audio_request(
        encode_audio_request(3, pcm, last=True)
    )
    assert last_sequence == -3
    assert last_audio == pcm
    assert last_header[1] == 0x23

    frame = decode_server_frame(
        _build_server_frame(
            {"result": {"text": "帮我看看今天的订单"}},
            sequence=2,
            last=False,
        )
    )
    assert frame.sequence == 2
    assert frame.is_final is False
    assert frame.payload["result"]["text"] == "帮我看看今天的订单"


def test_doubao_stream_error_frame_and_text_variants() -> None:
    error = decode_server_frame(_build_error_frame(45000002, "empty audio"))
    assert error.error_code == 45000002
    assert error.error_message == "empty audio"

    text = provider_module.extract_stream_text(
        {
            "result": [
                {"text": "第一句"},
                {"utterances": [{"text": "第二句"}]},
            ]
        }
    )
    assert text == "第一句第二句"
    assert (
        provider_module.extract_stream_text(
            {"result": {"utterances": [{"text": "分句"}]}}
        )
        == "分句"
    )


def test_voice_stream_accumulator_and_wav_header() -> None:
    from app.services.speech_transcription import (
        SpeechErrorCode,
        SpeechTranscriptionError,
    )

    accumulator = streaming_module.VoiceStreamAccumulator(
        max_bytes=8,
        sample_rate=16000,
        channels=1,
    )
    accumulator.append(b"\x00\x01")
    accumulator.append(b"\x02\x03")
    wav = accumulator.to_wav()
    assert wav[:4] == b"RIFF"
    assert wav[8:12] == b"WAVE"
    assert wav[-4:] == b"\x00\x01\x02\x03"
    assert accumulator.duration_ms == 1

    with pytest.raises(SpeechTranscriptionError) as exc_info:
        accumulator.append(b"12345")
    assert exc_info.value.code == SpeechErrorCode.AUDIO_TOO_LARGE


@pytest.mark.asyncio
async def test_doubao_stream_provider_connects_with_headers_and_parses_events() -> None:
    """Provider 只通过可注入 connect 工厂测试，不访问真实外网。"""

    class FakeUpstream:
        def __init__(self) -> None:
            self.sent: list[bytes] = []
            self.closed = False
            self.incoming: asyncio.Queue[bytes] = asyncio.Queue()

        async def send(self, frame: bytes) -> None:
            self.sent.append(frame)

        async def recv(self) -> bytes:
            return await self.incoming.get()

        async def close(self) -> None:
            self.closed = True

    upstream = FakeUpstream()
    captured: dict = {}

    async def connect(url: str, **kwargs):
        captured["url"] = url
        captured.update(kwargs)
        return upstream

    provider = provider_module.DoubaoStreamingProvider(
        api_key="test-stream-key",
        ws_url="wss://stream.example/api/v3/sauc/bigmodel_async",
        resource_id="volc.seedasr.sauc.concurrent",
        connect_factory=connect,
    )
    connection = await provider.connect(
        user_id="user-1",
        hotwords=("Shopify", "SKU"),
    )
    assert captured["url"].endswith("/bigmodel_async")
    headers = dict(captured["additional_headers"])
    assert headers["X-Api-Key"] == "test-stream-key"
    assert headers["X-Api-Resource-Id"] == "volc.seedasr.sauc.concurrent"
    assert "X-Api-Connect-Id" in headers

    full_payload, _ = _decode_client_request(upstream.sent[0])
    assert full_payload["audio"]["rate"] == 16000
    assert full_payload["audio"]["format"] == "pcm"
    assert "hotwords" in full_payload["request"]["corpus"]["context"]

    await connection.send_audio(b"\x00\x01" * 1600, last=False)
    sequence, _, _ = _decode_audio_request(upstream.sent[1])
    assert sequence == 2

    upstream.incoming.put_nowait(
        _build_server_frame(
            {"result": {"text": "帮我看看"}},
            sequence=2,
            last=False,
        )
    )
    partial = await connection.receive()
    assert partial.text == "帮我看看"
    assert partial.is_final is False

    upstream.incoming.put_nowait(
        _build_server_frame(
            {"result": {"text": "帮我看看今天的订单"}},
            sequence=3,
            last=True,
        )
    )
    final = await connection.receive()
    assert final.text == "帮我看看今天的订单"
    assert final.is_final is True
    assert final.provider == "doubao_stream_asr"
    await connection.close()
    assert upstream.closed is True


@pytest.mark.asyncio
async def test_doubao_stream_provider_error_mapping_variants() -> None:
    class ErrorUpstream:
        def __init__(self, frames: list[bytes]) -> None:
            self.frames = frames
            self.closed = False

        async def send(self, frame: bytes) -> None:
            del frame

        async def recv(self) -> bytes:
            return self.frames.pop(0)

        async def close(self) -> None:
            self.closed = True

    mapping = {
        45000002: ("NO_SPEECH", False, False),
        45000151: ("AUDIO_INVALID", False, False),
        55000031: ("ASR_STREAM_UNAVAILABLE", True, True),
    }
    for code, expected in mapping.items():
        upstream = ErrorUpstream([_build_error_frame(code, "provider detail")])
        connection = provider_module.DoubaoStreamConnection(
            upstream,
            model="bigmodel",
        )
        with pytest.raises(SpeechStreamProviderError) as exc_info:
            await connection.receive()
        assert (
            exc_info.value.code,
            exc_info.value.retryable,
            exc_info.value.allow_fallback,
        ) == expected
        await connection.close()
        assert upstream.closed is True


@pytest.mark.asyncio
async def test_doubao_stream_provider_rejects_bad_config_and_connection() -> None:
    with pytest.raises(SpeechStreamProviderError) as missing:
        await provider_module.DoubaoStreamingProvider().connect(
            user_id="u-1",
            hotwords=[],
        )
    assert missing.value.code == "ASR_STREAM_NOT_CONFIGURED"

    async def broken_connect(*_args, **_kwargs):
        raise OSError("network down")

    with pytest.raises(SpeechStreamProviderError) as unavailable:
        await provider_module.DoubaoStreamingProvider(
            api_key="key",
            connect_factory=broken_connect,
        ).connect(user_id="u-1", hotwords=[])
    assert unavailable.value.code == "ASR_STREAM_UNAVAILABLE"
    assert unavailable.value.allow_fallback is True


@pytest.mark.asyncio
async def test_doubao_stream_provider_send_and_receive_disconnect() -> None:
    class BrokenUpstream:
        async def send(self, _frame: bytes) -> None:
            raise OSError("send failed")

        async def recv(self) -> bytes:
            raise OSError("recv failed")

        async def close(self) -> None:
            return None

    connection = provider_module.DoubaoStreamConnection(
        BrokenUpstream(),
        model="bigmodel",
    )
    with pytest.raises(SpeechStreamProviderError) as send_error:
        await connection.send_audio(b"\x00\x01", last=False)
    assert send_error.value.code == "ASR_STREAM_UNAVAILABLE"
    with pytest.raises(SpeechStreamProviderError) as recv_error:
        await connection.receive()
    assert recv_error.value.code == "ASR_STREAM_UNAVAILABLE"


class FakeClientWebSocket:
    def __init__(self, incoming: list[object]) -> None:
        self.incoming: asyncio.Queue[object] = asyncio.Queue()
        for item in incoming:
            self.incoming.put_nowait(item)
        self.sent_json: list[dict] = []
        self.closed = False

    async def send_json(self, payload: dict) -> None:
        self.sent_json.append(payload)

    async def receive(self) -> dict:
        item = await self.incoming.get()
        if item is None:
            return {"type": "websocket.disconnect", "code": 1000}
        if isinstance(item, bytes):
            return {"type": "websocket.receive", "bytes": item}
        return {
            "type": "websocket.receive",
            "text": json.dumps(item, ensure_ascii=False),
        }

    async def close(self, code: int = 1000) -> None:
        self.closed = True


class FakeStreamConnection:
    def __init__(self, events: list[StreamProviderEvent | Exception]) -> None:
        self.events: asyncio.Queue[StreamProviderEvent | Exception] = (
            asyncio.Queue()
        )
        for event in events:
            self.events.put_nowait(event)
        self.audio: list[tuple[bytes, bool]] = []
        self.closed = False

    async def send_audio(self, audio: bytes, *, last: bool = False) -> None:
        self.audio.append((audio, last))

    async def receive(self) -> StreamProviderEvent:
        event = await self.events.get()
        if isinstance(event, Exception):
            raise event
        return event

    async def close(self) -> None:
        self.closed = True


async def _register_workspace(client, db_session, *, suffix: str):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": f"voice-stream-{suffix}@example.com",
            "username": f"voice-stream-{suffix}",
            "password": "testpass123",
        },
    )
    assert response.status_code == 201
    token = response.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}
    bootstrap = await client.get("/api/mobile/v1/bootstrap", headers=headers)
    assert bootstrap.status_code == 200
    workspace_id = UUID(bootstrap.json()["workspaces"][0]["id"])
    from app.models.user import User
    from sqlalchemy import select

    user = (
        await db_session.execute(
            select(User).where(User.email == f"voice-stream-{suffix}@example.com")
        )
    ).scalar_one()
    return headers, workspace_id, user.id


@pytest.mark.asyncio
async def test_stream_partial_final_persists_audio_asset(
    client,
    db_session,
    tmp_path,
    monkeypatch,
) -> None:
    headers, workspace_id, user_id = await _register_workspace(
        client,
        db_session,
        suffix="normal",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))
    pcm_one = b"\x01\x02" * 800
    pcm_two = b"\x03\x04" * 800
    websocket = FakeClientWebSocket(
        [pcm_one, pcm_two, {"type": "audio.end"}]
    )
    provider = FakeStreamConnection(
        [
            StreamProviderEvent(text="帮我看看", is_final=False),
            StreamProviderEvent(
                text="帮我看看今天的订单",
                is_final=True,
                language="zh",
            ),
        ]
    )

    await streaming_module.run_voice_stream_session(
        websocket,
        provider,
        db_session,
        workspace_id=workspace_id,
        user_id=user_id,
        session_id="stream-session-normal",
        final_timeout_seconds=2.0,
        idle_timeout_seconds=2.0,
        max_duration_seconds=60.0,
    )

    messages = websocket.sent_json
    assert messages[0]["type"] == "session.ready"
    assert any(
        item["type"] == "transcript.partial"
        and item["text"] == "帮我看看"
        for item in messages
    )
    final = next(item for item in messages if item["type"] == "transcript.final")
    assert final["transcript"] == "帮我看看今天的订单"
    assert final["provider"] == "doubao_stream_asr"
    assert final["asset_id"]
    assert provider.audio == [
        (pcm_one, False),
        (pcm_two, True),
    ]

    asset = await db_session.get(AudioAsset, UUID(final["asset_id"]))
    assert asset is not None
    assert asset.transcript == "帮我看看今天的订单"
    assert asset.content_type == "audio/wav"
    assert (tmp_path / asset.storage_key).is_file()


@pytest.mark.asyncio
async def test_stream_ping_unknown_frame_and_idle_timeout(
    client,
    db_session,
    tmp_path,
    monkeypatch,
) -> None:
    _, workspace_id, user_id = await _register_workspace(
        client,
        db_session,
        suffix="control",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))

    websocket = FakeClientWebSocket(
        [{"type": "ping"}, {"type": "not-supported"}]
    )
    await streaming_module.run_voice_stream_session(
        websocket,
        FakeStreamConnection([]),
        db_session,
        workspace_id=workspace_id,
        user_id=user_id,
        session_id="stream-session-control",
        final_timeout_seconds=0.1,
        idle_timeout_seconds=2.0,
        max_duration_seconds=60.0,
    )
    assert websocket.sent_json[1] == {"type": "pong"}
    assert any(
        item.get("code") == "INVALID_FRAME"
        for item in websocket.sent_json
        if item.get("type") == "stream.error"
    )

    idle = FakeClientWebSocket([])
    await streaming_module.run_voice_stream_session(
        idle,
        FakeStreamConnection([]),
        db_session,
        workspace_id=workspace_id,
        user_id=user_id,
        session_id="stream-session-idle",
        final_timeout_seconds=0.1,
        idle_timeout_seconds=0.01,
        max_duration_seconds=60.0,
    )
    assert any(
        item.get("code") == "STREAM_TIMEOUT"
        and item.get("fallback") == "batch"
        for item in idle.sent_json
    )


@pytest.mark.asyncio
async def test_stream_too_large_no_speech_and_storage_failure(
    client,
    db_session,
    tmp_path,
    monkeypatch,
) -> None:
    _, workspace_id, user_id = await _register_workspace(
        client,
        db_session,
        suffix="errors",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))

    oversized = FakeClientWebSocket([b"x" * 40000, {"type": "audio.end"}])
    await streaming_module.run_voice_stream_session(
        oversized,
        FakeStreamConnection([]),
        db_session,
        workspace_id=workspace_id,
        user_id=user_id,
        session_id="stream-session-large",
        final_timeout_seconds=0.1,
        idle_timeout_seconds=2.0,
        max_duration_seconds=1.0,
    )
    assert any(
        item.get("code") == "AUDIO_TOO_LARGE"
        and item.get("fallback") is None
        for item in oversized.sent_json
    )

    no_speech = FakeClientWebSocket([{"type": "audio.end"}])
    provider = FakeStreamConnection(
        [
            SpeechStreamProviderError(
                "没有检测到清晰的人声",
                code="NO_SPEECH",
                retryable=False,
                allow_fallback=False,
            )
        ]
    )
    await streaming_module.run_voice_stream_session(
        no_speech,
        provider,
        db_session,
        workspace_id=workspace_id,
        user_id=user_id,
        session_id="stream-session-empty",
        final_timeout_seconds=2.0,
        idle_timeout_seconds=2.0,
        max_duration_seconds=60.0,
    )
    assert any(
        item.get("code") == "NO_SPEECH"
        and item.get("fallback") is None
        for item in no_speech.sent_json
    )

    def broken_storage():
        raise RuntimeError("storage unavailable")

    monkeypatch.setattr(
        streaming_module,
        "get_audio_storage",
        broken_storage,
    )
    storage = FakeClientWebSocket(
        [b"\x01\x02" * 1600, {"type": "audio.end"}]
    )
    storage_provider = FakeStreamConnection(
        [
            StreamProviderEvent(
                text="需要保存的文本",
                is_final=True,
                language="zh",
            )
        ]
    )
    await streaming_module.run_voice_stream_session(
        storage,
        storage_provider,
        db_session,
        workspace_id=workspace_id,
        user_id=user_id,
        session_id="stream-session-storage",
        final_timeout_seconds=2.0,
        idle_timeout_seconds=2.0,
        max_duration_seconds=60.0,
    )
    assert any(
        item.get("code") == "AUDIO_STORAGE_UNAVAILABLE"
        and item.get("fallback") == "batch"
        for item in storage.sent_json
    )


@pytest.mark.asyncio
async def test_stream_cancel_creates_no_audio_asset(
    client,
    db_session,
    tmp_path,
    monkeypatch,
) -> None:
    _, workspace_id, user_id = await _register_workspace(
        client,
        db_session,
        suffix="cancel",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))
    websocket = FakeClientWebSocket(
        [b"\x01\x02" * 800, {"type": "audio.cancel"}]
    )
    provider = FakeStreamConnection([])

    await streaming_module.run_voice_stream_session(
        websocket,
        provider,
        db_session,
        workspace_id=workspace_id,
        user_id=user_id,
        session_id="stream-session-cancel",
        final_timeout_seconds=2.0,
        idle_timeout_seconds=2.0,
        max_duration_seconds=60.0,
    )

    assert provider.closed is True
    assert not any(
        item["type"] == "transcript.final" for item in websocket.sent_json
    )
    assets = (
        await db_session.execute(
            select(AudioAsset).where(AudioAsset.workspace_id == workspace_id)
        )
    ).scalars().all()
    assert assets == []


@pytest.mark.asyncio
async def test_stream_provider_error_advertises_batch_fallback(
    client,
    db_session,
    tmp_path,
    monkeypatch,
) -> None:
    _, workspace_id, user_id = await _register_workspace(
        client,
        db_session,
        suffix="fallback",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))
    websocket = FakeClientWebSocket([{"type": "audio.end"}])
    provider = FakeStreamConnection(
        [
            SpeechStreamProviderError(
                "流式语音服务暂时不可用",
                code="ASR_STREAM_UNAVAILABLE",
                retryable=True,
                allow_fallback=True,
            )
        ]
    )

    await streaming_module.run_voice_stream_session(
        websocket,
        provider,
        db_session,
        workspace_id=workspace_id,
        user_id=user_id,
        session_id="stream-session-fallback",
        final_timeout_seconds=2.0,
        idle_timeout_seconds=2.0,
        max_duration_seconds=60.0,
    )

    error = next(
        item for item in websocket.sent_json if item["type"] == "stream.error"
    )
    assert error["code"] == "ASR_STREAM_UNAVAILABLE"
    assert error["allow_fallback"] is True
    assert error["fallback"] == "batch"


@pytest.mark.asyncio
async def test_ticket_endpoint_issues_scoped_short_lived_token(
    client,
    db_session,
    monkeypatch,
) -> None:
    from app.routers import mobile_voice_stream
    from app.services import provider_config

    headers, workspace_id, user_id = await _register_workspace(
        client,
        db_session,
        suffix="ticket",
    )
    monkeypatch.setattr(
        mobile_voice_stream,
        "stream_provider_configured",
        lambda: True,
    )
    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/audio/stream-tickets",
        headers=headers,
    )
    assert response.status_code == 200
    payload = response.json()
    assert payload["ws_path"].endswith("/audio/stream")
    assert payload["subprotocol"] == "veyaship.voice.v1"
    assert payload["sample_rate"] == 16000
    assert payload["encoding"] == "pcm_s16le"
    claims = decode_token_safe(payload["ticket"])
    assert claims is not None
    assert claims["scope"] == "voice_stream"
    assert claims["sub"] == str(user_id)
    assert claims["workspace_id"] == str(workspace_id)
    assert claims["exp"] - claims["iat"] <= 60


@pytest.mark.asyncio
async def test_ticket_endpoint_returns_structured_not_configured(
    client,
    db_session,
    monkeypatch,
) -> None:
    from app.routers import mobile_voice_stream

    headers, workspace_id, _ = await _register_workspace(
        client,
        db_session,
        suffix="ticket-off",
    )
    monkeypatch.setattr(
        mobile_voice_stream,
        "stream_provider_configured",
        lambda: False,
    )
    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/audio/stream-tickets",
        headers=headers,
    )
    assert response.status_code == 503
    detail = response.json()["detail"]
    assert detail["code"] == "ASR_STREAM_NOT_CONFIGURED"
    assert detail["retryable"] is False
