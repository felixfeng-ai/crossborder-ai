"""公开出海验证页与匿名证据事件接口。"""

from datetime import datetime, timezone
import json
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.crypto import encrypt_value
from app.core.database import get_db
from app.core.rate_limit import RateLimit
from app.models.marketing_profit import MarketingAttributionTouch
from app.models.market_validation import MarketValidationExperiment
from app.models.product import Product
from app.models.validation_evidence import (
    ValidationEvidenceEvent,
    ValidationLandingPage,
)
from app.services.market_validation_evidence import (
    EVENT_LEVELS,
    serialize_evidence_event,
)


router = APIRouter(prefix="/public/validations", tags=["公开出海验证"])

PublicEventType = Literal["page_view", "cta_click", "lead"]


class PublicValidationEventCreate(BaseModel):
    """匿名访客可提交的页面级证据事件。"""

    event_type: PublicEventType
    idempotency_key: str = Field(min_length=1, max_length=160)
    contact_email: str | None = Field(default=None, max_length=320)
    contact_name: str | None = Field(default=None, max_length=200)
    contact_message: str | None = Field(default=None, max_length=2000)
    # 广告落地页透传的第一方点击标识，服务端只保存校验通过的合法值。
    click_id: str | None = Field(default=None, max_length=255)

    @model_validator(mode="after")
    def validate_contact_scope(self) -> "PublicValidationEventCreate":
        """只有留资事件可以携带联系方式，避免浏览事件夹带 PII。"""

        has_contact = any(
            (value or "").strip()
            for value in (
                self.contact_email,
                self.contact_name,
                self.contact_message,
            )
        )
        if has_contact and self.event_type != "lead":
            raise ValueError("只有留资事件可以提交联系方式")
        return self


async def _published_page(
    db: AsyncSession,
    public_id: str,
) -> tuple[ValidationLandingPage, MarketValidationExperiment]:
    """读取已发布验证页对应实验；未发布统一返回不存在。"""

    page = (
        await db.execute(
            select(ValidationLandingPage).where(
                ValidationLandingPage.public_id == public_id,
                ValidationLandingPage.status == "published",
            )
        )
    ).scalar_one_or_none()
    if page is None:
        raise HTTPException(status_code=404, detail="验证页不存在或已下架")
    experiment = await db.get(MarketValidationExperiment, page.experiment_id)
    if experiment is None:
        raise HTTPException(status_code=404, detail="验证实验不存在")
    return page, experiment


@router.get("/{public_id}")
async def get_public_validation_page(
    public_id: str,
    db: AsyncSession = Depends(get_db),
):
    """读取已发布验证页的公开展示内容。"""

    page, experiment = await _published_page(db, public_id)
    try:
        content = json.loads(page.content_json or "{}")
    except json.JSONDecodeError:
        content = {}
    if not isinstance(content, dict):
        content = {}
    hero_image_url = content.get("hero_image_url")
    if not isinstance(hero_image_url, str) or not hero_image_url.strip():
        hero_image_url = None
    if not hero_image_url and experiment.product_id:
        product = await db.get(Product, experiment.product_id)
        hero_image_url = product.main_image_url if product else None
    return {
        "public_id": page.public_id,
        "experiment_id": str(experiment.id),
        "title": page.title,
        "headline": page.headline,
        "description": page.description,
        "cta_label": page.cta_label,
        "cta_type": page.cta_type,
        "hero_image_url": hero_image_url,
        "privacy_note": page.privacy_note,
        "product_name": experiment.product_name,
        "product_type": experiment.product_type,
        "market": experiment.market,
        "language": experiment.language,
        "price_amount": float(experiment.price_amount),
        "price_currency": experiment.price_currency,
        "evidence_target": experiment.evidence_target,
        "published_at": (
            page.published_at.isoformat() if page.published_at else None
        ),
    }


@router.post(
    "/{public_id}/events",
    status_code=201,
    dependencies=[Depends(RateLimit("public_validation", max_requests=120, window=60))],
)
async def create_public_validation_event(
    public_id: str,
    payload: PublicValidationEventCreate,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """幂等记录公开页浏览、CTA 点击和留资事件。"""

    page, experiment = await _published_page(db, public_id)
    idempotency_key = payload.idempotency_key.strip()
    existing = (
        await db.execute(
            select(ValidationEvidenceEvent).where(
                ValidationEvidenceEvent.experiment_id == experiment.id,
                ValidationEvidenceEvent.idempotency_key == idempotency_key,
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        if existing.event_type != payload.event_type:
            raise HTTPException(
                status_code=409,
                detail="相同幂等键对应了不同公开事件",
            )
        response.status_code = 200
        return serialize_evidence_event(existing)

    contact = {
        key: value.strip()
        for key, value in {
            "email": payload.contact_email,
            "name": payload.contact_name,
            "message": payload.contact_message,
        }.items()
        if (value or "").strip()
    }
    contact_encrypted = (
        encrypt_value(json.dumps(contact, ensure_ascii=False))
        if contact
        else None
    )
    now = datetime.now(timezone.utc)
    click_id: str | None = None
    normalized_click_id = (payload.click_id or "").strip()
    if normalized_click_id and experiment.campaign_id is not None:
        touch = (
            await db.execute(
                select(MarketingAttributionTouch.id).where(
                    MarketingAttributionTouch.click_id
                    == normalized_click_id,
                    MarketingAttributionTouch.workspace_id
                    == experiment.workspace_id,
                    MarketingAttributionTouch.marketing_campaign_id
                    == experiment.campaign_id,
                    MarketingAttributionTouch.expires_at > now,
                )
            )
        ).scalar_one_or_none()
        if touch is not None:
            click_id = normalized_click_id
    event = ValidationEvidenceEvent(
        user_id=None,
        workspace_id=experiment.workspace_id,
        experiment_id=experiment.id,
        landing_page_id=page.id,
        click_id=click_id,
        event_type=payload.event_type,
        source="landing_page",
        idempotency_key=idempotency_key,
        occurred_at=now,
        verification_status="recorded",
        metadata_json=json.dumps(
            {
                "public_id": page.public_id,
                "level": EVENT_LEVELS.get(payload.event_type, "E0"),
            },
            ensure_ascii=False,
            sort_keys=True,
        ),
        contact_encrypted=contact_encrypted,
    )
    db.add(event)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        existing = (
            await db.execute(
                select(ValidationEvidenceEvent).where(
                    ValidationEvidenceEvent.experiment_id == experiment.id,
                    ValidationEvidenceEvent.idempotency_key == idempotency_key,
                )
            )
        ).scalar_one_or_none()
        if existing is None:
            raise
        response.status_code = 200
        return serialize_evidence_event(existing)
    await db.refresh(event)
    return serialize_evidence_event(event)
