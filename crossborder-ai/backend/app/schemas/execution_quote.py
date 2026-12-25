"""执行报价 API 请求结构。"""

from typing import Any

from pydantic import BaseModel, Field


class ExecutionQuoteCreate(BaseModel):
    """创建报价只接受公开能力标识和业务参数，不接受客户端定价。"""

    capability: str = Field(min_length=1, max_length=80)
    target_id: str = Field(default="", max_length=200)
    parameters: dict[str, Any] = Field(default_factory=dict)
    idempotency_key: str | None = Field(default=None, max_length=160)
