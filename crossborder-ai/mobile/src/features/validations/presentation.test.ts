import { describe, expect, it } from "vitest";

import {
  decisionLabel,
  evidenceTargetLabel,
  formatMoney,
  validationStatusLabel,
} from "./presentation";

describe("出海验证移动展示", () => {
  it("把实验状态映射为用户语言", () => {
    expect(validationStatusLabel("planned")).toBe("待启动");
    expect(validationStatusLabel("running")).toBe("验证中");
    expect(validationStatusLabel("completed")).toBe("已完成");
    expect(validationStatusLabel("stopped")).toBe("已停止");
  });

  it("把决策和目标证据映射为可执行文案", () => {
    expect(decisionLabel("continue")).toBe("建议继续");
    expect(decisionLabel("adjust")).toBe("建议调整");
    expect(decisionLabel("stop")).toBe("建议停止");
    expect(decisionLabel("insufficient_data")).toBe("证据不足");
    expect(evidenceTargetLabel("refundable_reservation")).toBe("可退款预订");
  });

  it("金额使用币种和稳定格式", () => {
    expect(formatMoney(1200, "USD")).toBe("$1,200");
    expect(formatMoney(35.5, "USD")).toBe("$35.50");
  });
});
