"""广告投放中心的草稿、权限状态和幂等行为测试。"""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select

from app.models.marketing_video import MarketingVideoProject
from app.models.user import User
from app.models.workspace import WorkspaceMember


def _draft_payload(**overrides) -> dict:
    payload = {
        "channel": "youtube",
        "title": "身体油美国市场测试",
        "objective": "sales",
        "creative_video_project_id": None,
        "market": "US",
        "language": "en",
        "daily_budget": 35,
        "currency": "USD",
        "duration_days": 7,
        "audience": {
            "country_codes": ["US"],
            "age_min": 18,
            "age_max": 45,
            "languages": ["en"],
            "interests": ["beauty", "wellness"],
            "exclusions": ["existing_customers"],
        },
        "budget_confirmed": True,
        "audience_confirmed": True,
    }
    payload.update(overrides)
    return payload


async def _user_and_workspace(db_session, email: str):
    """读取认证夹具创建的测试用户与个人工作区。"""

    user = (
        await db_session.execute(select(User).where(User.email == email))
    ).scalar_one()
    membership = (
        await db_session.execute(
            select(WorkspaceMember).where(WorkspaceMember.user_id == user.id)
        )
    ).scalar_one()
    return user, membership.workspace_id


@pytest.mark.asyncio
async def test_overview_returns_meta_and_youtube_permissions(
    client: AsyncClient,
    auth_headers: dict,
):
    response = await client.get("/api/v1/ad-launches/overview", headers=auth_headers)

    assert response.status_code == 200
    channels = {item["channel"]: item for item in response.json()["channels"]}
    assert set(channels) == {"meta", "youtube"}
    assert "ads_management" in channels["meta"]["oauth_scopes"]
    assert any(
        item["scope"] == "https://www.googleapis.com/auth/adwords"
        for item in channels["youtube"]["permission_items"]
    )
    assert all(item["live_publish_enabled"] is False for item in channels.values())


@pytest.mark.asyncio
async def test_draft_requires_explicit_budget_and_audience_confirmation(
    client: AsyncClient,
    auth_headers: dict,
):
    response = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(budget_confirmed=False),
        headers={**auth_headers, "Idempotency-Key": "missing-confirmation"},
    )

    assert response.status_code == 400
    assert "预算" in response.json()["detail"]


@pytest.mark.asyncio
async def test_create_draft_preserves_budget_and_audience_snapshot(
    client: AsyncClient,
    auth_headers: dict,
):
    response = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(),
        headers={**auth_headers, "Idempotency-Key": "youtube-draft-1"},
    )

    assert response.status_code == 201
    draft = response.json()
    assert draft["channel"] == "youtube"
    assert draft["daily_budget"] == 35
    assert draft["total_budget"] == 245
    assert draft["status"] == "draft"
    assert set(draft["missing_requirements"]) == {"creative", "video_upload"}

    listed = await client.get("/api/v1/ad-launches", headers=auth_headers)
    assert listed.status_code == 200
    assert [item["id"] for item in listed.json()["items"]] == [draft["id"]]


@pytest.mark.asyncio
async def test_same_idempotency_key_does_not_create_duplicate(
    client: AsyncClient,
    auth_headers: dict,
):
    headers = {**auth_headers, "Idempotency-Key": "youtube-stable-key"}
    first = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(),
        headers=headers,
    )
    second = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(),
        headers=headers,
    )

    assert first.status_code == 201
    assert second.status_code == 200
    assert second.json()["id"] == first.json()["id"]
    listed = await client.get("/api/v1/ad-launches", headers=auth_headers)
    assert listed.json()["total"] == 1


@pytest.mark.asyncio
async def test_same_idempotency_key_with_different_payload_conflicts(
    client: AsyncClient,
    auth_headers: dict,
):
    headers = {**auth_headers, "Idempotency-Key": "youtube-conflict-key"}
    first = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(),
        headers=headers,
    )
    second = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(daily_budget=80),
        headers=headers,
    )

    assert first.status_code == 201
    assert second.status_code == 409


@pytest.mark.asyncio
async def test_unknown_creative_is_rejected(
    client: AsyncClient,
    auth_headers: dict,
):
    response = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(creative_video_project_id=str(uuid.uuid4())),
        headers={**auth_headers, "Idempotency-Key": "unknown-creative"},
    )

    assert response.status_code == 404
    assert "视频" in response.json()["detail"]


@pytest.mark.asyncio
async def test_succeeded_owned_video_can_be_attached(
    client: AsyncClient,
    db_session,
    auth_headers: dict,
):
    user, workspace_id = await _user_and_workspace(db_session, "test@example.com")
    video = MarketingVideoProject(
        user_id=user.id,
        workspace_id=workspace_id,
        title="已验收视频",
        product_name="通勤身体油",
        idea="突出快速吸收",
        platform="youtube",
        market="US",
        language="en",
        duration=15,
        template_id="presenter_demo",
        model="test-video-model",
        resolution="1080P",
        status="succeeded",
        brief_json="{}",
    )
    db_session.add(video)
    await db_session.commit()
    await db_session.refresh(video)

    response = await client.post(
        "/api/v1/ad-launches",
        json=_draft_payload(creative_video_project_id=str(video.id)),
        headers={**auth_headers, "Idempotency-Key": "owned-video"},
    )

    assert response.status_code == 201
    assert response.json()["creative_video_project_id"] == str(video.id)
    assert response.json()["missing_requirements"] == ["video_upload"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("payload", "headers", "status_code"),
    [
        (_draft_payload(channel="tiktok"), {"Idempotency-Key": "bad-channel"}, 422),
        (
            _draft_payload(daily_budget=0),
            {"Idempotency-Key": "bad-budget"},
            422,
        ),
        (
            _draft_payload(audience={
                "country_codes": ["US"],
                "age_min": 50,
                "age_max": 20,
                "languages": ["en"],
                "interests": [],
                "exclusions": [],
            }),
            {"Idempotency-Key": "bad-age"},
            422,
        ),
        (
            _draft_payload(creative_video_project_id="not-a-uuid"),
            {"Idempotency-Key": "bad-video-id"},
            400,
        ),
        (_draft_payload(), {}, 400),
        (
            _draft_payload(audience_confirmed=False),
            {"Idempotency-Key": "no-audience-confirmation"},
            400,
        ),
    ],
)
async def test_draft_invalid_inputs_are_rejected(
    client: AsyncClient,
    auth_headers: dict,
    payload: dict,
    headers: dict,
    status_code: int,
):
    response = await client.post(
        "/api/v1/ad-launches",
        json=payload,
        headers={**auth_headers, **headers},
    )

    assert response.status_code == status_code

