// Vitest 只会在测试运行时使用 Node 文件系统，移动端不增加 Node 类型依赖。
// @ts-expect-error Node built-in is available in the test runtime only.
import fs from "node:fs";
// @ts-expect-error Node built-in is available in the test runtime only.
import path from "node:path";
import { describe, expect, it } from "vitest";

function readSource(relativePath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("PlanAgenda manual todo contract", () => {
  it("手动待办独立分组并提供 44pt 添加与完成入口", () => {
    const source = readSource("src/components/PlanAgenda.tsx");
    expect(source).toContain("manualTodos");
    expect(source).toContain("今天要做");
    expect(source).toContain("添加待办");
    expect(source).toContain("已逾期");
    expect(source).toContain("minHeight: 44");
    expect(source).toContain("onCompleteManualTodo");
  });
});
