"""第二阶段真实页面验收用的本地流式 WebSocket 测试服务。"""

from __future__ import annotations

import argparse
import asyncio
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import websockets


PARTIAL_TEXT = "帮我看看"
FINAL_TEXT = "帮我看看今天的订单，有超时的先处理"
ASSET_ID = "99999999-9999-4999-8999-999999999999"
LOG: list[dict[str, Any]] = []


async def handle(websocket: Any) -> None:
    headers = websocket.request.headers
    offered_protocols = headers.get("Sec-WebSocket-Protocol", "")
    request_path = websocket.request.path
    record: dict[str, Any] = {
        "path": request_path,
        "offered_protocols": offered_protocols,
        "selected_protocol": websocket.subprotocol,
        "binary_frames": 0,
        "pcm_bytes": 0,
        "audio_end": False,
        "partial_sent": False,
        "final_sent": False,
    }
    try:
        await websocket.send(
            json.dumps(
                {
                    "type": "session.ready",
                    "session_id": "e2e-stream-session",
                    "provider": "doubao_stream_asr",
                    "model": "bigmodel",
                    "sample_rate": 16000,
                    "channels": 1,
                    "encoding": "pcm_s16le",
                    "chunk_ms": 100,
                    "max_duration_ms": 60000,
                },
                ensure_ascii=False,
            )
        )
        async for message in websocket:
            if isinstance(message, bytes):
                record["binary_frames"] += 1
                record["pcm_bytes"] += len(message)
                if record["binary_frames"] == 2 and not record["partial_sent"]:
                    record["partial_sent"] = True
                    await websocket.send(
                        json.dumps(
                            {
                                "type": "transcript.partial",
                                "revision": 1,
                                "text": PARTIAL_TEXT,
                            },
                            ensure_ascii=False,
                        )
                    )
                continue
            try:
                payload = json.loads(message)
            except json.JSONDecodeError:
                continue
            if payload.get("type") == "audio.cancel":
                break
            if payload.get("type") != "audio.end":
                continue
            record["audio_end"] = True
            duration_ms = max(
                1,
                round(record["pcm_bytes"] / (16000 * 2) * 1000),
            )
            await websocket.send(
                json.dumps(
                    {
                        "type": "transcript.final",
                        "revision": 2,
                        "transcript": FINAL_TEXT,
                        "asset_id": ASSET_ID,
                        "language": "zh",
                        "duration_ms": duration_ms,
                        "expires_at": (
                            datetime.now(timezone.utc)
                            + timedelta(hours=24)
                        ).isoformat(),
                        "provider": "doubao_stream_asr",
                        "model": "bigmodel",
                    },
                    ensure_ascii=False,
                )
            )
            record["final_sent"] = True
            break
    finally:
        LOG.append(record)
        if LOG_PATH is not None:
            LOG_PATH.write_text(
                json.dumps(LOG, ensure_ascii=False, indent=2),
                encoding="utf-8",
            )


async def main() -> None:
    global LOG_PATH
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8001)
    parser.add_argument("--log", default="")
    args = parser.parse_args()
    LOG_PATH = Path(args.log).resolve() if args.log else None
    async with websockets.serve(
        handle,
        args.host,
        args.port,
        subprotocols=["veyaship.voice.v1"],
        max_size=4 * 1024 * 1024,
    ):
        await asyncio.Future()


LOG_PATH: Path | None = None

if __name__ == "__main__":
    asyncio.run(main())
