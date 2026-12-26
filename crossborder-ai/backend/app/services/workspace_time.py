"""工作区业务时区的唯一解析入口。"""

from __future__ import annotations

import json
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import NotificationPreference
from app.models.workspace import Workspace


DEFAULT_WORKSPACE_TIMEZONE = "Asia/Shanghai"


def normalize_timezone_name(value: str | None) -> str | None:
    """校验 IANA 时区名称；空值返回 None，非法值也返回 None。"""

    candidate = str(value or "").strip()
    if not candidate:
        return None
    try:
        ZoneInfo(candidate)
    except ZoneInfoNotFoundError:
        return None
    return candidate


def parse_workspace_settings(workspace: Workspace) -> dict:
    """容错解析工作区设置，损坏内容按空设置处理。"""

    try:
        parsed = json.loads(workspace.settings_json or "{}")
    except (TypeError, json.JSONDecodeError):
        return {}
    return parsed if isinstance(parsed, dict) else {}


async def get_workspace_timezone(
    db: AsyncSession,
    workspace: Workspace,
) -> str:
    """读取工作区业务时区，兼容旧版本只写了通知偏好的数据。"""

    settings = parse_workspace_settings(workspace)
    configured = normalize_timezone_name(settings.get("timezone"))
    if configured:
        return configured

    legacy = (
        await db.execute(
            select(NotificationPreference)
            .where(NotificationPreference.workspace_id == workspace.id)
            .order_by(desc(NotificationPreference.updated_at))
            .limit(1)
        )
    ).scalar_one_or_none()
    migrated = normalize_timezone_name(
        legacy.timezone if legacy is not None else None
    )
    if migrated:
        settings["timezone"] = migrated
        workspace.settings_json = json.dumps(
            settings,
            ensure_ascii=False,
            sort_keys=True,
        )
        await db.flush()
        return migrated
    return DEFAULT_WORKSPACE_TIMEZONE


async def set_workspace_timezone(
    db: AsyncSession,
    workspace: Workspace,
    value: str,
) -> str:
    """写入并返回已经校验的工作区业务时区。"""

    normalized = normalize_timezone_name(value)
    if normalized is None:
        raise ValueError("请选择一个有效时区")
    settings = parse_workspace_settings(workspace)
    settings["timezone"] = normalized
    workspace.settings_json = json.dumps(
        settings,
        ensure_ascii=False,
        sort_keys=True,
    )
    await db.flush()
    return normalized
