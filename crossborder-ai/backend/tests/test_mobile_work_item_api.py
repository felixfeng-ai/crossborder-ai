"""移动端工作区、时间线和命令接口测试。"""

import io
import json
import uuid
from datetime import date, datetime, timezone

import pytest
from PIL import Image
from sqlalchemy import select
from uuid import UUID

from app.models.user import User
from app.models.audio_asset import AudioAsset
from app.models.agent_work import AgentTurn, AgentTurnInput, WorkItem
from app.models.action_run import ActionRun
from app.models.agent_task import AgentTask
from app.models.conversation import Conversation, ConversationMessage
from app.models.image_asset import ImageAsset
from app.models.image_generation_task import ImageGenerationTask
from app.models.marketing_campaign import MarketingCampaign
from app.models.video_generation_task import VideoGenerationTask
from app.models.customer_channel import (
    CustomerChannel,
    CustomerMessage,
    CustomerThread,
    ReplyDraft,
)
from app.core.config import settings
from app.services.action_runtime import plan_action_run
from app.services.personal_billing import get_or_create_personal_wallet
from app.services.work_items import create_work_item
from app.services.workspaces import ensure_personal_workspace
from app.services.speech_transcription import SpeechTranscriptionResult
from app.services.business_time import business_day_utc_bounds


async def _register_and_workspace(
    client,
    db_session,
    *,
    email: str,
    username: str,
) -> tuple[dict[str, str], object]:
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": username,
            "password": "testpass123",
        },
    )
    assert response.status_code == 201
    headers = {
        "Authorization": f"Bearer {response.json()['access_token']}",
    }
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    workspace = await ensure_personal_workspace(db_session, user)
    # 本文件其余用例验证持久任务、会话和语音链路，需要具备执行资格的账号；
    # 套餐与积分拦截由 test_mobile_production_p0.py 单独覆盖。
    user.plan = "standard"
    user.credits = 20
    wallet = await get_or_create_personal_wallet(
        db_session,
        user=user,
        workspace=workspace,
    )
    wallet.plan_credits = 20
    await db_session.commit()
    return headers, workspace


@pytest.mark.asyncio
async def test_registration_creates_personal_workspace(client, db_session):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "mobile-bootstrap@example.com",
            "username": "mobile-bootstrap",
            "password": "testpass123",
        },
    )
    assert response.status_code == 201
    headers = {
        "Authorization": f"Bearer {response.json()['access_token']}",
    }

    bootstrap = await client.get(
        "/api/mobile/v1/bootstrap",
        headers=headers,
    )

    assert bootstrap.status_code == 200
    payload = bootstrap.json()
    assert payload["display_name"] == "mobile-bootstrap"
    assert len(payload["workspaces"]) == 1
    assert payload["workspaces"][0]["type"] == "personal"
    assert payload["workspaces"][0]["role"] == "owner"


@pytest.mark.asyncio
async def test_mobile_timeline_and_idempotent_command(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-api@example.com",
        username="mobile-api",
    )
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="order_exception",
        source="integration",
        title="两个订单四小时后超时",
        summary="供应商尚未揽收。",
        priority="urgent",
        requires_action="confirm",
    )
    await db_session.commit()

    timeline = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/timeline",
        headers=headers,
    )
    assert timeline.status_code == 200
    assert timeline.json()["items"][0]["id"] == str(item.id)

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/work-items/{item.id}",
        headers=headers,
    )
    assert detail.status_code == 200
    assert detail.json()["available_actions"][0]["kind"] == "confirm"

    command_headers = {**headers, "Idempotency-Key": "mobile-gesture-1"}
    first = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/work-items/{item.id}/commands",
        headers=command_headers,
        json={
            "action": "confirm",
            "action_id": "primary",
            "expected_version": 1,
            "payload": {"decision": "delay_notice"},
        },
    )
    second = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/work-items/{item.id}/commands",
        headers=command_headers,
        json={
            "action": "confirm",
            "action_id": "primary",
            "expected_version": 1,
            "payload": {"decision": "delay_notice"},
        },
    )

    assert first.status_code == 202
    assert second.status_code == 202
    assert first.json()["command_id"] == second.json()["command_id"]


@pytest.mark.asyncio
async def test_timeline_uses_workspace_local_business_date(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-local-date@example.com",
        username="mobile-local-date",
    )
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="order_exception",
        source="integration",
        title="本地凌晨订单",
        summary="应按上海日期归档。",
        requires_action="confirm",
    )
    local_start, _ = business_day_utc_bounds(
        date(2026, 11, 22),
        "Asia/Shanghai",
    )
    item.created_at = local_start.replace(minute=30)
    await db_session.commit()

    response = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/timeline",
        headers=headers,
        params={
            "date": "2026-11-22",
            "timezone": "Asia/Shanghai",
        },
    )

    assert response.status_code == 200
    assert [entry["id"] for entry in response.json()["items"]] == [
        str(item.id)
    ]


@pytest.mark.asyncio
async def test_mobile_workspace_isolation(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-owner@example.com",
        username="mobile-owner",
    )
    other_headers, other_workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-other@example.com",
        username="mobile-other",
    )

    own = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/timeline",
        headers=headers,
    )
    foreign = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/timeline",
        headers=other_headers,
    )

    assert own.status_code == 200
    assert foreign.status_code == 404
    assert other_workspace.id != workspace.id


@pytest.mark.asyncio
async def test_agent_turn_creates_durable_work(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-turn@example.com",
        username="mobile-turn",
    )
    turn_headers = {**headers, "Idempotency-Key": "turn-gesture-1"}

    first = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers=turn_headers,
        json={
            "input_type": "text",
            "text": "帮我看看今天哪个订单快超时了",
        },
    )
    second = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers=turn_headers,
        json={
            "input_type": "text",
            "text": "帮我看看今天哪个订单快超时了",
        },
    )

    assert first.status_code == 202
    assert second.status_code == 202
    assert first.json()["agent_turn_id"] == second.json()["agent_turn_id"]

    turn = (
        await db_session.execute(
            select(AgentTurn).where(
                AgentTurn.id == UUID(first.json()["agent_turn_id"]),
            )
        )
    ).scalar_one()
    assert turn.workspace_id == workspace.id
    assert turn.status == "pending"

    item = (
        await db_session.execute(
            select(WorkItem).where(
                WorkItem.workspace_id == workspace.id,
                WorkItem.source_type == "agent_task",
            )
        )
    ).scalar_one()
    assert item.source_id

    task = (
        await db_session.execute(
            select(AgentTask).where(AgentTask.id == UUID(item.source_id))
        )
    ).scalar_one()
    assert task.status == "pending"


@pytest.mark.asyncio
async def test_agent_turn_creates_shared_conversation(client, db_session):
    """App 的每次 Agent 输入都必须进入与 Web 共用的 Conversation。"""

    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-shared-conversation@example.com",
        username="mobile-shared-conversation",
    )
    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "shared-conversation-1"},
        json={
            "input_type": "text",
            "text": "帮我处理今天快超时的订单",
        },
    )

    assert response.status_code == 202
    conversation_id = response.json()["conversation_id"]
    assert conversation_id

    conversation = await db_session.get(
        Conversation,
        UUID(conversation_id),
    )
    assert conversation is not None
    assert conversation.user_id == workspace.owner_user_id
    assert conversation.workspace_id == workspace.id

    messages = (
        await db_session.execute(
            select(ConversationMessage).where(
                ConversationMessage.conversation_id == conversation.id,
            )
        )
    ).scalars().all()
    assert [(message.role, message.content) for message in messages] == [
        ("user", "帮我处理今天快超时的订单"),
    ]

    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key
                == f"mobile:{response.json()['agent_turn_id']}",
            )
        )
    ).scalar_one()
    assert json.loads(task.input)["conversation_id"] == conversation_id

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}"
        f"/agent-turns/{response.json()['agent_turn_id']}",
        headers=headers,
    )
    assert detail.status_code == 200
    assert detail.json()["conversation_id"] == conversation_id


@pytest.mark.asyncio
async def test_agent_turn_reuses_conversation_context(client, db_session):
    """连续 App 指令应复用同一 Conversation，不能每轮另起上下文。"""

    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-continue-conversation@example.com",
        username="mobile-continue-conversation",
    )
    first = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "continue-conversation-1"},
        json={"input_type": "text", "text": "先检查店铺异常"},
    )
    assert first.status_code == 202
    conversation_id = first.json()["conversation_id"]

    second = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "continue-conversation-2"},
        json={
            "input_type": "text",
            "text": "把刚才发现的异常整理成待办",
            "conversation_id": conversation_id,
        },
    )

    assert second.status_code == 202
    assert second.json()["conversation_id"] == conversation_id
    conversations = (
        await db_session.execute(
            select(Conversation).where(
                Conversation.workspace_id == workspace.id,
                Conversation.user_id == workspace.owner_user_id,
            )
        )
    ).scalars().all()
    assert len(conversations) == 1
    messages = (
        await db_session.execute(
            select(ConversationMessage)
            .where(ConversationMessage.conversation_id == conversations[0].id)
            .order_by(ConversationMessage.created_at, ConversationMessage.id)
        )
    ).scalars().all()
    assert [message.content for message in messages] == [
        "先检查店铺异常",
        "把刚才发现的异常整理成待办",
    ]


@pytest.mark.asyncio
async def test_agent_turn_passes_campaign_context(client, db_session):
    """营销指令必须把活动 ID 写入共享对话和宿主任务。"""

    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-campaign-context@example.com",
        username="mobile-campaign-context",
    )
    campaign_creator = User(
        email="mobile-campaign-creator@example.com",
        username="mobile-campaign-creator",
        password_hash="not-used",
    )
    db_session.add(campaign_creator)
    await db_session.flush()
    campaign = MarketingCampaign(
        user_id=campaign_creator.id,
        workspace_id=workspace.id,
        title="圣诞转化活动",
        objective="conversion",
        platform="tiktok",
        market="US",
        language="en",
        budget_credits=100,
    )
    db_session.add(campaign)
    await db_session.commit()

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "campaign-context-1"},
        json={
            "input_type": "text",
            "text": "生成三条黑五短视频文案",
            "campaign_id": str(campaign.id),
        },
    )

    assert response.status_code == 202
    conversation = await db_session.get(
        Conversation,
        UUID(response.json()["conversation_id"]),
    )
    assert conversation.campaign_id == campaign.id
    assert conversation.workspace == "marketing"
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key
                == f"mobile:{response.json()['agent_turn_id']}",
            )
        )
    ).scalar_one()
    task_input = json.loads(task.input)
    assert task_input["campaign_id"] == str(campaign.id)
    assert task_input["workspace"] == "marketing"
    assert task_input["page_context"]["campaign_id"] == str(campaign.id)


@pytest.mark.asyncio
async def test_agent_turn_rejects_foreign_conversation(client, db_session):
    """不能借用其他用户的对话 ID 把消息写入别人的上下文。"""

    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-conversation-owner@example.com",
        username="mobile-conversation-owner",
    )
    _other_headers, other_workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-conversation-other@example.com",
        username="mobile-conversation-other",
    )
    foreign = Conversation(
        user_id=other_workspace.owner_user_id,
        workspace_id=other_workspace.id,
        workspace="general",
    )
    db_session.add(foreign)
    await db_session.commit()

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "foreign-conversation-1"},
        json={
            "input_type": "text",
            "text": "读取其他工作区的上下文",
            "conversation_id": str(foreign.id),
        },
    )

    assert response.status_code == 404


@pytest.mark.asyncio
async def test_mobile_agent_turn_detail_exposes_progress_and_result(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-agent-detail@example.com",
        username="mobile-agent-detail",
    )
    submitted = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "agent-detail-turn-1"},
        json={
            "input_type": "text",
            "text": "帮我上架这个商品",
        },
    )
    turn_id = UUID(submitted.json()["agent_turn_id"])
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key == f"mobile:{turn_id}",
            )
        )
    ).scalar_one()
    task.status = "succeeded"
    task.progress = json.dumps(
        {
            "steps": [
                {"label": "读取商品信息", "status": "completed"},
                {"label": "准备 Shopify Listing", "status": "completed"},
            ]
        },
        ensure_ascii=False,
    )
    task.result = json.dumps(
        {
            "summary": "商品草稿已准备好，等待你确认发布。",
            "steps": [
                {
                    "action": "select_products",
                    "status": "success",
                    "summary": "宠物饮水机有机会但需验证",
                    "data": {
                        "structured": {
                            "recommendation": {
                                "top_pick": "无线易拆洗",
                                "verdict": "有机会但需验证",
                            },
                            "data_quality": {
                                "provider": "justone_api",
                                "completeness_pct": 82,
                            },
                        }
                    },
                    "links": [
                        {
                            "label": "查看候选方向",
                            "href": "/app/agent",
                        }
                    ],
                }
            ],
        },
        ensure_ascii=False,
    )
    await db_session.commit()
    turn = await db_session.get(AgentTurn, turn_id)
    assert turn.status == "pending"

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns/{turn_id}",
        headers=headers,
    )

    assert detail.status_code == 200
    payload = detail.json()
    assert payload["status"] == "succeeded"
    assert payload["result_summary"] == "商品草稿已准备好，等待你确认发布。"
    assert payload["steps"][1]["label"] == "准备 Shopify Listing"
    assert payload["steps"][2]["action"] == "select_products"
    assert payload["steps"][2]["data"]["structured"]["recommendation"][
        "top_pick"
    ] == "无线易拆洗"
    assert payload["steps"][2]["links"][0]["label"] == "查看候选方向"
    assert payload["created_work_item_ids"]


@pytest.mark.asyncio
async def test_mobile_agent_turn_needs_input_remains_continuable(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-agent-needs-input@example.com",
        username="mobile-agent-needs-input",
    )
    submitted = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "agent-needs-input-turn-1"},
        json={
            "input_type": "text",
            "text": "帮我上架一个新品",
        },
    )
    turn_id = UUID(submitted.json()["agent_turn_id"])
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key == f"mobile:{turn_id}",
            )
        )
    ).scalar_one()
    task.status = "succeeded"
    task.progress = json.dumps({
        "steps": [{
            "action": "analyze_product_decision",
            "status": "needs_input",
            "duration_ms": 120,
            "summary": "请补充 1688 商品链接",
        }],
    }, ensure_ascii=False)
    task.result = json.dumps({
        "summary": "请补充 1688 商品链接后继续。",
        "steps": [{
            "action": "analyze_product_decision",
            "status": "needs_input",
            "summary": "请补充 1688 商品链接",
        }],
    }, ensure_ascii=False)
    await db_session.commit()

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns/{turn_id}",
        headers=headers,
    )

    assert detail.status_code == 200
    payload = detail.json()
    assert payload["status"] == "waiting_user"
    assert payload["task_status"] == "succeeded"
    assert payload["steps"][0]["label"] == "商品判断"
    assert payload["steps"][0]["status"] == "needs_input"
    assert payload["steps"][0]["duration_ms"] == 120

    work_item = await db_session.get(
        WorkItem,
        UUID(payload["created_work_item_ids"][0]),
    )
    assert work_item.status == "waiting_user"
    assert work_item.requires_action == "input"


@pytest.mark.asyncio
async def test_agent_turn_follow_up_resolves_parent_work_item(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-agent-follow-up@example.com",
        username="mobile-agent-follow-up",
    )
    first = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "agent-follow-up-first"},
        json={"input_type": "text", "text": "帮我上架一个新品"},
    )
    first_turn_id = UUID(first.json()["agent_turn_id"])
    parent_item = (
        await db_session.execute(
            select(WorkItem).where(
                WorkItem.source_type == "agent_task",
                WorkItem.source_id.like(
                    f"%{first_turn_id}%",
                ),
            )
        )
    ).scalar_one_or_none()
    if parent_item is None:
        parent_item = (
            await db_session.execute(
                select(WorkItem).where(
                    WorkItem.workspace_id == workspace.id,
                    WorkItem.kind == "agent_request",
                ).order_by(WorkItem.created_at.desc())
            )
        ).scalars().first()
    assert parent_item is not None
    parent_item.status = "waiting_user"
    parent_item.requires_action = "input"
    await db_session.commit()

    follow_up = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "agent-follow-up-second"},
        json={
            "input_type": "link",
            "text": "上一轮信息：帮我上架一个新品\n本次补充：https://detail.1688.com/offer/1.html",
            "source_url": "https://detail.1688.com/offer/1.html",
            "work_item_id": str(parent_item.id),
        },
    )

    assert follow_up.status_code == 202
    await db_session.refresh(parent_item)
    assert parent_item.status == "succeeded"
    assert parent_item.requires_action == "none"
    assert parent_item.current_step == "已继续处理"


@pytest.mark.asyncio
async def test_mobile_agent_turn_detail_exposes_1688_sources(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-agent-sources@example.com",
        username="mobile-agent-sources",
    )
    submitted = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "agent-source-turn-1"},
        json={
            "input_type": "text",
            "text": "为这个商品找 1688 货源",
        },
    )
    turn_id = UUID(submitted.json()["agent_turn_id"])
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key == f"mobile:{turn_id}",
            )
        )
    ).scalar_one()
    task.status = "succeeded"
    task.progress = json.dumps(
        {
            "steps": [
                {
                    "action": "find_1688_sources",
                    "label": "1688 找货源",
                    "status": "success",
                    "data": {
                        "structured": {
                            "keyword": "宠物饮水机",
                            "provider": "justone",
                            "search_mode": "image",
                            "image_search_used": True,
                            "items": [
                                {
                                    "item_id": "628196518518",
                                    "title": "跨境无线宠物饮水机",
                                    "url": (
                                        "https://detail.1688.com/offer/"
                                        "628196518518.html"
                                    ),
                                    "price": "18.50",
                                    "moq": 2,
                                }
                            ],
                            "limitations": ["相似货源不等于同款"],
                        }
                    },
                }
            ]
        },
        ensure_ascii=False,
    )
    task.result = json.dumps(
        {"summary": "已找到 1 个 1688 货源候选"},
        ensure_ascii=False,
    )
    await db_session.commit()

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns/{turn_id}",
        headers=headers,
    )

    assert detail.status_code == 200
    step = detail.json()["steps"][0]
    assert step["action"] == "find_1688_sources"
    assert step["structured"]["items"][0]["moq"] == 2
    assert step["structured"]["search_mode"] == "image"


@pytest.mark.asyncio
async def test_mobile_campaign_list_is_workspace_scoped(client, db_session):
    """App 只能看到当前工作区的营销活动，团队上下文不外泄。"""

    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-campaign-list@example.com",
        username="mobile-campaign-list",
    )
    _other_headers, other_workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-campaign-list-other@example.com",
        username="mobile-campaign-list-other",
    )
    own = MarketingCampaign(
        user_id=workspace.owner_user_id,
        workspace_id=workspace.id,
        title="美国夏日上新",
        objective="conversion",
        platform="tiktok",
        market="US",
        language="en",
    )
    foreign = MarketingCampaign(
        user_id=other_workspace.owner_user_id,
        workspace_id=other_workspace.id,
        title="其他工作区活动",
        objective="awareness",
        platform="facebook",
        market="UK",
        language="en",
    )
    db_session.add_all([own, foreign])
    await db_session.commit()

    response = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/campaigns",
        headers=headers,
    )

    assert response.status_code == 200
    assert [item["id"] for item in response.json()] == [str(own.id)]
    assert response.json()[0]["title"] == "美国夏日上新"


@pytest.mark.asyncio
async def test_mobile_command_confirms_linked_action_run(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-action@example.com",
        username="mobile-action",
    )
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="listing_action",
        source="agent",
        title="发布新品",
        summary="商品和图片已准备。",
        requires_action="confirm",
    )
    action_run = await plan_action_run(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        work_item_id=item.id,
        action_id="listings.publish",
        platform="shopify",
        target_type="product",
        target_id="product-1",
        input_data={"product_id": "product-1"},
        idempotency_key="mobile-action-plan-1",
    )
    await db_session.commit()

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/work-items/{item.id}",
        headers=headers,
    )
    assert detail.status_code == 200
    assert detail.json()["action_runs"][0]["id"] == str(action_run.id)
    assert detail.json()["action_preview"]["title"] == "即将发布商品"

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/work-items/{item.id}/commands",
        headers={**headers, "Idempotency-Key": "mobile-action-confirm-1"},
        json={
            "action": "confirm",
            "action_id": "primary",
            "expected_version": item.version,
            "payload": {},
        },
    )
    assert response.status_code == 202
    assert response.json()["action_run_id"] == str(action_run.id)


@pytest.mark.asyncio
async def test_agent_image_turn_keeps_owned_asset_in_task_context(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-image-turn@example.com",
        username="mobile-image-turn",
    )
    asset = ImageAsset(
        user_id=workspace.owner_user_id,
        workspace_id=workspace.id,
        name="product-reference",
        kind="upload",
        storage_key=f"{workspace.owner_user_id}/mobile-image.webp",
        content_type="image/webp",
        width=800,
        height=800,
        file_size=1024,
    )
    db_session.add(asset)
    await db_session.commit()
    await db_session.refresh(asset)

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "mobile-image-turn-1"},
        json={
            "input_type": "image",
            "asset_ids": [str(asset.id)],
        },
    )

    assert response.status_code == 202
    turn = (
        await db_session.execute(
            select(AgentTurn).where(
                AgentTurn.id == UUID(response.json()["agent_turn_id"])
            )
        )
    ).scalar_one()
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key == f"mobile:{turn.id}"
            )
        )
    ).scalar_one()

    assert str(asset.id) in task.input


@pytest.mark.asyncio
async def test_agent_image_turn_rejects_foreign_asset(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-image-owner@example.com",
        username="mobile-image-owner",
    )
    _other_headers, other_workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-image-other@example.com",
        username="mobile-image-other",
    )
    foreign_asset = ImageAsset(
        user_id=other_workspace.owner_user_id,
        workspace_id=other_workspace.id,
        name="foreign-reference",
        kind="upload",
        storage_key=f"{other_workspace.owner_user_id}/foreign.webp",
        content_type="image/webp",
        width=800,
        height=800,
        file_size=1024,
    )
    db_session.add(foreign_asset)
    await db_session.commit()
    await db_session.refresh(foreign_asset)

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "mobile-image-foreign-1"},
        json={
            "input_type": "image",
            "asset_ids": [str(foreign_asset.id)],
        },
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_voice_upload_transcribes_audio_idempotently(
    client,
    db_session,
    tmp_path,
    monkeypatch,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-voice-upload@example.com",
        username="mobile-voice-upload",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))
    calls = 0

    async def fake_transcribe(*_args, **_kwargs):
        nonlocal calls
        calls += 1
        return SpeechTranscriptionResult(
            transcript="帮我把两个订单发货",
            language="zh",
            provider="aliyun",
            model="qwen3-asr-flash",
        )

    monkeypatch.setattr(
        "app.routers.mobile.transcribe_mobile_audio",
        fake_transcribe,
    )
    request_headers = {
        **headers,
        "Idempotency-Key": "voice-upload-idempotent-1",
    }

    first = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/audio/transcriptions",
        headers=request_headers,
        files={
            "file": (
                "voice.m4a",
                b"\x00\x00\x00\x18ftypmp42fake-audio",
                "audio/mp4",
            )
        },
        data={"duration_ms": "4200"},
    )
    second = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/audio/transcriptions",
        headers=request_headers,
        files={
            "file": (
                "voice.m4a",
                b"\x00\x00\x00\x18ftypmp42fake-audio",
                "audio/mp4",
            )
        },
        data={"duration_ms": "4200"},
    )

    assert first.status_code == 201
    assert second.status_code == 201
    assert first.json()["asset_id"] == second.json()["asset_id"]
    assert first.json()["transcript"] == "帮我把两个订单发货"
    assert first.json()["language"] == "zh"
    assert first.json()["duration_ms"] == 4200
    assert first.json()["provider"] == "aliyun"
    assert first.json()["model"] == "qwen3-asr-flash"
    assert calls == 1

    asset = await db_session.get(AudioAsset, UUID(first.json()["asset_id"]))
    assert asset is not None
    assert asset.workspace_id == workspace.id
    assert asset.user_id == workspace.owner_user_id
    assert asset.transcript == "帮我把两个订单发货"
    assert (tmp_path / asset.storage_key).is_file()


@pytest.mark.asyncio
async def test_voice_upload_rejects_forged_audio_content(
    client,
    db_session,
    tmp_path,
    monkeypatch,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-voice-forged@example.com",
        username="mobile-voice-forged",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/audio/transcriptions",
        headers={**headers, "Idempotency-Key": "voice-forged-1"},
        files={"file": ("voice.m4a", b"not-a-real-audio", "audio/mp4")},
        data={"duration_ms": "1200"},
    )

    assert response.status_code == 400
    assert (await db_session.execute(select(AudioAsset))).scalars().all() == []


@pytest.mark.asyncio
async def test_voice_upload_maps_no_speech_to_422_without_retry(
    client,
    db_session,
    tmp_path,
    monkeypatch,
):
    from app.services.speech_transcription import (
        SpeechErrorCode,
        SpeechTranscriptionError,
    )

    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-voice-no-speech@example.com",
        username="mobile-voice-no-speech",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))

    async def fake_transcribe(*_args, **_kwargs):
        raise SpeechTranscriptionError(
            "没有听清，请重新录制",
            code=SpeechErrorCode.NO_SPEECH,
            http_status=422,
            retryable=False,
        )

    monkeypatch.setattr(
        "app.routers.mobile.transcribe_mobile_audio",
        fake_transcribe,
    )
    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/audio/transcriptions",
        headers={**headers, "Idempotency-Key": "voice-no-speech-route-1"},
        files={
            "file": (
                "voice.m4a",
                b"\x00\x00\x00\x18ftypmp42fake-audio",
                "audio/mp4",
            )
        },
        data={"duration_ms": "2100"},
    )

    assert response.status_code == 422
    assert response.json()["detail"] == {
        "code": "NO_SPEECH",
        "message": "没有听清，请重新录制",
        "retryable": False,
    }


@pytest.mark.asyncio
async def test_voice_upload_passes_dynamic_hotwords_and_enforces_60_seconds(
    client,
    db_session,
    tmp_path,
    monkeypatch,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-voice-hotwords@example.com",
        username="mobile-voice-hotwords",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))
    captured: dict = {}

    async def fake_hotwords(*_args, **_kwargs):
        return ["Shopify", "Summer Water Fountain", "SKU-001"]

    async def fake_transcribe(**kwargs):
        captured.update(kwargs)
        return SpeechTranscriptionResult(
            transcript="检查夏季饮水机库存",
            language="zh",
            provider="doubao_asr",
            model="volc.bigasr.auc_turbo",
        )

    monkeypatch.setattr(
        "app.routers.mobile.build_speech_hotwords",
        fake_hotwords,
        raising=False,
    )
    monkeypatch.setattr(
        "app.routers.mobile.transcribe_mobile_audio",
        fake_transcribe,
    )
    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/audio/transcriptions",
        headers={**headers, "Idempotency-Key": "voice-hotwords-route-1"},
        files={
            "file": (
                "voice.m4a",
                b"\x00\x00\x00\x18ftypmp42fake-audio",
                "audio/mp4",
            )
        },
        data={"duration_ms": "3000", "campaign_id": str(uuid.uuid4())},
    )

    assert response.status_code == 201
    assert captured["hotwords"] == [
        "Shopify",
        "Summer Water Fountain",
        "SKU-001",
    ]

    too_long = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/audio/transcriptions",
        headers={**headers, "Idempotency-Key": "voice-too-long-route-1"},
        files={
            "file": (
                "voice.m4a",
                b"\x00\x00\x00\x18ftypmp42fake-audio",
                "audio/mp4",
            )
        },
        data={"duration_ms": "60001"},
    )
    assert too_long.status_code == 400
    assert too_long.json()["detail"]["code"] == "AUDIO_INVALID"


@pytest.mark.asyncio
async def test_voice_upload_is_rate_limited_per_authenticated_user(
    client,
    db_session,
    tmp_path,
    monkeypatch,
):
    from app.core import rate_limit

    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-voice-rate-limit@example.com",
        username="mobile-voice-rate-limit",
    )
    monkeypatch.setattr(settings, "AUDIO_STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(rate_limit, "RATE_LIMIT_DISABLED", False)
    rate_limit._rate_store.clear()

    async def fake_transcribe(**_kwargs):
        return SpeechTranscriptionResult(
            transcript="检查今天的订单",
            language="zh",
            provider="doubao_asr",
            model="volc.bigasr.auc_turbo",
        )

    monkeypatch.setattr(
        "app.routers.mobile.transcribe_mobile_audio",
        fake_transcribe,
    )
    try:
        responses = []
        for index in range(7):
            responses.append(
                await client.post(
                    f"/api/mobile/v1/workspaces/{workspace.id}/audio/transcriptions",
                    headers={
                        **headers,
                        "Idempotency-Key": f"voice-rate-{index}",
                    },
                    files={
                        "file": (
                            "voice.m4a",
                            b"\x00\x00\x00\x18ftypmp42fake-audio",
                            "audio/mp4",
                        )
                    },
                    data={"duration_ms": "1200"},
                )
            )
        assert [item.status_code for item in responses[:6]] == [201] * 6
        assert responses[6].status_code == 429
        detail = responses[6].json()["detail"]
        assert detail == {
            "code": "RATE_LIMITED",
            "message": "请求过于频繁，请稍后重试",
            "retryable": True,
        }
    finally:
        rate_limit._rate_store.clear()


@pytest.mark.asyncio
async def test_voice_agent_turn_keeps_raw_and_edited_transcript(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-voice-turn@example.com",
        username="mobile-voice-turn",
    )
    audio = AudioAsset(
        user_id=workspace.owner_user_id,
        workspace_id=workspace.id,
        original_name="voice.m4a",
        storage_key="voice/input.m4a",
        content_type="audio/mp4",
        duration_ms=4200,
        file_size=len(b"fake-m4a-audio"),
        sha256="a" * 64,
        transcript="帮我把这两个订单发货",
        detected_language="zh",
        provider="aliyun",
        model="qwen3-asr-flash",
        status="ready",
        idempotency_key="voice-asset-1",
        expires_at=datetime(2030, 1, 1, tzinfo=timezone.utc),
    )
    db_session.add(audio)
    await db_session.commit()
    await db_session.refresh(audio)

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "voice-turn-1"},
        json={
            "input_type": "voice",
            "text": "把这两个订单标记发货",
            "audio_asset_id": str(audio.id),
        },
    )

    assert response.status_code == 202
    turn_id = UUID(response.json()["agent_turn_id"])
    turn = await db_session.get(AgentTurn, turn_id)
    assert turn.input_type == "voice"
    assert turn.text == "把这两个订单标记发货"
    voice_input = (
        await db_session.execute(
            select(AgentTurnInput).where(
                AgentTurnInput.agent_turn_id == turn.id,
                AgentTurnInput.input_type == "voice",
            )
        )
    ).scalar_one()
    assert voice_input.asset_id == audio.id
    assert voice_input.transcript == "帮我把这两个订单发货"
    assert voice_input.text_content == "把这两个订单标记发货"
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.idempotency_key == f"mobile:{turn.id}",
            )
        )
    ).scalar_one()
    task_input = json.loads(task.input)
    assert task_input["page_context"]["audio_asset_id"] == str(audio.id)
    assert task_input["page_context"]["audio_language"] == "zh"


@pytest.mark.asyncio
async def test_voice_agent_turn_rejects_foreign_audio(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-voice-owner@example.com",
        username="mobile-voice-owner",
    )
    _other_headers, other_workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-voice-other@example.com",
        username="mobile-voice-other",
    )
    foreign_audio = AudioAsset(
        user_id=other_workspace.owner_user_id,
        workspace_id=other_workspace.id,
        original_name="foreign.m4a",
        storage_key="voice/foreign.m4a",
        content_type="audio/mp4",
        duration_ms=3200,
        file_size=100,
        sha256="b" * 64,
        transcript="帮我回复客户",
        detected_language="zh",
        provider="aliyun",
        model="qwen3-asr-flash",
        status="ready",
        idempotency_key="voice-asset-foreign",
        expires_at=datetime(2030, 1, 1, tzinfo=timezone.utc),
    )
    db_session.add(foreign_audio)
    await db_session.commit()
    await db_session.refresh(foreign_audio)

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/agent-turns",
        headers={**headers, "Idempotency-Key": "voice-turn-foreign-1"},
        json={
            "input_type": "voice",
            "text": "帮我回复客户",
            "audio_asset_id": str(foreign_audio.id),
        },
    )

    assert response.status_code == 422


@pytest.mark.asyncio
async def test_mobile_event_stream_emits_workspace_work_item_event(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-stream@example.com",
        username="mobile-stream",
    )
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="agent_request",
        source="agent",
        title="检查订单",
        summary="Agent 正在处理。",
        requires_action="none",
        status="running",
    )
    await db_session.commit()

    response = await client.get(
        (
            f"/api/mobile/v1/workspaces/{workspace.id}/stream"
            "?cursor=0&once=true"
        ),
        headers=headers,
    )

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/event-stream")
    assert "event: work_item.updated" in response.text
    assert str(item.id) in response.text


@pytest.mark.asyncio
async def test_mobile_image_upload_is_scoped_to_workspace(
    client,
    db_session,
    tmp_path,
    monkeypatch,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-upload@example.com",
        username="mobile-upload",
    )
    monkeypatch.setattr(settings, "IMAGE_STORAGE_DIR", str(tmp_path))
    image = Image.new("RGB", (320, 240), (210, 80, 50))
    raw = io.BytesIO()
    image.save(raw, format="JPEG", quality=90)

    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/assets/images",
        files={"file": ("product.jpg", raw.getvalue(), "image/jpeg")},
        headers=headers,
    )

    assert response.status_code == 201
    asset_id = uuid.UUID(response.json()["id"])
    asset = (
        await db_session.execute(
            select(ImageAsset).where(ImageAsset.id == asset_id)
        )
    ).scalar_one()
    assert asset.workspace_id == workspace.id
    assert asset.user_id == workspace.owner_user_id


@pytest.mark.asyncio
async def test_work_item_detail_includes_customer_message_and_latest_draft(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-customer-context@example.com",
        username="mobile-customer-context",
    )
    channel = CustomerChannel(
        workspace_id=workspace.id,
        created_by_user_id=workspace.owner_user_id,
        provider="imap_smtp",
        external_account_id="support@example.com",
        display_name="客服邮箱",
        credentials_ciphertext="encrypted",
    )
    db_session.add(channel)
    await db_session.flush()
    thread = CustomerThread(
        workspace_id=workspace.id,
        channel_id=channel.id,
        external_thread_id="customer-thread-1",
        thread_type="direct_message",
        subject="Where is my order?",
        language="en",
        status="waiting_user",
    )
    db_session.add(thread)
    await db_session.flush()
    db_session.add(
        CustomerMessage(
            workspace_id=workspace.id,
            thread_id=thread.id,
            external_message_id="<customer-1@example.com>",
            direction="inbound",
            body_text="Could you tell me when my parcel will arrive?",
            send_status="received",
        )
    )
    draft = ReplyDraft(
        workspace_id=workspace.id,
        thread_id=thread.id,
        version=1,
        language="en",
        body_text="Your parcel is expected to arrive within two days.",
        risk_level="medium",
        status="ready",
    )
    db_session.add(draft)
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="customer_reply",
        source="integration",
        title="一位买家询问物流",
        summary="回复草稿已准备。",
        requires_action="confirm",
        source_type="customer_thread",
        source_id=str(thread.id),
    )
    await db_session.commit()

    response = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/work-items/{item.id}",
        headers=headers,
    )

    assert response.status_code == 200
    context = response.json()["customer_context"]
    assert context["subject"] == "Where is my order?"
    assert "parcel" in context["customer_message"]
    assert context["draft_id"] == str(draft.id)
    assert "two days" in context["draft_text"]


@pytest.mark.asyncio
async def test_customer_channel_create_encrypts_credentials(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-channel-create@example.com",
        username="mobile-channel-create",
    )
    response = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/customer-channels",
        headers=headers,
        json={
            "provider": "imap_smtp",
            "external_account_id": "support@example.com",
            "display_name": "客服邮箱",
            "credentials": {
                "smtp_host": "smtp.example.com",
                "smtp_port": 587,
                "smtp_username": "support@example.com",
                "smtp_password": "plain-secret",
                "smtp_from": "support@example.com",
                "smtp_security": "starttls",
            },
        },
    )

    assert response.status_code == 201
    assert "plain-secret" not in response.text
    channel = (
        await db_session.execute(
            select(CustomerChannel).where(
                CustomerChannel.workspace_id == workspace.id,
                CustomerChannel.external_account_id == "support@example.com",
            )
        )
    ).scalar_one()
    assert channel.credentials_ciphertext != "plain-secret"
    assert "plain-secret" not in channel.credentials_ciphertext


@pytest.mark.asyncio
async def test_seller_can_edit_latest_reply_draft(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-draft-edit@example.com",
        username="mobile-draft-edit",
    )
    channel = CustomerChannel(
        workspace_id=workspace.id,
        created_by_user_id=workspace.owner_user_id,
        provider="imap_smtp",
        external_account_id="support@example.com",
        display_name="客服邮箱",
        credentials_ciphertext="encrypted",
    )
    db_session.add(channel)
    await db_session.flush()
    thread = CustomerThread(
        workspace_id=workspace.id,
        channel_id=channel.id,
        external_thread_id="edit-thread-1",
        thread_type="direct_message",
        subject="Where is my order?",
        language="en",
    )
    db_session.add(thread)
    await db_session.flush()
    db_session.add(
        CustomerMessage(
            workspace_id=workspace.id,
            thread_id=thread.id,
            external_message_id="<edit-inbound@example.com>",
            direction="inbound",
            body_text="Where is my order?",
            send_status="received",
        )
    )
    old_draft = ReplyDraft(
        workspace_id=workspace.id,
        thread_id=thread.id,
        version=1,
        language="en",
        body_text="Old reply.",
        status="ready",
    )
    db_session.add(old_draft)
    await db_session.commit()

    response = await client.post(
        (
            f"/api/mobile/v1/workspaces/{workspace.id}"
            f"/customer-threads/{thread.id}/reply-drafts"
        ),
        headers=headers,
        json={
            "mode": "edit",
            "body_text": "Updated reply with a delivery date.",
            "language": "en",
        },
    )

    assert response.status_code == 201
    data = response.json()
    assert data["version"] == 2
    assert data["body_text"] == "Updated reply with a delivery date."
    await db_session.refresh(old_draft)
    assert old_draft.status == "stale"


@pytest.mark.asyncio
async def test_mobile_daily_plan_and_closeout_are_available(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-daily-plan@example.com",
        username="mobile-daily-plan",
    )
    await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="order_exception",
        source="integration",
        title="订单等待发货",
        summary="需要在今天处理。",
        requires_action="confirm",
    )
    await db_session.commit()

    plan = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/daily-plan",
        headers=headers,
        params={"timezone": "Asia/Shanghai"},
    )
    assert plan.status_code == 200
    # 测试跨越 UTC 与工作区本地日期时，新任务可能被正确归入“昨日延续”。
    assert (
        plan.json()["decision_count"] + plan.json()["carryover_count"]
        >= 1
    )
    assert len(plan.json()["items"]) >= 1

    closeout = await client.post(
        f"/api/mobile/v1/workspaces/{workspace.id}/daily-plan/close",
        headers=headers,
        params={"timezone": "Asia/Shanghai"},
    )
    assert closeout.status_code == 200
    assert closeout.json()["status"] == "closed"


@pytest.mark.asyncio
async def test_workbench_initial_returns_bootstrap_today_snapshot(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="workbench-initial@example.com",
        username="workbench-initial",
    )
    await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="video_confirmation",
        source="agent",
        title="确认生成商品视频",
        summary="预计消耗 225 积分，请确认后执行。",
        priority="urgent",
        requires_action="generate_video",
    )
    await db_session.commit()

    response = await client.get(
        "/api/mobile/v1/workbench/initial",
        headers=headers,
        params={"timezone": "Asia/Shanghai"},
    )
    assert response.status_code == 200, response.text
    payload = response.json()
    assert payload["bootstrap"]["display_name"] == "workbench-initial"
    assert payload["bootstrap"]["workspaces"][0]["id"] == str(workspace.id)
    assert payload["workspace_id"] == str(workspace.id)
    assert payload["daily_plan"]["items"][0]["title"] == "确认生成商品视频"
    assert payload["timeline"]["items"][0]["title"] == "确认生成商品视频"

    other_headers, other_workspace = await _register_and_workspace(
        client,
        db_session,
        email="workbench-initial-other@example.com",
        username="workbench-initial-other",
    )
    denied = await client.get(
        "/api/mobile/v1/workbench/initial",
        headers=other_headers,
        params={
            "timezone": "Asia/Shanghai",
            "workspace_id": str(workspace.id),
        },
    )
    assert denied.status_code == 200, denied.text
    other_payload = denied.json()
    assert other_payload["workspace_id"] == str(other_workspace.id)
    assert other_payload["daily_plan"]["items"] == []
    assert other_payload["timeline"]["items"] == []


@pytest.mark.asyncio
async def test_work_item_detail_includes_media_result(client, db_session):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-media-result@example.com",
        username="mobile-media-result",
    )
    reference = ImageAsset(
        user_id=workspace.owner_user_id,
        workspace_id=workspace.id,
        name="参考图",
        kind="upload",
        storage_key=f"{workspace.owner_user_id}/media-reference.webp",
        content_type="image/webp",
        width=640,
        height=640,
        file_size=1024,
    )
    db_session.add(reference)
    await db_session.flush()
    media_task = ImageGenerationTask(
        user_id=workspace.owner_user_id,
        workspace_id=workspace.id,
        prompt="商品图",
        num_outputs=1,
        credits_cost=8,
        status="completed",
        image_urls=json.dumps(
            ["/api/v1/images/assets/abc/file"],
            ensure_ascii=False,
        ),
        reference_assets_json=json.dumps([str(reference.id)]),
    )
    db_session.add(media_task)
    await db_session.flush()
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="agent_action",
        source="agent",
        title="商品图片已生成",
        summary="查看生成结果。",
        requires_action="none",
        status="succeeded",
        result={
            "task_id": str(media_task.id),
            "media_type": "image",
            "summary": "图片已生成",
        },
    )
    await db_session.commit()

    response = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/work-items/{item.id}",
        headers=headers,
    )

    assert response.status_code == 200
    media = response.json()["media_result"]
    assert media["media_type"] == "image"
    assert media["images"] == ["/api/v1/images/assets/abc/file"]
    assert media["task_status"] == "completed"
    assert media["prompt"] == "商品图"
    assert media["reference_assets"][0]["id"] == str(reference.id)


@pytest.mark.asyncio
async def test_generated_image_save_to_library_is_idempotent(
    client,
    db_session,
    tmp_path,
    monkeypatch,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-media-save@example.com",
        username="mobile-media-save",
    )
    monkeypatch.setattr(settings, "IMAGE_STORAGE_DIR", str(tmp_path))

    image_buffer = io.BytesIO()
    Image.new("RGB", (32, 32), color=(40, 120, 90)).save(
        image_buffer,
        format="PNG",
    )
    # 预览任务使用受控图片字节，避免测试依赖外部图片服务。
    from app.services import generated_image_assets

    async def fake_download(_url: str) -> bytes:
        return image_buffer.getvalue()

    monkeypatch.setattr(
        generated_image_assets,
        "download_generated_image",
        fake_download,
    )

    media_task = ImageGenerationTask(
        user_id=workspace.owner_user_id,
        workspace_id=workspace.id,
        prompt="给收纳包生成一张旅行场景图",
        num_outputs=1,
        credits_cost=8,
        status="completed",
        image_urls=json.dumps(["https://example.com/generated.png"]),
    )
    db_session.add(media_task)
    await db_session.flush()
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="agent_action",
        source="agent",
        title="商品图片已生成",
        summary="查看生成结果。",
        requires_action="none",
        status="succeeded",
        result={
            "task_id": str(media_task.id),
            "media_type": "image",
            "summary": "图片已生成",
        },
    )
    await db_session.commit()

    endpoint = (
        f"/api/mobile/v1/workspaces/{workspace.id}"
        f"/work-items/{item.id}/media/save-to-library"
    )
    first = await client.post(endpoint, headers=headers)
    second = await client.post(endpoint, headers=headers)

    assert first.status_code == 200
    assert second.status_code == 200
    assert len(first.json()["asset_ids"]) == 1
    assert second.json()["asset_ids"] == first.json()["asset_ids"]
    assets = (
        await db_session.execute(
            select(ImageAsset).where(
                ImageAsset.workspace_id == workspace.id,
                ImageAsset.generation_task_id == media_task.id,
            )
        )
    ).scalars().all()
    assert len(assets) == 1
    assert assets[0].kind == "generated"


@pytest.mark.asyncio
async def test_failed_media_can_regenerate_with_edited_prompt_and_reference(
    client,
    db_session,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-media-regenerate@example.com",
        username="mobile-media-regenerate",
    )
    reference = ImageAsset(
        user_id=workspace.owner_user_id,
        workspace_id=workspace.id,
        name="产品参考图",
        kind="upload",
        category="product",
        storage_key=f"{workspace.owner_user_id}/reference.webp",
        content_type="image/webp",
        width=800,
        height=800,
        file_size=2048,
    )
    db_session.add(reference)
    await db_session.flush()
    task = ImageGenerationTask(
        user_id=workspace.owner_user_id,
        workspace_id=workspace.id,
        prompt="原来的商品图描述",
        negative_prompt="模糊",
        num_outputs=1,
        credits_cost=8,
        status="failed",
        error="provider timeout",
        reference_assets_json=json.dumps([]),
    )
    db_session.add(task)
    await db_session.flush()
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="agent_action",
        source="agent",
        title="商品图片生成失败",
        summary="可以重试。",
        status="waiting_user",
        requires_action="retry",
        result={
            "task_id": str(task.id),
            "media_type": "image",
        },
    )
    old_run = await plan_action_run(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        work_item_id=item.id,
        action_id="media.generate_image",
        platform="internal",
        target_type="media_task",
        target_id=str(task.id),
        input_data={"prompt": task.prompt, "num_outputs": 1},
        idempotency_key="media-old-run",
    )
    old_run.status = "retryable_failed"
    await db_session.commit()

    response = await client.post(
        (
            f"/api/mobile/v1/workspaces/{workspace.id}"
            f"/work-items/{item.id}/media/regenerate"
        ),
        headers={**headers, "Idempotency-Key": "media-regenerate-1"},
        json={
            "expected_version": item.version,
            "prompt": "改成户外旅行场景，突出轻量收纳",
            "reference_asset_ids": [str(reference.id)],
        },
    )

    assert response.status_code == 202
    runs = (
        await db_session.execute(
            select(ActionRun)
            .where(ActionRun.work_item_id == item.id)
            .order_by(ActionRun.created_at)
        )
    ).scalars().all()
    assert len(runs) == 2
    regenerated = runs[-1]
    input_data = json.loads(regenerated.input_json)
    assert input_data["prompt"] == "改成户外旅行场景，突出轻量收纳"
    assert input_data["reference_asset_ids"] == [str(reference.id)]
    assert regenerated.status in {"queued", "awaiting_confirmation"}


@pytest.mark.asyncio
async def test_work_item_detail_exposes_signed_video_file(
    client,
    db_session,
    tmp_path,
    monkeypatch,
):
    headers, workspace = await _register_and_workspace(
        client,
        db_session,
        email="mobile-video-result@example.com",
        username="mobile-video-result",
    )
    monkeypatch.setattr(settings, "VIDEO_STORAGE_DIR", str(tmp_path))
    video_file = tmp_path / "preview.mp4"
    video_file.write_bytes(b"\x00\x00\x00\x18ftypmp42")
    media_task = VideoGenerationTask(
        user_id=workspace.owner_user_id,
        model="test-video-model",
        resolution="1080p",
        duration=4,
        prompt="商品展示",
        status="succeeded",
        storage_key=video_file.name,
        mime="video/mp4",
    )
    db_session.add(media_task)
    await db_session.flush()
    item = await create_work_item(
        db_session,
        workspace_id=workspace.id,
        actor_user_id=workspace.owner_user_id,
        kind="agent_action",
        source="agent",
        title="商品视频已生成",
        summary="查看生成结果。",
        requires_action="none",
        status="succeeded",
        result={
            "task_id": str(media_task.id),
            "media_type": "video",
            "summary": "视频已生成",
        },
    )
    await db_session.commit()

    detail = await client.get(
        f"/api/mobile/v1/workspaces/{workspace.id}/work-items/{item.id}",
        headers=headers,
    )

    assert detail.status_code == 200
    media = detail.json()["media_result"]
    assert media["media_type"] == "video"
    assert media["task_status"] == "succeeded"
    assert media["video_url"].startswith(
        f"/api/mobile/v1/media/video/{media_task.id}/file?access_token="
    )

    video = await client.get(media["video_url"])
    assert video.status_code == 200
    assert video.headers["content-type"].startswith("video/mp4")
    assert video.content == video_file.read_bytes()
