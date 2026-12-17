"""跨广告渠道统一能力协议。"""

from typing import Any, Protocol


class AdChannelAdapter(Protocol):
    """广告渠道在动作运行时之外需要暴露的最小同步能力。"""

    channel: str

    async def read_status(self, *, target_id: str) -> dict[str, Any]:
        """读取广告计划在渠道侧的真实状态。"""


AD_CHANNEL_CAPABILITIES = {
    "youtube": {
        "paused_draft": True,
        "controlled_activation": True,
        "status_sync": True,
    },
    "meta": {
        "paused_draft": False,
        "controlled_activation": False,
        "status_sync": False,
    },
}
