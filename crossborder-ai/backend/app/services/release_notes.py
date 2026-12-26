"""解析用户版本公告，并从内部变更报告完成审计解析。"""

from __future__ import annotations

import json
import re
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import NotificationOutbox
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.services.notifications import create_notification


REPORT_PATH = (
    Path(__file__).resolve().parents[3] / "VeyaShip_CHANGE_REPORT.md"
)
USER_RELEASES_PATH = (
    Path(__file__).resolve().parents[1] / "data" / "user_release_notes.json"
)
RELEASE_HEADING = re.compile(
    r"^##\s+(v\d+\.\d+\.\d+)\s+-\s+(\d{4}-\d{2}-\d{2})\s*$",
    re.MULTILINE,
)
SECTION_HEADING = re.compile(r"^###\s+(.+?)\s*$", re.MULTILINE)
INTERNAL_SECTION_TITLES = (
    "业务变化",
    "技术变化",
    "关键逻辑",
)
USER_SECTION_KINDS = {"new", "improved", "fixed"}


def _clean_lines(value: str) -> list[str]:
    return [
        line.strip()
        for line in value.splitlines()
        if line.strip() and not line.strip().startswith("```")
    ]


def _section_items(value: str) -> list[str]:
    items: list[str] = []
    current = ""
    for line in _clean_lines(value):
        bullet = re.match(r"^(?:[-*]|\d+\.)\s+(.+)$", line)
        if bullet:
            if current:
                items.append(current)
            current = bullet.group(1).strip()
        elif current:
            current = f"{current} {line}".strip()
    if current:
        items.append(current)
    return items


def _parse_sections(body: str) -> tuple[str, list[dict[str, Any]]]:
    matches = list(SECTION_HEADING.finditer(body))
    summary = ""
    sections: list[dict[str, Any]] = []
    for index, match in enumerate(matches):
        title = match.group(1).strip()
        end = matches[index + 1].start() if index + 1 < len(matches) else len(body)
        value = body[match.end() : end].strip()
        if title == "交付主题" and not summary:
            paragraphs = [
                " ".join(_clean_lines(part))
                for part in re.split(r"\n\s*\n", value)
                if _clean_lines(part)
            ]
            summary = paragraphs[0] if paragraphs else ""
            continue
        if title not in INTERNAL_SECTION_TITLES:
            continue
        items = _section_items(value)
        if items:
            sections.append({"title": title, "items": items})
    return summary, sections


def parse_releases(report_text: str) -> list[dict[str, Any]]:
    """按报告中的出现顺序解析正式版本，顶部版本优先。"""

    matches = list(RELEASE_HEADING.finditer(report_text or ""))
    releases: list[dict[str, Any]] = []
    for index, match in enumerate(matches):
        end = matches[index + 1].start() if index + 1 < len(matches) else len(report_text)
        version, released_at = match.groups()
        summary, sections = _parse_sections(report_text[match.end() : end])
        releases.append(
            {
                "id": version,
                "version": version,
                "released_at": released_at,
                "title": f"VeyaShip {version} 版本更新",
                "summary": summary or "本次版本包含功能改进与问题修复。",
                "sections": sections,
            }
        )
    return releases


def parse_latest_release(report_text: str) -> dict[str, Any]:
    """返回报告顶部第一个正式版本。"""

    releases = parse_releases(report_text)
    if not releases:
        raise ValueError("变更报告中没有正式版本")
    return releases[0]


def _validate_user_release(release: dict[str, Any]) -> dict[str, Any]:
    version = str(release.get("version") or "")
    if not re.fullmatch(r"v\d+\.\d+\.\d+", version):
        raise ValueError("用户公告版本号格式无效")
    released_at = str(release.get("released_at") or "")
    date.fromisoformat(released_at)
    title = str(release.get("title") or "").strip()
    summary = str(release.get("summary") or "").strip()
    sections = release.get("sections")
    if not title or not summary or not isinstance(sections, list):
        raise ValueError("用户公告缺少标题、摘要或变更分组")
    clean_sections: list[dict[str, Any]] = []
    for section in sections:
        kind = str(section.get("kind") or "")
        heading = str(section.get("title") or "").strip()
        items = [
            str(item).strip()
            for item in (section.get("items") or [])
            if str(item).strip()
        ]
        if kind not in USER_SECTION_KINDS or not heading or not items:
            raise ValueError("用户公告变更分组格式无效")
        clean_sections.append(
            {"kind": kind, "title": heading, "items": items}
        )
    return {
        "id": version,
        "version": version,
        "released_at": released_at,
        "title": title,
        "summary": summary,
        "sections": clean_sections,
    }


def load_releases(path: str | Path = USER_RELEASES_PATH) -> list[dict[str, Any]]:
    release_path = Path(path)
    if not release_path.is_file():
        return []
    try:
        payload = json.loads(release_path.read_text(encoding="utf-8"))
        releases = payload.get("releases")
        if not isinstance(releases, list):
            return []
        return [_validate_user_release(item) for item in releases]
    except (OSError, UnicodeError, ValueError, TypeError, json.JSONDecodeError):
        return []


def load_latest_release(
    path: str | Path = USER_RELEASES_PATH,
) -> dict[str, Any] | None:
    releases = load_releases(path)
    return releases[0] if releases else None


def get_release(
    version: str,
    path: str | Path = USER_RELEASES_PATH,
) -> dict[str, Any] | None:
    normalized = version if str(version).startswith("v") else f"v{version}"
    return next(
        (
            release
            for release in load_releases(path)
            if release["version"] == normalized
        ),
        None,
    )


async def sync_release_notifications(
    db: AsyncSession,
    *,
    release: dict[str, Any] | None = None,
    today: date | None = None,
) -> dict[str, Any]:
    """向所有正常工作的成员分发版本，重复调度保持幂等。"""

    business_today = today or datetime.now(ZoneInfo("Asia/Shanghai")).date()
    if release is not None:
        releases = [release]
        latest_version = release["version"]
    else:
        manifest = load_releases()
        if not manifest:
            return {"version": None, "created": 0, "skipped": 0}
        latest = manifest[0]
        latest_version = latest["version"]
        latest_date = date.fromisoformat(str(latest["released_at"]))
        # 同一发布日可能连续上线多个版本；最新版本发布当日及次日补发整批，
        # 避免只发出最后一条，同时不让新成员收到更早的历史公告。
        if latest_date >= business_today - timedelta(days=1):
            releases = [
                item
                for item in manifest
                if item["released_at"] == latest["released_at"]
            ]
        else:
            releases = [latest]
        releases = list(reversed(releases))

    syncable = []
    has_future_release = False
    for item in releases:
        released_at = date.fromisoformat(str(item["released_at"]))
        if released_at > business_today:
            has_future_release = True
            continue
        syncable.append(item)
    if not syncable:
        return {
            "version": latest_version,
            "created": 0,
            "skipped": 0,
            **({"reason": "not_released_yet"} if has_future_release else {}),
        }

    rows = (
        await db.execute(
            select(WorkspaceMember.workspace_id, WorkspaceMember.user_id)
            .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
            .join(User, User.id == WorkspaceMember.user_id)
            .where(
                WorkspaceMember.status == "active",
                Workspace.status == "active",
                User.deleted_at.is_(None),
            )
        )
    ).all()
    created = 0
    skipped = 0
    for item in syncable:
        dedupe_key = f"product-release:{item['version']}"
        for workspace_id, user_id in rows:
            existing = (
                await db.execute(
                    select(NotificationOutbox.id).where(
                        NotificationOutbox.workspace_id == workspace_id,
                        NotificationOutbox.user_id == user_id,
                        NotificationOutbox.dedupe_key == dedupe_key,
                    )
                )
            ).scalar_one_or_none()
            if existing is not None:
                skipped += 1
                continue
            await create_notification(
                db,
                workspace_id=workspace_id,
                user_id=user_id,
                notification_type="product_release",
                title=f"VeyaShip {item['version']} 已发布",
                body=str(item["summary"])[:500],
                deep_link=f"/app/releases/{item['version']}",
                dedupe_key=dedupe_key,
            )
            created += 1
    await db.flush()
    result = {
        "version": latest_version,
        "created": created,
        "skipped": skipped,
    }
    if has_future_release and not created and not skipped:
        result["reason"] = "not_released_yet"
    return result
