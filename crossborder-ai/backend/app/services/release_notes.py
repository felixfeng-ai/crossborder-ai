"""从正式变更报告生成版本公告并同步给工作区成员。"""

from __future__ import annotations

import re
from datetime import date
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.notification import NotificationOutbox
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.services.notifications import create_notification


REPORT_PATH = (
    Path(__file__).resolve().parents[3] / "VeyaShip_CHANGE_REPORT.md"
)
RELEASE_HEADING = re.compile(
    r"^##\s+(v\d+\.\d+\.\d+)\s+-\s+(\d{4}-\d{2}-\d{2})\s*$",
    re.MULTILINE,
)
SECTION_HEADING = re.compile(r"^###\s+(.+?)\s*$", re.MULTILINE)
USER_VISIBLE_SECTION_TITLES = (
    "业务变化",
    "技术变化",
    "关键逻辑",
)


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
        if title not in USER_VISIBLE_SECTION_TITLES:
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


def load_releases(path: str | Path = REPORT_PATH) -> list[dict[str, Any]]:
    report_path = Path(path)
    if not report_path.is_file():
        return []
    try:
        return parse_releases(report_path.read_text(encoding="utf-8"))
    except (OSError, UnicodeError, ValueError):
        return []


def load_latest_release(path: str | Path = REPORT_PATH) -> dict[str, Any] | None:
    releases = load_releases(path)
    return releases[0] if releases else None


def get_release(
    version: str,
    path: str | Path = REPORT_PATH,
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
    """向所有正常工作的成员分发最新版本，重复调度保持幂等。"""

    release = release or load_latest_release()
    if release is None:
        return {"version": None, "created": 0, "skipped": 0}
    released_at = date.fromisoformat(str(release["released_at"]))
    if released_at > (today or date.today()):
        return {
            "version": release["version"],
            "created": 0,
            "skipped": 0,
            "reason": "not_released_yet",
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
    dedupe_key = f"product-release:{release['version']}"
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
            title=f"VeyaShip {release['version']} 已发布",
            body=str(release["summary"])[:500],
            deep_link=f"/app/releases/{release['version']}",
            dedupe_key=dedupe_key,
        )
        created += 1
    await db.flush()
    return {
        "version": release["version"],
        "created": created,
        "skipped": skipped,
    }
