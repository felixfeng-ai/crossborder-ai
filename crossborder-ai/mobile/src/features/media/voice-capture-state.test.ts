import { describe, expect, it } from "vitest";

import {
  initialVoiceCaptureState,
  reduceVoiceCapture,
} from "./voice-capture-state";

describe("voice capture state", () => {
  it("只有在录音器真正启动后才进入 recording", () => {
    const starting = reduceVoiceCapture(initialVoiceCaptureState, {
      type: "start_requested",
      sessionId: "session-1",
    });
    expect(starting.phase).toBe("starting");

    const recording = reduceVoiceCapture(starting, {
      type: "recording_started",
      sessionId: "session-1",
    });
    expect(recording).toMatchObject({
      phase: "recording",
      sessionId: "session-1",
    });
  });

  it("准备期间松手会取消启动并忽略迟到的录音启动事件", () => {
    const starting = reduceVoiceCapture(initialVoiceCaptureState, {
      type: "start_requested",
      sessionId: "session-1",
    });
    const released = reduceVoiceCapture(starting, {
      type: "stop_requested",
      sessionId: "session-1",
    });
    expect(released.phase).toBe("idle");

    const lateStarted = reduceVoiceCapture(released, {
      type: "recording_started",
      sessionId: "session-1",
    });
    expect(lateStarted.phase).toBe("idle");
    expect(lateStarted.sessionId).toBeNull();
  });

  it("正在录音时松手进入 stopping，取消立即回到 idle", () => {
    const starting = reduceVoiceCapture(initialVoiceCaptureState, {
      type: "start_requested",
      sessionId: "session-2",
    });
    const recording = reduceVoiceCapture(starting, {
      type: "recording_started",
      sessionId: "session-2",
    });
    expect(
      reduceVoiceCapture(recording, {
        type: "stop_requested",
        sessionId: "session-2",
      }).phase,
    ).toBe("stopping");
    expect(
      reduceVoiceCapture(recording, { type: "cancel_requested" }),
    ).toEqual(initialVoiceCaptureState);
  });

  it("停止阶段重复松手保持幂等，停止完成后回到 idle", () => {
    const recording = {
      phase: "recording" as const,
      sessionId: "session-3",
    };
    const stopping = reduceVoiceCapture(recording, {
      type: "stop_requested",
      sessionId: "session-3",
    });
    expect(stopping.phase).toBe("stopping");
    expect(
      reduceVoiceCapture(stopping, {
        type: "stop_requested",
        sessionId: "session-3",
      }),
    ).toEqual(stopping);
    expect(
      reduceVoiceCapture(stopping, {
        type: "recording_stopped",
        sessionId: "session-3",
      }),
    ).toEqual(initialVoiceCaptureState);
  });

  it("旧会话的迟到事件不会覆盖当前录音状态", () => {
    const recording = {
      phase: "recording" as const,
      sessionId: "session-current",
    };
    expect(
      reduceVoiceCapture(recording, {
        type: "stop_requested",
        sessionId: "session-old",
      }),
    ).toEqual(recording);
    expect(
      reduceVoiceCapture(recording, {
        type: "recording_stopped",
        sessionId: "session-old",
      }),
    ).toEqual(recording);
    expect(
      reduceVoiceCapture(recording, {
        type: "recording_started",
        sessionId: "session-old",
      }),
    ).toEqual(recording);
  });
});
