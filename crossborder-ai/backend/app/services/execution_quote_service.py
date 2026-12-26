"""统一执行报价服务。

报价本身不产生副作用，也不扣积分；确认和消费阶段会重新校验参数哈希、
有效期、余额和价格，避免模型或客户端沿用过期报价执行高价动作。
"""

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any
from uuid import UUID, uuid4

from fastapi import Request
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.access_control import check_feature_access
from app.models.execution_quote import ExecutionQuote
from app.models.user import User
from app.services.agent_quote import AGENT_RUN_COST, build_agent_quote
from app.services.image_quality import image_generation_credits
from app.services.personal_billing import get_personal_billing_balance
from app.services.video_quality import estimate_quality_credits


DEFAULT_QUOTE_TTL_SECONDS = 300
_VOLATILE_PARAMETER_KEYS = {"confirmed", "quote_id", "execution_quote_id"}
_IRREVERSIBLE_ACTIONS = {
    "refunds.create",
    "orders.cancel",
    "orders.fulfill",
    "listings.publish",
    "amazon.listings.publish",
    "temu.listings.submit",
    "amazon.orders.fulfill",
    "temu.orders.fulfill",
    "messages.reply",
    "reviews.reply",
}


class ExecutionQuoteError(ValueError):
    """报价领域错误，路由层按状态码转成可读响应。"""

    code = "execution_quote_error"
    status_code = 400

    def __init__(self, message: str, *, code: str | None = None):
        super().__init__(message)
        if code:
            self.code = code


class ExecutionQuoteNotFound(ExecutionQuoteError):
    code = "execution_quote_not_found"
    status_code = 404


class ExecutionQuoteBlocked(ExecutionQuoteError):
    code = "execution_quote_blocked"
    status_code = 402


class ExecutionQuoteRequired(ExecutionQuoteError):
    """Web 付费入口缺少报价时必须阻止执行，避免旧前端页面绕过对账。"""

    code = "execution_quote_required"
    status_code = 428


class ExecutionQuoteExpired(ExecutionQuoteError):
    code = "execution_quote_expired"
    status_code = 410


class ExecutionQuoteChanged(ExecutionQuoteError):
    code = "execution_quote_changed"
    status_code = 409


class ExecutionQuoteStateError(ExecutionQuoteError):
    code = "execution_quote_invalid_state"
    status_code = 409


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _as_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _iso(value: datetime | None) -> str | None:
    return value.isoformat() if value else None


def _dump(value: dict[str, Any]) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def _load(raw: str | None) -> dict[str, Any]:
    try:
        parsed = json.loads(raw or "{}")
    except (TypeError, json.JSONDecodeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


def clean_quote_parameters(parameters: dict[str, Any] | None) -> dict[str, Any]:
    """移除确认时附加的易变字段，确保报价和确认使用同一业务参数。"""

    return {
        key: value
        for key, value in (parameters or {}).items()
        if key not in _VOLATILE_PARAMETER_KEYS
    }


def parameter_hash(parameters: dict[str, Any] | None) -> str:
    """对业务参数做稳定哈希，防止同报价被替换成其他动作。"""

    canonical = _dump(clean_quote_parameters(parameters))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _charge_mode_label(mode: str) -> str:
    if mode == "reserve_and_settle":
        return "任务提交时预留，成功后按实际结算，失败自动退回"
    if mode == "after_success":
        return "成功后扣减，失败不扣积分"
    return "不消耗积分"


def _refund_policy_label(policy: str) -> str:
    if policy == "full_on_failure":
        return "失败全额自动退回"
    if policy == "no_charge_on_failure":
        return "失败不扣积分"
    return "不涉及积分退还"


def _action_preview_payload(action_id: str, target_id: str, parameters: dict[str, Any]) -> dict[str, Any] | None:
    """复用动作预览，把外部平台副作用并入统一报价。"""

    try:
        from app.models.action_run import ActionRun
        from app.services.action_previews import build_action_preview
        from app.services.action_runtime import get_action_definition

        definition = get_action_definition(action_id)
    except ValueError:
        return None
    pseudo_run = ActionRun(
        id=uuid4(),
        workspace_id=uuid4(),
        work_item_id=uuid4(),
        action_id=definition.action_id,
        action_version=definition.version,
        platform=definition.platform,
        target_type=definition.target_type,
        target_id=target_id,
        input_json=_dump(parameters),
        status="awaiting_confirmation",
        risk_level=definition.risk_level,
        autonomy_level="confirm",
        idempotency_key=f"quote-preview-{uuid4()}",
    )
    preview = build_action_preview(pseudo_run, fallback_title="等待确认执行")
    return preview.model_dump() if preview is not None else None


async def _build_quote_snapshot(
    db: AsyncSession,
    *,
    user: User,
    workspace_id: UUID,
    capability: str,
    target_id: str,
    parameters: dict[str, Any],
) -> dict[str, Any]:
    """按能力注册表计算费用、副作用、限制和退款策略。"""

    try:
        balance = await get_personal_billing_balance(
            db,
            user,
            workspace_id=workspace_id,
        )
    except ValueError:
        # 团队工作区动作（发布、退款等）使用成员个人余额展示，不能误用团队 ID。
        balance = await get_personal_billing_balance(db, user)
    warnings: list[str] = []
    blockers: list[str] = []
    actions: list[dict[str, Any]] = []
    action_preview: dict[str, Any] | None = None
    estimated_duration: int | None = None

    if capability in {"media.generate_image", "media.generate_product_image"}:
        mode = str(
            parameters.get("mode")
            or ("legacy" if capability == "media.generate_product_image" else "free_creation")
        )
        quality_tier = str(
            parameters.get("quality_tier")
            or ("fast" if mode == "legacy" else "standard")
        )
        num_outputs = int(parameters.get("num_outputs") or 1)
        reference_ids = parameters.get("reference_asset_ids") or []
        reference_count = len(reference_ids) if isinstance(reference_ids, list) else 0
        credits = image_generation_credits(
            mode,
            quality_tier,
            num_outputs,
            reference_count,
        )
        if not check_feature_access(user, "ai_image"):
            blockers.append("图片生成仅限专业版套餐使用")
        title = "生成商品图片"
        summary = f"{mode} · {quality_tier} · {num_outputs} 张"
        # 图片任务由执行器在生成成功后扣费，失败不产生扣款。
        charge_mode = "after_success"
        refund_policy = "no_charge_on_failure"
        actions.append(
            {
                "action_id": capability,
                "title": title,
                "summary": summary,
                "platform": "internal",
                "target_type": "media_task",
                "target_id": target_id,
                "kind": "generate",
                "writes_external_platform": False,
                "uses_external_provider": mode != "platform_white",
                "irreversible": False,
                "requires_permission": True,
                "risk_level": "medium",
                "credit_cost": credits,
            }
        )
    elif capability == "media.generate_product_video":
        quality_tier = str(parameters.get("quality_tier") or "draft")
        duration = int(parameters.get("duration") or 4)
        video_credits = estimate_quality_credits(quality_tier, duration)
        # Agent 工具提交视频时还会为后续 Agent 任务预留 1 积分。
        credits = video_credits + 1
        if not check_feature_access(user, "ai_video"):
            blockers.append("视频生成仅限专业版套餐使用")
        title = "生成商品图生视频"
        summary = f"{quality_tier} · {duration} 秒 · 含 Agent 任务预留 1 积分"
        charge_mode = "reserve_and_settle"
        refund_policy = "full_on_failure"
        actions.append(
            {
                "action_id": capability,
                "title": title,
                "summary": summary,
                "platform": "internal",
                "target_type": "video_task",
                "target_id": target_id,
                "kind": "generate",
                "writes_external_platform": False,
                "uses_external_provider": True,
                "irreversible": False,
                "requires_permission": True,
                "risk_level": "medium",
                "credit_cost": credits,
            }
        )
    elif capability == "media.generate_direct_video":
        quality_tier = str(parameters.get("quality_tier") or "draft")
        duration = int(parameters.get("duration") or 4)
        credits = estimate_quality_credits(quality_tier, duration)
        if not check_feature_access(user, "ai_video"):
            blockers.append("视频生成仅限专业版套餐使用")
        title = "生成商品图生视频"
        summary = f"{quality_tier} · {duration} 秒"
        charge_mode = "reserve_and_settle"
        refund_policy = "full_on_failure"
        actions.append(
            {
                "action_id": capability,
                "title": title,
                "summary": summary,
                "platform": "internal",
                "target_type": "video_task",
                "target_id": target_id,
                "kind": "generate",
                "writes_external_platform": False,
                "uses_external_provider": True,
                "irreversible": False,
                "requires_permission": True,
                "risk_level": "medium",
                "credit_cost": credits,
            }
        )
    elif capability == "marketing.video_render":
        from app.models.marketing_video import MarketingVideoProject

        project = None
        try:
            project_id = UUID(target_id)
        except (TypeError, ValueError):
            project_id = None
        if project_id is not None:
            project = (
                await db.execute(
                    select(MarketingVideoProject).where(
                        MarketingVideoProject.id == project_id,
                        MarketingVideoProject.workspace_id == workspace_id,
                        MarketingVideoProject.user_id == user.id,
                    )
                )
            ).scalar_one_or_none()
        if project is None:
            credits = 0
            blockers.append("营销视频项目不存在")
            title = "生成营销成片"
            summary = "项目不存在或无权访问"
            action_id = capability
        else:
            credits = int(project.credits_estimated or 0)
            if project.status != "brief_ready":
                blockers.append("当前项目状态不允许开始渲染")
            if not check_feature_access(user, "ai_video"):
                blockers.append("视频生成仅限专业版套餐使用")
            title = (
                "生成专业分镜成片"
                if project.mode == "script"
                else "生成营销成片"
            )
            summary = f"{project.product_name} · {project.duration} 秒"
            action_id = capability
        charge_mode = "reserve_and_settle"
        refund_policy = "full_on_failure"
        actions.append(
            {
                "action_id": action_id,
                "title": title,
                "summary": summary,
                "platform": "internal",
                "target_type": "marketing_video_project",
                "target_id": target_id,
                "kind": "generate",
                "writes_external_platform": False,
                "uses_external_provider": True,
                "irreversible": False,
                "requires_permission": True,
                "risk_level": "medium",
                "credit_cost": credits,
            }
        )
    elif capability == "batch.ai_listing":
        from app.models.batch_job import BatchJob

        pending_count = int(
            (
                await db.execute(
                    select(func.count(BatchJob.id)).where(
                        BatchJob.user_id == user.id,
                        BatchJob.workspace_id == workspace_id,
                        BatchJob.status == "pending",
                    )
                )
            ).scalar()
            or 0
        )
        planned_count = min(pending_count, 20)
        credits = planned_count
        if planned_count == 0:
            blockers.append("没有待处理的批量任务")
        if not check_feature_access(user, "batch_ai"):
            blockers.append("批量 AI 处理仅限 Standard 及以上套餐使用")
        title = "批量 AI 生成 Listing"
        summary = f"本次最多处理 {planned_count} 条，按成功条数扣积分"
        charge_mode = "after_success"
        refund_policy = "no_charge_on_failure"
        actions.append(
            {
                "action_id": capability,
                "title": title,
                "summary": summary,
                "platform": "internal",
                "target_type": "batch_job_batch",
                "target_id": target_id or "pending",
                "kind": "generate",
                "writes_external_platform": False,
                "uses_external_provider": True,
                "irreversible": False,
                "requires_permission": True,
                "risk_level": "low",
                "credit_cost": credits,
            }
        )
    elif capability in {"agent.run", "agent.turn"}:
        credits = AGENT_RUN_COST
        agent_quote = build_agent_quote(user)
        if not agent_quote.get("entitled", True):
            blockers.append(str(agent_quote.get("blocking_reason") or "当前套餐不可用"))
        title = "AI Agent 任务"
        summary = "读取当前上下文并执行受控工具"
        charge_mode = "after_success"
        refund_policy = "no_charge_on_failure"
        actions.append(
            {
                "action_id": capability,
                "title": title,
                "summary": summary,
                "platform": "internal",
                "target_type": "agent_task",
                "target_id": target_id,
                "kind": "analyze",
                "writes_external_platform": False,
                "uses_external_provider": True,
                "irreversible": False,
                "requires_permission": False,
                "risk_level": "low",
                "credit_cost": credits,
            }
        )
    else:
        from app.services.action_runtime import get_action_definition

        definition = get_action_definition(capability)
        action_preview = _action_preview_payload(capability, target_id, parameters)
        title = (
            str(action_preview.get("title"))
            if action_preview and action_preview.get("title")
            else capability
        )
        summary = (
            str(action_preview.get("description"))
            if action_preview and action_preview.get("description")
            else "确认后执行受控动作并回读平台结果"
        )
        credits = 0
        charge_mode = "free"
        refund_policy = "none"
        warning = (
            str(action_preview.get("warning"))
            if action_preview and action_preview.get("warning")
            else ""
        )
        if warning:
            warnings.append(warning)
        writes_external = definition.platform != "internal"
        actions.append(
            {
                "action_id": definition.action_id,
                "title": title,
                "summary": summary,
                "platform": definition.platform,
                "target_type": definition.target_type,
                "target_id": target_id,
                "kind": "write" if writes_external else "internal",
                "writes_external_platform": writes_external,
                "uses_external_provider": writes_external,
                "irreversible": definition.action_id in _IRREVERSIBLE_ACTIONS,
                "requires_permission": writes_external,
                "risk_level": definition.risk_level,
                "credit_cost": 0,
            }
        )

    sufficient = balance >= credits
    if not sufficient:
        blockers.append(f"积分不足，本次需要 {credits} 积分，当前余额 {balance} 积分")

    return {
        "schema_version": "1.0",
        "capability": capability,
        "title": title,
        "summary": summary,
        "total_credits": credits,
        "available_credits": balance,
        "sufficient_credits": sufficient,
        "charge_mode": charge_mode,
        "charge_mode_label": _charge_mode_label(charge_mode),
        "refund_policy": refund_policy,
        "refund_policy_label": _refund_policy_label(refund_policy),
        "estimated_duration_seconds": estimated_duration,
        "actions": actions,
        "action_preview": action_preview,
        "warnings": warnings,
        "blocking_reasons": blockers,
        "expires_in_seconds": DEFAULT_QUOTE_TTL_SECONDS,
    }


def serialize_execution_quote(quote: ExecutionQuote) -> dict[str, Any]:
    """输出前后端共享的报价结构，保留确认与消费状态。"""

    snapshot = _load(quote.snapshot_json)
    return {
        **snapshot,
        "id": str(quote.id),
        "quote_id": str(quote.id),
        "capability": quote.capability,
        "target_id": quote.target_id,
        "quote_version": quote.quote_version,
        "status": quote.status,
        "total_credits": quote.total_credits,
        "available_credits": quote.available_credits,
        "sufficient_credits": quote.sufficient_credits,
        "charge_mode": quote.charge_mode,
        "refund_policy": quote.refund_policy,
        "expires_at": _iso(quote.expires_at),
        "confirmed_at": _iso(quote.confirmed_at),
        "consumed_at": _iso(quote.consumed_at),
        "cancelled_at": _iso(quote.cancelled_at),
        "reference_type": quote.reference_type,
        "reference_id": quote.reference_id,
        "created_at": _iso(quote.created_at),
    }


async def _get_quote_for_update(
    db: AsyncSession,
    *,
    quote_id: UUID,
    user_id: UUID,
    workspace_id: UUID,
) -> ExecutionQuote:
    quote = (
        await db.execute(
            select(ExecutionQuote)
            .where(
                ExecutionQuote.id == quote_id,
                ExecutionQuote.user_id == user_id,
                ExecutionQuote.workspace_id == workspace_id,
            )
            .with_for_update()
        )
    ).scalar_one_or_none()
    if quote is None:
        raise ExecutionQuoteNotFound("执行报价不存在")
    return quote


async def issue_execution_quote(
    db: AsyncSession,
    *,
    user: User,
    workspace_id: UUID,
    capability: str,
    target_id: str = "",
    parameters: dict[str, Any] | None = None,
    idempotency_key: str | None = None,
    expires_seconds: int = DEFAULT_QUOTE_TTL_SECONDS,
    preconfirmed_by_user_id: UUID | None = None,
) -> ExecutionQuote:
    """创建执行报价；同一幂等键与相同参数返回已有报价。"""

    cleaned = clean_quote_parameters(parameters)
    digest = parameter_hash(cleaned)
    if idempotency_key:
        existing = (
            await db.execute(
                select(ExecutionQuote).where(
                    ExecutionQuote.workspace_id == workspace_id,
                    ExecutionQuote.capability == capability,
                    ExecutionQuote.idempotency_key == idempotency_key,
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            if existing.parameter_hash != digest or existing.target_id != target_id:
                raise ExecutionQuoteStateError("相同幂等键对应不同报价参数")
            return existing

    snapshot = await _build_quote_snapshot(
        db,
        user=user,
        workspace_id=workspace_id,
        capability=capability,
        target_id=target_id,
        parameters=cleaned,
    )
    now = _now()
    preconfirmed = preconfirmed_by_user_id is not None
    quote = ExecutionQuote(
        user_id=user.id,
        workspace_id=workspace_id,
        capability=capability,
        target_id=target_id,
        status="confirmed" if preconfirmed else "awaiting_confirmation",
        parameter_hash=digest,
        parameters_json=_dump(cleaned),
        snapshot_json=_dump(snapshot),
        total_credits=int(snapshot["total_credits"]),
        available_credits=int(snapshot["available_credits"]),
        sufficient_credits=bool(snapshot["sufficient_credits"]),
        charge_mode=str(snapshot["charge_mode"]),
        refund_policy=str(snapshot["refund_policy"]),
        estimated_duration_seconds=snapshot.get("estimated_duration_seconds"),
        idempotency_key=idempotency_key,
        expires_at=now + timedelta(seconds=max(30, int(expires_seconds or 300))),
        confirmed_by_user_id=preconfirmed_by_user_id,
        confirmed_at=now if preconfirmed else None,
    )
    db.add(quote)
    await db.flush()
    return quote


async def get_execution_quote(
    db: AsyncSession,
    *,
    quote_id: UUID,
    user_id: UUID,
    workspace_id: UUID,
) -> ExecutionQuote:
    quote = (
        await db.execute(
            select(ExecutionQuote).where(
                ExecutionQuote.id == quote_id,
                ExecutionQuote.user_id == user_id,
                ExecutionQuote.workspace_id == workspace_id,
            )
        )
    ).scalar_one_or_none()
    if quote is None:
        raise ExecutionQuoteNotFound("执行报价不存在")
    return quote


async def _validate_quote_freshness(
    db: AsyncSession,
    *,
    quote: ExecutionQuote,
    user: User,
) -> None:
    if quote.status in {"expired", "cancelled", "superseded"}:
        raise ExecutionQuoteStateError("执行报价已失效，请重新获取报价")
    if _as_utc(quote.expires_at) <= _now():
        quote.status = "expired"
        await db.flush()
        raise ExecutionQuoteExpired("执行报价已过期，请重新获取报价")

    parameters = _load(quote.parameters_json)
    fresh = await _build_quote_snapshot(
        db,
        user=user,
        workspace_id=quote.workspace_id,
        capability=quote.capability,
        target_id=quote.target_id,
        parameters=parameters,
    )
    if int(fresh["total_credits"]) != int(quote.total_credits):
        quote.status = "superseded"
        await db.flush()
        raise ExecutionQuoteChanged("价格或规则已变化，请重新获取报价")
    quote.available_credits = int(fresh["available_credits"])
    quote.sufficient_credits = bool(fresh["sufficient_credits"])
    quote.snapshot_json = _dump(fresh)
    if not quote.sufficient_credits:
        await db.flush()
        blockers = fresh.get("blocking_reasons") or []
        raise ExecutionQuoteBlocked(
            str(blockers[0]) if blockers else "当前余额不足，请充值后重试"
        )
    await db.flush()


async def confirm_execution_quote(
    db: AsyncSession,
    *,
    quote_id: UUID,
    user: User,
    workspace_id: UUID,
) -> ExecutionQuote:
    """确认报价；确认本身不扣积分，也不执行外部副作用。"""

    quote = await _get_quote_for_update(
        db,
        quote_id=quote_id,
        user_id=user.id,
        workspace_id=workspace_id,
    )
    if quote.status == "confirmed":
        return quote
    if quote.status != "awaiting_confirmation":
        raise ExecutionQuoteStateError("当前报价状态不允许确认")
    await _validate_quote_freshness(db, quote=quote, user=user)
    quote.status = "confirmed"
    quote.confirmed_by_user_id = user.id
    quote.confirmed_at = _now()
    await db.flush()
    return quote


async def validate_execution_quote(
    db: AsyncSession,
    *,
    quote_id: UUID,
    user: User,
    workspace_id: UUID,
    capability: str | None = None,
    target_id: str | None = None,
    parameters: dict[str, Any] | None = None,
    allow_awaiting_confirmation: bool = False,
) -> ExecutionQuote:
    """只校验报价而不消费，供任务落库前预检使用。"""

    quote = await _get_quote_for_update(
        db,
        quote_id=quote_id,
        user_id=user.id,
        workspace_id=workspace_id,
    )
    if capability and quote.capability != capability:
        raise ExecutionQuoteChanged("报价能力与当前动作不一致")
    if target_id is not None and quote.target_id != target_id:
        raise ExecutionQuoteChanged("报价目标与当前动作不一致")
    if parameters is not None and parameter_hash(parameters) != quote.parameter_hash:
        raise ExecutionQuoteChanged("报价参数与当前动作不一致，请重新获取报价")
    if quote.status == "awaiting_confirmation":
        if not allow_awaiting_confirmation:
            raise ExecutionQuoteStateError("执行报价尚未确认")
    elif quote.status != "confirmed":
        raise ExecutionQuoteStateError("当前报价状态不允许执行")
    await _validate_quote_freshness(db, quote=quote, user=user)
    return quote


async def cancel_execution_quote(
    db: AsyncSession,
    *,
    quote_id: UUID,
    user_id: UUID,
    workspace_id: UUID,
) -> ExecutionQuote:
    quote = await _get_quote_for_update(
        db,
        quote_id=quote_id,
        user_id=user_id,
        workspace_id=workspace_id,
    )
    if quote.status not in {"awaiting_confirmation", "confirmed"}:
        raise ExecutionQuoteStateError("当前报价状态不允许取消")
    quote.status = "cancelled"
    quote.cancelled_at = _now()
    await db.flush()
    return quote


async def consume_execution_quote(
    db: AsyncSession,
    *,
    quote_id: UUID,
    user: User,
    workspace_id: UUID,
    capability: str | None = None,
    target_id: str | None = None,
    parameters: dict[str, Any] | None = None,
    allow_awaiting_confirmation: bool = False,
    reference_type: str | None = None,
    reference_id: str | None = None,
) -> ExecutionQuote:
    """消费报价并绑定任务引用；只有显式确认路径允许传入 awaiting 报价。"""

    quote = await _get_quote_for_update(
        db,
        quote_id=quote_id,
        user_id=user.id,
        workspace_id=workspace_id,
    )
    if capability and quote.capability != capability:
        raise ExecutionQuoteChanged("报价能力与当前动作不一致")
    if target_id is not None and quote.target_id != target_id:
        raise ExecutionQuoteChanged("报价目标与当前动作不一致")
    if parameters is not None and parameter_hash(parameters) != quote.parameter_hash:
        raise ExecutionQuoteChanged("报价参数与当前动作不一致，请重新获取报价")
    if (
        quote.status == "consumed"
        and reference_id
        and quote.reference_id == reference_id
        and quote.reference_type == reference_type
    ):
        return quote
    if quote.status == "awaiting_confirmation":
        if not allow_awaiting_confirmation:
            raise ExecutionQuoteStateError("执行报价尚未确认")
        await _validate_quote_freshness(db, quote=quote, user=user)
        quote.confirmed_by_user_id = user.id
        quote.confirmed_at = _now()
    elif quote.status == "confirmed":
        await _validate_quote_freshness(db, quote=quote, user=user)
    elif quote.status == "consumed":
        raise ExecutionQuoteStateError("执行报价已被使用")
    else:
        raise ExecutionQuoteStateError("当前报价状态不允许执行")

    quote.status = "consumed"
    quote.consumed_at = _now()
    quote.reference_type = reference_type
    quote.reference_id = reference_id
    if quote.confirmed_by_user_id is None:
        quote.confirmed_by_user_id = user.id
    if quote.confirmed_at is None:
        quote.confirmed_at = _now()
    await db.flush()
    return quote


def parse_quote_header(raw_quote_id: str | None) -> UUID | None:
    """解析可选请求头中的报价 ID；空值保持旧客户端兼容。"""

    normalized = str(raw_quote_id or "").strip()
    if not normalized:
        return None
    try:
        return UUID(normalized)
    except ValueError as exc:
        raise ExecutionQuoteChanged("执行报价格式无效，请重新获取报价") from exc


def require_web_execution_quote(
    request: Request,
    raw_quote_id: str | None,
) -> None:
    """Web 付费入口必须携带报价，移动端与非 Web 内部调用保持兼容。"""

    client_version = (
        request.headers.get("x-client-version") or ""
    ).strip().lower()
    device_platform = (
        request.headers.get("x-device-platform") or ""
    ).strip().lower()
    is_web_client = client_version.startswith("web-") or device_platform == "web"
    if is_web_client and not str(raw_quote_id or "").strip():
        raise ExecutionQuoteRequired(
            "当前页面版本已过期，请刷新页面后重新获取执行报价"
        )


async def validate_optional_execution_quote(
    db: AsyncSession,
    raw_quote_id: str | None,
    *,
    user: User,
    workspace_id: UUID,
    capability: str,
    target_id: str,
    parameters: dict[str, Any],
) -> UUID | None:
    """存在报价头时执行落库前校验，不消费报价。"""

    quote_id = parse_quote_header(raw_quote_id)
    if quote_id is None:
        return None
    await validate_execution_quote(
        db,
        quote_id=quote_id,
        user=user,
        workspace_id=workspace_id,
        capability=capability,
        target_id=target_id,
        parameters=parameters,
        allow_awaiting_confirmation=False,
    )
    return quote_id


async def consume_optional_execution_quote(
    db: AsyncSession,
    raw_quote_id: str | None,
    *,
    user: User,
    workspace_id: UUID,
    capability: str,
    target_id: str,
    parameters: dict[str, Any],
    reference_type: str,
    reference_id: str,
) -> UUID | None:
    """存在报价头时消费报价并绑定任务；空值兼容旧客户端。"""

    quote_id = parse_quote_header(raw_quote_id)
    if quote_id is None:
        return None
    await consume_execution_quote(
        db,
        quote_id=quote_id,
        user=user,
        workspace_id=workspace_id,
        capability=capability,
        target_id=target_id,
        parameters=parameters,
        allow_awaiting_confirmation=False,
        reference_type=reference_type,
        reference_id=reference_id,
    )
    return quote_id
