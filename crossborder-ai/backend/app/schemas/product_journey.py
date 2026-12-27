"""商品全链路旅程与下一步动作响应契约。"""

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field


JourneyStageStatus = Literal[
    "completed",
    "current",
    "pending",
    "attention",
    "blocked",
]

JourneyActionKind = Literal["decision", "agent", "wait", "monitor"]

JourneyCapability = Literal[
    "general_agent",
    "marketing_agent",
    "content_workbench",
    "compliance",
    "image_workbench",
    "validation",
    "catalog",
    "store",
]


class JourneyStage(BaseModel):
    """单个经营阶段的可解释状态。"""

    id: str
    label: str
    status: JourneyStageStatus
    detail: str
    completed_at: datetime | None = None
    href: str | None = None


class JourneyNextAction(BaseModel):
    """可作为按钮直接执行的下一步动作。"""

    id: str
    kind: JourneyActionKind
    title: str
    reason: str
    priority: int = Field(ge=0, le=100)
    href: str
    capability: JourneyCapability
    estimated_credits: int | None = None
    blocking: bool = False
    product_id: UUID | None = None
    product_title: str | None = None
    expected_outcome: str | None = None
    risk_note: str | None = None
    decision_prompt: str | None = None


class ProductLaunchTaskSummary(BaseModel):
    """商品持久上架任务的轻量状态，供商品 360 和恢复入口展示。"""

    id: UUID
    status: str
    current_step: str
    version: int
    href: str
    updated_at: datetime


class ProductJourneyResponse(BaseModel):
    """商品 360 全链路聚合结果。"""

    product_id: UUID
    product_title: str
    completion_percent: int = Field(ge=0, le=100)
    stages: list[JourneyStage]
    missing_items: list[str]
    next_action: JourneyNextAction | None = None
    next_actions: list[JourneyNextAction] = Field(default_factory=list)
    launch_task: ProductLaunchTaskSummary | None = None
    generated_at: datetime
