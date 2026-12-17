"""广告投放渠道与申请权限的稳定目录。"""

from typing import Any

from app.core.config import Settings


def _permission(
    key: str,
    label: str,
    scope: str,
    kind: str,
    configured: bool,
) -> dict[str, Any]:
    """统一权限项结构，前端无需为两个渠道维护不同展示逻辑。"""

    return {
        "key": key,
        "label": label,
        "scope": scope,
        "kind": kind,
        "configured": configured,
    }


def build_ad_channel_catalog(settings: Settings) -> list[dict[str, Any]]:
    """返回 Meta 与 YouTube 的权限、账户和发布能力状态。"""

    # YouTube 已接入暂停草稿和 ActionRun 受控启用；Meta 仍等待正式审核。
    youtube_activation_ready = True
    meta_activation_ready = False
    meta_credentials = bool(
        settings.META_AD_APP_ID and settings.META_AD_APP_SECRET
    )
    google_oauth_credentials = bool(
        settings.GOOGLE_OAUTH_CLIENT_ID
        and settings.GOOGLE_OAUTH_CLIENT_SECRET
    )
    google_ads_credentials = google_oauth_credentials
    youtube_test_ready = bool(
        google_oauth_credentials and settings.GOOGLE_OAUTH_REDIRECT_URI
    )
    meta_live = bool(
        meta_activation_ready
        and settings.AD_LAUNCH_LIVE_PUBLISH_ENABLED
        and meta_credentials
    )
    youtube_live = bool(
        youtube_activation_ready
        and settings.AD_LAUNCH_LIVE_PUBLISH_ENABLED
        and google_ads_credentials
    )

    return [
        {
            "channel": "meta",
            "name": "Meta 广告",
            "description": "将图片或视频投放到 Facebook 与 Instagram。",
            "oauth_scopes": [
                "ads_management",
                "ads_read",
                "business_management",
                "pages_show_list",
                "pages_read_engagement",
            ],
            "permission_items": [
                _permission(
                    "business_verification",
                    "Business 业务验证",
                    "Meta Business Suite",
                    "review",
                    False,
                ),
                _permission(
                    "app_review",
                    "Marketing API App Review",
                    "Meta for Developers",
                    "review",
                    meta_credentials,
                ),
                _permission(
                    "ads_management",
                    "创建和管理广告",
                    "ads_management",
                    "oauth",
                    meta_credentials,
                ),
                _permission(
                    "ads_read",
                    "读取广告效果",
                    "ads_read",
                    "oauth",
                    meta_credentials,
                ),
                _permission(
                    "page_access",
                    "选择公共主页与 Instagram 账户",
                    "pages_show_list + pages_read_engagement",
                    "oauth",
                    meta_credentials,
                ),
                _permission(
                    "ad_account",
                    "选择用户自有广告账户与 Pixel",
                    "Ad Account + Dataset",
                    "account",
                    False,
                ),
            ],
            "required_accounts": [
                "Business Portfolio",
                "Ad Account",
                "Facebook Page",
                "Pixel / Dataset",
            ],
            "app_credentials_configured": meta_credentials,
            "live_publish_enabled": meta_live,
            "controlled_activation_enabled": False,
            "state": "ready" if meta_live else "permission_pending",
        },
        {
            "channel": "youtube",
            "name": "YouTube 广告",
            "description": "把已完成视频上传为不公开素材，再通过 Google Ads 投放。",
            "oauth_scopes": [
                "https://www.googleapis.com/auth/youtube.upload",
                "https://www.googleapis.com/auth/youtube.readonly",
                "https://www.googleapis.com/auth/yt-analytics.readonly",
                "https://www.googleapis.com/auth/adwords",
            ],
            "permission_items": [
                _permission(
                    "youtube_upload",
                    "上传视频到用户频道",
                    "https://www.googleapis.com/auth/youtube.upload",
                    "oauth",
                    google_oauth_credentials,
                ),
                _permission(
                    "youtube_read",
                    "读取频道与视频状态",
                    "https://www.googleapis.com/auth/youtube.readonly",
                    "oauth",
                    google_oauth_credentials,
                ),
                _permission(
                    "youtube_analytics",
                    "读取视频效果",
                    "https://www.googleapis.com/auth/yt-analytics.readonly",
                    "oauth",
                    google_oauth_credentials,
                ),
                _permission(
                    "google_ads",
                    "创建和读取 Google Ads 广告",
                    "https://www.googleapis.com/auth/adwords",
                    "oauth",
                    google_oauth_credentials,
                ),
                _permission(
                    "google_api_access",
                    "Google Cloud Project API Access",
                    "Google Ads API Explorer Access",
                    "review",
                    google_oauth_credentials,
                ),
                _permission(
                    "customer_access",
                    "用户自有 Google Ads 客户账户",
                    "Customer ID + Login Customer ID",
                    "account",
                    False,
                ),
            ],
            "required_accounts": [
                "Google Ads Customer ID",
                "YouTube Channel",
                "Google Ads 付款账户",
            ],
            "app_credentials_configured": google_ads_credentials,
            "test_publish_enabled": youtube_test_ready,
            "live_publish_enabled": youtube_live,
            "controlled_activation_enabled": youtube_live,
            "state": (
                "ready"
                if youtube_live
                else "test_ready"
                if youtube_test_ready
                else "permission_pending"
            ),
        },
    ]

