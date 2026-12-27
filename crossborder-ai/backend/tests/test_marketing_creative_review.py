"""营销素材复盘与效果回流测试。"""

from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.models.marketing_analytics import MarketingDecisionRecommendation
from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_profit import (
    MarketingAdMetricDailyFact,
    MarketingCommerceOrderFact,
)
from app.models.user import User
from app.models.workspace import Workspace
from app.models.agent_work import WorkItem


async def _register(client, db_session, email: str):
    response = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@", 1)[0],
            "password": "testpass123",
        },
    )
    assert response.status_code == 201
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    workspace = (
        await db_session.execute(
            select(Workspace).where(
                Workspace.owner_user_id == user.id,
                Workspace.type == "personal",
            )
        )
    ).scalar_one()
    return (
        {"Authorization": f"Bearer {response.json()['access_token']}"},
        user,
        workspace,
    )


@pytest.mark.asyncio
async def test_creative_review_run_is_idempotent_and_accept_creates_work_item(
    client,
    db_session,
):
    headers, user, workspace = await _register(
        client,
        db_session,
        "creative-review@example.com",
    )
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=workspace.id,
        title="圣诞香薰素材活动",
        platform="tiktok",
        market="US",
        status="active",
    )
    db_session.add(campaign)
    await db_session.flush()
    report_date = date(2026, 12, 27)
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace.id,
                provider="meta",
                source="meta_ads",
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                spend=Decimal("100"),
                spend_base=Decimal("100"),
                creative_id="creative-winner",
                marketing_campaign_id=campaign.id,
                exchange_rate=Decimal("1"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace.id,
                channel="shopify",
                external_order_id="order-winner",
                order_created_at=datetime(2026, 12, 27, 10, tzinfo=timezone.utc),
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                gross_revenue=Decimal("260"),
                net_revenue=Decimal("260"),
                variable_profit_before_ads=Decimal("142"),
                marketing_campaign_id=campaign.id,
                creative_id="creative-winner",
                attribution_type="confirmed",
                attribution_status="attributed",
                data_quality="complete",
            ),
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace.id,
                provider="meta",
                source="meta_ads",
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                spend=Decimal("120"),
                spend_base=Decimal("120"),
                creative_id="creative-loser",
                marketing_campaign_id=campaign.id,
                exchange_rate=Decimal("1"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace.id,
                channel="shopify",
                external_order_id="order-loser",
                order_created_at=datetime(2026, 12, 27, 11, tzinfo=timezone.utc),
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                gross_revenue=Decimal("55"),
                net_revenue=Decimal("55"),
                variable_profit_before_ads=Decimal("102"),
                marketing_campaign_id=campaign.id,
                creative_id="creative-loser",
                attribution_type="confirmed",
                attribution_status="attributed",
                data_quality="complete",
            ),
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=workspace.id,
                provider="meta",
                source="meta_ads",
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                spend=Decimal("8"),
                spend_base=Decimal("8"),
                creative_id="creative-small",
                marketing_campaign_id=campaign.id,
                exchange_rate=Decimal("1"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=workspace.id,
                channel="shopify",
                external_order_id="order-small",
                order_created_at=datetime(2026, 12, 27, 12, tzinfo=timezone.utc),
                report_date=report_date,
                base_currency="USD",
                currency="USD",
                gross_revenue=Decimal("12"),
                net_revenue=Decimal("12"),
                variable_profit_before_ads=Decimal("10"),
                marketing_campaign_id=campaign.id,
                creative_id="creative-small",
                attribution_type="confirmed",
                attribution_status="attributed",
                data_quality="incomplete",
                warnings_json='["missing_cost"]',
            ),
        ]
    )
    await db_session.commit()

    run = await client.post(
        "/api/v1/marketing/creative-reviews/run",
        headers=headers,
        json={"from": "2026-12-21", "to": "2026-12-27"},
    )
    assert run.status_code == 200
    assert run.json()["created"] == 3

    second = await client.post(
        "/api/v1/marketing/creative-reviews/run",
        headers=headers,
        json={"from": "2026-12-21", "to": "2026-12-27"},
    )
    assert second.status_code == 200
    assert second.json()["created"] == 0
    assert second.json()["updated"] == 3

    listed = await client.get(
        "/api/v1/marketing/creative-reviews",
        headers=headers,
        params={"from": "2026-12-21", "to": "2026-12-27"},
    )
    assert listed.status_code == 200
    decisions = listed.json()["items"]
    types = {item["decision_type"] for item in decisions}
    assert types == {"creative_continue", "creative_rework", "creative_next_test"}

    accepted_id = next(
        item["id"]
        for item in decisions
        if item["decision_type"] == "creative_rework"
    )
    accepted = await client.post(
        f"/api/v1/marketing/creative-reviews/{accepted_id}/accept",
        headers=headers,
    )
    assert accepted.status_code == 200
    assert accepted.json()["status"] == "accepted"
    assert accepted.json()["work_item_id"]
    work_item = await db_session.get(
        WorkItem,
        __import__("uuid").UUID(accepted.json()["work_item_id"]),
    )
    assert work_item is not None
    assert work_item.kind == "marketing_creative_review"
    assert work_item.workspace_id == workspace.id


@pytest.mark.asyncio
async def test_scheduler_registers_weekly_creative_review_job():
    """周素材复盘必须注册为独立定时任务，不能依赖页面打开触发。"""

    from app.services.scheduler import SchedulerService

    service = SchedulerService()
    job_ids: list[str] = []

    class FakeScheduler:
        running = False

        def add_job(self, func, trigger, *, id, replace_existing, **kwargs):
            job_ids.append(id)

        def start(self):
            self.running = True

    service.scheduler = FakeScheduler()
    await service.start()

    assert "marketing_creative_review_weekly" in job_ids


@pytest.mark.asyncio
async def test_creative_review_weekly_uses_dedicated_lock(monkeypatch):
    """多 Worker 部署时只允许一个实例执行周复盘。"""

    from app.services.scheduler import SchedulerService

    service = SchedulerService()
    captured: list[str] = []

    async def fake_lock(lock_key, job):
        captured.append(lock_key)

    monkeypatch.setattr(service, "_run_with_lock", fake_lock)
    await service._run_creative_reviews_locked()

    assert captured == ["marketing_creative_review_weekly"]
