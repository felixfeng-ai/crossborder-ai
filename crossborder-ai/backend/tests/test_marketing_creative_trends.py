"""营销活动 Facebook 公共内容创意趋势链路测试。"""

import json
import uuid
from datetime import date, datetime, timedelta, timezone
from urllib.parse import parse_qs

import httpx
import pytest
from sqlalchemy import select

from app.models.marketing_campaign import MarketingCampaign
from app.models.marketing_creative_trend import MarketingCreativeTrendAnalysis
from app.models.product import Product
from app.models.user import User
from app.services.ai.agent_orchestrator import AgentOrchestrator
from app.services.agent_context import extract_creative_trend_context
from app.services.marketing_creative_trends import (
    CreativeTrendAuthorizationError,
    CreativeTrendNotConfigured,
    CreativeTrendRequestError,
    JustOneFacebookCreativeProvider,
    build_runtime_creative_trend_service,
    build_creative_trend_report,
    persist_creative_trend_analysis,
)


def _post(
    post_id: str,
    *,
    message: str,
    timestamp: int,
    reactions: int = 0,
    comments: int = 0,
    shares: int = 0,
    video: str | None = None,
    image: str | None = None,
) -> dict:
    """构造 JustOneAPI Post Search 的单帖响应。"""

    return {
        "post_id": post_id,
        "type": "video" if video else "photo" if image else "text",
        "url": f"https://www.facebook.com/{post_id}",
        "message": message,
        "timestamp": timestamp,
        "comments_count": comments,
        "reactions_count": reactions,
        "reshare_count": shares,
        "author": {
            "id": f"author-{post_id}",
            "name": f"Author {post_id}",
            "url": f"https://www.facebook.com/author-{post_id}",
        },
        "video": video,
        "video_thumbnail": f"https://cdn.example.com/{post_id}.jpg" if video else None,
        "image": (
            {"id": f"image-{post_id}", "uri": image}
            if image
            else None
        ),
    }


def _comment(message: str, index: int = 1) -> dict:
    """构造 JustOneAPI Post Comments 的单条评论响应。"""

    return {
        "comment_id": f"comment-{index}",
        "message": message,
        "created_time": int(datetime.now(timezone.utc).timestamp()),
        "reactions_count": "2",
        "replies_count": 1,
        "author": {
            "id": f"commenter-{index}",
            "name": f"Commenter {index}",
            "url": f"https://www.facebook.com/commenter-{index}",
        },
    }


def test_build_creative_trend_report_uses_only_supplied_public_metrics():
    now = datetime.now(timezone.utc)
    posts = [
        _post(
            "video-high",
            message=(
                "Stop scrubbing! This one-step demo shows how to clean the "
                "product in 20 seconds. #cleaning #homehack"
            ),
            timestamp=int(now.timestamp()),
            reactions=320,
            comments=42,
            shares=18,
            video="https://cdn.example.com/high.mp4",
        ),
        _post(
            "image-mid",
            message="A quiet everyday home setup. #homehack",
            timestamp=int((now - timedelta(days=1)).timestamp()),
            reactions=70,
            comments=8,
            shares=2,
            image="https://cdn.example.com/image.jpg",
        ),
        _post(
            "text-low",
            message="A simple reminder for weekend cleaning.",
            timestamp=int((now - timedelta(days=2)).timestamp()),
            reactions=3,
            comments=1,
        ),
    ]
    comments = {
        "video-high": [
            _comment("Where can I buy this?"),
            _comment("Does it work on hard floors?", index=2),
            _comment("Price?", index=3),
        ]
    }

    report = build_creative_trend_report(
        keyword="portable cleaner",
        market="US",
        language="en",
        window_start=(now - timedelta(days=14)).date(),
        window_end=now.date(),
        posts=posts,
        comments_by_post=comments,
        observed_at=now,
    )

    assert report["status"] == "completed"
    assert report["summary"]["sample_size"] == 3
    assert report["summary"]["comments_sampled"] == 3
    assert report["summary"]["top_format"] == "video"
    assert report["format_breakdown"]["video"]["sample_size"] == 1
    assert report["format_breakdown"]["video"]["median_engagement"] == 398
    assert report["recommended_video_brief"]["format"] == "video"
    assert any(
        item["label"] == "问题型开头"
        for item in report["observed_patterns"]
    )
    assert any(
        "购买" in item["label"] or "价格" in item["label"]
        for item in report["comment_signals"]
    )
    assert report["evidence_posts"][0]["post_id"] == "video-high"
    assert report["data_quality"]["limitations"]
    assert "conversion_rate" not in report["data_quality"]
    assert "roas" not in report["summary"]


def test_build_creative_trend_report_marks_insufficient_data():
    now = datetime.now(timezone.utc)
    report = build_creative_trend_report(
        keyword="unknown product",
        market="US",
        language="en",
        window_start=(now - timedelta(days=7)).date(),
        window_end=now.date(),
        posts=[],
        comments_by_post={},
        observed_at=now,
    )

    assert report["status"] == "insufficient_data"
    assert report["summary"]["sample_size"] == 0
    assert report["format_breakdown"] == {}
    assert report["observed_patterns"] == []
    assert report["recommended_video_brief"] is None


@pytest.mark.asyncio
async def test_justone_provider_filters_dates_and_reads_top_post_comments():
    now = datetime.now(timezone.utc)
    calls: list[tuple[str, dict[str, list[str]]]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        query = parse_qs(request.url.query.decode())
        calls.append((request.url.path, query))
        if request.url.path == "/api/facebook/search-post/v1":
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "cursor": "",
                        "results": [
                            _post(
                                "inside",
                                message="How to use this product in one step?",
                                timestamp=int(now.timestamp()),
                                reactions=80,
                                comments=4,
                                video="https://cdn.example.com/inside.mp4",
                            ),
                            _post(
                                "outside",
                                message="Old public post",
                                timestamp=int(
                                    (now - timedelta(days=30)).timestamp()
                                ),
                                reactions=999,
                            ),
                        ],
                    },
                },
            )
        if request.url.path == "/api/facebook/get-post-comments/v1":
            assert query["postId"] == ["inside"]
            return httpx.Response(
                200,
                json={
                    "code": 0,
                    "data": {
                        "cursor": "",
                        "results": [_comment("Can it clean corners?")],
                    },
                },
            )
        return httpx.Response(404)

    provider = JustOneFacebookCreativeProvider(
        token="test-token",
        transport=httpx.MockTransport(handler),
    )
    report = await provider.analyze(
        keyword="home cleaner",
        market="US",
        language="en",
        window_days=14,
        max_posts=10,
        comment_post_limit=2,
        comments_per_post=5,
    )

    assert report["status"] == "completed"
    assert report["summary"]["sample_size"] == 1
    assert report["evidence_posts"][0]["post_id"] == "inside"
    assert [path for path, _ in calls] == [
        "/api/facebook/search-post/v1",
        "/api/facebook/get-post-comments/v1",
    ]
    assert calls[0][1]["keyword"] == ["home cleaner"]
    assert calls[0][1]["startDate"]
    assert calls[0][1]["endDate"]


def test_provider_requires_token():
    provider = JustOneFacebookCreativeProvider(token="")

    with pytest.raises(CreativeTrendNotConfigured):
        provider.ensure_configured()


@pytest.mark.asyncio
async def test_provider_follows_cursor_until_requested_limit():
    now = datetime.now(timezone.utc)
    cursors: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        query = parse_qs(request.url.query.decode())
        cursors.append((query.get("cursor") or [""])[0])
        post_id = "first" if not query.get("cursor") else "second"
        return httpx.Response(
            200,
            json={
                "code": 0,
                "data": {
                    "cursor": "next-page" if post_id == "first" else "",
                    "results": [
                        _post(
                            post_id,
                            message=f"{post_id} product demo",
                            timestamp=int(now.timestamp()),
                            reactions=10,
                        )
                    ],
                },
            },
        )

    provider = JustOneFacebookCreativeProvider(
        token="test-token",
        transport=httpx.MockTransport(handler),
    )
    posts = await provider.search_posts(
        "product",
        start_date=now.date() - timedelta(days=14),
        end_date=now.date(),
        limit=2,
    )

    assert [item["post_id"] for item in posts] == ["first", "second"]
    assert cursors == ["", "next-page"]


@pytest.mark.parametrize(
    ("status_code", "payload", "error_type"),
    [
        (401, {"code": 100}, CreativeTrendAuthorizationError),
        (429, {"code": 302}, CreativeTrendRequestError),
        (200, {"code": 303}, CreativeTrendRequestError),
        (200, {"code": 301}, CreativeTrendRequestError),
        (200, {"code": 601}, CreativeTrendRequestError),
        (200, {"code": 602}, CreativeTrendRequestError),
        (200, {"code": 400}, CreativeTrendRequestError),
        (200, {"code": 999}, CreativeTrendRequestError),
    ],
)
@pytest.mark.asyncio
async def test_provider_maps_justone_errors(
    status_code,
    payload,
    error_type,
):
    transport = httpx.MockTransport(
        lambda request: httpx.Response(status_code, json=payload)
    )
    provider = JustOneFacebookCreativeProvider(
        token="test-token",
        transport=transport,
    )

    with pytest.raises(error_type):
        await provider.search_posts(
            "product",
            start_date=date.today() - timedelta(days=1),
            end_date=date.today(),
            limit=1,
        )


def test_runtime_builder_requires_justone_token(monkeypatch):
    monkeypatch.setattr(
        "app.services.provider_config.get",
        lambda provider, field, default="": "",
    )

    with pytest.raises(CreativeTrendNotConfigured):
        build_runtime_creative_trend_service()


def test_build_creative_trend_report_handles_reactions_and_hook_types():
    now = datetime.now(timezone.utc)
    posts = [
        {
            **_post(
                "story-one",
                message="I tried this product in my kitchen",
                timestamp=int(now.timestamp()),
                reactions=25,
                comments=4,
            ),
            "reactions": {"love": 20, "like": 5},
        },
        _post(
            "story-two",
            message="My daily routine feels easier now",
            timestamp=int((now - timedelta(days=1)).timestamp()),
            reactions=15,
            comments=2,
        ),
        _post(
            "demo-one",
            message="How it works: a quick product demo",
            timestamp=int((now - timedelta(days=2)).timestamp()),
            reactions=30,
            comments=1,
            video="https://cdn.example.com/demo.mp4",
        ),
    ]

    report = build_creative_trend_report(
        keyword="kitchen product",
        market="US",
        language="en",
        window_start=(now - timedelta(days=7)).date(),
        window_end=now.date(),
        posts=posts,
        comments_by_post={},
        observed_at=now,
    )

    assert any(
        item["key"] == "reaction"
        for item in report["observed_patterns"]
    )
    assert any(
        item["label"] in {"故事型开头", "演示型开头"}
        for item in report["observed_patterns"]
    )


@pytest.mark.asyncio
async def test_persist_rejects_invalid_window(db_session):
    with pytest.raises(ValueError, match="时间窗口"):
        await persist_creative_trend_analysis(
            db_session,
            user_id=None,
            workspace_id=None,
            campaign_id=uuid.uuid4(),
            keyword="product",
            market="US",
            language="en",
            result={},
            request_params={},
        )


async def _create_campaign_context(db_session):
    user = User(
        email=f"creative-trend-{uuid.uuid4().hex[:8]}@example.com",
        username="creative-trend-user",
        password_hash="x",
        plan="professional",
        credits=100,
    )
    db_session.add(user)
    await db_session.flush()
    product = Product(
        user_id=user.id,
        url=f"https://detail.1688.com/offer/{uuid.uuid4().hex}.html",
        title="Portable Floor Cleaner",
        description="One-step floor cleaning product",
    )
    db_session.add(product)
    await db_session.flush()
    campaign = MarketingCampaign(
        user_id=user.id,
        product_id=product.id,
        title="Facebook 创意测试",
        objective="traffic",
        platform="meta",
        market="US",
        language="en",
        budget_credits=100,
        brief_json="{}",
    )
    db_session.add(campaign)
    await db_session.flush()
    return user, product, campaign


@pytest.mark.asyncio
async def test_creative_trend_api_persists_and_reads_campaign_snapshot(
    client,
    auth_headers,
    db_session,
    monkeypatch,
):
    user = (
        await db_session.execute(
            select(User).where(User.email == "test@example.com")
        )
    ).scalar_one()
    user.plan = "professional"
    product = Product(
        user_id=user.id,
        url=f"https://detail.1688.com/offer/{uuid.uuid4().hex}.html",
        title="Portable Cleaner",
        description="Real product fact",
    )
    db_session.add(product)
    await db_session.flush()
    campaign = MarketingCampaign(
        user_id=user.id,
        product_id=product.id,
        title="Facebook 活动",
        objective="traffic",
        platform="meta",
        market="US",
        language="en",
        budget_credits=100,
        brief_json="{}",
    )
    db_session.add(campaign)
    await db_session.flush()

    now = datetime.now(timezone.utc)
    report = {
        "status": "completed",
        "keyword": "Portable Cleaner",
        "market": "US",
        "language": "en",
        "window": {
            "start": (now - timedelta(days=14)).date().isoformat(),
            "end": now.date().isoformat(),
        },
        "summary": {
            "sample_size": 1,
            "comments_sampled": 0,
            "top_format": "video",
        },
        "format_breakdown": {
            "video": {"sample_size": 1, "median_engagement": 100}
        },
        "observed_patterns": [],
        "comment_signals": [],
        "recommended_video_brief": {
            "format": "video",
            "hook": "Demonstrate the benefit immediately",
        },
        "evidence_posts": [],
        "data_quality": {
            "provider": "justone_api_facebook",
            "sample_size": 1,
            "limitations": ["public posts only"],
        },
    }

    class _FakeService:
        async def analyze(self, **kwargs):
            assert kwargs["keyword"] == "Portable Cleaner"
            assert kwargs["window_days"] == 14
            return report

    monkeypatch.setattr(
        "app.routers.marketing_creative_trends.build_runtime_creative_trend_service",
        lambda: _FakeService(),
    )

    created = await client.post(
        f"/api/v1/marketing-campaigns/{campaign.id}/creative-trends/analyze",
        json={"window_days": 14, "max_posts": 20},
        headers=auth_headers,
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["keyword"] == "Portable Cleaner"
    assert body["status"] == "completed"
    analysis_id = body["id"]

    stored = (
        await db_session.execute(
            select(MarketingCreativeTrendAnalysis).where(
                MarketingCreativeTrendAnalysis.id == uuid.UUID(analysis_id)
            )
        )
    ).scalar_one()
    assert stored.campaign_id == campaign.id
    assert stored.workspace_id == campaign.workspace_id
    assert stored.source_provider == "justone_api_facebook"

    listed = await client.get(
        f"/api/v1/marketing-campaigns/{campaign.id}/creative-trends",
        headers=auth_headers,
    )
    assert listed.status_code == 200, listed.text
    assert listed.json()["total"] == 1

    detail = await client.get(
        f"/api/v1/marketing-campaigns/{campaign.id}/creative-trends/{analysis_id}",
        headers=auth_headers,
    )
    assert detail.status_code == 200, detail.text
    assert detail.json()["result"]["summary"]["sample_size"] == 1


@pytest.mark.asyncio
async def test_creative_trend_api_hides_other_user_campaign(
    client,
    auth_headers,
    db_session,
):
    _, _, campaign = await _create_campaign_context(db_session)
    other = await client.post(
        "/api/v1/auth/register",
        json={
            "email": f"trend-other-{uuid.uuid4().hex[:8]}@example.com",
            "username": "trend-other",
            "password": "testpass123",
        },
    )
    other_headers = {
        "Authorization": f"Bearer {other.json()['access_token']}",
    }

    response = await client.post(
        f"/api/v1/marketing-campaigns/{campaign.id}/creative-trends/analyze",
        json={"keyword": "cleaner"},
        headers=other_headers,
    )

    assert response.status_code == 404


@pytest.mark.asyncio
async def test_video_page_creative_trend_preview_works_without_campaign(
    client,
    auth_headers,
    db_session,
    monkeypatch,
):
    """视频工作台可以直接分析，不依赖营销活动。"""

    user = (
        await db_session.execute(
            select(User).where(User.email == "test@example.com")
        )
    ).scalar_one()
    user.plan = "professional"
    await db_session.flush()
    now = datetime.now(timezone.utc)
    report = {
        "status": "completed",
        "provider": "justone_api_facebook",
        "platform": "facebook",
        "keyword": "Portable Cleaner",
        "market": "US",
        "language": "en",
        "window": {
            "start": (now - timedelta(days=14)).date().isoformat(),
            "end": now.date().isoformat(),
        },
        "summary": {
            "sample_size": 8,
            "comments_sampled": 4,
            "top_format": "video",
            "top_hook": "问题型开头",
        },
        "format_breakdown": {},
        "observed_patterns": [],
        "comment_signals": [],
        "recommended_video_brief": {
            "format": "video",
            "opening_instruction": "首秒展示清洁难题",
        },
        "evidence_posts": [],
        "data_quality": {
            "provider": "justone_api_facebook",
            "limitations": ["公开互动不代表转化率"],
        },
    }

    class _FakeService:
        async def analyze(self, **kwargs):
            assert kwargs["keyword"] == "Portable Cleaner"
            assert kwargs["market"] == "US"
            return report

    monkeypatch.setattr(
        "app.routers.marketing_creative_trends."
        "build_runtime_creative_trend_service",
        lambda: _FakeService(),
    )
    before = (
        await db_session.execute(
            select(MarketingCreativeTrendAnalysis)
        )
    ).scalars().all()

    response = await client.post(
        "/api/v1/creative-trends/analyze",
        json={
            "keyword": "Portable Cleaner",
            "market": "US",
            "language": "en",
            "window_days": 14,
        },
        headers=auth_headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["result"]["summary"]["sample_size"] == 8
    after = (
        await db_session.execute(
            select(MarketingCreativeTrendAnalysis)
        )
    ).scalars().all()
    assert len(after) == len(before)


@pytest.mark.asyncio
async def test_agent_analyzes_and_persists_facebook_trends(
    db_session,
    monkeypatch,
):
    user, _, campaign = await _create_campaign_context(db_session)
    now = datetime.now(timezone.utc)
    report = {
        "status": "completed",
        "provider": "justone_api_facebook",
        "platform": "facebook",
        "keyword": "Portable Floor Cleaner",
        "market": "US",
        "language": "en",
        "window": {
            "start": (now - timedelta(days=14)).date().isoformat(),
            "end": now.date().isoformat(),
        },
        "summary": {
            "sample_size": 3,
            "comments_sampled": 2,
            "top_format": "video",
        },
        "format_breakdown": {},
        "observed_patterns": [],
        "comment_signals": [],
        "recommended_video_brief": {"format": "video"},
        "evidence_posts": [],
        "data_quality": {"provider": "justone_api_facebook"},
    }

    class _FakeService:
        async def analyze(self, **kwargs):
            assert kwargs["keyword"] == "Portable Floor Cleaner"
            return report

    monkeypatch.setattr(
        "app.services.marketing_creative_trends."
        "build_runtime_creative_trend_service",
        lambda: _FakeService(),
    )
    orchestrator = AgentOrchestrator(
        user,
        db_session,
        campaign_id=str(campaign.id),
        workspace_id=campaign.workspace_id,
    )

    step = await orchestrator._do_analyze_facebook_creative_trends({})

    assert step["status"] == "success"
    assert step["data"]["creative_trends"]["summary"]["sample_size"] == 3
    analysis_id = uuid.UUID(step["data"]["analysis_id"])
    stored = await db_session.get(
        MarketingCreativeTrendAnalysis,
        analysis_id,
    )
    assert stored is not None
    assert stored.campaign_id == campaign.id


@pytest.mark.asyncio
async def test_agent_trend_tool_requires_campaign(db_session):
    user, _, _ = await _create_campaign_context(db_session)
    orchestrator = AgentOrchestrator(user, db_session)

    step = await orchestrator._do_analyze_facebook_creative_trends({})

    assert step["status"] == "failed"
    assert "营销活动" in step["error"]


def test_agent_transfers_latest_trend_brief_to_follow_up_turn():
    steps = [
        {
            "action": "analyze_facebook_creative_trends",
            "status": "success",
            "data": {
                "analysis_id": "analysis-1",
                "creative_trends": {
                    "keyword": "portable cleaner",
                    "window": {
                        "start": "2026-11-15",
                        "end": "2026-11-29",
                    },
                    "summary": {
                        "sample_size": 12,
                        "top_format": "video",
                        "top_hook": "问题型开头",
                    },
                    "recommended_video_brief": {
                        "format": "video",
                        "opening_instruction": "首秒展示清洁问题",
                    },
                    "data_quality": {
                        "limitations": ["公开互动不代表转化率"],
                    },
                },
            },
        }
    ]

    context = extract_creative_trend_context(
        [
            {"role": "user", "content": "分析 Facebook 热门创意"},
            {
                "role": "assistant",
                "content": "已完成",
                "steps": json.dumps(steps, ensure_ascii=False),
            },
        ]
    )

    assert "analysis-1" in context
    assert "问题型开头" in context
    assert "首秒展示清洁问题" in context
