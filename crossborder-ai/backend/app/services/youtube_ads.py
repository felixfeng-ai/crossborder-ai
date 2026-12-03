"""YouTube 广告链路：OAuth、视频上传与 Google Ads 暂停草稿。

本模块只处理外部协议和请求构造，不直接写业务数据库。Token 和连接状态由
路由层写入加密的 PlatformConnection，投放草稿仍使用 AdLaunchDraft。
"""

from __future__ import annotations

import asyncio
import base64
import io
import json
import time
from datetime import date, timedelta
from pathlib import Path
from typing import Any
from urllib.parse import urlencode

import httpx
from PIL import Image, ImageDraw

from app.core.config import settings


GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke"
YOUTUBE_CHANNEL_URL = "https://www.googleapis.com/youtube/v3/channels"
YOUTUBE_UPLOAD_URL = (
    "https://www.googleapis.com/upload/youtube/v3/videos"
    "?uploadType=resumable&part=snippet,status"
)
GOOGLE_ADS_BASE_URL = "https://googleads.googleapis.com"

GOOGLE_OAUTH_SCOPES = (
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
    "https://www.googleapis.com/auth/yt-analytics.readonly",
    "https://www.googleapis.com/auth/adwords",
)

# 产品当前开放的国家/语言选项到 Google Ads 常量的稳定映射。
# 这些 ID 来自 Google Ads 官方 Codes and formats，不能在请求里直接传 ISO 代码。
GOOGLE_ADS_COUNTRY_CRITERIA = {
    "US": "2840",
    "GB": "2826",
    "DE": "2276",
    "JP": "2392",
    "SG": "2702",
    "AE": "2784",
    "CA": "2124",
    "AU": "2036",
    "FR": "2250",
}
GOOGLE_ADS_LANGUAGE_CRITERIA = {
    "en": "1000",
    "de": "1001",
    "fr": "1002",
    "es": "1003",
    "ja": "1005",
    "zh": "1017",
    "zh-cn": "1017",
}


class YouTubeAdsError(ValueError):
    """可安全返回给用户的 YouTube 广告业务错误。"""


def require_google_oauth_config() -> tuple[str, str, str]:
    """校验 Google OAuth 应用配置是否完整。"""

    client_id = (settings.GOOGLE_OAUTH_CLIENT_ID or "").strip()
    client_secret = (settings.GOOGLE_OAUTH_CLIENT_SECRET or "").strip()
    redirect_uri = (settings.GOOGLE_OAUTH_REDIRECT_URI or "").strip()
    if not client_id or not client_secret or not redirect_uri:
        raise YouTubeAdsError("Google OAuth 应用尚未配置完整")
    return client_id, client_secret, redirect_uri


def build_google_oauth_url(state: str, *, login_hint: str | None = None) -> str:
    """生成 YouTube 上传和 Google Ads 所需的最小 Scope 授权地址。"""

    client_id, _client_secret, redirect_uri = require_google_oauth_config()
    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(GOOGLE_OAUTH_SCOPES),
        "state": state,
        "access_type": "offline",
        "prompt": "select_account consent",
        "include_granted_scopes": "true",
    }
    if login_hint:
        params["login_hint"] = login_hint
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


async def _token_request(payload: dict[str, str]) -> dict[str, Any]:
    """调用 Google OAuth Token 端点，并返回安全解析后的响应。"""

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30)) as client:
            response = await client.post(GOOGLE_TOKEN_URL, data=payload)
    except httpx.HTTPError as exc:
        raise YouTubeAdsError("连接 Google OAuth 服务失败") from exc
    if response.status_code != 200:
        raise YouTubeAdsError("Google OAuth 授权已失效，请重新连接")
    try:
        data = response.json()
    except ValueError as exc:
        raise YouTubeAdsError("Google OAuth 返回格式异常") from exc
    if not data.get("access_token"):
        raise YouTubeAdsError("Google OAuth 未返回 Access Token")
    return data


async def exchange_google_authorization_code(code: str) -> dict[str, Any]:
    """使用 authorization code 换取 Google access/refresh token。"""

    client_id, client_secret, redirect_uri = require_google_oauth_config()
    return await _token_request(
        {
            "code": code,
            "client_id": client_id,
            "client_secret": client_secret,
            "redirect_uri": redirect_uri,
            "grant_type": "authorization_code",
        }
    )


async def refresh_google_access_token(refresh_token: str) -> dict[str, Any]:
    """刷新 Google access token；refresh token 丢失时保留旧值。"""

    client_id, client_secret, _redirect_uri = require_google_oauth_config()
    return await _token_request(
        {
            "refresh_token": refresh_token,
            "client_id": client_id,
            "client_secret": client_secret,
            "grant_type": "refresh_token",
        }
    )


def token_credentials(
    token_data: dict[str, Any],
    *,
    previous_refresh_token: str = "",
) -> dict[str, Any]:
    """把 Google Token 响应转换成加密保存所需的稳定结构。"""

    expires_in = int(token_data.get("expires_in") or 3600)
    return {
        "access_token": str(token_data["access_token"]),
        "refresh_token": str(
            token_data.get("refresh_token") or previous_refresh_token or ""
        ),
        "token_type": str(token_data.get("token_type") or "Bearer"),
        "scope": str(token_data.get("scope") or " ".join(GOOGLE_OAUTH_SCOPES)),
        "expires_at": int(time.time()) + max(60, expires_in),
    }


def token_needs_refresh(credentials: dict[str, Any]) -> bool:
    """提前两分钟刷新，避免上传或 mutate 中途过期。"""

    try:
        expires_at = int(credentials.get("expires_at") or 0)
    except (TypeError, ValueError):
        return True
    return expires_at <= int(time.time()) + 120


async def revoke_google_token(token: str) -> None:
    """撤销 Google OAuth Token；失败不阻断本地解绑。"""

    if not token:
        return
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20)) as client:
            await client.post(GOOGLE_REVOKE_URL, data={"token": token})
    except httpx.HTTPError:
        return


async def fetch_youtube_channels(access_token: str) -> list[dict[str, str]]:
    """读取当前授权账号可访问的全部 YouTube 频道。"""

    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30)) as client:
            response = await client.get(
                YOUTUBE_CHANNEL_URL,
                params={"part": "snippet", "mine": "true"},
                headers={"Authorization": f"Bearer {access_token}"},
            )
    except httpx.HTTPError as exc:
        raise YouTubeAdsError("读取 YouTube 频道失败") from exc
    if response.status_code != 200:
        raise YouTubeAdsError("Google 账号尚未创建 YouTube 频道或授权已失效")
    items = response.json().get("items") or []
    if not items:
        raise YouTubeAdsError("Google 账号尚未创建 YouTube 频道")
    channels: list[dict[str, str]] = []
    for channel in items:
        snippet = channel.get("snippet") or {}
        channel_id = str(channel.get("id") or "").strip()
        if not channel_id:
            continue
        channels.append(
            {
                "id": channel_id,
                "title": str(snippet.get("title") or "YouTube Channel"),
            }
        )
    if not channels:
        raise YouTubeAdsError("Google 账号尚未创建可用的 YouTube 频道")
    return channels


async def fetch_youtube_channel(access_token: str) -> dict[str, str]:
    """兼容旧调用的单频道读取入口。"""

    return (await fetch_youtube_channels(access_token))[0]


async def list_accessible_google_ads_customers(access_token: str) -> list[str]:
    """列出当前 OAuth 用户可访问的 Google Ads Customer ID。"""

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(30)) as client:
            response = await client.get(
                f"{GOOGLE_ADS_BASE_URL}/{settings.GOOGLE_ADS_API_VERSION}/customers:listAccessibleCustomers",
                headers=headers,
            )
    except httpx.HTTPError as exc:
        raise YouTubeAdsError("读取 Google Ads 账户失败") from exc
    if response.status_code != 200:
        raise YouTubeAdsError("当前 Google 账号没有可访问的 Google Ads 账户")
    ids: list[str] = []
    for resource_name in response.json().get("resourceNames") or []:
        customer_id = normalize_customer_id(str(resource_name).split("/")[-1])
        if customer_id not in ids:
            ids.append(customer_id)
    return ids


def _google_ads_headers(access_token: str) -> dict[str, str]:
    """构造 Google Ads REST 公共请求头，兼容经理账户登录上下文。"""

    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
    }
    developer_token = (settings.GOOGLE_ADS_DEVELOPER_TOKEN or "").strip()
    if developer_token:
        headers["developer-token"] = developer_token
    login_customer_id = (settings.GOOGLE_ADS_LOGIN_CUSTOMER_ID or "").strip()
    if login_customer_id:
        headers["login-customer-id"] = normalize_customer_id(login_customer_id)
    return headers


async def _fetch_google_ads_customer_detail(
    *,
    access_token: str,
    customer_id: str,
) -> dict[str, Any]:
    """读取账户显示信息；查询失败时保留 ID，不阻断 OAuth 连接。"""

    fallback = {
        "id": customer_id,
        "name": f"Google Ads {customer_id}",
        "currency_code": "",
        "time_zone": "",
        "manager": False,
        "status": "",
    }
    query = (
        "SELECT customer.id, customer.descriptive_name, customer.currency_code, "
        "customer.time_zone, customer.manager, customer.status "
        "FROM customer LIMIT 1"
    )
    version = (settings.GOOGLE_ADS_API_VERSION or "v26").strip()
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(20, connect=10)) as client:
            response = await client.post(
                f"{GOOGLE_ADS_BASE_URL}/{version}/customers/{customer_id}/googleAds:search",
                headers=_google_ads_headers(access_token),
                json={"query": query},
            )
        if response.status_code != 200:
            return fallback
        results = response.json().get("results") or []
        customer = (results[0].get("customer") if results else None) or {}
    except (httpx.HTTPError, ValueError, IndexError):
        return fallback
    return {
        "id": customer_id,
        "name": str(customer.get("descriptiveName") or fallback["name"]),
        "currency_code": str(customer.get("currencyCode") or ""),
        "time_zone": str(customer.get("timeZone") or ""),
        "manager": bool(customer.get("manager")),
        "status": str(customer.get("status") or ""),
    }


async def fetch_google_ads_customer_details(
    access_token: str,
    customer_ids: list[str],
) -> list[dict[str, Any]]:
    """并发读取候选广告账户的显示信息，失败项仍返回可选择的 ID。"""

    details = await asyncio.gather(
        *(
            _fetch_google_ads_customer_detail(
                access_token=access_token,
                customer_id=customer_id,
            )
            for customer_id in customer_ids
        )
    )
    return list(details)


def normalize_customer_id(value: str) -> str:
    """移除 Google Ads Customer ID 中常见的横线和空格。"""

    customer_id = "".join(ch for ch in str(value) if ch.isdigit())
    if len(customer_id) != 10:
        raise YouTubeAdsError("Google Ads Customer ID 必须是 10 位数字")
    return customer_id


def resolve_connection_selection(
    *,
    channels: list[dict[str, str]],
    customer_ids: list[str],
    preferred_channel_id: str = "",
    preferred_customer_id: str = "",
) -> dict[str, str]:
    """按候选数量决定自动连接或进入一次选择，避免默认选错账户。"""

    if not channels:
        raise YouTubeAdsError("Google 账号尚未创建 YouTube 频道")
    channel_ids = {str(item.get("id") or "") for item in channels}
    normalized_customers = list(
        dict.fromkeys(normalize_customer_id(item) for item in customer_ids)
    )
    selected_channel_id = ""
    if preferred_channel_id in channel_ids:
        selected_channel_id = preferred_channel_id
    elif len(channels) == 1:
        selected_channel_id = str(channels[0]["id"])

    selected_customer_id = ""
    if preferred_customer_id:
        normalized_preferred = normalize_customer_id(preferred_customer_id)
        if normalized_preferred in normalized_customers:
            selected_customer_id = normalized_preferred
    elif len(normalized_customers) == 1:
        selected_customer_id = normalized_customers[0]

    if not normalized_customers:
        status = "needs_ads_account"
    elif selected_channel_id and selected_customer_id:
        status = "active"
    else:
        status = "pending_selection"
    return {
        "status": status,
        "selected_channel_id": selected_channel_id,
        "selected_customer_id": selected_customer_id,
    }


def sanitize_youtube_text(value: str, max_length: int) -> str:
    """清理 YouTube 指定字符并限制长度。"""

    cleaned = str(value or "").replace("<", "").replace(">", "").strip()
    return cleaned[:max_length]


async def upload_youtube_video(
    *,
    access_token: str,
    file_path: Path,
    title: str,
    description: str = "",
    tags: list[str] | None = None,
    privacy_status: str = "unlisted",
) -> dict[str, str]:
    """通过 YouTube Data API `videos.insert` 上传不公开视频。"""

    if not file_path.is_file():
        raise YouTubeAdsError("营销成片文件不存在")
    if privacy_status not in {"private", "unlisted"}:
        raise YouTubeAdsError("内部测试只允许上传 private 或 unlisted 视频")
    video_title = sanitize_youtube_text(title, 100)
    if not video_title:
        raise YouTubeAdsError("YouTube 视频标题不能为空")
    metadata = {
        "snippet": {
            "title": video_title,
            "description": sanitize_youtube_text(description, 5000),
            "tags": [str(item)[:50] for item in (tags or [])[:15]],
            "categoryId": "22",
        },
        "status": {
            "privacyStatus": privacy_status,
            "selfDeclaredMadeForKids": False,
        },
    }
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": "video/mp4",
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(600, connect=30)) as client:
            init = await client.post(YOUTUBE_UPLOAD_URL, headers=headers, json=metadata)
            if init.status_code not in {200, 201}:
                raise YouTubeAdsError("创建 YouTube 上传会话失败")
            upload_url = init.headers.get("location")
            if not upload_url:
                raise YouTubeAdsError("YouTube 未返回上传地址")
            content = await asyncio.to_thread(file_path.read_bytes)
            upload = await client.put(
                upload_url,
                headers={
                    "Content-Type": "video/mp4",
                    "Content-Length": str(len(content)),
                },
                content=content,
            )
    except httpx.HTTPError as exc:
        raise YouTubeAdsError("上传视频到 YouTube 失败") from exc
    if upload.status_code not in {200, 201}:
        raise YouTubeAdsError("YouTube 视频上传被拒绝")
    data = upload.json()
    video_id = str(data.get("id") or "")
    if not video_id:
        raise YouTubeAdsError("YouTube 未返回 Video ID")
    return {
        "video_id": video_id,
        "url": f"https://www.youtube.com/watch?v={video_id}",
        "privacy_status": privacy_status,
    }


def _logo_png_bytes() -> bytes:
    """读取平台 Logo；容器缺资源时生成符合要求的 512x512 PNG。"""

    project_root = Path(__file__).resolve().parents[3]
    candidates = (
        project_root / "mobile" / "assets" / "brand" / "app-mark.png",
        project_root / "mobile" / "assets" / "icon.png",
    )
    for candidate in candidates:
        if candidate.is_file():
            return candidate.read_bytes()
    image = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    draw.ellipse((8, 8, 504, 504), fill=(11, 12, 14, 255))
    draw.polygon(((150, 140), (236, 366), (275, 366), (362, 140),
                  (294, 140), (255, 270), (218, 140)), fill=(255, 255, 255, 255))
    draw.polygon(((365, 112), (381, 146), (415, 162), (381, 178),
                  (365, 212), (349, 178), (315, 162), (349, 146)),
                 fill=(255, 255, 255, 255))
    output = io.BytesIO()
    image.save(output, format="PNG")
    return output.getvalue()


def _resource_id(resource_name: str | None) -> str:
    if not resource_name:
        return ""
    return str(resource_name).rstrip("/").split("/")[-1]


def _targeting_operations(
    *,
    ad_group_resource: str,
    audience: dict[str, Any] | None,
    fallback_language: str,
) -> list[dict[str, Any]]:
    """把用户确认的国家和语言转换为 Demand Gen 正向定向条件。"""

    audience = audience or {}
    country_codes = [
        str(code).strip().upper()
        for code in (audience.get("country_codes") or [])
        if str(code).strip()
    ]
    language_codes = [
        str(code).strip().lower()
        for code in (audience.get("languages") or [])
        if str(code).strip()
    ]
    if not language_codes and fallback_language:
        language_codes = [fallback_language.strip().lower()]
    if not country_codes:
        raise YouTubeAdsError("Google Ads 草稿至少需要一个目标国家")
    if not language_codes:
        raise YouTubeAdsError("Google Ads 草稿至少需要一种广告语言")

    unknown_countries = sorted(
        code for code in set(country_codes) if code not in GOOGLE_ADS_COUNTRY_CRITERIA
    )
    unknown_languages = sorted(
        code for code in set(language_codes) if code not in GOOGLE_ADS_LANGUAGE_CRITERIA
    )
    if unknown_countries:
        raise YouTubeAdsError(
            f"暂不支持这些 Google Ads 目标国家：{', '.join(unknown_countries)}"
        )
    if unknown_languages:
        raise YouTubeAdsError(
            f"暂不支持这些 Google Ads 广告语言：{', '.join(unknown_languages)}"
        )

    operations: list[dict[str, Any]] = []
    for country_code in dict.fromkeys(country_codes):
        operations.append(
            {
                "adGroupCriterionOperation": {
                    "create": {
                        "adGroup": ad_group_resource,
                        "status": "ENABLED",
                        "location": {
                            "geoTargetConstant": (
                                "geoTargetConstants/"
                                f"{GOOGLE_ADS_COUNTRY_CRITERIA[country_code]}"
                            )
                        },
                    }
                }
            }
        )
    for language_code in dict.fromkeys(language_codes):
        operations.append(
            {
                "adGroupCriterionOperation": {
                    "create": {
                        "adGroup": ad_group_resource,
                        "status": "ENABLED",
                        "language": {
                            "languageConstant": (
                                "languageConstants/"
                                f"{GOOGLE_ADS_LANGUAGE_CRITERIA[language_code]}"
                            )
                        },
                    }
                }
            }
        )
    return operations


def build_demand_gen_operations(
    *,
    customer_id: str,
    title: str,
    daily_budget: float,
    duration_days: int,
    video_id: str,
    final_url: str,
    business_name: str,
    audience: dict[str, Any] | None = None,
    language: str = "",
) -> list[dict[str, Any]]:
    """构造原子 Demand Gen 草稿；Campaign 状态永远固定为 PAUSED。"""

    customer_id = normalize_customer_id(customer_id)
    if not video_id:
        raise YouTubeAdsError("请先把营销视频上传到 YouTube")
    if daily_budget <= 0 or duration_days <= 0:
        raise YouTubeAdsError("日预算和投放天数必须大于 0")
    start_date = date.today()
    end_date = start_date + timedelta(days=duration_days - 1)
    prefix = f"customers/{customer_id}"
    budget_resource = f"{prefix}/campaignBudgets/-1"
    campaign_resource = f"{prefix}/campaigns/-2"
    ad_group_resource = f"{prefix}/adGroups/-3"
    video_asset_resource = f"{prefix}/assets/-4"
    logo_asset_resource = f"{prefix}/assets/-5"
    safe_title = sanitize_youtube_text(title, 120) or "VeyaShip Video Campaign"
    logo = _logo_png_bytes()
    final_url = (final_url or "").strip() or settings.APP_URL
    business_name = sanitize_youtube_text(
        business_name or settings.GOOGLE_ADS_BUSINESS_NAME,
        25,
    ) or "VeyaShip"
    targeting_operations = _targeting_operations(
        ad_group_resource=ad_group_resource,
        audience=audience,
        fallback_language=language,
    )

    operations = [
        {
            "campaignBudgetOperation": {
                "create": {
                    "resourceName": budget_resource,
                    "name": f"{safe_title} Budget",
                    "deliveryMethod": "STANDARD",
                    "explicitlyShared": False,
                    "amountMicros": str(int(round(float(daily_budget) * 1_000_000))),
                }
            }
        },
        {
            "campaignOperation": {
                "create": {
                    "resourceName": campaign_resource,
                    "name": safe_title,
                    "status": "PAUSED",
                    "advertisingChannelType": "DEMAND_GEN",
                    "campaignBudget": budget_resource,
                    "startDate": start_date.isoformat(),
                    "endDate": end_date.isoformat(),
                    "targetCpa": {"targetCpaMicros": "1000000"},
                    "containsEuPoliticalAdvertising": (
                        "DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING"
                    ),
                }
            }
        },
        {
            "adGroupOperation": {
                "create": {
                    "resourceName": ad_group_resource,
                    "name": safe_title,
                    "campaign": campaign_resource,
                    "status": "ENABLED",
                }
            }
        },
        *targeting_operations,
        {
            "assetOperation": {
                "create": {
                    "resourceName": video_asset_resource,
                    "name": f"{safe_title} Video",
                    "youtubeVideoAsset": {"youtubeVideoId": video_id},
                }
            }
        },
        {
            "assetOperation": {
                "create": {
                    "resourceName": logo_asset_resource,
                    "name": f"{safe_title} Logo",
                    "imageAsset": {
                        "data": base64.b64encode(logo).decode("ascii"),
                        "fileSize": str(len(logo)),
                        "mimeType": "IMAGE_PNG",
                    },
                }
            }
        },
        {
            "adGroupAdOperation": {
                "create": {
                    "adGroup": ad_group_resource,
                    "ad": {
                        "name": safe_title,
                        "finalUrls": [final_url],
                        "demandGenVideoResponsiveAd": {
                            "businessName": {"text": business_name},
                            "videos": [{"asset": video_asset_resource}],
                            "logoImages": [{"asset": logo_asset_resource}],
                            "headlines": [{"text": sanitize_youtube_text(safe_title, 30)}],
                            "longHeadlines": [
                                {"text": sanitize_youtube_text(safe_title, 90)}
                            ],
                            "descriptions": [
                                {
                                    "text": sanitize_youtube_text(
                                        f"{business_name} 跨境营销视频",
                                        90,
                                    )
                                }
                            ],
                        },
                    },
                }
            }
        },
    ]
    return operations


async def mutate_google_ads(
    *,
    access_token: str,
    customer_id: str,
    operations: list[dict[str, Any]],
    validate_only: bool,
) -> dict[str, Any]:
    """调用 Google Ads Mutate；validate_only 时不创建任何资源。"""

    customer_id = normalize_customer_id(customer_id)
    version = (settings.GOOGLE_ADS_API_VERSION or "v26").strip()
    headers = {
        "Authorization": f"Bearer {access_token}",
        "Content-Type": "application/json",
        "Accept": "application/json",
    }
    login_customer_id = (settings.GOOGLE_ADS_LOGIN_CUSTOMER_ID or "").strip()
    if login_customer_id:
        headers["login-customer-id"] = normalize_customer_id(login_customer_id)
    payload = {
        "mutateOperations": operations,
        "validateOnly": bool(validate_only),
    }
    url = f"{GOOGLE_ADS_BASE_URL}/{version}/customers/{customer_id}/googleAds:mutate"
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(120, connect=30)) as client:
            response = await client.post(url, headers=headers, json=payload)
    except httpx.HTTPError as exc:
        raise YouTubeAdsError("连接 Google Ads API 失败") from exc
    if response.status_code not in {200, 201}:
        raise YouTubeAdsError(format_google_ads_error(response))
    try:
        return response.json()
    except ValueError as exc:
        raise YouTubeAdsError("Google Ads 返回格式异常") from exc


def format_google_ads_error(response: httpx.Response) -> str:
    """优先提取 Google Ads 的字段错误，帮助用户定位首个失败操作。"""

    try:
        body = response.json()
    except ValueError:
        return "Google Ads 请求校验失败"

    # REST 错误通常在 error.details 中放 GoogleAdsFailure，
    # 其中 errors[0] 同时包含错误码、字段路径和更具体的原因。
    error = body.get("error") or {}
    details = error.get("details") or []
    failure = next(
        (
            item
            for item in details
            if isinstance(item, dict) and isinstance(item.get("errors"), list)
        ),
        None,
    )
    if failure and failure["errors"]:
        first_error = failure["errors"][0] or {}
        message = str(
            first_error.get("message")
            or error.get("message")
            or "Google Ads 请求校验失败"
        ).strip()
        field_path = ".".join(
            str(element.get("fieldName") or "")
            for element in (
                (first_error.get("location") or {}).get("fieldPathElements") or []
            )
            if element.get("fieldName")
        )
        error_code = next(
            (
                str(value)
                for value in (first_error.get("errorCode") or {}).values()
                if value
            ),
            "",
        )
        context = "；".join(
            item
            for item in (
                f"字段：{field_path}" if field_path else "",
                f"错误码：{error_code}" if error_code else "",
            )
            if item
        )
        return f"{message}（{context}）"[:800] if context else message[:800]

    detail = str(error.get("message") or "").strip()
    return (detail or "Google Ads 请求校验失败")[:800]


def extract_google_ads_resource_ids(response: dict[str, Any]) -> dict[str, str]:
    """从原子 Mutate 响应中提取 Campaign、Ad Group 和 Ad ID。"""

    items = response.get("mutateOperationResponses") or []

    def result_for(key: str) -> str:
        # 定向条件数量会随市场变化，不能再用固定数组下标读取结果。
        for item in items:
            if isinstance(item, dict) and item.get(key):
                return _resource_id((item.get(key) or {}).get("resourceName"))
        return ""

    return {
        "campaign_id": result_for("campaignResult"),
        "ad_group_id": result_for("adGroupResult"),
        "creative_id": result_for("adGroupAdResult"),
    }


def json_credentials(credentials: dict[str, Any]) -> str:
    """序列化 Token；调用方负责使用 encrypt_value 加密。"""

    return json.dumps(credentials, ensure_ascii=False, separators=(",", ":"))
