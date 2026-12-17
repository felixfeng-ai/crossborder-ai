"""验证投放的受控动作创建、幂等与预算复核。"""

from __future__ import annotations

import json
import uuid
from decimal import Decimal, InvalidOperation

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.action_run import ActionRun
from app.models.ad_launch import AdLaunchDraft
from app.models.market_validation import MarketValidationExperiment
from app.services.action_previews import build_action_preview
from app.services.action_runtime import (
    ActionRunConflict,
    confirm_action_run,
    get_action_definition,
    plan_action_run,
)
from app.services.ad_launch_lifecycle import apply_provider_snapshot
from app.services.market_validation_delivery import (
    ValidationDeliveryError,
    validate_validation_budget_proposal,
)
from app.services.youtube_ad_action_adapter import YouTubeAdActionAdapter
from app.services.work_items import create_work_item


class AdLaunchActionError(ValueError):
    """投放动作不满足本地状态约束。"""


class AdLaunchBudgetError(AdLaunchActionError):
    """投放动作会突破验证实验预算。"""


class AdLaunchConflictError(AdLaunchActionError):
    """相同幂等键对应了不同动作参数。"""


ACTION_MAP = {
    "activate": "ads.campaign.resume",
    "pause": "ads.campaign.pause",
    "update_budget": "ads.campaign.budget.update",
}

ACTION_TITLES = {
    "activate": "确认启用 YouTube 投放",
    "pause": "确认暂停 YouTube 投放",
    "update_budget": "确认修改投放日预算",
}


def _decimal_text(value: Decimal) -> str:
    """用普通十进制字符串保存预算，避免科学计数法影响确认快照。"""

    text = format(value, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text or "0"


def _decimal(value, label: str) -> Decimal:
    """解析金额并返回可稳定序列化的 Decimal。"""

    try:
        parsed = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError) as exc:
        raise AdLaunchActionError(f"{label}无效") from exc
    if parsed <= 0:
        raise AdLaunchActionError(f"{label}必须大于 0")
    return parsed


async def linked_validation_experiment(
    db: AsyncSession,
    draft: AdLaunchDraft,
) -> MarketValidationExperiment | None:
    """按活动读取同一工作区中的验证实验。"""

    if draft.marketing_campaign_id is None:
        return None
    return (
        await db.execute(
            select(MarketValidationExperiment).where(
                MarketValidationExperiment.workspace_id == draft.workspace_id,
                MarketValidationExperiment.campaign_id
                == draft.marketing_campaign_id,
            )
        )
    ).scalars().first()


def serialize_action_run(run: ActionRun | None) -> dict | None:
    """输出投放中心可读的动作状态和确认预览。"""

    if run is None:
        return None
    preview = build_action_preview(run, fallback_title="广告投放动作")
    return {
        "id": str(run.id),
        "work_item_id": str(run.work_item_id),
        "action_id": run.action_id,
        "status": run.status,
        "risk_level": run.risk_level,
        "autonomy_level": run.autonomy_level,
        "error_code": run.error_code,
        "external_id": run.external_id,
        "confirmed_at": (
            run.confirmed_at.isoformat() if run.confirmed_at else None
        ),
        "created_at": run.created_at.isoformat(),
        "preview": preview.model_dump(mode="json") if preview else None,
    }


async def create_ad_launch_action_run(
    db: AsyncSession,
    *,
    draft: AdLaunchDraft,
    actor_user_id: uuid.UUID,
    action: str,
    idempotency_key: str,
    daily_budget=None,
    max_daily_budget=None,
    budget_confirmed: bool = False,
    audience_confirmed: bool = False,
    confirm: bool = False,
) -> ActionRun:
    """创建启用、暂停或改预算动作，并在确认时进入现有执行队列。"""

    action_id = ACTION_MAP.get(action)
    if action_id is None:
        raise AdLaunchActionError("不支持的投放动作")
    if draft.channel != "youtube":
        raise AdLaunchActionError("当前仅支持 YouTube 受控投放")
    if not draft.external_campaign_id:
        raise AdLaunchActionError("请先创建 Google Ads 暂停草稿")

    experiment = await linked_validation_experiment(db, draft)
    input_data: dict = {
        "draft_provider_version": int(draft.provider_version or 1),
        "marketing_campaign_id": (
            str(draft.marketing_campaign_id)
            if draft.marketing_campaign_id
            else ""
        ),
        "validation_experiment_id": (
            str(experiment.id) if experiment is not None else ""
        ),
    }
    if action == "activate":
        if not budget_confirmed or not audience_confirmed:
            raise AdLaunchActionError("请先确认投放预算和受众")
        if draft.status not in {"paused_ready", "paused"}:
            raise AdLaunchActionError("只有暂停草稿可以启用投放")
        if draft.provider_status == "ENABLED":
            raise AdLaunchActionError("当前广告已经在投放中")
        proposed_total = Decimal(str(draft.daily_budget)) * int(
            draft.duration_days or 0
        )
        if experiment is not None:
            try:
                await validate_validation_budget_proposal(
                    db,
                    experiment,
                    proposed_total=proposed_total,
                    exclude_draft_id=draft.id,
                )
            except ValidationDeliveryError as exc:
                raise AdLaunchBudgetError(str(exc)) from exc
        input_data.update(
            {
                "budget_confirmed": True,
                "audience_confirmed": True,
                "daily_budget_cap": _decimal_text(
                    Decimal(str(draft.daily_budget))
                ),
                "total_budget_cap": _decimal_text(
                    Decimal(str(proposed_total))
                ),
                "currency": draft.currency,
            }
        )
    elif action == "pause":
        if draft.status != "active" and draft.provider_status != "ENABLED":
            raise AdLaunchActionError("只有投放中的广告可以暂停")
        input_data.update(
            {
                "budget_confirmed": True,
                "audience_confirmed": True,
            }
        )
    else:
        if not budget_confirmed:
            raise AdLaunchActionError("请先确认新的日预算上限")
        requested = _decimal(daily_budget, "新的日预算")
        cap = _decimal(max_daily_budget, "预算上限")
        if requested > cap:
            raise AdLaunchActionError("日预算不能超过预算上限")
        proposed_total = requested * int(draft.duration_days or 0)
        if experiment is not None:
            try:
                await validate_validation_budget_proposal(
                    db,
                    experiment,
                    proposed_total=proposed_total,
                    exclude_draft_id=draft.id,
                )
            except ValidationDeliveryError as exc:
                raise AdLaunchBudgetError(str(exc)) from exc
        input_data.update(
            {
                "budget_confirmed": True,
                "audience_confirmed": True,
                "daily_budget": _decimal_text(requested),
                "max_daily_budget": _decimal_text(cap),
                "currency": draft.currency,
            }
        )

    existing = (
        await db.execute(
            select(ActionRun).where(
                ActionRun.workspace_id == draft.workspace_id,
                ActionRun.action_id == action_id,
                ActionRun.idempotency_key == idempotency_key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        try:
            existing_input = json.loads(existing.input_json or "{}")
        except json.JSONDecodeError:
            existing_input = {}
        if (
            existing.target_id != str(draft.id)
            or existing_input != input_data
        ):
            raise AdLaunchConflictError("相同幂等键对应了不同投放动作")
        return existing

    definition = get_action_definition(action_id)
    work_item = await create_work_item(
        db,
        workspace_id=draft.workspace_id,
        actor_user_id=actor_user_id,
        kind="ad_launch_action",
        source="ad_launch",
        title=ACTION_TITLES[action],
        summary=f"{draft.title} · {draft.daily_budget} {draft.currency}/天",
        priority="urgent" if action == "activate" else "attention",
        # 交由 plan_action_run 统一写入等待动作并发送一次通知，避免重复提醒。
        requires_action="none",
        status="waiting_user",
        source_type="ad_launch",
        source_id=str(draft.id),
        result={
            "draft_id": str(draft.id),
            "action": action,
            "action_id": action_id,
        },
    )
    run = await plan_action_run(
        db,
        workspace_id=draft.workspace_id,
        actor_user_id=actor_user_id,
        work_item_id=work_item.id,
        action_id=action_id,
        platform=definition.platform,
        target_type=definition.target_type,
        target_id=str(draft.id),
        input_data=input_data,
        idempotency_key=idempotency_key,
        autonomy_level="confirm",
    )
    if confirm:
        run = await confirm_action_run(
            db,
            workspace_id=draft.workspace_id,
            action_run_id=run.id,
            actor_user_id=actor_user_id,
        )
    return run


async def sync_youtube_ad_launch_statuses(
    db: AsyncSession,
    *,
    limit: int = 100,
) -> dict:
    """周期回读有外部 Campaign 的 YouTube 草稿，并隔离单条失败。"""

    drafts = list(
        (
            await db.execute(
                select(AdLaunchDraft)
                .where(
                    AdLaunchDraft.channel == "youtube",
                    AdLaunchDraft.external_campaign_id.is_not(None),
                    AdLaunchDraft.status.in_(
                        {
                            "paused_ready",
                            "paused",
                            "active",
                            "activation_pending",
                            "activation_failed",
                        }
                    ),
                )
                .order_by(AdLaunchDraft.updated_at.desc())
                .limit(max(1, min(int(limit), 500)))
            )
        ).scalars().all()
    )
    synced = 0
    failed = 0
    for draft in drafts:
        adapter = YouTubeAdActionAdapter(
            db,
            user_id=draft.user_id,
            workspace_id=draft.workspace_id,
        )
        try:
            snapshot = await adapter.read_status(str(draft.id))
            apply_provider_snapshot(draft, snapshot)
            synced += 1
        except Exception as exc:
            failed += 1
            draft.error = str(exc)[:500]
    await db.flush()
    return {
        "checked": len(drafts),
        "synced": synced,
        "failed": failed,
    }
