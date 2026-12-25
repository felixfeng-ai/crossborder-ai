import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-constants", () => ({
  default: {
    expoConfig: {
      extra: {
        apiUrl: "http://api.test",
        previewMode: false,
      },
    },
  },
}));

vi.mock("react-native", () => ({
  Platform: { OS: "ios" },
}));

vi.mock("expo-file-system", () => ({
  File: class {
    name = "cached-upload.jpg";
    type = "image/jpeg";

    async bytes() {
      return new Uint8Array([1, 2, 3]);
    }
  },
}));

// Mock 必须先注册，才能在模块初始化时替换 Expo 配置与平台实现。
// eslint-disable-next-line import/first
import {
  ApiError,
  createVoiceStreamTicket,
  resolveVoiceStreamUrl,
  transcribeVoiceAsset,
  uploadImageAsset,
} from "./client";

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("mobile media upload contract", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("图片上传保持 multipart，不发送 application/json", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(
        jsonResponse({
          id: "asset-1",
          name: "product",
          url: "/asset-1",
          content_type: "image/webp",
          width: 100,
          height: 100,
          file_size: 10,
          sort_order: 1,
          category: "other",
          created_at: "2026-12-11T00:00:00Z",
          updated_at: "2026-12-11T00:00:00Z",
        }, 201),
      );

    await uploadImageAsset("token", "workspace-1", {
      uri: "file:///product.jpg",
      name: "product.jpg",
      type: "image/jpeg",
    });

    const options = fetchMock.mock.calls[0]?.[1];
    const headers = new Headers(options?.headers);
    expect(headers.get("Content-Type")).toBeNull();
    expect(options?.body).toBeInstanceOf(FormData);
  });

  it("流式语音票据使用 Bearer 鉴权并生成同源 WebSocket 地址", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse({
        ticket: "stream-ticket",
        ws_path: "/ws/mobile/v1/workspaces/ws-1/audio/stream",
        subprotocol: "veyaship.voice.v1",
        expires_at: "2026-12-24T15:00:00Z",
        sample_rate: 16000,
        channels: 1,
        encoding: "pcm_s16le",
        chunk_ms: 100,
        max_duration_ms: 60000,
      }),
    );

    const ticket = await createVoiceStreamTicket(
      "access-token",
      "ws-1",
      "campaign-1",
    );
    expect(ticket.ticket).toBe("stream-ticket");
    const [url, options] = fetchMock.mock.calls[0] ?? [];
    expect(String(url)).toContain(
      "/api/mobile/v1/workspaces/ws-1/audio/stream-tickets?campaign_id=campaign-1",
    );
    expect(options?.method).toBe("POST");
    expect(
      new Headers(options?.headers).get("Authorization"),
    ).toBe("Bearer access-token");
    expect(resolveVoiceStreamUrl(ticket.ws_path)).toBe(
      "ws://api.test/ws/mobile/v1/workspaces/ws-1/audio/stream",
    );
  });

  it("语音上传遇可恢复服务错误时使用同一幂等键重试一次", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        jsonResponse({ detail: "语音识别服务暂时不可用" }, 503),
      )
      .mockResolvedValueOnce(
        jsonResponse({
          asset_id: "audio-1",
          transcript: "检查今天的订单",
          language: "zh",
          duration_ms: 1200,
          expires_at: "2026-12-12T00:00:00Z",
        }, 201),
      );

    const pending = transcribeVoiceAsset(
      "token",
      "workspace-1",
      {
        uri: "file:///voice.m4a",
        name: "voice.m4a",
        type: "audio/mp4",
        durationMs: 1200,
        file: new Blob(["fake-audio"], { type: "audio/mp4" }),
      },
      "voice-idempotency-1",
    );
    await vi.runAllTimersAsync();
    const result = await pending;

    expect(result.transcript).toBe("检查今天的订单");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    for (const [, options] of fetchMock.mock.calls) {
      expect(
        new Headers(options?.headers).get("Idempotency-Key"),
      ).toBe("voice-idempotency-1");
      expect(new Headers(options?.headers).get("Content-Type")).toBeNull();
    }
    vi.useRealTimers();
  });

  it("无清晰人声不重试，并保留服务端错误 code 与 retryable", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(
        {
          detail: {
            code: "NO_SPEECH",
            message: "没有听清，请重新录制",
            retryable: false,
          },
        },
        422,
      ),
    );

    const pending = transcribeVoiceAsset(
      "token",
      "workspace-1",
      {
        uri: "file:///voice.m4a",
        name: "voice.m4a",
        type: "audio/mp4",
        durationMs: 1200,
        file: new Blob(["fake-audio"], { type: "audio/mp4" }),
      },
      "voice-no-speech-1",
    );
    await expect(pending).rejects.toMatchObject({
      message: "没有听清，请重新录制",
      status: 422,
      code: "NO_SPEECH",
      retryable: false,
    } satisfies Partial<ApiError>);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("服务端声明不可重试的 503 不在客户端重复请求", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      jsonResponse(
        {
          detail: {
            code: "ASR_NOT_CONFIGURED",
            message: "语音转写服务尚未配置",
            retryable: false,
          },
        },
        503,
      ),
    );

    await expect(
      transcribeVoiceAsset(
        "token",
        "workspace-1",
        {
          uri: "file:///voice.m4a",
          name: "voice.m4a",
          type: "audio/mp4",
          durationMs: 1200,
          file: new Blob(["fake-audio"], { type: "audio/mp4" }),
        },
        "voice-not-configured-1",
      ),
    ).rejects.toMatchObject({
      status: 503,
      code: "ASR_NOT_CONFIGURED",
      retryable: false,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("转写超时会中止请求并返回稳定 TIMEOUT 错误", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation((_url, options) => {
        return new Promise((_resolve, reject) => {
          options?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        });
      });

    const pending = transcribeVoiceAsset(
      "token",
      "workspace-1",
      {
        uri: "file:///voice.m4a",
        name: "voice.m4a",
        type: "audio/mp4",
        durationMs: 1200,
        file: new Blob(["fake-audio"], { type: "audio/mp4" }),
      },
      "voice-timeout-1",
      { timeoutMs: 1000 },
    );
    const assertion = expect(pending).rejects.toMatchObject({
      code: "TIMEOUT",
      retryable: false,
      status: 0,
    });
    await vi.advanceTimersByTimeAsync(1000);
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
