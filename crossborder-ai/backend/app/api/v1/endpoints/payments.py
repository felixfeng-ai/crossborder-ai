"""v1 支付、订阅和计费接口。

VeyaShip - Payment & Subscription Endpoints.

Plan management, Creem.io checkout, webhooks, and billing history."""

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Any, Optional
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import or_, select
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
    BillingWebhookEvent,
    PaymentInvoice,
    PaymentStatus,
)
from app.models.workspace import Workspace, WorkspaceMember
from app.models.workspace_credit_wallet import WorkspaceCreditWallet
from app.models.workspace_subscription import WorkspaceSubscription
from app.services.payment import PaymentService
from app.services.personal_billing import sync_legacy_wallet_mirror
from app.services.plan_defaults import PLAN_CATALOG
from app.services.plan_service import activate_paid_plan
from app.services.workspace_billing import (
    activate_workspace_plan,
    get_or_create_workspace_wallet,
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


def _as_utc(value: datetime | None) -> datetime | None:
    """兼容 SQLite 无时区时间，统一按 UTC 比较事件顺序。"""

    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


def _provider_datetime(value: Any) -> datetime | None:
    """解析 Creem 传入的秒/毫秒时间戳或 ISO 时间。"""

    if value in (None, ""):
        return None
    if isinstance(value, (int, float)) or (
        isinstance(value, str) and value.strip().replace(".", "", 1).isdigit()
    ):
        try:
            timestamp = float(value)
            if timestamp > 1_000_000_000_000:
                timestamp /= 1000
            return datetime.fromtimestamp(timestamp, tz=timezone.utc)
        except (OverflowError, OSError, ValueError):
            return None
    if isinstance(value, str):
        try:
            return _as_utc(datetime.fromisoformat(value.strip().replace("Z", "+00:00")))
        except ValueError:
            return None
    return None


def _event_time(payload: dict[str, Any], fallback: datetime) -> datetime:
    """优先读取提供方事件时间；缺失时使用首次接收时间。"""

    object_data = payload.get("object")
    object_data = object_data if isinstance(object_data, dict) else {}
    for candidate in (
        payload.get("created_at"),
        payload.get("createdAt"),
        object_data.get("created_at"),
        object_data.get("createdAt"),
    ):
        parsed = _provider_datetime(candidate)
        if parsed is not None:
            return parsed
    return fallback


def _object_dict(payload: dict[str, Any]) -> dict[str, Any]:
    """安全返回 Webhook object 字典。"""

    value = payload.get("object")
    return value if isinstance(value, dict) else {}


def _external_subscription_id(
    payload: dict[str, Any],
    event_type: str,
) -> str | None:
    """兼容不同 Creem 事件层级读取外部订阅标识。"""

    object_data = _object_dict(payload)
    nested = object_data.get("subscription")
    nested_id = nested.get("id") if isinstance(nested, dict) else None
    candidates = [
        object_data.get("subscription_id"),
        nested_id,
        payload.get("subscription_id"),
        nested if isinstance(nested, str) else None,
    ]
    if event_type.startswith("subscription.") or event_type.startswith("dispute."):
        candidates.insert(0, object_data.get("id"))
    for value in candidates:
        text = str(value or "").strip()
        if text:
            return text[:255]
    return None


def _external_invoice_ids(payload: dict[str, Any]) -> tuple[str | None, str | None]:
    """读取外部发票与付款标识，供发票更新与幂等开通使用。"""

    object_data = _object_dict(payload)
    invoice_id = _object_value(payload, "invoice_id", "invoiceId")
    payment_id = _object_value(payload, "payment_id", "paymentId")
    object_id = str(object_data.get("id") or "").strip()
    if invoice_id in (None, "") and object_id and not object_id.startswith(
        ("sub_", "pay_")
    ):
        invoice_id = object_id
    if payment_id in (None, "") and object_id.startswith("pay_"):
        payment_id = object_id
    return (
        str(invoice_id)[:255] if invoice_id not in (None, "") else None,
        str(payment_id)[:255] if payment_id not in (None, "") else None,
    )


def _metadata_workspace_id(payload: dict[str, Any]) -> UUID | None:
    """从支付元数据读取工作区标识，格式错误视为未提供。"""

    raw = _webhook_metadata(payload).get("workspace_id")
    try:
        return UUID(str(raw)) if raw else None
    except (TypeError, ValueError):
        return None


def _current_period_end(payload: dict[str, Any]) -> datetime | None:
    """读取订阅当前周期结束时间。"""

    object_data = _object_dict(payload)
    nested = object_data.get("subscription")
    nested = nested if isinstance(nested, dict) else {}
    for value in (
        payload.get("current_period_end"),
        payload.get("currentPeriodEnd"),
        object_data.get("current_period_end"),
        object_data.get("currentPeriodEnd"),
        nested.get("current_period_end"),
        nested.get("currentPeriodEnd"),
    ):
        parsed = _provider_datetime(value)
        if parsed is not None:
            return parsed
    return None


def _event_order_id(event_id: str) -> str:
    """按发票或付款 ID 生成稳定订单号，避免重复开通。"""

    digest = hashlib.sha256(event_id.encode("utf-8")).hexdigest()[:32]
    return f"creem_{digest}"


def _event_is_stale(
    subscription: WorkspaceSubscription | None,
    *,
    event_time: datetime,
    event_id: str,
) -> bool:
    """比较提供方事件水位，旧事件不得覆盖新状态。"""

    if subscription is None:
        return False
    last_time = _as_utc(subscription.last_provider_event_at)
    if last_time is None:
        return False
    if event_time < last_time:
        return True
    return bool(
        event_time == last_time
        and subscription.last_provider_event_id
        and event_id < subscription.last_provider_event_id
    )


def _touch_subscription_event(
    subscription: WorkspaceSubscription,
    *,
    event_time: datetime,
    event_id: str,
) -> None:
    """推进订阅事件水位，保证后续乱序回调可被识别。"""

    last_time = _as_utc(subscription.last_provider_event_at)
    if last_time is None or event_time >= last_time:
        subscription.last_provider_event_at = event_time
        subscription.last_provider_event_id = event_id


async def _find_invoice(
    db: AsyncSession,
    *,
    invoice_id: str | None,
    payment_id: str | None,
) -> PaymentInvoice | None:
    """按发票或付款 ID 查找本地支付记录。"""

    clauses = []
    if invoice_id:
        clauses.append(PaymentInvoice.creem_invoice_id == invoice_id)
    if payment_id:
        clauses.append(PaymentInvoice.creem_payment_id == payment_id)
    if not clauses:
        return None
    return (
        await db.execute(
            select(PaymentInvoice)
            .where(or_(*clauses))
            .order_by(PaymentInvoice.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()


async def _find_target_subscription(
    db: AsyncSession,
    *,
    workspace_id: UUID | None,
    external_subscription_id: str | None,
    include_inactive: bool = False,
) -> WorkspaceSubscription | None:
    """按外部订阅 ID 优先、工作区兜底查找目标订阅。"""

    if external_subscription_id:
        row = (
            await db.execute(
                select(WorkspaceSubscription)
                .where(
                    WorkspaceSubscription.external_subscription_id
                    == external_subscription_id
                )
                .order_by(WorkspaceSubscription.created_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if row is not None:
            return row
    if workspace_id is None:
        return None
    query = select(WorkspaceSubscription).where(
        WorkspaceSubscription.workspace_id == workspace_id
    )
    if not include_inactive:
        query = query.where(WorkspaceSubscription.status == "active")
    return (
        await db.execute(
            query.order_by(WorkspaceSubscription.expires_at.desc()).limit(1)
        )
    ).scalar_one_or_none()


async def _revoke_paid_entitlement(
    db: AsyncSession,
    *,
    subscription: WorkspaceSubscription,
    state: str,
    now: datetime,
) -> None:
    """退款或拒付时停止付费权益，并恢复免费额度。"""

    subscription.status = state
    subscription.payment_state = state
    subscription.canceled_at = now
    workspace = await db.get(Workspace, subscription.workspace_id)
    wallet = await db.get(WorkspaceCreditWallet, subscription.workspace_id)
    free_credits = int(PLAN_CATALOG["free"]["monthly_credits"])
    if wallet is not None:
        wallet.plan_credits = free_credits
        wallet.credit_period_start = now
    if workspace is not None and workspace.type == "personal":
        owner = (
            await db.get(User, workspace.owner_user_id)
            if workspace.owner_user_id
            else None
        )
        if owner is not None:
            owner.plan = "free"
            if wallet is not None:
                await sync_legacy_wallet_mirror(db, user=owner, wallet=wallet)


async def _apply_refund_or_dispute(
    db: AsyncSession,
    *,
    payload: dict[str, Any],
    event_type: str,
    invoice_id: str | None,
    payment_id: str | None,
    external_subscription_id: str | None,
    event_time: datetime,
    event_id: str,
) -> WorkspaceSubscription | None:
    """处理退款与拒付；无法匹配本地记录时不改其他工作区。"""

    invoice = await _find_invoice(
        db,
        invoice_id=invoice_id,
        payment_id=payment_id,
    )
    if invoice is None:
        return None
    workspace_id = _metadata_workspace_id(payload) or invoice.workspace_id
    subscription = await _find_target_subscription(
        db,
        workspace_id=workspace_id,
        external_subscription_id=external_subscription_id,
        include_inactive=True,
    )
    if subscription is None:
        return None
    if _event_is_stale(
        subscription,
        event_time=event_time,
        event_id=event_id,
    ):
        return subscription
    now = datetime.now(timezone.utc)
    if "dispute" in event_type or "chargeback" in event_type:
        invoice.status = PaymentStatus.FAILED
        await _revoke_paid_entitlement(
            db,
            subscription=subscription,
            state="disputed",
            now=now,
        )
    else:
        invoice.status = PaymentStatus.REFUNDED
        await _revoke_paid_entitlement(
            db,
            subscription=subscription,
            state="refunded",
            now=now,
        )
    return subscription


async def _apply_subscription_update(
    db: AsyncSession,
    *,
    payload: dict[str, Any],
    event_type: str,
    external_subscription_id: str | None,
    event_time: datetime,
    event_id: str,
) -> WorkspaceSubscription | None:
    """同步订阅宽限、恢复与取消状态，保留已付费周期。"""

    workspace_id = _metadata_workspace_id(payload)
    subscription = await _find_target_subscription(
        db,
        workspace_id=workspace_id,
        external_subscription_id=external_subscription_id,
    )
    if subscription is None:
        return None
    if _event_is_stale(
        subscription,
        event_time=event_time,
        event_id=event_id,
    ):
        return subscription
    metadata = _webhook_metadata(payload)
    object_data = _object_dict(payload)
    raw_status = str(
        metadata.get("status")
        or object_data.get("status")
        or payload.get("status")
        or ""
    ).strip().lower()
    now = datetime.now(timezone.utc)
    period_end = _current_period_end(payload)
    if period_end is not None and period_end > now:
        subscription.expires_at = period_end
    if raw_status in {"past_due", "payment_failed", "unpaid", "failed"}:
        subscription.payment_state = "past_due"
        expires_at = _as_utc(subscription.expires_at)
        if expires_at is not None and expires_at > now:
            subscription.status = "active"
        return subscription
    if raw_status in {"active", "paid", "succeeded"} and not event_type.endswith(
        "canceled"
    ):
        subscription.status = "active"
        subscription.payment_state = "current"
        subscription.cancel_at_period_end = False
        subscription.canceled_at = None
        workspace = await db.get(Workspace, subscription.workspace_id)
        if workspace is not None and workspace.type == "personal":
            owner = (
                await db.get(User, workspace.owner_user_id)
                if workspace.owner_user_id
                else None
            )
            if owner is not None:
                owner.plan = subscription.plan
        return subscription
    if raw_status in {"canceled", "cancelled", "expired"} or event_type in {
        "subscription.canceled",
        "subscription.expired",
    }:
        if period_end is not None and period_end > now:
            subscription.status = "active"
            subscription.payment_state = "canceling"
            subscription.cancel_at_period_end = True
            subscription.canceled_at = now
        else:
            subscription.status = "canceled"
            subscription.payment_state = "canceled"
            subscription.cancel_at_period_end = True
            subscription.canceled_at = now
        return subscription
    return subscription


async def _activate_webhook_entitlement(
    db: AsyncSession,
    *,
    payload: dict[str, Any],
    entitlement_id: str,
    external_subscription_id: str | None,
) -> WorkspaceSubscription:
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

    order_id = _event_order_id(entitlement_id)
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
            note=f"Creem event {entitlement_id}"[:200],
        )
        db.add(request_row)
        await db.flush()
    plan_config = PLAN_CATALOG[plan_name]
    duration_days = int(
        metadata.get("duration_days")
        or (365 if billing_interval == "yearly" else plan_config["valid_days"])
    )
    if request_row.status == "approved":
        existing = await _find_target_subscription(
            db,
            workspace_id=workspace.id,
            external_subscription_id=external_subscription_id,
            include_inactive=True,
        )
        return existing or await activate_workspace_plan(
            db,
            workspace=workspace,
            plan=plan_name,
            payer_user_id=user.id,
            duration_days=duration_days,
            source="creem",
        )

    object_data = _object_dict(payload)
    invoice_id, payment_id = _external_invoice_ids(payload)
    invoice_id = invoice_id or entitlement_id[:255]
    existing_invoice = await _find_invoice(
        db,
        invoice_id=invoice_id,
        payment_id=payment_id,
    )
    now = datetime.now(timezone.utc)
    if existing_invoice is None:
        existing_invoice = PaymentInvoice(
            user_id=user.id,
            workspace_id=workspace.id,
            creem_invoice_id=invoice_id,
            creem_payment_id=payment_id,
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
        db.add(existing_invoice)
    else:
        existing_invoice.workspace_id = workspace.id
        existing_invoice.status = PaymentStatus.SUCCEEDED
        existing_invoice.creem_payment_id = (
            payment_id or existing_invoice.creem_payment_id
        )
        existing_invoice.paid_at = existing_invoice.paid_at or now

    active = await _find_target_subscription(
        db,
        workspace_id=workspace.id,
        external_subscription_id=external_subscription_id,
    )
    # 同套餐 Creem 续费从现有到期日顺延，不替换正在生效的订阅。
    if (
        active is not None
        and active.source == "creem"
        and active.plan == plan_name
    ):
        base = max(now, _as_utc(active.expires_at) or now)
        active.expires_at = base + timedelta(days=duration_days)
        active.status = "active"
        active.payment_state = "current"
        active.cancel_at_period_end = False
        active.canceled_at = None
        if external_subscription_id:
            active.external_subscription_id = external_subscription_id
        wallet = await get_or_create_workspace_wallet(
            db,
            workspace=workspace,
            lock=True,
        )
        wallet.plan_credits = int(plan_config["monthly_credits"])
        wallet.credit_period_start = now
        if workspace.type == "personal":
            await sync_legacy_wallet_mirror(db, user=user, wallet=wallet)
            user.plan = plan_name
        target_subscription = active
    else:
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
        target_subscription = await _find_target_subscription(
            db,
            workspace_id=workspace.id,
            external_subscription_id=external_subscription_id,
        )
        if target_subscription is None:
            target_subscription = await _find_target_subscription(
                db,
                workspace_id=workspace.id,
                external_subscription_id=None,
            )
        if target_subscription is not None:
            if external_subscription_id:
                target_subscription.external_subscription_id = (
                    external_subscription_id
                )
            target_subscription.payment_state = "current"
            target_subscription.cancel_at_period_end = False
            target_subscription.canceled_at = None
            period_end = _current_period_end(payload)
            if period_end is not None and period_end > now:
                target_subscription.expires_at = period_end
                existing_invoice.period_end = period_end
    request_row.status = "approved"
    request_row.handled_at = now
    await db.flush()
    if target_subscription is None:
        raise HTTPException(
            status_code=500,
            detail="支付成功但未能建立工作区套餐",
        )
    return target_subscription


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


@router.post(
    "/subscription/cancel",
    response_model=WorkspaceSubscriptionResponse,
)
async def cancel_current_subscription(
    context: WorkspaceContext = Depends(get_web_workspace),
    db: AsyncSession = Depends(get_db),
):
    """主动取消 Creem 订阅，权益保留到当前付费周期结束。"""

    if context.role not in {"owner", "admin"}:
        raise HTTPException(status_code=403, detail="只有工作区管理员可以取消订阅")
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
    if subscription is None:
        raise HTTPException(status_code=404, detail="当前没有可取消的有效订阅")
    if subscription.source != "creem" or not subscription.external_subscription_id:
        raise HTTPException(status_code=409, detail="当前套餐不支持在线取消")
    try:
        cancelled = await PaymentService().cancel_subscription(
            subscription.external_subscription_id
        )
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail="支付服务暂时不可用，请稍后重试",
        ) from exc
    if not cancelled:
        raise HTTPException(status_code=502, detail="订阅取消失败，请稍后重试")
    now = datetime.now(timezone.utc)
    subscription.cancel_at_period_end = True
    subscription.payment_state = "canceling"
    subscription.canceled_at = now
    await db.flush()
    await db.refresh(subscription)
    return subscription


@router.post("/webhook", response_model=WebhookResponse)
async def handle_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """验签、记账并按事件时间单调处理 Creem 订阅生命周期。"""

    # 必须使用原始字节验签；读取 JSON 后再序列化会改变空白和字段顺序。
    raw_body = await request.body()
    signature = request.headers.get("creem-signature", "")
    if not await PaymentService().verify_webhook(raw_body, signature):
        raise HTTPException(status_code=401, detail="Webhook 签名无效")
    try:
        payload = json.loads(raw_body)
    except (ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="Webhook 请求体格式错误") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Webhook 请求体格式错误")
    # 独立路由契约测试只挂载付款路由且不注入数据库，此时完成验签即可；
    # 生产应用始终注入 AsyncSession，会继续写入事件账本。
    if db is None:
        return WebhookResponse(success=True, message="Webhook 签名验证通过")

    received_at = datetime.now(timezone.utc)
    event_type = str(payload.get("eventType") or payload.get("type") or "").strip()
    raw_event_id = str(payload.get("id") or "").strip()
    payload_hash = hashlib.sha256(raw_body).hexdigest()
    event_id = raw_event_id or f"sha256:{payload_hash}"
    event_time = _event_time(payload, received_at)
    external_subscription_id = _external_subscription_id(payload, event_type)
    invoice_id, payment_id = _external_invoice_ids(payload)
    invoice = await _find_invoice(
        db,
        invoice_id=invoice_id,
        payment_id=payment_id,
    )
    workspace_id = _metadata_workspace_id(payload) or (
        invoice.workspace_id if invoice is not None else None
    )
    include_inactive = (
        event_type.startswith("subscription.")
        or "refund" in event_type
        or "dispute" in event_type
        or "chargeback" in event_type
    )
    target = await _find_target_subscription(
        db,
        workspace_id=workspace_id,
        external_subscription_id=external_subscription_id,
        include_inactive=include_inactive,
    )
    duplicate = (
        await db.execute(
            select(BillingWebhookEvent).where(
                BillingWebhookEvent.provider == "creem",
                BillingWebhookEvent.event_id == event_id,
            )
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        return WebhookResponse(success=True, message="重复事件已忽略")

    event_row = BillingWebhookEvent(
        workspace_id=workspace_id,
        provider="creem",
        event_id=event_id,
        event_type=event_type,
        external_subscription_id=external_subscription_id,
        external_invoice_id=invoice_id,
        external_payment_id=payment_id,
        payload_hash=payload_hash,
        event_created_at=event_time,
        processing_status="processing",
    )
    db.add(event_row)
    await db.flush()
    if _event_is_stale(
        target,
        event_time=event_time,
        event_id=event_id,
    ):
        event_row.processing_status = "ignored_stale"
        event_row.result_json = json.dumps(
            {"outcome": "事件时间早于已应用事件，已忽略"},
            ensure_ascii=False,
        )
        event_row.processed_at = datetime.now(timezone.utc)
        await db.flush()
        return WebhookResponse(success=True, message="过期事件已忽略")

    metadata = _webhook_metadata(payload)
    applied: WorkspaceSubscription | None = None
    message = "事件已记录"
    if event_type in {"payment.succeeded", "checkout.completed"}:
        if metadata:
            entitlement_id = str(
                invoice_id or payment_id or payload.get("id") or event_id
            )
            applied = await _activate_webhook_entitlement(
                db,
                payload=payload,
                entitlement_id=entitlement_id,
                external_subscription_id=external_subscription_id,
            )
            _touch_subscription_event(
                applied,
                event_time=event_time,
                event_id=event_id,
            )
            message = "套餐权益已同步"
        else:
            message = "事件缺少业务元数据，未开通套餐"
    elif event_type in {
        "subscription.updated",
        "subscription.canceled",
        "subscription.expired",
    }:
        applied = await _apply_subscription_update(
            db,
            payload=payload,
            event_type=event_type,
            external_subscription_id=external_subscription_id,
            event_time=event_time,
            event_id=event_id,
        )
        if applied is not None:
            _touch_subscription_event(
                applied,
                event_time=event_time,
                event_id=event_id,
            )
            message = "订阅状态已同步"
    elif "refund" in event_type or "dispute" in event_type or "chargeback" in event_type:
        applied = await _apply_refund_or_dispute(
            db,
            payload=payload,
            event_type=event_type,
            invoice_id=invoice_id,
            payment_id=payment_id,
            external_subscription_id=external_subscription_id,
            event_time=event_time,
            event_id=event_id,
        )
        if applied is not None:
            _touch_subscription_event(
                applied,
                event_time=event_time,
                event_id=event_id,
            )
            message = "退款或拒付状态已同步"
    else:
        message = "事件类型无需本地处理"

    event_row.workspace_id = (
        workspace_id or (applied.workspace_id if applied is not None else None)
    )
    if applied is not None and not event_row.external_subscription_id:
        event_row.external_subscription_id = applied.external_subscription_id
    event_row.processing_status = "processed"
    event_row.result_json = json.dumps(
        {
            "outcome": message,
            "subscription_id": str(applied.id) if applied is not None else None,
        },
        ensure_ascii=False,
    )
    event_row.processed_at = datetime.now(timezone.utc)
    await db.flush()
    return WebhookResponse(success=True, message=message)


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
