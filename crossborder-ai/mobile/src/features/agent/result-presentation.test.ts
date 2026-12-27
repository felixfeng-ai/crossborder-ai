import { describe, expect, it } from "vitest";

import {
  buildAgentFollowUpText,
  parseAgentMarkdown,
  parseInlineMarkdown,
  sanitizeAgentReply,
  turnNeedsUserInput,
} from "./result-presentation";

describe("Agent result presentation", () => {
  it("把标题、编号列表和段落解析成紧凑结构", () => {
    const blocks = parseAgentMarkdown(
      "## 需要补充\n1. **商品链接**：请发 1688 链接\n2. 目标平台：Amazon\n\n你把链接发我后继续。",
    );

    expect(blocks).toEqual([
      { type: "heading", text: "需要补充" },
      { type: "ordered", index: "1", text: "**商品链接**：请发 1688 链接" },
      { type: "ordered", index: "2", text: "目标平台：Amazon" },
      { type: "paragraph", text: "你把链接发我后继续。" },
    ]);
  });

  it("把行内加粗拆成可渲染片段，不显示 Markdown 星号", () => {
    expect(parseInlineMarkdown("请补充 **1688 链接** 后继续")).toEqual([
      { text: "请补充 ", bold: false },
      { text: "1688 链接", bold: true },
      { text: " 后继续", bold: false },
    ]);
  });

  it("等待补充时保持会话可继续", () => {
    expect(
      turnNeedsUserInput("waiting_user", [
        { status: "needs_input" },
      ]),
    ).toBe(true);
    expect(turnNeedsUserInput("succeeded", [])).toBe(false);
  });

  it("补充信息会携带上一轮上下文继续同一任务", () => {
    const text = buildAgentFollowUpText({
      previousInput: "帮我上架一个新品",
      previousResult: "请补充 1688 商品链接。",
      reply: "https://detail.1688.com/offer/123.html",
    });

    expect(text).toContain("延续上一轮任务");
    expect(text).toContain("帮我上架一个新品");
    expect(text).toContain("请补充 1688 商品链接");
    expect(text).toContain("https://detail.1688.com/offer/123.html");
  });

  it("不把经营预警的英文等级、UUID 和内部路由展示给用户", () => {
    const raw = [
      "| 优先级 | 事项 | 状态 | 建议动作 |",
      "| --- | --- | --- | --- |",
      "| 🔴 error | Listing 合规阻断（Amazon） | 命中合规规则 | 修改后复检 |",
      "- 商品 ID：46e5ddf2-b7f3-4af9-9519-c2980585144b",
      "- 详情链接：/app/products/46e5ddf2-b7f3-4af9-9519-c2980585144b",
      "无 critical 和 warning 级预警。",
    ].join("\n");

    const text = sanitizeAgentReply(raw);

    expect(text).toContain("🔴 需立即处理");
    expect(text).toContain("目前没有其他需要立即处理或关注的事项。");
    expect(text).not.toMatch(/\b(?:critical|error|warning|info)\b/i);
    expect(text).not.toContain("46e5ddf2-b7f3-4af9-9519-c2980585144b");
    expect(text).not.toContain("/app/");
  });
});
