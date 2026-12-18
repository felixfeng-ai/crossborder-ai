import {
  readOfflineCachePayload,
  writeOfflineCachePayload,
  type OfflineCachePayload,
} from "./offline-cache";

/**
 * Web 预览使用 localStorage，避免把原生 SQLite WASM 带进 Expo Web 包。
 */
function storage() {
  return globalThis.localStorage;
}

export async function writeOfflineCache<T>(key: string, value: T) {
  try {
    storage().setItem(key, writeOfflineCachePayload(value));
  } catch {
    // 浏览器存储被禁用时仍允许在线使用。
  }
}

export async function readOfflineCache<T>(
  key: string,
  maxAgeMs: number = 24 * 60 * 60 * 1000,
): Promise<OfflineCachePayload<T> | null> {
  try {
    return readOfflineCachePayload(
      storage().getItem(key),
      new Date(),
      maxAgeMs,
    );
  } catch {
    return null;
  }
}

export async function clearOfflineCache() {
  try {
    const store = storage();
    const keys = Array.from(
      { length: store.length },
      (_, index) => store.key(index),
    ).filter((key): key is string =>
      Boolean(key?.startsWith("veyaship.cache.")),
    );
    for (const key of keys) store.removeItem(key);
  } catch {
    // 本地存储不可用时没有缓存可清理。
  }
}
