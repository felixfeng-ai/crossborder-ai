"""直接生成入口、今日输入与任务结算的统一报价契约测试。"""

import io
import json
import uuid
from datetime import datetime, timezone

import pytest
from httpx import AsyncClient
from PIL import Image
from sqlalchemy import func, select

from app.core.config import settings
from app.models.agent_task import AgentTask
from app.models.batch_job import BatchJob
from app.models.credit_transaction import CreditTransaction
from app.models.execution_quote import ExecutionQuote
from app.models.image_asset import ImageAsset
from app.models.image_generation_task import ImageGenerationTask
from app.models.marketing_video import MarketingVideoProject, MarketingVideoShot
from app.models.user import User
from app.models.video_generation_task import VideoGenerationTask
from app.routers import batch as batch_router
from app.routers import images as images_router
from app.services import provider_config
from app.services.ai.deepseek import DeepSeekService
from app.services.execution_quote_service import issue_execution_quote
from app.services.image_task_executor import _charge_completed_image_task
from app.services.plan_service import activate_paid_plan
from app.services.video_quality import estimate_quality_credits
from app.services.workspaces import ensure_personal_workspace


def _image_bytes() -> bytes:
    output = io.BytesIO()
    Image.new("RGB", (320, 320), (180, 140, 80)).save(output, format="PNG")
    return output.getvalue()


async def _register_paid(
    client: AsyncClient,
    db_session,
    *,
    email: str,
    plan: str,
) -> tuple[dict[str, str], User]:
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@")[0],
            "password": "testpass123",
        },
    )
    assert response.status_code == 201, response.text
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    await activate_paid_plan(db_session, user, plan, source="test_activation")
    await db_session.commit()
    return headers, user


async def _seed_asset(
    db_session,
    tmp_path,
    monkeypatch,
    user: User,
) -> ImageAsset:
    monkeypatch.setattr(settings, "IMAGE_STORAGE_DIR", str(tmp_path))
    storage_key = f"{user.id}/{uuid.uuid4()}.png"
    path = tmp_path / storage_key
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(_image_bytes())
    asset = ImageAsset(
        user_id=user.id,
        name="测试商品",
        kind="upload",
        storage_key=storage_key,
        content_type="image/png",
        width=320,
        height=320,
        file_size=path.stat().st_size,
        created_at=datetime.now(timezone.utc),
    )
    db_session.add(asset)
    await db_session.flush()
    return asset


async def _create_confirmed_quote(
    client: AsyncClient,
    headers: dict[str, str],
    *,
    capability: str,
    target_id: str = "",
    parameters: dict,
) -> dict:
    created = await client.post(
        "/api/v1/execution-quotes",
        json={
            "capability": capability,
            "target_id": target_id,
            "parameters": parameters,
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    quote = created.json()
    confirmed = await client.post(
        f"/api/v1/execution-quotes/{quote['id']}/confirm",
        headers=headers,
    )
    assert confirmed.status_code == 200, confirmed.text
    return quote


@pytest.mark.asyncio
async def test_direct_video_quote_excludes_agent_reserve(
    client: AsyncClient,
    db_session,
):
    _, user = await _register_paid(
        client,
        db_session,
        email="quote-direct-video-price@example.com",
        plan="professional",
    )
    workspace = await ensure_personal_workspace(db_session, user)
    parameters = {"quality_tier": "draft", "duration": 4}
    direct = await issue_execution_quote(
        db_session,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_direct_video",
        target_id="asset-1",
        parameters=parameters,
    )
    agent_tool = await issue_execution_quote(
        db_session,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_product_video",
        target_id="asset-1",
        parameters=parameters,
    )

    expected_video = estimate_quality_credits("draft", 4)
    assert direct.total_credits == expected_video
    assert agent_tool.total_credits == expected_video + 1


@pytest.mark.asyncio
async def test_image_generate_consumes_quote_and_writes_ledger_link(
    client: AsyncClient,
    db_session,
    monkeypatch,
):
    headers, user = await _register_paid(
        client,
        db_session,
        email="quote-image-entry@example.com",
        plan="professional",
    )
    monkeypatch.setattr(settings, "ALIYUN_DASHSCOPE_API_KEY", "test-image-key")
    monkeypatch.setattr(settings, "REPLICATE_API_KEY", "")

    async def noop(*args, **kwargs):
        return None

    monkeypatch.setattr(images_router, "_execute_image_task", noop)
    parameters = {
        "mode": "free_creation",
        "quality_tier": "fast",
        "num_outputs": 1,
        "reference_asset_ids": [],
    }
    quote = await _create_confirmed_quote(
        client,
        headers,
        capability="media.generate_image",
        parameters=parameters,
    )
    response = await client.post(
        "/api/v1/images/generate",
        json={
            "prompt": "白底商品主图",
            "mode": "free_creation",
            "quality_tier": "fast",
            "num_outputs": 1,
            "reference_asset_ids": [],
        },
        headers={
            **headers,
            "X-Client-Version": "web-1.0.0",
            "X-Device-Platform": "web",
            "X-Execution-Quote-Id": quote["id"],
        },
    )
    assert response.status_code == 200, response.text
    task = await db_session.get(
        ImageGenerationTask,
        uuid.UUID(response.json()["task_id"]),
    )
    assert task is not None
    assert task.execution_quote_id == uuid.UUID(quote["id"])
    stored_quote = await db_session.get(
        ExecutionQuote,
        uuid.UUID(quote["id"]),
    )
    assert stored_quote is not None
    assert stored_quote.status == "consumed"
    assert stored_quote.reference_type == "image_generation_task"

    task.status = "completed"
    await db_session.flush()
    await _charge_completed_image_task(db_session, task.id)
    transaction = (
        await db_session.execute(
            select(CreditTransaction).where(
                CreditTransaction.quote_id == uuid.UUID(quote["id"])
            )
        )
    ).scalar_one()
    assert transaction.delta == -quote["total_credits"]
    await db_session.refresh(user)
    assert user.credits == quote["available_credits"] - quote["total_credits"]


@pytest.mark.asyncio
async def test_direct_video_entry_consumes_quote_and_records_task(
    client: AsyncClient,
    db_session,
    tmp_path,
    monkeypatch,
):
    headers, user = await _register_paid(
        client,
        db_session,
        email="quote-video-entry@example.com",
        plan="professional",
    )
    asset = await _seed_asset(db_session, tmp_path, monkeypatch, user)
    monkeypatch.setattr(settings, "MINIMAX_API_KEY", "test-video-key")
    provider_config.clear_cache()

    async def fake_submit(**kwargs):
        return "provider-quote-task"

    monkeypatch.setattr(
        "app.services.video_provider.submit_minimax_video",
        fake_submit,
    )
    parameters = {"quality_tier": "draft", "duration": 4}
    quote = await _create_confirmed_quote(
        client,
        headers,
        capability="media.generate_direct_video",
        target_id=str(asset.id),
        parameters=parameters,
    )
    response = await client.post(
        "/api/v1/videos/generate",
        json={
            "source_asset_id": str(asset.id),
            "prompt": "镜头缓慢推进商品",
            "template_id": "clean_product",
            "quality_tier": "draft",
            "style_preset": "commerce_showcase",
            "duration": 4,
            "ratio": "9:16",
        },
        headers={
            **headers,
            "X-Client-Version": "web-1.0.0",
            "X-Device-Platform": "web",
            "Idempotency-Key": f"quote-video-{uuid.uuid4()}",
            "X-Execution-Quote-Id": quote["id"],
        },
    )
    assert response.status_code == 202, response.text
    task = await db_session.get(
        VideoGenerationTask,
        uuid.UUID(response.json()["id"]),
    )
    assert task is not None
    assert task.execution_quote_id == uuid.UUID(quote["id"])
    stored_quote = await db_session.get(
        ExecutionQuote,
        uuid.UUID(quote["id"]),
    )
    assert stored_quote is not None
    assert stored_quote.status == "consumed"
    transaction = (
        await db_session.execute(
            select(CreditTransaction).where(
                CreditTransaction.quote_id == uuid.UUID(quote["id"])
            )
        )
    ).scalar_one()
    assert transaction.delta == -quote["total_credits"]
    provider_config.clear_cache()


@pytest.mark.asyncio
async def test_mobile_today_input_consumes_agent_turn_quote(
    client: AsyncClient,
    db_session,
):
    headers, user = await _register_paid(
        client,
        db_session,
        email="quote-mobile-turn@example.com",
        plan="standard",
    )
    workspace = await ensure_personal_workspace(db_session, user)
    text = "整理今天需要优先处理的跨境任务"
    parameters = {
        "input_type": "text",
        "text": text,
        "source_url": "",
        "asset_ids": [],
        "audio_asset_id": "",
    }
    quote = await _create_confirmed_quote(
        client,
        headers,
        capability="agent.turn",
        target_id=str(workspace.id),
        parameters=parameters,
    )
    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        json={
            "input_type": "text",
            "text": text,
            "execution_quote_id": quote["id"],
        },
        headers={
            **headers,
            "X-Client-Version": "web-1.0.0",
            "X-Device-Platform": "web",
            "Idempotency-Key": f"quote-turn-{uuid.uuid4()}",
        },
    )
    assert response.status_code == 202, response.text
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.execution_quote_id == uuid.UUID(quote["id"])
            )
        )
    ).scalar_one()
    stored_quote = await db_session.get(
        ExecutionQuote,
        uuid.UUID(quote["id"]),
    )
    assert stored_quote is not None
    assert stored_quote.status == "consumed"
    assert stored_quote.reference_type == "agent_task"
    assert stored_quote.reference_id == str(task.id)


@pytest.mark.asyncio
async def test_batch_ai_consumes_quote_and_links_failed_rows(
    client: AsyncClient,
    db_session,
    monkeypatch,
):
    headers, _ = await _register_paid(
        client,
        db_session,
        email="quote-batch-entry@example.com",
        plan="standard",
    )
    csv_text = (
        "title,url,price,description\n"
        "商品A,https://detail.1688.com/offer/quote-a.html,19.9,描述A\n"
        "商品B,https://detail.1688.com/offer/quote-b.html,29.9,描述B\n"
    )
    uploaded = await client.post(
        "/api/v1/batch/upload",
        files={"file": ("quote-batch.csv", csv_text.encode("utf-8"), "text/csv")},
        headers=headers,
    )
    assert uploaded.status_code == 200, uploaded.text
    quote = await _create_confirmed_quote(
        client,
        headers,
        capability="batch.ai_listing",
        target_id="pending",
        parameters={},
    )

    async def fake_generate(self, *args, **kwargs):
        return "Optimized product title"

    async def fake_description(self, *args, **kwargs):
        return "Optimized product description"

    async def fake_bullets(self, *args, **kwargs):
        return ["Benefit one", "Benefit two"]

    monkeypatch.setattr(DeepSeekService, "generate", fake_generate)
    monkeypatch.setattr(
        DeepSeekService,
        "generate_product_description",
        fake_description,
    )
    monkeypatch.setattr(
        DeepSeekService,
        "generate_bullet_points",
        fake_bullets,
    )
    original_create = batch_router._create_product_from_job
    calls = 0

    async def flaky_create(*args, **kwargs):
        nonlocal calls
        calls += 1
        if calls == 2:
            raise RuntimeError("simulated batch row failure")
        return await original_create(*args, **kwargs)

    monkeypatch.setattr(
        batch_router,
        "_create_product_from_job",
        flaky_create,
    )
    response = await client.post(
        "/api/v1/batch/process-ai",
        headers={
            **headers,
            "X-Client-Version": "web-1.0.0",
            "X-Device-Platform": "web",
            "X-Execution-Quote-Id": quote["id"],
        },
    )
    assert response.status_code == 200, response.text
    statuses = sorted(item["status"] for item in response.json()["results"])
    assert statuses == ["failed", "success"]

    jobs = (
        await db_session.execute(
            select(BatchJob).where(
                BatchJob.execution_quote_id == uuid.UUID(quote["id"])
            )
        )
    ).scalars().all()
    assert sorted(job.status for job in jobs) == ["failed", "processed"]
    transaction = (
        await db_session.execute(
            select(CreditTransaction).where(
                CreditTransaction.quote_id == uuid.UUID(quote["id"])
            )
        )
    ).scalar_one()
    assert transaction.delta == -1


@pytest.mark.asyncio
async def test_marketing_render_consumes_quote_and_writes_project_link(
    client: AsyncClient,
    db_session,
    tmp_path,
    monkeypatch,
):
    headers, user = await _register_paid(
        client,
        db_session,
        email="quote-marketing-render@example.com",
        plan="professional",
    )
    workspace = await ensure_personal_workspace(db_session, user)
    asset = await _seed_asset(db_session, tmp_path, monkeypatch, user)
    monkeypatch.setattr(settings, "MINIMAX_API_KEY", "test-marketing-key")
    provider_config.clear_cache()

    project = MarketingVideoProject(
        user_id=user.id,
        workspace_id=workspace.id,
        source_asset_id=asset.id,
        quality_tier="draft",
        provider="minimax",
        style_preset="commerce_showcase",
        credits_per_second=3,
        title="营销成片测试",
        product_name="测试商品",
        idea="突出商品卖点",
        platform="tiktok",
        market="US",
        language="en",
        duration=4,
        template_id="presenter_demo",
        mode="creative",
        model="MiniMax-H3-Lite",
        resolution="480P",
        status="brief_ready",
        brief_json=json.dumps({"title": "Test brief"}),
        credits_estimated=24,
    )
    db_session.add(project)
    await db_session.flush()
    shot = MarketingVideoShot(
        project_id=project.id,
        position=1,
        title="Hook",
        purpose="hook",
        prompt="presenter demonstrates the product",
        duration=4,
        status="planned",
    )
    db_session.add(shot)
    await db_session.flush()

    async def fake_submit(db, task):
        task.provider_task_id = f"marketing-{task.id}"
        task.provider_status = "queued"
        task.status = "running"
        await db.flush()
        return task.provider_task_id

    monkeypatch.setattr(
        "app.services.marketing_video_executor.submit_video_task",
        fake_submit,
    )
    quote = await _create_confirmed_quote(
        client,
        headers,
        capability="marketing.video_render",
        target_id=str(project.id),
        parameters={},
    )
    assert quote["total_credits"] == project.credits_estimated
    response = await client.post(
        f"/api/v1/marketing-videos/projects/{project.id}/render",
        headers={
            **headers,
            "X-Client-Version": "web-1.0.0",
            "X-Device-Platform": "web",
            "X-Execution-Quote-Id": quote["id"],
        },
    )
    assert response.status_code == 202, response.text
    stored_project = await db_session.get(MarketingVideoProject, project.id)
    assert stored_project is not None
    assert stored_project.execution_quote_id == uuid.UUID(quote["id"])
    stored_quote = await db_session.get(
        ExecutionQuote,
        uuid.UUID(quote["id"]),
    )
    assert stored_quote is not None
    assert stored_quote.status == "consumed"
    transaction_count = await db_session.scalar(
        select(func.count(CreditTransaction.id)).where(
            CreditTransaction.quote_id == uuid.UUID(quote["id"])
        )
    )
    assert transaction_count == 1
    provider_config.clear_cache()


@pytest.mark.asyncio
async def test_web_paid_entries_require_execution_quote(client: AsyncClient, db_session):
    """旧缓存 Web 页面不能绕过报价直接触发付费任务。"""

    headers, user = await _register_paid(
        client,
        db_session,
        email="quote-web-enforcement@example.com",
        plan="professional",
    )
    workspace = await ensure_personal_workspace(db_session, user)
    web_headers = {
        **headers,
        "X-Client-Version": "web-1.0.0",
        "X-Device-Platform": "web",
    }

    responses = [
        await client.post(
            "/api/v1/images/generate",
            json={
                "prompt": "白底商品主图",
                "mode": "free_creation",
                "quality_tier": "fast",
                "num_outputs": 1,
            },
            headers=web_headers,
        ),
        await client.post(
            "/api/v1/videos/generate",
            json={
                "source_asset_id": str(uuid.uuid4()),
                "prompt": "商品镜头",
                "template_id": "clean_product",
                "quality_tier": "draft",
                "duration": 4,
                "ratio": "9:16",
            },
            headers=web_headers,
        ),
        await client.post(
            "/api/v1/batch/process-ai",
            headers=web_headers,
        ),
        await client.post(
            f"/api/v1/marketing-videos/projects/{uuid.uuid4()}/render",
            headers=web_headers,
        ),
        await client.post(
            f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
            json={"input_type": "text", "text": "整理今天的待办"},
            headers={
                **web_headers,
                "Idempotency-Key": f"web-enforcement-{uuid.uuid4()}",
            },
        ),
    ]
    for response in responses:
        assert response.status_code == 428, response.text
        assert "刷新" in response.json()["detail"]
