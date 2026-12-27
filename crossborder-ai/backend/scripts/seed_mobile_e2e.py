"""为移动端 P0 端到端测试写入隔离、可重复的本地数据。

脚本只允许连接本机 SQLite 或本机测试数据库，避免误写生产环境。
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
from datetime import datetime, timezone
from pathlib import Path
import sys
from uuid import UUID

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))
if any("sqlite" in str(value).lower() for value in sys.argv):
    # 本地 SQLite E2E 不读取生产密钥，只需要通过配置校验。
    os.environ.setdefault("USE_SQLITE", "true")
    os.environ.setdefault("SECRET_KEY", "mobile-e2e-only-app-secret")
    os.environ.setdefault("JWT_SECRET_KEY", "mobile-e2e-only-jwt-secret")

import app.models  # noqa: F401  # 注册全部模型后创建隔离表
from app.core.crypto import encrypt_value
from app.core.database import Base
from app.core.security import hash_password
from app.models.agent_task import AgentTask
from app.models.agent_work import AgentTurn, AgentTurnInput, WorkItem
from app.models.conversation import Conversation, ConversationMessage
from app.models.credit_wallet import CreditWallet
from app.models.notification import NotificationOutbox
from app.models.shopify_channel import ShopifyChannel
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.models.workspace_credit_wallet import WorkspaceCreditWallet
from app.services.daily_plan import build_daily_plan
from app.services.notifications import create_notification
from app.services.password_reset import create_password_reset_token


ROOT = BACKEND_DIR.parent
TEST_DATA_PATH = ROOT / "mobile" / "e2e" / "test-data.json"


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="写入移动端 P0 E2E 隔离数据")
    parser.add_argument(
        "--database-url",
        required=True,
        help="仅允许本机 SQLite 或 localhost 测试库连接串",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="仅对本机 SQLite 删除并重建表，绝不可用于生产库",
    )
    return parser.parse_args()


def assert_safe_database_url(url: str, *, reset: bool) -> None:
    """拒绝远程地址和明显的生产域名。"""

    lowered = url.lower()
    if "veyaship.com" in lowered:
        raise SystemExit("拒绝向生产域名写入 E2E 数据")
    if lowered.startswith("sqlite"):
        return
    if "localhost" in lowered or "127.0.0.1" in lowered:
        if reset:
            raise SystemExit("--reset 只允许用于本机 SQLite")
        return
    raise SystemExit("只允许本机 SQLite 或 localhost 测试数据库")


def uuid_value(value: str) -> UUID:
    return UUID(value)


async def seed_database(database_url: str, *, reset: bool) -> dict:
    data = json.loads(TEST_DATA_PATH.read_text(encoding="utf-8"))
    engine = create_async_engine(database_url, echo=False)
    try:
        if reset:
            async with engine.begin() as connection:
                await connection.run_sync(Base.metadata.drop_all)
                await connection.run_sync(Base.metadata.create_all)
        else:
            async with engine.begin() as connection:
                await connection.run_sync(Base.metadata.create_all)

        session_factory = async_sessionmaker(
            engine,
            class_=AsyncSession,
            expire_on_commit=False,
        )
        async with session_factory() as db:
            await _upsert_fixture(db, data)
            await db.commit()

            workspace = await db.get(
                Workspace,
                uuid_value(data["workspace"]["id"]),
            )
            if workspace is None:
                raise RuntimeError("E2E 工作区创建失败")
            # 固定写入当天计划，保证离线首页和计划页有真实缓存数据。
            from zoneinfo import ZoneInfo

            business_date = datetime.now(
                ZoneInfo(data["workspace"]["timezone"])
            ).date()
            await build_daily_plan(
                db,
                workspace_id=workspace.id,
                business_date=business_date,
                timezone_name=data["workspace"]["timezone"],
            )
            await db.commit()
            reset_user = await db.get(
                User,
                uuid_value(data["accounts"]["resettable"]["id"]),
            )
            if reset_user is None:
                raise RuntimeError("重置密码测试账号创建失败")
            follow_up_turn = (
                await db.execute(
                    select(AgentTurn).where(
                        AgentTurn.workspace_id == workspace.id,
                        AgentTurn.idempotency_key
                        == "mobile-e2e-follow-up-turn",
                    )
                )
            ).scalar_one()
            return _seed_result(
                data,
                create_password_reset_token(reset_user),
                str(follow_up_turn.id),
            )
    finally:
        await engine.dispose()


async def _upsert_fixture(db: AsyncSession, data: dict) -> None:
    accounts = data["accounts"]
    standard_account = accounts["standard"]
    low_account = accounts["lowBalance"]
    viewer_account = accounts["viewer"]
    reset_account = accounts["resettable"]

    users = {
        key: User(
            id=uuid_value(account["id"]),
            email=account["email"],
            username=account["username"],
            password_hash=hash_password(account["password"]),
            credits=int(account["credits"]),
            plan=account["plan"],
        )
        for key, account in accounts.items()
    }
    for user in users.values():
        existing = await db.get(User, user.id)
        if existing is None:
            db.add(user)
            db.add(
                CreditWallet(
                    user_id=user.id,
                    plan_credits=int(user.credits or 0),
                    purchased_credits=0,
                )
            )
        else:
            existing.email = user.email
            existing.username = user.username
            existing.password_hash = user.password_hash
            existing.credits = user.credits
            existing.plan = user.plan
            existing.deleted_at = None
            existing.deletion_reason = None
    await db.flush()

    workspace_id = uuid_value(data["workspace"]["id"])
    workspace = await db.get(Workspace, workspace_id)
    if workspace is None:
        workspace = Workspace(
            id=workspace_id,
            name=data["workspace"]["name"],
            slug="mobile-e2e-standard",
            type="personal",
            owner_user_id=users["standard"].id,
            status="active",
            settings_json=json.dumps(
                {"timezone": data["workspace"]["timezone"]},
                ensure_ascii=False,
            ),
        )
        db.add(workspace)
    else:
        workspace.settings_json = json.dumps(
            {"timezone": data["workspace"]["timezone"]},
            ensure_ascii=False,
        )
    await db.flush()

    await _ensure_member(
        db,
        workspace.id,
        users["standard"].id,
        "owner",
    )
    await _ensure_member(
        db,
        workspace.id,
        users["viewer"].id,
        "viewer",
    )
    await _ensure_wallet(
        db,
        workspace.id,
        int(standard_account["credits"]),
    )

    # 零积分账号使用独立个人工作区，避免污染正常账号余额。
    low_workspace_id = UUID("0b000000-0000-4000-8000-000000000002")
    await _ensure_workspace(
        db,
        low_workspace_id,
        users["lowBalance"],
        "mobile-e2e-low",
        data["workspace"]["timezone"],
    )
    await _ensure_wallet(db, low_workspace_id, 0)

    reset_workspace_id = UUID("0b000000-0000-4000-8000-000000000003")
    await _ensure_workspace(
        db,
        reset_workspace_id,
        users["resettable"],
        "mobile-e2e-reset",
        data["workspace"]["timezone"],
    )
    await _ensure_wallet(
        db,
        reset_workspace_id,
        int(reset_account["credits"]),
    )

    store_data = data["workspace"]["store"]
    store_id = uuid_value(store_data["id"])
    store = await db.get(ShopifyChannel, store_id)
    if store is None:
        db.add(
            ShopifyChannel(
                id=store_id,
                user_id=users["standard"].id,
                workspace_id=workspace_id,
                shop_name=store_data["name"],
                shop_domain=store_data["name"],
                access_token=encrypt_value("e2e-only-not-a-real-token"),
                is_active=True,
            )
        )
    else:
        store.workspace_id = workspace_id
        store.user_id = users["standard"].id
        store.is_active = True
    await db.flush()

    for raw in data["workItems"].values():
        item_id = uuid_value(raw["id"])
        item = await db.get(WorkItem, item_id)
        if item is None:
            item = WorkItem(
                id=item_id,
                workspace_id=workspace_id,
                kind="order_exception",
                source="integration",
                title=raw["title"],
                summary=raw["summary"],
                status=raw["status"],
                priority=raw["priority"],
                requires_action=raw["requiresAction"],
                current_step=(
                    "等待你确认"
                    if raw["requiresAction"] != "none"
                    else "已完成"
                ),
                channel_type=store_data["channelType"],
                channel_id=str(store_id),
                created_at=datetime.now(timezone.utc),
            )
            db.add(item)
        else:
            item.workspace_id = workspace_id
            item.title = raw["title"]
            item.summary = raw["summary"]
            item.status = raw["status"]
            item.priority = raw["priority"]
            item.requires_action = raw["requiresAction"]
    await db.flush()

    await _upsert_follow_up_fixture(
        db,
        data=data,
        workspace_id=workspace_id,
        actor_user_id=users["standard"].id,
    )
    await db.flush()

    for key, raw in data["notifications"].items():
        await _replace_notification(
            db,
            workspace_id=workspace_id,
            user_id=users["standard"].id,
            raw=raw,
            dedupe_key=f"mobile-e2e:{key}",
        )
    await db.flush()


async def _upsert_follow_up_fixture(
    db: AsyncSession,
    *,
    data: dict,
    workspace_id: UUID,
    actor_user_id: UUID,
) -> None:
    """写入一条等待补充的任务，供 App 验证同一会话继续输入。"""

    raw = data["followUp"]
    conversation_id = uuid_value(raw["conversationId"])
    work_item_id = uuid_value(raw["workItemId"])
    instruction = raw["instruction"]
    summary = raw["summary"]
    step = {
        "action": "analyze_product_decision",
        "status": "needs_input",
        "summary": raw["stepSummary"],
    }

    conversation = await db.get(Conversation, conversation_id)
    if conversation is None:
        conversation = Conversation(
            id=conversation_id,
            user_id=actor_user_id,
            workspace_id=workspace_id,
            workspace="general",
            title=instruction[:50],
        )
        db.add(conversation)
        await db.flush()
        db.add(
            ConversationMessage(
                conversation_id=conversation_id,
                role="user",
                content=instruction,
            )
        )
        db.add(
            ConversationMessage(
                conversation_id=conversation_id,
                role="assistant",
                content=summary,
            )
        )

    turn = (
        await db.execute(
            select(AgentTurn).where(
                AgentTurn.workspace_id == workspace_id,
                AgentTurn.created_by_user_id == actor_user_id,
                AgentTurn.idempotency_key
                == "mobile-e2e-follow-up-turn",
            )
        )
    ).scalar_one_or_none()
    if turn is None:
        turn = AgentTurn(
            workspace_id=workspace_id,
            created_by_user_id=actor_user_id,
            input_type="text",
            text=instruction,
            status="waiting_user",
            idempotency_key="mobile-e2e-follow-up-turn",
        )
        db.add(turn)
        await db.flush()
        db.add(
            AgentTurnInput(
                workspace_id=workspace_id,
                agent_turn_id=turn.id,
                input_type="text",
                text_content=instruction,
                status="waiting_user",
            )
        )

    task = (
        await db.execute(
            select(AgentTask).where(
                AgentTask.user_id == actor_user_id,
                AgentTask.idempotency_key == f"mobile:{turn.id}",
            )
        )
    ).scalar_one_or_none()
    task_input = json.dumps(
        {
            "instruction": instruction,
            "conversation_id": str(conversation_id),
            "workspace": "general",
            "campaign_id": "",
            "page_context": {
                "source": "mobile_app",
                "agent_turn_id": str(turn.id),
                "input_type": "text",
            },
        },
        ensure_ascii=False,
    )
    task_progress = json.dumps({"steps": [step]}, ensure_ascii=False)
    task_result = json.dumps(
        {"summary": summary, "steps": [step]},
        ensure_ascii=False,
    )
    if task is None:
        task = AgentTask(
            user_id=actor_user_id,
            workspace_id=workspace_id,
            task_type="agent_run",
            status="succeeded",
            input=task_input,
            progress=task_progress,
            result=task_result,
            idempotency_key=f"mobile:{turn.id}",
            cost=1,
            reserved_credits=0,
            finished_at=datetime.now(timezone.utc),
        )
        db.add(task)
        await db.flush()
    else:
        task.status = "succeeded"
        task.input = task_input
        task.progress = task_progress
        task.result = task_result
        task.reserved_credits = 0

    work_item = await db.get(WorkItem, work_item_id)
    if work_item is None:
        db.add(
            WorkItem(
                id=work_item_id,
                workspace_id=workspace_id,
                kind="agent_request",
                source="agent",
                title="补充信息后继续处理",
                summary=summary,
                status="waiting_user",
                priority="normal",
                requires_action="input",
                current_step="等待你补充",
                source_type="agent_task",
                source_id=str(task.id),
                created_at=datetime.now(timezone.utc),
            )
        )
    else:
        work_item.source_id = str(task.id)


async def _ensure_workspace(
    db: AsyncSession,
    workspace_id: UUID,
    owner: User,
    slug: str,
    timezone_name: str,
) -> None:
    workspace = await db.get(Workspace, workspace_id)
    if workspace is None:
        workspace = Workspace(
            id=workspace_id,
            name=f"{owner.username}的出海工作区",
            slug=slug,
            type="personal",
            owner_user_id=owner.id,
            status="active",
            settings_json=json.dumps(
                {"timezone": timezone_name},
                ensure_ascii=False,
            ),
        )
        db.add(workspace)
    else:
        workspace.settings_json = json.dumps(
            {"timezone": timezone_name},
            ensure_ascii=False,
        )
    await db.flush()
    await _ensure_member(db, workspace.id, owner.id, "owner")


async def _ensure_member(
    db: AsyncSession,
    workspace_id: UUID,
    user_id: UUID,
    role: str,
) -> None:
    member = (
        await db.execute(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == workspace_id,
                WorkspaceMember.user_id == user_id,
            )
        )
    ).scalar_one_or_none()
    if member is None:
        db.add(
            WorkspaceMember(
                workspace_id=workspace_id,
                user_id=user_id,
                role=role,
                status="active",
            )
        )
    else:
        member.role = role
        member.status = "active"


async def _ensure_wallet(
    db: AsyncSession,
    workspace_id: UUID,
    credits: int,
) -> None:
    wallet = await db.get(WorkspaceCreditWallet, workspace_id)
    if wallet is None:
        wallet = WorkspaceCreditWallet(
            workspace_id=workspace_id,
            plan_credits=credits,
            purchased_credits=0,
        )
        db.add(wallet)
    else:
        wallet.plan_credits = credits
        wallet.purchased_credits = 0
        wallet.reserved_credits = 0
    await db.flush()


async def _replace_notification(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    user_id: UUID,
    raw: dict,
    dedupe_key: str,
) -> None:
    await db.execute(
        delete(NotificationOutbox).where(
            NotificationOutbox.workspace_id == workspace_id,
            NotificationOutbox.user_id == user_id,
            NotificationOutbox.dedupe_key == dedupe_key,
        )
    )
    await create_notification(
        db,
        workspace_id=workspace_id,
        user_id=user_id,
        notification_type=raw["type"],
        title=raw["title"],
        body=raw["body"],
        deep_link=raw["deepLink"],
        dedupe_key=dedupe_key,
    )


def _seed_result(
    data: dict,
    reset_token: str,
    follow_up_turn_id: str,
) -> dict:
    standard = data["accounts"]["standard"]
    return {
        "standardEmail": standard["email"],
        "standardPassword": standard["password"],
        "lowEmail": data["accounts"]["lowBalance"]["email"],
        "lowPassword": data["accounts"]["lowBalance"]["password"],
        "resetEmail": data["accounts"]["resettable"]["email"],
        "resetToken": reset_token,
        "workspaceId": data["workspace"]["id"],
        "primaryWorkItemId": data["workItems"]["primary"]["id"],
        "followUpTurnId": follow_up_turn_id,
        "displayName": standard["username"],
        "apiBaseUrl": data["apiBaseUrl"],
    }


async def main() -> None:
    args = parse_args()
    assert_safe_database_url(args.database_url, reset=args.reset)
    result = await seed_database(
        args.database_url,
        reset=args.reset,
    )
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    asyncio.run(main())
