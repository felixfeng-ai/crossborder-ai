"""广告投放草稿的平台状态映射与同步。"""

from datetime import datetime, timezone

from app.models.ad_launch import AdLaunchDraft


def apply_provider_snapshot(
    draft: AdLaunchDraft,
    snapshot: dict,
    *,
    matched: bool | None = None,
) -> AdLaunchDraft:
    """把 Google Ads 回读快照写入本地草稿，不猜测未知状态。"""

    provider_status = str(snapshot.get("status") or "").strip().upper()
    draft.provider_status = provider_status or None
    draft.status_synced_at = datetime.now(timezone.utc)
    draft.provider_version = int(draft.provider_version or 1) + 1
    if provider_status == "ENABLED":
        draft.status = "active"
        draft.error = None
    elif provider_status == "PAUSED":
        if draft.status in {
            "active",
            "paused",
            "activation_pending",
            "activation_failed",
        }:
            draft.status = "paused"
        elif draft.status not in {"paused_ready"}:
            draft.status = "paused_ready"
        if matched is not False:
            draft.error = None
    elif provider_status == "REMOVED":
        draft.status = "removed"
    if matched is False:
        draft.error = "平台状态与请求动作不一致，请重新核对后重试"
    elif matched is True:
        draft.error = None
    return draft
