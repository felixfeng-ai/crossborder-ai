"""媒体签名地址时间桶测试。"""

from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

from app.core.security import decode_token_safe
from app.services import media_tokens


def test_media_token_expiry_uses_fixed_fifteen_minute_bucket():
    """同一时间桶内使用同一过期时刻，跨桶后才换新地址。"""

    first = media_tokens.media_token_expires_at(
        datetime(2026, 12, 15, 12, 1, tzinfo=timezone.utc)
    )
    same_bucket = media_tokens.media_token_expires_at(
        datetime(2026, 12, 15, 12, 14, 59, tzinfo=timezone.utc)
    )
    next_bucket = media_tokens.media_token_expires_at(
        datetime(2026, 12, 15, 12, 15, tzinfo=timezone.utc)
    )

    assert first == datetime(2026, 12, 15, 12, 30, tzinfo=timezone.utc)
    assert same_bucket == first
    assert next_bucket == datetime(2026, 12, 15, 12, 45, tzinfo=timezone.utc)


def test_signed_media_path_is_stable_within_bucket(monkeypatch):
    """同资源同用户在时间桶内获得完全相同的签名 URL。"""

    current = datetime.now(timezone.utc)
    bucket_start = current.replace(
        minute=(current.minute // 15) * 15,
        second=1,
        microsecond=0,
    )
    monkeypatch.setattr(
        media_tokens,
        "_utc_now",
        lambda: bucket_start,
    )
    kwargs = {
        "resource_type": "image_asset",
        "resource_id": "asset-1",
        "user_id": "user-1",
        "workspace_id": "workspace-1",
    }
    first = media_tokens.sign_media_path(
        "/api/v1/images/assets/asset-1/thumbnail",
        **kwargs,
    )

    monkeypatch.setattr(
        media_tokens,
        "_utc_now",
        lambda: bucket_start + timedelta(minutes=8),
    )
    second = media_tokens.sign_media_path(
        "/api/v1/images/assets/asset-1/thumbnail",
        **kwargs,
    )

    assert first == second
    token = parse_qs(urlparse(first).query)["token"][0]
    payload = decode_token_safe(token)
    assert payload is not None
    assert payload["type"] == "media_access"
    assert payload["resource_id"] == "asset-1"
    assert payload["sub"] == "user-1"
    assert payload["exp"] == int(
        media_tokens.media_token_expires_at(bucket_start).timestamp()
    )
