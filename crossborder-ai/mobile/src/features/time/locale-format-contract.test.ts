// Vitest 运行在 Node 中，移动端不额外携带 Node 类型依赖。
// @ts-expect-error Node built-in is available in the test runtime only.
import fs from "node:fs";
// @ts-expect-error Node built-in is available in the test runtime only.
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("移动端中文时间格式契约", () => {
  it("合规与验证页面不依赖设备 Intl 日期格式", () => {
    const files = [
      "src/app/compliance.tsx",
      "src/app/compliance/[reportId].tsx",
      "src/app/validation/[experimentId].tsx",
      "src/components/OfflineReadNotice.tsx",
    ];

    for (const file of files) {
      const source = readSource(file);
      expect(source).toContain("dateTimeText");
      expect(source).not.toContain("toLocaleDateString");
      expect(source).not.toContain("toLocaleTimeString");
      expect(source).not.toMatch(
        /toLocaleString\(["']zh-CN["'],\s*\{[^}]*(?:month|day|hour|minute)/s,
      );
    }
  });
});
