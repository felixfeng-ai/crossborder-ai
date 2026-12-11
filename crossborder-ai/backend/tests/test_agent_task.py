"""VeyaShip - Agent 异步任务队列测试

覆盖：
1. POST /agent/run 立即返回 task_id（202），status=pending，带 conversation_id
2. GET /agent/tasks/{task_id} 轮询端点返回任务状态
3. Idempotency-Key 幂等：同 key 重复提交返回同一任务，不重复建对话/任务
4. 执行器成功路径：助手消息落库、对话标题生成、扣 1 分、任务 succeeded
5. 执行器积分不足：任务 failed 且提示"积分不足"，不扣分
6. 调度器抢占 + 僵尸任务恢复：running 超时任务重新入队，pending 被抢占为 running

注意：conftest 的 test_engine 是 session 级，内存 SQLite 连接在测试间复用，
因此 HTTP 测试必须用唯一邮箱注册用户，不能依赖 auth_headers 固定的
test@example.com（跨测试重复注册会 409）。
"""

import asyncio
import json
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app.core.database import Base
from app.models.agent_work import AgentTurn, AgentTurnInput, WorkItem
from app.models.agent_task import AgentTask
from app.models.agent_work import WorkItem
from app.models.conversation import Conversation, ConversationMessage
from app.models.marketing_campaign import MarketingCampaign
from app.models.product import Product
from app.models.user import User
from app.models.workspace import Workspace
from app.services import agent_task_executor as exe
from app.services.agent_turns import sync_agent_turn_status


# ── 工具 ────────────────────────────────────────────────────────
def _make_static_factory():
    """创建独立内存 SQLite（StaticPool 单连接，测试库互相隔离）。

    SQLite 内存模式必须用同一连接，否则建表和查询看到的是两个库。
    """
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    return engine, async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


@pytest.mark.asyncio
async def _register_agent_user(client, db_session, email: str) -> dict:
    """注册用户并升级到 standard 套餐（agent 功能 free 无权限），返回 auth headers。"""
    resp = await client.post("/api/v1/auth/register", json={
        "email": email,
        "username": email.split("@")[0],
        "password": "testpass123",
    })
    assert resp.status_code == 201, resp.text
    user = (await db_session.execute(select(User).where(User.email == email))).scalar_one()
    user.plan = "standard"
    await db_session.commit()
    return {"Authorization": f"Bearer {resp.json()['access_token']}"}


# ── HTTP 层：提交任务 / 轮询 / 幂等 ────────────────────────────
@pytest.mark.asyncio
async def test_agent_run_returns_task_id(client, db_session):
    """POST /agent/run 应 202 立即返回 task_id + conversation_id，不阻塞执行。"""
    headers = await _register_agent_user(client, db_session, f"agent-a{uuid.uuid4().hex[:8]}@test.com")

    resp = await client.post(
        "/api/v1/agent/run",
        json={"instruction": "蓝牙耳机能不能做"},
        headers=headers,
    )
    assert resp.status_code == 202, resp.text
    data = resp.json()
    assert data["task_id"]
    assert data["status"] == "pending"
    assert data["conversation_id"], "应返回 conversation_id 供前端绑定对话"
    assert data["summary"] == ""  # 尚未执行完成


@pytest.mark.asyncio
async def test_agent_task_status_endpoint(client, db_session):
    """GET /agent/tasks/{task_id} 返回任务当前状态。"""
    headers = await _register_agent_user(client, db_session, f"agent-b{uuid.uuid4().hex[:8]}@test.com")
    created = (await client.post(
        "/api/v1/agent/run",
        json={"instruction": "帮我算利润"},
        headers=headers,
    )).json()

    resp = await client.get(f"/api/v1/agent/tasks/{created['task_id']}", headers=headers)
    assert resp.status_code == 200, resp.text
    assert resp.json()["status"] == "pending"


@pytest.mark.asyncio
async def test_agent_pending_task_can_be_cancelled(client, db_session):
    headers = await _register_agent_user(
        client,
        db_session,
        f"agent-cancel-{uuid.uuid4().hex[:8]}@test.com",
    )
    created = (
        await client.post(
            "/api/v1/agent/run",
            json={"instruction": "分析宠物饮水机"},
            headers=headers,
        )
    ).json()

    cancelled = await client.post(
        f"/api/v1/agent/tasks/{created['task_id']}/cancel",
        headers=headers,
    )

    assert cancelled.status_code == 200, cancelled.text
    assert cancelled.json()["status"] == "cancelled"
    task = await db_session.get(
        AgentTask,
        uuid.UUID(created["task_id"]),
    )
    assert task.status == "cancelled"


@pytest.mark.asyncio
async def test_running_agent_task_requests_cooperative_cancellation(
    client,
    db_session,
):
    headers = await _register_agent_user(
        client,
        db_session,
        f"agent-cancel-running-{uuid.uuid4().hex[:8]}@test.com",
    )
    created = (
        await client.post(
            "/api/v1/agent/run",
            json={"instruction": "分析宠物饮水机"},
            headers=headers,
        )
    ).json()
    task = await db_session.get(
        AgentTask,
        uuid.UUID(created["task_id"]),
    )
    task.status = "running"
    await db_session.commit()

    response = await client.post(
        f"/api/v1/agent/tasks/{task.id}/cancel",
        headers=headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "cancel_requested"
    await db_session.refresh(task)
    assert task.status == "cancel_requested"
    assert "取消" in (task.error or "")


@pytest.mark.asyncio
async def test_failed_agent_task_can_be_retried_as_new_task(client, db_session):
    headers = await _register_agent_user(
        client,
        db_session,
        f"agent-retry-{uuid.uuid4().hex[:8]}@test.com",
    )
    created = (
        await client.post(
            "/api/v1/agent/run",
            json={"instruction": "分析宠物饮水机"},
            headers=headers,
        )
    ).json()
    task = await db_session.get(
        AgentTask,
        uuid.UUID(created["task_id"]),
    )
    task.status = "failed"
    task.error = "数据源超时"
    await db_session.commit()

    retried = await client.post(
        f"/api/v1/agent/tasks/{task.id}/retry",
        headers=headers,
    )

    assert retried.status_code == 202, retried.text
    body = retried.json()
    assert body["task_id"] != str(task.id)
    new_task = await db_session.get(
        AgentTask,
        uuid.UUID(body["task_id"]),
    )
    assert new_task.status == "pending"
    assert json.loads(new_task.input)["instruction"] == "分析宠物饮水机"
    retry_item = (
        await db_session.execute(
            select(WorkItem).where(
                WorkItem.source_type == "agent_task",
                WorkItem.source_id == body["task_id"],
            )
        )
    ).scalar_one()
    assert retry_item.status == "running"
    assert retry_item.current_step == "Agent 正在重新处理"
    await db_session.refresh(task)
    assert task.status == "failed"


@pytest.mark.asyncio
async def test_agent_run_idempotent_by_key(client, db_session):
    """同一 Idempotency-Key 重复提交应返回同一任务，不重复创建。"""
    headers = await _register_agent_user(client, db_session, f"agent-c{uuid.uuid4().hex[:8]}@test.com")
    idem_headers = {**headers, "Idempotency-Key": f"idem-{uuid.uuid4().hex[:8]}"}
    payload = {"instruction": "生成 Listing，英文"}

    first = (await client.post("/api/v1/agent/run", json=payload, headers=idem_headers)).json()
    second = (await client.post("/api/v1/agent/run", json=payload, headers=idem_headers)).json()

    assert first["task_id"] == second["task_id"]
    rows = (await db_session.execute(
        select(AgentTask).where(AgentTask.idempotency_key == idem_headers["Idempotency-Key"])
    )).scalars().all()
    assert len(rows) == 1


@pytest.mark.asyncio
async def test_agent_run_persists_page_context(client, db_session):
    """侧栏任务必须把页面上下文写入异步任务输入，供后台执行器使用。"""
    headers = await _register_agent_user(
        client,
        db_session,
        f"agent-context-{uuid.uuid4().hex[:8]}@test.com",
    )
    page_context = {
        "route": "/app/images",
        "page": "图片工作台",
        "details": ["商品 TERRA", "Amazon 主图"],
        "asset_id": "asset-1",
        "asset_name": "terrace-main.jpg",
    }

    response = await client.post(
        "/api/v1/agent/run",
        json={
            "instruction": "帮我判断当前主图是否合适",
            "page_context": page_context,
        },
        headers=headers,
    )

    assert response.status_code == 202, response.text
    task = (
        await db_session.execute(
            select(AgentTask).where(
                AgentTask.id == uuid.UUID(response.json()["task_id"])
            )
        )
    ).scalar_one()
    assert json.loads(task.input)["page_context"] == page_context


# ── 执行器：成功 / 积分不足 ────────────────────────────────────
class _FakeOrchestrator:
    """与 AgentOrchestrator 同签名：接收 on_step 进度回调，模拟逐步执行。"""

    def __init__(self, user, db, on_step=None, campaign_id=None):
        self.on_step = on_step
        self.campaign_id = campaign_id
        self.steps = [
            {"action": "analyze", "status": "success", "title": "分析商品"},
            {"action": "answer", "status": "success", "title": "给出结论"},
        ]

    async def run(self, instruction, history=None):
        if self.on_step:
            await self.on_step(self.steps[:1])
            await self.on_step(self.steps)
        return {"summary": "可以做", "status": "success", "steps": self.steps}

    async def run_workflow(self, workflow, params):
        return {"summary": "工作流完成", "status": "success", "steps": []}


class _PartialOrchestrator(_FakeOrchestrator):
    async def run(self, instruction, history=None):
        return {
            "summary": "部分完成",
            "status": "partial",
            "steps": [{"action": "scrape_1688", "status": "failed", "error": "抓取失败"}],
        }


class _NeedsInputOrchestrator(_FakeOrchestrator):
    async def run(self, instruction, history=None):
        steps = [{
            "action": "analyze_product_decision",
            "label": "商品判断",
            "status": "needs_input",
            "summary": "请补充 1688 商品链接",
        }]
        if self.on_step:
            await self.on_step(steps)
        return {
            "summary": "请补充 1688 商品链接后继续。",
            "status": "success",
            "steps": steps,
        }


class _SlowOrchestrator(_FakeOrchestrator):
    async def run(self, instruction, history=None):
        await asyncio.sleep(0.3)
        return await super().run(instruction, history)


@pytest.mark.asyncio
async def test_execute_agent_task_success(monkeypatch):
    """执行器成功：助手消息落库、标题生成、扣 1 分、任务 succeeded。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)
    monkeypatch.setattr(exe, "AgentOrchestrator", _FakeOrchestrator)

    async with factory() as db:
        user = User(email="task-ok@test.com", username="taskok", password_hash="x", credits=30)
        db.add(user)
        await db.flush()
        conv = Conversation(user_id=user.id)
        db.add(conv)
        await db.flush()
        task = AgentTask(
            user_id=user.id,
            task_type="agent_run",
            status="running",
            input=json.dumps({"instruction": "蓝牙耳机能不能做", "conversation_id": str(conv.id)}, ensure_ascii=False),
            cost=1,
        )
        db.add(task)
        await db.commit()
        task_id = task.id
        conv_id = conv.id

    await exe.execute_agent_task(task_id)

    async with factory() as db:
        t = (await db.execute(select(AgentTask).where(AgentTask.id == task_id))).scalar_one()
        assert t.status == "succeeded"

        u = (await db.execute(select(User).where(User.id == t.user_id))).scalar_one()
        assert u.credits == 29  # 成功扣 1 分

        msgs = (await db.execute(
            select(ConversationMessage).where(ConversationMessage.conversation_id == conv_id)
        )).scalars().all()
        assert any(m.role == "assistant" and m.content == "可以做" for m in msgs)


@pytest.mark.asyncio
async def test_execute_agent_task_finished_at_reflects_real_completion(monkeypatch):
    """完成时间必须取任务结束时，不能复用执行开始时的 now。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)
    monkeypatch.setattr(exe, "AgentOrchestrator", _SlowOrchestrator)

    async with factory() as db:
        user = User(
            email="task-finished-at@test.com",
            username="taskfinishedat",
            password_hash="x",
            credits=30,
        )
        db.add(user)
        await db.flush()
        task = AgentTask(
            user_id=user.id,
            task_type="agent_run",
            status="running",
            input=json.dumps({"instruction": "慢任务", "conversation_id": ""}),
            cost=1,
            started_at=datetime.now(timezone.utc),
        )
        db.add(task)
        await db.commit()
        task_id = task.id

    before = datetime.now(timezone.utc)
    await exe.execute_agent_task(task_id)

    async with factory() as db:
        finished = (
            await db.execute(select(AgentTask).where(AgentTask.id == task_id))
        ).scalar_one().finished_at

    assert finished is not None
    if finished.tzinfo is None:
        finished = finished.replace(tzinfo=timezone.utc)
    assert finished >= before + timedelta(seconds=0.2)


@pytest.mark.asyncio
async def test_execute_agent_task_syncs_mobile_turn_to_succeeded(monkeypatch):
    """移动任务完成后，AgentTurn 和输入状态必须同步为终态。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)
    monkeypatch.setattr(exe, "AgentOrchestrator", _FakeOrchestrator)

    async with factory() as db:
        user = User(
            email="task-mobile-sync@test.com",
            username="taskmobilesync",
            password_hash="x",
            credits=30,
        )
        db.add(user)
        await db.flush()
        workspace = Workspace(
            name="移动任务工作区",
            slug="task-mobile-sync",
            owner_user_id=user.id,
        )
        db.add(workspace)
        await db.flush()
        turn = AgentTurn(
            workspace_id=workspace.id,
            created_by_user_id=user.id,
            input_type="text",
            text="帮我上架一个新品",
            status="pending",
            idempotency_key="task-mobile-sync-turn",
        )
        db.add(turn)
        await db.flush()
        turn_input = AgentTurnInput(
            workspace_id=workspace.id,
            agent_turn_id=turn.id,
            input_type="text",
            text_content=turn.text,
            status="received",
        )
        db.add(turn_input)
        task = AgentTask(
            user_id=user.id,
            workspace_id=workspace.id,
            task_type="agent_run",
            status="running",
            input=json.dumps(
                {
                    "instruction": turn.text,
                    "conversation_id": "",
                    "workspace": "general",
                    "page_context": {
                        "source": "mobile_app",
                        "agent_turn_id": str(turn.id),
                    },
                },
                ensure_ascii=False,
            ),
            idempotency_key=f"mobile:{turn.id}",
            cost=1,
        )
        db.add(task)
        await db.commit()
        task_id = task.id
        turn_id = turn.id
        turn_input_id = turn_input.id

    await exe.execute_agent_task(task_id)

    async with factory() as db:
        task_now = await db.get(AgentTask, task_id)
        turn_now = await db.get(AgentTurn, turn_id)
        input_now = await db.get(AgentTurnInput, turn_input_id)

    assert task_now.status == "succeeded"
    assert turn_now.status == "succeeded"
    assert input_now.status == "completed"


@pytest.mark.asyncio
async def test_execute_agent_task_keeps_needs_input_waiting_for_user(monkeypatch):
    """需要用户补充信息时，任务可结束但 Turn/WorkItem 不能标成已完成。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)
    monkeypatch.setattr(exe, "AgentOrchestrator", _NeedsInputOrchestrator)

    async with factory() as db:
        user = User(
            email="task-needs-input@test.com",
            username="taskneedsinput",
            password_hash="x",
            credits=30,
        )
        db.add(user)
        await db.flush()
        workspace = Workspace(
            name="等待补充工作区",
            slug="task-needs-input",
            owner_user_id=user.id,
        )
        db.add(workspace)
        await db.flush()
        turn = AgentTurn(
            workspace_id=workspace.id,
            created_by_user_id=user.id,
            input_type="text",
            text="帮我上架",
            status="pending",
            idempotency_key="task-needs-input-turn",
        )
        db.add(turn)
        await db.flush()
        turn_input = AgentTurnInput(
            workspace_id=workspace.id,
            agent_turn_id=turn.id,
            input_type="text",
            text_content=turn.text,
            status="received",
        )
        db.add(turn_input)
        task = AgentTask(
            user_id=user.id,
            workspace_id=workspace.id,
            task_type="agent_run",
            status="running",
            input=json.dumps({
                "instruction": turn.text,
                "conversation_id": "",
                "workspace": "general",
                "page_context": {
                    "source": "mobile_app",
                    "agent_turn_id": str(turn.id),
                },
            }, ensure_ascii=False),
            idempotency_key=f"mobile:{turn.id}",
            cost=1,
        )
        db.add(task)
        await db.flush()
        work_item = WorkItem(
            workspace_id=workspace.id,
            kind="agent_request",
            source="agent",
            title="帮我上架",
            summary="Agent 正在处理",
            status="running",
            requires_action="none",
            current_step="Agent 正在处理",
            source_type="agent_task",
            source_id=str(task.id),
        )
        db.add(work_item)
        await db.commit()
        task_id = task.id
        turn_id = turn.id
        turn_input_id = turn_input.id
        work_item_id = work_item.id

    await exe.execute_agent_task(task_id)

    async with factory() as db:
        task_now = await db.get(AgentTask, task_id)
        turn_now = await db.get(AgentTurn, turn_id)
        input_now = await db.get(AgentTurnInput, turn_input_id)
        work_now = await db.get(WorkItem, work_item_id)

    assert task_now.status == "succeeded"
    assert turn_now.status == "waiting_user"
    assert input_now.status == "waiting_user"
    assert work_now.status == "waiting_user"
    assert work_now.requires_action == "input"


@pytest.mark.parametrize(
    ("task_status", "turn_status", "input_status"),
    [
        ("running", "running", "processing"),
        ("partial", "partial", "completed"),
        ("failed", "failed", "failed"),
    ],
)
@pytest.mark.asyncio
async def test_sync_agent_turn_status_maps_task_terminal_states(
    task_status,
    turn_status,
    input_status,
):
    """AgentTurn 状态映射必须与 App 的生命周期判断一致。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with factory() as db:
        user = User(
            email=f"turn-map-{task_status}@test.com",
            username=f"turnmap{task_status}",
            password_hash="x",
        )
        db.add(user)
        await db.flush()
        workspace = Workspace(
            name="状态映射工作区",
            slug=f"turn-map-{task_status}",
            owner_user_id=user.id,
        )
        db.add(workspace)
        await db.flush()
        turn = AgentTurn(
            workspace_id=workspace.id,
            created_by_user_id=user.id,
            input_type="text",
            text="状态映射",
            status="pending",
        )
        db.add(turn)
        await db.flush()
        turn_input = AgentTurnInput(
            workspace_id=workspace.id,
            agent_turn_id=turn.id,
            input_type="text",
            text_content="状态映射",
            status="received",
        )
        db.add(turn_input)
        await db.commit()

        await sync_agent_turn_status(db, turn=turn, task_status=task_status)
        await db.commit()

        assert turn.status == turn_status
        assert turn_input.status == input_status


@pytest.mark.asyncio
async def test_execute_agent_task_injects_campaign_context(monkeypatch):
    """活动任务必须把活动、商品事实和 campaign_id 传给编排器。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)

    captured: dict[str, str] = {}

    class _CampaignOrchestrator:
        def __init__(self, user, db, on_step=None, campaign_id=None):
            captured["campaign_id"] = campaign_id or ""

        async def run(self, instruction, history=None):
            captured["instruction"] = instruction
            return {"summary": "活动任务完成", "status": "success", "steps": []}

        async def run_workflow(self, workflow, params):
            return {"summary": "工作流完成", "status": "success", "steps": []}

    monkeypatch.setattr(exe, "AgentOrchestrator", _CampaignOrchestrator)

    async with factory() as db:
        user = User(
            email="task-campaign@test.com",
            username="taskcampaign",
            password_hash="x",
            credits=30,
        )
        db.add(user)
        await db.flush()
        campaign_owner = User(
            email="task-campaign-owner@test.com",
            username="taskcampaignowner",
            password_hash="x",
            credits=30,
        )
        db.add(campaign_owner)
        await db.flush()
        product = Product(
            user_id=campaign_owner.id,
            url="https://detail.1688.com/offer/campaign-task.html",
            title="节日香薰礼盒",
            price=59.9,
        )
        db.add(product)
        await db.flush()
        campaign = MarketingCampaign(
            user_id=campaign_owner.id,
            product_id=product.id,
            title="圣诞转化活动",
            budget_credits=300,
            brief_json='{"offer":"限时八折"}',
        )
        db.add(campaign)
        await db.flush()
        task = AgentTask(
            user_id=user.id,
            task_type="agent_run",
            status="running",
            input=json.dumps(
                {
                    "instruction": "生成活动主图",
                    "conversation_id": "",
                    "campaign_id": str(campaign.id),
                },
                ensure_ascii=False,
            ),
            cost=1,
        )
        db.add(task)
        await db.commit()
        task_id = task.id
        campaign_id = campaign.id

    await exe.execute_agent_task(task_id)

    assert captured["campaign_id"] == str(campaign_id)
    assert "圣诞转化活动" in captured["instruction"]
    assert "节日香薰礼盒" in captured["instruction"]
    assert "限时八折" in captured["instruction"]


@pytest.mark.asyncio
async def test_execute_agent_task_injects_page_context(monkeypatch):
    """页面上下文必须进入编排器指令，同时保留用户原始指令。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)

    captured: dict[str, str] = {}

    class _ContextOrchestrator:
        def __init__(self, user, db, on_step=None, campaign_id=None):
            captured["campaign_id"] = campaign_id or ""

        async def run(self, instruction, history=None):
            captured["instruction"] = instruction
            return {"summary": "完成", "status": "success", "steps": []}

        async def run_workflow(self, workflow, params):
            return {"summary": "完成", "status": "success", "steps": []}

    monkeypatch.setattr(exe, "AgentOrchestrator", _ContextOrchestrator)

    async with factory() as db:
        user = User(
            email="task-page-context@test.com",
            username="taskpagecontext",
            password_hash="x",
            credits=30,
        )
        db.add(user)
        await db.flush()
        task = AgentTask(
            user_id=user.id,
            task_type="agent_run",
            status="running",
            input=json.dumps(
                {
                    "instruction": "这个首帧适合做什么镜头",
                    "conversation_id": "",
                    "page_context": {
                        "route": "/app/videos",
                        "page": "视频工作台",
                        "details": ["商品图生视频", "高端静奢"],
                        "video_tab": "single",
                    },
                },
                ensure_ascii=False,
            ),
            cost=1,
        )
        db.add(task)
        await db.commit()
        task_id = task.id

    await exe.execute_agent_task(task_id)

    assert "这个首帧适合做什么镜头" in captured["instruction"]
    assert "[当前页面上下文]" in captured["instruction"]
    assert "视频工作台" in captured["instruction"]
    assert "商品图生视频" in captured["instruction"]
    assert "single" in captured["instruction"]


@pytest.mark.asyncio
async def test_execute_agent_task_insufficient_credits(monkeypatch):
    """积分不足：任务 failed 且提示积分不足，不扣分。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)
    monkeypatch.setattr(exe, "AgentOrchestrator", _FakeOrchestrator)

    async with factory() as db:
        user = User(email="task-nocred@test.com", username="tasknocred", password_hash="x", credits=0)
        db.add(user)
        await db.flush()
        task = AgentTask(user_id=user.id, task_type="agent_run", status="running",
                         input=json.dumps({"instruction": "hi", "conversation_id": ""}, ensure_ascii=False),
                         cost=1)
        db.add(task)
        await db.commit()
        task_id = task.id

    await exe.execute_agent_task(task_id)

    async with factory() as db:
        t = (await db.execute(select(AgentTask).where(AgentTask.id == task_id))).scalar_one()
        assert t.status == "failed"
        assert "积分不足" in (t.error or "")


@pytest.mark.asyncio
async def test_execute_agent_task_partial_does_not_charge(monkeypatch):
    """部分完成不能伪装成 succeeded，也不应扣整单积分。"""
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)
    monkeypatch.setattr(exe, "AgentOrchestrator", _PartialOrchestrator)

    async with factory() as db:
        user = User(email="task-partial@test.com", username="partial", password_hash="x", credits=30)
        db.add(user)
        await db.flush()
        task = AgentTask(
            user_id=user.id,
            task_type="agent_run",
            status="running",
            input=json.dumps({"instruction": "抓取商品", "conversation_id": ""}, ensure_ascii=False),
            cost=1,
        )
        db.add(task)
        await db.commit()
        task_id = task.id
        user_id = user.id

    await exe.execute_agent_task(task_id)

    async with factory() as db:
        task_now = (await db.execute(select(AgentTask).where(AgentTask.id == task_id))).scalar_one()
        user_now = (await db.execute(select(User).where(User.id == user_id))).scalar_one()
        assert task_now.status == "partial"
        assert user_now.credits == 30


@pytest.mark.asyncio
async def test_execute_agent_task_stops_when_cancel_requested(monkeypatch):
    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(exe, "async_session_factory", factory)

    task_id_holder: dict[str, uuid.UUID] = {}

    class _CancellableOrchestrator:
        def __init__(self, user, db, on_step=None, campaign_id=None):
            self.on_step = on_step

        async def run(self, instruction, history=None):
            async with factory() as other_db:
                other_task = await other_db.get(
                    AgentTask,
                    task_id_holder["task_id"],
                )
                other_task.status = "cancel_requested"
                await other_db.commit()
            if self.on_step:
                await self.on_step([
                    {"action": "step_1", "status": "success", "title": "第一步"},
                ])
            return {
                "summary": "不应完成",
                "status": "success",
                "steps": [],
            }

        async def run_workflow(self, workflow, params):
            return {
                "summary": "不应完成",
                "status": "success",
                "steps": [],
            }

    monkeypatch.setattr(exe, "AgentOrchestrator", _CancellableOrchestrator)

    async with factory() as db:
        user = User(
            email="task-cancel-running@test.com",
            username="taskcancelrunning",
            password_hash="x",
            credits=30,
        )
        db.add(user)
        await db.flush()
        task = AgentTask(
            user_id=user.id,
            task_type="agent_run",
            status="running",
            input=json.dumps(
                {"instruction": "分析商品", "conversation_id": ""},
                ensure_ascii=False,
            ),
            cost=1,
        )
        db.add(task)
        await db.flush()
        db.add(
            WorkItem(
                workspace_id=(await exe.ensure_personal_workspace(db, user)).id,
                kind="agent_request",
                source="agent",
                title="取消测试任务",
                summary="等待执行",
                status="running",
                current_step="Agent 正在处理",
                source_type="agent_task",
                source_id=str(task.id),
            )
        )
        await db.commit()
        task_id_holder["task_id"] = task.id
        user_id = user.id

    await exe.execute_agent_task(task_id_holder["task_id"])

    async with factory() as db:
        task = await db.get(AgentTask, task_id_holder["task_id"])
        user = await db.get(User, user_id)
        item = (
            await db.execute(
                select(WorkItem).where(
                    WorkItem.source_type == "agent_task",
                    WorkItem.source_id == str(task_id_holder["task_id"]),
                )
            )
        ).scalar_one()
        assert task.status == "cancelled"
        assert user.credits == 30
        assert item.status == "cancelled"


# ── 调度器抢占 + 僵尸任务恢复 ──────────────────────────────────
@pytest.mark.asyncio
async def test_dispatch_agent_tasks_wires_execution(monkeypatch):
    """分发接线：_dispatch_agent_tasks 抢占后把任务交给执行器（asyncio.gather）。"""
    from app.services import scheduler as sched_module
    from app.services import agent_task_executor as exe_module

    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(sched_module, "async_session_factory", factory)

    executed: list[str] = []

    async def fake_execute(task_id):
        executed.append(str(task_id))

    monkeypatch.setattr(exe_module, "execute_agent_task", fake_execute)

    async with factory() as db:
        user = User(email="wire@test.com", username="wireuser", password_hash="x", credits=30)
        db.add(user)
        await db.flush()
        task = AgentTask(user_id=user.id, task_type="agent_run", status="pending",
                         input=json.dumps({"instruction": "hi"}, ensure_ascii=False), cost=1)
        db.add(task)
        await db.commit()
        task_id = task.id

    sched = sched_module.SchedulerService()
    await sched._dispatch_agent_tasks()
    await sched.wait_for_background_tasks()

    assert len(executed) == 1
    assert executed[0] == str(task_id)


@pytest.mark.asyncio
async def test_dispatch_agent_tasks_does_not_block_scheduler(monkeypatch):
    """慢 Agent 必须在后台运行，调度 job 本身立即返回避免占满实例槽。"""
    from types import SimpleNamespace

    from app.services import scheduler as sched_module
    from app.services import agent_task_executor as exe_module

    task = SimpleNamespace(id=uuid.uuid4())
    started = asyncio.Event()
    release = asyncio.Event()

    async def fake_claim():
        return [task]

    async def fake_execute(_task_id):
        started.set()
        await release.wait()

    monkeypatch.setattr(exe_module, "execute_agent_task", fake_execute)

    sched = sched_module.SchedulerService()
    monkeypatch.setattr(sched, "_claim_agent_tasks", fake_claim)

    await asyncio.wait_for(sched._dispatch_agent_tasks(), timeout=0.3)
    await asyncio.wait_for(started.wait(), timeout=0.3)
    assert started.is_set()

    release.set()
    await sched.wait_for_background_tasks()


@pytest.mark.asyncio
async def test_claim_agent_tasks_recovers_stale(monkeypatch):
    """抢占逻辑：running 超时任务重新入队（attempt+1），pending 被抢占为 running。"""
    from app.services import scheduler as sched_module

    engine, factory = _make_static_factory()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    monkeypatch.setattr(sched_module, "async_session_factory", factory)

    async with factory() as db:
        user = User(email="claim@test.com", username="claimuser", password_hash="x", credits=30)
        db.add(user)
        await db.flush()
        stale = AgentTask(
            user_id=user.id, task_type="agent_run", status="running", attempt=0,
            input=json.dumps({"instruction": "hi"}, ensure_ascii=False),
            started_at=datetime.now(timezone.utc) - timedelta(minutes=10), cost=1,
        )
        pending = AgentTask(
            user_id=user.id, task_type="agent_run", status="pending",
            input=json.dumps({"instruction": "hi"}, ensure_ascii=False), cost=1,
        )
        cancel_requested = AgentTask(
            user_id=user.id,
            task_type="agent_run",
            status="cancel_requested",
            input=json.dumps({"instruction": "cancel"}, ensure_ascii=False),
            started_at=(
                datetime.now(timezone.utc) - timedelta(minutes=10)
            ),
            cost=1,
        )
        db.add_all([stale, pending, cancel_requested])
        await db.commit()
        stale_id, pending_id = stale.id, pending.id
        cancel_requested_id = cancel_requested.id

    sched = sched_module.SchedulerService()
    claimed = await sched._claim_agent_tasks()

    async with factory() as db:
        stale_now = (await db.execute(select(AgentTask).where(AgentTask.id == stale_id))).scalar_one()
        pending_now = (await db.execute(select(AgentTask).where(AgentTask.id == pending_id))).scalar_one()
        cancelled_now = (
            await db.execute(
                select(AgentTask).where(
                    AgentTask.id == cancel_requested_id
                )
            )
        ).scalar_one()
        # 僵尸任务重新入队
        assert stale_now.status == "pending"
        assert stale_now.attempt == 1
        assert stale_now.started_at is None
        # 本来 pending 的任务被抢占为 running
        assert pending_now.status == "running"
        assert pending_now.started_at is not None
        # 抢占返回里只有 pending 那条（僵尸任务只是重新入队，不在本轮执行）
        assert len(claimed) == 1
        assert claimed[0].id == pending_id
        assert cancelled_now.status == "cancelled"
        assert cancelled_now.finished_at is not None
