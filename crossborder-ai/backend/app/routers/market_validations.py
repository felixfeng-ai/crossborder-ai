"""出海机会验证实验接口。"""

import hashlib
import json
import secrets
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import desc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.marketing_campaign import MarketingCampaign
from app.models.market_validation import MarketValidationExperiment
from app.models.product import Product
from app.models.user import User
from app.models.validation_evidence import (
    ValidationDecisionSnapshot,
    ValidationEvidenceEvent,
    ValidationLandingPage,
)
from app.services.market_validation_evidence import (
    build_validation_decision,
    serialize_decision_snapshot,
    serialize_evidence_event,
    serialize_landing_page,
    summarize_validation_evidence,
)
from app.services.market_validation_plan import build_market_validation_plan
from app.services.market_validation_delivery import summarize_validation_delivery
from app.services.marketing_campaigns import (
    build_validation_campaign,
    serialize_campaign,
)
from app.services.workspace_scope import workspace_access_filter


router = APIRouter(prefix="/market-validations", tags=["出海验证"])

ProductType = Literal[
    "hardware",
    "physical_product",
    "beauty",
    "fashion",
    "software",
    "service",
    "other",
]
EvidenceTarget = Literal[
    "interest",
    "lead",
    "refundable_reservation",
    "sample_request",
    "trial_activation",
    "consultation",
    "preorder",
    "purchase",
]
PrimaryChannel = Literal["meta", "youtube", "both"]
ManualEvidenceEventType = Literal[
    "lead",
    "consultation_request",
    "sample_request",
    "trial_activation",
    "refundable_reservation",
    "preorder",
    "purchase",
]
LANDING_CTA_TYPES = {
    "interest",
    "lead",
    "refundable_reservation",
    "sample_request",
    "trial_activation",
    "consultation",
    "preorder",
    "purchase",
}


class MarketValidationCreate(BaseModel):
    """创建验证实验的输入。"""

    product_id: str | None = None
    product_name: str = Field(min_length=1, max_length=500)
    product_type: ProductType
    market: str = Field(min_length=2, max_length=50)
    language: str = Field(min_length=2, max_length=30)
    price_amount: Decimal = Field(ge=0, le=10_000_000)
    price_currency: str = Field(default="USD", min_length=3, max_length=8)
    target_customer: str = Field(min_length=2, max_length=2000)
    hypothesis: str = Field(min_length=5, max_length=4000)
    evidence_target: EvidenceTarget
    primary_channel: PrimaryChannel = "both"
    test_budget: Decimal = Field(gt=0, le=10_000_000)
    test_budget_currency: str = Field(default="USD", min_length=3, max_length=8)

    @field_validator("price_currency", "test_budget_currency")
    @classmethod
    def normalize_currency(cls, value: str) -> str:
        """币种统一使用大写编码。"""

        return value.strip().upper()


class MarketValidationUpdate(BaseModel):
    """计划态修改验证实验的增量输入。"""

    product_id: str | None = None
    product_name: str | None = Field(default=None, min_length=1, max_length=500)
    product_type: ProductType | None = None
    market: str | None = Field(default=None, min_length=2, max_length=50)
    language: str | None = Field(default=None, min_length=2, max_length=30)
    price_amount: Decimal | None = Field(default=None, ge=0, le=10_000_000)
    price_currency: str | None = Field(default=None, min_length=3, max_length=8)
    target_customer: str | None = Field(default=None, min_length=2, max_length=2000)
    hypothesis: str | None = Field(default=None, min_length=5, max_length=4000)
    evidence_target: EvidenceTarget | None = None
    primary_channel: PrimaryChannel | None = None
    test_budget: Decimal | None = Field(default=None, gt=0, le=10_000_000)
    test_budget_currency: str | None = Field(
        default=None, min_length=3, max_length=8
    )

    @field_validator("price_currency", "test_budget_currency")
    @classmethod
    def normalize_optional_currency(cls, value: str | None) -> str | None:
        """可选币种统一转为大写编码。"""

        return value.strip().upper() if value is not None else None


class ValidationLandingPageUpsert(BaseModel):
    """生成或更新公开验证页的内容快照。"""

    title: str = Field(min_length=1, max_length=500)
    headline: str = Field(min_length=2, max_length=2000)
    description: str = Field(min_length=5, max_length=5000)
    cta_label: str = Field(min_length=1, max_length=200)
    cta_type: str = Field(min_length=1, max_length=50)
    hero_image_url: str | None = Field(default=None, max_length=3000)
    privacy_note: str = Field(
        default="联系方式仅用于本次产品验证。",
        min_length=1,
        max_length=2000,
    )
    content: dict = Field(default_factory=dict)

    @field_validator("cta_type")
    @classmethod
    def validate_cta_type(cls, value: str) -> str:
        """CTA 类型必须能映射到稳定的证据等级。"""

        normalized = value.strip().lower()
        if normalized not in LANDING_CTA_TYPES:
            raise ValueError("不支持的验证页承接动作")
        return normalized

    @field_validator("hero_image_url")
    @classmethod
    def validate_hero_image_url(cls, value: str | None) -> str | None:
        """客户页面主图只允许受控的 HTTP(S) 地址。"""

        if not value:
            return None
        normalized = value.strip()
        if not normalized:
            return None
        if not normalized.startswith(("https://", "http://")):
            raise ValueError("验证页主图地址必须以 http:// 或 https:// 开头")
        return normalized


class ManualEvidenceCreate(BaseModel):
    """工作区补录平台外证据的输入。"""

    event_type: ManualEvidenceEventType
    occurred_at: datetime | None = None
    value_amount: Decimal | None = Field(default=None, ge=0, le=100_000_000)
    currency: str | None = Field(default=None, min_length=3, max_length=8)
    cost_amount: Decimal | None = Field(default=None, ge=0, le=100_000_000)
    cost_currency: str | None = Field(default=None, min_length=3, max_length=8)
    cost_kind: Literal["ad_spend", "other"] = "ad_spend"
    proof_url: str | None = Field(default=None, max_length=3000)
    note: str | None = Field(default=None, max_length=4000)

    @field_validator("currency", "cost_currency")
    @classmethod
    def normalize_optional_currency(cls, value: str | None) -> str | None:
        """可选币种统一转为大写，避免同币种无法汇总预算。"""

        return value.strip().upper() if value else value

    @field_validator("proof_url")
    @classmethod
    def normalize_proof_url(cls, value: str | None) -> str | None:
        """凭证地址只允许 HTTP(S)，避免伪协议进入展示链路。"""

        if not value:
            return None
        normalized = value.strip()
        if not normalized:
            return None
        if not normalized.startswith(("https://", "http://")):
            raise ValueError("凭证地址必须以 http:// 或 https:// 开头")
        return normalized


def _fingerprint_values(values: dict) -> str:
    """生成幂等冲突检测用的稳定参数哈希。"""

    canonical = json.dumps(
        values,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _fingerprint(payload: MarketValidationCreate) -> str:
    """生成创建实验的幂等指纹。"""

    return _fingerprint_values(payload.model_dump(mode="json"))


def _experiment_fingerprint(record: MarketValidationExperiment) -> str:
    """生成更新实验后的承诺指纹，便于后续幂等审计。"""

    return _fingerprint_values(
        {
            "product_id": str(record.product_id) if record.product_id else None,
            "product_name": record.product_name,
            "product_type": record.product_type,
            "market": record.market,
            "language": record.language,
            "price_amount": float(record.price_amount),
            "price_currency": record.price_currency,
            "target_customer": record.target_customer,
            "hypothesis": record.hypothesis,
            "evidence_target": record.evidence_target,
            "primary_channel": record.primary_channel,
            "test_budget": float(record.test_budget),
            "test_budget_currency": record.test_budget_currency,
        }
    )


def _serialize(record: MarketValidationExperiment) -> dict:
    """输出前端稳定实验契约。"""

    return {
        "id": str(record.id),
        "product_id": str(record.product_id) if record.product_id else None,
        "campaign_id": str(record.campaign_id) if record.campaign_id else None,
        "product_name": record.product_name,
        "product_type": record.product_type,
        "market": record.market,
        "language": record.language,
        "price_amount": float(record.price_amount),
        "price_currency": record.price_currency,
        "target_customer": record.target_customer,
        "hypothesis": record.hypothesis,
        "evidence_target": record.evidence_target,
        "primary_channel": record.primary_channel,
        "test_budget": float(record.test_budget),
        "test_budget_currency": record.test_budget_currency,
        "status": record.status,
        "plan": json.loads(record.plan_json or "{}"),
        "result": json.loads(record.result_json or "{}"),
        "created_at": record.created_at.isoformat(),
        "updated_at": record.updated_at.isoformat(),
    }


async def _owned_experiment(
    db: AsyncSession,
    experiment_id: str,
    user_id: uuid.UUID,
    context: WorkspaceContext,
    *,
    for_update: bool = False,
) -> MarketValidationExperiment:
    """读取当前工作区的验证实验，越权时统一返回不存在。"""

    try:
        parsed_id = uuid.UUID(experiment_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="验证实验不存在") from exc
    query = select(MarketValidationExperiment).where(
        MarketValidationExperiment.id == parsed_id,
        MarketValidationExperiment.user_id == user_id,
        workspace_access_filter(MarketValidationExperiment, context),
    )
    if for_update:
        query = query.with_for_update()
    record = (
        await db.execute(
            query
        )
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=404, detail="验证实验不存在")
    return record


async def _owned_landing_page(
    db: AsyncSession,
    experiment_id: uuid.UUID,
) -> ValidationLandingPage | None:
    """读取实验对应的唯一公开验证页。"""

    return (
        await db.execute(
            select(ValidationLandingPage).where(
                ValidationLandingPage.experiment_id == experiment_id
            )
        )
    ).scalar_one_or_none()


async def _experiment_events(
    db: AsyncSession,
    experiment_id: uuid.UUID,
) -> list[ValidationEvidenceEvent]:
    """按发生时间倒序读取实验的全部证据事件。"""

    return list(
        (
            await db.execute(
                select(ValidationEvidenceEvent)
                .where(ValidationEvidenceEvent.experiment_id == experiment_id)
                .order_by(
                    ValidationEvidenceEvent.occurred_at.desc(),
                    ValidationEvidenceEvent.created_at.desc(),
                )
            )
        ).scalars().all()
    )


async def _latest_decision(
    db: AsyncSession,
    experiment_id: uuid.UUID,
) -> ValidationDecisionSnapshot | None:
    """读取最近一次不可变决策快照。"""

    return (
        await db.execute(
            select(ValidationDecisionSnapshot)
            .where(ValidationDecisionSnapshot.experiment_id == experiment_id)
            .order_by(
                ValidationDecisionSnapshot.created_at.desc(),
                ValidationDecisionSnapshot.id.desc(),
            )
            .limit(1)
        )
    ).scalar_one_or_none()


async def _serialize_detail(
    db: AsyncSession,
    record: MarketValidationExperiment,
) -> dict:
    """输出实验详情，并附带验证页、证据摘要和最近决策。"""

    page = await _owned_landing_page(db, record.id)
    events = await _experiment_events(db, record.id)
    decision = await _latest_decision(db, record.id)
    delivery = await summarize_validation_delivery(db, record)
    summary = summarize_validation_evidence(record, events, delivery)
    payload = _serialize(record)
    product_image_url: str | None = None
    if record.product_id:
        product = await db.get(Product, record.product_id)
        product_image_url = product.main_image_url if product else None
    payload["product_image_url"] = product_image_url
    payload["landing_page"] = serialize_landing_page(page) if page else None
    payload["delivery"] = delivery
    payload["evidence_summary"] = summary
    payload["latest_decision"] = (
        serialize_decision_snapshot(decision) if decision else None
    )
    return payload


@router.get("")
async def list_market_validations(
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """列出当前工作区的验证实验。"""

    records = (
        await db.execute(
            select(MarketValidationExperiment)
            .where(
                MarketValidationExperiment.user_id == current_user.id,
                workspace_access_filter(MarketValidationExperiment, context),
            )
            .order_by(
                desc(MarketValidationExperiment.created_at),
                desc(MarketValidationExperiment.id),
            )
            .limit(100)
        )
    ).scalars().all()
    return {
        "total": len(records),
        "items": [_serialize(item) for item in records],
    }


@router.get("/{experiment_id}")
async def get_market_validation(
    experiment_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """读取单个验证实验和生成的计划。"""

    record = await _owned_experiment(
        db, experiment_id, current_user.id, context
    )
    return await _serialize_detail(db, record)


@router.patch("/{experiment_id}")
async def update_market_validation(
    experiment_id: str,
    payload: MarketValidationUpdate,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """修改计划态实验；启动后锁定目标证据和测试预算。"""

    record = await _owned_experiment(
        db,
        experiment_id,
        current_user.id,
        context,
        for_update=True,
    )
    updates = payload.model_dump(exclude_unset=True)
    locked_fields = {"evidence_target", "test_budget", "test_budget_currency"}
    if record.status != "planned" and locked_fields.intersection(updates):
        raise HTTPException(
            status_code=409,
            detail="实验已启动，目标证据和预算已锁定",
        )

    if "product_id" in updates:
        raw_product_id = updates["product_id"]
        if raw_product_id:
            try:
                product_uuid = uuid.UUID(str(raw_product_id))
            except ValueError as exc:
                raise HTTPException(status_code=400, detail="商品 ID 无效") from exc
            product = (
                await db.execute(
                    select(Product).where(
                        Product.id == product_uuid,
                        Product.user_id == current_user.id,
                        workspace_access_filter(Product, context),
                    )
                )
            ).scalar_one_or_none()
            if product is None:
                raise HTTPException(status_code=404, detail="商品不存在")
            record.product_id = product.id
            if product.title and not updates.get("product_name"):
                record.product_name = product.title
        else:
            record.product_id = None

    # 逐项写入前验证非空字段，避免把数据库非空约束错误暴露成 500。
    required_fields = {
        "product_name",
        "product_type",
        "market",
        "language",
        "price_amount",
        "price_currency",
        "target_customer",
        "hypothesis",
        "evidence_target",
        "primary_channel",
        "test_budget",
        "test_budget_currency",
    }
    for field in required_fields.intersection(updates):
        if updates[field] is None:
            raise HTTPException(
                status_code=422,
                detail=f"{field} 不能为空",
            )

    if "product_name" in updates and updates["product_name"] is not None:
        record.product_name = updates["product_name"].strip()
    for field in (
        "product_type",
        "evidence_target",
        "primary_channel",
        "price_amount",
        "test_budget",
    ):
        if field in updates:
            setattr(record, field, updates[field])
    if "market" in updates:
        record.market = updates["market"].strip().upper()
    if "language" in updates:
        record.language = updates["language"].strip()
    if "target_customer" in updates:
        record.target_customer = updates["target_customer"].strip()
    if "hypothesis" in updates:
        record.hypothesis = updates["hypothesis"].strip()
    if "price_currency" in updates:
        record.price_currency = updates["price_currency"].strip().upper()
    if "test_budget_currency" in updates:
        record.test_budget_currency = updates[
            "test_budget_currency"
        ].strip().upper()

    plan = build_market_validation_plan(
        product_name=record.product_name,
        product_type=record.product_type,
        market=record.market,
        target_customer=record.target_customer,
        hypothesis=record.hypothesis,
        evidence_target=record.evidence_target,
        test_budget=record.test_budget,
        test_budget_currency=record.test_budget_currency,
    )
    record.plan_json = json.dumps(plan, ensure_ascii=False, sort_keys=True)
    record.confirmation_fingerprint = _experiment_fingerprint(record)
    await db.commit()
    await db.refresh(record)
    return await _serialize_detail(db, record)


@router.post("", status_code=201)
async def create_market_validation(
    payload: MarketValidationCreate,
    response: Response,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
    idempotency_key: str = Header(default="", alias="Idempotency-Key"),
):
    """保存验证实验并生成三组创意与决策条件。"""

    key = idempotency_key.strip()
    if not key:
        raise HTTPException(status_code=400, detail="缺少 Idempotency-Key")

    fingerprint = _fingerprint(payload)
    existing = (
        await db.execute(
            select(MarketValidationExperiment).where(
                MarketValidationExperiment.user_id == current_user.id,
                MarketValidationExperiment.workspace_id == context.workspace.id,
                MarketValidationExperiment.idempotency_key == key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        if existing.confirmation_fingerprint != fingerprint:
            raise HTTPException(
                status_code=409,
                detail="相同幂等键对应了不同验证参数",
            )
        response.status_code = 200
        return _serialize(existing)

    product_id: uuid.UUID | None = None
    product_name = payload.product_name.strip()
    if payload.product_id:
        try:
            product_id = uuid.UUID(payload.product_id)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail="商品 ID 无效") from exc
        product = (
            await db.execute(
                select(Product).where(
                    Product.id == product_id,
                    Product.user_id == current_user.id,
                    workspace_access_filter(Product, context),
                )
            )
        ).scalar_one_or_none()
        if product is None:
            raise HTTPException(status_code=404, detail="商品不存在")
        product_name = product.title or product_name

    plan = build_market_validation_plan(
        product_name=product_name,
        product_type=payload.product_type,
        market=payload.market.strip().upper(),
        target_customer=payload.target_customer.strip(),
        hypothesis=payload.hypothesis.strip(),
        evidence_target=payload.evidence_target,
        test_budget=payload.test_budget,
        test_budget_currency=payload.test_budget_currency,
    )
    record = MarketValidationExperiment(
        user_id=current_user.id,
        workspace_id=context.workspace.id,
        product_id=product_id,
        product_name=product_name,
        product_type=payload.product_type,
        market=payload.market.strip().upper(),
        language=payload.language.strip(),
        price_amount=payload.price_amount,
        price_currency=payload.price_currency,
        target_customer=payload.target_customer.strip(),
        hypothesis=payload.hypothesis.strip(),
        evidence_target=payload.evidence_target,
        primary_channel=payload.primary_channel,
        test_budget=payload.test_budget,
        test_budget_currency=payload.test_budget_currency,
        status="planned",
        plan_json=json.dumps(plan, ensure_ascii=False, sort_keys=True),
        result_json="{}",
        confirmation_fingerprint=fingerprint,
        idempotency_key=key,
    )
    db.add(record)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing = (
            await db.execute(
                select(MarketValidationExperiment).where(
                    MarketValidationExperiment.user_id == current_user.id,
                    MarketValidationExperiment.workspace_id == context.workspace.id,
                    MarketValidationExperiment.idempotency_key == key,
                )
            )
        ).scalar_one_or_none()
        if existing is None:
            raise
        if existing.confirmation_fingerprint != fingerprint:
            raise HTTPException(
                status_code=409,
                detail="相同幂等键对应了不同验证参数",
            )
        response.status_code = 200
        return _serialize(existing)
    await db.refresh(record)
    return _serialize(record)


@router.post("/{experiment_id}/campaign", status_code=201)
async def ensure_validation_campaign(
    experiment_id: str,
    response: Response,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """幂等创建或返回实验关联的营销活动。"""

    record = await _owned_experiment(
        db,
        experiment_id,
        current_user.id,
        context,
        for_update=True,
    )
    if record.campaign_id is not None:
        existing = (
            await db.execute(
                select(MarketingCampaign).where(
                    MarketingCampaign.id == record.campaign_id,
                    MarketingCampaign.user_id == current_user.id,
                    workspace_access_filter(MarketingCampaign, context),
                )
            )
        ).scalar_one_or_none()
        if existing is not None:
            response.status_code = 200
            return serialize_campaign(existing)
        record.campaign_id = None

    campaign = build_validation_campaign(
        record,
        user_id=current_user.id,
        workspace_id=context.workspace.id,
    )
    db.add(campaign)
    await db.flush()
    record.campaign_id = campaign.id
    await db.commit()
    await db.refresh(campaign)
    return serialize_campaign(campaign)


@router.put("/{experiment_id}/landing-page")
async def upsert_validation_landing_page(
    experiment_id: str,
    payload: ValidationLandingPageUpsert,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """生成或更新验证实验对应的公开验证页。"""

    record = await _owned_experiment(
        db, experiment_id, current_user.id, context
    )
    page = await _owned_landing_page(db, record.id)
    content_payload = dict(payload.content)
    if payload.hero_image_url:
        content_payload["hero_image_url"] = payload.hero_image_url
    else:
        content_payload.pop("hero_image_url", None)
    content_json = json.dumps(
        content_payload,
        ensure_ascii=False,
        sort_keys=True,
    )
    if page is None:
        page = ValidationLandingPage(
            user_id=current_user.id,
            workspace_id=context.workspace.id,
            experiment_id=record.id,
            public_id=secrets.token_urlsafe(18),
            title=payload.title.strip(),
            headline=payload.headline.strip(),
            description=payload.description.strip(),
            cta_label=payload.cta_label.strip(),
            cta_type=payload.cta_type,
            privacy_note=payload.privacy_note.strip(),
            content_json=content_json,
            status="draft",
        )
        db.add(page)
    else:
        page.title = payload.title.strip()
        page.headline = payload.headline.strip()
        page.description = payload.description.strip()
        page.cta_label = payload.cta_label.strip()
        page.cta_type = payload.cta_type
        page.privacy_note = payload.privacy_note.strip()
        page.content_json = content_json
    await db.commit()
    await db.refresh(page)
    return serialize_landing_page(page)


@router.post("/{experiment_id}/landing-page/publish")
async def publish_validation_landing_page(
    experiment_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """发布验证页并把实验切换为验证中。"""

    record = await _owned_experiment(
        db, experiment_id, current_user.id, context
    )
    page = await _owned_landing_page(db, record.id)
    if page is None:
        raise HTTPException(status_code=404, detail="请先生成验证页")
    page.status = "published"
    if page.published_at is None:
        page.published_at = datetime.now(timezone.utc)
    if record.status == "planned":
        record.status = "running"
    await db.commit()
    await db.refresh(page)
    return serialize_landing_page(page)


@router.post("/{experiment_id}/landing-page/unpublish")
async def unpublish_validation_landing_page(
    experiment_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """下架公开验证页，保留页面内容供后续重新发布。"""

    record = await _owned_experiment(
        db, experiment_id, current_user.id, context
    )
    page = await _owned_landing_page(db, record.id)
    if page is None:
        raise HTTPException(status_code=404, detail="验证页尚不存在")
    page.status = "draft"
    await db.commit()
    await db.refresh(page)
    return serialize_landing_page(page)


@router.get("/{experiment_id}/evidence")
async def get_validation_evidence(
    experiment_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """返回实验证据事件和确定性的等级/预算摘要。"""

    record = await _owned_experiment(
        db, experiment_id, current_user.id, context
    )
    events = await _experiment_events(db, record.id)
    delivery = await summarize_validation_delivery(db, record)
    return {
        "total": len(events),
        "items": [serialize_evidence_event(event) for event in events],
        "summary": summarize_validation_evidence(record, events, delivery),
        "delivery": delivery,
    }


@router.post("/{experiment_id}/evidence", status_code=201)
async def create_manual_validation_evidence(
    experiment_id: str,
    payload: ManualEvidenceCreate,
    response: Response,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
    idempotency_key: str = Header(default="", alias="Idempotency-Key"),
):
    """补录 E3/E4 等平台外证据，没有凭证时标记待核实。"""

    key = idempotency_key.strip()
    if not key:
        raise HTTPException(status_code=400, detail="缺少 Idempotency-Key")
    record = await _owned_experiment(
        db, experiment_id, current_user.id, context
    )
    existing = (
        await db.execute(
            select(ValidationEvidenceEvent).where(
                ValidationEvidenceEvent.experiment_id == record.id,
                ValidationEvidenceEvent.idempotency_key == key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        if existing.event_type != payload.event_type:
            raise HTTPException(
                status_code=409,
                detail="相同幂等键对应了不同证据类型",
            )
        response.status_code = 200
        return serialize_evidence_event(existing)

    proof_url = (payload.proof_url or "").strip() or None
    event = ValidationEvidenceEvent(
        user_id=current_user.id,
        workspace_id=context.workspace.id,
        experiment_id=record.id,
        event_type=payload.event_type,
        source="manual",
        idempotency_key=key,
        occurred_at=payload.occurred_at or datetime.now(timezone.utc),
        value_amount=payload.value_amount,
        currency=payload.currency,
        cost_amount=payload.cost_amount,
        cost_currency=payload.cost_currency,
        verification_status="documented" if proof_url else "unverified",
        proof_url=proof_url,
        note=(payload.note or "").strip() or None,
        metadata_json=json.dumps(
            {"cost_kind": payload.cost_kind},
            ensure_ascii=False,
            sort_keys=True,
        ),
    )
    db.add(event)
    await db.commit()
    await db.refresh(event)
    return serialize_evidence_event(event)


@router.post("/{experiment_id}/decisions", status_code=201)
async def create_validation_decision_snapshot(
    experiment_id: str,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """按当前证据生成不可变决策快照，并更新实验状态。"""

    record = await _owned_experiment(
        db, experiment_id, current_user.id, context
    )
    events = await _experiment_events(db, record.id)
    delivery = await summarize_validation_delivery(db, record)
    summary = summarize_validation_evidence(record, events, delivery)
    decision_payload = build_validation_decision(record, summary)
    snapshot = ValidationDecisionSnapshot(
        workspace_id=context.workspace.id,
        experiment_id=record.id,
        created_by_user_id=current_user.id,
        decision=decision_payload["decision"],
        rationale=decision_payload["rationale"],
        summary_json=json.dumps(
            summary,
            ensure_ascii=False,
            sort_keys=True,
        ),
        rules_version=decision_payload["rules_version"],
    )
    db.add(snapshot)
    record.result_json = json.dumps(
        decision_payload,
        ensure_ascii=False,
        sort_keys=True,
    )
    if decision_payload["decision"] == "continue":
        record.status = "completed"
    elif decision_payload["decision"] == "stop":
        record.status = "stopped"
    await db.commit()
    await db.refresh(snapshot)
    return serialize_decision_snapshot(snapshot)

