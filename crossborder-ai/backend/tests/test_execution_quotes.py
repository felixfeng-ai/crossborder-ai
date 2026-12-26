"""统一执行报价的计费、确认、过期与副作用测试。"""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models.execution_quote import ExecutionQuote
from app.models.user import User
from app.services.execution_quote_service import (
    ExecutionQuoteChanged,
    ExecutionQuoteExpired,
    ExecutionQuoteStateError,
    confirm_execution_quote,
    consume_execution_quote,
    issue_execution_quote,
    serialize_execution_quote,
)
from app.services.image_quality import image_generation_credits
from app.services.workspaces import ensure_personal_workspace


async def _make_user(
    db_session,
    *,
    email: str,
    plan: str = "professional",
    credits: int = 200,
) -> tuple[User, object]:
    user = User(
        email=email,
        username=email.split("@")[0],
        password_hash="x",
        plan=plan,
        credits=credits,
    )
    db_session.add(user)
    await db_session.flush()
    workspace = await ensure_personal_workspace(db_session, user)
    return user, workspace


@pytest.mark.asyncio
async def test_image_quote_is_confirmed_and_consumed_once(db_session):
    user, workspace = await _make_user(
        db_session,
        email="execution-quote-image@test.com",
    )
    params = {
        "mode": "free_creation",
        "quality_tier": "fast",
        "num_outputs": 2,
    }
    quote = await issue_execution_quote(
        db_session,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_image",
        parameters=params,
    )
    expected_credits = image_generation_credits(
        "free_creation",
        "fast",
        2,
    )

    assert quote.status == "awaiting_confirmation"
    assert quote.total_credits == expected_credits
    payload = serialize_execution_quote(quote)
    assert payload["charge_mode"] == "after_success"
    assert "失败不扣积分" in payload["charge_mode_label"]
    assert payload["refund_policy"] == "no_charge_on_failure"

    confirmed = await confirm_execution_quote(
        db_session,
        quote_id=quote.id,
        user=user,
        workspace_id=workspace.id,
    )
    assert confirmed.status == "confirmed"
    assert confirmed.confirmed_by_user_id == user.id

    consumed = await consume_execution_quote(
        db_session,
        quote_id=quote.id,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_image",
        parameters={**params, "quote_id": str(quote.id), "confirmed": True},
        reference_type="image_generation_task",
        reference_id="task-1",
    )
    assert consumed.status == "consumed"
    assert consumed.reference_type == "image_generation_task"
    assert consumed.reference_id == "task-1"

    with pytest.raises(ExecutionQuoteStateError):
        await consume_execution_quote(
            db_session,
            quote_id=quote.id,
            user=user,
            workspace_id=workspace.id,
            capability="media.generate_image",
            parameters=params,
            reference_type="image_generation_task",
            reference_id="task-2",
        )


@pytest.mark.asyncio
async def test_quote_expires_and_changed_parameters_are_rejected(db_session):
    user, workspace = await _make_user(
        db_session,
        email="execution-quote-expiry@test.com",
    )
    params = {
        "mode": "free_creation",
        "quality_tier": "fast",
        "num_outputs": 1,
    }
    quote = await issue_execution_quote(
        db_session,
        user=user,
        workspace_id=workspace.id,
        capability="media.generate_image",
        parameters=params,
    )
    with pytest.raises(ExecutionQuoteChanged):
        await consume_execution_quote(
            db_session,
            quote_id=quote.id,
            user=user,
            workspace_id=workspace.id,
            capability="media.generate_image",
            parameters={**params, "num_outputs": 4},
            allow_awaiting_confirmation=True,
        )

    quote.status = "awaiting_confirmation"
    quote.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    await db_session.flush()
    with pytest.raises(ExecutionQuoteExpired):
        await confirm_execution_quote(
            db_session,
            quote_id=quote.id,
            user=user,
            workspace_id=workspace.id,
        )
    stored = (
        await db_session.execute(
            select(ExecutionQuote).where(ExecutionQuote.id == quote.id)
        )
    ).scalar_one()
    assert stored.status == "expired"


@pytest.mark.asyncio
async def test_external_platform_action_quote_previews_irreversible_side_effect(
    db_session,
):
    user, workspace = await _make_user(
        db_session,
        email="execution-quote-refund@test.com",
    )
    quote = await issue_execution_quote(
        db_session,
        user=user,
        workspace_id=workspace.id,
        capability="refunds.create",
        target_id="9002",
        parameters={
            "amount": "30.00",
            "currency": "USD",
            "reason": "商品破损",
        },
    )
    payload = serialize_execution_quote(quote)

    assert payload["total_credits"] == 0
    assert payload["charge_mode"] == "free"
    assert payload["action_preview"]["title"] == "即将发起退款"
    action = payload["actions"][0]
    assert action["writes_external_platform"] is True
    assert action["irreversible"] is True
    assert payload["warnings"]


@pytest.mark.asyncio
async def test_execution_quote_api_creates_and_confirms_quote(client, db_session):
    email = f"execution-quote-api-{uuid4().hex[:8]}@test.com"
    registered = await client.post(
        "/api/v1/auth/register",
        json={
            "email": email,
            "username": email.split("@")[0],
            "password": "testpass123",
        },
    )
    assert registered.status_code == 201, registered.text
    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    user.plan = "standard"
    await db_session.commit()
    headers = {"Authorization": f"Bearer {registered.json()['access_token']}"}

    created = await client.post(
        "/api/v1/execution-quotes",
        json={
            "capability": "agent.run",
            "target_id": "agent-task-1",
            "parameters": {"instruction": "总结今日待办"},
        },
        headers=headers,
    )
    assert created.status_code == 201, created.text
    payload = created.json()
    assert payload["charge_mode"] == "after_success"
    assert payload["total_credits"] == 1

    confirmed = await client.post(
        f"/api/v1/execution-quotes/{payload['id']}/confirm",
        headers=headers,
    )
    assert confirmed.status_code == 200, confirmed.text
    assert confirmed.json()["status"] == "confirmed"
