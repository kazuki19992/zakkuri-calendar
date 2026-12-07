import { useCallback } from 'react';
import type { ExternalCalendarEvent, useExternalCalendars } from '../external-calendars-provider';

export function useExternalCalendarVisibility({
  enabled, membership, google, applePermission, appleCalendars, appleCalendarIds,
}: Pick<ReturnType<typeof useExternalCalendars>,
  'enabled' | 'membership' | 'google' | 'applePermission' | 'appleCalendars' | 'appleCalendarIds'>) {
  const googleCalendarId = google.kind === 'connected' ? google.calendarId : null;
  return useCallback((source: ExternalCalendarEvent['source'], calendarId: string) => {
    if (!enabled || membership !== 'active') return false;
    if (source === 'google') return calendarId === googleCalendarId;
    return applePermission === 'granted' && appleCalendarIds.includes(calendarId)
      && appleCalendars.some(({ id }) => id === calendarId);
  }, [enabled, membership, googleCalendarId, applePermission, appleCalendars, appleCalendarIds]);
}
