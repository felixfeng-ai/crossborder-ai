"""移动端 Agent 输入转持久任务。"""

import json
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent_task import AgentTask
from app.models.agent_work import (
    AgentTurn,
    AgentTurnInput,
    WorkItem,
    WorkItemEvent,
)
from app.models.audio_asset import AudioAsset
from app.models.conversation import Conversation, ConversationMessage
from app.models.image_asset import ImageAsset
from app.models.marketing_campaign import MarketingCampaign
from app.models.user import User
from app.models.workspace import Workspace
from app.services.agent_quote import (
    AGENT_RUN_COST,
    build_workspace_agent_quote,
)
from app.services.agent_result_state import result_needs_user_input
from app.services.workspace_billing import (
    release_agent_task_reservation,
    reserve_workspace_credits,
)
from app.services.work_items import (
    complete_work_item_from_agent_task,
    create_work_item,
)


class AgentTurnConflict(ValueError):
    """相同幂等键对应不同输入。"""


class AgentTurnAssetError(ValueError):
    """输入素材不属于当前用户或已经失效。"""


class AgentTurnContextError(ValueError):
    """对话、活动或关联工作项不属于当前工作区。"""


class AgentTurnInsufficientCredits(ValueError):
    """当前工作区没有足够可用积分，任务不得创建。"""


class AgentTurnPlanRequired(ValueError):
    """当前工作区套餐不支持 Agent 执行。"""


class AgentTurnStateError(ValueError):
    """当前任务状态不允许取消或重试。"""


TURN_STATUS_BY_TASK_STATUS = {
    "pending": "pending",
    "running": "running",
    "cancel_requested": "running",
    "succeeded": "succeeded",
    "partial": "partial",
    "failed": "failed",
    "cancelled": "cancelled",
}

INPUT_STATUS_BY_TASK_STATUS = {
    "pending": "received",
    "running": "processing",
    "cancel_requested": "processing",
    "succeeded": "completed",
    "partial": "completed",
    "failed": "failed",
    "cancelled": "cancelled",
}


async def sync_agent_turn_status(
    db: AsyncSession,
    *,
    turn: AgentTurn,
    task_status: str,
    task_result: dict | None = None,
) -> bool:
    """把后台任务状态同步到移动端 AgentTurn 和输入明细。

    执行器完成时调用一次；详情接口也会调用，用于修复历史任务或进程在提交前中断
    造成的 pending/running 残留。
    """

    needs_user_input = (
        task_status == "succeeded"
        and result_needs_user_input(task_result)
    )
    turn_status = (
        "waiting_user"
        if needs_user_input
        else TURN_STATUS_BY_TASK_STATUS.get(task_status)
    )
    if turn_status is None:
        return False
    changed = turn.status != turn_status
    turn.status = turn_status

    input_status = (
        "waiting_user"
        if needs_user_input
        else INPUT_STATUS_BY_TASK_STATUS[task_status]
    )
    inputs = (
        await db.execute(
            select(AgentTurnInput).where(
                AgentTurnInput.workspace_id == turn.workspace_id,
                AgentTurnInput.agent_turn_id == turn.id,
            )
        )
    ).scalars().all()
    for item in inputs:
        if item.status != input_status:
            item.status = input_status
            changed = True
    if changed:
        await db.flush()
    return changed




async def _resolve_shared_conversation(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    actor_user_id: UUID,
    conversation_id: UUID | None,
    campaign_id: UUID | None,
    work_item_id: UUID | None,
    instruction: str,
) -> Conversation:
    """解析 App 与 Web 共用的对话，并保留活动上下文。"""

    if campaign_id is not None:
        campaign = (
            await db.execute(
                select(MarketingCampaign).where(
                    MarketingCampaign.id == campaign_id,
                    MarketingCampaign.workspace_id == workspace_id,
                )
            )
        ).scalar_one_or_none()
        if campaign is None:
            raise AgentTurnContextError("营销活动不存在")

    resolved_conversation_id = conversation_id
    if resolved_conversation_id is None and work_item_id is not None:
        item = (
            await db.execute(
                select(WorkItem).where(
                    WorkItem.id == work_item_id,
                    WorkItem.workspace_id == workspace_id,
                )
            )
        ).scalar_one_or_none()
        if item is None:
            raise AgentTurnContextError("工作项不存在")
        if item.source_type == "agent_task" and item.source_id:
            try:
                source_task = await db.get(AgentTask, UUID(item.source_id))
            except (TypeError, ValueError):
                source_task = None
            if source_task is not None and source_task.user_id == actor_user_id:
                try:
                    source_input = json.loads(source_task.input or "{}")
                except (TypeError, json.JSONDecodeError):
                    source_input = {}
                raw_conversation_id = source_input.get("conversation_id")
                if raw_conversation_id:
                    try:
                        resolved_conversation_id = UUID(
                            str(raw_conversation_id)
                        )
                    except (TypeError, ValueError):
                        resolved_conversation_id = None

    conversation = None
    if resolved_conversation_id is not None:
        conversation = (
            await db.execute(
                select(Conversation).where(
                    Conversation.id == resolved_conversation_id,
                    Conversation.user_id == actor_user_id,
                    Conversation.workspace_id == workspace_id,
                )
            )
        ).scalar_one_or_none()
        if conversation is None:
            raise AgentTurnContextError("对话不存在")
        if (
            campaign_id is not None
            and conversation.campaign_id is not None
            and conversation.campaign_id != campaign_id
        ):
            raise AgentTurnContextError("当前对话不属于所选营销活动")
        if conversation.campaign_id is None and campaign_id is not None:
            conversation.campaign_id = campaign_id
        if campaign_id is not None:
            conversation.workspace = "marketing"

    if conversation is None:
        conversation = Conversation(
            user_id=actor_user_id,
            workspace_id=workspace_id,
            workspace="marketing" if campaign_id is not None else "general",
            campaign_id=campaign_id,
        )
        db.add(conversation)
        await db.flush()

    db.add(
        ConversationMessage(
            conversation_id=conversation.id,
            role="user",
            content=instruction,
        )
    )
    return conversation


async def create_agent_turn(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    actor_user_id: UUID,
    input_type: str,
    text: str | None,
    source_url: str | None,
    asset_ids: list[UUID],
    idempotency_key: str,
    audio_asset_id: UUID | None = None,
    parent_work_item_id: UUID | None = None,
    conversation_id: UUID | None = None,
    campaign_id: UUID | None = None,
    work_item_id: UUID | None = None,
    execution_quote_id: str | None = None,
) -> tuple[AgentTurn, AgentTask, WorkItem]:
    audio_asset: AudioAsset | None = None
    final_text = text
    if audio_asset_id is not None:
        if input_type != "voice":
            raise AgentTurnAssetError("语音素材只能用于语音输入")
        audio_asset = await db.get(AudioAsset, audio_asset_id)
        now = datetime.now(timezone.utc)
        expires_at = audio_asset.expires_at if audio_asset else None
        if (
            audio_asset is None
            or audio_asset.user_id != actor_user_id
            or audio_asset.workspace_id != workspace_id
            or audio_asset.status != "ready"
            or expires_at is None
            or (
                expires_at.replace(tzinfo=timezone.utc)
                if expires_at.tzinfo is None
                else expires_at
            )
            <= now
        ):
            raise AgentTurnAssetError("语音素材不存在、已过期或不属于当前用户")
        final_text = (text or audio_asset.transcript).strip()
        if not final_text:
            raise AgentTurnAssetError("语音内容为空")
    elif input_type == "voice":
        raise AgentTurnAssetError("语音输入缺少已转写的语音素材")

    unique_asset_ids = list(dict.fromkeys(asset_ids))
    quote_parameters = {
        "input_type": input_type,
        "text": text or "",
        "source_url": source_url or "",
        "asset_ids": [str(item) for item in unique_asset_ids],
        "audio_asset_id": (
            str(audio_asset_id) if audio_asset_id is not None else ""
        ),
    }
    quote_uuid = None
    if execution_quote_id:
        from app.services.execution_quote_service import (
            ExecutionQuoteError,
            parse_quote_header,
            validate_optional_execution_quote,
        )

        actor = await db.get(User, actor_user_id)
        if actor is None:
            raise AgentTurnContextError("当前用户不存在")
        try:
            quote_uuid = parse_quote_header(execution_quote_id)
            await validate_optional_execution_quote(
                db,
                execution_quote_id,
                user=actor,
                workspace_id=workspace_id,
                capability="agent.turn",
                target_id=str(workspace_id),
                parameters=quote_parameters,
            )
        except ExecutionQuoteError:
            raise
    if unique_asset_ids:
        owned_assets = (
            await db.execute(
                select(ImageAsset.id).where(
                    ImageAsset.id.in_(unique_asset_ids),
                    ImageAsset.user_id == actor_user_id,
                    ImageAsset.workspace_id == workspace_id,
                )
            )
        ).scalars().all()
        if len(owned_assets) != len(unique_asset_ids):
            raise AgentTurnAssetError("素材不存在或不属于当前用户")

    existing = (
        await db.execute(
            select(AgentTurn).where(
                AgentTurn.workspace_id == workspace_id,
                AgentTurn.created_by_user_id == actor_user_id,
                AgentTurn.idempotency_key == idempotency_key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        if existing.input_type != input_type or (existing.text or "") != (
            final_text or ""
        ):
            raise AgentTurnConflict("相同幂等键对应不同输入")
        if audio_asset_id is not None:
            existing_input = (
                await db.execute(
                    select(AgentTurnInput).where(
                        AgentTurnInput.workspace_id == workspace_id,
                        AgentTurnInput.agent_turn_id == existing.id,
                        AgentTurnInput.input_type == "voice",
                    )
                )
            ).scalar_one_or_none()
            if (
                existing_input is None
                or existing_input.asset_id != audio_asset_id
            ):
                raise AgentTurnConflict("相同幂等键对应不同语音输入")
        task = (
            await db.execute(
                select(AgentTask).where(
                    AgentTask.user_id == actor_user_id,
                    AgentTask.idempotency_key == f"mobile:{existing.id}",
                )
            )
        ).scalar_one()
        try:
            task_input = json.loads(task.input or "{}")
        except (TypeError, json.JSONDecodeError):
            task_input = {}
        if (
            conversation_id is not None
            and str(task_input.get("conversation_id") or "")
            != str(conversation_id)
        ):
            raise AgentTurnConflict("相同幂等键对应不同对话")
        if (
            campaign_id is not None
            and str(task_input.get("campaign_id") or "") != str(campaign_id)
        ):
            raise AgentTurnConflict("相同幂等键对应不同营销活动")
        work_item = (
            await db.execute(
                select(WorkItem).where(
                    WorkItem.workspace_id == workspace_id,
                    WorkItem.source_type == "agent_task",
                    WorkItem.source_id == str(task.id),
                )
            )
        ).scalar_one()
        return existing, task, work_item

    workspace = await db.get(Workspace, workspace_id)
    user = await db.get(User, actor_user_id)
    if workspace is None or user is None:
        raise AgentTurnContextError("当前工作区或账号不可用")
    quote = await build_workspace_agent_quote(db, user, workspace)
    if not quote["entitled"]:
        raise AgentTurnPlanRequired(
            str(quote.get("blocking_reason") or "当前套餐不支持 Agent")
        )
    if not quote["sufficient_credits"]:
        raise AgentTurnInsufficientCredits(
            str(quote.get("blocking_reason") or "积分不足")
        )
    # 任务创建前锁定积分，避免两个并发提交同时通过报价检查。
    reserved_credits = await reserve_workspace_credits(
        db,
        workspace=workspace,
        actor_user_id=actor_user_id,
        amount=AGENT_RUN_COST,
    )

    instruction = final_text or source_url or f"移动端 {input_type} 输入"
    conversation = await _resolve_shared_conversation(
        db,
        workspace_id=workspace_id,
        actor_user_id=actor_user_id,
        conversation_id=conversation_id,
        campaign_id=campaign_id,
        work_item_id=work_item_id,
        instruction=instruction,
    )

    turn = AgentTurn(
        workspace_id=workspace_id,
        created_by_user_id=actor_user_id,
        input_type=input_type,
        text=final_text,
        status="pending",
        idempotency_key=idempotency_key,
    )
    db.add(turn)
    await db.flush()

    if final_text and input_type != "voice":
        db.add(
            AgentTurnInput(
                workspace_id=workspace_id,
                agent_turn_id=turn.id,
                input_type="text",
                text_content=final_text,
                status="received",
            )
        )
    if audio_asset is not None:
        db.add(
            AgentTurnInput(
                workspace_id=workspace_id,
                agent_turn_id=turn.id,
                input_type="voice",
                text_content=final_text,
                transcript=audio_asset.transcript,
                asset_id=audio_asset.id,
                status="received",
            )
        )
    if source_url:
        db.add(
            AgentTurnInput(
                workspace_id=workspace_id,
                agent_turn_id=turn.id,
                input_type="link",
                source_url=source_url,
                status="received",
            )
        )
    for asset_id in unique_asset_ids:
        db.add(
            AgentTurnInput(
                workspace_id=workspace_id,
                agent_turn_id=turn.id,
                input_type="image" if input_type == "image" else "asset",
                asset_id=asset_id,
                status="received",
            )
        )
    await db.flush()

    effective_campaign_id = campaign_id or conversation.campaign_id
    task = AgentTask(
        user_id=actor_user_id,
        # 与移动输入保持一致的工作区归属，取消、扣费和审计才能定位钱包。
        workspace_id=workspace_id,
        task_type="agent_run",
        status="pending",
        input=json.dumps(
            {
                "instruction": instruction,
                "conversation_id": str(conversation.id),
                "workspace": conversation.workspace,
                "campaign_id": (
                    str(effective_campaign_id)
                    if effective_campaign_id is not None
                    else ""
                ),
                "page_context": {
                    "source": "mobile_app",
                    "agent_turn_id": str(turn.id),
                    "input_type": input_type,
                    "source_url": source_url,
                    "asset_ids": [str(asset_id) for asset_id in unique_asset_ids],
                    "audio_asset_id": (
                        str(audio_asset.id) if audio_asset is not None else None
                    ),
                    "audio_language": (
                        audio_asset.detected_language
                        if audio_asset is not None
                        else None
                    ),
                    "campaign_id": (
                        str(effective_campaign_id)
                        if effective_campaign_id is not None
                        else None
                    ),
                },
            },
            ensure_ascii=False,
        ),
        idempotency_key=f"mobile:{turn.id}",
        cost=AGENT_RUN_COST,
        reserved_credits=reserved_credits,
        execution_quote_id=quote_uuid,
    )
    db.add(task)
    await db.flush()
    if execution_quote_id:
        from app.services.execution_quote_service import (
            ExecutionQuoteError,
            consume_optional_execution_quote,
        )

        actor = await db.get(User, actor_user_id)
        try:
            await consume_optional_execution_quote(
                db,
                execution_quote_id,
                user=actor,
                workspace_id=workspace_id,
                capability="agent.turn",
                target_id=str(workspace_id),
                parameters=quote_parameters,
                reference_type="agent_task",
                reference_id=str(task.id),
            )
        except ExecutionQuoteError:
            raise

    work_item = await create_work_item(
        db,
        workspace_id=workspace_id,
        actor_user_id=actor_user_id,
        kind="agent_request",
        source="agent",
        title=(final_text or "Agent 已接收新指令")[:60],
        summary=(
            "Agent 正在理解并处理你的语音指令。"
            if audio_asset is not None
            else "Agent 正在理解并处理你的输入。"
        ),
        priority="normal",
        requires_action="none",
        status="running",
        current_step="Agent 正在处理",
        source_type="agent_task",
        source_id=str(task.id),
    )
    if parent_work_item_id is not None:
        parent_work_item = await db.get(WorkItem, parent_work_item_id)
        if (
            parent_work_item is not None
            and parent_work_item.workspace_id == workspace_id
            and parent_work_item.status == "waiting_user"
        ):
            parent_work_item.status = "succeeded"
            parent_work_item.requires_action = "none"
            parent_work_item.current_step = "已继续处理"
            parent_work_item.version += 1
            db.add(
                WorkItemEvent(
                    workspace_id=workspace_id,
                    work_item_id=parent_work_item.id,
                    event_type="work_item.follow_up.started",
                    actor_user_id=actor_user_id,
                    payload_json=json.dumps(
                        {
                            "agent_turn_id": str(turn.id),
                            "version": parent_work_item.version,
                        },
                        ensure_ascii=False,
                    ),
                )
            )
    await db.flush()
    return turn, task, work_item


async def _find_turn_task(
    db: AsyncSession,
    *,
    turn: AgentTurn,
) -> AgentTask | None:
    """读取移动输入对应的后台任务。"""

    return (
        await db.execute(
            select(AgentTask).where(
                AgentTask.user_id == turn.created_by_user_id,
                AgentTask.idempotency_key == f"mobile:{turn.id}",
            )
        )
    ).scalar_one_or_none()


async def cancel_agent_turn(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    actor_user_id: UUID,
    turn_id: UUID,
) -> tuple[AgentTurn, AgentTask | None]:
    """取消待执行任务或请求运行中任务协作式停止。"""

    turn = (
        await db.execute(
            select(AgentTurn).where(
                AgentTurn.workspace_id == workspace_id,
                AgentTurn.id == turn_id,
                AgentTurn.created_by_user_id == actor_user_id,
            )
        )
    ).scalar_one_or_none()
    if turn is None:
        raise AgentTurnContextError("Agent 输入不存在")
    task = await _find_turn_task(db, turn=turn)
    if task is None:
        raise AgentTurnStateError("Agent 任务尚未创建")
    if task.status in {"cancelled", "cancel_requested"}:
        await sync_agent_turn_status(
            db,
            turn=turn,
            task_status=task.status,
        )
        return turn, task
    if task.status == "pending":
        task.status = "cancelled"
        task.error = "用户已取消任务"
        task.finished_at = datetime.now(timezone.utc)
        await release_agent_task_reservation(db, task)
    elif task.status == "running":
        # 运行中的任务只能请求停止，由执行器在下一个步骤边界完成取消。
        task.status = "cancel_requested"
        task.error = "用户已请求取消任务"
    else:
        raise AgentTurnStateError("当前任务状态不能取消")
    await sync_agent_turn_status(
        db,
        turn=turn,
        task_status=task.status,
    )
    await db.flush()
    return turn, task


async def retry_agent_turn(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    actor_user_id: UUID,
    turn_id: UUID,
    idempotency_key: str,
) -> tuple[AgentTurn, AgentTask, WorkItem]:
    """从失败或取消输入创建新任务，沿用会话与工作项上下文。"""

    previous_turn = (
        await db.execute(
            select(AgentTurn).where(
                AgentTurn.workspace_id == workspace_id,
                AgentTurn.id == turn_id,
                AgentTurn.created_by_user_id == actor_user_id,
            )
        )
    ).scalar_one_or_none()
    if previous_turn is None:
        raise AgentTurnContextError("Agent 输入不存在")
    previous_task = await _find_turn_task(db, turn=previous_turn)
    if previous_task is None or previous_task.status not in {
        "failed",
        "cancelled",
        "partial",
    }:
        raise AgentTurnStateError("只有失败、取消或部分完成的任务可以重试")
    try:
        task_input = json.loads(previous_task.input or "{}")
    except (TypeError, json.JSONDecodeError):
        task_input = {}
    page_context = task_input.get("page_context")
    if not isinstance(page_context, dict):
        page_context = {}
    raw_conversation_id = task_input.get("conversation_id")
    conversation_id = None
    if raw_conversation_id:
        try:
            conversation_id = UUID(str(raw_conversation_id))
        except (TypeError, ValueError):
            conversation_id = None
    previous_work_item = (
        await db.execute(
            select(WorkItem).where(
                WorkItem.workspace_id == workspace_id,
                WorkItem.source_type == "agent_task",
                WorkItem.source_id == str(previous_task.id),
            )
        )
    ).scalar_one_or_none()
    asset_ids = []
    for raw_asset_id in page_context.get("asset_ids") or []:
        try:
            asset_ids.append(UUID(str(raw_asset_id)))
        except (TypeError, ValueError):
            continue
    audio_asset_id = None
    if page_context.get("audio_asset_id"):
        try:
            audio_asset_id = UUID(str(page_context["audio_asset_id"]))
        except (TypeError, ValueError):
            audio_asset_id = None
    campaign_id = None
    if page_context.get("campaign_id"):
        try:
            campaign_id = UUID(str(page_context["campaign_id"]))
        except (TypeError, ValueError):
            campaign_id = None
    return await create_agent_turn(
        db,
        workspace_id=workspace_id,
        actor_user_id=actor_user_id,
        input_type=previous_turn.input_type,
        text=previous_turn.text,
        source_url=page_context.get("source_url"),
        asset_ids=asset_ids,
        audio_asset_id=audio_asset_id,
        idempotency_key=idempotency_key,
        parent_work_item_id=(
            previous_work_item.id if previous_work_item is not None else None
        ),
        conversation_id=conversation_id,
        campaign_id=campaign_id,
        work_item_id=(
            previous_work_item.id if previous_work_item is not None else None
        ),
    )


async def get_agent_turn_detail(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    turn_id: UUID,
) -> tuple[AgentTurn, AgentTask | None, WorkItem | None] | None:
    """读取移动 Agent 任务的状态、步骤和关联工作项。"""

    turn = (
        await db.execute(
            select(AgentTurn).where(
                AgentTurn.workspace_id == workspace_id,
                AgentTurn.id == turn_id,
            )
        )
    ).scalar_one_or_none()
    if turn is None:
        return None
    task = (
        await db.execute(
            select(AgentTask).where(
                AgentTask.user_id == turn.created_by_user_id,
                AgentTask.idempotency_key == f"mobile:{turn.id}",
            )
        )
    ).scalar_one_or_none()
    if task is not None:
        try:
            task_result = json.loads(task.result) if task.result else None
        except (TypeError, json.JSONDecodeError):
            task_result = None
        changed = await sync_agent_turn_status(
            db,
            turn=turn,
            task_status=task.status,
            task_result=task_result,
        )
        if task.status in {"succeeded", "partial", "failed"}:
            synced_work_item = await complete_work_item_from_agent_task(
                db,
                agent_task_id=task.id,
                status=task.status,
                summary=str((task_result or {}).get("summary") or ""),
                error=task.error,
                task_result=task_result,
            )
            changed = changed or synced_work_item is not None
        if changed:
            await db.commit()
    work_item = None
    if task is not None:
        work_item = (
            await db.execute(
                select(WorkItem).where(
                    WorkItem.workspace_id == workspace_id,
                    WorkItem.source_type == "agent_task",
                    WorkItem.source_id == str(task.id),
                )
            )
        ).scalar_one_or_none()
    return turn, task, work_item
