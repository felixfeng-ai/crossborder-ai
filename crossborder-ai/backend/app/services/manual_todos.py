"""用户手动待办服务。

手动待办复用 WorkItem 作为唯一事实来源，通过 source/kind 区分 Agent 工作，
不复制一套平行的任务表，也不触发积分或外部动作。
"""

import json
from datetime import date, datetime, time, timezone
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.agent_work import WorkItem, WorkItemEvent
from app.models.marketing_campaign import MarketingCampaign
from app.models.product import Product
from app.schemas.manual_todos import (
    ManualTodoAnalysisResponse,
    ManualTodoCreateRequest,
    ManualTodoRescheduleRequest,
    ManualTodoScope,
    ManualTodoSummary,
    ManualTodoUpdateRequest,
)
from app.services.business_time import business_day_utc_bounds
from app.services.product_workspace_scope import product_workspace_scope_for_user
from app.services.workspace_scope import workspace_access_filter
from app.services.workspace_time import get_workspace_timezone
from app.services.work_items import create_work_item


MANUAL_TODO_KIND = "manual_todo"
MANUAL_TODO_SOURCE = "manual"
MANUAL_TODO_SOURCE_TYPE = "manual_todo"
VALID_PRIORITIES = {"normal", "attention", "urgent"}


class ManualTodoNotFound(ValueError):
    """待办不存在，或不属于当前用户的工作区。"""


class ManualTodoVersionConflict(ValueError):
    """待办已被其他请求更新。"""


class ManualTodoValidationError(ValueError):
    """待办字段或关联对象不合法。"""


class ManualTodoStateError(ValueError):
    """待办当前状态不允许执行该操作。"""


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _parse_result_json(value: str | None) -> dict:
    if not value:
        return {}
    try:
        parsed = json.loads(value)
    except (json.JSONDecodeError, TypeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def manual_todo_meta(item: WorkItem) -> dict:
    """读取 WorkItem.result_json 中的手动待办扩展信息。"""

    result = _parse_result_json(item.result_json)
    meta = result.get("manual_todo")
    return meta if isinstance(meta, dict) else {}


def _write_manual_todo_meta(item: WorkItem, meta: dict) -> None:
    """只替换 manual_todo 键，保留其他已有结果字段。"""

    result = _parse_result_json(item.result_json)
    result["manual_todo"] = meta
    item.result_json = json.dumps(result, ensure_ascii=False, sort_keys=True)


def _priority(value: str | None) -> str:
    return value if value in VALID_PRIORITIES else "normal"


def _parse_local_time(value: str | None) -> time:
    if not value:
        return time(23, 59, 59, 999000)
    try:
        parsed = time.fromisoformat(value)
    except ValueError as exc:
        raise ManualTodoValidationError("截止时间格式应为 HH:MM") from exc
    return parsed.replace(second=0, microsecond=0)


def due_at_for_workspace_date(
    due_date: date | None,
    due_time: str | None,
    timezone_name: str,
) -> datetime | None:
    """把工作区本地日期转换为 UTC 截止时刻。"""

    if due_date is None:
        if due_time:
            raise ManualTodoValidationError("填写时间前需要先选择日期")
        return None
    try:
        zone = ZoneInfo(timezone_name)
    except ZoneInfoNotFoundError as exc:
        raise ManualTodoValidationError("工作区时区无效") from exc
    local_due = datetime.combine(
        due_date,
        _parse_local_time(due_time),
        tzinfo=zone,
    )
    return local_due.astimezone(timezone.utc)


def _local_due_fields(
    due_at: datetime | None,
    timezone_name: str,
) -> tuple[str | None, str | None]:
    """从 UTC 截止时刻还原工作区可读日期和时间。"""

    value = _as_utc(due_at)
    if value is None:
        return None, None
    try:
        local_value = value.astimezone(ZoneInfo(timezone_name))
    except ZoneInfoNotFoundError:
        local_value = value.astimezone(ZoneInfo("Asia/Shanghai"))
    return local_value.date().isoformat(), local_value.strftime("%H:%M")


async def _validate_links(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    product_id: UUID | None,
    campaign_id: UUID | None,
) -> None:
    """关联商品或活动必须属于当前工作区，防止跨区引用。"""

    if product_id is not None:
        product = (
            await db.execute(
                select(Product.id).where(
                    Product.id == product_id,
                    product_workspace_scope_for_user(
                        context,
                        context.membership.user_id,
                    ),
                )
            )
        ).scalar_one_or_none()
        if product is None:
            raise ManualTodoValidationError("关联商品不存在")
    if campaign_id is not None:
        campaign = (
            await db.execute(
                select(MarketingCampaign.id).where(
                    MarketingCampaign.id == campaign_id,
                    workspace_access_filter(MarketingCampaign, context),
                )
            )
        ).scalar_one_or_none()
        if campaign is None:
            raise ManualTodoValidationError("关联营销活动不存在")


def _analysis_from_meta(meta: dict) -> ManualTodoAnalysisResponse:
    raw = meta.get("analysis")
    if not isinstance(raw, dict):
        return ManualTodoAnalysisResponse()
    try:
        return ManualTodoAnalysisResponse.model_validate(raw)
    except ValueError:
        return ManualTodoAnalysisResponse(status="failed", error="分析结果格式无效")


def _datetime_from_iso(value: object) -> datetime | None:
    """解析持久化 ISO 时间；损坏值静默回退，不让整个列表报错。"""

    if not isinstance(value, str) or not value.strip():
        return None
    try:
        return _as_utc(datetime.fromisoformat(value))
    except ValueError:
        return None


def serialize_manual_todo(
    item: WorkItem,
    *,
    timezone_name: str,
    now: datetime | None = None,
) -> ManualTodoSummary:
    """把 WorkItem 转换为跨端一致的手动待办响应。"""

    meta = manual_todo_meta(item)
    current = _as_utc(now) or _now()
    due_at = _as_utc(item.due_at)
    local_date, local_time = _local_due_fields(due_at, timezone_name)
    precision = meta.get("due_precision")
    if precision not in {"date", "datetime"}:
        precision = "datetime" if due_at else None
    completed_at = _datetime_from_iso(meta.get("completed_at"))
    return ManualTodoSummary(
        id=item.id,
        work_item_id=item.id,
        title=item.title,
        notes=str(meta.get("notes") or "").strip() or None,
        status=item.status,
        priority=_priority(item.priority),
        current_step=item.current_step,
        due_at=due_at,
        due_date=str(meta.get("due_date") or local_date)
        if (meta.get("due_date") or local_date)
        else None,
        due_time=meta.get("due_time")
        if precision == "datetime"
        else (local_time if precision == "datetime" else None),
        due_precision=precision,
        timezone=timezone_name,
        is_overdue=bool(
            item.status == "waiting_user"
            and due_at is not None
            and due_at < current
        ),
        completed_at=completed_at,
        version=item.version,
        analysis=_analysis_from_meta(meta),
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


async def _load_user_manual_todos(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
) -> list[WorkItem]:
    """一次读取当前用户在目标工作区的手动待办。"""

    return list(
        (
            await db.execute(
                select(WorkItem)
                .where(
                    WorkItem.workspace_id == context.workspace.id,
                    WorkItem.assignee_user_id == user_id,
                    WorkItem.source == MANUAL_TODO_SOURCE,
                    WorkItem.kind == MANUAL_TODO_KIND,
                )
                .order_by(WorkItem.due_at, WorkItem.created_at)
                .limit(1000)
            )
        ).scalars().all()
    )


def _scope_items(
    items: list[WorkItem],
    *,
    scope: ManualTodoScope,
    day_start: datetime,
    day_end: datetime,
) -> list[WorkItem]:
    """按业务日期筛选数据，逾期未完成项继续留在今日工作。"""

    if scope == "all":
        return items
    if scope == "upcoming":
        return [
            item
            for item in items
            if item.status == "waiting_user"
            and _as_utc(item.due_at) is not None
            and _as_utc(item.due_at) >= day_end
        ]
    if scope == "unscheduled":
        return [
            item
            for item in items
            if item.status == "waiting_user" and item.due_at is None
        ]
    selected: list[WorkItem] = []
    for item in items:
        due_at = _as_utc(item.due_at)
        if due_at is None:
            continue
        if item.status == "waiting_user" and due_at < day_end:
            selected.append(item)
        elif (
            item.status == "succeeded"
            and due_at < day_end
            and _as_utc(item.updated_at) >= day_start
        ):
            selected.append(item)
    return selected


async def list_manual_todos(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    scope: ManualTodoScope,
) -> tuple[list[ManualTodoSummary], dict[str, int], str, date]:
    """返回当前用户手动待办及今日、逾期、未来、未安排数量。"""

    timezone_name = await get_workspace_timezone(db, context.workspace)
    business_date = _now().astimezone(ZoneInfo(timezone_name)).date()
    day_start, day_end = business_day_utc_bounds(business_date, timezone_name)
    rows = await _load_user_manual_todos(
        db,
        context=context,
        user_id=user_id,
    )
    all_open = [item for item in rows if item.status == "waiting_user"]
    counts = {
        "manual_count": sum(
            1
            for item in all_open
            if _as_utc(item.due_at) is not None
            and _as_utc(item.due_at) < day_end
        ),
        "overdue_count": sum(
            1
            for item in all_open
            if _as_utc(item.due_at) is not None
            and _as_utc(item.due_at) < day_start
        ),
        "upcoming_count": sum(
            1
            for item in all_open
            if _as_utc(item.due_at) is not None
            and _as_utc(item.due_at) >= day_end
        ),
        "unscheduled_count": sum(1 for item in all_open if item.due_at is None),
    }
    selected = _scope_items(
        rows,
        scope=scope,
        day_start=day_start,
        day_end=day_end,
    )
    selected.sort(
        key=lambda item: (
            item.status != "waiting_user",
            _as_utc(item.due_at) or datetime.max.replace(tzinfo=timezone.utc),
            -_priority_rank(item.priority),
            item.created_at,
        )
    )
    return (
        [
            serialize_manual_todo(item, timezone_name=timezone_name)
            for item in selected
        ],
        counts,
        timezone_name,
        business_date,
    )


async def list_manual_todos_for_day(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    timezone_name: str,
    business_date: date,
) -> list[ManualTodoSummary]:
    """返回今天及逾期的手动待办，供 daily-plan 动态合并。"""

    day_start, day_end = business_day_utc_bounds(business_date, timezone_name)
    rows = await _load_user_manual_todos(
        db,
        context=context,
        user_id=user_id,
    )
    selected = _scope_items(
        rows,
        scope="today",
        day_start=day_start,
        day_end=day_end,
    )
    selected.sort(
        key=lambda item: (
            item.status != "waiting_user",
            _as_utc(item.due_at) or datetime.max.replace(tzinfo=timezone.utc),
            -_priority_rank(item.priority),
            item.created_at,
        )
    )
    return [
        serialize_manual_todo(item, timezone_name=timezone_name)
        for item in selected
    ]


def _priority_rank(value: str | None) -> int:
    return {"urgent": 100, "attention": 60, "normal": 20}.get(value or "", 20)


async def _load_owned_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    work_item_id: UUID,
    for_update: bool = False,
) -> WorkItem:
    query = select(WorkItem).where(
        WorkItem.id == work_item_id,
        WorkItem.workspace_id == context.workspace.id,
        WorkItem.assignee_user_id == user_id,
        WorkItem.source == MANUAL_TODO_SOURCE,
        WorkItem.kind == MANUAL_TODO_KIND,
    )
    if for_update:
        query = query.with_for_update()
    item = (await db.execute(query)).scalar_one_or_none()
    if item is None:
        raise ManualTodoNotFound("待办不存在")
    return item


async def create_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    payload: ManualTodoCreateRequest,
    idempotency_key: str | None,
) -> ManualTodoSummary:
    """创建手动待办；相同幂等键返回原记录，不重复写入。"""

    key = (idempotency_key or "").strip()[:128] or None
    if key:
        existing = (
            await db.execute(
                select(WorkItem).where(
                    WorkItem.workspace_id == context.workspace.id,
                    WorkItem.assignee_user_id == user_id,
                    WorkItem.source == MANUAL_TODO_SOURCE,
                    WorkItem.kind == MANUAL_TODO_KIND,
                    WorkItem.source_id == key,
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            timezone_name = await get_workspace_timezone(db, context.workspace)
            return serialize_manual_todo(existing, timezone_name=timezone_name)

    await _validate_links(
        db,
        context=context,
        product_id=payload.product_id,
        campaign_id=payload.campaign_id,
    )
    timezone_name = await get_workspace_timezone(db, context.workspace)
    due_at = due_at_for_workspace_date(
        payload.due_date,
        payload.due_time,
        timezone_name,
    )
    notes = (payload.notes or "").strip()
    meta = {
        "notes": notes,
        "due_date": payload.due_date.isoformat() if payload.due_date else None,
        "due_time": payload.due_time,
        "due_precision": (
            "datetime"
            if payload.due_time
            else "date"
            if payload.due_date
            else None
        ),
        "timezone": timezone_name,
        "product_id": str(payload.product_id) if payload.product_id else None,
        "campaign_id": str(payload.campaign_id) if payload.campaign_id else None,
        "completed_at": None,
        "completed_by_user_id": None,
        "analysis": ManualTodoAnalysisResponse().model_dump(mode="json"),
    }
    item = await create_work_item(
        db,
        workspace_id=context.workspace.id,
        actor_user_id=user_id,
        kind=MANUAL_TODO_KIND,
        source=MANUAL_TODO_SOURCE,
        title=payload.title,
        summary=notes,
        priority=payload.priority,
        requires_action="none",
        status="waiting_user",
        current_step="待处理",
        due_at=due_at,
        assignee_user_id=user_id,
        source_type=MANUAL_TODO_SOURCE_TYPE,
        source_id=key,
        result={"manual_todo": meta},
    )
    return serialize_manual_todo(item, timezone_name=timezone_name)


async def update_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    work_item_id: UUID,
    payload: ManualTodoUpdateRequest,
) -> ManualTodoSummary:
    """局部更新待办，并用版本号防止覆盖其他修改。"""

    item = await _load_owned_manual_todo(
        db,
        context=context,
        user_id=user_id,
        work_item_id=work_item_id,
        for_update=True,
    )
    if item.status == "cancelled":
        raise ManualTodoStateError("已删除的待办不能修改")
    if item.version != payload.expected_version:
        raise ManualTodoVersionConflict("待办已被其他请求更新，请刷新后重试")

    values = payload.model_dump(exclude_unset=True)
    values.pop("expected_version", None)
    if "product_id" in values or "campaign_id" in values:
        await _validate_links(
            db,
            context=context,
            product_id=values.get("product_id"),
            campaign_id=values.get("campaign_id"),
        )
    meta = manual_todo_meta(item)
    timezone_name = await get_workspace_timezone(db, context.workspace)
    old_due_date = (
        date.fromisoformat(meta["due_date"])
        if isinstance(meta.get("due_date"), str)
        else None
    )
    effective_due_date = (
        values["due_date"] if "due_date" in values else old_due_date
    )
    effective_due_time = (
        values["due_time"]
        if "due_time" in values
        else meta.get("due_time")
    )
    if effective_due_date is None:
        effective_due_time = None

    if "title" in values and values["title"] is not None:
        item.title = values["title"]
    if "notes" in values:
        notes = (values["notes"] or "").strip()
        item.summary = notes
        meta["notes"] = notes
    if "priority" in values and values["priority"] is not None:
        item.priority = _priority(values["priority"])
    if "product_id" in values:
        meta["product_id"] = (
            str(values["product_id"]) if values["product_id"] else None
        )
    if "campaign_id" in values:
        meta["campaign_id"] = (
            str(values["campaign_id"]) if values["campaign_id"] else None
        )
    if "due_date" in values or "due_time" in values:
        item.due_at = due_at_for_workspace_date(
            effective_due_date,
            effective_due_time,
            timezone_name,
        )
        meta["due_date"] = (
            effective_due_date.isoformat() if effective_due_date else None
        )
        meta["due_time"] = effective_due_time
        meta["due_precision"] = (
            "datetime"
            if effective_due_time
            else "date"
            if effective_due_date
            else None
        )
    meta["timezone"] = timezone_name
    _write_manual_todo_meta(item, meta)
    item.version += 1
    item.updated_at = _now()
    db.add(
        WorkItemEvent(
            workspace_id=item.workspace_id,
            work_item_id=item.id,
            event_type="work_item.manual.updated",
            actor_user_id=user_id,
            payload_json=json.dumps(
                {
                    "version": item.version,
                    "fields": sorted(values.keys()),
                },
                ensure_ascii=False,
            ),
        )
    )
    await db.flush()
    await db.refresh(item)
    return serialize_manual_todo(item, timezone_name=timezone_name)


async def complete_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    work_item_id: UUID,
    expected_version: int,
) -> ManualTodoSummary:
    """用户手动完成待办，不创建 Agent 动作和积分流水。"""

    item = await _load_owned_manual_todo(
        db,
        context=context,
        user_id=user_id,
        work_item_id=work_item_id,
        for_update=True,
    )
    if item.version != expected_version:
        raise ManualTodoVersionConflict("待办已被其他请求更新，请刷新后重试")
    timezone_name = await get_workspace_timezone(db, context.workspace)
    if item.status == "succeeded":
        return serialize_manual_todo(item, timezone_name=timezone_name)
    if item.status == "cancelled":
        raise ManualTodoStateError("已删除的待办不能完成")
    meta = manual_todo_meta(item)
    completed_at = _now()
    meta["completed_at"] = completed_at.isoformat()
    meta["completed_by_user_id"] = str(user_id)
    _write_manual_todo_meta(item, meta)
    item.status = "succeeded"
    item.current_step = "已完成"
    item.requires_action = "none"
    item.version += 1
    item.updated_at = completed_at
    db.add(
        WorkItemEvent(
            workspace_id=item.workspace_id,
            work_item_id=item.id,
            event_type="work_item.manual.completed",
            actor_user_id=user_id,
            payload_json=json.dumps(
                {"version": item.version},
                ensure_ascii=False,
            ),
        )
    )
    await db.flush()
    await db.refresh(item)
    return serialize_manual_todo(item, timezone_name=timezone_name)


async def reopen_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    work_item_id: UUID,
    expected_version: int,
) -> ManualTodoSummary:
    """重新打开已完成待办。"""

    item = await _load_owned_manual_todo(
        db,
        context=context,
        user_id=user_id,
        work_item_id=work_item_id,
        for_update=True,
    )
    if item.version != expected_version:
        raise ManualTodoVersionConflict("待办已被其他请求更新，请刷新后重试")
    if item.status != "succeeded":
        raise ManualTodoStateError("只有已完成的待办可以重新打开")
    meta = manual_todo_meta(item)
    meta["completed_at"] = None
    meta["completed_by_user_id"] = None
    _write_manual_todo_meta(item, meta)
    item.status = "waiting_user"
    item.current_step = "待处理"
    item.version += 1
    item.updated_at = _now()
    db.add(
        WorkItemEvent(
            workspace_id=item.workspace_id,
            work_item_id=item.id,
            event_type="work_item.manual.reopened",
            actor_user_id=user_id,
            payload_json=json.dumps(
                {"version": item.version},
                ensure_ascii=False,
            ),
        )
    )
    await db.flush()
    await db.refresh(item)
    return serialize_manual_todo(
        item,
        timezone_name=await get_workspace_timezone(db, context.workspace),
    )


async def reschedule_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    work_item_id: UUID,
    payload: ManualTodoRescheduleRequest,
) -> ManualTodoSummary:
    """延期待办并保留延期原因。"""

    item = await _load_owned_manual_todo(
        db,
        context=context,
        user_id=user_id,
        work_item_id=work_item_id,
        for_update=True,
    )
    if item.version != payload.expected_version:
        raise ManualTodoVersionConflict("待办已被其他请求更新，请刷新后重试")
    if item.status != "waiting_user":
        raise ManualTodoStateError("只有未完成的待办可以延期")
    timezone_name = await get_workspace_timezone(db, context.workspace)
    item.due_at = due_at_for_workspace_date(
        payload.due_date,
        payload.due_time,
        timezone_name,
    )
    meta = manual_todo_meta(item)
    meta.update(
        {
            "due_date": payload.due_date.isoformat(),
            "due_time": payload.due_time,
            "due_precision": "datetime" if payload.due_time else "date",
            "timezone": timezone_name,
            "last_reschedule_reason": payload.reason,
        }
    )
    _write_manual_todo_meta(item, meta)
    item.version += 1
    item.updated_at = _now()
    db.add(
        WorkItemEvent(
            workspace_id=item.workspace_id,
            work_item_id=item.id,
            event_type="work_item.manual.rescheduled",
            actor_user_id=user_id,
            payload_json=json.dumps(
                {
                    "version": item.version,
                    "due_date": payload.due_date.isoformat(),
                    "reason": payload.reason,
                },
                ensure_ascii=False,
            ),
        )
    )
    await db.flush()
    await db.refresh(item)
    return serialize_manual_todo(item, timezone_name=timezone_name)


async def cancel_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    work_item_id: UUID,
    expected_version: int,
) -> None:
    """软删除待办，保留历史记录和审计事件。"""

    item = await _load_owned_manual_todo(
        db,
        context=context,
        user_id=user_id,
        work_item_id=work_item_id,
        for_update=True,
    )
    if item.version != expected_version:
        raise ManualTodoVersionConflict("待办已被其他请求更新，请刷新后重试")
    if item.status == "cancelled":
        return
    item.status = "cancelled"
    item.current_step = "已删除"
    item.version += 1
    item.updated_at = _now()
    db.add(
        WorkItemEvent(
            workspace_id=item.workspace_id,
            work_item_id=item.id,
            event_type="work_item.manual.cancelled",
            actor_user_id=user_id,
            payload_json=json.dumps(
                {"version": item.version},
                ensure_ascii=False,
            ),
        )
    )
    await db.flush()


async def get_owned_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    user_id: UUID,
    work_item_id: UUID,
) -> WorkItem:
    """供分析服务和路由复用，严格限定当前用户与工作区。"""

    return await _load_owned_manual_todo(
        db,
        context=context,
        user_id=user_id,
        work_item_id=work_item_id,
    )


def save_analysis_result(
    item: WorkItem,
    *,
    analysis: ManualTodoAnalysisResponse,
) -> None:
    """保存分析建议但不修改 version，避免后台分析阻断用户操作。"""

    meta = manual_todo_meta(item)
    meta["analysis"] = analysis.model_dump(mode="json")
    _write_manual_todo_meta(item, meta)
