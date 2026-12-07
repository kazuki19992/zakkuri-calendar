import { createGoogleCalendarClient, GoogleCalendarApiError } from '@/data/google-sync/google-calendar-client';
import { offsetCalendarDate, toCalendarDate } from '@/domain/calendar/month';
import {
  getGoogleEventRange,
  overlapsGoogleEventRange,
  type GoogleEvent,
  type GoogleSyncSnapshot,
  type GoogleSyncRepository,
} from '@/domain/google-sync/google-event';

export class GoogleCalendarSyncError extends Error {
  constructor(readonly code: 'authorization' | 'cancelled' | 'unavailable') {
    super({
      authorization: 'Google カレンダーの認可を確認できませんでした',
      cancelled: 'Google カレンダーの同期を中止しました',
      unavailable: 'Google カレンダーを同期できませんでした',
    }[code]);
  }
}

type SyncOptions = Readonly<{
  connectionId: string;
  accessToken: string;
  repository: GoogleSyncRepository;
  now: Date;
  signal?: AbortSignal;
}>;

export async function syncGoogleCalendar({ connectionId, accessToken, repository, now, signal }: SyncOptions): Promise<void> {
  const ensureActive = () => {
    if (signal?.aborted) throw new GoogleCalendarSyncError('cancelled');
  };
  const client = createGoogleCalendarClient(accessToken, ensureActive, signal);

  let previous: GoogleSyncSnapshot | null = null;
  try {
    ensureActive();
    const today = toCalendarDate(now);
    const range = getGoogleEventRange(offsetCalendarDate(today, -90), offsetCalendarDate(today, 365));
    previous = await repository.getSyncSnapshot(connectionId);
    if (!previous) throw new GoogleCalendarSyncError('cancelled');
    const { state } = previous;
    ensureActive();
    // 新しく範囲に入る予定は差分トークンから取得できないため、日や表示時刻の境界が変わったら再取得する。
    let syncToken = state && state.range.from === range.from && state.range.until === range.until &&
      state.range.timeMin === range.timeMin && state.range.timeMax === range.timeMax
      ? state.syncToken
      : undefined;
    let snapshot;
    try {
      snapshot = await client.listChanges(syncToken);
    } catch (error) {
      if (!syncToken || !(error instanceof GoogleCalendarApiError) || error.status !== 410) throw error;
      ensureActive();
      syncToken = undefined;
      snapshot = await client.listChanges(undefined);
    }
    ensureActive();

    const removedEventIds = new Set<string>();
    const replacedSeriesIds = new Set<string>();
    const seriesToFetch = new Set<string>();
    const nonSeriesIds = new Set<string>();
    const events = new Map<string, GoogleEvent>();
    for (const change of snapshot.changes) {
      if (change.kind === 'instance') {
        // 全件取得では親シリーズの行から展開し、差分取得では変更された例外も起点にする。
        if (syncToken) seriesToFetch.add(change.seriesId);
        removedEventIds.add(change.id);
        continue;
      }
      const id = change.kind === 'event' ? change.event.id : change.id;
      // シリーズが単発予定へ変更された場合や削除レスポンスにIDしか残らない場合も、旧発生回を片付ける。
      replacedSeriesIds.add(id);
      if (change.kind === 'series') seriesToFetch.add(id);
      else nonSeriesIds.add(id);
      if (change.kind === 'event' && overlapsGoogleEventRange(change.event, range)) events.set(id, change.event);
      else removedEventIds.add(id);
    }

    // Googleは終日予定をカレンダー側のタイムゾーンで絞り込む。日付をUTCで前後1日広げて取得し、端末側で正確に絞る。
    const timeMin = offsetCalendarDate(range.from, -1) + 'T00:00:00Z';
    const timeMax = offsetCalendarDate(range.until, 1) + 'T00:00:00Z';
    for (const seriesId of seriesToFetch) {
      ensureActive();
      if (nonSeriesIds.has(seriesId)) continue;
      replacedSeriesIds.add(seriesId);
      const instances = await client.listInstances(seriesId, timeMin, timeMax);
      for (const event of instances) {
        if (overlapsGoogleEventRange(event, range)) events.set(event.id, event);
      }
    }

    ensureActive();
    const applied = await repository.applySync(connectionId, previous, {
      state: { range, syncToken: snapshot.nextSyncToken, lastSyncedAt: now.toISOString() },
      replaceAll: syncToken === undefined,
      removedEventIds: [...removedEventIds],
      replacedSeriesIds: [...replacedSeriesIds],
      events: [...events.values()],
    }, signal);
    if (!applied) throw new GoogleCalendarSyncError('cancelled');
  } catch (error) {
    if (signal?.aborted || error instanceof GoogleCalendarSyncError) throw new GoogleCalendarSyncError('cancelled');
    if (error instanceof GoogleCalendarApiError && error.status === 401) {
      const current = await repository.getSyncSnapshot(connectionId).catch(() => null);
      if (!current || current.connectionGeneration !== previous?.connectionGeneration ||
          current.revision !== previous.revision || signal?.aborted) throw new GoogleCalendarSyncError('cancelled');
      throw new GoogleCalendarSyncError('authorization');
    }
    throw new GoogleCalendarSyncError('unavailable');
  }
}
