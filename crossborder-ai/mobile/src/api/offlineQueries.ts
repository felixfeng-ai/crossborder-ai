import { readOfflineCache, writeOfflineCache } from "../storage/offlineCache";

export interface OfflineQueryResult<T> {
  value: T;
  cached: boolean;
  cachedAt: string | null;
}

function canFallbackToCache(error: unknown) {
  if (!error || typeof error !== "object" || !("status" in error)) {
    // fetch 网络错误或超时没有 HTTP status，可以使用最近缓存。
    return true;
  }
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" && (status >= 500 || status === 429);
}

/**
 * 网络成功时更新离线缓存；网络失败但存在有效缓存时返回最近成功数据。
 * 写操作不经过这里，仍要求在线和幂等键。
 */
export async function fetchWithOfflineCache<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
): Promise<OfflineQueryResult<T>> {
  try {
    const value = await fetcher();
    const cachedAt = new Date().toISOString();
    await writeOfflineCache(cacheKey, value);
    return { value, cached: false, cachedAt };
  } catch (error) {
    if (!canFallbackToCache(error)) {
      throw error;
    }
    const cached = await readOfflineCache<T>(cacheKey);
    if (cached) {
      return {
        value: cached.value,
        cached: true,
        cachedAt: cached.cachedAt,
      };
    }
    throw error;
  }
}
