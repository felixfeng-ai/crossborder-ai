"""生产运营指标与告警阈值测试。"""

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.models.agent_task import AgentTask
from app.models.user import User
from app.services import scheduler as scheduler_module
from app.services.ops_metrics import collect_ops_metrics


async def _user_and_tasks(db_session):
    user = User(
        email=f"metrics-{uuid.uuid4().hex[:8]}@example.com",
        username=f"metrics-{uuid.uuid4().hex[:8]}",
        password_hash="x",
        credits=30,
    )
    db_session.add(user)
    await db_session.flush()
    now = datetime.now(timezone.utc)
    failed_tasks = [
        AgentTask(
            user_id=user.id,
            task_type="agent_run",
            status="failed",
            input='{"instruction":"失败任务"}',
            error="provider timeout",
            created_at=now - timedelta(minutes=5 + index),
            cost=1,
        )
        for index in range(5)
    ]
    db_session.add_all(
        [
            AgentTask(
                user_id=user.id,
                task_type="agent_run",
                status="pending",
                input='{"instruction":"等待过久"}',
                created_at=now - timedelta(minutes=30),
                cost=1,
            ),
            *failed_tasks,
            AgentTask(
                user_id=user.id,
                task_type="agent_run",
                status="succeeded",
                input='{"instruction":"成功任务"}',
                created_at=now - timedelta(minutes=2),
                cost=1,
            ),
        ]
    )
    await db_session.commit()
    return user


@pytest.mark.asyncio
async def test_collect_ops_metrics_flags_backlog_and_failures(db_session):
    await _user_and_tasks(db_session)

    metrics = await collect_ops_metrics(db_session)

    assert metrics["agent"]["pending"] == 1
    assert metrics["agent"]["failed_24h"] == 5
    assert metrics["agent"]["succeeded_24h"] == 1
    assert metrics["agent"]["oldest_pending_minutes"] >= 30
    assert {alert["code"] for alert in metrics["alerts"]} >= {
        "agent_backlog",
        "agent_failures",
    }


@pytest.mark.asyncio
async def test_scheduler_emits_ops_alerts(monkeypatch):
    emitted: list[tuple[str, str]] = []

    async def fake_snapshot():
        return {
            "alerts": [
                {
                    "code": "agent_backlog",
                    "severity": "warning",
                    "message": "Agent 队列积压",
                }
            ]
        }

    monkeypatch.setattr(
        scheduler_module,
        "_collect_ops_snapshot",
        fake_snapshot,
    )
    monkeypatch.setattr(
        scheduler_module,
        "emit_alert",
        lambda message, **kwargs: emitted.append(
            (message, kwargs.get("level", "warning"))
        ),
    )

    await scheduler_module.SchedulerService()._emit_ops_alerts()

    assert emitted == [("Agent 队列积压", "warning")]


@pytest.mark.asyncio
async def test_ops_metrics_endpoint_is_admin_only(client):
    normal = await client.post(
        "/api/v1/auth/register",
        json={
            "email": f"metrics-user-{uuid.uuid4().hex[:8]}@example.com",
            "username": f"metrics-user-{uuid.uuid4().hex[:8]}",
            "password": "testpass123",
        },
    )
    assert normal.status_code == 201
    denied = await client.get(
        "/api/v1/admin/ops-metrics",
        headers={
            "Authorization": f"Bearer {normal.json()['access_token']}",
        },
    )
    assert denied.status_code == 403

    admin = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "admin@veyaship.com",
            "username": "metrics-admin",
            "password": "testpass123",
        },
    )
    assert admin.status_code == 201
    allowed = await client.get(
        "/api/v1/admin/ops-metrics",
        headers={
            "Authorization": f"Bearer {admin.json()['access_token']}",
        },
    )
    assert allowed.status_code == 200, allowed.text
    assert "agent" in allowed.json()
