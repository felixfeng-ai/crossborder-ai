"""App 随身查看使用的出海验证与投放状态读取投影。"""

import json
import uuid
from uuid import UUID

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.action_run import ActionRun
from app.models.ad_launch import AdLaunchDraft
from app.models.market_validation import MarketValidationExperiment
from app.models.product import Product
from app.models.validation_evidence import (
    ValidationDecisionSnapshot,
    ValidationEvidenceEvent,
    ValidationLandingPage,
)
from app.services.market_validation_delivery import summarize_validation_delivery
from app.services.market_validation_evidence import (
    build_validation_decision,
    serialize_decision_snapshot,
    serialize_evidence_event,
    serialize_landing_page,
    summarize_validation_evidence,
)


class MobileOutboundNotFound(LookupError):
    """当前工作区不存在该出海对象。"""


def _parse_uuid(value: str, message: str) -> uuid.UUID:
    """解析路径里的 UUID，非法值统一映射为不存在。"""

    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError, AttributeError) as exc:
        raise MobileOutboundNotFound(message) from exc


def _validation_summary(
    record: MarketValidationExperiment,
    page: ValidationLandingPage | None,
    decision: ValidationDecisionSnapshot | None,
) -> dict:
    """输出列表使用的轻量验证摘要。"""

    return {
        "id": str(record.id),
        "product_name": record.product_name,
        "product_type": record.product_type,
        "market": record.market,
        "language": record.language,
        "status": record.status,
        "hypothesis": record.hypothesis,
        "evidence_target": record.evidence_target,
        "test_budget": float(record.test_budget),
        "test_budget_currency": record.test_budget_currency,
        "landing_page_status": page.status if page else None,
        "latest_decision": decision.decision if decision else None,
        "latest_decision_rationale": decision.rationale if decision else None,
        "updated_at": record.updated_at.isoformat(),
    }


async def _workspace_experiment(
    db: AsyncSession,
    workspace_id: UUID,
    experiment_id: str,
    *,
    for_update: bool = False,
) -> MarketValidationExperiment:
    """在当前工作区读取实验，不向 App 暴露其他工作区对象。"""

    parsed_id = _parse_uuid(experiment_id, "验证实验不存在")
    query = select(MarketValidationExperiment).where(
        MarketValidationExperiment.id == parsed_id,
        MarketValidationExperiment.workspace_id == workspace_id,
    )
    if for_update:
        query = query.with_for_update()
    record = (await db.execute(query)).scalar_one_or_none()
    if record is None:
        raise MobileOutboundNotFound("验证实验不存在")
    return record


async def _experiment_evidence(
    db: AsyncSession,
    experiment_id: UUID,
) -> list[ValidationEvidenceEvent]:
    """按时间倒序读取证据事件，供摘要和最近记录共用。"""

    return list(
        (
            await db.execute(
                select(ValidationEvidenceEvent)
                .where(ValidationEvidenceEvent.experiment_id == experiment_id)
                .order_by(
                    desc(ValidationEvidenceEvent.occurred_at),
                    desc(ValidationEvidenceEvent.created_at),
                )
            )
        ).scalars().all()
    )


async def _latest_decision(
    db: AsyncSession,
    experiment_id: UUID,
) -> ValidationDecisionSnapshot | None:
    """读取最近一次不可变决策快照。"""

    return (
        await db.execute(
            select(ValidationDecisionSnapshot)
            .where(ValidationDecisionSnapshot.experiment_id == experiment_id)
            .order_by(
                desc(ValidationDecisionSnapshot.created_at),
                desc(ValidationDecisionSnapshot.id),
            )
            .limit(1)
        )
    ).scalar_one_or_none()


async def list_workspace_validations(
    db: AsyncSession,
    workspace_id: UUID,
) -> dict:
    """返回当前工作区最近 50 个验证实验的移动摘要。"""

    records = list(
        (
            await db.execute(
                select(MarketValidationExperiment)
                .where(MarketValidationExperiment.workspace_id == workspace_id)
                .order_by(
                    desc(MarketValidationExperiment.updated_at),
                    desc(MarketValidationExperiment.id),
                )
                .limit(50)
            )
        ).scalars().all()
    )
    ids = [record.id for record in records]
    pages_by_experiment: dict[UUID, ValidationLandingPage] = {}
    decisions_by_experiment: dict[UUID, ValidationDecisionSnapshot] = {}
    if ids:
        pages = (
            await db.execute(
                select(ValidationLandingPage).where(
                    ValidationLandingPage.experiment_id.in_(ids)
                )
            )
        ).scalars().all()
        pages_by_experiment = {page.experiment_id: page for page in pages}
        decisions = (
            await db.execute(
                select(ValidationDecisionSnapshot)
                .where(ValidationDecisionSnapshot.experiment_id.in_(ids))
                .order_by(
                    desc(ValidationDecisionSnapshot.created_at),
                    desc(ValidationDecisionSnapshot.id),
                )
            )
        ).scalars().all()
        for decision in decisions:
            decisions_by_experiment.setdefault(decision.experiment_id, decision)

    return {
        "total": len(records),
        "items": [
            _validation_summary(
                record,
                pages_by_experiment.get(record.id),
                decisions_by_experiment.get(record.id),
            )
            for record in records
        ],
    }


async def get_workspace_validation(
    db: AsyncSession,
    workspace_id: UUID,
    experiment_id: str,
) -> dict:
    """返回验证详情、证据、投放摘要和最近五条证据。"""

    record = await _workspace_experiment(db, workspace_id, experiment_id)
    page = (
        await db.execute(
            select(ValidationLandingPage).where(
                ValidationLandingPage.experiment_id == record.id
            )
        )
    ).scalar_one_or_none()
    events = await _experiment_evidence(db, record.id)
    decision = await _latest_decision(db, record.id)
    delivery = await summarize_validation_delivery(db, record)
    evidence_summary = summarize_validation_evidence(record, events, delivery)
    product_image_url: str | None = None
    if record.product_id:
        product = await db.get(Product, record.product_id)
        product_image_url = product.main_image_url if product else None

    payload = _validation_summary(record, page, decision)
    payload.update(
        {
            "price_amount": float(record.price_amount),
            "price_currency": record.price_currency,
            "target_customer": record.target_customer,
            "primary_channel": record.primary_channel,
            "plan": json.loads(record.plan_json or "{}"),
            "result": json.loads(record.result_json or "{}"),
            "product_image_url": product_image_url,
            "landing_page": serialize_landing_page(page) if page else None,
            "delivery": delivery,
            "evidence_summary": evidence_summary,
            "latest_decision": (
                serialize_decision_snapshot(decision) if decision else None
            ),
            "recent_evidence": [
                {
                    key: value
                    for key, value in serialize_evidence_event(event).items()
                    if key not in {"proof_url", "note"}
                }
                for event in events[:5]
            ],
        }
    )
    return payload


async def generate_workspace_validation_decision(
    db: AsyncSession,
    workspace_id: UUID,
    experiment_id: str,
    *,
    actor_user_id: UUID,
) -> tuple[dict, bool]:
    """按当前证据生成决策快照；证据和结果未变化时复用最近快照。"""

    record = await _workspace_experiment(
        db,
        workspace_id,
        experiment_id,
        for_update=True,
    )
    events = await _experiment_evidence(db, record.id)
    delivery = await summarize_validation_delivery(db, record)
    summary = summarize_validation_evidence(record, events, delivery)
    decision_payload = build_validation_decision(record, summary)
    summary_json = json.dumps(summary, ensure_ascii=False, sort_keys=True)
    latest = await _latest_decision(db, record.id)
    if (
        latest is not None
        and latest.summary_json == summary_json
        and latest.decision == decision_payload["decision"]
        and latest.rules_version == decision_payload["rules_version"]
    ):
        return serialize_decision_snapshot(latest), False

    snapshot = ValidationDecisionSnapshot(
        workspace_id=workspace_id,
        experiment_id=record.id,
        created_by_user_id=actor_user_id,
        decision=decision_payload["decision"],
        rationale=decision_payload["rationale"],
        summary_json=summary_json,
        rules_version=decision_payload["rules_version"],
    )
    db.add(snapshot)
    record.result_json = json.dumps(
        decision_payload,
        ensure_ascii=False,
        sort_keys=True,
    )
    if decision_payload["decision"] == "continue":
        record.status = "completed"
    elif decision_payload["decision"] == "stop":
        record.status = "stopped"
    await db.flush()
    return serialize_decision_snapshot(snapshot), True


async def list_workspace_ad_launch_drafts(
    db: AsyncSession,
    workspace_id: UUID,
) -> dict:
    """返回 App 只读投放状态和可进入确认的真实工作项。"""

    drafts = list(
        (
            await db.execute(
                select(AdLaunchDraft)
                .where(AdLaunchDraft.workspace_id == workspace_id)
                .order_by(
                    desc(AdLaunchDraft.updated_at),
                    desc(AdLaunchDraft.id),
                )
                .limit(50)
            )
        ).scalars().all()
    )
    draft_ids = [str(draft.id) for draft in drafts]
    campaign_ids = {
        draft.marketing_campaign_id
        for draft in drafts
        if draft.marketing_campaign_id is not None
    }
    experiment_by_campaign: dict[UUID, MarketValidationExperiment] = {}
    if campaign_ids:
        experiments = (
            await db.execute(
                select(MarketValidationExperiment).where(
                    MarketValidationExperiment.workspace_id == workspace_id,
                    MarketValidationExperiment.campaign_id.in_(campaign_ids),
                )
            )
        ).scalars().all()
        experiment_by_campaign = {
            experiment.campaign_id: experiment
            for experiment in experiments
            if experiment.campaign_id is not None
        }

    latest_run_by_draft: dict[str, ActionRun] = {}
    if draft_ids:
        runs = (
            await db.execute(
                select(ActionRun)
                .where(
                    ActionRun.workspace_id == workspace_id,
                    ActionRun.target_id.in_(draft_ids),
                    ActionRun.action_id.in_(
                        {
                            "ads.campaign.resume",
                            "ads.campaign.pause",
                            "ads.campaign.budget.update",
                        }
                    ),
                )
                .order_by(desc(ActionRun.created_at), desc(ActionRun.id))
            )
        ).scalars().all()
        for run in runs:
            latest_run_by_draft.setdefault(run.target_id, run)

    items = []
    for draft in drafts:
        latest_run = latest_run_by_draft.get(str(draft.id))
        linked = (
            experiment_by_campaign.get(draft.marketing_campaign_id)
            if draft.marketing_campaign_id
            else None
        )
        pending = latest_run is not None and latest_run.status in {
            "planned",
            "awaiting_confirmation",
        }
        items.append(
            {
                "id": str(draft.id),
                "title": draft.title,
                "channel": draft.channel,
                "status": draft.status,
                "provider_status": draft.provider_status,
                "market": draft.market,
                "language": draft.language,
                "daily_budget": float(draft.daily_budget),
                "total_budget": float(
                    draft.daily_budget * int(draft.duration_days or 0)
                ),
                "currency": draft.currency,
                "duration_days": int(draft.duration_days or 0),
                "validation_experiment_id": (
                    str(linked.id) if linked is not None else None
                ),
                "validation_product_name": (
                    linked.product_name if linked is not None else None
                ),
                "validation_status": (
                    linked.status if linked is not None else None
                ),
                "latest_action_status": (
                    latest_run.status if latest_run is not None else None
                ),
                "pending_work_item_id": (
                    str(latest_run.work_item_id) if pending else None
                ),
                "can_pause": bool(
                    draft.channel == "youtube"
                    and (
                        draft.status == "active"
                        or draft.provider_status == "ENABLED"
                    )
                ),
                "status_synced_at": (
                    draft.status_synced_at.isoformat()
                    if draft.status_synced_at
                    else None
                ),
                "error": draft.error,
                "updated_at": draft.updated_at.isoformat(),
            }
        )
    return {"total": len(items), "items": items}
