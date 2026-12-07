import { format, parseISO } from 'date-fns';
import { useEffect, useState } from 'react';
import { Linking } from 'react-native';
import { isCalendarDate, offsetCalendarDate } from '@/domain/calendar/month';
import { toGoogleCalendarUrl } from '@/domain/google-sync/google-event';
import type { ExternalCalendarEvent } from '../external-calendars-provider';

type Result = Readonly<{ status: 'loading' | 'missing' | 'error' }>
  | Readonly<{
    status: 'ready';
    title: string;
    timeLabel: string;
    recurring: boolean;
    googleUrl: string | null;
  }>;

export type ExternalEventDetailState = Result & Readonly<{
  linkError: string | null;
  retry(): void;
  openInGoogle(): Promise<void>;
}>;

function timeLabel(event: ExternalCalendarEvent): string {
  if (event.allDay) {
    const lastDay = offsetCalendarDate(event.endsAt, -1);
    const start = format(parseISO(event.startsAt), 'yyyy年M月d日');
    const end = format(parseISO(lastDay), 'yyyy年M月d日');
    return `${event.startsAt === lastDay ? start : `${start}〜${end}`}　終日`;
  }
  const start = parseISO(event.startsAt);
  const end = parseISO(event.endsAt);
  const startLabel = format(start, 'yyyy年M月d日 HH:mm');
  if (event.startsAt === event.endsAt) return startLabel;
  const endLabel = format(end, format(start, 'yyyy-MM-dd') === format(end, 'yyyy-MM-dd') ? 'HH:mm' : 'yyyy年M月d日 HH:mm');
  return `${startLabel}〜${endLabel}`;
}

export function useExternalEventDetail({ id, calendarId, source, date, access, getEvent, revision, retryAccess }: Readonly<{
  id?: string;
  calendarId?: string;
  source?: ExternalCalendarEvent['source'];
  date?: string;
  access: 'visible' | 'hidden' | 'loading' | 'error';
  getEvent(source: ExternalCalendarEvent['source'], calendarId: string, id: string, date: string): Promise<ExternalCalendarEvent | null>;
  revision: number;
  retryAccess(): void;
}>): ExternalEventDetailState {
  const [attempt, setAttempt] = useState(0);
  const valid = Boolean(id && calendarId && source && isCalendarDate(date));
  const key = access === 'visible' && valid
    ? JSON.stringify([source, calendarId, id, date, revision, attempt]) : null;
  const [loaded, setLoaded] = useState<{ key: string; result: Result }>();
  const [failedLinkKey, setFailedLinkKey] = useState<string | null>(null);
  useEffect(() => {
    if (key === null || !source || !calendarId || !id || !isCalendarDate(date)) return;
    let active = true;
    void (async () => {
      try {
        const event = await getEvent(source, calendarId, id, date);
        if (!active) return;
        setLoaded({ key, result: event === null ? { status: 'missing' } : {
          status: 'ready', title: event.title, timeLabel: timeLabel(event), recurring: event.seriesId !== null,
          googleUrl: event.source === 'google' ? toGoogleCalendarUrl(event.link) : null,
        } });
      } catch {
        if (active) setLoaded({ key, result: { status: 'error' } });
      }
    })();
    return () => { active = false; };
  }, [calendarId, date, getEvent, id, key, source]);

  const result: Result = valid && (access === 'loading' || access === 'error') ? { status: access }
    : key === null ? { status: 'missing' }
    : loaded?.key === key ? loaded.result : { status: 'loading' };
  return {
    ...result,
    linkError: key !== null && failedLinkKey === key ? 'Google カレンダーを開けませんでした。' : null,
    retry: access === 'error' ? retryAccess : () => setAttempt((value) => value + 1),
    openInGoogle: async () => {
      if (result.status !== 'ready' || result.googleUrl === null) return;
      try {
        await Linking.openURL(result.googleUrl);
        setFailedLinkKey(null);
      } catch {
        setFailedLinkKey(key);
      }
    },
  };
}
