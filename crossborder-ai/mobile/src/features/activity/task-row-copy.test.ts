import { describe, expect, it } from "vitest";

import { buildQuietTaskRowCopy } from "./task-row-copy";

describe("quiet task row accessibility copy", () => {
  it("可见文本和无障碍文本都不出现重复标点", () => {
    const now = new Date(2026, 11, 25, 12, 0, 0).getTime();
    const copy = buildQuietTaskRowCopy(
      "回复草稿已写好。",
      new Date(2026, 11, 25, 8, 0, 0).toISOString(),
      now,
    );
    expect(copy.detailText).toBe("回复草稿已写好 · 4 小时前");
    expect(copy.detailText).not.toContain("。，");
    expect(copy.detailText).not.toContain("。 ·");
  });

  it("英文句号摘要同样清理", () => {
    const copy = buildQuietTaskRowCopy("Draft is ready.");
    expect(copy.detailText).toBe("Draft is ready");
  });

  it("带缩略图的行可隐藏相对时间，只保留干净摘要", () => {
    const now = new Date(2026, 11, 25, 12, 0, 0).getTime();
    const copy = buildQuietTaskRowCopy(
      "标题、卖点和 6 张图已生成。",
      new Date(2026, 11, 25, 11, 48, 0).toISOString(),
      now,
      false,
    );
    expect(copy.detailText).toBe("标题、卖点和 6 张图已生成");
    expect(copy.time).toBeNull();
  });
});
