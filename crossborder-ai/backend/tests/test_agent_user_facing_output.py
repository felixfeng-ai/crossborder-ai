"""Agent 最终回答与工具上下文不得向卖家泄露内部字段。"""

import json

from app.services.agent_context import build_system_prompt
from app.services.agent_result_state import sanitize_user_facing_agent_text
from app.services.ai.agent_orchestrator import AgentOrchestrator


def test_final_reply_hides_internal_levels_ids_and_paths():
    """模型即使复述内部字段，后端最终回答也要转换成业务中文。"""

    raw = "\n".join(
        [
            "| 优先级 | 事项 | 状态 | 建议动作 |",
            "| --- | --- | --- | --- |",
            "| 🔴 error | Listing 合规阻断（Amazon） | 命中合规规则 | 修改违规 Listing 后重新执行合规审查 |",
            "- 商品 ID：46e5ddf2-b7f3-4af9-9519-c2980585144b",
            "- 详情链接：/app/products/46e5ddf2-b7f3-4af9-9519-c2980585144b",
            "无 critical 和 warning 级预警。需要我现在处理吗？",
        ]
    )

    text = sanitize_user_facing_agent_text(raw)

    assert "🔴 需立即处理" in text
    assert "目前没有其他需要立即处理或关注的事项。需要我现在处理吗？" in text
    for forbidden in (
        "critical",
        "error",
        "warning",
        "info",
        "46e5ddf2-b7f3-4af9-9519-c2980585144b",
        "/app/",
        "商品 ID",
        "详情链接",
    ):
        assert forbidden not in text


def test_operations_digest_tool_context_only_contains_user_facing_fields():
    """交给模型的经营预警上下文不再包含等级枚举、主键和内部路由。"""

    product_id = "46e5ddf2-b7f3-4af9-9519-c2980585144b"
    result = {
        "action": "get_operations_digest",
        "status": "success",
        "summary": "1 项经营预警，1 项需要立即处理",
        "data": {
            "total": 1,
            "highest_severity": "error",
            "severity_counts": {
                "critical": 0,
                "error": 1,
                "warning": 0,
                "info": 0,
            },
            "headline": "1 项经营预警，1 项需要立即处理",
            "priority_items": [
                {
                    "id": "alert-1",
                    "product_id": product_id,
                    "variant_id": "variant-1",
                    "sku": "SKU-1",
                    "alert_type": "listing_blocked",
                    "severity": "error",
                    "title": "Listing 合规阻断（Amazon）",
                    "message": "命中合规规则，复审前不能发布",
                    "suggested_action": "修改违规 Listing 后重新执行合规审查",
                    "action_href": f"/app/products/{product_id}",
                }
            ],
        },
        "links": [{"label": "查看运营预警", "href": "/app/operations"}],
    }

    payload = json.loads(
        AgentOrchestrator._tool_result_content(
            "get_operations_digest",
            result,
        )
    )
    encoded = json.dumps(payload, ensure_ascii=False)

    assert payload["data"]["事项"][0] == {
        "优先级": "需立即处理",
        "事项": "Listing 合规阻断（Amazon）",
        "当前问题": "命中合规规则，复审前不能发布",
        "建议动作": "修改违规 Listing 后重新执行合规审查",
    }
    for forbidden in (
        product_id,
        "/app/",
        '"severity"',
        '"product_id"',
        '"action_href"',
        "warning",
        "critical",
        "error",
    ):
        assert forbidden not in encoded


def test_system_prompt_sets_user_facing_output_boundary():
    """系统提示明确禁止输出内部字段、UUID 和页面路径。"""

    prompt = build_system_prompt("general")

    assert "不得原样输出内部字段名" in prompt
    assert "数据库 UUID" in prompt
    assert "需立即处理 / 需要关注 / 一般提醒" in prompt
