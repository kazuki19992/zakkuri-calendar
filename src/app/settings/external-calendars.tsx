import { useExternalCalendars } from '@/features/external-calendars/external-calendars-provider';
import { ExternalCalendarsSettingsScreen } from '@/features/external-calendars/screens/external-calendars-settings-screen';

export default function ExternalCalendarsSettingsRoute() {
  return <ExternalCalendarsSettingsScreen state={useExternalCalendars()} />;
}
