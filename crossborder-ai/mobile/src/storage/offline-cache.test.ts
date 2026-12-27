import { describe, expect, it } from "vitest";

import {
  buildOfflineCacheKey,
  readOfflineCachePayload,
  writeOfflineCachePayload,
} from "./offline-cache";

describe("App 离线读取缓存格式", () => {
  it("缓存键按工作区和资源隔离", () => {
    expect(
      buildOfflineCacheKey("workspace-1", "validations", "account-1"),
    ).toBe(
      "veyaship.cache.v2.account-1.workspace-1.validations",
    );
    expect(() => buildOfflineCacheKey(" ", "validations")).toThrow();
  });

  it("有效期内返回缓存，过期或损坏返回空", () => {
    const raw = writeOfflineCachePayload(
      { total: 1, items: [{ id: "v1" }] },
      new Date("2026-12-18T08:00:00.000Z"),
    );
    expect(
      readOfflineCachePayload(
        raw,
        new Date("2026-12-18T09:00:00.000Z"),
        24 * 60 * 60 * 1000,
      ),
    ).toEqual({
      value: { total: 1, items: [{ id: "v1" }] },
      cachedAt: "2026-12-18T08:00:00.000Z",
    });
    expect(
      readOfflineCachePayload(
        raw,
        new Date("2026-12-20T09:00:00.000Z"),
        24 * 60 * 60 * 1000,
      ),
    ).toBeNull();
    expect(
      readOfflineCachePayload(
        "{bad",
        new Date("2026-12-18T09:00:00.000Z"),
        24 * 60 * 60 * 1000,
      ),
    ).toBeNull();
  });
});
