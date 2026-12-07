/** @jest-environment node */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabaseAsync } from 'expo-sqlite';
import type { GoogleSyncUpdate } from '@/domain/google-sync/google-event';
import { openNodeSqliteDatabase, openNodeSqliteDatabaseAsync } from '@/test/node-sqlite-database';
import { SqliteGoogleSyncRepository } from '../google-sync-repository';
import { migrateDatabase } from '../migrations';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const connectionId = 'connection';
const update: GoogleSyncUpdate = {
  state: {
    syncToken: 'new-token',
    lastSyncedAt: '2026-12-01T00:00:00.000Z',
    range: {
      from: '2026-12-01',
      until: '2026-12-02',
      timeMin: '2026-12-01T00:00:00.000Z',
      timeMax: '2026-12-02T00:00:00.000Z',
    },
  },
  replaceAll: true,
  removedEventIds: [],
  replacedSeriesIds: [],
  events: [{
    id: 'new-event',
    title: '終日予定',
    googleUrl: null,
    startsAt: '2026-12-01',
    endsAt: '2026-12-02',
    allDay: true,
    seriesId: null,
  }],
};

let directory: string;
let connection: Awaited<ReturnType<typeof openNodeSqliteDatabase>>;
let repository: SqliteGoogleSyncRepository;

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'zakkuri-google-repository-'));
  jest.mocked(openDatabaseAsync).mockImplementation(openNodeSqliteDatabaseAsync);
  connection = await openNodeSqliteDatabase(join(directory, 'google.db'));
  await migrateDatabase(connection.database, {
    now: () => '2026-12-01T00:00:00.000Z',
    timeZoneId: () => 'UTC',
  });
  repository = new SqliteGoogleSyncRepository(connection.database);
  await repository.setDeviceConnection({ id: connectionId, googleUserId: 'account', label: 'テスト用' });
});

afterEach(async () => {
  jest.restoreAllMocks();
  await connection.close();
  rmSync(directory, { recursive: true, force: true });
});

it('コミット後の中止要求では保存済みの同期を成功として返す', async () => {
  const controller = new AbortController();
  const previous = (await repository.getSyncSnapshot(connectionId))!;
  const transaction = connection.database.exclusiveTransaction;
  jest.spyOn(connection.database, 'exclusiveTransaction').mockImplementationOnce(async (task, mode) => {
    await transaction(task, mode);
    controller.abort();
  });

  const applied = await repository.applySync(connectionId, previous, update, controller.signal);

  expect(await repository.getEvent(connectionId, 'new-event')).toEqual(update.events[0]);
  expect(await repository.getSyncState(connectionId)).toEqual(update.state);
  expect(applied).toBe(true);
});

it('書き込み中の中止要求では予定と同期状態をまとめてロールバックする', async () => {
  const controller = new AbortController();
  const previous = (await repository.getSyncSnapshot(connectionId))!;
  const transaction = connection.database.exclusiveTransaction;
  jest.spyOn(connection.database, 'exclusiveTransaction').mockImplementationOnce((task, mode) =>
    transaction(async (database) => {
      const run = database.run;
      await task({
        ...database,
        async run(source, parameters) {
          const result = await run(source, parameters);
          if (source.startsWith('INSERT INTO google_calendar_events')) controller.abort();
          return result;
        },
      });
    }, mode),
  );

  await expect(repository.applySync(connectionId, previous, update, controller.signal)).resolves.toBe(false);

  expect(await repository.getEvent(connectionId, 'new-event')).toBeNull();
  expect(await repository.getSyncSnapshot(connectionId)).toEqual(previous);
});

it('中止済みの同期は保存を始めない', async () => {
  const controller = new AbortController();
  controller.abort();
  const previous = (await repository.getSyncSnapshot(connectionId))!;
  const transaction = jest.spyOn(connection.database, 'exclusiveTransaction');

  await expect(repository.applySync(connectionId, previous, update, controller.signal)).resolves.toBe(false);

  expect(transaction).not.toHaveBeenCalled();
});
