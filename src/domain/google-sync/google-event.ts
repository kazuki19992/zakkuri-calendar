import { parseISO } from 'date-fns';
import { isCalendarDate, offsetCalendarDate } from '@/domain/calendar/month';

export type GoogleEvent = Readonly<{
  id: string;
  title: string;
  googleUrl: string | null;
  /** 終日予定は日付文字列、時刻付き予定は UTC の ISO 文字列。終了は排他的。 */
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  seriesId: string | null;
}>;

export type GoogleEventRange = Readonly<{
  from: string;
  until: string;
  timeMin: string;
  timeMax: string;
}>;

export type GoogleSyncState = Readonly<{
  syncToken: string;
  lastSyncedAt: string;
  range: GoogleEventRange;
}>;

export type GoogleSyncUpdate = Readonly<{
  state: GoogleSyncState;
  replaceAll: boolean;
  removedEventIds: readonly string[];
  replacedSeriesIds: readonly string[];
  events: readonly GoogleEvent[];
}>;

export type GoogleDeviceConnection = Readonly<{
  id: string;
  googleUserId: string;
  label: string;
}>;

export type GoogleSyncSnapshot = Readonly<{
  connectionGeneration: number;
  revision: number;
  state: GoogleSyncState | null;
}>;

export interface GoogleSyncRepository {
  getDeviceConnection(): Promise<GoogleDeviceConnection | null>;
  setDeviceConnection(connection: GoogleDeviceConnection | null): Promise<void>;
  getAppleCalendarIds(): Promise<readonly string[]>;
  setAppleCalendarIds(ids: readonly string[]): Promise<void>;
  /** 端末の表示タイムゾーンで、開始日・終了日をともに含む。 */
  listEvents(connectionId: string, from: string, through: string): Promise<GoogleEvent[]>;
  getEvent(connectionId: string, id: string): Promise<GoogleEvent | null>;
  getSyncState(connectionId: string): Promise<GoogleSyncState | null>;
  getSyncSnapshot(connectionId: string): Promise<GoogleSyncSnapshot | null>;
  /** 認可失効を確認したとき、その同期より新しい結果を消さずに予定とカーソルを消去する。 */
  clear(connectionId: string, previous: GoogleSyncSnapshot): Promise<boolean>;
  applySync(
    connectionId: string,
    previous: GoogleSyncSnapshot,
    update: GoogleSyncUpdate,
    signal?: AbortSignal,
  ): Promise<boolean>;
}

export function getGoogleEventRange(from: string, through: string): GoogleEventRange {
  if (!isCalendarDate(from) || !isCalendarDate(through) || from > through) {
    throw new Error('Google カレンダーの表示日付が不正です');
  }
  const until = offsetCalendarDate(through, 1);
  return { from, until, timeMin: parseISO(from).toISOString(), timeMax: parseISO(until).toISOString() };
}

export function overlapsGoogleEventRange(event: GoogleEvent, range: GoogleEventRange): boolean {
  if (event.allDay) return event.startsAt < range.until && event.endsAt > range.from;
  return event.startsAt < range.timeMax && (event.endsAt > range.timeMin || event.startsAt >= range.timeMin);
}

export function isUtcInstant(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString() === value;
}

export function toGoogleCalendarUrl(value: unknown): string | null {
  return typeof value === 'string' &&
    /^https:\/\/(?:calendar\.google\.com|www\.google\.com)\/calendar(?:[/?#][^\s\\]*)?$/.test(value)
    ? value
    : null;
}
