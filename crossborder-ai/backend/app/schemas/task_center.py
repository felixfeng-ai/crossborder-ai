"""统一任务中心响应契约。"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field


TaskCenterSource = Literal[
    "agent",
    "image",
    "video",
    "marketing_video",
    "batch",
    "listing",
    "compliance",
    "publication",
    "product_launch",
]

TaskCenterStatus = Literal[
    "queued",
    "running",
    "waiting_confirmation",
    "succeeded",
    "failed",
    "cancelled",
    "blocked",
    "partial",
]


class TaskCenterItem(BaseModel):
    """跨来源归一化后的任务摘要。"""

    id: str
    source_type: TaskCenterSource
    source_id: str
    title: str
    product_id: str | None = None
    product_title: str | None = None
    status: TaskCenterStatus
    raw_status: str
    progress: int | None = None
    failure_reason: str | None = None
    retryable: bool = False
    href: str
    created_at: datetime
    updated_at: datetime


class TaskCenterResponse(BaseModel):
    """任务中心列表及状态概览。"""

    items: list[TaskCenterItem] = Field(default_factory=list)
    total: int
    page: int
    page_size: int
    summary: dict[str, int] = Field(default_factory=dict)
    partial_errors: list[str] = Field(default_factory=list)
