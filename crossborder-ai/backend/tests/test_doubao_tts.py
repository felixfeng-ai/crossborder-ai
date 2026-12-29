"""火山/豆包 TTS 请求、SSE 音频解析与积分扣减契约测试。"""

import base64
import json

import httpx
import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models.marketing_video import MarketingVideoProject
from app.models.user import User
from app.services import provider_config
from app.services.doubao_tts import (
    DoubaoTTSNotConfigured,
    DoubaoTTSRequestError,
    build_doubao_tts_request,
    get_doubao_tts_capabilities,
    synthesize_doubao_tts,
)


@pytest.fixture(autouse=True)
def _clear_provider_cache():
    provider_config.clear_cache()
    yield
    provider_config.clear_cache()


def test_tts_capabilities_hide_internal_configuration(monkeypatch):
    """卖家可见原因不能暴露 GroupId、API Key 等服务端字段。"""

    monkeypatch.setattr(settings, "DOUBAO_TTS_API_KEY", None)
    monkeypatch.setattr(settings, "JIMENG_API_KEY", None)
    provider_config.clear_cache()

    capabilities = get_doubao_tts_capabilities()

    assert capabilities["enabled"] is False
    assert capabilities["provider"] == "doubao"
    assert capabilities["reason"] == "AI 配音暂不可用，请稍后重试"
    assert "GroupId" not in capabilities["reason"]
    assert "API Key" not in capabilities["reason"]


def test_tts_capabilities_reuse_jimeng_runtime_key(monkeypatch):
    """豆包 TTS 未单独配置 Key 时复用管理端即梦 Ark Key。"""

    monkeypatch.setattr(settings, "DOUBAO_TTS_API_KEY", None)
    monkeypatch.setattr(settings, "JIMENG_API_KEY", None)
    provider_config.clear_cache()
    provider_config._cache["jimeng"] = {"api_key": "runtime-ark-key"}

    capabilities = get_doubao_tts_capabilities()

    assert capabilities["enabled"] is True
    assert capabilities["provider"] == "doubao"
    assert capabilities["model"] == "seed-tts-2.0"


def test_tts_request_uses_v3_shape():
    """请求体必须符合豆包 V3 user + req_params 结构。"""

    payload = build_doubao_tts_request(
        text="  Make   every commute lighter.  ",
        voice_id="zh_female_shuangkuaisisi_moon_bigtts",
    )

    assert payload["user"]["uid"] == "veya-ship"
    assert payload["req_params"]["text"] == "Make every commute lighter."
    assert (
        payload["req_params"]["speaker"]
        == "zh_female_shuangkuaisisi_moon_bigtts"
    )
    assert payload["req_params"]["audio_params"] == {
        "format": "mp3",
        "sample_rate": 24_000,
    }


@pytest.mark.asyncio
async def test_synthesize_tts_parses_streamed_base64_audio(monkeypatch):
    """SSE 的多个 352 音频事件应拼接为完整 MP3，152 为正常完成。"""

    monkeypatch.setattr(settings, "DOUBAO_TTS_API_KEY", "tts-key")
    monkeypatch.setattr(settings, "JIMENG_API_KEY", None)
    provider_config.clear_cache()
    seen: dict[str, object] = {}
    first = base64.b64encode(b"ID3-one").decode()
    second = base64.b64encode(b"-two").decode()
    body = (
        "event: 352\n"
        f"data: {json.dumps({'code': 0, 'data': first})}\n\n"
        "event: 352\n"
        f"data: {json.dumps({'code': 0, 'data': second})}\n\n"
        "event: 152\n"
        'data: {"code":20000000,"message":"OK","data":null}\n\n'
    )

    def handler(request: httpx.Request) -> httpx.Response:
        seen["url"] = str(request.url)
        seen["api_key"] = request.headers.get("x-api-key")
        seen["resource_id"] = request.headers.get("x-api-resource-id")
        seen["payload"] = json.loads(request.content.decode())
        return httpx.Response(
            200,
            content=body.encode(),
            headers={"content-type": "text/event-stream"},
        )

    audio, content_type = await synthesize_doubao_tts(
        "Meet Terra",
        transport=httpx.MockTransport(handler),
    )

    assert audio == b"ID3-one-two"
    assert content_type == "audio/mpeg"
    assert str(seen["url"]).endswith("/api/v3/tts/unidirectional/sse")
    assert seen["api_key"] == "tts-key"
    assert seen["resource_id"] == "seed-tts-2.0"
    assert seen["payload"]["req_params"]["text"] == "Meet Terra"


@pytest.mark.asyncio
async def test_synthesize_tts_rejects_upstream_error(monkeypatch):
    """上游错误事件不能返回伪造音频。"""

    monkeypatch.setattr(settings, "DOUBAO_TTS_API_KEY", "tts-key")
    provider_config.clear_cache()

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(
            200,
            content=(
                "event: 153\n"
                'data: {"code":55000000,"message":"failed","data":null}\n\n'
            ).encode(),
            headers={"content-type": "text/event-stream"},
        )

    with pytest.raises(DoubaoTTSRequestError, match="AI 配音生成失败"):
        await synthesize_doubao_tts(
            "Meet Terra",
            transport=httpx.MockTransport(handler),
        )


@pytest.mark.asyncio
async def test_synthesize_tts_requires_key(monkeypatch):
    """缺少火山凭证时应在发起网络请求前明确拒绝。"""

    monkeypatch.setattr(settings, "DOUBAO_TTS_API_KEY", None)
    monkeypatch.setattr(settings, "JIMENG_API_KEY", None)
    provider_config.clear_cache()

    with pytest.raises(DoubaoTTSNotConfigured, match="暂不可用"):
        await synthesize_doubao_tts("Meet Terra")


@pytest.mark.asyncio
async def test_voiceover_endpoint_charges_once_after_success(
    client,
    db_session,
    auth_headers,
    monkeypatch,
):
    """只有豆包 TTS 成功后扣积分，且一次请求只扣一次。"""

    user = (
        await db_session.execute(select(User).where(User.email == "test@example.com"))
    ).scalar_one()
    user.credits = 30
    project = MarketingVideoProject(
        user_id=user.id,
        source_asset_id=None,
        title="Terra voice",
        product_name="Terra",
        idea="voiceover",
        platform="tiktok",
        market="US",
        language="en",
        duration=15,
        template_id="presenter_demo",
        model="MiniMax-H3-Lite",
        resolution="480P",
        status="brief_ready",
        brief_json='{"hook":"Meet Terra", "script":"One light layer.", "cta":"Shop now"}',
    )
    db_session.add(project)
    await db_session.flush()

    async def fake_synthesize(text):
        assert "Meet Terra" in text
        return b"ID3doubao-audio", "audio/mpeg"

    monkeypatch.setattr(
        "app.routers.marketing_videos.synthesize_doubao_tts",
        fake_synthesize,
    )

    response = await client.post(
        f"/api/v1/marketing-videos/projects/{project.id}/voiceover",
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.content == b"ID3doubao-audio"
    assert response.headers["x-credits-charged"] == "3"
    await db_session.refresh(user)
    assert user.credits == 27


@pytest.mark.asyncio
async def test_voiceover_unavailable_does_not_charge_or_leak_fields(
    client,
    db_session,
    auth_headers,
    monkeypatch,
):
    """配音不可用时不扣积分，也不向前端返回内部配置字段。"""

    user = (
        await db_session.execute(select(User).where(User.email == "test@example.com"))
    ).scalar_one()
    user.credits = 30
    project = MarketingVideoProject(
        user_id=user.id,
        source_asset_id=None,
        title="Terra voice",
        product_name="Terra",
        idea="voiceover",
        platform="tiktok",
        market="US",
        language="en",
        duration=15,
        template_id="presenter_demo",
        model="MiniMax-H3-Lite",
        resolution="480P",
        status="brief_ready",
        brief_json='{"script":"One light layer."}',
    )
    db_session.add(project)
    await db_session.flush()
    monkeypatch.setattr(settings, "DOUBAO_TTS_API_KEY", None)
    monkeypatch.setattr(settings, "JIMENG_API_KEY", None)
    provider_config.clear_cache()

    response = await client.post(
        f"/api/v1/marketing-videos/projects/{project.id}/voiceover",
        headers=auth_headers,
    )

    assert response.status_code == 503
    assert response.json()["detail"] == "AI 配音暂不可用，请稍后重试"
    assert "GroupId" not in response.text
    assert "API Key" not in response.text
    await db_session.refresh(user)
    assert user.credits == 30
