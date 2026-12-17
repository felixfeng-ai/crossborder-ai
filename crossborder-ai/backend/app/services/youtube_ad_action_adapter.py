"""YouTube/Google Ads 受控广告动作适配器。"""

from __future__ import annotations

import json
import time
import uuid
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.crypto import decrypt_value, encrypt_value
from app.models.ad_launch import AdLaunchDraft
from app.models.market_validation import MarketValidationExperiment
from app.models.platform_connection import PlatformConnection
from app.services.ad_launch_lifecycle import apply_provider_snapshot
from app.services.action_runtime import (
    ActionExecution,
    ActionVerification,
)
from app.services.market_validation_delivery import (
    ValidationDeliveryError,
    validate_validation_budget_proposal,
)
from app.services.youtube_ads import (
    GOOGLE_ADS_BASE_URL,
    YouTubeAdsError,
    _google_ads_headers,
    mutate_google_ads,
    normalize_customer_id,
    refresh_google_access_token,
    token_credentials,
)


class YouTubeAdActionError(ValueError):
    """可安全返回给用户的广告动作错误。"""


def _micros_from_budget(value: Any) -> int:
    """把日预算金额转换为 Google Ads micros。"""

    try:
        amount = Decimal(str(value))
    except Exception as exc:
        raise YouTubeAdActionError("预算金额无效") from exc
    if amount <= 0:
        raise YouTubeAdActionError("预算金额必须大于 0")
    return int((amount * Decimal("1000000")).to_integral_value())


async def _valid_token(
    db: AsyncSession,
    connection: PlatformConnection,
) -> str:
    """读取可用 Token；临近过期时刷新并重新加密保存。"""

    try:
        credentials = json.loads(decrypt_value(connection.credentials))
    except (TypeError, ValueError, json.JSONDecodeError) as exc:
        raise YouTubeAdActionError("Google 授权数据损坏，请重新连接") from exc
    expires_at = int(credentials.get("expires_at") or 0)
    if expires_at > int(time.time()) + 120:
        return str(credentials.get("access_token") or "")
    refresh_token = str(credentials.get("refresh_token") or "")
    if not refresh_token:
        raise YouTubeAdActionError("Google 授权已过期，请重新连接")
    refreshed = await refresh_google_access_token(refresh_token)
    credentials = token_credentials(
        refreshed,
        previous_refresh_token=refresh_token,
    )
    connection.credentials = encrypt_value(
        json.dumps(credentials, ensure_ascii=False, separators=(",", ":"))
    )
    metadata = json.loads(connection.metadata_json or "{}")
    metadata["token_expires_at"] = credentials["expires_at"]
    connection.metadata_json = json.dumps(metadata, ensure_ascii=False)
    await db.flush()
    return str(credentials["access_token"])


async def read_google_ads_campaign_state(
    *,
    access_token: str,
    customer_id: str,
    campaign_id: str,
) -> dict[str, Any]:
    """从 Google Ads 回读 Campaign 状态和预算资源。"""

    customer = normalize_customer_id(customer_id)
    version = (settings.GOOGLE_ADS_API_VERSION or "v26").strip()
    query = (
        "SELECT campaign.id, campaign.status, campaign.resource_name, "
        "campaign_budget.resource_name, campaign_budget.amount_micros "
        "FROM campaign "
        f"WHERE campaign.id = {int(campaign_id)} LIMIT 1"
    )
    url = (
        f"{GOOGLE_ADS_BASE_URL}/{version}/customers/"
        f"{customer}/googleAds:search"
    )
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30, connect=10)) as client:
            response = await client.post(
                url,
                headers=_google_ads_headers(access_token),
                json={"query": query},
            )
    except httpx.HTTPError as exc:
        raise YouTubeAdActionError("读取广告状态失败") from exc
    if response.status_code != 200:
        raise YouTubeAdActionError(f"读取广告状态失败：{response.text[:240]}")
    results = response.json().get("results") or []
    if not results:
        raise YouTubeAdActionError("Google Ads 未返回该 Campaign")
    row = results[0]
    campaign = row.get("campaign") or {}
    budget = row.get("campaignBudget") or {}
    return {
        "campaign_id": str(campaign.get("id") or campaign_id),
        "campaign_resource_name": str(campaign.get("resourceName") or ""),
        "status": str(campaign.get("status") or ""),
        "budget_resource_name": str(budget.get("resourceName") or ""),
        "daily_budget_micros": str(budget.get("amountMicros") or "0"),
    }


class YouTubeAdActionAdapter:
    """实现 ActionAdapter 协议的 YouTube 广告动作。"""

    channel = "youtube"

    def __init__(
        self,
        db: AsyncSession,
        *,
        user_id,
        workspace_id,
    ) -> None:
        self.db = db
        self.user_id = user_id
        self.workspace_id = workspace_id

    async def _context(
        self,
        target_id: str,
    ) -> tuple[AdLaunchDraft, PlatformConnection, str, str]:
        """加载工作区草稿、连接、Token 和 Customer ID。"""

        try:
            launch_id = uuid.UUID(str(target_id))
        except (TypeError, ValueError) as exc:
            raise YouTubeAdActionError("投放草稿 ID 无效") from exc
        draft = (
            await self.db.execute(
                select(AdLaunchDraft).where(
                    AdLaunchDraft.id == launch_id,
                    AdLaunchDraft.user_id == self.user_id,
                    AdLaunchDraft.workspace_id == self.workspace_id,
                    AdLaunchDraft.channel == "youtube",
                )
            )
        ).scalar_one_or_none()
        if draft is None or not draft.external_campaign_id:
            raise YouTubeAdActionError("投放草稿不存在或尚未创建真实广告")
        connection = (
            await self.db.execute(
                select(PlatformConnection)
                .where(
                    PlatformConnection.user_id == self.user_id,
                    PlatformConnection.platform == "youtube_ads",
                    PlatformConnection.status == "active",
                )
                .order_by(PlatformConnection.updated_at.desc())
                .limit(1)
            )
        ).scalar_one_or_none()
        if connection is None:
            raise YouTubeAdActionError("请先连接 YouTube 广告账号")
        metadata = json.loads(connection.metadata_json or "{}")
        customer_id = str(metadata.get("selected_customer_id") or "").strip()
        if not customer_id:
            raise YouTubeAdActionError("缺少 Google Ads Customer ID")
        return (
            draft,
            connection,
            await _valid_token(self.db, connection),
            normalize_customer_id(customer_id),
        )

    @staticmethod
    def _assert_version(draft: AdLaunchDraft, input_data: dict) -> None:
        """拒绝在草稿已被同步更新后继续执行旧动作。"""

        expected = input_data.get("draft_provider_version")
        if expected not in (None, "") and int(expected) != int(
            draft.provider_version or 1
        ):
            raise YouTubeAdActionError("投放状态已更新，请重新确认后再执行")

    async def _recheck_validation_budget(
        self,
        draft: AdLaunchDraft,
        proposed_total: Decimal,
    ) -> None:
        """执行前重新读取验证实验和预算，防止确认后被其他动作占用。"""

        if draft.marketing_campaign_id is None:
            return
        experiment = (
            await self.db.execute(
                select(MarketValidationExperiment).where(
                    MarketValidationExperiment.workspace_id
                    == draft.workspace_id,
                    MarketValidationExperiment.campaign_id
                    == draft.marketing_campaign_id,
                )
            )
        ).scalars().first()
        if experiment is None:
            return
        if draft.currency.upper() != experiment.test_budget_currency.upper():
            raise YouTubeAdActionError("投放币种与验证实验预算币种不一致")
        try:
            await validate_validation_budget_proposal(
                self.db,
                experiment,
                proposed_total=proposed_total,
                exclude_draft_id=draft.id,
            )
        except ValidationDeliveryError as exc:
            raise YouTubeAdActionError(str(exc)) from exc

    async def read_status(self, target_id: str) -> dict[str, Any]:
        """读取草稿当前 Google Ads 状态，供投放中心手动同步。"""

        draft, _connection, token, customer_id = await self._context(target_id)
        return await read_google_ads_campaign_state(
            access_token=token,
            customer_id=customer_id,
            campaign_id=str(draft.external_campaign_id),
        )

    async def preflight(
        self,
        *,
        action_id: str,
        target_id: str,
        input_data: dict,
    ) -> dict:
        """执行前读取真实状态，并阻止超上限预算。"""

        draft, _connection, token, customer_id = await self._context(target_id)
        self._assert_version(draft, input_data)
        if action_id == "ads.campaign.resume":
            current = await read_google_ads_campaign_state(
                access_token=token,
                customer_id=customer_id,
                campaign_id=str(draft.external_campaign_id),
            )
            if current.get("status") != "PAUSED":
                raise YouTubeAdActionError("只有平台状态为暂停的广告可以启用")
            await self._recheck_validation_budget(
                draft,
                Decimal(str(draft.daily_budget))
                * int(draft.duration_days or 0),
            )
            return current
        if action_id == "ads.campaign.budget.update":
            requested = input_data.get("daily_budget")
            cap = input_data.get("max_daily_budget")
            if requested in (None, "") or cap in (None, ""):
                raise YouTubeAdActionError("修改预算必须提供日预算和预算上限")
            if Decimal(str(requested)) > Decimal(str(cap)):
                raise YouTubeAdActionError("日预算不能超过用户确认的预算上限")
            await self._recheck_validation_budget(
                draft,
                Decimal(str(requested)) * int(draft.duration_days or 0),
            )
        return await read_google_ads_campaign_state(
            access_token=token,
            customer_id=customer_id,
            campaign_id=str(draft.external_campaign_id),
        )

    async def execute(
        self,
        *,
        action_id: str,
        target_id: str,
        input_data: dict,
        idempotency_key: str,
    ) -> ActionExecution:
        """提交 Google Ads Mutate，写接口成功仍需回读。"""

        draft, _connection, token, customer_id = await self._context(target_id)
        self._assert_version(draft, input_data)
        before = await read_google_ads_campaign_state(
            access_token=token,
            customer_id=customer_id,
            campaign_id=str(draft.external_campaign_id),
        )
        campaign_resource = before["campaign_resource_name"]
        if action_id in {"ads.campaign.pause", "ads.campaign.resume"}:
            status = "PAUSED" if action_id.endswith("pause") else "ENABLED"
            operations = [
                {
                    "campaignOperation": {
                        "update": {
                            "resourceName": campaign_resource,
                            "status": status,
                        }
                    },
                    "updateMask": "status",
                }
            ]
        elif action_id == "ads.campaign.budget.update":
            budget_resource = before.get("budget_resource_name") or ""
            if not budget_resource:
                raise YouTubeAdActionError("Google Ads 未返回预算资源，无法修改预算")
            operations = [
                {
                    "campaignBudgetOperation": {
                        "update": {
                            "resourceName": budget_resource,
                            "amountMicros": str(
                                _micros_from_budget(input_data["daily_budget"])
                            ),
                        }
                    },
                    "updateMask": "amount_micros",
                }
            ]
        else:
            raise YouTubeAdActionError("不支持的广告动作")
        if action_id == "ads.campaign.resume":
            await self._recheck_validation_budget(
                draft,
                Decimal(str(draft.daily_budget))
                * int(draft.duration_days or 0),
            )
        elif action_id == "ads.campaign.budget.update":
            await self._recheck_validation_budget(
                draft,
                Decimal(str(input_data["daily_budget"]))
                * int(draft.duration_days or 0),
            )
        response = await mutate_google_ads(
            access_token=token,
            customer_id=customer_id,
            operations=operations,
            validate_only=False,
        )
        return ActionExecution(
            external_id=str(response.get("requestId") or idempotency_key),
            output={
                "request": response,
                "before": before,
                "requested_daily_budget": (
                    input_data.get("daily_budget")
                    if action_id == "ads.campaign.budget.update"
                    else None
                ),
            },
        )

    async def verify(
        self,
        *,
        action_id: str,
        target_id: str,
        execution: ActionExecution,
    ) -> ActionVerification:
        """回读平台最终状态，不能把写接口返回当成成功。"""

        draft, _connection, token, customer_id = await self._context(target_id)
        snapshot = await read_google_ads_campaign_state(
            access_token=token,
            customer_id=customer_id,
            campaign_id=str(draft.external_campaign_id),
        )
        if action_id == "ads.campaign.pause":
            matched = snapshot["status"] == "PAUSED"
        elif action_id == "ads.campaign.resume":
            matched = snapshot["status"] == "ENABLED"
        elif action_id == "ads.campaign.budget.update":
            before = (execution.output or {}).get("before") or {}
            requested = str(
                _micros_from_budget(
                    (execution.output or {}).get("requested_daily_budget")
                    or before.get("requested_daily_budget")
                )
            )
            matched = snapshot["daily_budget_micros"] == requested
        else:
            raise YouTubeAdActionError("不支持的广告动作")
        apply_provider_snapshot(draft, snapshot, matched=matched)
        if action_id == "ads.campaign.budget.update" and matched:
            requested_budget = (execution.output or {}).get(
                "requested_daily_budget"
            )
            if requested_budget not in (None, ""):
                draft.daily_budget = Decimal(str(requested_budget))
        await self.db.flush()
        return ActionVerification(
            matched=matched,
            snapshot=snapshot,
            details={"action_id": action_id},
            terminal=True,
        )
