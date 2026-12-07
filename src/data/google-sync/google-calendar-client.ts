import { parseISO } from 'date-fns';
import { isCalendarDate } from '@/domain/calendar/month';
import { isUtcInstant, toGoogleCalendarUrl, type GoogleEvent } from '@/domain/google-sync/google-event';

const EVENTS_URL = 'https://www.googleapis.com/calendar/v3/calendars/primary/events';
const EVENT_FIELDS = 'id,status,summary,htmlLink,recurringEventId,recurrence,start(date,dateTime),end(date,dateTime)';
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?$/;

type JsonObject = Record<string, unknown>;

export type GoogleEventChange =
  | Readonly<{ kind: 'series'; id: string }>
  | Readonly<{ kind: 'instance'; id: string; seriesId: string }>
  | Readonly<{ kind: 'deleted'; id: string }>
  | Readonly<{ kind: 'event'; event: GoogleEvent }>;

export class GoogleCalendarApiError extends Error {
  constructor(readonly status: number) {
    super('Google カレンダーの取得に失敗しました');
  }
}

function asObject(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Google カレンダーの応答が不正です');
  }
  return value as JsonObject;
}

function requiredString(value: unknown): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('Google カレンダーの応答が不正です');
  }
  return value;
}

function toUtcInstant(value: unknown): string {
  if (typeof value !== 'string' || !DATE_TIME.test(value)) {
    throw new Error('Google カレンダーの時刻が不正です');
  }
  // APIの応答タイムゾーンをUTCに固定しているため、オフセット省略時も端末時刻に解釈しない。
  const timestamp = /(?:Z|[+-]\d{2}:?\d{2})$/.test(value) ? value : value + 'Z';
  const date = parseISO(timestamp);
  if (!Number.isFinite(date.valueOf())) throw new Error('Google カレンダーの時刻が不正です');
  const instant = date.toISOString();
  if (!isUtcInstant(instant)) throw new Error('Google カレンダーの時刻が不正です');
  return instant;
}

function toGoogleEvent(item: JsonObject, id: string, seriesId: string | null): GoogleEvent {
  const start = asObject(item.start);
  const end = asObject(item.end);
  const allDay = start.date !== undefined;
  const startsAt = allDay ? start.date : toUtcInstant(start.dateTime);
  const endsAt = allDay ? end.date : toUtcInstant(end.dateTime);
  if (
    typeof startsAt !== 'string' || typeof endsAt !== 'string' ||
    (allDay && (!isCalendarDate(startsAt) || !isCalendarDate(endsAt) || startsAt === endsAt)) ||
    endsAt < startsAt
  ) {
    throw new Error('Google カレンダーの予定日時が不正です');
  }
  return {
    id,
    title: typeof item.summary === 'string' && item.summary.trim() ? item.summary : 'タイトルなし',
    googleUrl: toGoogleCalendarUrl(item.htmlLink),
    startsAt, endsAt, allDay, seriesId,
  };
}

export function createGoogleCalendarClient(
  accessToken: string,
  ensureActive: () => void,
  signal?: AbortSignal,
) {
  async function getPages(url: string, params: Record<string, string>) {
    const items: JsonObject[] = [];
    const pageTokens = new Set<string>();
    let pageToken: string | undefined;

    do {
      ensureActive();
      const query = Object.entries({
        ...params,
        timeZone: 'UTC',
        ...(pageToken ? { pageToken } : {}),
      }).map(([key, value]) => key + '=' + encodeURIComponent(value)).join('&');
      const response = await fetch(url + '?' + query, {
        headers: { Authorization: 'Bearer ' + accessToken },
        signal,
      });
      ensureActive();
      if (!response.ok) throw new GoogleCalendarApiError(response.status);
      const body = asObject(await response.json());
      if (body.items !== undefined) {
        if (!Array.isArray(body.items)) throw new Error('Google カレンダーの応答が不正です');
        items.push(...body.items.map(asObject));
      }
      if (body.nextPageToken === undefined) {
        return { items, nextSyncToken: body.nextSyncToken };
      }
      pageToken = requiredString(body.nextPageToken);
      if (pageTokens.has(pageToken)) throw new Error('Google カレンダーのページ情報が不正です');
      pageTokens.add(pageToken);
    } while (true);
  }

  return {
    async listChanges(syncToken: string | undefined) {
      const result = await getPages(EVENTS_URL, {
        singleEvents: 'false',
        showDeleted: 'true',
        maxResults: '2500',
        fields: 'items(' + EVENT_FIELDS + '),nextPageToken,nextSyncToken',
        ...(syncToken ? { syncToken } : {}),
      });
      const changes = result.items.map((item): GoogleEventChange => {
        const id = requiredString(item.id);
        if (item.recurringEventId !== undefined) return { kind: 'instance', id, seriesId: requiredString(item.recurringEventId) };
        if (item.status === 'cancelled') return { kind: 'deleted', id };
        if (Array.isArray(item.recurrence) && item.recurrence.length > 0) return { kind: 'series', id };
        return { kind: 'event', event: toGoogleEvent(item, id, null) };
      });
      return { changes, nextSyncToken: requiredString(result.nextSyncToken) };
    },

    async listInstances(seriesId: string, timeMin: string, timeMax: string): Promise<GoogleEvent[]> {
      if (seriesId === '.' || seriesId === '..') throw new Error('Google カレンダーの識別子が不正です');
      const url = EVENTS_URL + '/' + encodeURIComponent(seriesId) + '/instances';
      const result = await getPages(url, {
        timeMin, timeMax,
        showDeleted: 'true',
        maxResults: '2500',
        fields: 'items(' + EVENT_FIELDS + '),nextPageToken',
      });
      return result.items
        .filter((item) => item.status !== 'cancelled')
        .map((item) => toGoogleEvent(item, requiredString(item.id), seriesId));
    },
  };
}
