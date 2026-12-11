import { describe, expect, it } from "vitest";

import { describeVoiceFailure } from "./voice-errors";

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
});
