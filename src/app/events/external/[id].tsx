import { useLocalSearchParams, useRouter } from 'expo-router';
import { useExternalCalendars } from '@/features/external-calendars/external-calendars-provider';
import { useExternalCalendarVisibility } from '@/features/external-calendars/hooks/use-external-calendar-visibility';
import { useExternalEventDetail } from '@/features/external-calendars/hooks/use-external-event-detail';
import { ExternalEventDetailScreen } from '@/features/external-calendars/screens/external-event-detail-screen';

export default function ExternalEventDetailRoute() {
  const router = useRouter();
  const { id, source: rawSource, calendarId, date } = useLocalSearchParams<{
    id: string; source?: string; calendarId?: string; date?: string;
  }>();
  const source = rawSource === 'google' || rawSource === 'apple' ? rawSource : undefined;
  const external = useExternalCalendars();
  const canShow = useExternalCalendarVisibility(external);
  const state = useExternalEventDetail({
    id, source, calendarId, date, getEvent: external.getEvent, revision: external.revision,
    visible: source !== undefined && typeof calendarId === 'string' && typeof id === 'string' && canShow(source, calendarId),
  });
  return <ExternalEventDetailScreen state={state} source={source} onClose={router.back} />;
}
