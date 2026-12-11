"""v1 支付、订阅和计费接口。

VeyaShip - Payment & Subscription Endpoints.

Plan management, Creem.io checkout, webhooks, and billing history."""

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.database import get_db
from app.core.deps import PaginationParams
from app.dependencies import (
    WorkspaceContext,
    get_current_user,
    get_web_workspace,
)
from app.models.plan_upgrade import PlanUpgradeRequest
from app.models.user import User
from app.models.payment import (
    PaymentInvoice,
    PaymentStatus,
)
from app.models.workspace import Workspace, WorkspaceMember
from app.models.workspace_subscription import WorkspaceSubscription
from app.services.payment import PaymentService
from app.services.plan_defaults import PLAN_CATALOG
from app.services.plan_service import activate_paid_plan
from app.services.workspace_billing import (
    activate_workspace_plan,
    get_workspace_current_plan,
)
from app.schemas.payment import (
    CreateCheckoutRequest,
    CreateCheckoutResponse,
    InvoiceResponse,
    PlanInfo,
    PlansListResponse,
    WorkspaceSubscriptionResponse,
    WebhookResponse,
)

router = APIRouter(prefix="/payments", tags=["Payments"])


# --- Public Plan Info ---
PLANS = [
    PlanInfo(
        name="free",
        display_name="Free",
        description="Get started with basic AI content generation",
        monthly_price=0,
        yearly_price=0,
        credits_per_month=10,
        features=[
            "10 AI content generations/month",
            "Basic listing templates",
            "1 platform export",
            "Standard support",
        ],
    ),
    PlanInfo(
        name="starter",
        display_name="Starter",
        description="For growing cross-border sellers",
        monthly_price=29,
        yearly_price=290,
        credits_per_month=100,
        features=[
            "100 AI content generations/month",
            "Advanced templates & tones",
            "Multi-platform listings",
            "SEO optimization",
            "AI image generation (10/mo)",
            "Shopify integration",
            "Email support",
        ],
    ),
    PlanInfo(
        name="professional",
        display_name="Professional",
        description="For serious e-commerce businesses",
        monthly_price=79,
        yearly_price=790,
        credits_per_month=500,
        features=[
            "500 AI content generations/month",
            "All templates & tones",
            "Bulk generation",
            "AI image generation (50/mo)",
            "RAG knowledge base",
            "Competitor analysis",
            "Translation (10 languages)",
            "Priority support",
        ],
    ),
    PlanInfo(
        name="enterprise",
        display_name="Enterprise",
        description="Custom solutions for large operations",
        monthly_price=199,
        yearly_price=1990,
        credits_per_month=2000,
        features=[
            "2,000 AI content generations/month",
            "Unlimited AI image generation",
            "Custom AI agent workflows",
            "Advanced RAG with Qdrant",
            "API access & webhooks",
            "Dedicated account manager",
            "Custom integrations",
            "SLA guarantee",
        ],
    ),
]


def _product_setting(plan_name: str, billing_interval: str) -> str:
    """在线支付只接受有真实 Creem 商品 ID 的套餐周期。"""

    setting_name = (
        f"CREEM_PRODUCT_{plan_name.upper()}_"
        f"{'YEARLY' if billing_interval == 'yearly' else 'MONTHLY'}"
    )
    product_id = str(getattr(settings, setting_name, "") or "").strip()
    if not product_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="在线支付商品尚未配置，请先使用人工转账或联系管理员",
        )
    return product_id


def _object_value(payload: dict[str, Any], *keys: str) -> Any:
    """从 webhook 顶层和 object 内读取兼容字段。"""

    objects = [payload, payload.get("object")]
    for candidate in objects:
        if not isinstance(candidate, dict):
            continue
        for key in keys:
            value = candidate.get(key)
            if value not in (None, ""):
                return value
    return None


def _webhook_metadata(payload: dict[str, Any]) -> dict[str, Any]:
    """Creem 不同事件会把 metadata 放在 object 或 subscription 内。"""

    candidates = [
        payload.get("metadata"),
        payload.get("object", {}).get("metadata")
        if isinstance(payload.get("object"), dict)
        else None,
        payload.get("object", {}).get("subscription", {}).get("metadata")
        if isinstance(payload.get("object"), dict)
        and isinstance(payload.get("object", {}).get("subscription"), dict)
        else None,
    ]
    for candidate in candidates:
        if isinstance(candidate, dict) and candidate:
            return candidate
    return {}


def _event_order_id(event_id: str) -> str:
    digest = hashlib.sha256(event_id.encode("utf-8")).hexdigest()[:32]
    return f"creem_{digest}"


async def _activate_webhook_entitlement(
    db: AsyncSession,
    *,
    payload: dict[str, Any],
    event_id: str,
) -> None:
    """把已验签的付款事件幂等地转换为工作区套餐权益。"""

    metadata = _webhook_metadata(payload)
    try:
        user_id = UUID(str(metadata["user_id"]))
        workspace_id = UUID(str(metadata["workspace_id"]))
    except (KeyError, TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=400,
            detail="支付事件缺少用户或工作区元数据",
        ) from exc
    plan_name = str(metadata.get("plan_name") or "").strip()
    billing_interval = str(
        metadata.get("billing_interval") or "monthly"
    ).strip()
    if plan_name not in {"standard", "professional"}:
        raise HTTPException(status_code=400, detail="支付事件套餐无效")
    if billing_interval not in {"monthly", "yearly"}:
        raise HTTPException(status_code=400, detail="支付事件计费周期无效")

    user = await db.get(User, user_id)
    workspace = await db.get(Workspace, workspace_id)
    membership = (
        await db.execute(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == workspace_id,
                WorkspaceMember.user_id == user_id,
                WorkspaceMember.status == "active",
                WorkspaceMember.role.in_(("owner", "admin")),
            )
        )
    ).scalar_one_or_none()
    if user is None or workspace is None or membership is None:
        raise HTTPException(status_code=400, detail="支付事件工作区权限无效")

    current_plan = (
        await get_workspace_current_plan(db, workspace.id)
        if workspace.type == "team"
        else user.plan
    )
    rank = {"free": 0, "standard": 1, "professional": 2}
    if rank[plan_name] < rank.get(current_plan, 0):
        raise HTTPException(status_code=409, detail="支付事件不能降级套餐")

    order_id = _event_order_id(event_id)
    request_row = (
        await db.execute(
            select(PlanUpgradeRequest).where(
                PlanUpgradeRequest.order_id == order_id,
            )
        )
    ).scalar_one_or_none()
    if request_row is None:
        plan_config = PLAN_CATALOG[plan_name]
        duration_days = int(
            metadata.get("duration_days")
            or (365 if billing_interval == "yearly" else plan_config["valid_days"])
        )
        request_row = PlanUpgradeRequest(
            user_id=user.id,
            workspace_id=workspace.id,
            created_by_user_id=user.id,
            plan=plan_name,
            contact=user.email,
            order_id=order_id,
            amount=int(float(metadata.get("amount") or plan_config["price"])),
            original_amount=int(plan_config["price"]),
            billing_cycle=billing_interval,
            duration_days=duration_days,
            status="pending",
            note=f"Creem event {event_id}"[:200],
        )
        db.add(request_row)
        await db.flush()
    if request_row.status == "approved":
        return

    object_data = payload.get("object")
    object_data = object_data if isinstance(object_data, dict) else {}
    invoice_id = str(
        object_data.get("invoice_id")
        or object_data.get("id")
        or event_id
    )[:255]
    existing_invoice = (
        await db.execute(
            select(PaymentInvoice).where(
                PaymentInvoice.creem_invoice_id == invoice_id,
            )
        )
    ).scalar_one_or_none()
    now = datetime.now(timezone.utc)
    if existing_invoice is None:
        db.add(
            PaymentInvoice(
                user_id=user.id,
                creem_invoice_id=invoice_id,
                creem_payment_id=str(object_data.get("id") or "")[:255] or None,
                amount=float(metadata.get("amount") or request_row.amount),
                currency=str(metadata.get("currency") or "CNY")[:10],
                status=PaymentStatus.SUCCEEDED,
                payment_method="creem",
                billing_reason="creem_checkout",
                plan_name=plan_name,
                period_start=now,
                period_end=now + timedelta(days=request_row.duration_days),
                paid_at=now,
            )
        )

    if workspace.type == "team":
        await activate_workspace_plan(
            db,
            workspace=workspace,
            plan=plan_name,
            payer_user_id=user.id,
            duration_days=request_row.duration_days,
            source="creem",
        )
    else:
        await activate_paid_plan(
            db,
            user,
            plan_name,
            duration_days=request_row.duration_days,
            source="creem",
        )
    request_row.status = "approved"
    request_row.handled_at = now
    await db.flush()


async def _cancel_webhook_subscription(
    db: AsyncSession,
    payload: dict[str, Any],
) -> None:
    metadata = _webhook_metadata(payload)
    try:
        workspace_id = UUID(str(metadata["workspace_id"]))
    except (KeyError, TypeError, ValueError):
        return
    active = (
        await db.execute(
            select(WorkspaceSubscription).where(
                WorkspaceSubscription.workspace_id == workspace_id,
                WorkspaceSubscription.status == "active",
            )
        )
    ).scalars().all()
    for subscription in active:
        subscription.status = "canceled"


@router.get("/plans", response_model=PlansListResponse)
async def list_plans():
    """List available subscription plans with pricing and features."""
    return PlansListResponse(plans=PLANS)


# --- Subscription ---
@router.get(
    "/subscription",
    response_model=Optional[WorkspaceSubscriptionResponse],
)
async def get_subscription(
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """返回当前工作区仍在有效期内的订阅。"""

    subscription = (
        await db.execute(
            select(WorkspaceSubscription)
            .where(
                WorkspaceSubscription.workspace_id == context.workspace.id,
                WorkspaceSubscription.status == "active",
                WorkspaceSubscription.expires_at
                > datetime.now(timezone.utc),
            )
            .order_by(WorkspaceSubscription.expires_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return subscription


@router.post("/create-checkout", response_model=CreateCheckoutResponse)
async def create_checkout(
    payload: CreateCheckoutRequest,
    current_user: User = Depends(get_current_user),
    context: WorkspaceContext = Depends(get_web_workspace),
):
    """Create a Creem.io checkout session for subscription purchase."""
    if not settings.AUTO_PAYMENT_ENABLED:
        raise HTTPException(
            status_code=503,
            detail="自动支付未开启，请使用人工转账流程",
        )
    if context.membership.role not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="只有工作区管理员可以购买套餐")
    product_id = _product_setting(
        payload.plan_name,
        payload.billing_interval,
    )
    plan_config = PLAN_CATALOG[payload.plan_name]
    base_url = settings.APP_URL.rstrip("/")
    service = PaymentService()
    metadata = {
        "user_id": str(current_user.id),
        "workspace_id": str(context.workspace.id),
        "plan_name": payload.plan_name,
        "billing_interval": payload.billing_interval,
        "duration_days": (
            365 if payload.billing_interval == "yearly"
            else int(plan_config["valid_days"])
        ),
        "amount": (
            plan_config["annual_price"]
            if payload.billing_interval == "yearly"
            else plan_config["price"]
        ),
        "currency": "CNY",
    }
    try:
        checkout = await service.create_checkout_session(
            product_id=product_id,
            success_url=(
                payload.success_url
                or f"{base_url}/app/billing?payment=success"
            ),
            cancel_url=(
                payload.cancel_url
                or f"{base_url}/app/billing?payment=cancel"
            ),
            customer_email=current_user.email,
            metadata=metadata,
        )
    except RuntimeError as exc:
        raise HTTPException(
            status_code=503,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail="在线支付服务暂时不可用，请稍后重试",
        ) from exc

    checkout_url = (
        checkout.get("checkout_url")
        or checkout.get("url")
        or (
            checkout.get("checkout", {}).get("url")
            if isinstance(checkout.get("checkout"), dict)
            else None
        )
    )
    session_id = checkout.get("id") or checkout.get("session_id")
    if not checkout_url or not session_id:
        raise HTTPException(
            status_code=502,
            detail="在线支付服务返回了无效结账信息",
        )
    return CreateCheckoutResponse(
        checkout_url=str(checkout_url),
        session_id=str(session_id),
    )


@router.post("/webhook", response_model=WebhookResponse)
async def handle_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """处理 Creem.io webhook 事件。"""
    # 必须使用原始字节验签；读取 JSON 后再序列化会改变空白和字段顺序，导致签名失效。
    raw_body = await request.body()
    signature = request.headers.get("creem-signature", "")
    verifier = PaymentService()
    if not await verifier.verify_webhook(raw_body, signature):
        raise HTTPException(status_code=401, detail="Webhook 签名无效")

    try:
        import json

        payload = json.loads(raw_body)
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail="Webhook 请求体格式错误")

    # Creem 当前事件字段为 eventType，同时保留 type 兼容旧版测试数据。
    event_type = payload.get("eventType") or payload.get("type", "")
    event_id = str(payload.get("id") or "")

    if event_type in {"payment.succeeded", "checkout.completed"}:
        # 旧版签名测试没有业务 metadata；保留 200 但明确忽略，避免误开通。
        if _webhook_metadata(payload):
            entitlement_id = str(
                _object_value(
                    payload,
                    "invoice_id",
                    "payment_id",
                    "id",
                )
                or event_id
            )
            await _activate_webhook_entitlement(
                db,
                payload=payload,
                event_id=entitlement_id,
            )
    elif event_type == "subscription.canceled":
        await _cancel_webhook_subscription(db, payload)
    elif event_type == "subscription.updated":
        metadata = _webhook_metadata(payload)
        if str(metadata.get("status") or "").lower() in {
            "canceled",
            "cancelled",
            "expired",
            "past_due",
        }:
            await _cancel_webhook_subscription(db, payload)

    return WebhookResponse(success=True)


# --- Invoices ---
@router.get("/invoices", response_model=list[InvoiceResponse])
async def list_invoices(
    pagination: PaginationParams = Depends(),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List the current user's payment invoices."""
    query = (
        select(PaymentInvoice)
        .where(PaymentInvoice.user_id == current_user.id)
        .order_by(PaymentInvoice.created_at.desc())
        .offset(pagination.offset)
        .limit(pagination.limit)
    )
    result = await db.execute(query)
    return result.scalars().all()
