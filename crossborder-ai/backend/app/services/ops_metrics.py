"""生产运营指标快照与阈值判断。"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.action_run import ActionRun
from app.models.agent_task import AgentTask
from app.models.billing_reconciliation_case import BillingReconciliationCase
from app.models.payment import PaymentInvoice, PaymentStatus


def _as_utc(value: datetime | None) -> datetime | None:
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


async def collect_ops_metrics(
    db: AsyncSession,
    *,
    now: datetime | None = None,
) -> dict:
    """读取可行动指标；告警只基于真实数据库状态，不使用估算值。"""

    current = now or datetime.now(timezone.utc)
    since = current - timedelta(hours=24)
    agent_rows = (
        await db.execute(
            select(AgentTask.status, func.count())
            .where(AgentTask.created_at >= since)
            .group_by(AgentTask.status)
        )
    ).all()
    agent_counts = {str(status): int(count) for status, count in agent_rows}
    pending_count = (
        await db.scalar(
            select(func.count()).select_from(AgentTask).where(
                AgentTask.status == "pending"
            )
        )
        or 0
    )
    oldest_pending = (
        await db.scalar(
            select(func.min(AgentTask.created_at)).where(
                AgentTask.status == "pending"
            )
        )
    )
    oldest_pending_at = _as_utc(oldest_pending)
    oldest_pending_minutes = (
        max(0, int((current - oldest_pending_at).total_seconds() // 60))
        if oldest_pending_at is not None
        else 0
    )
    failed_actions = (
        await db.scalar(
            select(func.count()).select_from(ActionRun).where(
                ActionRun.status.in_(("retryable_failed", "blocked"))
            )
        )
        or 0
    )
    open_billing_cases = (
        await db.scalar(
            select(func.count())
            .select_from(BillingReconciliationCase)
            .where(BillingReconciliationCase.status == "open")
        )
        or 0
    )
    failed_payments_24h = (
        await db.scalar(
            select(func.count()).select_from(PaymentInvoice).where(
                PaymentInvoice.status == PaymentStatus.FAILED,
                PaymentInvoice.created_at >= since,
            )
        )
        or 0
    )

    alerts: list[dict[str, str]] = []
    if pending_count >= 20 or oldest_pending_minutes >= 10:
        alerts.append(
            {
                "code": "agent_backlog",
                "severity": "warning",
                "message": (
                    f"Agent 队列积压：pending={pending_count}, "
                    f"oldest={oldest_pending_minutes}min"
                ),
            }
        )
    if agent_counts.get("failed", 0) >= 5:
        alerts.append(
            {
                "code": "agent_failures",
                "severity": "error",
                "message": (
                    f"24 小时 Agent 失败 {agent_counts.get('failed', 0)} 次"
                ),
            }
        )
    if failed_actions > 0:
        alerts.append(
            {
                "code": "action_failures",
                "severity": "warning",
                "message": f"存在 {failed_actions} 个待恢复动作",
            }
        )
    if open_billing_cases > 0:
        alerts.append(
            {
                "code": "billing_reconciliation_open",
                "severity": "error",
                "message": f"存在 {open_billing_cases} 个未结案账务差异",
            }
        )
    if failed_payments_24h > 0:
        alerts.append(
            {
                "code": "payment_failures",
                "severity": "warning",
                "message": f"24 小时支付失败 {failed_payments_24h} 次",
            }
        )

    return {
        "generated_at": current.isoformat(),
        "agent": {
            "pending": pending_count,
            "running": agent_counts.get("running", 0),
            "succeeded_24h": agent_counts.get("succeeded", 0),
            "failed_24h": agent_counts.get("failed", 0),
            "cancelled_24h": agent_counts.get("cancelled", 0),
            "oldest_pending_minutes": oldest_pending_minutes,
        },
        "actions": {
            "needs_recovery": failed_actions,
        },
        "billing": {
            "open_reconciliation_cases": open_billing_cases,
            "failed_payments_24h": failed_payments_24h,
        },
        "alerts": alerts,
    }
