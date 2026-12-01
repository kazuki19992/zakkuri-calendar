/** @jest-environment node */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabaseAsync } from 'expo-sqlite';
import { openNodeSqliteDatabase, openNodeSqliteDatabaseAsync } from '@/test/node-sqlite-database';
import { withBackgroundGoogleSyncRepository } from '../background-google-sync-repository';
import { DATABASE_NAME, migrateDatabase } from '../migrations';
import { SqliteGoogleSyncRepository } from '../google-sync-repository';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

let directory: string;
let foreground: Awaited<ReturnType<typeof openNodeSqliteDatabase>>;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'zakkuri-background-'));
  jest.mocked(openDatabaseAsync).mockImplementation(
    (name, options, path) => openNodeSqliteDatabaseAsync(name, options, path ?? directory),
  );
  foreground = await openNodeSqliteDatabase(join(directory, DATABASE_NAME));
});

afterEach(async () => {
  await foreground.close();
  rmSync(directory, { recursive: true, force: true });
});

it('画面を起動せず、フォアグラウンドと同じアプリDBから連携情報を読む', async () => {
  await migrateDatabase(foreground.database, {
    now: () => '2026-12-01T00:00:00.000Z',
    timeZoneId: () => 'Asia/Tokyo',
  });
  const connection = { id: 'connection', googleUserId: 'account', label: '連携アカウント' };
  await new SqliteGoogleSyncRepository(foreground.database).setDeviceConnection(connection);

  const result = await withBackgroundGoogleSyncRepository(repository => repository.getDeviceConnection());

  expect(result).toEqual(connection);
});

it('未初期化のDBを開いたときは同期せず、画面側の初期化を待つ', async () => {
  const sync = jest.fn();

  await expect(withBackgroundGoogleSyncRepository(sync)).rejects.toThrow();

  expect(sync).not.toHaveBeenCalled();
});
