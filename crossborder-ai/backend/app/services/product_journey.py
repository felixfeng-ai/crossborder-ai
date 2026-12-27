"""把商品相关事实聚合成可解释的全链路旅程。"""

import json
from collections import defaultdict
from datetime import datetime, timezone
from typing import Sequence
from urllib.parse import urlencode
from uuid import UUID

from sqlalchemy import and_, desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ip_risk import IpRiskReport
from app.models.listing_draft import ListingDraft
from app.models.marketing_campaign import MarketingCampaign
from app.models.market_validation import MarketValidationExperiment
from app.models.platform_connection import PlatformConnection
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.publication import Publication
from app.models.shopify_channel import ShopifyChannel
from app.schemas.product_journey import (
    JourneyNextAction,
    JourneyStage,
    ProductJourneyResponse,
)


STAGE_LABELS = {
    "product_ready": "商品资料",
    "market_validated": "市场验证",
    "listing_ready": "Listing 草稿",
    "compliance_passed": "合规与 IP",
    "assets_ready": "商品素材",
    "channel_ready": "SKU 与渠道",
    "published": "平台发布",
    "optimization_ready": "经营优化",
}


def _product_images(product: Product) -> list[str]:
    """兼容 JSON 图集和旧主图字段，返回去重后的静态图片地址。"""

    def is_image_url(value: str) -> bool:
        # 上传素材保存在站内鉴权路径，不能因为不是绝对 https 就误判缺失。
        return value.startswith(("http://", "https://", "/"))

    raw = product.image_urls
    parsed: list[str] = []
    if isinstance(raw, str) and raw.strip():
        try:
            value = json.loads(raw)
        except (TypeError, ValueError):
            value = []
        if isinstance(value, list):
            parsed = [
                str(item).strip()
                for item in value
                if is_image_url(str(item).strip())
            ]
    main = str(product.main_image_url or "").strip()
    if is_image_url(main):
        parsed.append(main)
    return list(dict.fromkeys(parsed))


def _product_title(product: Product) -> str:
    return str(product.title or "").strip()


def _first_by_product(rows: Sequence[object]) -> dict[UUID, list[object]]:
    grouped: dict[UUID, list[object]] = defaultdict(list)
    for row in rows:
        grouped[getattr(row, "product_id")].append(row)
    return grouped


def _listing_href(product: Product, listing: ListingDraft | None = None) -> str:
    if listing is None:
        return (
            f"/app/content?product={product.id}&platform=amazon"
        )
    return f"/app/products/{product.id}?listing={listing.id}"


def _compliance_href(product: Product, listing: ListingDraft | None) -> str:
    params: dict[str, str] = {"product_id": str(product.id)}
    if listing is not None:
        params["listing"] = str(listing.id)
    return f"/app/compliance?{urlencode(params)}"


def _image_workbench_href(product: Product) -> str:
    params: dict[str, str] = {"product": str(product.id)}
    title = _product_title(product)
    if title:
        params["title"] = title
    return f"/app/images?{urlencode(params)}"


def _marketing_handoff_href(product: Product) -> str:
    """交接只携带商品与明确目标，不把完整对话或内部凭据塞进 URL。"""

    title = _product_title(product) or "当前商品"
    prompt = (
        f"请基于商品「{title}」制定营销活动方案，先读取当前商品资料、"
        "Listing、合规和素材状态，再输出策略与积分报价；不要直接生成素材或扣费。"
    )
    params = urlencode(
        {
            "product_id": str(product.id),
            "product_title": title,
            "prompt": prompt,
            "autosend": "1",
            "new": "1",
        }
    )
    return f"/app/marketing-agent?{params}"


def _action(
    *,
    action_id: str,
    kind: str,
    title: str,
    reason: str,
    priority: int,
    href: str,
    capability: str,
    product: Product,
    blocking: bool,
) -> JourneyNextAction:
    # 这些文案只描述可验证的下一步结果与边界，不虚构收益数字。
    expected_outcomes = {
        "product.complete_title": "补全真实商品标题后，系统才能准确生成 Listing 并进行合规检查。",
        "assets.add_static_image": "补齐静态商品图后，商品才具备进入 Listing 和平台发布的素材前提。",
        "listing.create": "生成 Listing 草稿后，可继续进入合规与 IP 检查。",
        "compliance.fix": "修正阻断内容后，可重新生成合规版本并继续发布准备。",
        "compliance.resolve_ip": "处理 IP 高风险命中后，降低上架后的知识产权风险。",
        "compliance.ip_screen": "完成 IP 初筛后，获得可解释的文本与图片风险结论。",
        "compliance.recheck": "复审通过后，当前 Listing 版本才能作为发布依据。",
        "catalog.complete_sku": "补齐可售 SKU、售价和库存后，商品进入可发布状态。",
        "channel.connect": "连接店铺后，可继续发布并回读渠道状态。",
        "publication.retry": "处理失败原因后，可重新提交平台发布。",
        "publication.publish": "发布成功后，商品进入营销和经营复盘阶段。",
        "validation.start": "用低成本实验验证需求和卖点，再决定是否扩大投入。",
        "validation.follow_up": "收集后续证据后，判断实验是否继续、停止或扩大。",
        "marketing.plan": "形成包含目标、受众、渠道和素材清单的营销活动方案。",
        "monitoring.optimize": "通过真实经营数据发现下一轮优化机会。",
    }
    risk_notes = {
        "product.complete_title": "标题含品牌或认证词时，可能需要额外合规复核。",
        "assets.add_static_image": "需要确认图片授权和平台主图规范。",
        "listing.create": "生成会消耗 1 积分；文案需复审后才能发布。",
        "compliance.fix": "修改后必须重新合规，旧报告不能作为新版本的发布依据。",
        "compliance.resolve_ip": "IP 初筛是风险提示，不构成法律结论；必要时请人工核实授权。",
        "compliance.ip_screen": "未配置视觉模型时只检查文本层，图片范围会明确标注未检查。",
        "compliance.recheck": "当前 Listing 版本可能与旧报告不一致，必须以复检结果为准。",
        "catalog.complete_sku": "价格和库存会直接影响利润测算与履约能力。",
        "channel.connect": "需要卖家亲自完成平台授权，平台不会代替卖家授权。",
        "publication.retry": "平台错误可能来自授权、类目、素材或价格限制。",
        "publication.publish": "发布会写入外部店铺，执行前需要你确认发布目标。",
        "validation.start": "样本验证不等于保证销量，需结合后续真实数据判断。",
        "validation.follow_up": "样本不足时不要提前下结论。",
        "marketing.plan": "素材渲染和发布动作将在后续按真实报价确认，不会自动扣费。",
        "monitoring.optimize": "数据回流不完整时，不能据此判断投放效果。",
    }
    decision_prompts = {
        "product.complete_title": "填写真实商品标题。",
        "assets.add_static_image": "选择上传或生成静态商品图。",
        "listing.create": "确认生成首条平台 Listing（预计 1 积分）。",
        "compliance.fix": "确认采用整改建议并重新检查。",
        "compliance.resolve_ip": "确认风险处理方式并复审。",
        "compliance.ip_screen": "确认运行 IP 初筛。",
        "compliance.recheck": "确认重新合规或复检。",
        "catalog.complete_sku": "确认 SKU、售价和库存。",
        "channel.connect": "选择目标店铺并完成授权。",
        "publication.retry": "确认修改后重试发布。",
        "publication.publish": "确认发布到目标店铺。",
        "validation.start": "确认验证目标、预算和渠道。",
        "validation.follow_up": "确认继续观察、停止或扩大实验。",
        "marketing.plan": "确认营销目标、预算与素材范围。",
        "monitoring.optimize": "确认要查看的经营指标和复盘范围。",
    }
    # 积分只引用当前真实能力价格：Listing 生成与 Agent 启动各 1 积分，
    # 上传、规则检查、店铺连接和发布本身不预估额外积分。
    estimated_credits = {
        "listing.create": 1,
        "marketing.plan": 1,
        "assets.add_static_image": None,
    }.get(action_id, 0)
    return JourneyNextAction(
        id=action_id,
        kind=kind,
        title=title,
        reason=reason,
        priority=priority,
        href=href,
        capability=capability,
        estimated_credits=estimated_credits,
        blocking=blocking,
        product_id=product.id,
        product_title=_product_title(product) or "未命名商品",
        expected_outcome=expected_outcomes.get(action_id),
        risk_note=risk_notes.get(action_id),
        decision_prompt=decision_prompts.get(action_id),
    )


def _latest_ip_report(
    reports: list[IpRiskReport],
    listing: ListingDraft | None,
) -> IpRiskReport | None:
    if listing is None:
        return next(
            (item for item in reports if item.listing_id is None),
            None,
        )
    return next(
        (
            item
            for item in reports
            if item.listing_id == listing.id
            and item.listing_version == listing.version
        ),
        None,
    )


def _compliance_state(
    listing: ListingDraft | None,
    ip_report: IpRiskReport | None,
) -> tuple[str, str]:
    if listing is None:
        return "pending", "先生成 Listing，再检查文案与 IP 风险"
    if listing.status == "blocked" or listing.compliance_status == "block":
        return "blocked", f"Listing v{listing.version} 存在合规硬阻断"
    if listing.compliance_status != "pass" or listing.status != "ready":
        return "attention", f"Listing v{listing.version} 需要重新合规复审"
    if ip_report is None:
        return "attention", "Listing 合规已通过，IP 初筛尚未运行"
    if ip_report.overall_risk in {"high", "critical"}:
        return "blocked", f"IP 初筛发现 {ip_report.overall_risk} 风险，需要先处理"
    if ip_report.status != "completed" or ip_report.overall_risk == "unknown":
        return "attention", "IP 初筛仅部分完成，仍有范围未检查"
    return "completed", f"Listing 合规与 IP 初筛通过（风险：{ip_report.overall_risk}）"


def _sku_state(
    variants: list[ProductVariant],
) -> tuple[bool, str, bool, bool]:
    active = [item for item in variants if item.is_active]
    if not active:
        return False, "尚未配置启用的 SKU", True, False
    missing_price = [
        item for item in active if item.price is None or item.price <= 0
    ]
    if missing_price:
        return (
            False,
            f"{len(missing_price)} 个启用 SKU 缺少有效销售价",
            True,
            False,
        )
    if not any((item.stock_quantity or 0) > 0 for item in active):
        return False, "启用 SKU 当前全部无库存", True, False
    return True, f"{len(active)} 个启用 SKU 已配置价格与库存", False, True


def _build_stages_and_actions(
    *,
    product: Product,
    listings: list[ListingDraft],
    ip_reports: list[IpRiskReport],
    variants: list[ProductVariant],
    publications: list[Publication],
    campaigns: list[MarketingCampaign],
    validations: list[MarketValidationExperiment],
    connected_platforms: list[str],
) -> tuple[list[JourneyStage], list[str], list[JourneyNextAction]]:
    """所有阶段都从持久化事实推导，没有数据时保持待开始。"""

    title = _product_title(product)
    images = _product_images(product)
    has_video = bool(str(product.video_url or "").strip())
    latest_listing = listings[0] if listings else None
    latest_ip = _latest_ip_report(ip_reports, latest_listing)
    latest_validation = validations[0] if validations else None

    product_ready = bool(title) and (
        bool(images) or has_video or product.origin_type == "own"
    )
    if not title:
        product_detail = "缺少商品标题，AI 无法准确理解商品"
    elif not images and not has_video and product.origin_type != "own":
        product_detail = "缺少商品主图或主图视频"
    else:
        product_detail = "商品标题与来源资料已就绪"

    if latest_validation is None:
        validation_status = "pending"
        validation_detail = "尚未运行市场验证"
    elif latest_validation.status in {"completed", "stopped"}:
        validation_status = "completed"
        validation_detail = f"市场验证已完成（{latest_validation.status}）"
    else:
        validation_status = "attention"
        validation_detail = f"市场验证进行中（{latest_validation.status}）"

    if latest_listing is None:
        listing_status = "pending"
        listing_detail = "尚未生成平台 Listing"
    else:
        listing_status = "completed"
        listing_detail = (
            f"{latest_listing.platform.upper()} v{latest_listing.version} 已保存"
            + ("（待整改）" if latest_listing.status == "blocked" else "")
        )

    compliance_status, compliance_detail = _compliance_state(
        latest_listing,
        latest_ip,
    )

    if images:
        assets_status = "completed"
        assets_detail = f"已有 {len(images)} 张静态商品图"
    elif has_video:
        assets_status = "attention"
        assets_detail = "当前只有主图视频，仍需提取或上传静态商品图"
    else:
        assets_status = "pending"
        assets_detail = "尚未准备静态商品图"

    sku_ready, sku_detail, _missing_price, _has_stock = _sku_state(variants)
    if connected_platforms and sku_ready:
        channel_status = "completed"
        channel_detail = (
            f"{'/'.join(connected_platforms).upper()} 已连接，SKU 可售"
        )
    elif connected_platforms:
        channel_status = "attention"
        channel_detail = f"{'/'.join(connected_platforms).upper()} 已连接，但 SKU 未就绪"
    elif sku_ready:
        channel_status = "attention"
        channel_detail = "SKU 已就绪，尚未授权平台店铺"
    else:
        channel_status = "pending"
        channel_detail = "SKU 与平台店铺均未就绪"

    completed_publication = next(
        (item for item in publications if item.status == "completed"),
        None,
    )
    latest_publication = publications[0] if publications else None
    if completed_publication is not None:
        published_status = "completed"
        published_detail = (
            f"已发布到 {completed_publication.platform.upper()}"
        )
    elif latest_publication is not None and latest_publication.status == "failed":
        published_status = "blocked"
        published_detail = "最近一次平台发布失败，需要处理错误后重试"
    elif latest_publication is not None:
        published_status = "current"
        published_detail = f"平台发布状态：{latest_publication.status}"
    else:
        published_status = "pending"
        published_detail = "尚未发布到销售平台"

    campaign = campaigns[0] if campaigns else None
    if completed_publication is not None and campaign is not None:
        optimization_status = "completed"
        optimization_detail = f"已建立营销活动：{campaign.title}"
    elif completed_publication is not None:
        optimization_status = "current"
        optimization_detail = "商品已发布，可交给营销 Agent 制定推广方案"
    else:
        optimization_status = "pending"
        optimization_detail = "发布后再建立营销活动与效果复盘"

    stages = [
        JourneyStage(
            id="product_ready",
            label=STAGE_LABELS["product_ready"],
            status="completed" if product_ready else "attention",
            detail=product_detail,
            completed_at=product.created_at if product_ready else None,
            href=f"/app/products/{product.id}",
        ),
        JourneyStage(
            id="market_validated",
            label=STAGE_LABELS["market_validated"],
            status=validation_status,
            detail=validation_detail,
            completed_at=(
                latest_validation.updated_at
                if latest_validation is not None
                and validation_status == "completed"
                else None
            ),
            href=f"/app/validation?product_id={product.id}",
        ),
        JourneyStage(
            id="listing_ready",
            label=STAGE_LABELS["listing_ready"],
            status=listing_status,
            detail=listing_detail,
            completed_at=(
                latest_listing.updated_at if latest_listing is not None else None
            ),
            href=_listing_href(product, latest_listing),
        ),
        JourneyStage(
            id="compliance_passed",
            label=STAGE_LABELS["compliance_passed"],
            status=compliance_status,
            detail=compliance_detail,
            completed_at=(
                max(
                    filter(
                        None,
                        [
                            latest_listing.updated_at if latest_listing else None,
                            latest_ip.created_at if latest_ip else None,
                        ],
                    )
                )
                if compliance_status == "completed"
                else None
            ),
            href=_compliance_href(product, latest_listing),
        ),
        JourneyStage(
            id="assets_ready",
            label=STAGE_LABELS["assets_ready"],
            status=assets_status,
            detail=assets_detail,
            completed_at=product.updated_at if images else None,
            href=_image_workbench_href(product),
        ),
        JourneyStage(
            id="channel_ready",
            label=STAGE_LABELS["channel_ready"],
            status=channel_status,
            detail=channel_detail,
            completed_at=(
                product.updated_at
                if channel_status == "completed"
                else None
            ),
            href="/app/stores" if connected_platforms else f"/app/products/{product.id}",
        ),
        JourneyStage(
            id="published",
            label=STAGE_LABELS["published"],
            status=published_status,
            detail=published_detail,
            completed_at=(
                completed_publication.updated_at
                if completed_publication is not None
                else None
            ),
            href="/app/stores",
        ),
        JourneyStage(
            id="optimization_ready",
            label=STAGE_LABELS["optimization_ready"],
            status=optimization_status,
            detail=optimization_detail,
            completed_at=(
                campaign.updated_at
                if optimization_status == "completed" and campaign is not None
                else None
            ),
            href=(
                f"/app/marketing?campaign={campaign.id}"
                if campaign is not None
                else _marketing_handoff_href(product)
            ),
        ),
    ]

    # 只把首个待开始阶段标为 current，避免多个阶段同时争抢“当前”语义。
    current_marked = False
    for stage in stages:
        if stage.status == "pending" and not current_marked:
            stage.status = "current"
            current_marked = True

    actions: list[JourneyNextAction] = []
    product_href = f"/app/products/{product.id}"
    if not title:
        actions.append(
            _action(
                action_id="product.complete_title",
                kind="decision",
                title="补全商品标题",
                reason="标题是 Listing、合规和素材生成的共同输入，必须先补齐。",
                priority=100,
                href=product_href,
                capability="catalog",
                product=product,
                blocking=True,
            )
        )
    if not images:
        actions.append(
            _action(
                action_id="assets.add_static_image",
                kind="agent",
                title="准备静态商品主图",
                reason=(
                    "当前来源只有主图视频，需要提取或上传静态商品图。" 
                    if has_video
                    else "平台发布至少需要一张清晰的静态商品图。"
                ),
                priority=96 if has_video else 94,
                href=_image_workbench_href(product),
                capability="image_workbench",
                product=product,
                blocking=True,
            )
        )
    if latest_listing is None:
        actions.append(
            _action(
                action_id="listing.create",
                kind="agent",
                title="生成首条平台 Listing",
                reason="商品资料已可用于生成标题、卖点和描述，完成后会自动进入合规检查。",
                priority=92,
                href=_listing_href(product),
                capability="content_workbench",
                product=product,
                blocking=True,
            )
        )
    elif compliance_status == "blocked":
        actions.append(
            _action(
                action_id=(
                    "compliance.fix"
                    if latest_listing.compliance_status == "block"
                    or latest_listing.status == "blocked"
                    else "compliance.resolve_ip"
                ),
                kind="decision",
                title=(
                    "修正 Listing 合规阻断"
                    if latest_listing.compliance_status == "block"
                    or latest_listing.status == "blocked"
                    else "处理 IP 高风险命中"
                ),
                reason=compliance_detail,
                priority=100,
                href=_compliance_href(product, latest_listing),
                capability="compliance",
                product=product,
                blocking=True,
            )
        )
    elif compliance_status == "attention":
        actions.append(
            _action(
                action_id=(
                    "compliance.ip_screen"
                    if latest_ip is None
                    else "compliance.recheck"
                ),
                kind="decision",
                title=(
                    "运行 IP 风险初筛"
                    if latest_ip is None
                    else "完成合规复审或补查范围"
                ),
                reason=compliance_detail,
                priority=88,
                href=_compliance_href(product, latest_listing),
                capability="compliance",
                product=product,
                blocking=True,
            )
        )

    if not sku_ready:
        actions.append(
            _action(
                action_id="catalog.complete_sku",
                kind="decision",
                title="补齐可售 SKU、价格与库存",
                reason=sku_detail,
                priority=84,
                href=product_href,
                capability="catalog",
                product=product,
                blocking=True,
            )
        )
    if not connected_platforms:
        actions.append(
            _action(
                action_id="channel.connect",
                kind="decision",
                title="连接目标平台店铺",
                reason="完成店铺授权后才能把合规 Listing 真正发布到销售渠道。",
                priority=80,
                href="/app/stores",
                capability="store",
                product=product,
                blocking=True,
            )
        )
    if latest_publication is not None and latest_publication.status == "failed":
        actions.append(
            _action(
                action_id="publication.retry",
                kind="decision",
                title="处理平台发布失败",
                reason=(
                    latest_publication.error
                    or "平台返回失败，请检查授权、类目和素材后重试。"
                )[:180],
                priority=99,
                href="/app/stores",
                capability="store",
                product=product,
                blocking=True,
            )
        )
    elif (
        completed_publication is None
        and latest_listing is not None
        and compliance_status == "completed"
        and sku_ready
        and connected_platforms
    ):
        actions.append(
            _action(
                action_id="publication.publish",
                kind="agent",
                title="发布合规 Listing 到店铺",
                reason="Listing、合规、素材、SKU 和店铺连接均已就绪。",
                priority=76,
                href="/app/stores",
                capability="store",
                product=product,
                blocking=True,
            )
        )

    if latest_validation is None:
        actions.append(
            _action(
                action_id="validation.start",
                kind="agent",
                title="运行低成本市场验证",
                reason="先用小预算验证需求与卖点，再决定是否扩大投入。",
                priority=48,
                href=f"/app/validation?product_id={product.id}",
                capability="validation",
                product=product,
                blocking=False,
            )
        )
    elif latest_validation.status not in {"completed", "stopped"}:
        actions.append(
            _action(
                action_id="validation.follow_up",
                kind="wait",
                title="跟进市场验证实验",
                reason=validation_detail,
                priority=52,
                href=f"/app/validation?product_id={product.id}",
                capability="validation",
                product=product,
                blocking=False,
            )
        )

    if completed_publication is not None and campaign is None:
        actions.append(
            _action(
                action_id="marketing.plan",
                kind="agent",
                title="交给营销 Agent 制定推广方案",
                reason="商品已发布，下一步是把卖点转成图片、视频、文案与投放节奏。",
                priority=60,
                href=_marketing_handoff_href(product),
                capability="marketing_agent",
                product=product,
                blocking=False,
            )
        )
    if not actions and completed_publication is not None:
        actions.append(
            _action(
                action_id="monitoring.optimize",
                kind="monitor",
                title="查看经营数据并安排复盘",
                reason="主要链路已完成，继续观察流量、转化、库存和利润变化。",
                priority=30,
                href="/app/operations",
                capability="general_agent",
                product=product,
                blocking=False,
            )
        )

    actions.sort(key=lambda item: (-item.priority, item.id))
    missing: list[str] = []
    if not title:
        missing.append("商品标题")
    if not images:
        missing.append("静态商品主图")
    if latest_listing is None:
        missing.append("平台 Listing")
    elif compliance_status != "completed":
        missing.append("Listing 合规与 IP 初筛")
    if not sku_ready:
        missing.append("可售 SKU / 价格 / 库存")
    if not connected_platforms:
        missing.append("平台店铺授权")
    if completed_publication is None:
        missing.append("平台发布")
    elif campaign is None:
        missing.append("营销活动方案")
    if latest_validation is None or latest_validation.status not in {
        "completed",
        "stopped",
    }:
        missing.append("出海市场验证")
    return stages, missing, actions


async def get_product_journeys(
    db: AsyncSession,
    *,
    products: Sequence[Product],
    user_id: UUID,
    workspace_id: UUID | None = None,
    include_legacy_personal_connections: bool = False,
) -> dict[UUID, ProductJourneyResponse]:
    """批量读取事实，固定查询次数，避免商品列表触发 N+1。"""

    if not products:
        return {}
    product_ids = [product.id for product in products]
    resolved_workspace_id = workspace_id or products[0].workspace_id
    listings = (
        await db.execute(
            select(ListingDraft)
            .where(ListingDraft.product_id.in_(product_ids))
            .order_by(
                desc(ListingDraft.updated_at),
                desc(ListingDraft.created_at),
            )
        )
    ).scalars().all()
    listing_ids = [item.id for item in listings]
    ip_reports = (
        await db.execute(
            select(IpRiskReport)
            .where(
                IpRiskReport.user_id == user_id,
                IpRiskReport.product_id.in_(product_ids),
            )
            .order_by(desc(IpRiskReport.created_at))
        )
    ).scalars().all()
    variants = (
        await db.execute(
            select(ProductVariant)
            .where(ProductVariant.product_id.in_(product_ids))
            .order_by(desc(ProductVariant.updated_at))
        )
    ).scalars().all()
    publications = (
        await db.execute(
            select(Publication)
            .where(Publication.listing_id.in_(listing_ids))
            .order_by(desc(Publication.updated_at))
        )
    ).scalars().all() if listing_ids else []
    campaigns = (
        await db.execute(
            select(MarketingCampaign)
            .where(MarketingCampaign.product_id.in_(product_ids))
            .order_by(desc(MarketingCampaign.updated_at))
        )
    ).scalars().all()
    validations = (
        await db.execute(
            select(MarketValidationExperiment)
            .where(MarketValidationExperiment.product_id.in_(product_ids))
            .order_by(desc(MarketValidationExperiment.updated_at))
        )
    ).scalars().all()
    shopify_scope = ShopifyChannel.workspace_id == resolved_workspace_id
    if include_legacy_personal_connections:
        shopify_scope = or_(
            shopify_scope,
            and_(
                ShopifyChannel.workspace_id.is_(None),
                ShopifyChannel.user_id == user_id,
            ),
        )
    shopify_channels = (
        await db.execute(
            select(ShopifyChannel)
            .where(
                shopify_scope,
                ShopifyChannel.is_active.is_(True),
            )
            .order_by(desc(ShopifyChannel.updated_at))
        )
    ).scalars().all()
    # 旧平台连接未绑定工作区，仅在个人所有者场景兼容，避免团队空间串店。
    connections = (
        await db.execute(
            select(PlatformConnection)
            .where(
                PlatformConnection.user_id == user_id,
                PlatformConnection.status == "active",
                PlatformConnection.platform.in_(("amazon", "temu")),
            )
            .order_by(desc(PlatformConnection.updated_at))
        )
    ).scalars().all() if include_legacy_personal_connections else []
    connected_platforms = list(
        dict.fromkeys(
            [
                "shopify"
                for _item in shopify_channels
            ]
            + [
                item.platform.lower()
                for item in connections
                if item.platform
            ]
        )
    )

    listings_by_product = _first_by_product(listings)
    ip_by_product = _first_by_product(ip_reports)
    variants_by_product = _first_by_product(variants)
    campaigns_by_product = _first_by_product(campaigns)
    validations_by_product = _first_by_product(validations)
    listing_owner = {item.id: item.product_id for item in listings}
    publications_by_product: dict[UUID, list[Publication]] = defaultdict(list)
    for publication in publications:
        owner_product = listing_owner.get(publication.listing_id)
        if owner_product is not None:
            publications_by_product[owner_product].append(publication)

    now = datetime.now(timezone.utc)
    result: dict[UUID, ProductJourneyResponse] = {}
    for product in products:
        stages, missing, actions = _build_stages_and_actions(
            product=product,
            listings=listings_by_product.get(product.id, []),
            ip_reports=ip_by_product.get(product.id, []),
            variants=variants_by_product.get(product.id, []),
            publications=publications_by_product.get(product.id, []),
            campaigns=campaigns_by_product.get(product.id, []),
            validations=validations_by_product.get(product.id, []),
            connected_platforms=connected_platforms,
        )
        completed = sum(item.status == "completed" for item in stages)
        result[product.id] = ProductJourneyResponse(
            product_id=product.id,
            product_title=_product_title(product) or "未命名商品",
            completion_percent=round(completed / len(stages) * 100),
            stages=stages,
            missing_items=missing,
            next_action=actions[0] if actions else None,
            next_actions=actions[:3],
            generated_at=now,
        )
    return result


async def get_product_journey(
    db: AsyncSession,
    *,
    product: Product,
    user_id: UUID,
    workspace_id: UUID | None = None,
    include_legacy_personal_connections: bool = False,
) -> ProductJourneyResponse:
    journeys = await get_product_journeys(
        db,
        products=[product],
        user_id=user_id,
        workspace_id=workspace_id,
        include_legacy_personal_connections=include_legacy_personal_connections,
    )
    return journeys[product.id]


async def get_next_best_actions(
    db: AsyncSession,
    *,
    products: Sequence[Product],
    user_id: UUID,
    workspace_id: UUID | None = None,
    include_legacy_personal_connections: bool = False,
    limit: int = 3,
) -> list[JourneyNextAction]:
    """跨商品只取每个商品的首选动作，再按优先级选出今日前三项。"""

    if not products:
        return [
            JourneyNextAction(
                id="product.create_first",
                kind="decision",
                title="录入第一个商品",
                reason="先录入 1688 链接或自有货源，系统才能生成真实的下一阶段任务。",
                priority=60,
                href="/app/products",
                capability="catalog",
                estimated_credits=None,
                blocking=False,
                product_id=None,
                product_title=None,
                expected_outcome="录入第一个商品后，系统才能根据真实资料生成可执行的下一步。",
                risk_note="没有商品时不会伪造经营数据或下一步结论。",
                decision_prompt="选择 1688 商品链接或自有货源完成首次录入。",
            )
        ]
    journeys = await get_product_journeys(
        db,
        products=products,
        user_id=user_id,
        workspace_id=workspace_id,
        include_legacy_personal_connections=include_legacy_personal_connections,
    )
    actions = [
        journey.next_action
        for journey in journeys.values()
        if journey.next_action is not None
    ]
    actions.sort(
        key=lambda item: (
            -item.priority,
            -int(item.blocking),
            item.product_title or "",
            item.id,
        )
    )
    return actions[:limit]
