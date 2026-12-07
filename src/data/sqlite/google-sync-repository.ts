import { isCalendarDate } from '@/domain/calendar/month';
import {
  getGoogleEventRange,
  isUtcInstant,
  toGoogleCalendarUrl,
  type GoogleDeviceConnection,
  type GoogleEvent,
  type GoogleSyncRepository,
  type GoogleSyncSnapshot,
  type GoogleSyncState,
  type GoogleSyncUpdate,
} from '@/domain/google-sync/google-event';
import type { AppDatabase } from './database';
import {
  APPLE_CALENDAR_IDS_KEY,
  GOOGLE_CONNECTION_KEY,
  isNonEmptyString,
  parseDeviceConnection,
  parseVersionedSetting,
} from './external-calendar-settings';

type SettingRow = Readonly<{ value_json: string }>;
type SavedConnection = Readonly<{ connection: GoogleDeviceConnection | null; generation: number }>;

function readConnection(value: string): SavedConnection {
  const setting = parseVersionedSetting(value);
  if (!setting || !('generation' in setting) || typeof setting.generation !== 'number' ||
      !Number.isSafeInteger(setting.generation) || setting.generation < 1) {
    return { connection: null, generation: 0 };
  }
  return {
    connection: 'connection' in setting ? parseDeviceConnection(setting.connection) : null,
    generation: setting.generation,
  };
}

async function readStoredConnection(database: AppDatabase): Promise<SavedConnection> {
  const row = await database.first<SettingRow>('SELECT value_json FROM app_settings WHERE key = $key', {
    $key: GOOGLE_CONNECTION_KEY,
  });
  return row ? readConnection(row.value_json) : { connection: null, generation: 0 };
}

async function putSetting(database: AppDatabase, key: string, value: object): Promise<void> {
  await database.run(
    `INSERT INTO app_settings(key, value_json, updated_at) VALUES($key, $value, $now)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    { $key: key, $value: JSON.stringify({ ...value, version: 1 }), $now: new Date().toISOString() },
  );
}

type EventRow = Readonly<{
  id: string;
  title: string;
  google_url: string | null;
  starts_at: string;
  ends_at: string;
  all_day: number;
  series_id: string | null;
}>;

type StateRow = Readonly<{
  sync_token: string | null;
  revision: number | null;
  last_synced_at: string | null;
  from_date: string | null;
  until_date: string | null;
  time_min: string | null;
  time_max: string | null;
}>;

function mapEvent(row: EventRow): GoogleEvent {
  const allDay = row.all_day === 1;
  const validDates = allDay
    ? isCalendarDate(row.starts_at) && isCalendarDate(row.ends_at) && row.starts_at < row.ends_at
    : isUtcInstant(row.starts_at) && isUtcInstant(row.ends_at) && row.starts_at <= row.ends_at;
  if (
    typeof row.id !== 'string' || !row.id ||
    typeof row.title !== 'string' ||
    (row.series_id !== null && (typeof row.series_id !== 'string' || !row.series_id)) ||
    (row.all_day !== 0 && !allDay) ||
    !validDates
  ) {
    throw new Error('保存した Google カレンダーの予定が不正です');
  }
  return {
    id: row.id,
    title: row.title,
    googleUrl: toGoogleCalendarUrl(row.google_url),
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    allDay,
    seriesId: row.series_id,
  };
}

function mapSyncState(row: StateRow): GoogleSyncState | null {
  if (
    !isNonEmptyString(row.sync_token) ||
    !isUtcInstant(row.last_synced_at) ||
    !isCalendarDate(row.from_date) || !isCalendarDate(row.until_date) || row.from_date >= row.until_date ||
    !isUtcInstant(row.time_min) || !isUtcInstant(row.time_max) || row.time_min >= row.time_max
  ) return null;
  return {
    syncToken: row.sync_token,
    lastSyncedAt: row.last_synced_at,
    range: { from: row.from_date, until: row.until_date, timeMin: row.time_min, timeMax: row.time_max },
  };
}

async function readSyncSnapshot(database: AppDatabase, connectionId: string): Promise<GoogleSyncSnapshot | null> {
  const row = await database.first<SettingRow & StateRow>(
    `SELECT setting.value_json, state.sync_token, state.revision, state.last_synced_at,
       state.from_date, state.until_date, state.time_min, state.time_max
     FROM app_settings AS setting
     LEFT JOIN google_calendar_sync_state AS state ON state.connection_id = $connectionId
     WHERE setting.key = $key`,
    { $key: GOOGLE_CONNECTION_KEY, $connectionId: connectionId },
  );
  if (!row) return null;
  const { connection, generation } = readConnection(row.value_json);
  if (connection?.id !== connectionId) return null;
  return { connectionGeneration: generation, revision: row.revision ?? 0, state: mapSyncState(row) };
}

function isSameSnapshot(current: GoogleSyncSnapshot | null, previous: GoogleSyncSnapshot): boolean {
  return current?.connectionGeneration === previous.connectionGeneration && current.revision === previous.revision;
}

const CLEAR_GOOGLE_CACHE_SQL = 'DELETE FROM google_calendar_events; DELETE FROM google_calendar_sync_state;';

const EVENT_COLUMNS = 'id, title, google_url, starts_at, ends_at, all_day, series_id';

export class SqliteGoogleSyncRepository implements GoogleSyncRepository {
  constructor(private readonly database: AppDatabase) {}

  async getDeviceConnection(): Promise<GoogleDeviceConnection | null> {
    return (await readStoredConnection(this.database)).connection;
  }

  async setDeviceConnection(connection: GoogleDeviceConnection | null): Promise<void> {
    const value = parseDeviceConnection(connection);
    if (connection !== null && value === null) throw new Error('Google アカウントの連携情報が不正です');

    await this.database.exclusiveTransaction(async (transaction) => {
      const previous = await readStoredConnection(transaction);
      const sameAccount = value !== null && previous.connection?.id === value.id &&
        previous.connection.googleUserId === value.googleUserId;
      if (!sameAccount) await transaction.exec(CLEAR_GOOGLE_CACHE_SQL);
      await putSetting(transaction, GOOGLE_CONNECTION_KEY, {
        connection: value,
        // 解除後の再連携で同じ接続IDを使った場合も、通信中の古い結果は破棄する。
        generation: sameAccount ? previous.generation : previous.generation + 1,
      });
    }, 'write');
  }

  async getAppleCalendarIds(): Promise<readonly string[]> {
    const row = await this.database.first<SettingRow>('SELECT value_json FROM app_settings WHERE key = $key', {
      $key: APPLE_CALENDAR_IDS_KEY,
    });
    const setting = row && parseVersionedSetting(row.value_json);
    return setting && 'ids' in setting && Array.isArray(setting.ids) && setting.ids.every(isNonEmptyString)
      ? [...new Set(setting.ids)]
      : [];
  }

  async setAppleCalendarIds(ids: readonly string[]): Promise<void> {
    if (!ids.every(isNonEmptyString)) throw new Error('端末カレンダーの選択が不正です');
    await this.database.exclusiveTransaction(async (transaction) => {
      await putSetting(transaction, APPLE_CALENDAR_IDS_KEY, { ids: [...new Set(ids)] });
    }, 'write');
  }

  getSyncSnapshot(connectionId: string): Promise<GoogleSyncSnapshot | null> {
    return readSyncSnapshot(this.database, connectionId);
  }

  async getSyncState(connectionId: string): Promise<GoogleSyncState | null> {
    return (await this.getSyncSnapshot(connectionId))?.state ?? null;
  }

  async listEvents(connectionId: string, from: string, through: string): Promise<GoogleEvent[]> {
    const range = getGoogleEventRange(from, through);
    const rows = await this.database.all<EventRow>(
      `SELECT ${EVENT_COLUMNS} FROM google_calendar_events WHERE connection_id = $connectionId AND (
        (all_day = 1 AND starts_at < $until AND ends_at > $from) OR
        (all_day = 0 AND starts_at < $timeMax AND (ends_at > $timeMin OR starts_at >= $timeMin))
      ) ORDER BY starts_at, id`,
      { $connectionId: connectionId, $from: from, $until: range.until, $timeMin: range.timeMin, $timeMax: range.timeMax },
    );
    return rows.map(mapEvent);
  }

  async getEvent(connectionId: string, id: string): Promise<GoogleEvent | null> {
    const row = await this.database.first<EventRow>(
      `SELECT ${EVENT_COLUMNS} FROM google_calendar_events WHERE connection_id = $connectionId AND id = $id`,
      { $connectionId: connectionId, $id: id },
    );
    return row ? mapEvent(row) : null;
  }

  async clear(connectionId: string, previous: GoogleSyncSnapshot): Promise<boolean> {
    let cleared = false;
    await this.database.exclusiveTransaction(async (transaction) => {
      const current = await readSyncSnapshot(transaction, connectionId);
      if (!isSameSnapshot(current, previous)) return;
      const { connection, generation } = await readStoredConnection(transaction);
      await transaction.exec(CLEAR_GOOGLE_CACHE_SQL);
      await putSetting(transaction, GOOGLE_CONNECTION_KEY, { connection, generation: generation + 1 });
      cleared = true;
    }, 'write');
    return cleared;
  }

  async applySync(
    connectionId: string,
    previous: GoogleSyncSnapshot,
    update: GoogleSyncUpdate,
    signal?: AbortSignal,
  ): Promise<boolean> {
    if (signal?.aborted) return false;
    const cancelled = new Error('Google カレンダーの同期を中止しました');
    const ensureActive = () => {
      if (signal?.aborted) throw cancelled;
    };

    try {
      await this.database.exclusiveTransaction(async (transaction) => {
        const current = await readSyncSnapshot(transaction, connectionId);
        if (!isSameSnapshot(current, previous)) throw cancelled;
        ensureActive();
        const key = { $connectionId: connectionId };
        if (update.replaceAll) {
          await transaction.run('DELETE FROM google_calendar_events WHERE connection_id = $connectionId', key);
        } else {
          if (update.removedEventIds.length) {
            await transaction.run(
              `DELETE FROM google_calendar_events WHERE connection_id = $connectionId
               AND id IN (SELECT value FROM json_each($eventIds))`,
              { ...key, $eventIds: JSON.stringify(update.removedEventIds) },
            );
          }
          if (update.replacedSeriesIds.length) {
            await transaction.run(
              `DELETE FROM google_calendar_events WHERE connection_id = $connectionId
               AND series_id IN (SELECT value FROM json_each($seriesIds))`,
              { ...key, $seriesIds: JSON.stringify(update.replacedSeriesIds) },
            );
          }
        }

        ensureActive();
        const { state } = update;
        await transaction.run(
          `INSERT INTO google_calendar_sync_state (connection_id, sync_token, revision, last_synced_at, from_date, until_date, time_min, time_max)
           VALUES ($connectionId, $syncToken, $revision, $lastSyncedAt, $from, $until, $timeMin, $timeMax)
           ON CONFLICT (connection_id) DO UPDATE SET sync_token = excluded.sync_token, revision = excluded.revision,
           last_synced_at = excluded.last_synced_at, from_date = excluded.from_date, until_date = excluded.until_date,
           time_min = excluded.time_min, time_max = excluded.time_max`,
          {
            ...key,
            $syncToken: state.syncToken, $revision: previous.revision + 1, $lastSyncedAt: state.lastSyncedAt,
            $from: state.range.from, $until: state.range.until, $timeMin: state.range.timeMin, $timeMax: state.range.timeMax,
          },
        );
        ensureActive();

        if (update.events.length) {
          await transaction.run(
            `INSERT INTO google_calendar_events (connection_id, ${EVENT_COLUMNS})
             SELECT $connectionId, value ->> '$.id', value ->> '$.title', value ->> '$.googleUrl',
               value ->> '$.startsAt', value ->> '$.endsAt', value ->> '$.allDay', value ->> '$.seriesId'
             FROM json_each($events) WHERE true
             ON CONFLICT (connection_id, id) DO UPDATE SET title = excluded.title, google_url = excluded.google_url,
               starts_at = excluded.starts_at, ends_at = excluded.ends_at,
               all_day = excluded.all_day, series_id = excluded.series_id`,
            { ...key, $events: JSON.stringify(update.events) },
          );
        }
        ensureActive();
      }, 'write');
    } catch (error) {
      if (error === cancelled) return false;
      throw error;
    }
    // コミット後の中止要求で、保存済みの同期を取り消し扱いにしない。
    return true;
  }
}
