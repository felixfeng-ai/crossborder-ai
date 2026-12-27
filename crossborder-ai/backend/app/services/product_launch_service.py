"""商品上架闭环的持久任务创建、恢复与回写。"""

import json
from datetime import datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import and_, desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent_work import WorkItem, WorkItemEvent
from app.models.product import Product
from app.models.workspace import Workspace
from app.schemas.product_journey import (
    JourneyNextAction,
    ProductJourneyResponse,
    ProductLaunchTaskSummary,
)
from app.services.product_journey import get_product_journey
from app.services.work_items import create_work_item


PRODUCT_LAUNCH_KIND = "product_launch"


def _json(value: dict[str, Any]) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True)


def _load_json(raw: str | None) -> dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
    except (TypeError, json.JSONDecodeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _next_action_payload(
    action: JourneyNextAction | None,
) -> dict[str, Any] | None:
    return action.model_dump(mode="json") if action is not None else None


def _launch_snapshot(
    journey: ProductJourneyResponse,
    *,
    preserved_agent_task: dict[str, Any] | None,
) -> dict[str, Any]:
    """生成稳定的任务快照，排除 generated_at 等易变字段。"""

    current_stage = next(
        (
            stage.id
            for stage in journey.stages
            if stage.status != "completed"
        ),
        "complete",
    )
    snapshot: dict[str, Any] = {
        "schema_version": "1.0",
        "product_id": str(journey.product_id),
        "product_title": journey.product_title,
        "completion_percent": journey.completion_percent,
        "current_stage": current_stage,
        "stages": [stage.model_dump(mode="json") for stage in journey.stages],
        "missing_items": journey.missing_items,
        "next_action": _next_action_payload(journey.next_action),
        "next_actions": [
            item.model_dump(mode="json") for item in journey.next_actions
        ],
    }
    if preserved_agent_task:
        snapshot["last_agent_task"] = preserved_agent_task
    return snapshot


def _task_summary(item: WorkItem) -> ProductLaunchTaskSummary:
    return ProductLaunchTaskSummary(
        id=item.id,
        status=item.status,
        current_step=item.current_step,
        version=item.version,
        href=f"/app/tasks/{item.id}",
        updated_at=item.updated_at,
    )


def attach_launch_task(
    journey: ProductJourneyResponse,
    item: WorkItem | None,
) -> ProductJourneyResponse:
    """把持久任务摘要附加到商品旅程，不改变原有阶段计算结果。"""

    if item is None:
        return journey
    return journey.model_copy(update={"launch_task": _task_summary(item)})


def _task_fields(
    journey: ProductJourneyResponse,
) -> tuple[str, str, str, str]:
    title = f"完成「{journey.product_title}」上架闭环"
    next_action = journey.next_action
    if next_action is None:
        return (
            title,
            "商品出海主链路已完成，可继续观察经营数据。",
            "normal",
            "链路已完成",
        )
    priority = "urgent" if any(
        stage.status == "blocked" for stage in journey.stages
    ) else (
        "attention" if next_action.blocking else "normal"
    )
    return (
        title,
        f"下一步：{next_action.title}。{next_action.reason}",
        priority,
        next_action.title,
    )


async def _lock_product_and_find_task(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    product_id: UUID,
) -> WorkItem | None:
    # 固定商品行锁配合唯一活动任务查询，避免并发入口创建两条主任务。
    await db.execute(
        select(Product.id)
        .where(Product.id == product_id)
        .with_for_update()
    )
    return (
        await db.execute(
            select(WorkItem)
            .where(
                WorkItem.workspace_id == workspace_id,
                WorkItem.kind == PRODUCT_LAUNCH_KIND,
                WorkItem.source_type == "product",
                WorkItem.source_id == str(product_id),
                WorkItem.status != "cancelled",
            )
            .order_by(desc(WorkItem.created_at))
            .limit(1)
            .with_for_update()
        )
    ).scalar_one_or_none()


async def ensure_product_launch_work_item(
    db: AsyncSession,
    *,
    product: Product,
    user_id: UUID,
    workspace_id: UUID,
    include_legacy_personal_connections: bool = False,
    journey: ProductJourneyResponse | None = None,
    latest_agent_task: dict[str, Any] | None = None,
) -> WorkItem:
    """幂等创建或刷新商品上架主任务。

    `result_json` 保存可恢复快照；没有状态变化时不递增版本，也不重复写事件。
    """

    existing = await _lock_product_and_find_task(
        db,
        workspace_id=workspace_id,
        product_id=product.id,
    )
    current_journey = journey or await get_product_journey(
        db,
        product=product,
        user_id=user_id,
        workspace_id=workspace_id,
        include_legacy_personal_connections=include_legacy_personal_connections,
    )
    previous = _load_json(existing.result_json) if existing else {}
    preserved_agent_task = (
        latest_agent_task
        if latest_agent_task is not None
        else previous.get("last_agent_task")
    )
    snapshot = _launch_snapshot(
        current_journey,
        preserved_agent_task=(
            preserved_agent_task
            if isinstance(preserved_agent_task, dict)
            else None
        ),
    )
    title, summary, priority, current_step = _task_fields(current_journey)
    next_status = (
        "succeeded"
        if current_journey.next_action is None
        else "waiting_user"
    )
    result_json = _json(snapshot)

    if existing is None:
        item = await create_work_item(
            db,
            workspace_id=workspace_id,
            actor_user_id=user_id,
            kind=PRODUCT_LAUNCH_KIND,
            source="agent",
            title=title,
            summary=summary,
            priority=priority,
            requires_action="none",
            status=next_status,
            current_step=current_step,
            source_type="product",
            source_id=str(product.id),
            result=snapshot,
        )
        await db.refresh(item)
        return item

    changed = any(
        [
            existing.title != title,
            existing.summary != summary,
            existing.priority != priority,
            existing.status != next_status,
            existing.current_step != current_step,
            existing.result_json != result_json,
        ]
    )
    # 快照内容没有真实变化时直接复用，避免刷新页面导致版本和事件膨胀。
    if not changed:
        await db.refresh(existing)
        return existing

    existing.title = title
    existing.summary = summary
    existing.priority = priority
    existing.status = next_status
    existing.current_step = current_step
    existing.result_json = result_json
    existing.version += 1
    db.add(
        WorkItemEvent(
            workspace_id=existing.workspace_id,
            work_item_id=existing.id,
            event_type=(
                "product_launch.completed"
                if next_status == "succeeded"
                else "product_launch.updated"
            ),
            actor_user_id=user_id,
            payload_json=_json(
                {
                    "completion_percent": current_journey.completion_percent,
                    "next_action_id": (
                        current_journey.next_action.id
                        if current_journey.next_action
                        else None
                    ),
                    "current_step": current_step,
                    "version": existing.version,
                }
            ),
        )
    )
    await db.flush()
    await db.refresh(existing)
    return existing


def _collect_product_ids(
    page_context: dict[str, Any] | None,
    task_result: dict[str, Any] | None,
) -> list[UUID]:
    """从页面上下文和 Agent 步骤提取商品 ID，忽略非法值。"""

    candidates: list[Any] = []
    if isinstance(page_context, dict):
        candidates.append(page_context.get("product_id"))
    if isinstance(task_result, dict):
        candidates.append(task_result.get("product_id"))
        data = task_result.get("data")
        if isinstance(data, dict):
            candidates.append(data.get("product_id"))
        for step in task_result.get("steps") or []:
            if not isinstance(step, dict):
                continue
            candidates.append(step.get("product_id"))
            step_data = step.get("data")
            if isinstance(step_data, dict):
                candidates.append(step_data.get("product_id"))
    parsed: list[UUID] = []
    for candidate in candidates:
        if not candidate:
            continue
        try:
            value = UUID(str(candidate))
        except ValueError:
            continue
        if value not in parsed:
            parsed.append(value)
    return parsed


async def sync_product_launch_after_agent_task(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    user_id: UUID,
    agent_task_id: UUID,
    status: str,
    summary: str,
    error: str | None,
    page_context: dict[str, Any] | None = None,
    task_result: dict[str, Any] | None = None,
) -> list[WorkItem]:
    """把 Agent 结果写回相关商品任务，再用最新事实刷新下一步。"""

    # 只回写任务结果中明确关联的商品，避免误更新其他商品任务。
    product_ids = _collect_product_ids(page_context, task_result)
    if not product_ids:
        return []
    workspace = await db.get(Workspace, workspace_id)
    include_legacy = bool(
        workspace is not None
        and workspace.type == "personal"
        and workspace.owner_user_id == user_id
    )
    scope = Product.workspace_id == workspace_id
    if include_legacy:
        scope = or_(
            scope,
            and_(
                Product.workspace_id.is_(None),
                Product.user_id == user_id,
            ),
        )
    products = (
        await db.execute(
            select(Product).where(
                Product.id.in_(product_ids),
                scope,
            )
        )
    ).scalars().all()
    # 记录最近一次 Agent 结果，供任务详情恢复和用户查看。
    latest_agent_task = {
        "task_id": str(agent_task_id),
        "status": status,
        "summary": summary[:500],
        "error": error[:500] if error else None,
        "recorded_at": datetime.now(timezone.utc).isoformat(),
    }
    updated: list[WorkItem] = []
    for product in products:
        updated.append(
            await ensure_product_launch_work_item(
                db,
                product=product,
                user_id=user_id,
                workspace_id=workspace_id,
                include_legacy_personal_connections=include_legacy,
                latest_agent_task=latest_agent_task,
            )
        )
    return updated
