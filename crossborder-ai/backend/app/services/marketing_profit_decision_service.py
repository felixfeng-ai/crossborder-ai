"""基于完整贡献利润事实生成活动级经营建议。"""

from __future__ import annotations

import json
import uuid
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.marketing_analytics import MarketingDecisionRecommendation
from app.models.user import User
from app.services.marketing_profit_service import build_profit_overview


ACTION_TEXT = {
    "profit_pause": "暂停或降低亏损素材投入，先检查退款、成本和落地页。",
    "profit_scale": "在预算上限内逐步放量，并继续观察贡献利润。",
}


async def generate_profit_decisions(
    db: AsyncSession,
    *,
    current_user: User,
    context: WorkspaceContext,
    from_date: date,
    to_date: date,
) -> dict:
    """只根据完整利润事实生成暂停或放量建议，不覆盖已确认历史。"""

    overview = await build_profit_overview(
        db,
        context=context,
        from_date=from_date,
        to_date=to_date,
    )
    existing_rows = (
        await db.execute(
            select(MarketingDecisionRecommendation).where(
                MarketingDecisionRecommendation.workspace_id
                == context.workspace.id,
                MarketingDecisionRecommendation.entity_type == "campaign",
                MarketingDecisionRecommendation.dedupe_key.like("profit:%"),
            )
        )
    ).scalars().all()
    existing_by_key = {item.dedupe_key: item for item in existing_rows}
    active_keys: set[str] = set()
    created = 0
    updated = 0

    for item in overview["by_campaign"]:
        campaign_id = item.get("campaign_id")
        profit = item.get("contribution_profit")
        if (
            not campaign_id
            or profit is None
            or item.get("data_quality") != "complete"
            or float(item.get("spend") or 0) <= 0
        ):
            continue
        if profit < 0:
            decision_type = "profit_pause"
            severity = "danger"
            confidence = "high"
            reason = (
                f"广告花费 {item['spend']:.2f}，贡献利润 {profit:.2f}，"
                "继续投放会扩大亏损。"
            )
        elif item.get("roi") is not None and item["roi"] >= 0.2:
            decision_type = "profit_scale"
            severity = "opportunity"
            confidence = "high"
            reason = (
                f"贡献利润 {profit:.2f}，投放 ROI {item['roi'] * 100:.2f}%，"
                "已达到放量参考线。"
            )
        else:
            continue

        dedupe_key = (
            f"profit:{campaign_id}:{decision_type}:"
            f"{from_date.isoformat()}:{to_date.isoformat()}"
        )
        active_keys.add(dedupe_key)
        record = existing_by_key.get(dedupe_key)
        if record is not None and record.status != "pending":
            continue
        record = record or MarketingDecisionRecommendation(
            user_id=current_user.id,
            workspace_id=context.workspace.id,
            dedupe_key=dedupe_key,
            entity_type="campaign",
            entity_id=str(campaign_id),
            marketing_campaign_id=uuid.UUID(str(campaign_id)),
            decision_type=decision_type,
            severity=severity,
            confidence=confidence,
            status="pending",
            title=item.get("title") or "未命名活动",
            reason=reason,
            recommended_action=ACTION_TEXT[decision_type],
            evidence_json="{}",
        )
        record.title = item.get("title") or "未命名活动"
        record.reason = reason
        record.recommended_action = ACTION_TEXT[decision_type]
        record.evidence_json = json.dumps(
            {
                "period": overview["period"],
                "metrics": {
                    "spend": item["spend"],
                    "net_revenue": item["net_revenue"],
                    "contribution_profit": profit,
                    "roas": item["roas"],
                    "roi": item.get("roi"),
                    "order_count": item["order_count"],
                },
                "formula_version": overview["formula_version"],
                "data_quality": item["data_quality"],
            },
            ensure_ascii=False,
            sort_keys=True,
        )
        if record.id is None:
            db.add(record)
            created += 1
        else:
            updated += 1

    expired = 0
    for record in existing_rows:
        if record.status == "pending" and record.dedupe_key not in active_keys:
            record.status = "expired"
            expired += 1
    await db.flush()
    return {"created": created, "updated": updated, "expired": expired}
