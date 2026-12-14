"""营销 Agent 真实利润查询工具测试。"""

from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_profit import (
    MarketingAdMetricDailyFact,
    MarketingCommerceOrderFact,
)
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.services.ai.agent_orchestrator import AgentOrchestrator


@pytest.mark.asyncio
async def test_marketing_agent_can_read_deterministic_profit_summary(
    db_session,
    auth_headers,
):
    user = (
        await db_session.execute(select(User).where(User.email == "test@example.com"))
    ).scalar_one()
    membership = (
        await db_session.execute(
            select(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
        )
    ).scalar_one()
    campaign = MarketingCampaign(
        user_id=user.id,
        workspace_id=membership.workspace_id,
        title="Agent 利润活动",
        product_id=None,
        market="US",
        language="en",
        platform="youtube",
    )
    db_session.add(campaign)
    await db_session.flush()
    db_session.add_all(
        [
            MarketingAdMetricDailyFact(
                user_id=user.id,
                workspace_id=membership.workspace_id,
                provider="youtube",
                source="youtube_ads_api",
                account_id="1234567890",
                campaign_external_id="campaign-agent",
                ad_group_external_id="adgroup-agent",
                ad_external_id="ad-agent",
                creative_id="creative-agent",
                marketing_campaign_id=campaign.id,
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                spend=Decimal("40"),
                spend_base=Decimal("40"),
            ),
            MarketingCommerceOrderFact(
                user_id=user.id,
                workspace_id=membership.workspace_id,
                channel="shopify",
                external_order_id="agent-order-1",
                order_created_at=datetime(
                    2026, 12, 13, 10, tzinfo=timezone.utc
                ),
                report_date=date(2026, 12, 13),
                currency="USD",
                base_currency="USD",
                exchange_rate=Decimal("1"),
                gross_revenue=Decimal("200"),
                net_revenue=Decimal("200"),
                variable_profit_before_ads=Decimal("100"),
                attribution_type="confirmed",
                attribution_status="attributed",
                marketing_campaign_id=campaign.id,
                creative_id="creative-agent",
                data_quality="complete",
            ),
        ]
    )
    await db_session.commit()

    orchestrator = AgentOrchestrator(
        user,
        db_session,
        workspace="marketing",
        workspace_id=membership.workspace_id,
    )
    tool_names = {
        item["function"]["name"]
        for item in orchestrator.tools_for_workspace("昨天投放利润怎么样")
    }
    result = await orchestrator._do_get_marketing_profit_summary(
        {"from": "2026-12-13", "to": "2026-12-13"}
    )

    assert "get_marketing_profit_summary" in tool_names
    assert result["status"] == "success"
    assert result["data"]["totals"]["contribution_profit"] == 60.0
    assert result["data"]["formula_version"] == "profit-v1"
