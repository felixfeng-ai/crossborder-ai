"""把活动利润事实转成每周素材复盘建议和下一轮素材工作项。"""

import hashlib
import json
from datetime import date, datetime, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.agent_work import WorkItem
from app.models.marketing_analytics import MarketingDecisionRecommendation
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.services.marketing_decision_service import serialize_decision
from app.services.marketing_profit_service import build_profit_overview
from app.services.work_items import create_work_item


DECISION_META = {
    "creative_continue": {
        "severity": "opportunity",
        "confidence": "high",
        "action": "保留当前素材继续投放，优先复用已验证的创意结构。",
    },
    "creative_rework": {
        "severity": "danger",
        "confidence": "high",
        "action": "暂停或降低低效素材投入，重做钩子、场景和产品演示后重测。",
    },
    "creative_next_test": {
        "severity": "info",
        "confidence": "low",
        "action": "先补齐成本、归因或继续积累样本，再安排下一轮小预算测试。",
    },
}


def _entity_id(value: str) -> str:
    """实体 ID 列长度有限，超长外部创意标识用稳定摘要保存。"""

    return value if len(value) <= 64 else hashlib.sha256(value.encode()).hexdigest()[:64]


def _week_key(from_date: date, to_date: date) -> str:
    return f"{from_date.isoformat()}:{to_date.isoformat()}"


def _period_label(from_date: date, to_date: date) -> str:
    return f"{from_date.isoformat()} 至 {to_date.isoformat()}"


async def _resolve_context(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    user_id: UUID,
) -> tuple[User, WorkspaceContext] | None:
    user = await db.get(User, user_id)
    workspace = await db.get(Workspace, workspace_id)
    if user is None or workspace is None or workspace.status != "active":
        return None
    membership = (
        await db.execute(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == workspace_id,
                WorkspaceMember.user_id == user_id,
                WorkspaceMember.status == "active",
            )
        )
    ).scalar_one_or_none()
    if membership is None:
        return None
    return user, WorkspaceContext(
        workspace=workspace,
        membership=membership,
        explicit=True,
    )


async def generate_creative_reviews(
    db: AsyncSession,
    *,
    current_user: User,
    context: WorkspaceContext,
    from_date: date,
    to_date: date,
) -> dict[str, Any]:
    """按周期生成素材建议；重复执行只更新待处理项。"""

    overview = await build_profit_overview(
        db,
        context=context,
        from_date=from_date,
        to_date=to_date,
    )
    period_key = _week_key(from_date, to_date)
    period_label = _period_label(from_date, to_date)
    existing_rows = (
        await db.execute(
            select(MarketingDecisionRecommendation).where(
                MarketingDecisionRecommendation.workspace_id
                == context.workspace.id,
                MarketingDecisionRecommendation.entity_type == "creative_asset",
                MarketingDecisionRecommendation.dedupe_key.like(
                    f"creative_review:{period_key}:%"
                ),
            )
        )
    ).scalars().all()
    existing_by_key = {item.dedupe_key: item for item in existing_rows}
    active_keys: set[str] = set()
    created = 0
    updated = 0

    for item in overview["by_creative"]:
        creative_id = str(item.get("creative_id") or "").strip()
        if not creative_id:
            continue
        profit = item.get("contribution_profit")
        group_quality = item.get("data_quality")
        if (
            group_quality != "complete"
            or profit is None
            or float(item.get("spend") or 0) <= 0
            or int(item.get("order_count") or 0) < 1
        ):
            decision_type = "creative_next_test"
            reason = (
                f"{period_label} 素材 {creative_id} 的成本、归因或订单样本不完整，"
                "暂不以盈亏决定；先补齐数据并安排小预算测试。"
            )
        elif float(profit) < 0:
            decision_type = "creative_rework"
            reason = (
                f"{period_label} 花费 {float(item['spend']):.2f}，"
                f"贡献利润 {float(profit):.2f}，继续投放会扩大亏损。"
            )
        elif item.get("roi") is not None and float(item["roi"]) >= 0.2:
            decision_type = "creative_continue"
            reason = (
                f"{period_label} 贡献利润 {float(profit):.2f}，"
                f"投放 ROI {float(item['roi']) * 100:.2f}%，"
                "表现达到继续投放参考线。"
            )
        else:
            decision_type = "creative_next_test"
            reason = (
                f"{period_label} 已有花费 {float(item['spend']):.2f}，"
                f"贡献利润 {float(profit):.2f}，尚未形成放量或重做结论。"
            )

        meta = DECISION_META[decision_type]
        entity_id = _entity_id(creative_id)
        dedupe_key = f"creative_review:{period_key}:{entity_id}"
        active_keys.add(dedupe_key)
        record = existing_by_key.get(dedupe_key)
        if record is not None and record.status != "pending":
            continue
        campaign_id = None
        if item.get("campaign_id"):
            try:
                campaign_id = UUID(str(item["campaign_id"]))
            except ValueError:
                campaign_id = None
        if record is None:
            record = MarketingDecisionRecommendation(
                user_id=current_user.id,
                workspace_id=context.workspace.id,
                dedupe_key=dedupe_key,
                entity_type="creative_asset",
                entity_id=entity_id,
                marketing_campaign_id=campaign_id,
                decision_type=decision_type,
                severity=meta["severity"],
                confidence=meta["confidence"],
                status="pending",
                title=f"素材 {creative_id[:60]} 素材复盘",
                reason=reason,
                recommended_action=meta["action"],
                evidence_json="{}",
            )
            db.add(record)
            created += 1
        else:
            updated += 1
        record.decision_type = decision_type
        record.severity = meta["severity"]
        record.confidence = meta["confidence"]
        record.title = f"素材 {creative_id[:60]} 素材复盘"
        record.reason = reason
        record.recommended_action = meta["action"]
        record.evidence_json = json.dumps(
            {
                "period": {"from": from_date.isoformat(), "to": to_date.isoformat()},
                "creative_id": creative_id,
                "campaign_id": item.get("campaign_id"),
                "metrics": {
                    "spend": item.get("spend"),
                    "net_revenue": item.get("net_revenue"),
                    "contribution_profit": profit,
                    "roi": item.get("roi"),
                    "roas": item.get("roas"),
                    "order_count": item.get("order_count"),
                },
                "data_quality": group_quality,
                "overall_data_quality": overview["data_quality"],
                "formula_version": overview["formula_version"],
            },
            ensure_ascii=False,
            sort_keys=True,
        )

    expired = 0
    for record in existing_rows:
        if record.status == "pending" and record.dedupe_key not in active_keys:
            record.status = "expired"
            expired += 1
    await db.flush()
    return {"created": created, "updated": updated, "expired": expired}


async def generate_creative_reviews_for_workspace(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    user_id: UUID,
    from_date: date,
    to_date: date,
) -> dict[str, Any]:
    """调度器没有请求上下文时，按工作区成员关系重建受控上下文。"""

    resolved = await _resolve_context(
        db,
        workspace_id=workspace_id,
        user_id=user_id,
    )
    if resolved is None:
        return {"created": 0, "updated": 0, "expired": 0, "skipped": "workspace"}
    user, context = resolved
    return await generate_creative_reviews(
        db,
        current_user=user,
        context=context,
        from_date=from_date,
        to_date=to_date,
    )


async def accept_creative_review(
    db: AsyncSession,
    *,
    current_user: User,
    context: WorkspaceContext,
    recommendation_id: UUID,
) -> dict[str, Any]:
    """接受复盘建议只创建素材工作项，不触发任何付费媒体生成。"""

    record = (
        await db.execute(
            select(MarketingDecisionRecommendation).where(
                MarketingDecisionRecommendation.id == recommendation_id,
                MarketingDecisionRecommendation.workspace_id
                == context.workspace.id,
                MarketingDecisionRecommendation.entity_type == "creative_asset",
            )
        )
    ).scalar_one_or_none()
    if record is None:
        raise ValueError("素材复盘建议不存在")
    if record.status != "pending":
        raise ValueError("该素材复盘建议已被处理")

    record.status = "accepted"
    record.confirmed_by = current_user.id
    record.confirmed_at = datetime.now(timezone.utc)
    work_item = await create_work_item(
        db,
        workspace_id=context.workspace.id,
        actor_user_id=current_user.id,
        kind="marketing_creative_review",
        source="agent",
        title=f"安排下一轮素材：{record.title}",
        summary=record.reason,
        priority="attention" if record.severity == "danger" else "normal",
        requires_action="none",
        status="waiting_user",
        current_step="等待营销 Agent 制定下一轮素材方案",
        source_type="marketing_recommendation",
        source_id=str(record.id),
        result={
            "recommendation_id": str(record.id),
            "decision_type": record.decision_type,
            "recommended_action": record.recommended_action,
            "evidence": json.loads(record.evidence_json or "{}"),
        },
    )
    await db.flush()
    # 刷新建议时间戳，避免序列化时触发同步懒加载。
    await db.refresh(record)
    return {
        **serialize_decision(record),
        "work_item_id": str(work_item.id),
        "handoff_href": (
            f"/app/marketing-agent?campaign_id={record.marketing_campaign_id}"
            "&autosend=1&new=1"
            if record.marketing_campaign_id
            else f"/app/marketing-agent?autosend=1&new=1"
        ),
    }
