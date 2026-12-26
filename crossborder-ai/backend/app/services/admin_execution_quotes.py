"""管理员报价审计与异常对账查询。

报价是用户确认时的价格快照，积分流水才是实际结算事实。本模块把
execution_quotes、任务表与 credit_transactions 按 quote_id 聚合，帮助运营
定位“报价已确认但未执行”“任务终态与扣款不一致”等问题。
"""

from __future__ import annotations

import json
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import desc, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.action_run import ActionRun
from app.models.agent_task import AgentTask
from app.models.batch_job import BatchJob
from app.models.credit_transaction import CreditTransaction
from app.models.execution_quote import ExecutionQuote
from app.models.image_generation_task import ImageGenerationTask
from app.models.marketing_video import MarketingVideoProject
from app.models.user import User
from app.models.video_generation_task import VideoGenerationTask
from app.services.admin_audit import record_admin_action
from app.services.credit_service import add_credits
from app.services.execution_quote_service import serialize_execution_quote


ANOMALY_LABELS = {
    "consumed_without_reference": "已消费但无任务引用",
    "confirmed_not_consumed": "确认后未消费且已过期",
    "charge_exceeds_quote": "实际扣除超过报价",
    "settlement_mismatch": "结算金额与报价不一致",
    "failed_without_refund": "失败后未足额退还",
    "refund_exceeds_charge": "退款超过实际扣除",
}

_REFERENCE_MODELS = {
    "image_generation_task": ImageGenerationTask,
    "video_generation_task": VideoGenerationTask,
    "marketing_video_project": MarketingVideoProject,
    "agent_task": AgentTask,
    "batch_job_batch": BatchJob,
    "action_run": ActionRun,
}

_SUCCESS_STATUSES = {"succeeded", "completed", "processed", "executed"}
_FAILED_STATUSES = {"failed", "canceled", "cancelled"}
_UNLINKED_CHARGE_FEATURES = frozenset(
    {
        "ai_image",
        "ai_video",
        "marketing_video",
        "batch_listing",
        "agent_run",
        "agent_workflow",
    }
)
_UNLINKED_REFUND_FEATURE = "quote_unlinked_refund"
_SENSITIVE_KEY_PARTS = (
    "token",
    "secret",
    "password",
    "authorization",
    "cookie",
    "api_key",
    "apikey",
)


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _load_json(raw: str | None) -> dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
    except (TypeError, json.JSONDecodeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def _parse_uuid(raw: str | None) -> UUID | None:
    try:
        return UUID(str(raw))
    except (TypeError, ValueError):
        return None


def _redact(value: Any, *, key: str = "") -> Any:
    """管理员审计只展示必要上下文，密钥类字段与超长文本必须脱敏。"""

    normalized_key = key.lower()
    if any(part in normalized_key for part in _SENSITIVE_KEY_PARTS):
        return "[已脱敏]"
    if isinstance(value, dict):
        return {
            str(item_key): _redact(item_value, key=str(item_key))
            for item_key, item_value in value.items()
        }
    if isinstance(value, list):
        return [_redact(item, key=key) for item in value]
    if isinstance(value, str) and len(value) > 800:
        return f"{value[:800]}…"
    return value


def _status_summary(rows: list[Any]) -> str | None:
    statuses = [str(getattr(row, "status", "") or "unknown") for row in rows]
    if not statuses:
        return None
    if len(statuses) == 1:
        return statuses[0]
    return " / ".join(
        f"{status}×{statuses.count(status)}"
        for status in sorted(set(statuses))
    )


def _reference_payload(kind: str, row: Any) -> dict[str, Any]:
    """统一不同任务表的展示结构，详情页无需了解具体模型字段。"""

    payload: dict[str, Any] = {
        "type": kind,
        "id": str(getattr(row, "id", "")),
        "status": str(getattr(row, "status", "") or ""),
        "created_at": _iso(getattr(row, "created_at", None)),
        "finished_at": _iso(
            getattr(row, "finished_at", None)
            or getattr(row, "processed_at", None)
        ),
    }
    for field in (
        "credits_estimated",
        "credits_cost",
        "credits_charged",
        "credits_refunded",
    ):
        if hasattr(row, field):
            payload[field] = int(getattr(row, field) or 0)
    if isinstance(row, BatchJob):
        payload.update(
            {
                "title": row.title or row.source_filename or "",
                "error": row.error,
                "row_index": int(row.row_index or 0),
            }
        )
    elif isinstance(row, ActionRun):
        payload.update(
            {
                "action_id": row.action_id,
                "platform": row.platform,
                "target_id": row.target_id,
                "error_code": row.error_code,
            }
        )
    elif hasattr(row, "error"):
        payload["error"] = getattr(row, "error", None)
    return payload


async def _load_related_rows(
    db: AsyncSession,
    quotes: list[ExecutionQuote],
) -> dict[UUID, tuple[str | None, list[Any]]]:
    """批量读取报价关联任务，避免管理员列表产生 N+1 查询。"""

    quote_ids = [quote.id for quote in quotes]
    explicit_ids: dict[str, set[UUID]] = defaultdict(set)
    for quote in quotes:
        if quote.reference_type in _REFERENCE_MODELS:
            reference_id = _parse_uuid(quote.reference_id)
            if reference_id is not None:
                explicit_ids[quote.reference_type].add(reference_id)

    rows_by_type: dict[str, list[Any]] = {}
    lookup_by_type: dict[str, dict[UUID, Any]] = {}
    mapped_by_quote: dict[UUID, list[Any]] = defaultdict(list)
    for kind, model in _REFERENCE_MODELS.items():
        conditions = []
        if quote_ids:
            conditions.append(model.execution_quote_id.in_(quote_ids))
        if explicit_ids.get(kind):
            conditions.append(model.id.in_(explicit_ids[kind]))
        if not conditions:
            rows_by_type[kind] = []
            lookup_by_type[kind] = {}
            continue
        rows = (
            await db.execute(select(model).where(or_(*conditions)))
        ).scalars().all()
        rows_by_type[kind] = list(rows)
        lookup_by_type[kind] = {row.id: row for row in rows}
        for row in rows:
            linked_quote_id = getattr(row, "execution_quote_id", None)
            if linked_quote_id is not None:
                mapped_by_quote[linked_quote_id].append(row)

    related: dict[UUID, tuple[str | None, list[Any]]] = {}
    for quote in quotes:
        kind = quote.reference_type
        rows: list[Any] = []
        if kind in _REFERENCE_MODELS:
            rows = list(mapped_by_quote.get(quote.id, []))
            reference_id = _parse_uuid(quote.reference_id)
            if reference_id is not None:
                fallback = lookup_by_type[kind].get(reference_id)
                if fallback is not None and fallback not in rows:
                    rows.append(fallback)
        related[quote.id] = (kind, rows)
    return related


async def _load_ledger_rows(
    db: AsyncSession,
    quote_ids: list[UUID],
) -> dict[UUID, list[CreditTransaction]]:
    if not quote_ids:
        return {}
    rows = (
        await db.execute(
            select(CreditTransaction)
            .where(CreditTransaction.quote_id.in_(quote_ids))
            .order_by(CreditTransaction.created_at.asc())
        )
    ).scalars().all()
    grouped: dict[UUID, list[CreditTransaction]] = defaultdict(list)
    for row in rows:
        if row.quote_id is not None:
            grouped[row.quote_id].append(row)
    return grouped


async def _load_users(
    db: AsyncSession,
    quotes: list[ExecutionQuote],
) -> dict[UUID, User]:
    user_ids = {quote.user_id for quote in quotes}
    if not user_ids:
        return {}
    rows = (
        await db.execute(select(User).where(User.id.in_(user_ids)))
    ).scalars().all()
    return {row.id: row for row in rows}


def _ledger_totals(
    transactions: list[CreditTransaction],
) -> tuple[int, int, int]:
    deducted = sum(max(0, -int(item.delta or 0)) for item in transactions)
    refunded = sum(max(0, int(item.delta or 0)) for item in transactions)
    return deducted, refunded, deducted - refunded


def _add_anomaly(
    anomalies: list[dict[str, str]],
    *,
    code: str,
    message: str,
) -> None:
    if any(item["code"] == code and item["message"] == message for item in anomalies):
        return
    anomalies.append(
        {
            "code": code,
            "label": ANOMALY_LABELS[code],
            "message": message,
        }
    )


def _detect_anomalies(
    quote: ExecutionQuote,
    *,
    kind: str | None,
    references: list[Any],
    transactions: list[CreditTransaction],
    now: datetime,
) -> list[dict[str, str]]:
    """按终态与流水核对报价，只标记能给出明确原因的对账异常。"""

    anomalies: list[dict[str, str]] = []
    deducted, refunded, net_charged = _ledger_totals(transactions)
    expected = int(quote.total_credits or 0)

    if refunded > deducted:
        _add_anomaly(
            anomalies,
            code="refund_exceeds_charge",
            message=f"累计退款 {refunded} 积分，大于实际扣除 {deducted} 积分",
        )

    expires_at = _as_utc(quote.expires_at)
    if (
        quote.status == "confirmed"
        and expires_at is not None
        and expires_at <= now
    ):
        _add_anomaly(
            anomalies,
            code="confirmed_not_consumed",
            message="用户已确认报价，但有效期结束后仍未执行消费",
        )

    if quote.status != "consumed":
        return anomalies

    if not quote.reference_type or not quote.reference_id:
        _add_anomaly(
            anomalies,
            code="consumed_without_reference",
            message="报价已标记消费，但没有绑定具体任务或动作记录",
        )
        return anomalies
    if not references:
        _add_anomaly(
            anomalies,
            code="consumed_without_reference",
            message=f"报价引用的 {quote.reference_type} 记录不存在",
        )
        return anomalies

    if deducted > expected:
        _add_anomaly(
            anomalies,
            code="charge_exceeds_quote",
            message=f"实际扣除 {deducted} 积分，超过报价 {expected} 积分",
        )

    if kind == "batch_job_batch":
        processed = sum(
            1
            for row in references
            if str(getattr(row, "status", "")) == "processed"
        )
        failed = sum(
            1
            for row in references
            if str(getattr(row, "status", "")) == "failed"
        )
        pending = len(references) - processed - failed
        if pending == 0 and net_charged != processed:
            _add_anomaly(
                anomalies,
                code="settlement_mismatch",
                message=(
                    f"批量任务成功 {processed} 条，但净扣除 {net_charged} 积分"
                ),
            )
        if pending == 0 and processed == 0 and failed > 0 and net_charged > 0:
            _add_anomaly(
                anomalies,
                code="failed_without_refund",
                message=f"{failed} 条任务全部失败，但仍净扣除 {net_charged} 积分",
            )
        return anomalies

    statuses = {
        str(getattr(row, "status", "") or "")
        for row in references
    }
    terminal_success = bool(statuses) and statuses.issubset(_SUCCESS_STATUSES)
    terminal_failed = bool(statuses & _FAILED_STATUSES) and not bool(
        statuses
        - _SUCCESS_STATUSES
        - _FAILED_STATUSES
    )
    if terminal_success and expected > 0 and net_charged != expected:
        _add_anomaly(
            anomalies,
            code="settlement_mismatch",
            message=f"任务已完成，报价 {expected} 积分，实际净扣除 {net_charged} 积分",
        )
    if terminal_failed and expected > 0 and net_charged != 0:
        _add_anomaly(
            anomalies,
            code="failed_without_refund",
            message=(
                f"任务终态为失败或取消，报价 {expected} 积分，"
                f"当前仍净扣除 {net_charged} 积分"
            ),
        )
    return anomalies


def _serialize_item(
    quote: ExecutionQuote,
    *,
    user_email: str,
    kind: str | None,
    references: list[Any],
    transactions: list[CreditTransaction],
    now: datetime,
) -> dict[str, Any]:
    deducted, refunded, net_charged = _ledger_totals(transactions)
    anomalies = _detect_anomalies(
        quote,
        kind=kind,
        references=references,
        transactions=transactions,
        now=now,
    )
    return {
        "id": str(quote.id),
        "user_id": str(quote.user_id),
        "user_email": user_email,
        "workspace_id": str(quote.workspace_id),
        "capability": quote.capability,
        "target_id": quote.target_id,
        "status": quote.status,
        "charge_mode": quote.charge_mode,
        "refund_policy": quote.refund_policy,
        "total_credits": int(quote.total_credits or 0),
        "available_credits": int(quote.available_credits or 0),
        "sufficient_credits": bool(quote.sufficient_credits),
        "actual_deducted_credits": deducted,
        "refunded_credits": refunded,
        "net_charged_credits": net_charged,
        "reference_type": quote.reference_type,
        "reference_id": quote.reference_id,
        "target_status": _status_summary(references),
        "ledger_count": len(transactions),
        "anomalies": anomalies,
        "created_at": _iso(quote.created_at),
        "expires_at": _iso(quote.expires_at),
        "confirmed_at": _iso(quote.confirmed_at),
        "consumed_at": _iso(quote.consumed_at),
        "cancelled_at": _iso(quote.cancelled_at),
    }


def _summarize(items: list[dict[str, Any]]) -> dict[str, Any]:
    return {
        "total": len(items),
        "awaiting_confirmation": sum(
            1 for item in items if item["status"] == "awaiting_confirmation"
        ),
        "confirmed": sum(1 for item in items if item["status"] == "confirmed"),
        "consumed": sum(1 for item in items if item["status"] == "consumed"),
        "expired": sum(1 for item in items if item["status"] == "expired"),
        "cancelled": sum(1 for item in items if item["status"] == "cancelled"),
        "quoted_credits": sum(item["total_credits"] for item in items),
        "deducted_credits": sum(item["actual_deducted_credits"] for item in items),
        "refunded_credits": sum(item["refunded_credits"] for item in items),
        "net_credits": sum(item["net_charged_credits"] for item in items),
        "anomaly_quote_count": sum(1 for item in items if item["anomalies"]),
        "anomaly_finding_count": sum(len(item["anomalies"]) for item in items),
    }


async def _load_unlinked_deductions(
    db: AsyncSession,
    *,
    cutoff: datetime,
    user_id: str = "",
    limit: int = 100,
) -> tuple[list[dict[str, Any]], dict[str, int]]:
    """查询缺少 quote_id 的付费扣款及对应补偿流水。"""

    query = select(CreditTransaction).where(
        CreditTransaction.quote_id.is_(None),
        CreditTransaction.delta < 0,
        CreditTransaction.feature.in_(_UNLINKED_CHARGE_FEATURES),
        CreditTransaction.created_at >= cutoff,
    )
    normalized_user_id = str(user_id or "").strip()
    if normalized_user_id:
        target_user_id = _parse_uuid(normalized_user_id)
        if target_user_id is None:
            return [], {
                "count": 0,
                "deducted_credits": 0,
                "refunded_count": 0,
                "unrefunded_count": 0,
                "refunded_credits": 0,
            }
        query = query.where(CreditTransaction.user_id == target_user_id)
    rows = (
        await db.execute(
            query.order_by(desc(CreditTransaction.created_at)).limit(200)
        )
    ).scalars().all()
    if not rows:
        return [], {
            "count": 0,
            "deducted_credits": 0,
            "refunded_count": 0,
            "unrefunded_count": 0,
            "refunded_credits": 0,
        }

    row_ids = {str(row.id) for row in rows}
    refund_rows = (
        await db.execute(
            select(CreditTransaction)
            .where(
                CreditTransaction.feature == _UNLINKED_REFUND_FEATURE,
                CreditTransaction.reference_type == "credit_transaction",
                CreditTransaction.reference_id.in_(list(row_ids)),
                CreditTransaction.delta > 0,
            )
            .order_by(desc(CreditTransaction.created_at))
        )
    ).scalars().all()
    refund_by_original: dict[str, CreditTransaction] = {}
    for refund in refund_rows:
        if refund.reference_id and refund.reference_id not in refund_by_original:
            refund_by_original[refund.reference_id] = refund

    user_ids = {row.user_id for row in rows}
    users = (
        await db.execute(select(User).where(User.id.in_(user_ids)))
    ).scalars().all()
    user_by_id = {user.id: user for user in users}

    items: list[dict[str, Any]] = []
    for row in rows[:limit]:
        refund = refund_by_original.get(str(row.id))
        user = user_by_id.get(row.user_id)
        items.append(
            {
                "id": str(row.id),
                "user_id": str(row.user_id),
                "user_email": str(user.email) if user else "",
                "workspace_id": str(row.workspace_id) if row.workspace_id else None,
                "feature": row.feature,
                "reference_type": row.reference_type,
                "reference_id": row.reference_id,
                "deducted_credits": abs(int(row.delta or 0)),
                "balance_after": int(row.balance_after or 0),
                "description": row.description,
                "created_at": _iso(row.created_at),
                "refunded": refund is not None,
                "refunded_credits": (
                    int(refund.delta or 0) if refund is not None else 0
                ),
                "refund_transaction_id": str(refund.id) if refund else None,
                "refunded_at": _iso(refund.created_at) if refund else None,
            }
        )
    summary = {
        "count": len(rows),
        "deducted_credits": sum(abs(int(row.delta or 0)) for row in rows),
        "refunded_count": len(refund_by_original),
        "unrefunded_count": len(rows) - len(refund_by_original),
        "refunded_credits": sum(
            int(refund.delta or 0) for refund in refund_by_original.values()
        ),
    }
    return items, summary


def _unlinked_deduction_response(
    original: CreditTransaction,
    refund: CreditTransaction | None,
    *,
    already_refunded: bool,
) -> dict[str, Any]:
    return {
        "id": str(original.id),
        "transaction_id": str(original.id),
        "amount": abs(int(original.delta or 0)),
        "feature": original.feature,
        "refund_transaction_id": str(refund.id) if refund else None,
        "refunded": refund is not None,
        "already_refunded": already_refunded,
        "balance_after": int(refund.balance_after or 0) if refund else None,
    }


async def refund_unlinked_credit_deduction(
    db: AsyncSession,
    *,
    transaction_id: UUID,
    admin: User,
    note: str = "",
) -> dict[str, Any]:
    """对无报价历史扣款做一次性积分补偿，并写入管理员审计日志。"""

    original = (
        await db.execute(
            select(CreditTransaction)
            .where(CreditTransaction.id == transaction_id)
            .with_for_update()
        )
    ).scalar_one_or_none()
    if original is None:
        raise LookupError("积分扣款流水不存在")
    if (
        original.quote_id is not None
        or int(original.delta or 0) >= 0
        or original.feature not in _UNLINKED_CHARGE_FEATURES
    ):
        raise ValueError("仅支持补偿未关联执行报价的付费扣款")

    existing = (
        await db.execute(
            select(CreditTransaction).where(
                CreditTransaction.feature == _UNLINKED_REFUND_FEATURE,
                CreditTransaction.reference_type == "credit_transaction",
                CreditTransaction.reference_id == str(original.id),
                CreditTransaction.delta > 0,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        return _unlinked_deduction_response(
            original,
            existing,
            already_refunded=True,
        )

    user = await db.get(User, original.user_id)
    if user is None:
        raise ValueError("原始扣款用户不存在，无法补偿")
    amount = abs(int(original.delta or 0))
    clean_note = (note or "").strip()[:300]
    description = "历史无报价扣款补偿"
    if clean_note:
        description = f"{description}：{clean_note}"
    await add_credits(
        db,
        user,
        amount,
        feature=_UNLINKED_REFUND_FEATURE,
        reference_type="credit_transaction",
        reference_id=str(original.id),
        description=description,
    )
    refund = (
        await db.execute(
            select(CreditTransaction)
            .where(
                CreditTransaction.feature == _UNLINKED_REFUND_FEATURE,
                CreditTransaction.reference_type == "credit_transaction",
                CreditTransaction.reference_id == str(original.id),
                CreditTransaction.delta > 0,
            )
            .order_by(desc(CreditTransaction.created_at))
            .limit(1)
        )
    ).scalar_one()
    await record_admin_action(
        db,
        admin,
        action="execution_quote.unlinked_charge.refund",
        target_type="credit_transaction",
        target_id=str(original.id),
        changes={
            "credits": amount,
            "feature": original.feature,
            "refund_transaction_id": str(refund.id),
            "note": clean_note,
        },
    )
    await db.flush()
    return _unlinked_deduction_response(
        original,
        refund,
        already_refunded=False,
    )


async def build_execution_quote_audit(
    db: AsyncSession,
    *,
    days: int = 30,
    status: str = "",
    capability: str = "",
    anomaly: str = "",
    user_id: str = "",
    limit: int = 100,
) -> dict[str, Any]:
    """返回报价汇总、异常队列和筛选后的审计列表。"""

    safe_days = max(1, min(int(days or 30), 180))
    safe_limit = max(1, min(int(limit or 100), 200))
    now = _now()
    cutoff = now - timedelta(days=safe_days)
    quotes = (
        await db.execute(
            select(ExecutionQuote)
            .where(ExecutionQuote.created_at >= cutoff)
            .order_by(ExecutionQuote.created_at.desc())
            .limit(2000)
        )
    ).scalars().all()
    related = await _load_related_rows(db, list(quotes))
    ledger = await _load_ledger_rows(db, [quote.id for quote in quotes])
    users = await _load_users(db, list(quotes))
    unlinked_deductions, unlinked_summary = await _load_unlinked_deductions(
        db,
        cutoff=cutoff,
        user_id=user_id,
        limit=safe_limit,
    )

    all_items = [
        _serialize_item(
            quote,
            user_email=str(users.get(quote.user_id).email)
            if users.get(quote.user_id)
            else "",
            kind=related[quote.id][0],
            references=related[quote.id][1],
            transactions=ledger.get(quote.id, []),
            now=now,
        )
        for quote in quotes
    ]
    capabilities = sorted({item["capability"] for item in all_items})

    target_user = str(user_id or "").strip()
    base_items = [
        item
        for item in all_items
        if (not status or item["status"] == status)
        and (not capability or item["capability"] == capability)
        and (not target_user or item["user_id"] == target_user)
    ]
    filtered_items = base_items
    if anomaly:
        if anomaly == "any":
            filtered_items = [item for item in base_items if item["anomalies"]]
        else:
            filtered_items = [
                item
                for item in base_items
                if any(finding["code"] == anomaly for finding in item["anomalies"])
            ]

    return {
        "range_days": safe_days,
        "generated_at": now.isoformat(),
        "summary": _summarize(base_items),
        "anomaly_summary": {
            code: sum(
                1
                for item in base_items
                if any(finding["code"] == code for finding in item["anomalies"])
            )
            for code in ANOMALY_LABELS
        },
        "anomaly_labels": ANOMALY_LABELS,
        "capabilities": capabilities,
        "items": filtered_items[:safe_limit],
        "total_filtered": len(filtered_items),
        "unlinked_summary": unlinked_summary,
        "unlinked_deductions": unlinked_deductions,
    }


async def get_execution_quote_audit_detail(
    db: AsyncSession,
    *,
    quote_id: UUID,
) -> dict[str, Any] | None:
    """返回单笔报价的脱敏快照、任务引用和完整积分流水。"""

    quote = await db.get(ExecutionQuote, quote_id)
    if quote is None:
        return None
    related = await _load_related_rows(db, [quote])
    ledger = await _load_ledger_rows(db, [quote.id])
    users = await _load_users(db, [quote])
    user = users.get(quote.user_id)
    kind, references = related.get(quote.id, (quote.reference_type, []))
    transactions = ledger.get(quote.id, [])
    now = _now()
    item = _serialize_item(
        quote,
        user_email=str(user.email) if user else "",
        kind=kind,
        references=references,
        transactions=transactions,
        now=now,
    )
    snapshot = serialize_execution_quote(quote)
    snapshot["snapshot"] = _redact(_load_json(quote.snapshot_json))
    snapshot["parameters"] = _redact(_load_json(quote.parameters_json))
    return {
        "quote": snapshot,
        "audit": item,
        "references": [
            _reference_payload(kind or "unknown", row)
            for row in references
        ],
        "transactions": [
            {
                "id": str(transaction.id),
                "delta": int(transaction.delta or 0),
                "balance_after": int(transaction.balance_after or 0),
                "feature": transaction.feature,
                "reference_type": transaction.reference_type,
                "reference_id": transaction.reference_id,
                "description": transaction.description,
                "created_at": _iso(transaction.created_at),
            }
            for transaction in transactions
        ],
    }
