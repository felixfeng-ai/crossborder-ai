import { describe, expect, it } from "vitest";

import { formatBusinessDate } from "./workspace-time";

describe("工作区业务日期展示", () => {
  it("按服务端业务日期渲染，不跟随设备时区漂移", () => {
    expect(formatBusinessDate("2026-12-19")).toBe("12月19日 · 周六");
    expect(formatBusinessDate("2026-01-01")).toBe("1月1日 · 周四");
  });

  it("缺失或非法日期返回同步占位文案", () => {
    expect(formatBusinessDate(null)).toBe("正在同步业务日期");
    expect(formatBusinessDate("2026-99-99")).toBe("正在同步业务日期");
  });
});
