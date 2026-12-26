"""移动端流式语音票据响应模型。"""

from datetime import datetime

from pydantic import BaseModel


class VoiceStreamTicketResponse(BaseModel):
    ticket: str
    ws_path: str
    subprotocol: str
    expires_at: datetime
    sample_rate: int
    channels: int
    encoding: str
    chunk_ms: int
    max_duration_ms: int
