import { describe, expect, it } from "vitest";

import { shouldApplyJsonContentType } from "./request-body";

describe("request body content type", () => {
  it("只为 JSON 字符串自动设置 application/json", () => {
    expect(shouldApplyJsonContentType('{"instruction":"hello"}')).toBe(true);
  });

  it("FormData 和原生文件对象不能被标记为 JSON", () => {
    const form = typeof FormData === "undefined"
      ? { [Symbol.toStringTag]: "FormData" }
      : new FormData();

    expect(shouldApplyJsonContentType(form)).toBe(false);
    expect(
      shouldApplyJsonContentType({
        uri: "file:///voice.m4a",
        name: "voice.m4a",
        type: "audio/mp4",
      }),
    ).toBe(false);
  });
});
