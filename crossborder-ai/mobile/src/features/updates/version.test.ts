import { describe, expect, it } from "vitest";

import { evaluateAppUpdate } from "./version";

describe("移动端版本策略", () => {
  it("低于最低版本时必须更新", () => {
    expect(
      evaluateAppUpdate("1.0.0", {
        minimum_version: "1.1.0",
        recommended_version: "1.2.0",
        download_url: "https://veyaship.com/download",
        force_update_below: "1.1.0",
      }),
    ).toMatchObject({
      status: "force",
      canContinue: false,
    });
  });

  it("低于推荐版本时可继续但提示更新", () => {
    expect(
      evaluateAppUpdate("1.1.0", {
        minimum_version: "1.0.0",
        recommended_version: "1.2.0",
        download_url: "https://veyaship.com/download",
        force_update_below: "1.0.0",
      }),
    ).toMatchObject({
      status: "recommended",
      canContinue: true,
    });
  });

  it("当前版本满足要求时不打扰用户", () => {
    expect(
      evaluateAppUpdate("1.2.0", {
        minimum_version: "1.0.0",
        recommended_version: "1.2.0",
        download_url: "https://veyaship.com/download",
        force_update_below: "1.0.0",
      }),
    ).toMatchObject({ status: "current", canContinue: true });
  });
});
