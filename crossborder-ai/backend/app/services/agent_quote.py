"""Agent 任务提交前的套餐与积分报价。"""

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.access_control import (
    FEATURE_ACCESS,
    check_feature_access,
    is_whitelisted,
)
from app.models.user import User
from app.models.workspace import Workspace
from app.services.workspace_billing import (
    get_workspace_credit_snapshot,
    get_workspace_current_plan,
)


# 普通 Agent 对话每次固定消耗 1 积分；媒体生成使用各自独立报价。
AGENT_RUN_COST = 1


def build_agent_quote(user: User) -> dict:
    """返回无副作用的 Agent 执行报价和执行资格。"""

    entitled = check_feature_access(user, "agent")
    available_credits = max(0, int(user.credits or 0))
    reserved_credits = 0
    return _quote_payload(
        user=user,
        entitled=entitled,
        available_credits=available_credits,
        reserved_credits=reserved_credits,
        plan=user.plan,
    )


async def build_workspace_agent_quote(
    db: AsyncSession,
    user: User,
    workspace: Workspace,
) -> dict:
    """按当前工作区钱包与有效套餐生成 App/Web 共用报价。"""

    if workspace.type == "personal":
        plan = user.plan
        entitled = check_feature_access(user, "agent")
    else:
        plan = await get_workspace_current_plan(db, workspace.id)
        entitled = (
            is_whitelisted(user)
            or plan in FEATURE_ACCESS.get("agent", [])
        )
    snapshot = await get_workspace_credit_snapshot(db, workspace)
    return _quote_payload(
        user=user,
        entitled=entitled,
        available_credits=snapshot["available"],
        reserved_credits=snapshot["reserved"],
        plan=plan,
    )


def _quote_payload(
    *,
    user: User,
    entitled: bool,
    available_credits: int,
    reserved_credits: int,
    plan: str,
) -> dict:
    """组装唯一报价结构，避免 Web 与 App 出现字段差异。"""

    sufficient_credits = available_credits >= AGENT_RUN_COST
    blocking_code: str | None = None
    blocking_reason: str | None = None
    if not entitled:
        blocking_code = "plan_required"
        blocking_reason = "AI 智能助手仅限 Standard 及以上套餐使用"
    elif not sufficient_credits:
        blocking_code = "insufficient_credits"
        blocking_reason = "积分不足，请充值后再开始处理"

    return {
        "action": "agent_run",
        "feature": "agent",
        "estimated_credits": AGENT_RUN_COST,
        "available_credits": max(0, int(available_credits)),
        "reserved_credits": max(0, int(reserved_credits)),
        "plan": plan,
        "entitled": entitled,
        "sufficient_credits": sufficient_credits,
        "can_execute": entitled and sufficient_credits,
        "blocking_code": blocking_code,
        "blocking_reason": blocking_reason,
    }
