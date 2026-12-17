"""Agent 任务提交前的套餐与积分报价。"""

from app.core.access_control import check_feature_access
from app.models.user import User


# 普通 Agent 对话每次固定消耗 1 积分；媒体生成使用各自独立报价。
AGENT_RUN_COST = 1


def build_agent_quote(user: User) -> dict:
    """返回无副作用的 Agent 执行报价和执行资格。"""

    entitled = check_feature_access(user, "agent")
    available_credits = max(0, int(user.credits or 0))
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
        "available_credits": available_credits,
        "plan": user.plan,
        "entitled": entitled,
        "sufficient_credits": sufficient_credits,
        "can_execute": entitled and sufficient_credits,
        "blocking_code": blocking_code,
        "blocking_reason": blocking_reason,
    }
