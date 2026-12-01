import type { ExternalCalendarEvent } from './external-calendars-provider';

export const EXTERNAL_CALENDAR_LABELS: Record<ExternalCalendarEvent['source'], string> = {
  google: 'Google カレンダー',
  apple: '端末のカレンダー',
};
