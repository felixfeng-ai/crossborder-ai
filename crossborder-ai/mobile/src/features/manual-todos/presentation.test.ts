import { describe, expect, it } from "vitest";

import {
  manualTodoCategoryLabel,
  manualTodoDueLabel,
  manualTodoPriorityLabel,
} from "./presentation";

describe("manual todo mobile presentation", () => {
  it("展示中文优先级与分类", () => {
    expect(manualTodoPriorityLabel("urgent")).toBe("紧急");
    expect(manualTodoCategoryLabel("supplier")).toBe("供应商与打样");
  });

  it("按工作区日期判断今天和逾期", () => {
    const now = new Date("2026-12-31T08:00:00.000Z");
    const base = {
      status: "waiting_user",
      is_overdue: false,
      due_time: null,
      due_precision: "date" as const,
      timezone: "Asia/Shanghai",
    };
    expect(
      manualTodoDueLabel({ ...base, due_date: "2026-12-31" }, now),
    ).toBe("今天");
    expect(
      manualTodoDueLabel(
        { ...base, due_date: "2026-12-30", is_overdue: true },
        now,
      ),
    ).toBe("已逾期");
  });
});
