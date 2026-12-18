import { beforeEach, describe, expect, it, vi } from "vitest";

const cache = vi.hoisted(() => ({
  readOfflineCache: vi.fn(),
  writeOfflineCache: vi.fn(),
}));

vi.mock("../storage/offlineCache", () => cache);

// Mock 必须先注册，才能替换真实 SQLite 存储。
// eslint-disable-next-line import/first
import { fetchWithOfflineCache } from "./offlineQueries";

describe("离线读取错误边界", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cache.writeOfflineCache.mockResolvedValue(undefined);
    cache.readOfflineCache.mockResolvedValue(null);
  });

  it("网络或 5xx 故障时返回最近成功缓存", async () => {
    cache.readOfflineCache.mockResolvedValue({
      value: { total: 1 },
      cachedAt: "2026-12-18T08:00:00.000Z",
    });
    await expect(
      fetchWithOfflineCache("cache-key", () =>
        Promise.reject(new TypeError("network failed")),
      ),
    ).resolves.toEqual({
      value: { total: 1 },
      cached: true,
      cachedAt: "2026-12-18T08:00:00.000Z",
    });

    await expect(
      fetchWithOfflineCache("cache-key", () =>
        Promise.reject(Object.assign(new Error("gateway"), { status: 503 })),
      ),
    ).resolves.toMatchObject({ cached: true });
  });

  it("401、403、404 等业务错误不返回旧缓存", async () => {
    cache.readOfflineCache.mockResolvedValue({
      value: { total: 1 },
      cachedAt: "2026-12-18T08:00:00.000Z",
    });
    for (const status of [401, 403, 404]) {
      await expect(
        fetchWithOfflineCache("cache-key", () =>
          Promise.reject(Object.assign(new Error("denied"), { status })),
        ),
      ).rejects.toMatchObject({ status });
    }
    expect(cache.readOfflineCache).not.toHaveBeenCalled();
  });
});
