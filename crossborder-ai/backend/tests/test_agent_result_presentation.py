"""Agent 结构化结果展示契约测试。"""

from types import SimpleNamespace

import pytest

from app.services.ai import agent_orchestrator as orchestrator_module
from app.services.ai.agent_orchestrator import AgentOrchestrator


def _plan_payload(product_name: str = "智能宠物饮水机") -> dict:
    return {
        "title": f"{product_name}营销方案",
        "product_name": product_name,
        "objective": "促进成交",
        "platform": "tiktok",
        "market": "US",
        "language": "zh",
        "campaign_goal": "提升首购",
        "audience": "关注宠物饮水卫生的美国养宠家庭",
        "positioning": "用可验证的过滤和水流体验建立信任",
        "value_props": ["安静运行", "易拆洗"],
        "channel_plan": [],
        "content_plan": [],
        "launch_steps": ["此处是一段只应留在结构化数据里的超长执行说明"],
        "metrics": ["CTR", "CVR"],
        "assumptions": ["以真实商品参数为准"],
    }


@pytest.mark.asyncio
async def test_marketing_plan_returns_presentation_and_short_summary(monkeypatch):
    """营销方案完整数据留在步骤中，默认摘要必须是短状态句。"""

    async def fake_generate_plan(**_kwargs):
        return _plan_payload()

    monkeypatch.setattr(
        orchestrator_module,
        "generate_marketing_campaign_plan",
        fake_generate_plan,
    )
    orchestrator = AgentOrchestrator(
        user=None,
        db=None,
        workspace="marketing",
    )

    result = await orchestrator._execute_step(
        "create_marketing_campaign_plan",
        {"product_name": "智能宠物饮水机", "platform": "tiktok", "market": "US"},
    )

    assert result["presentation"]["kind"] == "marketing_plan"
    assert "营销方案已生成" in result["presentation"]["headline"]
    assert result["summary"].startswith("营销方案已生成")
    assert len(result["summary"]) < 100
    assert result["data"]["plan"]["product_name"] == "智能宠物饮水机"
    assert "此处是一段只应留在结构化数据里的超长执行说明" in result["data"]["raw_markdown"]


def test_marketing_plan_model_context_is_compact():
    """返回给模型的工具上下文不得包含完整方案 Markdown 与长执行细节。"""

    plan = _plan_payload()
    result = {
        "action": "create_marketing_campaign_plan",
        "status": "success",
        "summary": "营销方案已生成：智能宠物饮水机营销方案",
        "presentation": {
            "kind": "marketing_plan",
            "headline": "营销方案已生成，待确认素材制作",
        },
        "links": [
            {
                "label": "继续制作营销素材",
                "href": "/app/marketing-agent",
                "variant": "primary",
            }
        ],
        "data": {
            "plan": plan,
            "raw_markdown": "# 完整方案\n此处是一段只应留在结构化数据里的超长执行说明",
            "campaign_id": "",
        },
    }

    context = AgentOrchestrator._tool_result_content(
        "create_marketing_campaign_plan",
        result,
    )

    assert "marketing_plan" in context
    assert "智能宠物饮水机" in context
    assert "关注宠物饮水卫生的美国养宠家庭" in context
    assert "超长执行说明" not in context
    assert "# 完整方案" not in context
    assert "不要复述" in context


@pytest.mark.asyncio
async def test_marketing_video_plan_returns_structured_card_fields(monkeypatch):
    """视频方案步骤应返回前端制作方案卡所需的真实字段。"""

    fake_project = SimpleNamespace(
        id="11111111-1111-4111-8111-111111111111",
        title="保温杯 15 秒 TikTok 方案",
        product_name="车载保温杯",
        idea="突出 500ml 便携和车载场景",
        platform="tiktok",
        market="US",
        language="en",
        duration=15,
        template_id="presenter_demo",
        quality_tier="draft",
        style_preset="commerce_showcase",
        status="brief_ready",
        credits_charged=0,
    )

    async def fake_create_marketing_plan_project(*_args, **_kwargs):
        return fake_project, 30

    monkeypatch.setattr(
        orchestrator_module.agent_capability_service,
        "create_marketing_plan_project",
        fake_create_marketing_plan_project,
    )
    orchestrator = AgentOrchestrator(
        user=None,
        db=None,
        workspace="marketing",
    )

    result = await orchestrator._execute_step(
        "create_marketing_video_plan",
        {
            "source_asset_id": "asset-1",
            "product_name": "车载保温杯",
            "idea": "突出车载和便携",
            "platform": "tiktok",
            "market": "US",
        },
    )

    assert result["presentation"]["kind"] == "marketing_video_plan"
    assert result["data"]["platform"] == "tiktok"
    assert result["data"]["market"] == "US"
    assert result["data"]["product_name"] == "车载保温杯"
    assert result["data"]["estimated_credits"] == 30
    assert result["data"]["render_started"] is False
    assert result["data"]["status"] == "brief_ready"


@pytest.mark.asyncio
async def test_pending_image_generation_returns_cost_quote_presentation():
    """待确认的图片任务必须返回结构化积分报价。"""

    orchestrator = AgentOrchestrator(
        user=None,
        db=None,
        workspace="marketing",
    )

    result = await orchestrator._execute_step(
        "generate_image_asset",
        {
            "prompt": "生成一张车载保温杯主图",
            "mode": "product_scene",
            "quality_tier": "standard",
            "confirmed": False,
        },
    )

    assert result["status"] == "success"
    assert result["presentation"]["kind"] == "cost_quote"
    assert result["data"]["estimated_credits"] > 0
    assert result["data"]["requires_confirmation"] is True
