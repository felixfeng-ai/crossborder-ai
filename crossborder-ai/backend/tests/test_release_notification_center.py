"""版本公告解析与通知分发测试。"""

from datetime import date

import pytest
from sqlalchemy import select

from app.models.notification import NotificationOutbox
from app.models.user import User
from app.models.workspace import WorkspaceMember
from app.services.release_notes import (
    load_latest_release,
    parse_latest_release,
    sync_release_notifications,
)
from app.services.workspaces import ensure_personal_workspace


RELEASE_REPORT = """
# VeyaShip 变更报告

# Web 发布记录

## v1.4.13 - 2026-12-11

### 交付主题

版本公告进入通知中心，用户可以从通知打开完整详情。

### 业务变化

- 新版本发布后自动通知工作区成员。
- 通知点击进入版本详情页。

### 技术变化

- 从变更报告读取最新正式版本。
- 按用户、工作区和版本幂等去重。

### 验证

- 后端专项通过。

## v1.4.12 - 2026-12-03

### 交付主题

旧版本不应被选为最新公告。
"""


def test_parse_latest_release_uses_first_report_section():
    release = parse_latest_release(RELEASE_REPORT)

    assert release["version"] == "v1.4.13"
    assert release["released_at"] == "2026-12-11"
    assert "通知中心" in release["summary"]
    assert release["sections"][0]["title"] == "业务变化"
    assert release["sections"][0]["items"] == [
        "新版本发布后自动通知工作区成员。",
        "通知点击进入版本详情页。",
    ]


def test_parse_latest_release_rejects_empty_report():
    with pytest.raises(ValueError, match="没有正式版本"):
        parse_latest_release("# 空报告")


def test_user_release_manifest_only_contains_user_facing_groups():
    release = load_latest_release()

    assert release is not None
    assert release["version"] == "v1.4.26"
    assert {section["title"] for section in release["sections"]} <= {
        "新增",
        "改进",
        "修复",
    }
    text = str(release)
    assert "worker" not in text
    assert "接口" not in text
    assert "变更报告" not in text


@pytest.mark.asyncio
async def test_release_notifications_backfill_same_day_batch_once(
    db_session,
    monkeypatch,
):
    owner = User(
        email="release-batch@example.com",
        username="release-batch",
        password_hash="not-used",
    )
    db_session.add(owner)
    await db_session.commit()
    workspace = await ensure_personal_workspace(db_session, owner)
    await db_session.commit()
    manifest = [
        {
            "version": "v1.4.26",
            "released_at": "2026-12-19",
            "title": "工作台首屏更快",
            "summary": "同一天晚间发布的性能版本。",
            "sections": [],
        },
        {
            "version": "v1.4.25",
            "released_at": "2026-12-19",
            "title": "合规直接输入",
            "summary": "同一天下午发布的合规版本。",
            "sections": [],
        },
        {
            "version": "v1.4.23",
            "released_at": "2026-12-18",
            "title": "历史版本",
            "summary": "更早的版本不应再次通知。",
            "sections": [],
        },
    ]
    monkeypatch.setattr(
        "app.services.release_notes.load_releases",
        lambda: manifest,
    )

    first = await sync_release_notifications(
        db_session,
        today=date(2026, 12, 19),
    )
    await db_session.commit()
    second = await sync_release_notifications(
        db_session,
        today=date(2026, 12, 19),
    )
    await db_session.commit()

    rows = (
        await db_session.execute(
            select(NotificationOutbox)
            .where(
                NotificationOutbox.workspace_id == workspace.id,
                NotificationOutbox.notification_type == "product_release",
            )
            .order_by(NotificationOutbox.created_at.asc())
        )
    ).scalars().all()
    assert first["version"] == "v1.4.26"
    assert first["created"] == 2
    assert second["created"] == 0
    assert second["skipped"] == 2
    assert {row.dedupe_key for row in rows} == {
        "product-release:v1.4.25",
        "product-release:v1.4.26",
    }


@pytest.mark.asyncio
async def test_release_detail_api_returns_structured_sections(
    client,
    auth_headers,
    monkeypatch,
):
    release = {
        "id": "v1.4.13",
        "version": "v1.4.13",
        "released_at": "2026-12-11",
        "title": "VeyaShip v1.4.13 版本更新",
        "summary": "版本公告进入通知中心。",
        "sections": [{"title": "业务变化", "items": ["通知可打开详情。"]}],
    }
    monkeypatch.setattr(
        "app.routers.releases.get_release",
        lambda _version: release,
    )

    response = await client.get(
        "/api/v1/releases/v1.4.13",
        headers=auth_headers,
    )

    assert response.status_code == 200
    assert response.json()["sections"][0]["title"] == "业务变化"


@pytest.mark.asyncio
async def test_release_notifications_are_fanned_out_once(db_session):
    owner = User(
        email="release-owner@example.com",
        username="release-owner",
        password_hash="not-used",
    )
    member = User(
        email="release-member@example.com",
        username="release-member",
        password_hash="not-used",
    )
    db_session.add_all([owner, member])
    await db_session.commit()
    workspace = await ensure_personal_workspace(db_session, owner)
    db_session.add(
        WorkspaceMember(
            workspace_id=workspace.id,
            user_id=member.id,
            role="operator",
            status="active",
        )
    )
    await db_session.commit()
    release = {
        "version": "v1.4.13",
        "released_at": "2026-12-11",
        "title": "版本公告进入通知中心",
        "summary": "新版本发布后自动通知工作区成员。",
        "sections": [],
    }

    first = await sync_release_notifications(db_session, release=release)
    await db_session.commit()
    second = await sync_release_notifications(db_session, release=release)
    await db_session.commit()

    rows = (
        await db_session.execute(
            select(NotificationOutbox).where(
                NotificationOutbox.workspace_id == workspace.id,
                NotificationOutbox.notification_type == "product_release",
            )
        )
    ).scalars().all()
    assert first["created"] == 2
    assert second["created"] == 0
    assert len(rows) == 2
    assert {row.user_id for row in rows} == {owner.id, member.id}
    assert all(
        row.deep_link == "/app/releases/v1.4.13"
        for row in rows
    )
