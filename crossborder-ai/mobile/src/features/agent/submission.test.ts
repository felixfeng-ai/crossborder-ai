import { describe, expect, it } from "vitest";

import { describeAgentQuote } from "./submission";

describe("Agent 提交前报价决策", () => {
  it("余额不足时阻止提交并说明原因", () => {
    expect(
      describeAgentQuote({
        estimated_credits: 1,
        available_credits: 0,
        can_execute: false,
        blocking_reason: "积分不足，请充值后再开始处理",
      }),
    ).toEqual({
      kind: "blocked",
      title: "无法开始处理",
      message: "积分不足，请充值后再开始处理",
      confirmLabel: "知道了",
    });
  });

  it("需要积分时展示预计消耗和当前可用余额", () => {
    expect(
      describeAgentQuote({
        estimated_credits: 1,
        available_credits: 6,
        can_execute: true,
      }),
    ).toEqual({
      kind: "confirm",
      title: "确认开始处理",
      message: "本次预计消耗 1 积分，当前可用 6 积分。",
      confirmLabel: "确认并开始",
    });
  });

  it("同一报价服务判定为零积分时直接提交", () => {
    expect(
      describeAgentQuote({
        estimated_credits: 0,
        available_credits: 0,
        can_execute: true,
      }),
    ).toEqual({
      kind: "submit",
      title: "",
      message: "",
      confirmLabel: "",
    });
  });
});
