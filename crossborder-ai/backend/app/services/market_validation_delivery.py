"""验证实验的投放草稿、预算占用和平台消耗汇总。"""

from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.ad_launch import AdLaunchDraft
from app.models.marketing_profit import MarketingAdMetricDailyFact
from app.models.market_validation import MarketValidationExperiment
from app.models.validation_evidence import ValidationLandingPage


class ValidationDeliveryError(ValueError):
    """验证投放约束不满足时返回的业务错误。"""


INACTIVE_DRAFT_STATUSES = {"cancelled", "removed"}


def _decimal(value) -> Decimal:
    """把数据库金额转换为 Decimal，避免浮点预算误差。"""

    return Decimal(str(value or 0))


def _draft_total(draft: AdLaunchDraft) -> Decimal:
    """按日预算和投放天数计算草稿已承诺总预算。"""

    return _decimal(draft.daily_budget) * int(draft.duration_days or 0)


async def _delivery_records(
    db: AsyncSession,
    experiment: MarketValidationExperiment,
) -> tuple[list[AdLaunchDraft], list[MarketingAdMetricDailyFact], ValidationLandingPage | None]:
    """读取实验关联草稿、平台事实和公开验证页。"""

    drafts: list[AdLaunchDraft] = []
    facts: list[MarketingAdMetricDailyFact] = []
    if experiment.campaign_id is not None:
        drafts = list(
            (
                await db.execute(
                    select(AdLaunchDraft)
                    .where(
                        AdLaunchDraft.workspace_id == experiment.workspace_id,
                        AdLaunchDraft.marketing_campaign_id
                        == experiment.campaign_id,
                    )
                    .order_by(
                        AdLaunchDraft.created_at.desc(),
                        AdLaunchDraft.id.desc(),
                    )
                )
            ).scalars().all()
        )
        facts = list(
            (
                await db.execute(
                    select(MarketingAdMetricDailyFact).where(
                        MarketingAdMetricDailyFact.workspace_id
                        == experiment.workspace_id,
                        MarketingAdMetricDailyFact.marketing_campaign_id
                        == experiment.campaign_id,
                    )
                )
            ).scalars().all()
        )
    page = (
        await db.execute(
            select(ValidationLandingPage).where(
                ValidationLandingPage.experiment_id == experiment.id
            )
        )
    ).scalar_one_or_none()
    return drafts, facts, page


async def summarize_validation_delivery(
    db: AsyncSession,
    experiment: MarketValidationExperiment,
) -> dict:
    """汇总关联草稿、已承诺预算、实际平台消耗和验证页状态。"""

    drafts, facts, page = await _delivery_records(db, experiment)
    budget_currency = experiment.test_budget_currency.upper()
    committed = sum(
        (
            _draft_total(draft)
            for draft in drafts
            if draft.status not in INACTIVE_DRAFT_STATUSES
        ),
        Decimal("0"),
    )
    matched_facts = [
        fact
        for fact in facts
        if str(fact.currency or "").upper() == budget_currency
    ]
    provider_spend = sum(
        (_decimal(fact.spend) for fact in matched_facts),
        Decimal("0"),
    )
    reserved_or_spent = max(committed, provider_spend)
    remaining = max(Decimal("0"), _decimal(experiment.test_budget) - reserved_or_spent)
    draft_items = [
        {
            "id": str(draft.id),
            "channel": draft.channel,
            "status": draft.status,
            "provider_status": draft.provider_status,
            "provider_version": int(draft.provider_version or 1),
            "daily_budget": float(_decimal(draft.daily_budget)),
            "duration_days": int(draft.duration_days or 0),
            "total_budget": float(_draft_total(draft)),
            "currency": draft.currency,
            "external_campaign_id": draft.external_campaign_id,
            "status_synced_at": (
                draft.status_synced_at.isoformat()
                if draft.status_synced_at
                else None
            ),
            "error": draft.error,
        }
        for draft in drafts
    ]
    return {
        "experiment_id": str(experiment.id),
        "campaign_id": (
            str(experiment.campaign_id) if experiment.campaign_id else None
        ),
        "budget_currency": budget_currency,
        "test_budget": float(_decimal(experiment.test_budget)),
        "linked_draft_count": len(drafts),
        "active_draft_count": sum(
            1 for draft in drafts if draft.status == "active"
        ),
        "paused_ready_count": sum(
            1 for draft in drafts if draft.status == "paused_ready"
        ),
        "committed_budget": float(committed),
        "provider_spend": float(provider_spend),
        "impressions": sum(int(fact.impressions or 0) for fact in matched_facts),
        "clicks": sum(int(fact.clicks or 0) for fact in matched_facts),
        "remaining_budget": float(remaining),
        "mixed_currency": len(matched_facts) != len(facts),
        "landing_page_published": bool(
            page is not None and page.status == "published"
        ),
        "public_path": f"/v/{page.public_id}" if page else None,
        "drafts": draft_items,
    }


async def validate_validation_budget_proposal(
    db: AsyncSession,
    experiment: MarketValidationExperiment,
    *,
    proposed_total: Decimal,
    exclude_draft_id=None,
) -> dict:
    """校验新草稿或新预算不会突破实验总预算。"""

    drafts, facts, page = await _delivery_records(db, experiment)
    if experiment.status != "running":
        raise ValidationDeliveryError("验证实验当前不在运行状态")
    budget = _decimal(experiment.test_budget)
    proposed = _decimal(proposed_total)
    if proposed <= 0:
        raise ValidationDeliveryError("投放总预算必须大于 0")
    committed = sum(
        (
            _draft_total(draft)
            for draft in drafts
            if draft.status not in INACTIVE_DRAFT_STATUSES
            and draft.id != exclude_draft_id
        ),
        Decimal("0"),
    )
    committed_with_proposal = committed + proposed
    currency = experiment.test_budget_currency.upper()
    provider_spend = sum(
        (
            _decimal(fact.spend)
            for fact in facts
            if str(fact.currency or "").upper() == currency
        ),
        Decimal("0"),
    )
    if max(committed_with_proposal, provider_spend) > budget:
        remaining = max(
            Decimal("0"),
            budget - max(committed, provider_spend),
        )
        raise ValidationDeliveryError(
            f"投放预算超过验证实验剩余预算 {remaining:.2f} "
            f"{experiment.test_budget_currency}"
        )
    if page is None or page.status != "published":
        raise ValidationDeliveryError("请先发布验证页，再创建验证投放")
    return {
        "committed_budget": float(committed_with_proposal),
        "provider_spend": float(provider_spend),
        "remaining_budget": float(
            max(
                Decimal("0"),
                budget - max(committed_with_proposal, provider_spend),
            )
        ),
        "budget_currency": currency,
        "public_path": f"/v/{page.public_id}",
    }
