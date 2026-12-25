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
});
