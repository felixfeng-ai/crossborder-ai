export type VoiceCapturePhase =
  | "idle"
  | "starting"
  | "recording"
  | "stopping";

export type VoiceCaptureState = {
  phase: VoiceCapturePhase;
  sessionId: string | null;
};

export type VoiceCaptureEvent =
  | { type: "start_requested"; sessionId: string }
  | { type: "recording_started"; sessionId: string }
  | { type: "stop_requested"; sessionId: string }
  | { type: "recording_stopped"; sessionId: string }
  | { type: "cancel_requested" };

export const initialVoiceCaptureState: VoiceCaptureState = {
  phase: "idle",
  sessionId: null,
};

/**
 * 录音状态机必须拒绝迟到的异步事件，避免用户已松手后录音器又进入录音。
 */
export function reduceVoiceCapture(
  state: VoiceCaptureState,
  event: VoiceCaptureEvent,
): VoiceCaptureState {
  if (event.type === "cancel_requested") {
    return initialVoiceCaptureState;
  }
  if (event.type === "start_requested") {
    if (state.phase !== "idle") return state;
    return { phase: "starting", sessionId: event.sessionId };
  }
  if (
    state.sessionId === null ||
    event.sessionId !== state.sessionId
  ) {
    return state;
  }
  if (event.type === "recording_started") {
    if (state.phase !== "starting") return state;
    return { phase: "recording", sessionId: state.sessionId };
  }
  if (event.type === "stop_requested") {
    if (state.phase === "starting") {
      return initialVoiceCaptureState;
    }
    if (state.phase === "recording") {
      return { phase: "stopping", sessionId: state.sessionId };
    }
    return state;
  }
  if (event.type === "recording_stopped") {
    return initialVoiceCaptureState;
  }
  return state;
}
