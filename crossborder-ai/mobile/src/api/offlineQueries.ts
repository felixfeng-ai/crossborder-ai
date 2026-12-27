import { readOfflineCache, writeOfflineCache } from "../storage/offlineCache";
import { useOfflineStatusStore } from "../storage/offlineStatus";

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
  maxAgeMs: number = 24 * 60 * 60 * 1000,
): Promise<OfflineQueryResult<T>> {
  try {
    const value = await fetcher();
    const cachedAt = new Date().toISOString();
    await writeOfflineCache(cacheKey, value);
    useOfflineStatusStore.getState().clearFallback(cacheKey);
    return { value, cached: false, cachedAt };
  } catch (error) {
    if (!canFallbackToCache(error)) {
      throw error;
    }
    const cached = await readOfflineCache<T>(cacheKey, maxAgeMs);
    if (cached) {
      useOfflineStatusStore
        .getState()
        .markFallback(cacheKey, cached.cachedAt);
      return {
        value: cached.value,
        cached: true,
        cachedAt: cached.cachedAt,
      };
    }
    throw error;
  }
}

/** 只返回业务值的缓存查询，适合沿用现有页面数据结构的核心读取。 */
export async function fetchWithOfflineCacheValue<T>(
  cacheKey: string,
  fetcher: () => Promise<T>,
  maxAgeMs?: number,
): Promise<T> {
  const result = await fetchWithOfflineCache(
    cacheKey,
    fetcher,
    maxAgeMs,
  );
  return result.value;
}
