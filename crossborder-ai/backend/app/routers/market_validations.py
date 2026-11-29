"""出海机会验证实验接口。"""

import hashlib
import json
import uuid
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import desc, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.dependencies import WorkspaceContext, get_current_user, get_web_workspace
from app.models.market_validation import MarketValidationExperiment
from app.models.product import Product
from app.models.user import User
from app.services.market_validation_plan import build_market_validation_plan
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


def _fingerprint(payload: MarketValidationCreate) -> str:
    """生成幂等冲突检测用的稳定参数哈希。"""

    canonical = json.dumps(
        payload.model_dump(mode="json"),
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _serialize(record: MarketValidationExperiment) -> dict:
    """输出前端稳定实验契约。"""

    return {
        "id": str(record.id),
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
) -> MarketValidationExperiment:
    """读取当前工作区的验证实验，越权时统一返回不存在。"""

    try:
        parsed_id = uuid.UUID(experiment_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail="验证实验不存在") from exc
    record = (
        await db.execute(
            select(MarketValidationExperiment).where(
                MarketValidationExperiment.id == parsed_id,
                MarketValidationExperiment.user_id == user_id,
                workspace_access_filter(MarketValidationExperiment, context),
            )
        )
    ).scalar_one_or_none()
    if record is None:
        raise HTTPException(status_code=404, detail="验证实验不存在")
    return record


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
    return _serialize(record)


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

