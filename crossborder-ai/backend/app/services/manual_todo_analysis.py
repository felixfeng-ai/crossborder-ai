"""手动待办的只读智能分析服务。

模型只能给出分类、优先级、关联建议和下一步提示，不能修改待办状态，
也不能创建付费 Agent 任务或执行任何外部平台动作。
"""

import json
import re
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.agent_work import WorkItem, WorkItemEvent
from app.models.marketing_campaign import MarketingCampaign
from app.models.product import Product
from app.schemas.manual_todos import ManualTodoAnalysisResponse
from app.services import provider_config
from app.services.ai.deepseek import DeepSeekService
from app.services.manual_todos import (
    MANUAL_TODO_KIND,
    MANUAL_TODO_SOURCE,
    manual_todo_meta,
    save_analysis_result,
)
from app.services.product_workspace_scope import product_workspace_scope_for_user
from app.services.workspace_scope import workspace_access_filter


ALLOWED_CATEGORIES = {
    "supplier",
    "inventory",
    "order",
    "marketing",
    "compliance",
    "product",
    "other",
}
ALLOWED_PRIORITIES = {"normal", "attention", "urgent"}

CATEGORY_LABELS = {
    "supplier": "供应商与打样",
    "inventory": "库存与补货",
    "order": "订单与履约",
    "marketing": "营销与投放",
    "compliance": "合规与资料",
    "product": "商品与上架",
    "other": "其他工作",
}

CATEGORY_KEYWORDS = {
    "supplier": (
        "供应商",
        "工厂",
        "打样",
        "报价",
        "样品",
        "采购",
        "supplier",
        "factory",
        "sample",
    ),
    "inventory": (
        "库存",
        "补货",
        "断货",
        "仓库",
        "sku",
        "inventory",
        "stock",
        "restock",
    ),
    "order": (
        "订单",
        "发货",
        "物流",
        "退款",
        "售后",
        "快递",
        "履约",
        "ship",
        "order",
        "refund",
        "fulfill",
    ),
    "marketing": (
        "营销",
        "投放",
        "广告",
        "视频",
        "素材",
        "campaign",
        "meta",
        "youtube",
        "ads",
        "marketing",
    ),
    "compliance": (
        "合规",
        "认证",
        "侵权",
        "政策",
        "商标",
        "专利",
        "compliance",
        "certificate",
        "policy",
    ),
    "product": (
        "上架",
        "listing",
        "商品",
        "发布",
        "shopify",
        "amazon",
        "temu",
        "选品",
    ),
}

FALLBACK_CHECKLISTS = {
    "supplier": [
        "确认对方当前进度和下一步时间",
        "核对报价、规格或样品要求",
        "把结论同步回对应商品任务",
    ],
    "inventory": [
        "核对当前库存和预计售罄时间",
        "确认补货数量和到仓时间",
        "更新库存风险或补货动作",
    ],
    "order": [
        "核对订单与物流最新状态",
        "准备好需要发送给买家或平台的说明",
        "处理完成后确认平台状态已回读",
    ],
    "marketing": [
        "确认活动目标、预算和目标市场",
        "检查素材与落地页是否就绪",
        "记录开始时间并安排数据回看",
    ],
    "compliance": [
        "补齐证书、商标或政策依据",
        "复核 Listing 与素材中的相关表述",
        "确认后再进入发布流程",
    ],
    "product": [
        "补齐商品标题、图片和核心卖点",
        "确认目标平台与市场价格",
        "完成合规检查后再发布",
    ],
    "other": [
        "确认这项工作需要产出的具体结果",
        "判断是否需要交给 Agent 协助",
        "完成后记录结果或下一步",
    ],
}


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _deterministic_analysis(item: WorkItem, *, timezone_name: str) -> ManualTodoAnalysisResponse:
    """模型不可用时仍给出保守、可解释的关键词级建议。"""

    meta = manual_todo_meta(item)
    title_text = item.title.lower()
    corpus = f"{title_text} {meta.get('notes') or ''}".lower()
    category = "other"
    best_score = 0
    for candidate, keywords in CATEGORY_KEYWORDS.items():
        score = sum(
            (3 if keyword in title_text else 0)
            + (1 if keyword in corpus else 0)
            for keyword in keywords
        )
        if score > best_score:
            category = candidate
            best_score = score

    priority = item.priority if item.priority in ALLOWED_PRIORITIES else "normal"
    if any(token in corpus for token in ("紧急", "今天", "截止", "超时", "refund", "urgent")):
        priority = "urgent"
    elif priority == "normal" and any(
        token in corpus for token in ("确认", "跟进", "明天", "审核", "review", "follow")
    ):
        priority = "attention"

    label = CATEGORY_LABELS[category]
    linked_product = meta.get("product_id")
    linked_campaign = meta.get("campaign_id")
    return ManualTodoAnalysisResponse(
        status="completed",
        provider="rules",
        summary=f"这更像一条{label}事项，建议先完成最小必要确认。",
        category=category,
        suggested_priority=priority,
        related_product_id=str(linked_product) if linked_product else None,
        related_campaign_id=str(linked_campaign) if linked_campaign else None,
        checklist=FALLBACK_CHECKLISTS[category],
        suggested_agent_prompt=(
            f"请结合当前工作区，帮我检查与「{item.title}」相关的"
            "商品、订单、素材或活动数据，并给出下一步可执行建议。"
            "先只提供建议，不要直接执行外部操作。"
        ),
        confidence=0.45,
        analyzed_at=_now(),
        error=None,
    )


def _json_payload(text: str) -> dict:
    """去掉模型常见的 Markdown 围栏后解析 JSON。"""

    cleaned = text.strip()
    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", cleaned, re.S)
    if fenced:
        cleaned = fenced.group(1).strip()
    payload = json.loads(cleaned)
    if not isinstance(payload, dict):
        raise ValueError("分析结果必须是 JSON 对象")
    return payload


def _validate_model_analysis(
    payload: dict,
    *,
    item: WorkItem,
    product_ids: set[str],
    campaign_ids: set[str],
    product_titles: dict[str, str],
    campaign_titles: dict[str, str],
) -> ManualTodoAnalysisResponse:
    """严格校验模型字段，未知关联 ID 会被丢弃而不是写入数据库。"""

    category = str(payload.get("category") or "other").strip().lower()
    if category not in ALLOWED_CATEGORIES:
        category = "other"
    priority = str(payload.get("suggested_priority") or item.priority).strip().lower()
    if priority not in ALLOWED_PRIORITIES:
        priority = item.priority if item.priority in ALLOWED_PRIORITIES else "normal"
    summary = str(payload.get("summary") or "").strip()[:240]
    if not summary:
        raise ValueError("分析结果缺少摘要")
    checklist_raw = payload.get("checklist")
    checklist = [
        str(entry).strip()[:100]
        for entry in (checklist_raw if isinstance(checklist_raw, list) else [])
        if str(entry).strip()
    ][:5]
    if not checklist:
        checklist = FALLBACK_CHECKLISTS[category]
    product_id = str(payload.get("related_product_id") or "").strip() or None
    if product_id not in product_ids:
        product_id = None
    campaign_id = str(payload.get("related_campaign_id") or "").strip() or None
    if campaign_id not in campaign_ids:
        campaign_id = None
    try:
        confidence = float(payload.get("confidence"))
    except (TypeError, ValueError):
        confidence = 0.65
    confidence = max(0.0, min(1.0, confidence))
    prompt = str(payload.get("suggested_agent_prompt") or "").strip()[:500]
    return ManualTodoAnalysisResponse(
        status="completed",
        provider="deepseek",
        summary=summary,
        category=category,
        suggested_priority=priority,
        related_product_id=product_id,
        related_product_title=product_titles.get(product_id or ""),
        related_campaign_id=campaign_id,
        related_campaign_title=campaign_titles.get(campaign_id or ""),
        checklist=checklist,
        suggested_agent_prompt=prompt or None,
        confidence=confidence,
        analyzed_at=_now(),
        error=None,
    )


async def _analysis_candidates(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    item: WorkItem,
) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """只提供当前工作区近期对象，限制数量并避免跨区上下文泄漏。"""

    products = (
        await db.execute(
            select(Product)
            .where(
                product_workspace_scope_for_user(
                    context,
                    context.membership.user_id,
                )
            )
            .order_by(desc(Product.updated_at))
            .limit(20)
        )
    ).scalars().all()
    campaigns = (
        await db.execute(
            select(MarketingCampaign)
            .where(workspace_access_filter(MarketingCampaign, context))
            .order_by(desc(MarketingCampaign.updated_at))
            .limit(20)
        )
    ).scalars().all()
    meta = manual_todo_meta(item)

    def product_ref(value: Product) -> dict[str, str]:
        return {"id": str(value.id), "title": value.title[:120]}

    def campaign_ref(value: MarketingCampaign) -> dict[str, str]:
        return {"id": str(value.id), "title": value.title[:120]}

    product_items = [product_ref(product) for product in products]
    campaign_items = [campaign_ref(campaign) for campaign in campaigns]
    for field, key, collection in (
        ("product_id", "id", product_items),
        ("campaign_id", "id", campaign_items),
    ):
        linked_id = str(meta.get(field) or "")
        if linked_id and not any(entry[key] == linked_id for entry in collection):
            try:
                parsed_id = UUID(linked_id)
            except ValueError:
                continue
            if field == "product_id":
                linked = await db.get(Product, parsed_id)
                if linked is not None:
                    collection.append(product_ref(linked))
            else:
                linked = await db.get(MarketingCampaign, parsed_id)
                if linked is not None:
                    collection.append(campaign_ref(linked))
    return product_items, campaign_items


async def analyze_manual_todo(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    item: WorkItem,
    timezone_name: str,
) -> ManualTodoAnalysisResponse:
    """调用模型分析待办；失败时回退规则建议并持久化结果。"""

    meta = manual_todo_meta(item)
    product_items, campaign_items = await _analysis_candidates(
        db,
        context=context,
        item=item,
    )
    product_ids = {entry["id"] for entry in product_items}
    campaign_ids = {entry["id"] for entry in campaign_items}
    product_titles = {entry["id"]: entry["title"] for entry in product_items}
    campaign_titles = {entry["id"]: entry["title"] for entry in campaign_items}
    analysis: ManualTodoAnalysisResponse
    if not provider_config.get("deepseek", "api_key").strip():
        analysis = _deterministic_analysis(item, timezone_name=timezone_name)
    else:
        system_prompt = (
            "你是跨境电商运营工作台的任务整理助手。只分析用户手动待办，"
            "输出一个严格 JSON 对象，不要 Markdown。只能给建议，不能声称已经执行。"
            "数组 checklist 最多 5 项。related_product_id 和 related_campaign_id "
            "只能使用用户提供的候选 ID，不确定时必须为 null。"
        )
        user_prompt = json.dumps(
            {
                "current_time_utc": _now().isoformat(),
                "workspace_timezone": timezone_name,
                "todo": {
                    "title": item.title,
                    "notes": meta.get("notes") or "",
                    "priority": item.priority,
                    "due_at": item.due_at.isoformat() if item.due_at else None,
                },
                "linked": {
                    "product_id": meta.get("product_id"),
                    "campaign_id": meta.get("campaign_id"),
                },
                "candidate_products": product_items,
                "candidate_campaigns": campaign_items,
                "required_schema": {
                    "summary": "string",
                    "category": sorted(ALLOWED_CATEGORIES),
                    "suggested_priority": sorted(ALLOWED_PRIORITIES),
                    "related_product_id": "UUID|null",
                    "related_campaign_id": "UUID|null",
                    "checklist": ["string"],
                    "suggested_agent_prompt": "string",
                    "confidence": "number 0-1",
                },
            },
            ensure_ascii=False,
        )
        try:
            raw = await DeepSeekService().generate(
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                max_tokens=800,
                temperature=0.1,
            )
            analysis = _validate_model_analysis(
                _json_payload(raw),
                item=item,
                product_ids=product_ids,
                campaign_ids=campaign_ids,
                product_titles=product_titles,
                campaign_titles=campaign_titles,
            )
        except Exception:
            # 模型异常不能影响待办本身，也不能把未经校验的内容写入数据库。
            analysis = _deterministic_analysis(item, timezone_name=timezone_name)

    if analysis.related_product_id not in product_ids:
        analysis.related_product_id = None
    if analysis.related_campaign_id not in campaign_ids:
        analysis.related_campaign_id = None
    if analysis.related_product_id:
        analysis.related_product_title = product_titles.get(
            analysis.related_product_id
        )
    if analysis.related_campaign_id:
        analysis.related_campaign_title = campaign_titles.get(
            analysis.related_campaign_id
        )
    save_analysis_result(item, analysis=analysis)
    db.add(
        WorkItemEvent(
            workspace_id=item.workspace_id,
            work_item_id=item.id,
            event_type="work_item.manual.analyzed",
            actor_user_id=context.membership.user_id,
            payload_json=json.dumps(
                {
                    "status": analysis.status,
                    "provider": analysis.provider,
                    "category": analysis.category,
                },
                ensure_ascii=False,
            ),
        )
    )
    await db.flush()
    return analysis
