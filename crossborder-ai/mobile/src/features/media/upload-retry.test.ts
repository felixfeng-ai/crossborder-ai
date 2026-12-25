import { describe, expect, it } from "vitest";

import { shouldRetryIdempotentUpload } from "./upload-retry";

describe("idempotent media upload retry", () => {
  it("网络错误和可恢复服务错误允许重试一次", () => {
    expect(shouldRetryIdempotentUpload(new TypeError("Network request failed"), 0)).toBe(true);
    expect(shouldRetryIdempotentUpload({ status: 429 }, 0)).toBe(true);
    expect(shouldRetryIdempotentUpload({ status: 502 }, 0)).toBe(true);
    expect(shouldRetryIdempotentUpload({ status: 503 }, 0)).toBe(true);
    expect(shouldRetryIdempotentUpload({ status: 504 }, 0)).toBe(true);
  });

  it("业务拒绝、权限失败和已重试过一次时不再重试", () => {
    expect(shouldRetryIdempotentUpload({ status: 400 }, 0)).toBe(false);
    expect(shouldRetryIdempotentUpload({ status: 401 }, 0)).toBe(false);
    expect(shouldRetryIdempotentUpload({ status: 409 }, 0)).toBe(false);
    expect(shouldRetryIdempotentUpload(new TypeError("Network request failed"), 1)).toBe(false);
  });

  it("服务端明确返回 retryable 时优先遵循服务端分类", () => {
    expect(
      shouldRetryIdempotentUpload({ status: 503, retryable: false }, 0),
    ).toBe(false);
    expect(
      shouldRetryIdempotentUpload({ status: 422, retryable: true }, 0),
    ).toBe(true);
  });
});
