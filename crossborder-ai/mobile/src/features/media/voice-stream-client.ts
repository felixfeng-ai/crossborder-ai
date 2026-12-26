import type { VoiceTranscriptionResponse } from "@/api/types";

export const VOICE_STREAM_SUBPROTOCOL = "veyaship.voice.v1";

export type VoiceStreamSocket = {
  readyState: number;
  bufferedAmount?: number;
  binaryType?: string;
  send(data: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  addEventListener(
    type: string,
    listener: (event: { data?: unknown }) => void,
  ): void;
};

export type VoiceStreamReady = {
  sessionId: string;
  provider: string;
  model: string;
  sampleRate: number;
  chunkMs: number;
  maxDurationMs: number;
};

type VoiceStreamClientOptions = {
  url: string;
  ticket: string;
  subprotocol?: string;
  onPartial?: (text: string, revision: number) => void;
  socketFactory?: (url: string, protocols: string[]) => VoiceStreamSocket;
  connectTimeoutMs?: number;
  finalTimeoutMs?: number;
};

export class VoiceStreamClientError extends Error {
  code: string;
  retryable: boolean;
  allowFallback: boolean;

  constructor(
    message: string,
    code = "ASR_STREAM_UNAVAILABLE",
    retryable = true,
    allowFallback = true,
  ) {
    super(message);
    this.name = "VoiceStreamClientError";
    this.code = code;
    this.retryable = retryable;
    this.allowFallback = allowFallback;
  }
}

export function shouldFallbackVoiceStream(reason: unknown) {
  if (!reason || typeof reason !== "object") return true;
  const failure = reason as {
    code?: string;
    allowFallback?: boolean;
  };
  if (typeof failure.allowFallback === "boolean") {
    return failure.allowFallback;
  }
  return !new Set([
    "NO_SPEECH",
    "AUDIO_INVALID",
    "AUDIO_TOO_LARGE",
    "CANCELLED",
  ]).has(String(failure.code ?? ""));
}

function isNoSpeechOrInvalid(code: string) {
  return new Set([
    "NO_SPEECH",
    "AUDIO_INVALID",
    "AUDIO_TOO_LARGE",
    "STREAM_FORBIDDEN",
  ]).has(code);
}

export class VoiceStreamClient {
  private socket: VoiceStreamSocket | null = null;
  private readonly options: VoiceStreamClientOptions;
  private readyResolve: ((ready: VoiceStreamReady) => void) | null = null;
  private readyReject: ((reason: Error) => void) | null = null;
  private finalResolve: ((result: VoiceTranscriptionResponse) => void) | null =
    null;
  private finalReject: ((reason: Error) => void) | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private finalTimer: ReturnType<typeof setTimeout> | null = null;
  private lastRevision = 0;
  private lastError: VoiceStreamClientError | null = null;
  private finalResult: VoiceTranscriptionResponse | null = null;
  private closed = false;

  constructor(options: VoiceStreamClientOptions) {
    this.options = options;
  }

  connect(): Promise<VoiceStreamReady> {
    return new Promise<VoiceStreamReady>((resolve, reject) => {
      this.readyResolve = resolve;
      this.readyReject = reject;
      const factory =
        this.options.socketFactory ??
        ((url: string, protocols: string[]) =>
          new WebSocket(url, protocols) as unknown as VoiceStreamSocket);
      try {
        this.socket = factory(this.options.url, [
          this.options.subprotocol ?? VOICE_STREAM_SUBPROTOCOL,
          `ticket.${this.options.ticket}`,
        ]);
        this.socket.binaryType = "arraybuffer";
      } catch {
        this.rejectReady(
          new VoiceStreamClientError(
            "无法连接语音流服务",
            "STREAM_UNAVAILABLE",
            true,
            true,
          ),
        );
        return;
      }
      this.socket.addEventListener("message", (event) => {
        void this.handleMessage(event.data);
      });
      this.socket.addEventListener("close", () => {
        this.closed = true;
        this.rejectPending(
          this.lastError ??
            new VoiceStreamClientError(
              "语音流连接已中断",
              "STREAM_UNAVAILABLE",
              true,
              true,
            ),
        );
      });
      this.socket.addEventListener("error", () => {
        this.lastError = new VoiceStreamClientError(
          "语音流连接失败",
          "STREAM_UNAVAILABLE",
          true,
          true,
        );
      });
      this.connectTimer = setTimeout(() => {
        this.rejectReady(
          new VoiceStreamClientError(
            "语音流连接超时",
            "STREAM_UNAVAILABLE",
            true,
            true,
          ),
        );
        this.closeSocket();
      }, this.options.connectTimeoutMs ?? 5000);
    });
  }

  sendAudio(chunk: ArrayBuffer) {
    if (!this.socket || this.closed || this.socket.readyState !== 1) {
      throw new VoiceStreamClientError(
        "语音流尚未连接",
        "STREAM_UNAVAILABLE",
        true,
        true,
      );
    }
    if ((this.socket.bufferedAmount ?? 0) > 1024 * 1024) {
      throw new VoiceStreamClientError(
        "语音流网络拥塞",
        "STREAM_BACKPRESSURE",
        true,
        true,
      );
    }
    try {
      this.socket.send(chunk);
    } catch {
      throw new VoiceStreamClientError(
        "语音流发送失败",
        "STREAM_UNAVAILABLE",
        true,
        true,
      );
    }
  }

  finish(): Promise<VoiceTranscriptionResponse> {
    if (this.finalResult) return Promise.resolve(this.finalResult);
    if (this.lastError) return Promise.reject(this.lastError);
    if (!this.socket || this.closed || this.socket.readyState !== 1) {
      return Promise.reject(
        new VoiceStreamClientError(
          "语音流连接已中断",
          "STREAM_UNAVAILABLE",
          true,
          true,
        ),
      );
    }
    return new Promise<VoiceTranscriptionResponse>((resolve, reject) => {
      this.finalResolve = resolve;
      this.finalReject = reject;
      try {
        this.socket?.send(JSON.stringify({ type: "audio.end" }));
      } catch {
        this.rejectFinal(
          new VoiceStreamClientError(
            "语音流发送结束帧失败",
            "STREAM_UNAVAILABLE",
            true,
            true,
          ),
        );
        return;
      }
      this.finalTimer = setTimeout(() => {
        this.rejectFinal(
          new VoiceStreamClientError(
            "语音流定稿超时",
            "STREAM_TIMEOUT",
            true,
            true,
          ),
        );
        this.closeSocket();
      }, this.options.finalTimeoutMs ?? 6000);
    });
  }

  cancel() {
    if (this.socket && !this.closed && this.socket.readyState === 1) {
      try {
        this.socket.send(JSON.stringify({ type: "audio.cancel" }));
      } catch {
        // 取消阶段连接可能已经断开，无需再抛给 UI。
      }
    }
    this.rejectPending(
      new VoiceStreamClientError(
        "已取消语音识别",
        "CANCELLED",
        false,
        false,
      ),
    );
    this.closeSocket();
  }

  private async handleMessage(data: unknown) {
    let text = "";
    if (typeof data === "string") {
      text = data;
    } else if (
      data &&
      typeof data === "object" &&
      "text" in data &&
      typeof (data as { text?: unknown }).text === "function"
    ) {
      text = await (data as { text: () => Promise<string> }).text();
    }
    if (!text) return;
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = payload.type;
    if (type === "session.ready") {
      this.clearConnectTimer();
      this.readyResolve?.({
        sessionId: String(payload.session_id ?? ""),
        provider: String(payload.provider ?? ""),
        model: String(payload.model ?? ""),
        sampleRate: Number(payload.sample_rate ?? 16000),
        chunkMs: Number(payload.chunk_ms ?? 100),
        maxDurationMs: Number(payload.max_duration_ms ?? 60000),
      });
      this.readyResolve = null;
      this.readyReject = null;
      return;
    }
    if (type === "transcript.partial") {
      const revision = Number(payload.revision ?? 0);
      const partial = String(payload.text ?? "").trim();
      if (!Number.isFinite(revision) || revision <= this.lastRevision) {
        return;
      }
      this.lastRevision = revision;
      if (partial) this.options.onPartial?.(partial, revision);
      return;
    }
    if (type === "transcript.final") {
      const result: VoiceTranscriptionResponse = {
        asset_id: String(payload.asset_id ?? ""),
        transcript: String(payload.transcript ?? "").trim(),
        language: String(payload.language ?? "zh"),
        duration_ms: Number(payload.duration_ms ?? 0),
        expires_at: String(payload.expires_at ?? ""),
        provider: String(payload.provider ?? ""),
        model: String(payload.model ?? ""),
      };
      if (!result.asset_id || !result.transcript) {
        this.rejectFinal(
          new VoiceStreamClientError(
            "语音流没有返回有效结果",
            "ASR_STREAM_UNAVAILABLE",
            true,
            true,
          ),
        );
        return;
      }
      this.finalResult = result;
      if (this.finalTimer) clearTimeout(this.finalTimer);
      this.finalResolve?.(result);
      this.finalResolve = null;
      this.finalReject = null;
      this.closeSocket();
      return;
    }
    if (type === "stream.error") {
      const code = String(payload.code ?? "ASR_STREAM_UNAVAILABLE");
      const allowFallback =
        typeof payload.allow_fallback === "boolean"
          ? payload.allow_fallback
          : payload.fallback === "batch" && !isNoSpeechOrInvalid(code);
      this.lastError = new VoiceStreamClientError(
        String(payload.message ?? "流式语音服务暂时不可用"),
        code,
        payload.retryable !== false,
        allowFallback,
      );
      this.rejectPending(this.lastError);
      this.closeSocket();
    }
  }

  private rejectPending(error: VoiceStreamClientError) {
    this.rejectReady(error);
    this.rejectFinal(error);
  }

  private rejectReady(error: VoiceStreamClientError) {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    const reject = this.readyReject;
    this.readyReject = null;
    this.readyResolve = null;
    reject?.(error);
  }

  private rejectFinal(error: VoiceStreamClientError) {
    if (this.finalTimer) clearTimeout(this.finalTimer);
    const reject = this.finalReject;
    this.finalReject = null;
    this.finalResolve = null;
    reject?.(error);
  }

  private clearConnectTimer() {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private closeSocket() {
    if (!this.socket || this.closed) return;
    this.closed = true;
    try {
      this.socket.close();
    } catch {
      // 已关闭的连接忽略重复关闭。
    }
  }
}
