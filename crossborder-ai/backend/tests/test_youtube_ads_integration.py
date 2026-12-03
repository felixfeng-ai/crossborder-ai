"""YouTube 广告 OAuth、Token、上传请求和暂停草稿回归测试。"""

import json
from datetime import timedelta
from urllib.parse import parse_qs, urlparse

import httpx
import pytest
from pydantic import ValidationError
from sqlalchemy import select

from app.core.config import settings
from app.core.crypto import decrypt_value
from app.core.security import create_access_token
from app.models.platform_connection import PlatformConnection
from app.models.user import User
from app.routers.youtube_ads import (
    YouTubeConnectionSelectRequest,
    YouTubeDraftBuildRequest,
    _configured_customer_id,
)
from app.services.workspaces import ensure_personal_workspace
from app.services.youtube_ads import (
    GOOGLE_OAUTH_SCOPES,
    build_demand_gen_operations,
    build_google_oauth_url,
    extract_google_ads_resource_ids,
    format_google_ads_error,
    normalize_customer_id,
    token_credentials,
    token_needs_refresh,
)


def test_google_oauth_url_contains_required_scopes_and_offline_access(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_OAUTH_CLIENT_ID", "client-id")
    monkeypatch.setattr(settings, "GOOGLE_OAUTH_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(
        settings,
        "GOOGLE_OAUTH_REDIRECT_URI",
        "https://veyaship.com/api/v1/ad-launches/youtube/callback",
    )

    auth_url = build_google_oauth_url("signed-state")

    assert "accounts.google.com/o/oauth2/v2/auth" in auth_url
    assert "access_type=offline" in auth_url
    assert parse_qs(urlparse(auth_url).query)["prompt"] == ["select_account consent"]
    for scope in GOOGLE_OAUTH_SCOPES:
        assert scope.replace(":", "%3A").replace("/", "%2F") in auth_url


def test_token_credentials_preserve_refresh_token_and_expiry():
    credentials = token_credentials(
        {
            "access_token": "new-access",
            "expires_in": 3600,
            "scope": "scope-a scope-b",
        },
        previous_refresh_token="old-refresh",
    )

    assert credentials["access_token"] == "new-access"
    assert credentials["refresh_token"] == "old-refresh"
    assert credentials["expires_at"] > 0
    assert token_needs_refresh({**credentials, "expires_at": 0}) is True
    assert token_needs_refresh(credentials) is False


def test_demand_gen_operations_are_always_paused():
    operations = build_demand_gen_operations(
        customer_id="7305979354",
        title="VeyaShip pause test",
        daily_budget=35,
        duration_days=7,
        video_id="abc123xyz00",
        final_url="https://veyaship.com",
        business_name="VeyaShip",
        audience={
            "country_codes": ["US", "CA"],
            "languages": ["en"],
            "age_min": 18,
            "age_max": 45,
            "interests": ["beauty"],
            "exclusions": [],
        },
        language="en",
    )

    campaign_create = operations[1]["campaignOperation"]["create"]
    assert campaign_create["status"] == "PAUSED"
    assert campaign_create["advertisingChannelType"] == "DEMAND_GEN"
    assert campaign_create["targetCpa"]["targetCpaMicros"] == "1000000"
    assert "biddingStrategyType" not in campaign_create
    assert operations[2]["adGroupOperation"]["create"]["status"] == "ENABLED"
    criterion_operations = [
        item["adGroupCriterionOperation"]["create"]
        for item in operations
        if "adGroupCriterionOperation" in item
    ]
    assert {
        item["location"]["geoTargetConstant"]
        for item in criterion_operations
        if "location" in item
    } == {"geoTargetConstants/2840", "geoTargetConstants/2124"}
    assert {
        item["language"]["languageConstant"]
        for item in criterion_operations
        if "language" in item
    } == {"languageConstants/1000"}
    assert len(operations) == 9


def test_demand_gen_operations_reject_unknown_market():
    with pytest.raises(ValueError, match="目标国家"):
        build_demand_gen_operations(
            customer_id="7305979354",
            title="VeyaShip pause test",
            daily_budget=35,
            duration_days=7,
            video_id="abc123xyz00",
            final_url="https://veyaship.com",
            business_name="VeyaShip",
            audience={"country_codes": ["XX"], "languages": ["en"]},
            language="en",
        )


def test_google_ads_resource_ids_are_read_by_result_type():
    response = {
        "mutateOperationResponses": [
            {"campaignBudgetResult": {"resourceName": "customers/1/campaignBudgets/11"}},
            {"campaignResult": {"resourceName": "customers/1/campaigns/22"}},
            {"adGroupResult": {"resourceName": "customers/1/adGroups/33"}},
            {"adGroupCriterionResult": {"resourceName": "customers/1/adGroupCriteria/33~44"}},
            {"assetResult": {"resourceName": "customers/1/assets/55"}},
            {"adGroupAdResult": {"resourceName": "customers/1/adGroupAds/33~66"}},
        ]
    }

    assert extract_google_ads_resource_ids(response) == {
        "campaign_id": "22",
        "ad_group_id": "33",
        "creative_id": "33~66",
    }


def test_google_ads_error_includes_field_and_error_code():
    response = httpx.Response(
        400,
        json={
            "error": {
                "message": "Request contains an invalid argument.",
                "details": [
                    {
                        "errors": [
                            {
                                "errorCode": {"campaignError": "MISSING_ARGUMENT"},
                                "message": "A required field is missing.",
                                "location": {
                                    "fieldPathElements": [
                                        {"fieldName": "campaign"},
                                        {"fieldName": "advertising_channel_type"},
                                    ]
                                },
                            }
                        ]
                    }
                ],
            }
        },
    )

    message = format_google_ads_error(response)

    assert "A required field is missing." in message
    assert "字段：campaign.advertising_channel_type" in message
    assert "错误码：MISSING_ARGUMENT" in message


def test_youtube_build_request_rejects_non_paused_modes():
    with pytest.raises(ValidationError):
        YouTubeDraftBuildRequest(draft_id="draft-1", mode="live")


def test_customer_id_normalization():
    assert normalize_customer_id("730-597-9354") == "7305979354"
    with pytest.raises(ValueError, match="10 位"):
        normalize_customer_id("123")


@pytest.mark.asyncio
async def test_youtube_authorize_returns_google_consent_url(
    client,
    auth_headers,
    monkeypatch,
):
    monkeypatch.setattr(settings, "GOOGLE_OAUTH_CLIENT_ID", "client-id")
    monkeypatch.setattr(settings, "GOOGLE_OAUTH_CLIENT_SECRET", "client-secret")
    monkeypatch.setattr(
        settings,
        "GOOGLE_OAUTH_REDIRECT_URI",
        "https://veyaship.com/api/v1/ad-launches/youtube/callback",
    )

    response = await client.get(
        "/api/v1/ad-launches/youtube/authorize",
        headers=auth_headers,
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert "accounts.google.com/o/oauth2/v2/auth" in body["auth_url"]
    assert body["expires_in"] == 600
    assert body["scopes"] == list(GOOGLE_OAUTH_SCOPES)


@pytest.mark.asyncio
async def test_youtube_callback_encrypts_tokens_and_redirects(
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
    workspace = await ensure_personal_workspace(db_session, user)
    monkeypatch.setattr(settings, "APP_URL", "https://veyaship.com")
    monkeypatch.setattr(settings, "DATA_ENCRYPTION_KEY", "youtube-test-key")
    state = create_access_token(
        subject=str(user.id),
        extra_claims={
            "type": "youtube_ads_oauth_state",
            "workspace_id": str(workspace.id),
            "return_to": "/app/advertising?channel=youtube&draft=draft-1",
        },
        expires_delta=timedelta(minutes=10),
    )

    async def fake_exchange(code: str):
        assert code == "oauth-code"
        return {
            "access_token": "access-token",
            "refresh_token": "refresh-token",
            "expires_in": 3600,
            "scope": " ".join(GOOGLE_OAUTH_SCOPES),
            "token_type": "Bearer",
        }

    async def fake_channels(access_token: str):
        assert access_token == "access-token"
        return [{"id": "UC_TEST_CHANNEL", "title": "VeyaShip Test"}]

    async def fake_customers(access_token: str):
        assert access_token == "access-token"
        return ["7305979354"]

    async def fake_customer_details(access_token: str, customer_ids: list[str]):
        assert access_token == "access-token"
        return [
            {
                "id": customer_id,
                "name": "VeyaShip",
                "currency_code": "USD",
                "time_zone": "America/New_York",
                "manager": False,
                "status": "ENABLED",
            }
            for customer_id in customer_ids
        ]

    monkeypatch.setattr(
        "app.routers.youtube_ads.exchange_google_authorization_code",
        fake_exchange,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.fetch_youtube_channels",
        fake_channels,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.list_accessible_google_ads_customers",
        fake_customers,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.fetch_google_ads_customer_details",
        fake_customer_details,
    )

    response = await client.get(
        "/api/v1/ad-launches/youtube/callback",
        params={"code": "oauth-code", "state": state},
        follow_redirects=False,
    )

    assert response.status_code == 302
    assert "youtube_connected=1" in response.headers["location"]
    assert response.headers["location"].startswith(
        "https://veyaship.com/app/advertising?channel=youtube&draft=draft-1"
    )
    connection = (
        await db_session.execute(
            select(PlatformConnection).where(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "youtube_ads",
            )
        )
    ).scalar_one()
    assert connection.external_account_id == "UC_TEST_CHANNEL"
    assert connection.status == "active"
    metadata = json.loads(connection.metadata_json or "{}")
    assert metadata["selected_channel_id"] == "UC_TEST_CHANNEL"
    assert metadata["selected_customer_id"] == "7305979354"
    assert connection.credentials.startswith("enc:")
    credentials = decrypt_value(connection.credentials)
    assert "access-token" in credentials
    assert "refresh-token" in credentials
    assert "access-token" not in str(response.headers)


@pytest.mark.asyncio
async def test_youtube_callback_requires_selection_for_multiple_resources(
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
    workspace = await ensure_personal_workspace(db_session, user)
    monkeypatch.setattr(settings, "APP_URL", "https://veyaship.com")
    monkeypatch.setattr(settings, "DATA_ENCRYPTION_KEY", "youtube-test-key")
    state = create_access_token(
        subject=str(user.id),
        extra_claims={
            "type": "youtube_ads_oauth_state",
            "workspace_id": str(workspace.id),
        },
        expires_delta=timedelta(minutes=10),
    )

    async def fake_exchange(_code: str):
        return {
            "access_token": "access-token",
            "refresh_token": "refresh-token",
            "expires_in": 3600,
            "scope": " ".join(GOOGLE_OAUTH_SCOPES),
            "token_type": "Bearer",
        }

    async def fake_channels(_access_token: str):
        return [
            {"id": "UC_CHANNEL_A", "title": "Channel A"},
            {"id": "UC_CHANNEL_B", "title": "Channel B"},
        ]

    async def fake_customers(_access_token: str):
        return ["7305979354", "1234567890"]

    async def fake_customer_details(_access_token: str, customer_ids: list[str]):
        return [
            {
                "id": customer_id,
                "name": f"Account {customer_id}",
                "currency_code": "USD",
                "time_zone": "America/New_York",
                "manager": False,
                "status": "ENABLED",
            }
            for customer_id in customer_ids
        ]

    monkeypatch.setattr(
        "app.routers.youtube_ads.exchange_google_authorization_code",
        fake_exchange,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.fetch_youtube_channels",
        fake_channels,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.list_accessible_google_ads_customers",
        fake_customers,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.fetch_google_ads_customer_details",
        fake_customer_details,
    )

    response = await client.get(
        "/api/v1/ad-launches/youtube/callback",
        params={"code": "oauth-code", "state": state},
        follow_redirects=False,
    )

    assert response.status_code == 302
    assert "youtube_selection=required" in response.headers["location"]
    connection = (
        await db_session.execute(
            select(PlatformConnection).where(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "youtube_ads",
            )
        )
    ).scalar_one()
    assert connection.status == "pending_selection"
    metadata = json.loads(connection.metadata_json or "{}")
    assert [item["id"] for item in metadata["channels"]] == [
        "UC_CHANNEL_A",
        "UC_CHANNEL_B",
    ]
    assert metadata["customer_ids"] == ["7305979354", "1234567890"]
    assert metadata["ads_accounts"][1]["name"] == "Account 1234567890"


@pytest.mark.asyncio
async def test_youtube_callback_marks_missing_ads_account_as_recoverable(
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
    workspace = await ensure_personal_workspace(db_session, user)
    monkeypatch.setattr(settings, "APP_URL", "https://veyaship.com")
    monkeypatch.setattr(settings, "DATA_ENCRYPTION_KEY", "youtube-test-key")
    state = create_access_token(
        subject=str(user.id),
        extra_claims={
            "type": "youtube_ads_oauth_state",
            "workspace_id": str(workspace.id),
        },
        expires_delta=timedelta(minutes=10),
    )

    async def fake_exchange(_code: str):
        return {
            "access_token": "access-token",
            "refresh_token": "refresh-token",
            "expires_in": 3600,
            "scope": " ".join(GOOGLE_OAUTH_SCOPES),
            "token_type": "Bearer",
        }

    async def fake_channels(_access_token: str):
        return [{"id": "UC_CHANNEL_A", "title": "Channel A"}]

    async def fake_customers(_access_token: str):
        return []

    async def fake_customer_details(_access_token: str, _customer_ids: list[str]):
        return []

    monkeypatch.setattr(
        "app.routers.youtube_ads.exchange_google_authorization_code",
        fake_exchange,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.fetch_youtube_channels",
        fake_channels,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.list_accessible_google_ads_customers",
        fake_customers,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.fetch_google_ads_customer_details",
        fake_customer_details,
    )

    response = await client.get(
        "/api/v1/ad-launches/youtube/callback",
        params={"code": "oauth-code", "state": state},
        follow_redirects=False,
    )

    assert response.status_code == 302
    assert "youtube_ads_account=missing" in response.headers["location"]
    connection = (
        await db_session.execute(
            select(PlatformConnection).where(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "youtube_ads",
            )
        )
    ).scalar_one()
    assert connection.status == "needs_ads_account"


@pytest.mark.asyncio
async def test_youtube_selection_activates_valid_candidates(
    client,
    auth_headers,
    db_session,
):
    user = (
        await db_session.execute(
            select(User).where(User.email == "test@example.com")
        )
    ).scalar_one()
    connection = PlatformConnection(
        user_id=user.id,
        platform="youtube_ads",
        account_name="Pending Google",
        external_account_id="pending-google",
        credentials="enc:placeholder",
        status="pending_selection",
        metadata_json=json.dumps(
            {
                "channels": [
                    {"id": "UC_CHANNEL_A", "title": "Channel A"},
                    {"id": "UC_CHANNEL_B", "title": "Channel B"},
                ],
                "customer_ids": ["7305979354", "1234567890"],
            }
        ),
    )
    previous = PlatformConnection(
        user_id=user.id,
        platform="youtube_ads",
        account_name="Previous Channel",
        external_account_id="UC_PREVIOUS",
        credentials="enc:placeholder",
        status="active",
        metadata_json=json.dumps(
            {
                "channels": [
                    {"id": "UC_PREVIOUS", "title": "Previous Channel"}
                ],
                "customer_ids": ["7305979354"],
                "selected_channel_id": "UC_PREVIOUS",
                "selected_customer_id": "7305979354",
            }
        ),
    )
    db_session.add_all([connection, previous])
    await db_session.commit()

    response = await client.post(
        "/api/v1/ad-launches/youtube/select",
        headers=auth_headers,
        json={"channel_id": "UC_CHANNEL_B", "customer_id": "1234567890"},
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "connected"
    await db_session.refresh(connection)
    assert connection.status == "active"
    assert connection.external_account_id == "UC_CHANNEL_B"
    metadata = json.loads(connection.metadata_json or "{}")
    assert metadata["selected_customer_id"] == "1234567890"
    await db_session.refresh(previous)
    assert previous.status == "superseded"


@pytest.mark.asyncio
async def test_youtube_refresh_recovers_missing_ads_account_without_oauth(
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
    connection = PlatformConnection(
        user_id=user.id,
        platform="youtube_ads",
        account_name="Channel A",
        external_account_id="pending-google",
        credentials="enc:placeholder",
        status="needs_ads_account",
        metadata_json=json.dumps(
            {
                "channels": [{"id": "UC_CHANNEL_A", "title": "Channel A"}],
                "customer_ids": [],
                "selected_channel_id": "UC_CHANNEL_A",
                "selected_customer_id": "",
            }
        ),
    )
    db_session.add(connection)
    await db_session.commit()

    async def fake_access_token(_db, _connection):
        return "access-token"

    async def fake_channels(_access_token):
        return [{"id": "UC_CHANNEL_A", "title": "Channel A"}]

    async def fake_customers(_access_token):
        return ["7305979354"]

    async def fake_customer_details(_access_token, customer_ids):
        return [
            {
                "id": customer_id,
                "name": "VeyaShip",
                "currency_code": "USD",
                "time_zone": "America/New_York",
                "manager": False,
                "status": "ENABLED",
            }
            for customer_id in customer_ids
        ]

    monkeypatch.setattr(
        "app.routers.youtube_ads._valid_access_token",
        fake_access_token,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.fetch_youtube_channels",
        fake_channels,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.list_accessible_google_ads_customers",
        fake_customers,
    )
    monkeypatch.setattr(
        "app.routers.youtube_ads.fetch_google_ads_customer_details",
        fake_customer_details,
    )

    response = await client.post(
        "/api/v1/ad-launches/youtube/refresh",
        headers=auth_headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "connected"
    await db_session.refresh(connection)
    assert connection.status == "active"
    assert connection.external_account_id == "UC_CHANNEL_A"


def test_connection_selection_rejects_unknown_customer():
    with pytest.raises(ValidationError):
        YouTubeConnectionSelectRequest(
            channel_id="UC_CHANNEL_A",
            customer_id="123",
        )


def test_selected_customer_takes_priority_over_environment(monkeypatch):
    monkeypatch.setattr(settings, "GOOGLE_ADS_CUSTOMER_ID", "9999999999")
    connection = PlatformConnection(
        user_id="00000000-0000-0000-0000-000000000001",
        platform="youtube_ads",
        account_name="Selected",
        external_account_id="UC_CHANNEL",
        credentials="enc:placeholder",
        status="active",
        metadata_json=json.dumps(
            {
                "selected_customer_id": "7305979354",
                "customer_ids": ["1234567890"],
            }
        ),
    )

    assert _configured_customer_id(connection) == "7305979354"
