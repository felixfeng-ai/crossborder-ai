"""手动待办 AI 分析的安全边界测试。"""

import json
from datetime import datetime, timedelta
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.models.agent_work import WorkItem
from app.models.user import User
from app.services import provider_config


async def _create_todo(client, headers, workspace_id: str, title: str):
    today = datetime.now(ZoneInfo("Asia/Shanghai")).date()
    return await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos",
        headers={**headers, "Idempotency-Key": str(uuid4())},
        json={
            "title": title,
            "notes": "周五前需要回复供应商。",
            "due_date": (today + timedelta(days=1)).isoformat(),
        },
    )


@pytest.mark.asyncio
async def test_manual_todo_analysis_returns_sanitized_suggestions(
    client,
    db_session,
    auth_headers,
    monkeypatch,
):
    bootstrap = await client.get("/api/mobile/v1/bootstrap", headers=auth_headers)
    workspace_id = bootstrap.json()["workspaces"][0]["id"]
    created = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        "跟进工厂打样",
    )
    assert created.status_code == 201, created.text
    todo = created.json()

    monkeypatch.setattr(settings, "DEEPSEEK_API_KEY", "test-key")
    provider_config.clear_cache()

    async def fake_generate(_self, **_kwargs):
        return json.dumps(
            {
                "summary": "跟进工厂打样，确认样品完成时间。",
                "category": "supplier",
                "suggested_priority": "attention",
                "related_product_id": str(uuid4()),
                "related_campaign_id": None,
                "checklist": ["确认当前进度", "核对样品要求"],
                "suggested_agent_prompt": "请整理供应商跟进要点，先不要发送消息。",
                "confidence": 0.86,
            },
            ensure_ascii=False,
        )

    monkeypatch.setattr(
        "app.services.manual_todo_analysis.DeepSeekService.generate",
        fake_generate,
    )
    user = (
        await db_session.execute(
            select(User).where(User.email == "test@example.com")
        )
    ).scalar_one()
    initial_credits = user.credits
    item_row = (
        await db_session.execute(
            select(WorkItem).where(WorkItem.id == UUID(todo["work_item_id"]))
        )
    ).scalar_one()
    initial_version = item_row.version

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos/{todo['id']}/analyze",
        headers=auth_headers,
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["analysis"]["provider"] == "deepseek"
    assert body["analysis"]["category"] == "supplier"
    # 不存在的商品 ID 必须被丢弃，不能保存为关联事实。
    assert body["analysis"]["related_product_id"] is None
    assert body["analysis"]["suggested_priority"] == "attention"
    assert body["version"] == initial_version
    await db_session.refresh(user)
    assert user.credits == initial_credits


@pytest.mark.asyncio
async def test_manual_todo_analysis_falls_back_when_model_output_invalid(
    client,
    auth_headers,
    monkeypatch,
):
    bootstrap = await client.get("/api/mobile/v1/bootstrap", headers=auth_headers)
    workspace_id = bootstrap.json()["workspaces"][0]["id"]
    created = await _create_todo(
        client,
        auth_headers,
        workspace_id,
        "检查低库存并补货",
    )
    assert created.status_code == 201

    monkeypatch.setattr(settings, "DEEPSEEK_API_KEY", "test-key")
    provider_config.clear_cache()

    async def fake_generate(_self, **_kwargs):
        return "这不是 JSON"

    monkeypatch.setattr(
        "app.services.manual_todo_analysis.DeepSeekService.generate",
        fake_generate,
    )
    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace_id}/manual-todos/"
        f"{created.json()['id']}/analyze",
        headers=auth_headers,
    )

    assert response.status_code == 200, response.text
    analysis = response.json()["analysis"]
    assert analysis["status"] == "completed"
    assert analysis["provider"] == "rules"
    assert analysis["category"] == "inventory"
    assert response.json()["title"] == "检查低库存并补货"
