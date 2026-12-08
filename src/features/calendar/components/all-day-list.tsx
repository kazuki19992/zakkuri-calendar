import { getCalendarEventAction, type CalendarEventActions } from '../calendar-event-actions';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Radii, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { CalendarEventColorDot } from './calendar-event-color-dot';
import type { TwoDayViewModel } from '../two-day-view-model';

export function AllDayList({ day, reduceMotion, onClose, onEditEvent, onOpenExternalEvent }: Readonly<{
  day: TwoDayViewModel;
  reduceMotion: boolean;
  onClose(): void;
  onEditEvent?(id: string, originalOccurrenceDate?: string): void;
  onOpenExternalEvent?: CalendarEventActions['onOpenExternalEvent'];
}>) {
  const theme = useTheme();

  return <Modal transparent statusBarTranslucent navigationBarTranslucent animationType={reduceMotion ? 'none' : 'fade'} onRequestClose={onClose}>
    <SafeAreaView style={styles.overlay}>
      <Pressable accessible={false} onPress={onClose} style={[StyleSheet.absoluteFill, { backgroundColor: theme.calendarBackdrop }]} />
      <View testID="all-day-list.panel" accessibilityViewIsModal style={[styles.panel, { backgroundColor: theme.calendarOverlay }]}>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.heading, { color: theme.text }]}>{day.dateLabel}の終日予定</Text>
          <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}>
            <Text style={{ color: theme.calendarAccentText }}>閉じる</Text>
          </Pressable>
        </View>
        <ScrollView>
          {day.allDayItems.map((item) => {
            const content = <>
              <View style={styles.titleRow}>
                {item.colorId && item.colorId !== 'holiday' ? <CalendarEventColorDot colorId={item.colorId} /> : null}
                <Text style={[styles.title, { color: item.kind === 'holiday' ? theme.calendarHoliday : theme.text,
                  fontWeight: item.kind !== 'holiday' ? '700' : '400' }]}>{item.title}</Text>
              </View>
              <Text style={{ color: theme.textSecondary }}>{item.temporalLabel}</Text>
            </>;
            const style = [styles.item, { borderColor: theme.calendarBorder }];
            const onPress = getCalendarEventAction(item, { onEditEvent, onOpenExternalEvent });
            return item.isInteractive && onPress !== undefined ? <Pressable key={item.id} style={style}
              accessibilityRole="button" accessibilityLabel={item.accessibilityLabel}
              onPress={() => {
                onClose();
                onPress();
              }}>{content}</Pressable>
              : <View key={item.id} style={style} accessible accessibilityRole="text" accessibilityLabel={item.accessibilityLabel}>{content}</View>;
          })}
        </ScrollView>
      </View>
    </SafeAreaView>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'center', padding: Spacing.four },
  panel: { alignSelf: 'center', width: '100%', maxWidth: 480, maxHeight: '80%', borderRadius: Radii.large, paddingHorizontal: Spacing.three },
  header: { flexDirection: 'row', alignItems: 'center' },
  heading: { flex: 1, fontSize: Typography.row, fontWeight: '600' },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  title: { flexShrink: 1 },
  close: { minWidth: 44, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  item: { minHeight: 44, paddingVertical: Spacing.two, justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth },
});
