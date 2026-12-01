import { openDatabaseAsync } from 'expo-sqlite';
import type { GoogleSyncRepository } from '@/domain/google-sync/google-event';
import { createExpoDatabaseAdapter, SQLITE_BUSY_TIMEOUT_SQL } from './database';
import { SqliteGoogleSyncRepository } from './google-sync-repository';
import { DATABASE_NAME, LATEST_SCHEMA_VERSION } from './migrations';

export async function withBackgroundGoogleSyncRepository<T>(
  task: (repository: GoogleSyncRepository) => Promise<T>,
): Promise<T> {
  const database = await openDatabaseAsync(DATABASE_NAME, { useNewConnection: true });
  try {
    await database.execAsync(SQLITE_BUSY_TIMEOUT_SQL);
    await database.execAsync('PRAGMA foreign_keys = ON;');
    // 実行時間が限られるタスクではDBの移行を始めず、次回のアプリ起動に任せる。
    const schema = await database.getFirstAsync<{ version: number }>('SELECT MAX(version) AS version FROM schema_migrations');
    if (schema?.version !== LATEST_SCHEMA_VERSION) throw new Error('同期用データベースを準備できません');
    return await task(new SqliteGoogleSyncRepository(createExpoDatabaseAdapter(database)));
  } finally {
    await database.closeAsync();
  }
}
