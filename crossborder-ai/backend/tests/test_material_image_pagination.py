"""素材图片列表游标分页测试。"""

from datetime import datetime, timezone
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models.image_asset import ImageAsset
from app.models.user import User
from app.services.workspaces import ensure_personal_workspace


async def _seed_assets(db_session) -> list[str]:
    """写入包含相同创建时间的两条素材，验证并列排序稳定。"""

    user = (
        await db_session.execute(select(User).where(User.email == "test@example.com"))
    ).scalar_one()
    workspace = await ensure_personal_workspace(db_session, user)
    latest_ids = sorted([uuid4(), uuid4()], key=str, reverse=True)
    rows = [
        (
            latest_ids[0],
            "素材 5",
            datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc),
        ),
        (
            latest_ids[1],
            "素材 4",
            datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc),
        ),
        (
            uuid4(),
            "素材 3",
            datetime(2026, 12, 15, 11, 0, tzinfo=timezone.utc),
        ),
        (
            uuid4(),
            "素材 2",
            datetime(2026, 12, 15, 10, 0, tzinfo=timezone.utc),
        ),
        (
            uuid4(),
            "素材 1",
            datetime(2026, 12, 15, 9, 0, tzinfo=timezone.utc),
        ),
    ]
    for index, (asset_id, name, created_at) in enumerate(rows):
        db_session.add(
            ImageAsset(
                id=asset_id,
                user_id=user.id,
                workspace_id=workspace.id,
                name=name,
                kind="upload",
                storage_key=f"pagination-{index}.webp",
                content_type="image/webp",
                width=100,
                height=100,
                file_size=100,
                created_at=created_at,
            )
        )
    await db_session.commit()
    return [str(row[0]) for row in rows]


@pytest.mark.asyncio
async def test_asset_list_cursor_paginates_without_duplicates_or_gaps(
    client,
    auth_headers,
    db_session,
):
    """三页遍历应覆盖全部素材，同一时间素材按 ID 倒序切页。"""

    expected = await _seed_assets(db_session)
    collected: list[str] = []
    cursor: str | None = None
    page_count = 0

    while True:
        params = {"limit": 2}
        if cursor:
            params["cursor"] = cursor
        response = await client.get(
            "/api/v1/images/assets",
            params=params,
            headers=auth_headers,
        )
        assert response.status_code == 200, response.text
        payload = response.json()
        assert payload["total"] == 5
        collected.extend(item["id"] for item in payload["items"])
        page_count += 1
        if not payload["has_more"]:
            assert payload["next_cursor"] is None
            break
        cursor = payload["next_cursor"]
        assert cursor

    assert page_count == 3
    assert collected == expected
    assert len(set(collected)) == len(collected)


@pytest.mark.asyncio
async def test_asset_list_without_limit_keeps_full_response(
    client,
    auth_headers,
    db_session,
):
    """不传分页参数时保持旧客户端依赖的全量返回行为。"""

    await _seed_assets(db_session)

    response = await client.get(
        "/api/v1/images/assets",
        headers=auth_headers,
    )

    assert response.status_code == 200
    payload = response.json()
    assert len(payload["items"]) == 5
    assert payload["has_more"] is False
    assert payload["next_cursor"] is None


@pytest.mark.asyncio
async def test_asset_list_rejects_invalid_cursor(
    client,
    auth_headers,
):
    """损坏游标必须返回明确 400，不能悄悄退回第一页造成重复加载。"""

    response = await client.get(
        "/api/v1/images/assets",
        params={"limit": 2, "cursor": "not-a-valid-cursor"},
        headers=auth_headers,
    )

    assert response.status_code == 400
    assert "分页游标" in response.json()["detail"]
