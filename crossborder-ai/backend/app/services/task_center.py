"""把现有业务任务表聚合为统一任务中心只读视图。"""

import json
from collections import Counter
from datetime import datetime, timezone
from typing import Any, Awaitable
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.agent_task import AgentTask
from app.models.agent_work import WorkItem
from app.models.batch_job import BatchJob
from app.models.compliance import ComplianceReport
from app.models.image_generation_task import ImageGenerationTask
from app.models.listing_draft import ListingDraft
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_video import MarketingVideoProject
from app.models.product import Product
from app.models.publication import Publication
from app.models.video_generation_task import VideoGenerationTask
from app.schemas.task_center import TaskCenterItem, TaskCenterResponse
from app.services.workspace_scope import workspace_access_filter


SOURCE_LABELS = {
    "agent": "AI 任务",
    "image": "图片",
    "video": "视频",
    "marketing_video": "营销成片",
    "batch": "批量",
    "listing": "Listing",
    "compliance": "合规",
    "publication": "发布",
    "product_launch": "商品上架",
}

# 各来源状态不完全一致，统一映射到前端共享状态，避免页面自行猜测。
STATUS_MAP = {
    "pending": "queued",
    "planned": "queued",
    "queued": "queued",
    "brief_ready": "waiting_confirmation",
    "waiting_user": "waiting_confirmation",
    "waiting_confirmation": "waiting_confirmation",
    "needs_review": "waiting_confirmation",
    "draft": "queued",
    "running": "running",
    "processing": "running",
    "publishing": "running",
    "cancel_requested": "cancelled",
    "cancelled": "cancelled",
    "canceled": "cancelled",
    "completed": "succeeded",
    "processed": "succeeded",
    "succeeded": "succeeded",
    "passed": "succeeded",
    "pass": "succeeded",
    "failed": "failed",
    "blocked": "blocked",
    "block": "blocked",
    "partial": "partial",
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _aware(value: datetime | None) -> datetime:
    if value is None:
        return _now()
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _status(raw: str | None) -> str:
    return STATUS_MAP.get(str(raw or "").lower(), "queued")


def _agent_title(task: AgentTask) -> str:
    """从任务输入中提取用户可读标题，解析失败时不暴露原始 JSON。"""

    try:
        payload = json.loads(task.input or "{}")
    except (TypeError, json.JSONDecodeError):
        payload = {}
    instruction = str(payload.get("instruction") or "").strip()
    if instruction:
        return instruction[:80]
    workflow = payload.get("workflow")
    return f"Agent 工作流：{workflow}" if workflow else "Agent 任务"


def _agent_product_id(task: AgentTask) -> str | None:
    try:
        payload = json.loads(task.input or "{}")
    except (TypeError, json.JSONDecodeError):
        return None
    context = payload.get("page_context")
    if not isinstance(context, dict):
        return None
    value = context.get("product_id")
    return str(value) if value else None


async def _collect(
    label: str,
    query: Awaitable[list[Any]],
    partial_errors: list[str],
) -> list[Any]:
    """单个来源失败时保留其他来源结果，并在响应中暴露真实错误。"""

    try:
        return await query
    except Exception as exc:
        partial_errors.append(f"{label} 暂时不可用：{str(exc)[:120]}")
        return []


async def _rows_for_workspace(
    db: AsyncSession,
    model,
    context: WorkspaceContext,
    *,
    order_by,
    limit: int = 200,
) -> list[Any]:
    """统一按当前工作区读取来源表，并用上限保护单次聚合内存。"""

    return (
        await db.execute(
            select(model)
            .where(workspace_access_filter(model, context))
            .order_by(order_by)
            .limit(limit)
        )
    ).scalars().all()


async def build_task_center(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    source_type: str | None = None,
    status: str | None = None,
    product_id: str | None = None,
    date_from: datetime | None = None,
    date_to: datetime | None = None,
    page: int = 1,
    page_size: int = 50,
) -> TaskCenterResponse:
    """读取当前工作区全部任务事实，统一状态并合并排序。"""

    partial_errors: list[str] = []
    # 各来源独立查询，单表异常不会拖垮整个任务中心。
    agent_rows = await _collect(
        SOURCE_LABELS["agent"],
        _rows_for_workspace(
            db,
            AgentTask,
            context,
            order_by=AgentTask.created_at.desc(),
        ),
        partial_errors,
    )
    image_rows = await _collect(
        SOURCE_LABELS["image"],
        _rows_for_workspace(
            db,
            ImageGenerationTask,
            context,
            order_by=ImageGenerationTask.updated_at.desc(),
        ),
        partial_errors,
    )
    video_rows = await _collect(
        SOURCE_LABELS["video"],
        _rows_for_workspace(
            db,
            VideoGenerationTask,
            context,
            order_by=VideoGenerationTask.updated_at.desc(),
        ),
        partial_errors,
    )
    marketing_video_rows = await _collect(
        SOURCE_LABELS["marketing_video"],
        _rows_for_workspace(
            db,
            MarketingVideoProject,
            context,
            order_by=MarketingVideoProject.updated_at.desc(),
        ),
        partial_errors,
    )
    batch_rows = await _collect(
        SOURCE_LABELS["batch"],
        _rows_for_workspace(
            db,
            BatchJob,
            context,
            order_by=BatchJob.created_at.desc(),
        ),
        partial_errors,
    )
    listing_rows = await _collect(
        SOURCE_LABELS["listing"],
        _rows_for_workspace(
            db,
            ListingDraft,
            context,
            order_by=ListingDraft.updated_at.desc(),
        ),
        partial_errors,
    )
    compliance_rows = await _collect(
        SOURCE_LABELS["compliance"],
        _rows_for_workspace(
            db,
            ComplianceReport,
            context,
            order_by=ComplianceReport.created_at.desc(),
        ),
        partial_errors,
    )
    publication_rows = await _collect(
        SOURCE_LABELS["publication"],
        _rows_for_workspace(
            db,
            Publication,
            context,
            order_by=Publication.updated_at.desc(),
        ),
        partial_errors,
    )
    launch_rows = await _collect(
        SOURCE_LABELS["product_launch"],
        _rows_for_workspace(
            db,
            WorkItem,
            context,
            order_by=WorkItem.updated_at.desc(),
        ),
        partial_errors,
    )
    launch_rows = [
        row for row in launch_rows
        if getattr(row, "kind", None) == "product_launch"
    ]

    # 统一补齐商品标题和活动绑定，避免前端为每条任务重复请求；
    # 所有引用在返回前还要经过当前工作区过滤。
    product_ids: set[str] = set()
    for row in [*batch_rows, *listing_rows, *compliance_rows]:
        value = getattr(row, "product_id", None)
        if value:
            product_ids.add(str(value))
    for row in launch_rows:
        if getattr(row, "source_id", None):
            product_ids.add(str(row.source_id))
    for row in agent_rows:
        value = _agent_product_id(row)
        if value:
            product_ids.add(value)

    listing_ids = {row.id for row in listing_rows}
    listing_ids.update(
        row.listing_id for row in publication_rows if row.listing_id is not None
    )
    listings_by_id: dict[Any, ListingDraft] = {}
    if listing_ids:
        listing_scope = await db.execute(
            select(ListingDraft).where(
                ListingDraft.id.in_(listing_ids),
                workspace_access_filter(ListingDraft, context),
            )
        )
        listings_by_id = {row.id: row for row in listing_scope.scalars().all()}
        product_ids.update(
            str(row.product_id) for row in listings_by_id.values()
        )

    campaign_ids = {
        row.campaign_id
        for row in [*image_rows, *video_rows, *marketing_video_rows]
        if getattr(row, "campaign_id", None) is not None
    }
    campaign_product_ids: dict[Any, str] = {}
    if campaign_ids:
        campaigns = (
            await db.execute(
                select(MarketingCampaign).where(
                    MarketingCampaign.id.in_(campaign_ids),
                    workspace_access_filter(MarketingCampaign, context),
                )
            )
        ).scalars().all()
        campaign_product_ids = {
            campaign.id: str(campaign.product_id)
            for campaign in campaigns
            if campaign.product_id is not None
        }
        product_ids.update(campaign_product_ids.values())

    products_by_id: dict[str, Product] = {}
    if product_ids:
        product_uuid_values: list[UUID] = []
        for value in product_ids:
            try:
                product_uuid_values.append(UUID(str(value)))
            except ValueError:
                continue
        product_rows = (
            await db.execute(
                select(Product).where(
                    Product.id.in_(product_uuid_values),
                    workspace_access_filter(Product, context),
                )
            )
        ).scalars().all()
        products_by_id = {str(row.id): row for row in product_rows}

    def product_fields(product_id_value: Any) -> tuple[str | None, str | None]:
        if not product_id_value:
            return None, None
        key = str(product_id_value)
        product = products_by_id.get(key)
        return key, (product.title if product else None)

    def item(
        *,
        row_id: Any,
        source_type_value: str,
        source_id_value: Any,
        title: str,
        raw_status: str | None,
        created_at: datetime | None,
        updated_at: datetime | None,
        href: str,
        product_id_value: Any = None,
        progress: int | None = None,
        failure_reason: str | None = None,
        retryable: bool = False,
    ) -> TaskCenterItem:
        product_key, product_title = product_fields(product_id_value)
        return TaskCenterItem(
            id=str(row_id),
            source_type=source_type_value,
            source_id=str(source_id_value),
            title=title,
            product_id=product_key,
            product_title=product_title,
            status=_status(raw_status),
            raw_status=str(raw_status or ""),
            progress=progress,
            failure_reason=(failure_reason or None),
            retryable=retryable,
            href=href,
            created_at=_aware(created_at),
            updated_at=_aware(updated_at or created_at),
        )

    all_items: list[TaskCenterItem] = []
    for row in agent_rows:
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="agent",
                source_id_value=row.id,
                title=_agent_title(row),
                raw_status=row.status,
                created_at=row.created_at,
                updated_at=row.finished_at or row.started_at or row.created_at,
                href="/app/agent",
                product_id_value=_agent_product_id(row),
                failure_reason=row.error,
                retryable=row.status in {"failed", "cancelled", "partial"},
            )
        )
    for row in image_rows:
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="image",
                source_id_value=row.id,
                title=(row.prompt or "生成商品图片")[:80],
                raw_status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                href=f"/app/images?task={row.id}",
                product_id_value=campaign_product_ids.get(row.campaign_id),
                failure_reason=row.error,
            )
        )
    for row in video_rows:
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="video",
                source_id_value=row.id,
                title=(row.prompt or "生成商品视频")[:80],
                raw_status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                href=f"/app/videos?tab=single&task={row.id}",
                product_id_value=campaign_product_ids.get(row.campaign_id),
                failure_reason=row.error,
            )
        )
    for row in marketing_video_rows:
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="marketing_video",
                source_id_value=row.id,
                title=row.title or "营销成片",
                raw_status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                href=f"/app/videos?tab=marketing&project={row.id}",
                product_id_value=campaign_product_ids.get(row.campaign_id),
                failure_reason=row.error,
            )
        )
    for row in batch_rows:
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="batch",
                source_id_value=row.id,
                title=row.title or f"批量任务第 {row.row_index} 行",
                raw_status=row.status,
                created_at=row.created_at,
                updated_at=row.processed_at or row.created_at,
                href="/app/batch",
                product_id_value=row.product_id,
                failure_reason=row.error,
                retryable=row.status == "failed",
            )
        )
    for row in listing_rows:
        raw_status = (
            "blocked"
            if row.status == "blocked" or row.compliance_status == "block"
            else row.status
        )
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="listing",
                source_id_value=row.id,
                title=f"{row.platform.upper()} Listing：{row.title}",
                raw_status=raw_status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                href=f"/app/products/{row.product_id}?listing={row.id}",
                product_id_value=row.product_id,
                failure_reason=(
                    row.compliance_violations
                    if raw_status == "blocked"
                    else None
                ),
            )
        )
    for row in compliance_rows:
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="compliance",
                source_id_value=row.id,
                title=row.title or "合规报告",
                raw_status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                href=f"/app/compliance?report={row.id}",
                product_id_value=row.product_id,
                failure_reason=(
                    f"{row.blocking_count} 个阻断项"
                    if row.blocking_count
                    else None
                ),
            )
        )
    for row in publication_rows:
        listing = listings_by_id.get(row.listing_id) if row.listing_id else None
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="publication",
                source_id_value=row.id,
                title=f"发布到 {row.platform.upper()}",
                raw_status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                href=row.external_url or "/app/stores",
                product_id_value=listing.product_id if listing else None,
                failure_reason=row.error,
            )
        )
    for row in launch_rows:
        all_items.append(
            item(
                row_id=row.id,
                source_type_value="product_launch",
                source_id_value=row.id,
                title=row.title or "商品上架任务",
                raw_status=row.status,
                created_at=row.created_at,
                updated_at=row.updated_at,
                href=f"/app/tasks/{row.id}",
                product_id_value=row.source_id,
                failure_reason=row.result_json if row.status == "failed" else None,
            )
        )

    # 先按来源、商品和日期筛选，再用完整状态集合生成概览，
    # 这样前端切换状态 Tab 时不会丢失其他状态的统计数字。
    base_items = [
        entry for entry in all_items
        if (not source_type or entry.source_type == source_type)
        and (not product_id or entry.product_id == str(product_id))
        and (date_from is None or entry.updated_at >= _aware(date_from))
        and (date_to is None or entry.updated_at <= _aware(date_to))
    ]
    summary = Counter(entry.status for entry in base_items)
    items = [
        entry for entry in base_items
        if not status or entry.status == status
    ]
    items.sort(key=lambda entry: entry.updated_at, reverse=True)
    total = len(items)
    offset = max(0, (page - 1) * page_size)
    return TaskCenterResponse(
        items=items[offset:offset + page_size],
        total=total,
        page=page,
        page_size=page_size,
        summary={
            key: summary.get(key, 0)
            for key in (
                "queued",
                "running",
                "waiting_confirmation",
                "succeeded",
                "failed",
                "cancelled",
                "blocked",
                "partial",
            )
        },
        partial_errors=partial_errors,
    )
