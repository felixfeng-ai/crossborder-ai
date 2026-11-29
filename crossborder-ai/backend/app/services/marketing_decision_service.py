"""基于统一营销事实生成可确认的经营决策。"""

import json
from collections import defaultdict
from datetime import date

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.marketing_analytics import (
    MarketingDecisionRecommendation,
    MarketingPerformanceDailyFact,
    MarketingReportingSettings,
)
from app.models.marketing_campaign import MarketingCampaign
from app.models.user import User
from app.services.marketing_metrics_service import aggregate_metrics
from app.services.workspace_scope import workspace_access_filter


ACTION_TEXT = {
    "scale": "在预算上限内逐步放量，并保留当前创意继续验证。",
    "pause": "暂停或明显降低花费，先检查受众、素材和落地页。",
    "optimize_creative": "保留有效受众，重写钩子或替换低效素材后重测。",
    "collect_more_data": "继续积累样本，不根据当前数据做缩减或放量。",
    "continue": "保持当前设置，并等待下一轮稳定样本。",
}


def _decision_for_metrics(
    metrics: dict,
    settings: MarketingReportingSettings,
) -> tuple[str, str, str, str]:
    """按确定性规则返回决策类型、严重度、置信度和原因。"""

    if (
        metrics["impressions"] < settings.minimum_sample_impressions
        or metrics["clicks"] < settings.minimum_sample_clicks
    ):
        return (
            "collect_more_data",
            "info",
            "low",
            "曝光或点击样本不足，暂不能判断放量或暂停。",
        )
    if metrics["spend"] > 0 and metrics["roas"] < settings.default_roas_floor:
        return (
            "pause",
            "danger",
            "high",
            f"ROAS {metrics['roas']} 低于止损线 {settings.default_roas_floor}。",
        )
    if metrics["spend"] > 0 and metrics["roas"] >= max(2.5, settings.default_roas_floor * 1.5):
        return (
            "scale",
            "opportunity",
            "high",
            f"ROAS {metrics['roas']} 高于放量参考线，并已有 {metrics['orders']} 个订单。",
        )
    if metrics["clicks"] >= 100 and metrics["cvr"] < 1:
        return (
            "optimize_creative",
            "warning",
            "medium",
            f"点击量已达到 {metrics['clicks']}，但 CVR 仅 {metrics['cvr']}%。",
        )
    return (
        "continue",
        "info",
        "medium",
        "当前指标未触发止损或放量门槛，保持观察。",
    )


async def generate_marketing_decisions(
    db: AsyncSession,
    *,
    current_user: User,
    context: WorkspaceContext,
    settings: MarketingReportingSettings,
) -> dict:
    """按营销活动聚合事实，更新待处理决策并保留已确认历史。"""

    facts = (
        await db.execute(
            select(MarketingPerformanceDailyFact).where(
                workspace_access_filter(MarketingPerformanceDailyFact, context),
                MarketingPerformanceDailyFact.marketing_campaign_id.is_not(None),
            )
        )
    ).scalars().all()
    grouped: dict[str, list[MarketingPerformanceDailyFact]] = defaultdict(list)
    for fact in facts:
        grouped[str(fact.marketing_campaign_id)].append(fact)

    campaigns = {}
    if grouped:
        rows = (
            await db.execute(
                select(MarketingCampaign).where(
                    MarketingCampaign.id.in_(
                        [item.marketing_campaign_id for item in facts]
                    ),
                    workspace_access_filter(MarketingCampaign, context),
                )
            )
        ).scalars().all()
        campaigns = {str(item.id): item for item in rows}

    existing_rows = (
        await db.execute(
            select(MarketingDecisionRecommendation).where(
                MarketingDecisionRecommendation.workspace_id == context.workspace.id,
                MarketingDecisionRecommendation.entity_type == "campaign",
            )
        )
    ).scalars().all()
    existing_by_key = {item.dedupe_key: item for item in existing_rows}
    active_keys = set()
    created = 0
    updated = 0

    for campaign_id, campaign_facts in grouped.items():
        metrics = aggregate_metrics(campaign_facts)
        decision_type, severity, confidence, reason = _decision_for_metrics(
            metrics, settings
        )
        campaign = campaigns.get(campaign_id)
        title = campaign.title if campaign else "未命名营销活动"
        dedupe_key = f"campaign:{campaign_id}:{decision_type}"
        active_keys.add(dedupe_key)
        existing = existing_by_key.get(dedupe_key)
        if existing and existing.status != "pending":
            continue
        record = existing or MarketingDecisionRecommendation(
            user_id=current_user.id,
            workspace_id=context.workspace.id,
            dedupe_key=dedupe_key,
            entity_type="campaign",
            entity_id=campaign_id,
            marketing_campaign_id=campaign_facts[0].marketing_campaign_id,
            decision_type=decision_type,
            severity=severity,
            confidence=confidence,
            status="pending",
            title=title,
            reason=reason,
            recommended_action=ACTION_TEXT[decision_type],
            evidence_json="{}",
        )
        record.title = title
        record.reason = reason
        record.recommended_action = ACTION_TEXT[decision_type]
        record.evidence_json = json.dumps(
            {
                "metrics": metrics,
                "sample_gate": {
                    "minimum_impressions": settings.minimum_sample_impressions,
                    "minimum_clicks": settings.minimum_sample_clicks,
                },
                "roas_floor": settings.default_roas_floor,
                "generated_for_date": date.today().isoformat(),
            },
            ensure_ascii=False,
            sort_keys=True,
        )
        if existing is None:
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
    return {
        "decisions_created": created,
        "decisions_updated": updated,
        "decisions_expired": expired,
    }


def serialize_decision(record: MarketingDecisionRecommendation) -> dict:
    """输出决策证据和处理状态。"""

    return {
        "id": str(record.id),
        "entity_type": record.entity_type,
        "entity_id": record.entity_id,
        "marketing_campaign_id": (
            str(record.marketing_campaign_id)
            if record.marketing_campaign_id
            else None
        ),
        "decision_type": record.decision_type,
        "severity": record.severity,
        "confidence": record.confidence,
        "status": record.status,
        "title": record.title,
        "reason": record.reason,
        "recommended_action": record.recommended_action,
        "evidence": json.loads(record.evidence_json or "{}"),
        "confirmed_at": record.confirmed_at.isoformat() if record.confirmed_at else None,
        "created_at": record.created_at.isoformat(),
        "updated_at": record.updated_at.isoformat(),
    }

