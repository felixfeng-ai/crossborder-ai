import { describe, expect, it } from "vitest";

import { resolvePushPermissionStatus } from "./push-permission";

describe("推送权限状态", () => {
  it("Android 首次 denied 且可继续询问时视为尚未申请", () => {
    expect(resolvePushPermissionStatus("denied", true, false)).toBe(
      "undetermined",
    );
  });

  it("用户明确拒绝后保持 denied 并引导系统设置", () => {
    expect(resolvePushPermissionStatus("denied", true, true)).toBe(
      "denied",
    );
    expect(resolvePushPermissionStatus("denied", false, true)).toBe(
      "denied",
    );
  });

  it("已授权和系统不支持状态保持独立", () => {
    expect(resolvePushPermissionStatus("granted", false, true)).toBe(
      "granted",
    );
    expect(resolvePushPermissionStatus("unavailable", false, false)).toBe(
      "unavailable",
    );
  });
});
