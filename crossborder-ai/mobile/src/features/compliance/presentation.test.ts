import { describe, expect, it } from "vitest";

import {
  complianceSeverityLabel,
  complianceSourceLabel,
  complianceStatusLabel,
  complianceSubjectLabel,
} from "./presentation";

describe("移动端合规展示", () => {
  it("把内部状态映射为用户可以理解的短句", () => {
    expect(complianceStatusLabel("pass")).toBe("已通过");
    expect(complianceStatusLabel("needs_review")).toBe("待复核");
    expect(complianceStatusLabel("blocked")).toBe("已阻断");
    expect(complianceSubjectLabel("listing")).toBe("Listing");
    expect(complianceSubjectLabel("marketing_copy")).toBe("营销文案");
    expect(complianceSubjectLabel("manual_text")).toBe("直接输入");
  });

  it("风险等级和来源文案保持简洁一致", () => {
    expect(complianceSeverityLabel("medium")).toBe("中");
    expect(complianceSourceLabel("ip_risk")).toBe("IP 初筛");
    expect(complianceSourceLabel("manual_text")).toBe("直接输入");
    expect(complianceSourceLabel("unknown")).toBe("合规规则");
  });
});
