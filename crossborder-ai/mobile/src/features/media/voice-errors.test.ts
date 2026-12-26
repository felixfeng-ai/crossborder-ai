import { describe, expect, it } from "vitest";

import {
  describeVoiceFailure,
  isVoiceFailureRetryable,
} from "./voice-errors";

describe("voice failure copy", () => {
  it("区分录音过大和请求过于频繁", () => {
    expect(describeVoiceFailure({ status: 413 })).toContain("语音过长");
    expect(describeVoiceFailure({ status: 429 })).toContain("过于频繁");
  });

  it("保留服务端未配置与一般 5xx 的不同恢复建议", () => {
    expect(
      describeVoiceFailure({
        status: 503,
        message: "语音转写服务尚未配置",
      }),
    ).toContain("管理员");
    expect(describeVoiceFailure({ status: 500 })).toContain("稍后重试");
  });

  it("优先按稳定的错误 code 返回可行动提示", () => {
    expect(
      describeVoiceFailure({ status: 422, code: "NO_SPEECH" }),
    ).toContain("没有听清");
    expect(
      describeVoiceFailure({ status: 503, code: "ASR_NOT_CONFIGURED" }),
    ).toContain("管理员");
    expect(
      describeVoiceFailure({ status: 503, code: "ASR_UNAVAILABLE" }),
    ).toContain("暂时不可用");
    expect(
      describeVoiceFailure({
        status: 503,
        code: "ASR_STREAM_UNAVAILABLE",
      }),
    ).toContain("流式语音");
    expect(
      describeVoiceFailure({ status: 0, code: "TIMEOUT" }),
    ).toContain("超时");
  });

  it("按服务端 retryable 判断错误是否可恢复", () => {
    expect(
      isVoiceFailureRetryable({
        status: 503,
        code: "ASR_UNAVAILABLE",
        retryable: true,
      }),
    ).toBe(true);
    expect(
      isVoiceFailureRetryable({
        status: 503,
        code: "ASR_NOT_CONFIGURED",
        retryable: false,
      }),
    ).toBe(false);
  });
});
