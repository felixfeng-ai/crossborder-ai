"""出海验证证据归档、摘要和决策规则。"""

from collections import Counter
from collections.abc import Iterable
from decimal import Decimal
import json
from typing import Any

from app.models.market_validation import MarketValidationExperiment
from app.models.validation_evidence import (
    ValidationDecisionSnapshot,
    ValidationEvidenceEvent,
    ValidationLandingPage,
)


RULES_VERSION = "validation-v1"

# 平台可自动记录到 E2；E3/E4 必须通过工作区人工补录并附凭证。
EVENT_LEVELS = {
    "page_view": "E0",
    "cta_click": "E1",
    "lead": "E2",
    "consultation_request": "E3",
    "sample_request": "E3",
    "trial_activation": "E3",
    "refundable_reservation": "E3",
    "preorder": "E3",
    "purchase": "E4",
}

# 每个实验目标对应允许计数的事件和最低合格样本数。
TARGET_REQUIREMENTS: dict[str, tuple[str, set[str], int]] = {
    "interest": ("E2", {"lead"}, 1),
    "lead": ("E2", {"lead"}, 3),
    "refundable_reservation": ("E3", {"refundable_reservation"}, 1),
    "sample_request": ("E3", {"sample_request"}, 1),
    "trial_activation": ("E3", {"trial_activation"}, 1),
    "consultation": ("E3", {"consultation_request"}, 1),
    "preorder": ("E3", {"preorder"}, 1),
    "purchase": ("E4", {"purchase"}, 1),
}

QUALIFIED_STATUSES = {"recorded", "documented"}
LEVEL_ORDER = ["E0", "E1", "E2", "E3", "E4"]


def _money(value: Decimal | None) -> float:
    """把 Decimal 金额转为稳定的接口浮点数。"""

    return float(value) if value is not None else 0.0


def _json_object(raw: str | None) -> dict[str, Any]:
    """安全解析历史 JSON，解析失败时返回空对象。"""

    try:
        value = json.loads(raw or "{}")
    except (TypeError, json.JSONDecodeError):
        return {}
    return value if isinstance(value, dict) else {}


def serialize_landing_page(page: ValidationLandingPage) -> dict[str, Any]:
    """输出工作区和公开页共用的验证页结构。"""

    content = _json_object(page.content_json)
    hero_image_url = content.get("hero_image_url")
    if not isinstance(hero_image_url, str) or not hero_image_url.strip():
        hero_image_url = None
    return {
        "id": str(page.id),
        "experiment_id": str(page.experiment_id),
        "public_id": page.public_id,
        "public_path": f"/v/{page.public_id}",
        "title": page.title,
        "headline": page.headline,
        "description": page.description,
        "cta_label": page.cta_label,
        "cta_type": page.cta_type,
        "privacy_note": page.privacy_note,
        "hero_image_url": hero_image_url,
        "content": content,
        "status": page.status,
        "published_at": (
            page.published_at.isoformat() if page.published_at else None
        ),
        "created_at": page.created_at.isoformat(),
        "updated_at": page.updated_at.isoformat(),
    }


def serialize_evidence_event(event: ValidationEvidenceEvent) -> dict[str, Any]:
    """输出证据事件，绝不返回加密联系方式。"""

    metadata = _json_object(event.metadata_json)
    return {
        "id": str(event.id),
        "event_type": event.event_type,
        "level": EVENT_LEVELS.get(event.event_type, "E0"),
        "source": event.source,
        "occurred_at": event.occurred_at.isoformat(),
        "value_amount": _money(event.value_amount),
        "currency": event.currency,
        "cost_amount": _money(event.cost_amount),
        "cost_currency": event.cost_currency,
        "verification_status": event.verification_status,
        "proof_url": event.proof_url,
        "note": event.note,
        "cost_kind": metadata.get("cost_kind", "ad_spend"),
        "has_contact": bool(event.contact_encrypted),
        "has_click_id": bool(event.click_id),
        "created_at": event.created_at.isoformat(),
    }


def serialize_decision_snapshot(
    snapshot: ValidationDecisionSnapshot,
) -> dict[str, Any]:
    """输出不可变决策快照。"""

    return {
        "id": str(snapshot.id),
        "experiment_id": str(snapshot.experiment_id),
        "decision": snapshot.decision,
        "rationale": snapshot.rationale,
        "summary": _json_object(snapshot.summary_json),
        "rules_version": snapshot.rules_version,
        "created_at": snapshot.created_at.isoformat(),
    }


def summarize_validation_evidence(
    experiment: MarketValidationExperiment,
    events: Iterable[ValidationEvidenceEvent],
    delivery: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """把证据事件聚合为前端和决策引擎共用的确定性格局。"""

    event_list = list(events)
    target_level, target_types, required_count = TARGET_REQUIREMENTS.get(
        experiment.evidence_target,
        ("E2", {"lead"}, 1),
    )
    by_type = Counter(event.event_type for event in event_list)
    by_level = {level: 0 for level in LEVEL_ORDER}
    by_status = Counter(event.verification_status for event in event_list)
    qualified_events: list[ValidationEvidenceEvent] = []
    manual_ad_spend = Decimal("0")
    manual_other_cost = Decimal("0")

    for event in event_list:
        level = EVENT_LEVELS.get(event.event_type, "E0")
        by_level[level] += 1
        if event.verification_status in QUALIFIED_STATUSES:
            qualified_events.append(event)
        if (
            event.cost_amount is not None
            and (event.cost_currency or "").upper()
            == experiment.test_budget_currency.upper()
        ):
            metadata = _json_object(event.metadata_json)
            if metadata.get("cost_kind") == "other":
                manual_other_cost += event.cost_amount
            else:
                manual_ad_spend += event.cost_amount

    target_count = sum(
        1
        for event in qualified_events
        if event.event_type in target_types
    )
    highest_level = "none"
    for level in reversed(LEVEL_ORDER):
        if any(
            EVENT_LEVELS.get(event.event_type) == level
            for event in qualified_events
        ):
            highest_level = level
            break

    budget_limit = experiment.test_budget
    provider_spend = Decimal(
        str((delivery or {}).get("provider_spend") or 0)
    )
    budget_spent = (
        provider_spend + manual_other_cost
        if provider_spend > 0
        else manual_ad_spend + manual_other_cost
    )
    remaining = budget_limit - budget_spent
    available_budget = (
        Decimal(str(delivery.get("remaining_budget") or 0))
        if delivery is not None
        else max(Decimal("0"), remaining)
    )
    return {
        "total_events": len(event_list),
        "qualified_events": len(qualified_events),
        "unverified_events": by_status.get("unverified", 0),
        "by_type": dict(sorted(by_type.items())),
        "by_level": by_level,
        "by_status": dict(sorted(by_status.items())),
        "highest_level": highest_level,
        "target_level": target_level,
        "target_met": target_count >= required_count,
        "target_count": target_count,
        "required_count": required_count,
        "budget_limit": _money(budget_limit),
        "budget_spent": _money(budget_spent),
        "manual_ad_spend": _money(manual_ad_spend),
        "manual_other_cost": _money(manual_other_cost),
        "provider_spend": _money(provider_spend),
        "committed_budget": _money(
            Decimal(str((delivery or {}).get("committed_budget") or 0))
        ),
        "available_budget": _money(max(Decimal("0"), available_budget)),
        "budget_remaining": _money(max(Decimal("0"), remaining)),
        "budget_currency": experiment.test_budget_currency,
        "exhausted": budget_spent >= budget_limit,
        "rules_version": RULES_VERSION,
    }


def build_validation_decision(
    experiment: MarketValidationExperiment,
    summary: dict[str, Any],
) -> dict[str, Any]:
    """根据目标证据和预算规则给出不夸大的下一步建议。"""

    if summary["target_met"]:
        decision = "continue"
        rationale = (
            f"已形成 {summary['target_count']} 条符合目标证据的记录，"
            f"达到 {summary['target_level']} 门槛，可以进入下一阶段投入。"
        )
    elif summary["exhausted"]:
        decision = "stop"
        rationale = (
            f"测试预算已使用 {summary['budget_spent']:.2f} "
            f"{summary['budget_currency']}，仍未达到目标证据门槛，建议停止当前实验。"
        )
    elif summary["by_level"].get("E1", 0) or summary["by_level"].get("E2", 0):
        decision = "adjust"
        rationale = (
            "已经出现点击或留资等初步兴趣，但尚未形成目标证据，"
            "建议调整卖点、目标客户或承接动作后继续验证。"
        )
    else:
        decision = "insufficient_data"
        rationale = (
            "当前证据不足，尚无足够数据判断是否值得继续投入。"
            "请先发布验证页并回收目标证据。"
        )
    return {
        "decision": decision,
        "rationale": rationale,
        "summary": summary,
        "rules_version": RULES_VERSION,
    }
