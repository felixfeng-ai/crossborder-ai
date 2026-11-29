"""基于 JustOneAPI Facebook 公开内容的创意趋势分析。

这里只使用公开帖子、视频附件、评论和公开互动计数。服务负责把第三方字段
归一化成稳定契约，并用确定性规则提炼趋势；不把互动量解释成广告曝光、
转化率、销售额或 ROAS。
"""

from __future__ import annotations

import asyncio
import json
import math
import re
import statistics
from datetime import date, datetime, timedelta, timezone
from typing import Any
from uuid import UUID

import httpx
from sqlalchemy.ext.asyncio import AsyncSession


PROVIDER_NAME = "justone_api_facebook"
SUPPORTED_PLATFORM = "facebook"
MAX_WINDOW_DAYS = 30
MAX_POSTS = 30
MAX_COMMENT_POSTS = 3
MAX_COMMENTS_PER_POST = 20


class CreativeTrendError(RuntimeError):
    """创意趋势链路错误基类。"""


class CreativeTrendNotConfigured(CreativeTrendError):
    """JustOneAPI Token 未配置。"""


class CreativeTrendAuthorizationError(CreativeTrendError):
    """Token 无效、未激活或没有 Facebook 接口权限。"""

    def __init__(self, message: str, *, code: int | None = None):
        super().__init__(message)
        self.code = code


class CreativeTrendRequestError(CreativeTrendError):
    """请求超时、限流、额度耗尽或响应异常。"""

    def __init__(
        self,
        message: str,
        *,
        code: int | None = None,
        retryable: bool = False,
    ):
        super().__init__(message)
        self.code = code
        self.retryable = retryable


def _integer(value: Any) -> int | None:
    """把第三方接口中的数字、数字字符串或空值统一成整数。"""

    if value is None or isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return int(value) if math.isfinite(float(value)) else None
    match = re.search(r"-?[\d,]+", str(value))
    if match is None:
        return None
    try:
        return int(match.group(0).replace(",", ""))
    except ValueError:
        return None


def _timestamp_iso(value: Any) -> tuple[int | None, str | None]:
    """把 Unix 秒转换为 UTC ISO；无效值保持为空。"""

    timestamp = _integer(value)
    if timestamp is None or timestamp <= 0:
        return None, None
    try:
        parsed = datetime.fromtimestamp(timestamp, tz=timezone.utc)
    except (OSError, OverflowError, ValueError):
        return None, None
    return timestamp, parsed.isoformat()


def _clean_text(value: Any, limit: int = 1200) -> str:
    """压缩空白并截断公开文本，避免超长内容进入结果和日志。"""

    text = re.sub(r"\s+", " ", str(value or "")).strip()
    return text[:limit]


def _normalize_reactions(raw: Any) -> dict[str, int]:
    """只保留接口实际返回的反应类型和计数。"""

    if not isinstance(raw, dict):
        return {}
    normalized: dict[str, int] = {}
    for key, value in raw.items():
        count = _integer(value)
        if count is not None and count >= 0:
            normalized[str(key)[:30]] = count
    return normalized


def _normalize_post(raw: dict[str, Any]) -> dict[str, Any] | None:
    """把 JustOneAPI 帖子字段归一化为前端可复用结构。"""

    if not isinstance(raw, dict):
        return None
    post_id = str(raw.get("post_id") or raw.get("id") or "").strip()
    url = str(raw.get("url") or "").strip()
    message = _clean_text(raw.get("message") or raw.get("message_rich"))
    if not post_id or not (url or message):
        return None

    author_raw = raw.get("author")
    author = author_raw if isinstance(author_raw, dict) else {}
    video = (
        str(raw.get("video") or raw.get("video_url") or "").strip()
        or None
    )
    image_raw = raw.get("image")
    if isinstance(image_raw, dict):
        image = str(image_raw.get("uri") or "").strip() or None
    else:
        image = str(image_raw or raw.get("image_url") or "").strip() or None
    media_type = "video" if video else "image" if image else "text"
    timestamp, published_at = _timestamp_iso(raw.get("timestamp"))
    reactions = _normalize_reactions(raw.get("reactions"))
    reactions_count = _integer(raw.get("reactions_count"))
    if reactions_count is None and reactions:
        reactions_count = sum(reactions.values())
    comments_count = _integer(raw.get("comments_count")) or 0
    reshare_count = _integer(raw.get("reshare_count")) or 0
    engagement_score = (
        max(0, reactions_count or 0)
        + max(0, comments_count)
        + max(0, reshare_count) * 2
    )
    return {
        "post_id": post_id,
        "url": url or f"https://www.facebook.com/{post_id}",
        "message": message,
        "timestamp": timestamp,
        "published_at": published_at,
        "media_type": media_type,
        "type": str(raw.get("type") or media_type).strip(),
        "video_url": video,
        "video_thumbnail_url": (
            str(raw.get("video_thumbnail") or "").strip() or None
        ),
        "image_url": image,
        "author": {
            "id": str(author.get("id") or "").strip() or None,
            "name": str(author.get("name") or "").strip() or None,
            "url": str(author.get("url") or "").strip() or None,
        },
        "reactions": reactions,
        "reactions_count": reactions_count,
        "comments_count": comments_count,
        "reshare_count": reshare_count,
        "engagement_score": engagement_score,
        "engagement_formula": "reactions_count + comments_count + 2 * reshare_count",
    }


def _normalize_comment(raw: dict[str, Any]) -> dict[str, Any] | None:
    """归一化评论字段，保留作者和公开反应数。"""

    if not isinstance(raw, dict):
        return None
    comment_id = str(raw.get("comment_id") or raw.get("id") or "").strip()
    message = _clean_text(raw.get("message"), 500)
    if not comment_id or not message:
        return None
    author_raw = raw.get("author")
    author = author_raw if isinstance(author_raw, dict) else {}
    timestamp, created_at = _timestamp_iso(raw.get("created_time"))
    return {
        "comment_id": comment_id,
        "message": message,
        "timestamp": timestamp,
        "created_at": created_at,
        "author_name": str(author.get("name") or "").strip() or None,
        "reactions_count": _integer(raw.get("reactions_count")) or 0,
        "replies_count": _integer(raw.get("replies_count")) or 0,
    }


def _median(values: list[int | float]) -> float | None:
    """空列表返回 None，避免伪造 0 互动。"""

    if not values:
        return None
    return round(float(statistics.median(values)), 1)


_STOP_WORDS = {
    "about",
    "after",
    "again",
    "also",
    "because",
    "before",
    "being",
    "could",
    "every",
    "from",
    "have",
    "just",
    "more",
    "only",
    "should",
    "that",
    "their",
    "there",
    "these",
    "they",
    "this",
    "what",
    "when",
    "where",
    "which",
    "with",
    "your",
}


def _top_terms(posts: list[dict[str, Any]], limit: int = 8) -> list[dict[str, Any]]:
    """统计高频 hashtag 和英文词；保留出现次数，便于复核。"""

    counts: dict[str, int] = {}
    display: dict[str, str] = {}
    for post in posts:
        text = post["message"]
        for tag in re.findall(r"#([\w\u4e00-\u9fff-]{2,40})", text):
            key = tag.casefold()
            counts[key] = counts.get(key, 0) + 1
            display.setdefault(key, f"#{tag}")
        plain = re.sub(r"https?://\S+|#[\w\u4e00-\u9fff-]+", " ", text)
        for word in re.findall(r"[A-Za-z][A-Za-z-]{3,}", plain):
            key = word.casefold()
            if key in _STOP_WORDS:
                continue
            counts[key] = counts.get(key, 0) + 1
            display.setdefault(key, word)
    return [
        {"label": display[key], "count": count}
        for key, count in sorted(
            counts.items(),
            key=lambda item: (-item[1], item[0]),
        )[:limit]
        if count >= 2
    ]


def _hook_pattern(message: str) -> str:
    """按固定规则识别开头类型，不让模型自由发挥。"""

    text = message.casefold()
    if "?" in text:
        return "问题型开头"
    if re.search(
        r"\b(stop|how to|why|never|without|struggling)\b|为什么|怎么|别再|不用",
        text,
    ):
        return "问题型开头"
    if re.search(r"\b(demo|shows?|step|how it works)\b|实测|演示|步骤", text):
        return "演示型开头"
    if re.search(r"\b(i|my|we|our)\b|我们|我的", text):
        return "故事型开头"
    return "直接利益开头"


def _comment_signals(
    comments_by_post: dict[str, list[dict[str, Any]]],
) -> list[dict[str, Any]]:
    """从评论中提取购买意向、使用疑问和反对意见。"""

    categories = {
        "purchase_intent": {
            "label": "购买与价格询问",
            "patterns": (
                "where to buy",
                "where can",
                "link",
                "price",
                "how much",
                "buy",
                "shop",
                "哪里买",
                "链接",
                "价格",
                "多少钱",
            ),
        },
        "usage_question": {
            "label": "使用方式疑问",
            "patterns": (
                "how",
                "does",
                "can it",
                "can this",
                "work on",
                "怎么",
                "能否",
                "可以",
            ),
        },
        "objection": {
            "label": "价格或可信度顾虑",
            "patterns": (
                "expensive",
                "too much",
                "scam",
                "fake",
                "doesn't work",
                "太贵",
                "骗人",
                "不好用",
            ),
        },
    }
    all_comments = [
        comment
        for comments in comments_by_post.values()
        for comment in comments
    ]
    result: list[dict[str, Any]] = []
    for key, definition in categories.items():
        matched = [
            comment
            for comment in all_comments
            if any(
                pattern in comment["message"].casefold()
                for pattern in definition["patterns"]
            )
        ]
        if not matched:
            continue
        result.append(
            {
                "key": key,
                "label": definition["label"],
                "count": len(matched),
                "examples": [
                    comment["message"][:180]
                    for comment in matched[:3]
                ],
            }
        )
    return result


def _empty_report(
    *,
    keyword: str,
    market: str,
    language: str,
    window_start: date,
    window_end: date,
    observed_at: datetime,
) -> dict[str, Any]:
    """无公开样本时只陈述缺口，不生成胜出方向。"""

    return {
        "status": "insufficient_data",
        "provider": PROVIDER_NAME,
        "platform": SUPPORTED_PLATFORM,
        "keyword": keyword,
        "market": market,
        "language": language,
        "window": {
            "start": window_start.isoformat(),
            "end": window_end.isoformat(),
        },
        "observed_at": observed_at.isoformat(),
        "summary": {
            "sample_size": 0,
            "comments_sampled": 0,
            "top_format": None,
            "top_format_median_engagement": None,
            "top_hook": None,
        },
        "format_breakdown": {},
        "observed_patterns": [],
        "comment_signals": [],
        "top_terms": [],
        "recommended_video_brief": None,
        "evidence_posts": [],
        "data_quality": {
            "provider": PROVIDER_NAME,
            "sample_size": 0,
            "completeness": "insufficient_data",
            "limitations": [
                "时间窗口内没有可用的 Facebook 公开帖子",
                "不能据此判断需求、销量、广告转化或投放回报",
            ],
        },
    }


def build_creative_trend_report(
    *,
    keyword: str,
    market: str,
    language: str,
    window_start: date,
    window_end: date,
    posts: list[dict[str, Any]],
    comments_by_post: dict[str, list[dict[str, Any]]],
    observed_at: datetime | None = None,
) -> dict[str, Any]:
    """从已采集样本确定性提炼创意趋势，结果可复算。"""

    observed = observed_at or datetime.now(timezone.utc)
    normalized_posts = [
        normalized
        for raw in posts
        if (normalized := _normalize_post(raw)) is not None
    ]
    normalized_comments = {
        post_id: [
            normalized
            for raw in rows
            if (normalized := _normalize_comment(raw)) is not None
        ]
        for post_id, rows in comments_by_post.items()
    }
    if not normalized_posts:
        return _empty_report(
            keyword=keyword,
            market=market,
            language=language,
            window_start=window_start,
            window_end=window_end,
            observed_at=observed,
        )

    grouped: dict[str, list[dict[str, Any]]] = {}
    for post in normalized_posts:
        grouped.setdefault(post["media_type"], []).append(post)
    format_breakdown: dict[str, dict[str, Any]] = {}
    for media_type, rows in grouped.items():
        values = [row["engagement_score"] for row in rows]
        top_post = max(rows, key=lambda item: item["engagement_score"])
        format_breakdown[media_type] = {
            "sample_size": len(rows),
            "median_engagement": _median(values),
            "median_reactions": _median(
                [row["reactions_count"] or 0 for row in rows]
            ),
            "comments_total": sum(row["comments_count"] for row in rows),
            "top_post_id": top_post["post_id"],
        }
    ranked_formats = sorted(
        format_breakdown.items(),
        key=lambda item: (
            item[1]["sample_size"] >= 2,
            item[1]["median_engagement"] or 0,
            item[1]["sample_size"],
        ),
        reverse=True,
    )
    top_format, top_format_metrics = ranked_formats[0]

    observed_patterns: list[dict[str, Any]] = []
    if top_format_metrics["sample_size"] >= 2:
        observed_patterns.append(
            {
                "key": "format",
                "label": f"{_format_label(top_format)}样本互动更高",
                "description": (
                    f"{top_format_metrics['sample_size']} 条{_format_label(top_format)}"
                    f"帖子的互动评分中位数为 "
                    f"{top_format_metrics['median_engagement']}"
                ),
                "support_count": top_format_metrics["sample_size"],
                "evidence_post_ids": [
                    row["post_id"] for row in grouped[top_format][:3]
                ],
            }
        )

    hook_groups: dict[str, list[dict[str, Any]]] = {}
    for post in normalized_posts:
        hook_groups.setdefault(_hook_pattern(post["message"]), []).append(post)
    hook_ranking = sorted(
        (
            (
                label,
                rows,
                _median([row["engagement_score"] for row in rows]),
            )
            for label, rows in hook_groups.items()
        ),
        key=lambda item: (
            item[2] or 0,
            len(item[1]) >= 2,
            len(item[1]),
        ),
        reverse=True,
    )
    top_hook = hook_ranking[0][0]
    for index, (label, rows, median_engagement) in enumerate(hook_ranking[:3]):
        # 首位钩子是当前样本的最高信号；只有单条证据时仍展示，
        # 由 data_quality 的 limited 状态提示不能据此做确定性结论。
        if index > 0 and len(rows) < 2:
            continue
        observed_patterns.append(
            {
                "key": f"hook:{label}",
                "label": label,
                "description": (
                    f"{len(rows)} 条样本采用该开头，互动评分中位数为 "
                    f"{median_engagement}"
                ),
                "support_count": len(rows),
                "evidence_post_ids": [
                    row["post_id"] for row in rows[:3]
                ],
            }
        )

    reaction_totals: dict[str, int] = {}
    for post in normalized_posts:
        for reaction, count in post["reactions"].items():
            reaction_totals[reaction] = reaction_totals.get(reaction, 0) + count
    if reaction_totals:
        reaction, count = max(
            reaction_totals.items(),
            key=lambda item: item[1],
        )
        observed_patterns.append(
            {
                "key": "reaction",
                "label": f"公开反应集中在 {reaction}",
                "description": f"样本中 {reaction} 反应累计 {count} 次",
                "support_count": len(normalized_posts),
                "evidence_post_ids": [
                    row["post_id"]
                    for row in normalized_posts
                    if reaction in row["reactions"]
                ][:3],
            }
        )

    comment_signals = _comment_signals(normalized_comments)
    comments_sampled = sum(
        len(rows) for rows in normalized_comments.values()
    )
    top_terms = _top_terms(normalized_posts)
    recommended_brief = {
        "format": top_format,
        "hook_pattern": top_hook,
        "opening_instruction": _opening_instruction(top_hook),
        "visual_sequence": (
            [
                "首帧直接展示商品和结果差异",
                "第二镜头演示一个可验证的使用步骤",
                "结尾保留商品、卖点与明确 CTA",
            ]
            if top_format == "video"
            else [
                "首屏先展示商品主体",
                "第二屏突出一个可验证卖点",
                "结尾保留清晰 CTA",
            ]
        ),
        "copy_signals": [
            item["label"] for item in top_terms[:5]
        ],
        "comment_follow_up": [
            item["label"] for item in comment_signals
        ],
        "guardrails": [
            "只使用商品真实外观、材质、Logo 和包装文字",
            "不虚构价格、折扣、认证、效果或用户证言",
            "公开互动不是投放曝光、转化率或 ROAS",
        ],
    }

    evidence_posts = sorted(
        normalized_posts,
        key=lambda item: (
            item["engagement_score"],
            item["timestamp"] or 0,
        ),
        reverse=True,
    )[:8]
    for post in evidence_posts:
        post["comments"] = normalized_comments.get(post["post_id"], [])[:5]
        post["hook_pattern"] = _hook_pattern(post["message"])

    sample_size = len(normalized_posts)
    engagement_samples = sum(
        1
        for post in normalized_posts
        if post["reactions_count"] is not None
        or post["comments_count"]
        or post["reshare_count"]
    )
    return {
        "status": "completed",
        "provider": PROVIDER_NAME,
        "platform": SUPPORTED_PLATFORM,
        "keyword": keyword,
        "market": market,
        "language": language,
        "window": {
            "start": window_start.isoformat(),
            "end": window_end.isoformat(),
        },
        "observed_at": observed.isoformat(),
        "summary": {
            "sample_size": sample_size,
            "comments_sampled": comments_sampled,
            "top_format": top_format,
            "top_format_median_engagement": top_format_metrics[
                "median_engagement"
            ],
            "top_hook": top_hook,
        },
        "format_breakdown": format_breakdown,
        "observed_patterns": observed_patterns,
        "comment_signals": comment_signals,
        "top_terms": top_terms,
        "recommended_video_brief": recommended_brief,
        "evidence_posts": evidence_posts,
        "data_quality": {
            "provider": PROVIDER_NAME,
            "sample_size": sample_size,
            "video_sample_size": len(grouped.get("video", [])),
            "comments_sampled": comments_sampled,
            "engagement_coverage_pct": round(
                engagement_samples / sample_size * 100,
                1,
            ),
            "completeness": (
                "adequate"
                if sample_size >= 5 and len(grouped) >= 2
                else "limited"
            ),
            "engagement_score_formula": (
                "reactions_count + comments_count + 2 * reshare_count"
            ),
            "limitations": [
                "仅包含 JustOneAPI 可读取的 Facebook 公开内容",
                "互动计数不代表触达、曝光、转化率、销售额或 ROAS",
                "评论只抽取互动较高帖子的有限样本",
                "搜索关键词和目标市场会影响样本偏差",
            ],
        },
    }


def _format_label(media_type: str) -> str:
    return {
        "video": "视频",
        "image": "图片",
        "text": "纯文本",
    }.get(media_type, media_type)


def _opening_instruction(hook_pattern: str) -> str:
    return {
        "问题型开头": "首秒先呈现目标用户正在遇到的问题，再露出商品",
        "演示型开头": "首秒直接演示一个真实可验证的使用步骤",
        "故事型开头": "首秒用第一人称场景带入，但不得伪装真实用户证言",
        "直接利益开头": "首秒直接展示商品带来的可见变化",
    }.get(hook_pattern, "首秒直接展示商品和一个可验证卖点")


class JustOneFacebookCreativeProvider:
    """JustOneAPI Facebook 公开内容 Provider。"""

    def __init__(
        self,
        *,
        token: str,
        base_url: str = "https://api.justoneapi.com",
        transport: httpx.AsyncBaseTransport | None = None,
        timeout: float = 120,
    ):
        self.token = str(token or "").strip()
        self.base_url = base_url.rstrip("/")
        self._transport = transport
        self._timeout = timeout

    def ensure_configured(self) -> None:
        """在发请求前校验 Token，避免无意义网络调用。"""

        if not self.token:
            raise CreativeTrendNotConfigured(
                "Facebook 创意趋势数据源未配置，请在管理员服务商设置中填写 "
                "JustOneAPI Token"
            )

    async def _request(
        self,
        path: str,
        *,
        params: dict[str, Any],
    ) -> dict[str, Any]:
        self.ensure_configured()
        try:
            async with httpx.AsyncClient(
                transport=self._transport,
                timeout=self._timeout,
            ) as client:
                response = await client.get(
                    f"{self.base_url}{path}",
                    params={"token": self.token, **params},
                )
        except httpx.TimeoutException as exc:
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 接口响应超时，请稍后重试",
                retryable=True,
            ) from exc
        except httpx.HTTPError as exc:
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 接口暂时不可用",
                retryable=True,
            ) from exc

        if response.status_code in {401, 403}:
            raise CreativeTrendAuthorizationError(
                "JustOneAPI Token 无效或没有 Facebook 接口权限"
            )
        if response.status_code == 429:
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 调用过于频繁，请稍后重试",
                retryable=True,
            )
        if response.status_code >= 400:
            raise CreativeTrendRequestError(
                f"JustOneAPI Facebook 请求失败（HTTP {response.status_code}）"
            )
        try:
            body = response.json()
        except ValueError as exc:
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 返回了无法解析的响应"
            ) from exc
        if not isinstance(body, dict):
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 响应格式不正确"
            )
        code = _integer(body.get("code"))
        if code == 0:
            return body
        if code in {100, 600}:
            raise CreativeTrendAuthorizationError(
                "JustOneAPI Token 无效、未激活或没有 Facebook 接口权限",
                code=code,
            )
        if code in {302}:
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 调用过于频繁，请稍后重试",
                code=code,
                retryable=True,
            )
        if code == 303:
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 每日额度已耗尽",
                code=code,
            )
        if code == 301:
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 本次采集失败，可稍后重试",
                code=code,
                retryable=True,
            )
        if code == 601:
            raise CreativeTrendRequestError(
                "JustOneAPI 账户余额不足，无法读取 Facebook 数据",
                code=code,
            )
        if code == 602:
            raise CreativeTrendRequestError(
                "JustOneAPI 当前 Token 预算已用完",
                code=code,
            )
        if code == 400:
            raise CreativeTrendRequestError(
                "JustOneAPI Facebook 请求参数无效",
                code=code,
            )
        raise CreativeTrendRequestError(
            f"JustOneAPI Facebook 返回业务错误 {code or 'unknown'}",
            code=code,
        )

    async def search_posts(
        self,
        keyword: str,
        *,
        start_date: date,
        end_date: date,
        limit: int,
    ) -> list[dict[str, Any]]:
        """按游标搜索帖子，并在本地执行严格时间窗口过滤。"""

        normalized_keyword = _clean_text(keyword, 160)
        if len(normalized_keyword) < 2:
            raise CreativeTrendRequestError("Facebook 搜索关键词不能为空")
        max_items = max(1, min(int(limit), MAX_POSTS))
        results: list[dict[str, Any]] = []
        seen: set[str] = set()
        cursor = ""
        for _ in range(3):
            params: dict[str, Any] = {
                "keyword": normalized_keyword,
                "startDate": start_date.isoformat(),
                "endDate": end_date.isoformat(),
            }
            if cursor:
                params["cursor"] = cursor
            body = await self._request(
                "/api/facebook/search-post/v1",
                params=params,
            )
            data = body.get("data")
            if not isinstance(data, dict):
                break
            rows = data.get("results")
            if not isinstance(rows, list):
                rows = []
            for raw in rows:
                normalized = _normalize_post(raw)
                if normalized is None or normalized["post_id"] in seen:
                    continue
                timestamp = normalized["timestamp"]
                if timestamp is None:
                    continue
                published = datetime.fromtimestamp(
                    timestamp,
                    tz=timezone.utc,
                ).date()
                if not (start_date <= published <= end_date):
                    continue
                seen.add(normalized["post_id"])
                results.append(normalized)
                if len(results) >= max_items:
                    return results
            next_cursor = str(data.get("cursor") or "").strip()
            if not next_cursor or next_cursor == cursor or not rows:
                break
            cursor = next_cursor
        return results

    async def get_comments(
        self,
        post_id: str,
        *,
        limit: int,
    ) -> list[dict[str, Any]]:
        """读取单帖评论，单次最多读取一个游标页。"""

        body = await self._request(
            "/api/facebook/get-post-comments/v1",
            params={"postId": str(post_id)},
        )
        data = body.get("data")
        if not isinstance(data, dict):
            return []
        rows = data.get("results")
        if not isinstance(rows, list):
            return []
        normalized: list[dict[str, Any]] = []
        for raw in rows:
            comment = _normalize_comment(raw)
            if comment is None:
                continue
            normalized.append(comment)
            if len(normalized) >= max(1, min(int(limit), MAX_COMMENTS_PER_POST)):
                break
        return normalized

    async def analyze(
        self,
        *,
        keyword: str,
        market: str,
        language: str,
        window_days: int = 14,
        max_posts: int = 20,
        comment_post_limit: int = MAX_COMMENT_POSTS,
        comments_per_post: int = 10,
    ) -> dict[str, Any]:
        """搜索帖子、补证评论并返回可持久化的趋势报告。"""

        self.ensure_configured()
        now = datetime.now(timezone.utc)
        end_date = now.date()
        start_date = end_date - timedelta(
            days=max(1, min(int(window_days), MAX_WINDOW_DAYS)) - 1
        )
        posts = await self.search_posts(
            keyword,
            start_date=start_date,
            end_date=end_date,
            limit=max_posts,
        )
        comment_requested = int(comments_per_post) > 0
        candidate_posts = (
            sorted(
                (
                    post
                    for post in posts
                    if post["comments_count"] > 0
                ),
                key=lambda item: item["engagement_score"],
                reverse=True,
            )[: max(0, min(int(comment_post_limit), MAX_COMMENT_POSTS))]
            if comment_requested
            else []
        )
        comments_by_post: dict[str, list[dict[str, Any]]] = {}
        semaphore = asyncio.Semaphore(3)

        async def load_comments(post_id: str) -> None:
            async with semaphore:
                comments_by_post[post_id] = await self.get_comments(
                    post_id,
                    limit=comments_per_post,
                )

        await asyncio.gather(
            *(load_comments(post["post_id"]) for post in candidate_posts)
        )
        return build_creative_trend_report(
            keyword=_clean_text(keyword, 160),
            market=str(market or "US").upper(),
            language=str(language or "en"),
            window_start=start_date,
            window_end=end_date,
            posts=posts,
            comments_by_post=comments_by_post,
            observed_at=now,
        )


def build_runtime_creative_trend_service(
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> JustOneFacebookCreativeProvider:
    """从管理员服务商配置构建生产实例。"""

    from app.services import provider_config

    token = provider_config.get("justone", "token")
    if not token:
        raise CreativeTrendNotConfigured(
            "Facebook 创意趋势数据源未配置，请在管理员服务商设置中填写 "
            "JustOneAPI Token"
        )
    return JustOneFacebookCreativeProvider(
        token=token,
        transport=transport,
    )


async def persist_creative_trend_analysis(
    db: AsyncSession,
    *,
    user_id: UUID | None,
    workspace_id: UUID | None,
    campaign_id: UUID,
    keyword: str,
    market: str,
    language: str,
    result: dict[str, Any],
    request_params: dict[str, Any],
):
    """把一次分析原子落为活动快照，供 API 和 Agent 共用。"""

    from app.models.marketing_creative_trend import (
        MarketingCreativeTrendAnalysis,
    )

    window = result.get("window")
    if not isinstance(window, dict):
        raise ValueError("创意趋势响应缺少有效时间窗口")
    try:
        window_start = date.fromisoformat(str(window.get("start") or ""))
        window_end = date.fromisoformat(str(window.get("end") or ""))
    except ValueError as exc:
        raise ValueError("创意趋势响应缺少有效时间窗口") from exc
    summary = result.get("summary")
    summary = summary if isinstance(summary, dict) else {}
    analysis = MarketingCreativeTrendAnalysis(
        user_id=user_id,
        workspace_id=workspace_id,
        campaign_id=campaign_id,
        keyword=keyword,
        market=str(market or "US").upper(),
        language=str(language or "en"),
        platform="facebook",
        window_start=window_start,
        window_end=window_end,
        status=str(result.get("status") or "completed"),
        source_provider=str(
            result.get("provider") or PROVIDER_NAME
        ),
        source_count=int(summary.get("sample_size") or 0),
        request_json=json.dumps(request_params, ensure_ascii=False),
        result_json=json.dumps(result, ensure_ascii=False),
    )
    db.add(analysis)
    await db.flush()
    await db.refresh(analysis)
    return analysis
