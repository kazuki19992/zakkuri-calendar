import { differenceInCalendarDays, format } from 'date-fns';
import type { EventColorId } from '@/domain/calendar/event-color';
import type { ExactDuration } from '@/domain/calendar/event';
import type { EventOccurrence } from '@/domain/calendar/event-occurrence';
import { offsetCalendarDate, toCalendarDate } from '@/domain/calendar/month';
import type { ExternalCalendarEvent } from '@/features/external-calendars/external-calendars-provider';
import type { ExternalEventLocation } from './calendar-event-actions';

type ExternalDisplayEvent = Readonly<{ title: string; colorId: EventColorId }> & (
  | Readonly<{ temporalType: 'allDay' }>
  | Readonly<{ temporalType: 'exact'; startTime: string; duration: ExactDuration; elapsedMinutes: number }>
);

type ExternalCalendarOccurrence = Omit<EventOccurrence, 'event' | 'occurrenceIdentity'> & Readonly<{
  externalEvent: ExternalEventLocation;
  event: ExternalDisplayEvent;
  occurrenceIdentity: null;
}>;

export type CalendarDisplayOccurrence =
  | (EventOccurrence & Readonly<{ externalEvent?: never }>)
  | ExternalCalendarOccurrence;

export type CalendarDisplayEvent = CalendarDisplayOccurrence['event'];

export function createExternalCalendarOccurrence(
  event: ExternalCalendarEvent,
): ExternalCalendarOccurrence {
  const startDate = event.allDay ? event.startsAt : toCalendarDate(new Date(event.startsAt));
  const identity = {
    key: JSON.stringify([event.source, event.calendarId, event.id, event.startsAt]),
    eventId: event.id,
    externalEvent: { source: event.source, calendarId: event.calendarId, date: startDate },
    isRecurring: event.seriesId !== null,
    occurrenceIdentity: null,
  } as const;
  const style = { title: event.title, colorId: 'matcha' } as const;
  if (event.allDay) {
    return {
      ...identity,
      occurrenceStartDate: event.startsAt,
      occurrenceThroughDate: offsetCalendarDate(event.endsAt, -1),
      event: { ...style, temporalType: 'allDay' },
    };
  }

  const start = new Date(event.startsAt);
  const end = new Date(event.endsAt);
  const endDate = toCalendarDate(end);
  const startMinute = start.getHours() * 60 + start.getMinutes();
  const endMinute = end.getHours() * 60 + end.getMinutes()
    + (end.getSeconds() === 0 && end.getMilliseconds() === 0 ? 0 : 1);
  // 既存の時刻軸は全日が1440分。開始・終了を端末時刻で配置する。
  const wallMinutes = differenceInCalendarDays(end, start) * 1440 + endMinute - startMinute;
  const elapsedMilliseconds = end.getTime() - start.getTime();
  const duration: ExactDuration = elapsedMilliseconds === 0
    ? { type: 'instant' }
    : { type: 'fixed', minutes: Math.max(1, wallMinutes) };
  return {
    ...identity,
    occurrenceStartDate: startDate,
    occurrenceThroughDate: endMinute === 0 && startDate < endDate ? offsetCalendarDate(endDate, -1) : endDate,
    event: {
      ...style,
      temporalType: 'exact',
      startTime: format(start, 'HH:mm'),
      duration,
      elapsedMinutes: Math.ceil(elapsedMilliseconds / 60_000),
    },
  };
}
