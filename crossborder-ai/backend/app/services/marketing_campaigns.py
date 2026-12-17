"""营销活动的统一序列化与验证实验关联构造。"""

import json

from app.models.marketing_campaign import MarketingCampaign
from app.models.market_validation import MarketValidationExperiment


def serialize_campaign(campaign: MarketingCampaign) -> dict:
    """把营销活动转换为前端稳定结构。"""

    try:
        brief = json.loads(campaign.brief_json or "{}")
    except (json.JSONDecodeError, TypeError):
        brief = {}
    return {
        "id": str(campaign.id),
        "product_id": str(campaign.product_id) if campaign.product_id else None,
        "title": campaign.title,
        "objective": campaign.objective,
        "platform": campaign.platform,
        "market": campaign.market,
        "language": campaign.language,
        "status": campaign.status,
        "budget_credits": campaign.budget_credits,
        "spent_credits": campaign.spent_credits,
        "brief": brief if isinstance(brief, dict) else {},
        "created_at": str(campaign.created_at),
        "updated_at": str(campaign.updated_at),
    }


def build_validation_campaign(
    experiment: MarketValidationExperiment,
    *,
    user_id,
    workspace_id,
) -> MarketingCampaign:
    """由验证实验构造唯一可关联的营销活动草稿。"""

    platform = {
        "meta": "meta",
        "youtube": "youtube",
        "both": "meta_youtube",
    }.get(experiment.primary_channel, experiment.primary_channel)
    brief = {
        "validation_experiment_id": str(experiment.id),
        "product_name": experiment.product_name,
        "hypothesis": experiment.hypothesis,
        "target_customer": experiment.target_customer,
        "evidence_target": experiment.evidence_target,
        "test_budget": float(experiment.test_budget),
        "test_budget_currency": experiment.test_budget_currency,
    }
    return MarketingCampaign(
        user_id=user_id,
        workspace_id=workspace_id,
        product_id=experiment.product_id,
        title=f"{experiment.product_name} · {experiment.market} 出海验证",
        objective="market_validation",
        platform=platform,
        market=experiment.market,
        language=experiment.language,
        status="planning",
        budget_credits=0,
        brief_json=json.dumps(brief, ensure_ascii=False, sort_keys=True),
    )
