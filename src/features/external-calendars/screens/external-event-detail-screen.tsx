import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Spacing, Typography } from '@/constants/theme';
import { EXTERNAL_CALENDAR_LABELS } from '../external-calendar-labels';
import type { ExternalCalendarEvent } from '../external-calendars-provider';
import { useTheme } from '@/hooks/use-theme';
import type { ExternalEventDetailState } from '../hooks/use-external-event-detail';

export function ExternalEventDetailScreen({ state, source, onClose }: Readonly<{
  state: ExternalEventDetailState;
  source?: ExternalCalendarEvent['source'];
  onClose(): void;
}>) {
  const theme = useTheme();
  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.background }]}>
      <View style={[styles.header, { borderBottomColor: theme.calendarBorder }]}>
        <Pressable accessibilityRole="button" onPress={onClose} style={styles.action}>
          <Text style={{ color: theme.text }}>閉じる</Text>
        </Pressable>
        <Text style={[styles.heading, { color: theme.text }]}>{source ? EXTERNAL_CALENDAR_LABELS[source] : '外部カレンダー'}</Text>
        <View style={styles.action} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {state.status === 'loading' ? (
          <ActivityIndicator accessibilityLabel="予定を読み込み中" color={theme.calendarAccent} />
        ) : state.status === 'ready' ? (
          <>
            <Text selectable accessibilityRole="header" style={[styles.title, { color: theme.text }]}>{state.title}</Text>
            <Text selectable style={[styles.body, { color: theme.text }]}>{state.timeLabel}</Text>
            {state.recurring ? <Text style={{ color: theme.textSecondary }}>繰り返し</Text> : null}
            {state.googleUrl !== null ? (
              <Pressable accessibilityRole="link" onPress={() => { void state.openInGoogle(); }} style={styles.link}>
                <Text style={[styles.body, { color: theme.calendarAccentText }]}>Google カレンダーで開く</Text>
              </Pressable>
            ) : null}
            {state.linkError !== null ? <Text accessibilityRole="alert" style={{ color: theme.danger }}>{state.linkError}</Text> : null}
          </>
        ) : (
          <>
            <Text accessibilityRole="alert" style={[styles.body, { color: theme.text }]}>
              {state.status === 'missing' ? '予定が見つかりません' : '予定を読み込めませんでした'}
            </Text>
            {state.status === 'error' ? (
              <Pressable accessibilityRole="button" onPress={state.retry} style={styles.link}>
                <Text style={{ color: theme.calendarAccentText }}>再読み込み</Text>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  header: {
    alignItems: 'center', borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: Spacing.three,
  },
  action: { alignItems: 'center', justifyContent: 'center', minHeight: 52, minWidth: 56 },
  heading: { flexShrink: 1, fontSize: Typography.row, fontWeight: '600', textAlign: 'center' },
  content: { padding: Spacing.four, paddingBottom: Spacing.five, gap: Spacing.twelve },
  title: { fontSize: Typography.display, fontWeight: '700' },
  body: { fontSize: Typography.row, lineHeight: 23 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
});
