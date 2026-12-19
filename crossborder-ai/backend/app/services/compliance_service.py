"""统一合规报告聚合服务。

本模块只负责编排和快照，不复制 Listing、IP、营销文案各自的规则。
每条发现项都保留来源，前端和 Agent 读取同一事实。
"""

from __future__ import annotations

import hashlib
import json
import logging
import uuid
from collections import Counter
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID

from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.dependencies import WorkspaceContext
from app.models.compliance import (
    ComplianceFinding,
    ComplianceReport,
    ComplianceReview,
)
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_copy import MarketingCopyAsset
from app.models.listing_draft import ListingDraft
from app.models.policy_knowledge import PolicySource
from app.models.product import Product
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.services.ai.compliance import suggest_replacements
from app.services.ai.persona_kit import build_persona_kit, fetch_persona
from app.services.ip_risk import (
    load_ip_configs,
    screen_product_text,
    screen_ip_text,
)
from app.services.listing_service import (
    get_current_compliance_report,
    get_workspace_listing,
    run_listing_compliance,
)
from app.services.marketing_copy_service import evaluate_marketing_copy_compliance
from app.services.policy_evaluation import load_policy_manifest
from app.services.product_workspace_scope import (
    listing_draft_workspace_scope,
    product_workspace_scope,
)
from app.services.workspace_scope import workspace_access_filter


logger = logging.getLogger("veyaship")
COMPLIANCE_RULESET = "compliance-v1.1"
RECHECK_INTERVAL = timedelta(days=7)
MANUAL_TEXT_MAX_LENGTH = 20000
MANUAL_PLATFORM_ALIASES = {
    "amazon": "amazon",
    "tiktok": "tiktok",
    "tiktok_shop": "tiktok",
    "shopify": "shopify",
    "shop": "shopify",
    "general": "general",
    "generic": "general",
    "": "general",
}


class ComplianceTargetNotFound(Exception):
    """目标不存在或不属于当前工作区。"""


class ComplianceReviewConflict(Exception):
    """当前报告状态不允许人工复核。"""


def _json_value(raw: str | None, fallback: Any) -> Any:
    """安全解析历史 JSON，格式损坏时回退为空结构。"""

    try:
        value = json.loads(raw or "")
    except (TypeError, json.JSONDecodeError):
        return fallback
    return value if isinstance(value, type(fallback)) else fallback


def _string_list(raw: str | None) -> list[str]:
    """把 JSON 数组解析为去空字符串列表。"""

    value = _json_value(raw, [])
    return [str(item) for item in value if str(item).strip()]


def _json_text(value: Any) -> str:
    """统一保存为可读 UTF-8 JSON。"""

    return json.dumps(value, ensure_ascii=False, sort_keys=True)


def _utc(value: datetime | None) -> datetime | None:
    """兼容 SQLite 返回的无时区时间，统一按 UTC 比较。"""

    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _hash_payload(payload: dict[str, Any]) -> str:
    """生成稳定的输入指纹，用于幂等复用同一合规快照。"""

    encoded = json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


def _normalized_platform(platform: str | None) -> str:
    """把业务平台名映射到政策语料中的平台标识。"""

    value = (platform or "").strip().lower()
    return {
        "tiktok_shop": "tiktok",
        "shop": "shopify",
        "google_ads": "youtube",
    }.get(value, value or "unknown")


def _normalized_manual_platform(platform: str | None) -> str:
    """把直接输入平台收敛到政策语料支持的稳定标识。"""

    value = (platform or "general").strip().lower()
    return MANUAL_PLATFORM_ALIASES.get(value, "general")


def _normalize_manual_content(content: str | None) -> str:
    """统一手动输入的换行与首尾空白，空内容拒绝落库。"""

    normalized = str(content or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    if not normalized:
        raise ValueError("请输入要检查的内容")
    if len(normalized) > MANUAL_TEXT_MAX_LENGTH:
        raise ValueError(f"检查内容不能超过 {MANUAL_TEXT_MAX_LENGTH} 个字符")
    return normalized


def _manual_subject_id(
    *,
    workspace_id: UUID,
    platform: str,
    content: str,
) -> UUID:
    """为相同工作区、平台和内容的直接输入生成稳定主体标识。"""

    return uuid.uuid5(
        uuid.NAMESPACE_URL,
        f"veyaship:manual_text:{workspace_id}:{platform}:{content}",
    )


def _manual_text_preview(content: str) -> str:
    """提取单行报告标题，不把长文复制到报告列表。"""

    compact = " ".join(content.split())
    if len(compact) <= 48:
        return compact or "未命名内容"
    return f"{compact[:48]}…"


def manual_input_from_report(report: ComplianceReport) -> tuple[str, str]:
    """从已保存证据恢复直接输入原文；仅服务复检内部使用。"""

    evidence = _json_value(report.evidence_json, {})
    try:
        content = _normalize_manual_content(
            str(evidence.get("manual_content") or "")
        )
    except ValueError as exc:
        raise ComplianceTargetNotFound("原始输入内容已缺失，请重新提交检查") from exc
    platform = _normalized_manual_platform(
        str(evidence.get("manual_platform") or "general")
    )
    return content, platform


async def _policy_snapshot(
    db: AsyncSession,
    platform: str | None,
) -> tuple[str | None, list[dict[str, Any]], int]:
    """读取当前政策清单版本和匹配平台的来源快照。"""

    manifest = load_policy_manifest()
    manifest_version = str(manifest.get("version") or "") or None
    normalized = _normalized_platform(platform)
    rows = (
        await db.execute(
            select(PolicySource)
            .where(
                PolicySource.status == "active",
                func.lower(PolicySource.platform) == normalized,
            )
            .order_by(desc(PolicySource.version), PolicySource.title)
            .limit(12)
        )
    ).scalars().all()
    snapshot = [
        {
            "id": str(row.id),
            "title": row.title,
            "platform": row.platform,
            "market": row.market,
            "document_type": row.document_type,
            "version": row.version,
            "source_url": row.source_url,
            "checksum": row.checksum,
        }
        for row in rows
    ]
    return manifest_version, snapshot, len(snapshot)


async def _banned_words(
    db: AsyncSession,
    *,
    user_id: UUID,
    workspace_id: UUID,
    explicit: bool,
) -> list[str]:
    """读取当前工作区品牌禁词，并排序保证指纹稳定。"""

    persona = await fetch_persona(
        db,
        user_id,
        workspace_id,
        include_legacy_workspace=not explicit,
    )
    kit = build_persona_kit(persona) if persona else {}
    return sorted(
        {
            str(word).strip().lower()
            for word in (kit.get("banned_words") or [])
            if str(word).strip()
        }
    )


def _ip_risk_title(code: str) -> str:
    """把内部风险代码转换为卖家可理解的标题。"""

    labels = {
        "TRADEMARK_TERM": "品牌词或商标表达需要核实",
        "CERTIFICATION_CLAIM_WITHOUT_EVIDENCE": "认证声明缺少证据",
        "AUTHORIZATION_CLAIM_UNVERIFIED": "授权声明尚未核实",
        "CATEGORY_AUTHORIZATION_REVIEW": "类目授权链需要复核",
        "VISUAL_CHECK_NOT_CONFIGURED": "图片 IP 风险尚未检查",
        "VISUAL_CHECK_FAILED": "部分图片检查失败",
    }
    return labels.get(code, "商品 IP 风险需要核对")


def _dedupe_overlapping_terms(terms: list[str]) -> list[str]:
    """合并被更长命中词覆盖的子串，避免同一句文案重复生成多条发现。"""

    unique = sorted(
        {str(term).strip() for term in terms if str(term).strip()},
        key=lambda value: (-len(value), value),
    )
    kept: list[str] = []
    for term in unique:
        if any(term in existing for existing in kept):
            continue
        kept.append(term)
    return kept


def _finding_from_listing_violation(
    term: str,
    replacements: dict[str, str],
) -> dict[str, Any]:
    """把 Listing 禁用表达转换为统一发现项。"""

    replacement = replacements.get(term)
    return {
        "code": "LISTING_PROHIBITED_TERM",
        "category": "listing_content",
        "severity": "high",
        "title": "Listing 文案命中禁用表达",
        "detail": f"当前文本包含「{term}」，可能触发平台或品牌合规拦截。",
        "remediation": (
            f"可替换为「{replacement}」，或改写后重新检查。"
            if replacement
            else "请改写命中表达后重新复检。"
        ),
        "source": "listing_compliance",
        "source_ref_id": None,
        "evidence": {"term": term, "suggested_replacement": replacement},
    }


def _finding_from_manual_violation(
    term: str,
    replacements: dict[str, str],
) -> dict[str, Any]:
    """把直接输入内容的禁用表达转换为统一发现项。"""

    replacement = replacements.get(term)
    return {
        "code": "MANUAL_TEXT_PROHIBITED_TERM",
        "category": "manual_content",
        "severity": "high",
        "title": "输入内容命中禁用表达",
        "detail": f"当前内容包含「{term}」，可能触发广告法或平台合规拦截。",
        "remediation": (
            f"可替换为「{replacement}」，或改写后重新检查。"
            if replacement
            else "请改写命中表达后重新检查。"
        ),
        "source": "manual_text",
        "source_ref_id": None,
        "evidence": {"term": term, "suggested_replacement": replacement},
    }


def _findings_from_ip_risks(risks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """把 IP 风险项转换为统一发现项，保留原始证据。"""

    findings: list[dict[str, Any]] = []
    for risk in risks:
        code = str(risk.get("code") or "IP_RISK")
        suggestion = str(risk.get("suggestion") or "请核对风险证据后决定是否调整。")
        findings.append(
            {
                "code": code,
                "category": str(risk.get("category") or "ip"),
                "severity": str(risk.get("severity") or "info"),
                "title": _ip_risk_title(code),
                "detail": suggestion,
                "remediation": suggestion,
                "source": "ip_risk",
                "source_ref_id": str(risk.get("id") or "") or None,
                "evidence": {
                    "risk_code": code,
                    "evidence": risk.get("evidence") or {},
                },
            }
        )
    return findings


def _dedupe_overlapping_ip_findings(
    findings: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """合并同一文本区间内互相包含的绝对化表述发现。"""

    spans: dict[str, list[tuple[int, int, dict[str, Any]]]] = {}
    for item in findings:
        if item.get("code") != "ABSOLUTE_OR_FALSE_CLAIM":
            continue
        evidence = (item.get("evidence") or {}).get("evidence") or {}
        start = evidence.get("start")
        end = evidence.get("end")
        if not isinstance(start, int) or not isinstance(end, int) or end <= start:
            continue
        field = str(evidence.get("field") or "")
        spans.setdefault(field, []).append((start, end, item))

    kept_ids: set[int] = set()
    for field_spans in spans.values():
        kept_ranges: list[tuple[int, int]] = []
        for start, end, item in sorted(
            field_spans,
            key=lambda entry: (entry[0], -(entry[1] - entry[0])),
        ):
            contained = any(
                start >= kept_start and end <= kept_end
                for kept_start, kept_end in kept_ranges
            )
            if contained:
                continue
            kept_ranges.append((start, end))
            kept_ids.add(id(item))

    return [
        item
        for item in findings
        if item.get("code") != "ABSOLUTE_OR_FALSE_CLAIM" or id(item) in kept_ids
    ]


def _decide_status(
    findings: list[dict[str, Any]],
    *,
    source_blocked: bool = False,
    coverage_incomplete: bool = False,
) -> tuple[str, str, int]:
    """根据高/中风险和覆盖完整性生成系统结论。"""

    high_count = sum(1 for item in findings if item["severity"] == "high")
    medium_count = sum(1 for item in findings if item["severity"] == "medium")
    if source_blocked or high_count:
        return "blocked", "high", high_count
    if medium_count or coverage_incomplete:
        return "needs_review", "medium", high_count
    return "pass", "low", high_count


async def _load_findings(
    db: AsyncSession,
    report_id: UUID,
) -> list[ComplianceFinding]:
    """按严重程度读取报告发现项。"""

    return list(
        (
            await db.execute(
                select(ComplianceFinding)
                .where(ComplianceFinding.report_id == report_id)
                .order_by(ComplianceFinding.created_at, ComplianceFinding.code)
            )
        ).scalars().all()
    )


async def _load_reviews(
    db: AsyncSession,
    report_id: UUID,
) -> list[ComplianceReview]:
    """读取最近人工复核记录。"""

    return list(
        (
            await db.execute(
                select(ComplianceReview)
                .where(ComplianceReview.report_id == report_id)
                .order_by(desc(ComplianceReview.created_at))
                .limit(10)
            )
        ).scalars().all()
    )


def serialize_finding(item: ComplianceFinding) -> dict[str, Any]:
    """输出发现项，不包含内部模型或工作区敏感信息。"""

    return {
        "id": str(item.id),
        "code": item.code,
        "category": item.category,
        "severity": item.severity,
        "status": item.status,
        "title": item.title,
        "detail": item.detail,
        "remediation": item.remediation,
        "source": item.source,
        "source_ref_id": item.source_ref_id,
        "evidence": _json_value(item.evidence_json, {}),
        "created_at": _utc(item.created_at).isoformat() if item.created_at else None,
    }


def serialize_review(review: ComplianceReview) -> dict[str, Any]:
    """输出人工复核记录。"""

    return {
        "id": str(review.id),
        "decision": review.decision,
        "note": review.note,
        "reviewer_user_id": (
            str(review.reviewer_user_id) if review.reviewer_user_id else None
        ),
        "evidence_snapshot": _json_value(review.evidence_snapshot_json, {}),
        "created_at": _utc(review.created_at).isoformat() if review.created_at else None,
    }


def serialize_compliance_report(
    report: ComplianceReport,
    *,
    findings: list[ComplianceFinding] | None = None,
    reviews: list[ComplianceReview] | None = None,
) -> dict[str, Any]:
    """输出统一合规快照，前端和 Agent 共享这一结构。"""

    now = datetime.now(timezone.utc)
    due_at = _utc(report.recheck_due_at)
    is_stale = (not report.is_current) or (due_at is not None and due_at <= now)
    evidence = _json_value(report.evidence_json, {})
    if report.subject_type == "manual_text":
        # 原文只用于内部复检，不为列表和详情响应复制完整用户输入。
        evidence = {
            key: value
            for key, value in evidence.items()
            if key != "manual_content"
        }
    data: dict[str, Any] = {
        "id": str(report.id),
        "subject_type": report.subject_type,
        "subject_id": str(report.subject_id),
        "subject_version": report.subject_version,
        "product_id": str(report.product_id) if report.product_id else None,
        "title": report.title,
        "status": report.status,
        "risk_level": report.risk_level,
        "ruleset_version": report.ruleset_version,
        "policy_manifest_version": report.policy_manifest_version,
        "policy_sources": _json_value(report.policy_sources_json, []),
        "coverage": _json_value(report.coverage_json, {}),
        "evidence": evidence,
        "summary": _json_value(report.summary_json, {}),
        "finding_count": report.finding_count,
        "blocking_count": report.blocking_count,
        "manual_review_status": report.manual_review_status,
        "manual_review_note": report.manual_review_note,
        "reviewed_by_user_id": (
            str(report.reviewed_by_user_id)
            if report.reviewed_by_user_id
            else None
        ),
        "reviewed_at": (
            _utc(report.reviewed_at).isoformat() if report.reviewed_at else None
        ),
        "is_current": bool(report.is_current),
        "is_stale": is_stale,
        "checked_at": _utc(report.checked_at).isoformat() if report.checked_at else None,
        "recheck_due_at": due_at.isoformat() if due_at else None,
        "created_at": _utc(report.created_at).isoformat() if report.created_at else None,
        "updated_at": _utc(report.updated_at).isoformat() if report.updated_at else None,
    }
    if findings is not None:
        data["findings"] = [serialize_finding(item) for item in findings]
    if reviews is not None:
        data["reviews"] = [serialize_review(item) for item in reviews]
    return data


async def _current_report(
    db: AsyncSession,
    *,
    workspace_id: UUID,
    subject_type: str,
    subject_id: UUID,
) -> ComplianceReport | None:
    """读取某对象当前有效的统一报告。"""

    return (
        await db.execute(
            select(ComplianceReport)
            .where(
                ComplianceReport.workspace_id == workspace_id,
                ComplianceReport.subject_type == subject_type,
                ComplianceReport.subject_id == subject_id,
                ComplianceReport.is_current.is_(True),
            )
            .order_by(desc(ComplianceReport.created_at))
            .limit(1)
        )
    ).scalar_one_or_none()


async def get_workspace_report(
    db: AsyncSession,
    *,
    report_id: UUID,
    context: WorkspaceContext,
    include_findings: bool = True,
    include_reviews: bool = True,
) -> ComplianceReport | None:
    """严格按工作区读取报告，跨工作区统一视为不存在。"""

    report = await db.get(ComplianceReport, report_id)
    if report is None or report.workspace_id != context.workspace.id:
        return None
    return report


async def serialize_workspace_report(
    db: AsyncSession,
    report: ComplianceReport,
    *,
    include_findings: bool = True,
    include_reviews: bool = True,
) -> dict[str, Any]:
    """补齐发现项和复核记录后输出报告。"""

    findings = await _load_findings(db, report.id) if include_findings else None
    reviews = await _load_reviews(db, report.id) if include_reviews else None
    return serialize_compliance_report(
        report,
        findings=findings,
        reviews=reviews,
    )


async def list_workspace_reports(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    include_history: bool = False,
    status: str | None = None,
    limit: int = 100,
) -> list[dict[str, Any]]:
    """列出当前工作区报告，默认只返回当前快照。"""

    query = select(ComplianceReport).where(
        ComplianceReport.workspace_id == context.workspace.id
    )
    if not include_history:
        query = query.where(ComplianceReport.is_current.is_(True))
    if status:
        query = query.where(ComplianceReport.status == status)
    rows = (
        await db.execute(
            query.order_by(desc(ComplianceReport.created_at)).limit(limit)
        )
    ).scalars().all()
    return [
        serialize_compliance_report(report)
        for report in rows
    ]


async def build_compliance_overview(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
) -> dict[str, Any]:
    """汇总当前工作区的合规状态，供工作台首屏读取。"""

    rows = (
        await db.execute(
            select(ComplianceReport).where(
                ComplianceReport.workspace_id == context.workspace.id,
                ComplianceReport.is_current.is_(True),
            )
        )
    ).scalars().all()
    status_counts = Counter(report.status for report in rows)
    review_pending = sum(
        1 for report in rows if report.manual_review_status == "pending"
    )
    now = datetime.now(timezone.utc)
    overdue = sum(
        1
        for report in rows
        if (_utc(report.recheck_due_at) or now + timedelta(seconds=1)) <= now
    )
    highest_risk = "low"
    if any(report.status == "blocked" for report in rows):
        highest_risk = "high"
    elif any(report.status == "needs_review" for report in rows):
        highest_risk = "medium"
    return {
        "total": len(rows),
        "status_counts": {
            "pass": status_counts.get("pass", 0),
            "needs_review": status_counts.get("needs_review", 0),
            "blocked": status_counts.get("blocked", 0),
        },
        "manual_review_pending": review_pending,
        "overdue": overdue,
        "highest_risk": highest_risk,
        "recent": [
            serialize_compliance_report(report)
            for report in sorted(
                rows,
                key=lambda item: _utc(item.created_at) or now,
                reverse=True,
            )[:6]
        ],
    }


async def list_compliance_candidates(
    db: AsyncSession,
    *,
    context: WorkspaceContext,
    current_user: User,
) -> dict[str, list[dict[str, Any]]]:
    """提供工作台可检查的 Listing 与营销文案，避免让用户输入内部编号。"""

    listings = (
        await db.execute(
            select(ListingDraft)
            .where(listing_draft_workspace_scope(context, current_user))
            .order_by(desc(ListingDraft.updated_at))
            .limit(30)
        )
    ).scalars().all()
    copies = (
        await db.execute(
            select(MarketingCopyAsset)
            .where(workspace_access_filter(MarketingCopyAsset, context))
            .order_by(desc(MarketingCopyAsset.updated_at))
            .limit(30)
        )
    ).scalars().all()
    return {
        "listings": [
            {
                "id": str(item.id),
                "title": item.title,
                "platform": item.platform,
                "version": item.version,
                "product_id": str(item.product_id),
            }
            for item in listings
        ],
        "marketing_copy": [
            {
                "id": str(item.id),
                "title": f"{item.platform.upper()} {item.variant_key} · {item.headline}",
                "platform": item.platform,
                "version": item.version,
                "campaign_id": str(item.campaign_id),
            }
            for item in copies
        ],
    }


async def _build_listing_report(
    db: AsyncSession,
    *,
    subject_id: UUID,
    context: WorkspaceContext,
    current_user: User,
) -> dict[str, Any]:
    """编排 Listing 合规、IP 初筛和政策来源快照。"""

    listing = await get_workspace_listing(
        db,
        str(subject_id),
        context,
        current_user,
    )
    if listing is None:
        raise ComplianceTargetNotFound("Listing 不存在")
    product = (
        await db.execute(
            select(Product)
            .where(Product.id == listing.product_id)
            .where(product_workspace_scope(context, current_user))
        )
    ).scalar_one_or_none()
    if product is None:
        raise ComplianceTargetNotFound("商品不存在")

    policy_version, policy_sources, policy_count = await _policy_snapshot(
        db, listing.platform
    )
    banned_words = await _banned_words(
        db,
        user_id=current_user.id,
        workspace_id=context.workspace.id,
        explicit=context.explicit,
    )
    _brands, _certifications, _categories, ip_version = load_ip_configs()
    ruleset_version = (
        f"{COMPLIANCE_RULESET}|ip-{ip_version}|"
        f"policy-{policy_version or 'none'}"
    )
    input_hash = _hash_payload(
        {
            "subject_type": "listing",
            "subject_id": str(listing.id),
            "version": listing.version,
            "content_hash": listing.content_hash,
            "title": listing.title,
            "description": listing.description or "",
            "bullet_points": _string_list(listing.bullet_points),
            "seo_title": listing.seo_title or "",
            "seo_description": listing.seo_description or "",
            "banned_words": banned_words,
            "ruleset_version": ruleset_version,
        }
    )
    existing = await _current_report(
        db,
        workspace_id=context.workspace.id,
        subject_type="listing",
        subject_id=listing.id,
    )
    if existing is not None and existing.input_hash == input_hash:
        now = datetime.now(timezone.utc)
        existing.checked_at = now
        existing.recheck_due_at = now + RECHECK_INTERVAL
        await db.flush()
        await db.refresh(existing)
        return {
            "report": await serialize_workspace_report(db, existing),
            "reused": True,
        }
    if existing is not None:
        existing.is_current = False
        await db.flush()

    await run_listing_compliance(
        db,
        listing,
        user_banned_words=banned_words,
    )
    latest_listing_report = await get_current_compliance_report(db, listing)
    source_user = (
        await db.get(User, listing.user_id or current_user.id)
        if (listing.user_id or current_user.id)
        else current_user
    )
    ip_report = await screen_product_text(
        db,
        user=source_user or current_user,
        product=product,
        listing=listing,
        platform=listing.platform,
        trigger="manual",
        scope="text",
    )

    violations = _dedupe_overlapping_terms(
        _string_list(listing.compliance_violations)
    )
    replacements = {
        str(item.get("violation") or ""): str(item.get("replacement") or "")
        for item in suggest_replacements(violations)
        if item.get("replacement")
    }
    findings = [
        _finding_from_listing_violation(term, replacements)
        for term in violations
    ]
    findings.extend(_findings_from_ip_risks(ip_report.get("risks") or []))
    ip_coverage = ip_report.get("coverage") or {}
    coverage_incomplete = (
        ip_report.get("status") in {"partial", "failed"}
        or ip_report.get("overall_risk") == "unknown"
    )
    status, risk_level, blocking_count = _decide_status(
        findings,
        source_blocked=listing.compliance_status == "block",
        coverage_incomplete=coverage_incomplete,
    )
    summary = dict(Counter(item["severity"] for item in findings))
    summary["sources"] = ["listing_compliance", "ip_risk", "policy_sources"]
    coverage = {
        "listing_text": "checked",
        "ip_text": ip_coverage.get("text", "not_checked"),
        "ip_image": ip_coverage.get("image", "not_checked"),
        "policy_reference": "matched" if policy_count else "not_found",
    }
    evidence = {
        "listing_id": str(listing.id),
        "listing_version": listing.version,
        "listing_compliance_report_id": (
            str(latest_listing_report.id) if latest_listing_report else None
        ),
        "ip_risk_report_id": ip_report.get("report_id"),
        "product_id": str(product.id),
    }
    now = datetime.now(timezone.utc)
    report = ComplianceReport(
        workspace_id=context.workspace.id,
        created_by_user_id=current_user.id,
        subject_type="listing",
        subject_id=listing.id,
        subject_version=listing.version,
        product_id=product.id,
        title=f"{listing.platform.upper()} · {listing.title}",
        status=status,
        risk_level=risk_level,
        ruleset_version=ruleset_version,
        policy_manifest_version=policy_version,
        policy_sources_json=_json_text(policy_sources),
        coverage_json=_json_text(coverage),
        evidence_json=_json_text(evidence),
        summary_json=_json_text(summary),
        input_hash=input_hash,
        finding_count=len(findings),
        blocking_count=blocking_count,
        manual_review_status="pending" if status == "needs_review" else "not_required",
        is_current=True,
        checked_at=now,
        recheck_due_at=now + RECHECK_INTERVAL,
    )
    db.add(report)
    await db.flush()
    rows: list[ComplianceFinding] = []
    for item in findings:
        row = ComplianceFinding(
            report_id=report.id,
            code=item["code"],
            category=item["category"],
            severity=item["severity"],
            title=item["title"],
            detail=item["detail"],
            remediation=item["remediation"],
            source=item["source"],
            source_ref_id=item.get("source_ref_id"),
            evidence_json=_json_text(item.get("evidence") or {}),
        )
        db.add(row)
        rows.append(row)
    await db.flush()
    return {
        "report": serialize_compliance_report(report, findings=rows, reviews=[]),
        "reused": False,
    }


async def _build_marketing_copy_report(
    db: AsyncSession,
    *,
    subject_id: UUID,
    context: WorkspaceContext,
    current_user: User,
) -> dict[str, Any]:
    """编排营销文案合规与政策来源快照。"""

    asset = (
        await db.execute(
            select(MarketingCopyAsset).where(
                MarketingCopyAsset.id == subject_id,
                workspace_access_filter(MarketingCopyAsset, context),
            )
        )
    ).scalar_one_or_none()
    if asset is None:
        raise ComplianceTargetNotFound("营销文案不存在")
    campaign = await db.get(MarketingCampaign, asset.campaign_id)
    if campaign is None:
        raise ComplianceTargetNotFound("营销活动不存在")
    policy_version, policy_sources, policy_count = await _policy_snapshot(
        db, asset.platform
    )
    banned_words = await _banned_words(
        db,
        user_id=current_user.id,
        workspace_id=context.workspace.id,
        explicit=context.explicit,
    )
    hashtags = _string_list(asset.hashtags_json)
    keywords = _string_list(asset.keywords_json)
    ruleset_version = (
        f"{COMPLIANCE_RULESET}|marketing_copy|policy-{policy_version or 'none'}"
    )
    input_hash = _hash_payload(
        {
            "subject_type": "marketing_copy",
            "subject_id": str(asset.id),
            "version": asset.version,
            "headline": asset.headline,
            "body": asset.body,
            "cta": asset.cta,
            "hashtags": hashtags,
            "keywords": keywords,
            "banned_words": banned_words,
            "ruleset_version": ruleset_version,
        }
    )
    existing = await _current_report(
        db,
        workspace_id=context.workspace.id,
        subject_type="marketing_copy",
        subject_id=asset.id,
    )
    if existing is not None and existing.input_hash == input_hash:
        now = datetime.now(timezone.utc)
        existing.checked_at = now
        existing.recheck_due_at = now + RECHECK_INTERVAL
        await db.flush()
        await db.refresh(existing)
        return {
            "report": await serialize_workspace_report(db, existing),
            "reused": True,
        }
    if existing is not None:
        existing.is_current = False
        await db.flush()

    violations = _dedupe_overlapping_terms(
        evaluate_marketing_copy_compliance(
            headline=asset.headline,
            body=asset.body,
            cta=asset.cta,
            hashtags=hashtags,
            keywords=keywords,
            banned_words=banned_words,
        )
    )
    asset.compliance_status = "block" if violations else "pass"
    asset.status = "blocked" if violations else "ready"
    asset.violations_json = _json_text(violations)
    asset.last_evaluated_at = datetime.now(timezone.utc)
    findings = [
        {
            "code": "MARKETING_COPY_PROHIBITED_TERM",
            "category": "marketing_copy",
            "severity": "high",
            "title": "营销文案命中禁用表达",
            "detail": f"当前营销文案包含「{term}」。",
            "remediation": "请在营销 Agent 文案素材板修改并重新检查。",
            "source": "marketing_copy",
            "source_ref_id": str(asset.id),
            "evidence": {"term": term, "version": asset.version},
        }
        for term in violations
    ]
    status, risk_level, blocking_count = _decide_status(
        findings,
        source_blocked=bool(violations),
    )
    now = datetime.now(timezone.utc)
    report = ComplianceReport(
        workspace_id=context.workspace.id,
        created_by_user_id=current_user.id,
        subject_type="marketing_copy",
        subject_id=asset.id,
        subject_version=asset.version,
        product_id=campaign.product_id,
        title=f"{asset.platform.upper()} {asset.variant_key} · 营销文案",
        status=status,
        risk_level=risk_level,
        ruleset_version=ruleset_version,
        policy_manifest_version=policy_version,
        policy_sources_json=_json_text(policy_sources),
        coverage_json=_json_text(
            {
                "marketing_copy_text": "checked",
                "policy_reference": "matched" if policy_count else "not_found",
            }
        ),
        evidence_json=_json_text(
            {
                "marketing_copy_id": str(asset.id),
                "campaign_id": str(asset.campaign_id),
                "version": asset.version,
            }
        ),
        summary_json=_json_text(
            {
                "high": sum(1 for item in findings if item["severity"] == "high"),
                "medium": 0,
                "low": 0,
                "info": 0,
                "sources": ["marketing_copy", "policy_sources"],
            }
        ),
        input_hash=input_hash,
        finding_count=len(findings),
        blocking_count=blocking_count,
        manual_review_status="not_required",
        is_current=True,
        checked_at=now,
        recheck_due_at=now + RECHECK_INTERVAL,
    )
    db.add(report)
    await db.flush()
    rows: list[ComplianceFinding] = []
    for item in findings:
        row = ComplianceFinding(
            report_id=report.id,
            code=item["code"],
            category=item["category"],
            severity=item["severity"],
            title=item["title"],
            detail=item["detail"],
            remediation=item["remediation"],
            source=item["source"],
            source_ref_id=item["source_ref_id"],
            evidence_json=_json_text(item["evidence"]),
        )
        db.add(row)
        rows.append(row)
    await db.flush()
    return {
        "report": serialize_compliance_report(report, findings=rows, reviews=[]),
        "reused": False,
    }


async def _build_manual_text_report(
    db: AsyncSession,
    *,
    subject_id: UUID | None,
    content: str | None,
    platform: str | None,
    context: WorkspaceContext,
    current_user: User,
) -> dict[str, Any]:
    """检查商家直接粘贴的内容，并保留可复检但默认不回传的原文证据。"""

    normalized_content = _normalize_manual_content(content)
    normalized_platform = _normalized_manual_platform(platform)
    stable_subject_id = subject_id or _manual_subject_id(
        workspace_id=context.workspace.id,
        platform=normalized_platform,
        content=normalized_content,
    )
    policy_version, policy_sources, policy_count = await _policy_snapshot(
        db, normalized_platform
    )
    banned_words = await _banned_words(
        db,
        user_id=current_user.id,
        workspace_id=context.workspace.id,
        explicit=context.explicit,
    )
    brand_config, cert_config, category_config, ip_version = load_ip_configs()
    ruleset_version = (
        f"{COMPLIANCE_RULESET}|manual_text|ip-{ip_version}|"
        f"policy-{policy_version or 'none'}"
    )
    input_hash = _hash_payload(
        {
            "subject_type": "manual_text",
            "subject_id": str(stable_subject_id),
            "platform": normalized_platform,
            "content": normalized_content,
            "banned_words": banned_words,
            "ruleset_version": ruleset_version,
        }
    )
    existing = await _current_report(
        db,
        workspace_id=context.workspace.id,
        subject_type="manual_text",
        subject_id=stable_subject_id,
    )
    if existing is not None and existing.input_hash == input_hash:
        now = datetime.now(timezone.utc)
        existing.checked_at = now
        existing.recheck_due_at = now + RECHECK_INTERVAL
        await db.flush()
        await db.refresh(existing)
        return {
            "report": await serialize_workspace_report(db, existing),
            "reused": True,
        }

    subject_version = 1
    if existing is not None:
        existing.is_current = False
        subject_version = max(1, existing.subject_version or 1) + 1
        await db.flush()

    ip_result = screen_ip_text(
        {"content": normalized_content},
        declarations=[],
        platform=normalized_platform,
        category_code=None,
        brand_config=brand_config,
        certification_config=cert_config,
        category_config=category_config,
    )
    violations = _dedupe_overlapping_terms(
        evaluate_marketing_copy_compliance(
            headline="",
            body=normalized_content,
            cta="",
            hashtags=[],
            keywords=[],
            banned_words=banned_words,
        )
    )
    replacements = {
        str(item.get("word") or ""): str(item.get("replacement") or "")
        for item in suggest_replacements(violations)
        if item.get("replacement")
    }
    findings = [
        _finding_from_manual_violation(term, replacements)
        for term in violations
    ]
    findings.extend(
        _dedupe_overlapping_ip_findings(
            _findings_from_ip_risks(ip_result.get("risks") or [])
        )
    )
    status, risk_level, blocking_count = _decide_status(
        findings,
        source_blocked=bool(violations),
    )
    summary = dict(Counter(item["severity"] for item in findings))
    summary["sources"] = ["manual_text", "ip_risk", "policy_sources"]
    coverage = {
        "manual_text": "checked",
        "ip_text": "checked",
        "ip_image": "not_checked",
        "policy_reference": "matched" if policy_count else "not_found",
    }
    evidence = {
        "manual_platform": normalized_platform,
        "manual_content": normalized_content,
        "manual_char_count": len(normalized_content),
        "ip_risk_version": ip_version,
    }
    now = datetime.now(timezone.utc)
    report = ComplianceReport(
        workspace_id=context.workspace.id,
        created_by_user_id=current_user.id,
        subject_type="manual_text",
        subject_id=stable_subject_id,
        subject_version=subject_version,
        product_id=None,
        title=f"直接输入 · {_manual_text_preview(normalized_content)}",
        status=status,
        risk_level=risk_level,
        ruleset_version=ruleset_version,
        policy_manifest_version=policy_version,
        policy_sources_json=_json_text(policy_sources),
        coverage_json=_json_text(coverage),
        evidence_json=_json_text(evidence),
        summary_json=_json_text(summary),
        input_hash=input_hash,
        finding_count=len(findings),
        blocking_count=blocking_count,
        manual_review_status="pending" if status == "needs_review" else "not_required",
        is_current=True,
        checked_at=now,
        recheck_due_at=now + RECHECK_INTERVAL,
    )
    db.add(report)
    await db.flush()
    rows: list[ComplianceFinding] = []
    for item in findings:
        row = ComplianceFinding(
            report_id=report.id,
            code=item["code"],
            category=item["category"],
            severity=item["severity"],
            title=item["title"],
            detail=item["detail"],
            remediation=item["remediation"],
            source=item["source"],
            source_ref_id=item.get("source_ref_id"),
            evidence_json=_json_text(item.get("evidence") or {}),
        )
        db.add(row)
        rows.append(row)
    await db.flush()
    return {
        "report": serialize_compliance_report(report, findings=rows, reviews=[]),
        "reused": False,
    }


async def build_compliance_report(
    db: AsyncSession,
    *,
    subject_type: str,
    subject_id: UUID | None,
    content: str | None = None,
    platform: str | None = None,
    context: WorkspaceContext,
    current_user: User,
) -> dict[str, Any]:
    """按对象类型生成或复用当前工作区统一合规报告。"""

    if subject_type == "listing":
        if subject_id is None:
            raise ComplianceTargetNotFound("请选择要检查的 Listing")
        return await _build_listing_report(
            db,
            subject_id=subject_id,
            context=context,
            current_user=current_user,
        )
    if subject_type == "marketing_copy":
        if subject_id is None:
            raise ComplianceTargetNotFound("请选择要检查的营销文案")
        return await _build_marketing_copy_report(
            db,
            subject_id=subject_id,
            context=context,
            current_user=current_user,
        )
    if subject_type == "manual_text":
        return await _build_manual_text_report(
            db,
            subject_id=subject_id,
            content=content,
            platform=platform,
            context=context,
            current_user=current_user,
        )
    raise ComplianceTargetNotFound("不支持的合规检查对象")


async def review_compliance_report(
    db: AsyncSession,
    *,
    report_id: UUID,
    context: WorkspaceContext,
    current_user: User,
    decision: str,
    note: str,
) -> dict[str, Any]:
    """记录人工复核；硬阻断必须整改复检，不能人工绕过硬规则。"""

    report = await get_workspace_report(
        db,
        report_id=report_id,
        context=context,
        include_findings=False,
        include_reviews=False,
    )
    if report is None:
        raise ComplianceTargetNotFound("合规报告不存在")
    if not report.is_current:
        raise ComplianceReviewConflict("报告已过期，请先复检")
    if report.status == "blocked":
        raise ComplianceReviewConflict("当前报告存在硬阻断，必须先整改并复检")
    if report.status != "needs_review" or report.manual_review_status != "pending":
        raise ComplianceReviewConflict("当前报告不需要人工复核")

    note = note.strip()
    if len(note) < 4:
        raise ComplianceReviewConflict("请填写至少 4 个字的复核说明")
    findings = await _load_findings(db, report.id)
    now = datetime.now(timezone.utc)
    report.manual_review_note = note
    report.reviewed_by_user_id = current_user.id
    report.reviewed_at = now
    if decision == "approve":
        report.status = "pass"
        report.manual_review_status = "approved"
    else:
        report.manual_review_status = "rejected"
    snapshot = {
        "status": report.status,
        "risk_level": report.risk_level,
        "ruleset_version": report.ruleset_version,
        "findings": [serialize_finding(item) for item in findings],
    }
    db.add(
        ComplianceReview(
            workspace_id=context.workspace.id,
            report_id=report.id,
            reviewer_user_id=current_user.id,
            decision=decision,
            note=note,
            evidence_snapshot_json=_json_text(snapshot),
        )
    )
    await db.flush()
    await db.refresh(report)
    return await serialize_workspace_report(db, report)


async def recheck_due_compliance_reports(
    db: AsyncSession,
    *,
    limit: int = 20,
) -> dict[str, int]:
    """定时复检到期报告；相同输入只刷新检查时间，不重复生成快照。"""

    now = datetime.now(timezone.utc)
    due = (
        await db.execute(
            select(ComplianceReport)
            .where(
                ComplianceReport.is_current.is_(True),
                ComplianceReport.recheck_due_at.is_not(None),
                ComplianceReport.recheck_due_at <= now,
            )
            .order_by(ComplianceReport.recheck_due_at)
            .limit(limit)
        )
    ).scalars().all()
    refreshed = 0
    failed = 0
    for report in due:
        workspace = await db.get(Workspace, report.workspace_id)
        membership = (
            await db.execute(
                select(WorkspaceMember)
                .where(
                    WorkspaceMember.workspace_id == report.workspace_id,
                    WorkspaceMember.status == "active",
                    WorkspaceMember.role.in_(("owner", "admin")),
                )
                .limit(1)
            )
        ).scalar_one_or_none()
        if workspace is None or membership is None:
            failed += 1
            continue
        actor = await db.get(User, membership.user_id)
        if actor is None:
            failed += 1
            continue
        context = WorkspaceContext(
            workspace=workspace,
            membership=membership,
            explicit=True,
        )
        try:
            content = None
            platform = None
            if report.subject_type == "manual_text":
                content, platform = manual_input_from_report(report)
            # 单份报告使用保存点，失败只回滚该快照，不拖垮同批其他报告。
            async with db.begin_nested():
                await build_compliance_report(
                    db,
                    subject_type=report.subject_type,
                    subject_id=report.subject_id,
                    content=content,
                    platform=platform,
                    context=context,
                    current_user=actor,
                )
            refreshed += 1
        except Exception as exc:
            failed += 1
            logger.warning(
                "自动复检失败 report_id=%s: %s",
                report.id,
                exc,
            )
    return {"due": len(due), "refreshed": refreshed, "failed": failed}
