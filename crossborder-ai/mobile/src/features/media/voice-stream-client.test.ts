import { describe, expect, it, vi } from "vitest";

import {
  VoiceStreamClient,
  VoiceStreamClientError,
  shouldFallbackVoiceStream,
  type VoiceStreamSocket,
} from "./voice-stream-client";

class FakeSocket implements VoiceStreamSocket {
  readyState = 0;
  bufferedAmount = 0;
  sent: (string | ArrayBuffer)[] = [];
  protocols: string[] = [];
  private listeners = new Map<
    string,
    ((event: { data?: unknown }) => void)[]
  >();
  closed = false;

  constructor(public url: string, protocols: string[]) {
    this.protocols = protocols;
  }

  addEventListener(
    type: string,
    listener: (event: { data?: unknown }) => void,
  ) {
    const current = this.listeners.get(type) ?? [];
    current.push(listener);
    this.listeners.set(type, current);
  }

  send(data: string | ArrayBuffer) {
    this.sent.push(data);
  }

  close() {
    this.readyState = 3;
    this.closed = true;
  }

  emit(type: string, event: { data?: unknown } = {}) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener(event);
    }
  }

  open() {
    this.readyState = 1;
    this.emit("open");
  }

  message(payload: unknown) {
    this.emit("message", { data: JSON.stringify(payload) });
  }
}

function createClient(overrides: Partial<{
  onPartial: (text: string, revision: number) => void;
  connectTimeoutMs: number;
  finalTimeoutMs: number;
}> = {}) {
  let socket: FakeSocket | null = null;
  const client = new VoiceStreamClient({
    url: "ws://api.test/ws/mobile/v1/workspaces/ws-1/audio/stream",
    ticket: "ticket-1",
    onPartial: overrides.onPartial,
    connectTimeoutMs: overrides.connectTimeoutMs,
    finalTimeoutMs: overrides.finalTimeoutMs,
    socketFactory: (url, protocols) => {
      socket = new FakeSocket(url, protocols);
      return socket;
    },
  });
  return {
    client,
    get socket() {
      if (!socket) throw new Error("socket not created");
      return socket;
    },
  };
}

describe("voice stream websocket client", () => {
  it("携带临时票据协议连接，按 revision 推送临时文本并在定稿后返回结果", async () => {
    const partials: { text: string; revision: number }[] = [];
    const handle = createClient({
      onPartial: (text, revision) => partials.push({ text, revision }),
    });
    const { client } = handle;
    const connected = client.connect();
    expect(handle.socket.protocols).toEqual([
      "veyaship.voice.v1",
      "ticket.ticket-1",
    ]);
    handle.socket.open();
    handle.socket.message({
      type: "session.ready",
      session_id: "session-1",
      sample_rate: 16000,
      encoding: "pcm_s16le",
      chunk_ms: 100,
      max_duration_ms: 60000,
    });
    await connected;

    const pcm = new Uint8Array([1, 2, 3, 4]).buffer;
    client.sendAudio(pcm);
    expect(handle.socket.sent[0]).toBe(pcm);

    handle.socket.message({
      type: "transcript.partial",
      revision: 2,
      text: "帮我看看",
    });
    handle.socket.message({
      type: "transcript.partial",
      revision: 1,
      text: "帮我",
    });
    handle.socket.message({
      type: "transcript.partial",
      revision: 2,
      text: "重复 revision",
    });
    expect(partials).toEqual([{ text: "帮我看看", revision: 2 }]);

    const finalPromise = client.finish();
    expect(handle.socket.sent.at(-1)).toBe(
      JSON.stringify({ type: "audio.end" }),
    );
    handle.socket.message({
      type: "transcript.final",
      revision: 3,
      transcript: "帮我看看今天的订单",
      asset_id: "asset-1",
      language: "zh",
      duration_ms: 1200,
      expires_at: "2026-12-25T00:00:00Z",
      provider: "doubao_stream_asr",
      model: "volc.seedasr.sauc.concurrent",
    });
    await expect(finalPromise).resolves.toMatchObject({
      asset_id: "asset-1",
      transcript: "帮我看看今天的订单",
      duration_ms: 1200,
    });
  });

  it("服务端回退错误保留可回退标记，静音错误不触发批处理", async () => {
    const handle = createClient();
    const { client } = handle;
    const connected = client.connect();
    handle.socket.open();
    handle.socket.message({
      type: "session.ready",
      session_id: "session-2",
      sample_rate: 16000,
      encoding: "pcm_s16le",
      chunk_ms: 100,
      max_duration_ms: 60000,
    });
    await connected;

    const finalPromise = client.finish();
    handle.socket.message({
      type: "stream.error",
      code: "ASR_STREAM_UNAVAILABLE",
      message: "流式服务暂时不可用",
      retryable: true,
      allow_fallback: true,
      fallback: "batch",
    });
    const error = await finalPromise.catch((reason) => reason);
    expect(error).toBeInstanceOf(VoiceStreamClientError);
    expect(error).toMatchObject({
      code: "ASR_STREAM_UNAVAILABLE",
      allowFallback: true,
      retryable: true,
    });
    expect(shouldFallbackVoiceStream(error)).toBe(true);
    expect(
      shouldFallbackVoiceStream(
        new VoiceStreamClientError(
          "没有听清",
          "NO_SPEECH",
          false,
          false,
        ),
      ),
    ).toBe(false);
  });

  it("连接超时和主动取消都会拒绝为可回退错误", async () => {
    vi.useFakeTimers();
    const { client } = createClient({ connectTimeoutMs: 50 });
    const connected = client.connect();
    const rejection = expect(connected).rejects.toMatchObject({
      code: "STREAM_UNAVAILABLE",
      allowFallback: true,
    });
    await vi.advanceTimersByTimeAsync(60);
    await rejection;
    vi.useRealTimers();

    const second = createClient();
    const ready = second.client.connect();
    second.socket.open();
    second.socket.message({
      type: "session.ready",
      session_id: "session-3",
      sample_rate: 16000,
      encoding: "pcm_s16le",
      chunk_ms: 100,
      max_duration_ms: 60000,
    });
    await ready;
    second.client.cancel();
    expect(second.socket.sent).toContain(
      JSON.stringify({ type: "audio.cancel" }),
    );
    expect(second.socket.closed).toBe(true);
  });
});
