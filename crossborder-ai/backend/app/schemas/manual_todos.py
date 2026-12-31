"""用户手动待办的接口契约。"""

from datetime import date, datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


ManualTodoPriority = Literal["normal", "attention", "urgent"]
ManualTodoScope = Literal["today", "upcoming", "unscheduled", "all"]


class ManualTodoAnalysisResponse(BaseModel):
    """AI 对一条手动待办给出的只读建议，不直接触发外部动作。"""

    status: str = "not_requested"
    provider: str | None = None
    summary: str | None = None
    category: str | None = None
    suggested_priority: ManualTodoPriority | None = None
    related_product_id: str | None = None
    related_product_title: str | None = None
    related_campaign_id: str | None = None
    related_campaign_title: str | None = None
    checklist: list[str] = Field(default_factory=list)
    suggested_agent_prompt: str | None = None
    confidence: float | None = Field(default=None, ge=0, le=1)
    analyzed_at: datetime | None = None
    error: str | None = None


class ManualTodoSummary(BaseModel):
    """手动待办在今日工作、未来列表和详情接口中的统一形态。"""

    id: UUID
    work_item_id: UUID
    title: str
    notes: str | None = None
    status: str
    priority: ManualTodoPriority
    current_step: str
    due_at: datetime | None = None
    due_date: str | None = None
    due_time: str | None = None
    due_precision: Literal["date", "datetime"] | None = None
    timezone: str
    is_overdue: bool = False
    completed_at: datetime | None = None
    version: int
    analysis: ManualTodoAnalysisResponse = Field(
        default_factory=ManualTodoAnalysisResponse
    )
    created_at: datetime
    updated_at: datetime


class ManualTodoListResponse(BaseModel):
    """手动待办列表及数量摘要。"""

    business_date: str
    timezone: str
    scope: ManualTodoScope
    manual_count: int
    overdue_count: int
    upcoming_count: int
    unscheduled_count: int
    items: list[ManualTodoSummary]


class ManualTodoCreateRequest(BaseModel):
    """创建未来待办，日期按工作区时区解释。"""

    title: str = Field(min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)
    due_date: date | None = None
    due_time: str | None = Field(
        default=None,
        pattern=r"^\d{2}:\d{2}$",
        description="工作区本地时间，格式 HH:MM",
    )
    priority: ManualTodoPriority = "normal"
    product_id: UUID | None = None
    campaign_id: UUID | None = None

    @field_validator("title")
    @classmethod
    def normalize_title(cls, value: str) -> str:
        return " ".join(value.split()).strip()

    @field_validator("notes")
    @classmethod
    def normalize_notes(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class ManualTodoUpdateRequest(BaseModel):
    """局部修改手动待办，expected_version 用于防止多人互相覆盖。"""

    title: str | None = Field(default=None, min_length=1, max_length=120)
    notes: str | None = Field(default=None, max_length=2000)
    due_date: date | None = None
    due_time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    priority: ManualTodoPriority | None = None
    product_id: UUID | None = None
    campaign_id: UUID | None = None
    expected_version: int = Field(ge=1)

    @field_validator("title")
    @classmethod
    def normalize_title(cls, value: str | None) -> str | None:
        return " ".join(value.split()).strip() if value is not None else None

    @field_validator("notes")
    @classmethod
    def normalize_notes(cls, value: str | None) -> str | None:
        return value.strip() if value is not None else None


class ManualTodoVersionRequest(BaseModel):
    """完成、重开和取消动作只需要版本号。"""

    expected_version: int = Field(ge=1)


class ManualTodoRescheduleRequest(BaseModel):
    """延期到新的工作区本地日期。"""

    due_date: date
    due_time: str | None = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    reason: str | None = Field(default=None, max_length=200)
    expected_version: int = Field(ge=1)
