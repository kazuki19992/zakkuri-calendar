/** @jest-environment node */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabaseAsync } from 'expo-sqlite';
import { addDays } from 'date-fns';
import { createRepositoryContainer } from '@/data/sqlite/repository-container';
import { migrateDatabase } from '@/data/sqlite/migrations';
import { openNodeSqliteDatabase, openNodeSqliteDatabaseAsync } from '@/test/node-sqlite-database';
import type { GoogleSyncRepository } from '@/domain/google-sync/google-event';
import { syncGoogleCalendar } from '../sync-google-calendar';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn() }));

const connectionId = 'connection';
const deviceConnection = { id: connectionId, googleUserId: 'synthetic-account', label: 'テスト用' };
const now = new Date(2026, 10, 30, 11);
const event = {
  id: 'standalone',
  summary: '日をまたぐ予定',
  htmlLink: 'https://www.google.com/calendar/event?eid=opaque',
  start: { dateTime: '2026-12-01T23:50:00+09:00' },
  end: { dateTime: '2026-12-02T00:10:00+09:00' },
};
const allDay = {
  id: 'all-day',
  summary: '終日予定',
  htmlLink: 'https://www.google.com.evil.test/calendar/event',
  start: { date: '2026-12-01' },
  end: { date: '2026-12-03' },
};
const master = {
  id: 'series',
  recurrence: ['RRULE:FREQ=DAILY'],
  start: { date: '2015-12-31' },
  end: { date: '2016-01-01' },
};
const instance = {
  ...allDay,
  id: 'series_1',
  recurringEventId: 'series',
  summary: '繰り返し予定',
};
const options = { connectionId, now, accessToken: 'synthetic-token' };

function page(body: object) {
  return Response.json(body);
}

describe('Google カレンダーの端末同期', () => {
  let directory: string;
  let connection: Awaited<ReturnType<typeof openNodeSqliteDatabase>>;
  let repository: GoogleSyncRepository;
  let google: jest.SpiedFunction<typeof fetch>;

  beforeEach(async () => {
    jest.mocked(openDatabaseAsync).mockImplementation(openNodeSqliteDatabaseAsync);
    directory = mkdtempSync(join(tmpdir(), 'zakkuri-google-'));
    connection = await openNodeSqliteDatabase(join(directory, 'synthetic.db'));
    await migrateDatabase(connection.database, { now: () => now.toISOString(), timeZoneId: () => 'UTC' });
    repository = createRepositoryContainer(connection.database).googleSync;
    await repository.setDeviceConnection(deviceConnection);
    google = jest.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('余分な取得'));
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    await connection.close();
    rmSync(directory, { recursive: true, force: true });
  });

  function request(index: number) {
    return new URL(String(google.mock.calls[index][0]));
  }

  async function storeSnapshot(items: object[]) {
    google.mockResolvedValueOnce(page({ items, nextSyncToken: 'initial-token' }));
    await syncGoogleCalendar({ ...options, repository });
  }

  it('全ページを取得し、終日の排他的な終了日と時刻付きのUTC時刻を保存する', async () => {
    google
      .mockResolvedValueOnce(page({ items: [event], nextPageToken: 'next-page' }))
      .mockResolvedValueOnce(page({ items: [allDay], nextSyncToken: 'initial-token' }));

    await syncGoogleCalendar({ ...options, repository });

    expect(request(0).origin).toBe('https://www.googleapis.com');
    expect(request(0).pathname).toBe('/calendar/v3/calendars/primary/events');
    expect(request(0).searchParams.get('singleEvents')).toBe('false');
    expect(request(0).searchParams.get('timeMin')).toBeNull();
    expect(request(0).searchParams.get('fields')).not.toMatch(/description|attendees|location/);
    expect(google.mock.calls[0][1]?.headers).toEqual({ Authorization: 'Bearer synthetic-token' });
    expect(request(1).searchParams.get('pageToken')).toBe('next-page');

    expect(await repository.getEvent(connectionId, event.id)).toEqual({
      id: event.id,
      title: event.summary,
      googleUrl: event.htmlLink,
      startsAt: '2026-12-01T14:50:00.000Z',
      endsAt: '2026-12-01T15:10:00.000Z',
      allDay: false,
      seriesId: null,
    });
    expect(await repository.getEvent(connectionId, allDay.id)).toMatchObject({
      startsAt: '2026-12-01', endsAt: '2026-12-03', allDay: true, googleUrl: null,
    });
    expect((await repository.listEvents(connectionId, '2026-12-02', '2026-12-02')).filter((item) => item.allDay)).toEqual([
      expect.objectContaining({ id: allDay.id }),
    ]);
    expect(await repository.listEvents(connectionId, '2026-12-03', '2026-12-03')).toEqual([]);
    expect(await repository.getEvent('other-connection', event.id)).toBeNull();
    expect(await repository.getSyncState(connectionId)).toMatchObject({
      syncToken: 'initial-token',
      lastSyncedAt: now.toISOString(),
    });
  });

  it('時刻付き予定を日跨ぎで取得し、期間外へ移動した予定と削除された予定を差分で除去する', async () => {
    await storeSnapshot([event, allDay, {
      id: 'overnight',
      start: { dateTime: new Date(2026, 11, 1, 23, 59).toISOString() },
      end: { dateTime: new Date(2026, 11, 2, 0, 1).toISOString() },
    }]);
    expect(await repository.listEvents(connectionId, '2026-12-02', '2026-12-02'))
      .toEqual(expect.arrayContaining([expect.objectContaining({ id: 'overnight' })]));
    google
      .mockResolvedValueOnce(page({ items: [{ id: allDay.id, status: 'cancelled' }], nextPageToken: 'delta-page' }))
      .mockResolvedValueOnce(page({ items: [{
        ...event,
        start: { date: '2030-12-01' },
        end: { date: '2030-12-02' },
      }], nextSyncToken: 'delta-token' }));

    await syncGoogleCalendar({ ...options, repository });

    expect(request(1).searchParams.get('syncToken')).toBe('initial-token');
    expect(request(2).searchParams.get('syncToken')).toBe('initial-token');
    expect(request(2).searchParams.get('pageToken')).toBe('delta-page');
    expect(await repository.getEvent(connectionId, allDay.id)).toBeNull();
    expect(await repository.getEvent(connectionId, event.id)).toBeNull();
    expect(await repository.getSyncState(connectionId)).toMatchObject({ syncToken: 'delta-token' });
  });

  it('期間より前に始まった繰り返しを展開し、変更や削除のあった発生回をシリーズ単位で置き換える', async () => {
    const cancelledInstance = { id: 'series_2', recurringEventId: 'series', status: 'cancelled' };
    const movedInstance = {
      ...instance, summary: '移動した予定', start: { date: '2026-12-07' }, end: { date: '2026-12-09' },
    };
    google
      .mockResolvedValueOnce(page({ items: [master], nextSyncToken: 'initial-token' }))
      .mockResolvedValueOnce(page({ items: [instance], nextPageToken: 'instance-page' }))
      .mockResolvedValueOnce(page({ items: [{ ...instance, id: 'series_2' }] }))
      .mockResolvedValueOnce(page({ items: [movedInstance, cancelledInstance], nextSyncToken: 'delta-token' }))
      .mockResolvedValueOnce(page({ items: [movedInstance, cancelledInstance] }));

    await syncGoogleCalendar({ ...options, repository });
    expect(await repository.getEvent(connectionId, 'series_2')).toMatchObject({ seriesId: 'series' });
    expect(await repository.getEvent(connectionId, master.id)).toBeNull();
    expect(request(1).pathname.endsWith('/series/instances')).toBe(true);
    expect(request(1).searchParams.get('timeMin')).toBeTruthy();
    expect(request(2).searchParams.get('pageToken')).toBe('instance-page');

    await syncGoogleCalendar({ ...options, repository });
    expect(await repository.getEvent(connectionId, instance.id)).toMatchObject({
      title: '移動した予定', startsAt: '2026-12-07', seriesId: master.id,
    });
    expect(await repository.getEvent(connectionId, 'series_2')).toBeNull();
    expect(google).toHaveBeenCalledTimes(5);
  });

  it('削除通知にIDしかない場合もシリーズ全体を削除する', async () => {
    google
      .mockResolvedValueOnce(page({ items: [master], nextSyncToken: 'initial-token' }))
      .mockResolvedValueOnce(page({ items: [instance] }))
      .mockResolvedValueOnce(page({ items: [{ id: master.id, status: 'cancelled' }], nextSyncToken: 'delta-token' }));

    await syncGoogleCalendar({ ...options, repository });
    await syncGoogleCalendar({ ...options, repository });

    expect(await repository.getEvent(connectionId, instance.id)).toBeNull();
    expect(google).toHaveBeenCalledTimes(3);
  });

  it('シリーズと例外が同じ差分で削除されたときは発生回を再取得しない', async () => {
    google
      .mockResolvedValueOnce(page({ items: [master], nextSyncToken: 'initial-token' }))
      .mockResolvedValueOnce(page({ items: [instance] }))
      .mockResolvedValueOnce(page({ items: [
        { id: instance.id, recurringEventId: master.id, status: 'cancelled' },
        { id: master.id, status: 'cancelled' },
      ], nextSyncToken: 'delta-token' }));

    await syncGoogleCalendar({ ...options, repository });
    await syncGoogleCalendar({ ...options, repository });

    expect(await repository.getEvent(connectionId, instance.id)).toBeNull();
    expect(google).toHaveBeenCalledTimes(3);
  });

  it('SQLiteへの予定保存に失敗しても削除やカーソルだけを適用しない', async () => {
    await storeSnapshot([event]);
    await connection.database.exec(`
      CREATE TRIGGER reject_google_insert BEFORE INSERT ON google_calendar_events
      BEGIN SELECT RAISE(ABORT, '非公開のエラー'); END;
    `);
    google.mockResolvedValueOnce(page({ items: [
      { id: event.id, status: 'cancelled' },
      allDay,
    ], nextSyncToken: 'uncommitted-token' }));

    await expect(syncGoogleCalendar({ ...options, repository })).rejects.toMatchObject({
      code: 'unavailable', message: 'Google カレンダーを同期できませんでした',
    });
    expect(await repository.getEvent(connectionId, event.id)).not.toBeNull();
    expect(await repository.getEvent(connectionId, allDay.id)).toBeNull();
    expect(await repository.getSyncState(connectionId)).toMatchObject({ syncToken: 'initial-token' });
  });

  it('差分カーソルの期限切れで失敗が続いたときは表示を保持し、再取得できたときだけ置き換える', async () => {
    await storeSnapshot([event]);
    google
      .mockResolvedValueOnce(new Response(null, { status: 410 }))
      .mockResolvedValueOnce(page({ items: [allDay], nextPageToken: 'partial-page' }))
      .mockResolvedValueOnce(new Response('非公開エラー詳細', { status: 500 }));

    await expect(syncGoogleCalendar({ ...options, repository })).rejects.toMatchObject({ code: 'unavailable' });
    expect(request(2).searchParams.get('syncToken')).toBeNull();
    expect(await repository.getEvent(connectionId, event.id)).not.toBeNull();
    expect(await repository.getEvent(connectionId, allDay.id)).toBeNull();
    expect(await repository.getSyncState(connectionId)).toMatchObject({ syncToken: 'initial-token' });

    google
      .mockResolvedValueOnce(new Response(null, { status: 410 }))
      .mockResolvedValueOnce(page({ items: [allDay], nextSyncToken: 'new-token' }));

    await syncGoogleCalendar({ ...options, repository });

    expect(await repository.getEvent(connectionId, event.id)).toBeNull();
    expect(await repository.getEvent(connectionId, allDay.id)).not.toBeNull();
    expect(await repository.getSyncState(connectionId)).toMatchObject({ syncToken: 'new-token' });
  });

  it('日付変更後に新しい保存範囲へ入った予定を取得する', async () => {
    const future = { id: 'future', start: { date: '2027-12-01' }, end: { date: '2027-12-02' } };
    await storeSnapshot([future]);
    expect(await repository.getEvent(connectionId, future.id)).toBeNull();
    google.mockResolvedValueOnce(page({ items: [future], nextSyncToken: 'new-token' }));

    await syncGoogleCalendar({ ...options, now: addDays(now, 1), repository });

    expect(request(1).searchParams.get('syncToken')).toBeNull();
    expect(await repository.getEvent(connectionId, future.id)).not.toBeNull();
  });

  it.each(['disconnect', 'abort'])('取得中に %s が起きると後着した応答を保存しない', async (action) => {
    await storeSnapshot([event]);
    const controller = new AbortController();
    let completeRequest!: (response: Response) => void;
    let requestStarted!: () => void;
    const started = new Promise<void>((resolve) => { requestStarted = resolve; });
    google.mockImplementationOnce(() => new Promise<Response>((resolve) => {
      completeRequest = resolve;
      requestStarted();
    }));
    const sync = syncGoogleCalendar({ ...options, repository, signal: controller.signal });
    const rejected = expect(sync).rejects.toMatchObject({ code: 'cancelled' });
    await started;

    if (action === 'disconnect') await repository.setDeviceConnection(null);
    else controller.abort();
    completeRequest(page({ items: [allDay], nextSyncToken: 'late-token' }));

    await rejected;
    expect(google).toHaveBeenCalledTimes(2);
    expect(await repository.getEvent(connectionId, allDay.id)).toBeNull();
    expect(await repository.getSyncState(connectionId)).toEqual(
      action === 'disconnect' ? null : expect.objectContaining({ syncToken: 'initial-token' }),
    );
  });

  it('Googleの接続と端末カレンダーの選択を別々に保存し、連携解除でGoogleのキャッシュだけを消去する', async () => {
    expect(await repository.getAppleCalendarIds()).toEqual([]);
    await repository.setAppleCalendarIds(['ios-personal', 'ios-shared', 'ios-personal']);
    await storeSnapshot([allDay]);

    expect(await repository.getDeviceConnection()).toEqual(deviceConnection);
    await repository.setDeviceConnection(null);

    expect(await repository.getAppleCalendarIds()).toEqual(['ios-personal', 'ios-shared']);
    expect(await repository.getDeviceConnection()).toBeNull();
    expect(await repository.getEvent(connectionId, allDay.id)).toBeNull();
    expect(await repository.getSyncState(connectionId)).toBeNull();
  });

  it('連携していない識別子で同期を始めてもGoogleへアクセスしない', async () => {
    await expect(syncGoogleCalendar({ ...options, connectionId: 'old-connection', repository }))
      .rejects.toMatchObject({ code: 'cancelled' });
    expect(google).not.toHaveBeenCalled();
  });

  it.each([
    ['アカウント切り替え', { id: 'switched', googleUserId: 'another-account', label: '切替後' }],
    ['同じ接続IDで再連携', deviceConnection],
  ] as const)('別のDB接続で%sした後は旧同期の応答を破棄する', async (_operation, newConnection) => {
    const secondConnection = await openNodeSqliteDatabase(join(directory, 'synthetic.db'));
    try {
      const otherRepository = createRepositoryContainer(secondConnection.database).googleSync;
      // 初回同期同士では、連携の世代を照合しなければ両方ともカーソルが未設定に見える。
      let completeRequest!: (response: Response) => void;
      let requestStarted!: () => void;
      const started = new Promise<void>((resolve) => { requestStarted = resolve; });
      google.mockImplementationOnce(() => new Promise<Response>((resolve) => {
        completeRequest = resolve;
        requestStarted();
      }));
      const sync = syncGoogleCalendar({ ...options, repository });
      const rejected = expect(sync).rejects.toMatchObject({ code: 'cancelled' });
      await started;

      if (newConnection.id === connectionId) await otherRepository.setDeviceConnection(null);
      await otherRepository.setDeviceConnection(newConnection);
      completeRequest(page({ items: [allDay], nextSyncToken: 'old-account-token' }));

      await rejected;
      expect(await repository.getDeviceConnection()).toEqual(newConnection);
      expect(await repository.getEvent(connectionId, allDay.id)).toBeNull();
      expect(await repository.getSyncState(connectionId)).toBeNull();
    } finally {
      await secondConnection.close();
    }
  });

  it('別のDB接続が先に同期を保存したときは同じカーソルを起点にした古い応答を適用しない', async () => {
    await storeSnapshot([event]);
    const secondConnection = await openNodeSqliteDatabase(join(directory, 'synthetic.db'));
    try {
      const otherRepository = createRepositoryContainer(secondConnection.database).googleSync;
      let completeRequest!: (response: Response) => void;
      let requestStarted!: () => void;
      const started = new Promise<void>((resolve) => { requestStarted = resolve; });
      google.mockImplementationOnce(() => new Promise<Response>((resolve) => {
        completeRequest = resolve;
        requestStarted();
      }));
      const sync = syncGoogleCalendar({ ...options, repository });
      const rejected = expect(sync).rejects.toMatchObject({ code: 'cancelled' });
      await started;

      // 同じトークンが返っても、先に保存した世代を上書きしない。
      google.mockResolvedValueOnce(page({ items: [allDay], nextSyncToken: 'initial-token' }));
      await syncGoogleCalendar({ ...options, repository: otherRepository });
      completeRequest(page({ items: [{ id: allDay.id, status: 'cancelled' }], nextSyncToken: 'stale-token' }));

      await rejected;
      expect(await repository.getEvent(connectionId, allDay.id)).toMatchObject({ id: allDay.id });
      expect(await repository.getSyncState(connectionId)).toMatchObject({ syncToken: 'initial-token' });
    } finally {
      await secondConnection.close();
    }
  });

  it('認可失効時は現在のGoogle予定・カーソルを消去し、再認可に必要な連携情報は保持する', async () => {
    await storeSnapshot([event]);
    const previous = await repository.getSyncSnapshot(connectionId);
    expect(previous).not.toBeNull();

    expect(await repository.clear(connectionId, previous!)).toBe(true);

    expect(await repository.getDeviceConnection()).toEqual(deviceConnection);
    expect(await repository.getSyncState(connectionId)).toBeNull();
    expect(await repository.getEvent(connectionId, event.id)).toBeNull();
  });

  it('先に保存された同期結果を後着した認可失効が消去しない', async () => {
    const previous = await repository.getSyncSnapshot(connectionId);
    await storeSnapshot([allDay]);

    expect(await repository.clear(connectionId, previous!)).toBe(false);

    expect(await repository.getEvent(connectionId, allDay.id)).not.toBeNull();
  });

  it.each([404, 503])('個別シリーズの取得が %s で失敗した場合は差分・カーソルをまとめて保持する', async (status) => {
    await storeSnapshot([event]);
    google
      .mockResolvedValueOnce(page({ items: [allDay, master], nextSyncToken: 'delta-token' }))
      .mockResolvedValueOnce(new Response('非公開エラー詳細', { status }));

    await expect(syncGoogleCalendar({ ...options, repository })).rejects.toMatchObject({ code: 'unavailable' });
    expect(await repository.getEvent(connectionId, allDay.id)).toBeNull();
    expect(await repository.getSyncState(connectionId)).toMatchObject({ syncToken: 'initial-token' });
  });

  it('Googleの認可エラーを通信障害と区別する', async () => {
    google.mockResolvedValueOnce(new Response('非公開エラー詳細', { status: 401 }));
    await expect(syncGoogleCalendar({ ...options, repository })).rejects.toMatchObject({
      code: 'authorization', message: 'Google カレンダーの認可を確認できませんでした',
    });
  });
});
