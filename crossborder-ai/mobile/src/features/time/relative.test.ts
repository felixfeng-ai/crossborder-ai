import { describe, expect, it } from "vitest";

import { clockOf, dateTimeText } from "./relative";

describe("relative time formatting", () => {
  it("任务截止时间输出确定性中文格式，不依赖设备 locale", () => {
    const value = new Date(2026, 11, 25, 13, 42, 0).toISOString();
    expect(dateTimeText(value)).toBe(
      `${new Date().getFullYear() === 2026 ? "" : "2026年"}12月25日 13:42`,
    );
    expect(clockOf(value)).toBe("13:42");
  });

  it("空值和非法日期返回 null", () => {
    expect(dateTimeText(null)).toBeNull();
    expect(dateTimeText("not-a-date")).toBeNull();
    expect(clockOf(undefined)).toBeNull();
  });
});
