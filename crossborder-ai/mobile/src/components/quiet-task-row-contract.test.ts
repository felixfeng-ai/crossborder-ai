// Vitest 运行在 Node 中，移动端不额外携带 Node 类型依赖。
// @ts-expect-error Node built-in is available in the test runtime only.
import fs from "node:fs";
// @ts-expect-error Node built-in is available in the test runtime only.
import path from "node:path";

import { describe, expect, it } from "vitest";

function readSource(relativePath: string) {
  return fs.readFileSync(path.resolve(process.cwd(), relativePath), "utf8");
}

describe("首页静默任务缩略图渲染契约", () => {
  it("Preview 缩略图使用内嵌 data URI，生产相对路径回退到 API 地址", () => {
    const source = readSource("src/components/QuietTaskRow.tsx");
    const previewData = readSource(
      "src/features/commerce/preview-thumbnail-data.ts",
    );

    expect(source).toContain("PREVIEW_THUMBNAIL_DATA_URIS");
    expect(source).toContain("function thumbnailSource(uri: string)");
    expect(source).toContain("API_BASE_URL");
    expect(source).toContain("source={thumbnailSource(uri)}");
    expect(source).toContain("visibleDetail");
    expect(previewData).toContain('"/preview/thumbs/earbuds.jpg"');
    expect(previewData).toContain('"/preview/thumbs/bottle.jpg"');
    expect(previewData).toContain('"/preview/thumbs/plant.jpg"');
    expect(previewData).toContain("data:image/jpeg;base64,");
  });
});
