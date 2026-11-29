"""按商品类型生成确定性的出海验证计划。"""

from decimal import Decimal
from typing import Any


PRODUCT_TYPE_LABELS = {
    "hardware": "高客单硬件",
    "physical_product": "普通实体商品",
    "beauty": "美妆个护",
    "fashion": "服装配饰",
    "software": "软件产品",
    "service": "B2B 服务",
    "other": "其他产品",
}

PRIMARY_ACTIONS = {
    "hardware": "可退款预订",
    "physical_product": "预购或购买",
    "beauty": "样品申请或预购",
    "fashion": "等待名单或预购",
    "software": "试用激活或预约演示",
    "service": "预约咨询或试点申请",
    "other": "等待名单",
}

EVIDENCE_LEVELS = {
    "interest": ("E2", "意向"),
    "lead": ("E2", "意向"),
    "refundable_reservation": ("E3", "承诺"),
    "sample_request": ("E3", "承诺"),
    "trial_activation": ("E3", "承诺"),
    "consultation": ("E3", "承诺"),
    "preorder": ("E3", "承诺"),
    "purchase": ("E4", "付费"),
}

REQUIRED_ASSETS = {
    "hardware": ["真实样机视频", "尺寸与材质", "认证或交付计划", "退款规则"],
    "physical_product": ["真实商品图", "使用场景", "价格与运费", "交付时间"],
    "beauty": ["真实质地展示", "成分与适用人群", "样品规则", "合规说明"],
    "fashion": ["真实上身图", "尺码与材质", "退换规则", "交付时间"],
    "software": ["真实产品录屏", "核心工作流", "试用限制", "数据与隐私说明"],
    "service": ["服务范围", "交付案例", "资格要求", "报价边界"],
    "other": ["真实产品演示", "价格与承诺边界", "交付条件"],
}


def _creative_angles(product_name: str, target_customer: str) -> list[dict[str, str]]:
    """生成三个可独立测试、但都基于真实产品证据的创意方向。"""

    return [
        {
            "id": "problem_scene",
            "name": "痛点与问题场景",
            "message": f"先呈现{target_customer}当前遇到的具体问题，再引出{product_name}。",
            "proof": "需要使用真实问题场景，不夸大焦虑或结果。",
        },
        {
            "id": "product_demo",
            "name": "产品能力与真实演示",
            "message": f"用连续镜头展示{product_name}如何完成核心任务。",
            "proof": "必须使用真实产品、原型或可验证录屏。",
        },
        {
            "id": "outcome_scene",
            "name": "使用结果与具体场景",
            "message": f"展示{target_customer}使用{product_name}后的具体工作或生活变化。",
            "proof": "结果描述必须可由产品事实支持，不虚构证言。",
        },
    ]


def build_market_validation_plan(
    *,
    product_name: str,
    product_type: str,
    market: str,
    target_customer: str,
    hypothesis: str,
    evidence_target: str,
    test_budget: Decimal,
    test_budget_currency: str,
) -> dict[str, Any]:
    """生成与商品类型和证据目标一致的可审阅验证计划。"""

    evidence_level, evidence_name = EVIDENCE_LEVELS[evidence_target]
    primary_action = PRIMARY_ACTIONS[product_type]
    budget_text = f"{test_budget_currency} {test_budget:.2f}"
    return {
        "product_type_label": PRODUCT_TYPE_LABELS[product_type],
        "evidence_level": evidence_level,
        "evidence_name": evidence_name,
        "primary_action": primary_action,
        "creative_angles": _creative_angles(product_name, target_customer),
        "required_assets": REQUIRED_ASSETS[product_type],
        "budget_guidance": {
            "ceiling": budget_text,
            "rule": "达到最低证据样本后先复盘，不因为短期点击便宜而自动加预算。",
        },
        "decision_rules": {
            "continue": (
                f"连续两组素材在 {market} 产生稳定的 {primary_action} 证据，"
                "且单个有效证据成本低于可承受 CAC。"
            ),
            "adjust": (
                "只有单一创意产生结果，或用户理解产品但不愿行动时，"
                "调整目标人群、卖点或承接动作后重测。"
            ),
            "stop": (
                "达到预算上限后仍没有合格意向，或用户反馈持续否定核心价值时停止。"
            ),
        },
        "stop_condition": (
            f"花费达到 {budget_text} 仍没有形成 {evidence_level} 级证据，"
            "或连续两轮只得到低质量点击。"
        ),
        "hypothesis": hypothesis,
        "validation_page": {
            "primary_action": primary_action,
            "must_include": [
                "真实产品事实",
                "价格与交付条件",
                "退款或退出规则",
                "隐私与联系说明",
            ],
        },
    }

