import { EXTERNAL_CALENDAR_LABELS } from '@/features/external-calendars/external-calendar-labels';
import type { ExternalCalendarEvent } from '@/features/external-calendars/external-calendars-provider';

export type ExternalEventLocation = Readonly<Pick<ExternalCalendarEvent, 'source' | 'calendarId'> & { date: string }>;

export type CalendarEventActions = Readonly<{
  onEditEvent?(id: string, originalOccurrenceDate?: string): void;
  onOpenExternalEvent?(id: string, location: ExternalEventLocation): void;
}>;

type CalendarEventSelection = Readonly<{
  eventId: string | null;
  originalOccurrenceDate?: string;
  externalEvent?: ExternalEventLocation;
}>;

export function getCalendarEventAction(
  { eventId, originalOccurrenceDate, externalEvent }: CalendarEventSelection,
  { onEditEvent, onOpenExternalEvent }: CalendarEventActions,
): (() => void) | undefined {
  if (eventId === null) return undefined;
  if (externalEvent !== undefined) {
    return onOpenExternalEvent === undefined ? undefined : () => onOpenExternalEvent(eventId, externalEvent);
  }
  if (onEditEvent === undefined) return undefined;
  return originalOccurrenceDate === undefined
    ? () => onEditEvent(eventId)
    : () => onEditEvent(eventId, originalOccurrenceDate);
}

export function calendarEventSourceLabel(location?: ExternalEventLocation): string | null {
  return location === undefined ? null : EXTERNAL_CALENDAR_LABELS[location.source];
}

export function calendarEventDisplayTitle(
  item: Pick<CalendarEventSelection, 'externalEvent'> & { title: string },
  compact = false,
): string {
  if (item.externalEvent === undefined) return item.title;
  const label = item.externalEvent.source === 'apple' ? '端末' : compact ? 'G' : 'Google';
  return `${label} · ${item.title}`;
}
