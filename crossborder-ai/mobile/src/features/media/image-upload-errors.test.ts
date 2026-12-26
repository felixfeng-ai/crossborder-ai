import { describe, expect, it } from "vitest";

import { describeImageUploadFailure } from "./image-upload-errors";

describe("图片上传错误提示", () => {
  it("代理层返回 413 时提示压缩图片而不是泛化网络错误", () => {
    expect(describeImageUploadFailure({ status: 413 })).toEqual({
      title: "图片文件过大",
      message: "请压缩图片后重试。",
    });
  });

  it("替换图片失败时保留原图不受影响的说明", () => {
    expect(describeImageUploadFailure(new Error("network"), "replace")).toEqual({
      title: "替换失败",
      message: "原图片没有受影响，请稍后重试。",
    });
  });

  it("登录过期时引导重新登录", () => {
    expect(describeImageUploadFailure({ status: 401 }).title).toBe(
      "登录状态已过期",
    );
  });
});
