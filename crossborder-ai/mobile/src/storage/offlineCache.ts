import * as SQLite from "expo-sqlite";

import {
  readOfflineCachePayload,
  writeOfflineCachePayload,
  type OfflineCachePayload,
} from "./offline-cache";
import { useOfflineStatusStore } from "./offlineStatus";

const DATABASE_NAME = "veyaship-offline.db";
const TABLE_NAME = "offline_cache";

let databasePromise: ReturnType<typeof SQLite.openDatabaseAsync> | null = null;

async function getDatabase() {
  if (!databasePromise) {
    databasePromise = SQLite.openDatabaseAsync(DATABASE_NAME).then(
      async (database) => {
        await database.execAsync(
          `CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
            cache_key TEXT PRIMARY KEY NOT NULL,
            payload TEXT NOT NULL,
            updated_at INTEGER NOT NULL
          )`,
        );
        return database;
      },
    );
  }
  return databasePromise;
}

export async function writeOfflineCache<T>(key: string, value: T) {
  const payload = writeOfflineCachePayload(value);
  const database = await getDatabase();
  await database.runAsync(
    `INSERT OR REPLACE INTO ${TABLE_NAME} (cache_key, payload, updated_at)
     VALUES (?, ?, ?)`,
    key,
    payload,
    Date.now(),
  );
}

export async function readOfflineCache<T>(
  key: string,
  maxAgeMs: number = 24 * 60 * 60 * 1000,
): Promise<OfflineCachePayload<T> | null> {
  try {
    const database = await getDatabase();
    const row = await database.getFirstAsync<{ payload: string }>(
      `SELECT payload FROM ${TABLE_NAME} WHERE cache_key = ?`,
      key,
    );
    return readOfflineCachePayload(row?.payload, new Date(), maxAgeMs);
  } catch {
    return null;
  }
}

export async function clearOfflineCache() {
  useOfflineStatusStore.getState().reset();
  try {
    const database = await getDatabase();
    await database.runAsync(`DELETE FROM ${TABLE_NAME}`);
  } catch {
    // 数据库尚未创建时没有缓存可清理。
  }
}
