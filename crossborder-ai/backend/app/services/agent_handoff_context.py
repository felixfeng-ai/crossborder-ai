"""把统一 Agent 的页面引用还原成当前工作区的可信业务上下文。"""

import json
from typing import Any
from uuid import UUID

from sqlalchemy import and_, desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agent_work import WorkItem
from app.models.compliance import ComplianceReport
from app.models.image_asset import ImageAsset
from app.models.listing_draft import ListingDraft
from app.models.product import Product
from app.models.workspace import Workspace


def _parse_uuid(value: Any) -> UUID | None:
    if not value:
        return None
    try:
        return UUID(str(value))
    except (TypeError, ValueError):
        return None


def _parse_asset_ids(value: Any) -> list[UUID]:
    """兼容逗号字符串和数组，统一去重并限制单次素材数量。"""

    if isinstance(value, str):
        raw_values = [
            item.strip()
            for item in value.split(",")
            if item.strip()
        ]
    elif isinstance(value, list):
        raw_values = value
    else:
        raw_values = []
    result: list[UUID] = []
    for raw in raw_values[:8]:
        parsed = _parse_uuid(raw)
        if parsed is not None and parsed not in result:
            result.append(parsed)
    return result


def _workspace_product_scope(workspace: Workspace, user_id: UUID):
    scope = Product.workspace_id == workspace.id
    if workspace.type == "personal" and workspace.owner_user_id == user_id:
        scope = or_(
            scope,
            and_(
                Product.workspace_id.is_(None),
                Product.user_id == user_id,
            ),
        )
    return scope


def _workspace_listing_scope(workspace: Workspace, user_id: UUID):
    scope = ListingDraft.workspace_id == workspace.id
    if workspace.type == "personal" and workspace.owner_user_id == user_id:
        scope = or_(
            scope,
            and_(
                ListingDraft.workspace_id.is_(None),
                ListingDraft.user_id == user_id,
            ),
        )
    return scope


def _workspace_asset_scope(workspace: Workspace, user_id: UUID):
    scope = ImageAsset.workspace_id == workspace.id
    if workspace.type == "personal" and workspace.owner_user_id == user_id:
        scope = or_(
            scope,
            and_(
                ImageAsset.workspace_id.is_(None),
                ImageAsset.user_id == user_id,
            ),
        )
    return scope


def _product_image_count(product: Product) -> int:
    """只读统计，不把外部图片地址当成已入库素材 ID。"""

    try:
        images = json.loads(product.image_urls or "[]")
    except (TypeError, ValueError):
        images = []
    count = len(images) if isinstance(images, list) else 0
    if product.main_image_url and product.main_image_url not in (
        images if isinstance(images, list) else []
    ):
        count += 1
    return count


async def build_unified_agent_context(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    user_id: UUID,
    page_context: dict[str, Any] | None,
) -> str:
    """按工作区校验引用并格式化真实业务事实。

    模型只拿到当前工作区内的标题、状态和内部 ID，不接收前端传入的正文，
    避免通过页面上下文读取其他工作区或注入伪造业务结论。
    """

    # 页面上下文只接受结构化 ID，拒绝任意正文或非字典输入。
    if not isinstance(page_context, dict):
        return ""
    workspace = await db.get(Workspace, workspace_id)
    if workspace is None or workspace.status != "active":
        return ""

    # 所有引用都按当前工作区重新查询，不能直接信任前端传来的标题或状态。
    work_item = None
    work_item_id = _parse_uuid(page_context.get("work_item_id"))
    if work_item_id is not None:
        work_item = (
            await db.execute(
                select(WorkItem).where(
                    WorkItem.id == work_item_id,
                    WorkItem.workspace_id == workspace_id,
                )
            )
        ).scalar_one_or_none()

    listing_id = _parse_uuid(page_context.get("listing_id"))
    listing = None
    if listing_id is not None:
        listing = (
            await db.execute(
                select(ListingDraft).where(
                    ListingDraft.id == listing_id,
                    _workspace_listing_scope(workspace, user_id),
                )
            )
        ).scalar_one_or_none()

    product_id = _parse_uuid(page_context.get("product_id"))
    product = None
    if product_id is not None:
        product = (
            await db.execute(
                select(Product).where(
                    Product.id == product_id,
                    _workspace_product_scope(workspace, user_id),
                )
            )
        ).scalar_one_or_none()
    # Listing 和商品互相补全，确保只带其中一个 ID 也能得到完整任务上下文。
    if product is None and listing is not None:
        product = (
            await db.execute(
                select(Product).where(
                    Product.id == listing.product_id,
                    _workspace_product_scope(workspace, user_id),
                )
            )
        ).scalar_one_or_none()

    if listing is None and product is not None:
        listing = (
            await db.execute(
                select(ListingDraft)
                .where(
                    ListingDraft.product_id == product.id,
                    _workspace_listing_scope(workspace, user_id),
                )
                .order_by(desc(ListingDraft.updated_at))
                .limit(1)
            )
        ).scalar_one_or_none()

    report = None
    report_id = _parse_uuid(page_context.get("compliance_report_id"))
    if report_id is not None:
        report = (
            await db.execute(
                select(ComplianceReport).where(
                    ComplianceReport.id == report_id,
                    ComplianceReport.workspace_id == workspace_id,
                    ComplianceReport.is_current.is_(True),
                )
            )
        ).scalar_one_or_none()
    # 没有显式报告 ID 时，取当前 Listing 的最新有效报告。
    if report is None and listing is not None:
        report = (
            await db.execute(
                select(ComplianceReport)
                .where(
                    ComplianceReport.workspace_id == workspace_id,
                    ComplianceReport.subject_type == "listing",
                    ComplianceReport.subject_id == listing.id,
                    ComplianceReport.is_current.is_(True),
                )
                .order_by(desc(ComplianceReport.created_at))
                .limit(1)
            )
        ).scalar_one_or_none()

    assets: list[ImageAsset] = []
    asset_ids = _parse_asset_ids(page_context.get("asset_ids"))
    if asset_ids:
        assets = (
            await db.execute(
                select(ImageAsset)
                .where(
                    ImageAsset.id.in_(asset_ids),
                    _workspace_asset_scope(workspace, user_id),
                    ImageAsset.deleted_at.is_(None),
                )
                .order_by(ImageAsset.created_at.desc())
            )
        ).scalars().all()

    # 输出给模型的只是可审计业务事实和内部引用，不包含文件正文或凭据。
    lines: list[str] = ["【统一任务上下文】"]
    if work_item is not None:
        lines.append(
            f"当前工作项：{work_item.title}（状态：{work_item.status}；"
            f"当前步骤：{work_item.current_step}；工作项 ID：{work_item.id}）"
        )
    if product is not None:
        lines.append(
            f"商品：{product.title or '未命名商品'}（商品 ID：{product.id}；"
            f"来源：{product.origin_type}；静态图：{_product_image_count(product)} 张）"
        )
    if listing is not None:
        lines.append(
            f"Listing：{listing.platform.upper()} v{listing.version} · {listing.title}"
            f"（Listing ID：{listing.id}；状态：{listing.status}；"
            f"合规：{listing.compliance_status}）"
        )
    if report is not None:
        lines.append(
            f"合规报告：{report.status}，风险：{report.risk_level}，"
            f"发现项：{report.finding_count}（报告 ID：{report.id}）"
        )
    if assets:
        lines.append(
            "可用素材："
            + "、".join(
                f"{asset.name}（{asset.id}）" for asset in assets
            )
        )
    return "\n".join(lines) if len(lines) > 1 else ""
