const CACHE_PREFIX = "veyaship.cache";

export interface OfflineCachePayload<T> {
  value: T;
  cachedAt: string;
}

export function buildOfflineCacheKey(workspaceId: string, resource: string) {
  const workspace = workspaceId.trim();
  const name = resource.trim();
  if (!workspace || !name) {
    throw new Error("离线缓存必须包含工作区和资源名");
  }
  return `${CACHE_PREFIX}.${workspace}.${name}`;
}

export function writeOfflineCachePayload<T>(
  value: T,
  now: Date = new Date(),
) {
  return JSON.stringify({
    value,
    cachedAt: now.toISOString(),
  });
}

export function readOfflineCachePayload<T>(
  raw: string | null | undefined,
  now: Date = new Date(),
  maxAgeMs: number = 24 * 60 * 60 * 1000,
): OfflineCachePayload<T> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<OfflineCachePayload<T>>;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("value" in parsed) ||
      typeof parsed.cachedAt !== "string"
    ) {
      return null;
    }
    const cachedTime = Date.parse(parsed.cachedAt);
    if (!Number.isFinite(cachedTime)) return null;
    const age = now.getTime() - cachedTime;
    if (age < 0 || age > maxAgeMs) return null;
    return {
      value: parsed.value as T,
      cachedAt: parsed.cachedAt,
    };
  } catch {
    return null;
  }
}
