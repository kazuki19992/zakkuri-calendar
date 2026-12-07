import type { CalendarEventActions } from '../calendar-event-actions';
import { Spacing } from '@/constants/theme';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { DayCalendarState } from '../hooks/use-day-calendar';
import { SelectedDayAgenda } from '../components/selected-day-agenda';
import { useTheme } from '@/hooks/use-theme';

export function DayCalendarScreen({ date, state, onEditEvent, onOpenExternalEvent, isPreview = false }: Readonly<{
  date: string;
  state: DayCalendarState;
  onEditEvent?(id: string, occurrenceDate?: string): void;
  onOpenExternalEvent?: CalendarEventActions['onOpenExternalEvent'];
  isPreview?: boolean;
}>) {
  const theme = useTheme();
  if (state.status === 'loading') return <View style={styles.center}><ActivityIndicator /></View>;
  if (state.status === 'error') return <View style={styles.center}><Text style={{ color: theme.text }}>予定を読み込めませんでした</Text>{isPreview ? null : <Pressable accessibilityRole="button" accessibilityLabel="再試行" onPress={state.retry}><Text style={{ color: theme.calendarAccentText }}>再試行</Text></Pressable>}</View>;
  const agenda = <SelectedDayAgenda selectedDate={date} holidayName={state.holidayName}
    holidaySupport={state.holidaySupport} items={state.items} isPreview={isPreview}
    onEditEvent={onEditEvent} onOpenExternalEvent={onOpenExternalEvent} />;
  return isPreview ? agenda : <ScrollView contentContainerStyle={styles.content}>{agenda}</ScrollView>;
}
const styles = StyleSheet.create({ center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.twelve }, content: { flexGrow: 1 } });
