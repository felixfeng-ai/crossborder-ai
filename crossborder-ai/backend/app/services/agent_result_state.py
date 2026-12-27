"""Agent 结果状态判断与用户可见内容净化。"""

import re
from typing import Any


INTERNAL_SEVERITY_LABELS = {
    "critical": "需立即处理",
    "error": "需立即处理",
    "warning": "需要关注",
    "info": "一般提醒",
}

_SEVERITY_PATTERN = re.compile(
    r"(?i)(?<![A-Za-z0-9_])(critical|error|warning|info)(?![A-Za-z0-9_])"
)
_UUID_PATTERN = re.compile(
    r"\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b",
    re.IGNORECASE,
)
_INTERNAL_PATH_PATTERN = re.compile(r"/app/[A-Za-z0-9_?=&./:-]+")


def result_needs_user_input(result: dict[str, Any] | None) -> bool:
    """判断 Agent 是否在等待用户补充，而不是真正完成。"""

    if not isinstance(result, dict):
        return False
    return any(
        isinstance(step, dict) and step.get("status") == "needs_input"
        for step in result.get("steps") or []
    )


def severity_user_label(value: Any) -> str:
    """把内部预警等级转换为卖家可理解的中文优先级。"""

    return INTERNAL_SEVERITY_LABELS.get(
        str(value or "info").strip().lower(),
        "一般提醒",
    )


def sanitize_user_facing_agent_text(value: Any) -> str:
    """清除模型最终回答中的内部字段、UUID 和内部路由。

    工具结果已经做了第一层净化；这里作为后端最终回答的最后一道门禁，
    防止模型违背提示词复述内部枚举、主键或页面路径。
    """

    text = str(value or "").replace("\r\n", "\n").replace("\r", "\n")
    kept_lines: list[str] = []
    hidden_line = re.compile(
        r"^(?:[-*]\s*)?(?:商品\s*ID|详情链接|操作链接|资源\s*ID)\s*[：:]",
        re.IGNORECASE,
    )
    for line in text.split("\n"):
        if hidden_line.match(line.strip()):
            continue
        kept_lines.append(line.rstrip())
    text = "\n".join(kept_lines)

    text = re.sub(
        r"无\s*(?:critical|error)\s*(?:和|与|、|及)\s*warning\s*级"
        r"(?:预警|提醒|风险)?[。.!！]?",
        "目前没有其他需要立即处理或关注的事项。",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r"无\s*(?:critical|error)\s*级(?:预警|提醒|风险)?[。.!！]?",
        "目前没有需要立即处理的事项。",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r"无\s*warning\s*级(?:预警|提醒|风险)?[。.!！]?",
        "目前没有需要关注的事项。",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r"商品\s*ID\s*[：:]\s*[0-9a-f-]{8,}",
        "该商品",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(
        r"详情链接\s*[：:]\s*/app/[^\s，。；;）)]+",
        "对应页面",
        text,
        flags=re.IGNORECASE,
    )
    text = _UUID_PATTERN.sub("", text)
    text = _INTERNAL_PATH_PATTERN.sub("对应页面", text)
    text = _SEVERITY_PATTERN.sub(
        lambda match: severity_user_label(match.group(1)),
        text,
    )
    text = re.sub(r"[ \t]+\n", "\n", text)
    text = re.sub(r"\n{3,}", "\n\n", text).strip()
    return text or "结果已整理，请查看对应页面。"
