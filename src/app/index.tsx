import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { CalendarSaveNotice } from '@/features/calendar/components/calendar-save-notice';
import { useSavedCalendarEvent } from '@/features/calendar/hooks/use-saved-calendar-event';
import { JapaneseHolidayProvider } from '@/data/holidays/japanese-holiday-provider';
import { useRepositories } from '@/data/sqlite/app-database-provider';
import { useCalendarRefresh } from '@/features/calendar/calendar-refresh-context';
import { useLocalCalendarMenuActions } from '@/features/calendar/hooks/use-local-calendar-menu-actions';
import { useCalendarView } from '@/features/calendar/hooks/use-calendar-view';
import { CalendarScreen } from '@/features/calendar/screens/calendar-screen';
import { CalendarDayPreview } from '@/features/calendar/components/calendar-day-preview';
import { useCalendarDayRequest } from '@/features/calendar/hooks/use-calendar-day-request';
import { useExternalCalendars } from '@/features/external-calendars/external-calendars-provider';
import { useExternalCalendarMenu } from '@/features/external-calendars/hooks/use-external-calendar-menu';
import { isCalendarDate } from '@/domain/calendar/month';

const holidayProvider = new JapaneseHolidayProvider();

export default function IndexRoute() {
  const router = useRouter();
  const params = useLocalSearchParams<{ day?: string; request?: string }>();
  const { calendars, events, settings, temporalDefinitions } = useRepositories();
  const { revision, savedEvent, acknowledgeSavedEvent, notifyChanged } = useCalendarRefresh();
  const external = useExternalCalendars();
  const menu = useExternalCalendarMenu(external, settings);
  const localMenu = useLocalCalendarMenuActions(calendars, notifyChanged);
  const canAddCalendar = external.membership === 'active' && external.membershipStatus === 'ready';
  const snapshotInput = {
    calendars,
    events,
    settings,
    temporalDefinitions,
    holidayProvider,
    refreshRevision: revision,
    ...(external.enabled ? { externalEvents: { listEvents: external.listEvents, revision: external.revision, canShow: menu.canShow, getColor: menu.getColor } } : {}),
  };
  const state = useCalendarView({
    ...snapshotInput,
    ...(isCalendarDate(params.day) ? { initialDay: params.day } : {}),
  });
  const clearRequest = useCallback(() => router.setParams({ day: undefined, request: undefined }), [router]);
  useCalendarDayRequest({ day: params.day, request: params.request, ready: state.status === 'ready' && !state.isViewModeUpdating,
    isPeriodLoading: state.isPeriodLoading, showDay: state.showDay, clearRequest });
  const revealedEvent = useSavedCalendarEvent({
    event: savedEvent, ready: state.status === 'ready' && !state.isPeriodLoading && !state.isViewModeUpdating,
    selectedDate: state.selectedDate, showDate: state.showDate, acknowledge: acknowledgeSavedEvent,
  });
  return (
    <View style={{ flex: 1 }}>
      <CalendarScreen
        state={state}
        calendars={[
          ...state.otherCalendars.map((calendar) => ({
            id: calendar.id, name: calendar.name, colorId: calendar.colorId, visible: calendar.visible,
            isBusy: localMenu.busy || state.isCalendarVisibilityUpdating,
            setVisible: (visible: boolean) => { void state.setCalendarVisible(visible, calendar.id); },
            setColor: (color: typeof calendar.colorId) => { void localMenu.setColor(calendar.id, color); },
          })),
          ...menu.calendars.map((calendar) => ({
            ...calendar,
            remove: calendar.canRemove ? () => { void menu.setRemoved(calendar.id, true); } : undefined,
            setVisible: (visible: boolean) => { void menu.setVisible(calendar.id, visible); },
            setColor: (color: typeof calendar.colorId) => { void menu.setColor(calendar.id, color); },
          })),
        ]}
        removedCalendars={menu.removedCalendars.map((calendar) => ({
          ...calendar,
          restore: () => { void menu.setRemoved(calendar.id, false); },
        }))}
        calendarMenuError={localMenu.error ?? menu.error}
        onRetryCalendarMenu={menu.retryLoad}
        onCreateCalendar={canAddCalendar ? localMenu.create : undefined}
        onOpenExternalSettings={canAddCalendar ? () => router.push('/settings/external-calendars') : undefined}
        isAddingCalendar={localMenu.busy}
        savedEvent={revealedEvent}
        onAddEvent={(date) => router.push({ pathname: '/events/new', params: { date } })}
        onEditEvent={(id, occurrenceDate) => router.push({
          pathname: '/events/detail/[id]',
          params: occurrenceDate === undefined ? { id } : { id, occurrenceDate },
        })}
        onOpenExternalEvent={(id, location) => router.push({
          pathname: '/events/external/[id]', params: { id, ...location },
        })}
        onCreateExactAt={(date, startTime) => router.push({ pathname: '/events/new', params: { date, startTime, temporalType: 'exact' } })}
        onOpenSettings={() => router.push('/settings')}
        renderDayPreview={(date) => <CalendarDayPreview date={date}
          input={snapshotInput} />}
      />
      {revealedEvent ? <CalendarSaveNotice /> : null}
    </View>
  );
}
