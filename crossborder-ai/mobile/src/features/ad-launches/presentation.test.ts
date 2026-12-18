import { describe, expect, it } from "vitest";

import {
  adChannelLabel,
  adLaunchStatusLabel,
  canPauseAdLaunch,
} from "./presentation";

describe("投放状态移动展示", () => {
  it("区分草稿、暂停、投放中和失败状态", () => {
    expect(adLaunchStatusLabel("paused_ready", "PAUSED")).toBe("暂停草稿");
    expect(adLaunchStatusLabel("active", "ENABLED")).toBe("投放中");
    expect(adLaunchStatusLabel("paused", "PAUSED")).toBe("已暂停");
    expect(adLaunchStatusLabel("activation_failed", null)).toBe("启用失败");
  });

  it("只允许 YouTube 真实投放草稿紧急暂停", () => {
    expect(adChannelLabel("youtube")).toBe("YouTube");
    expect(
      canPauseAdLaunch({
        channel: "youtube",
        status: "active",
        provider_status: "ENABLED",
      }),
    ).toBe(true);
    expect(
      canPauseAdLaunch({
        channel: "meta",
        status: "active",
        provider_status: "ENABLED",
      }),
    ).toBe(false);
  });
});
