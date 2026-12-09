import { getCalendarEventAction, type CalendarEventActions } from '../calendar-event-actions';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { getEventColor, getEventColorText } from '@/constants/event-colors';
import { Radii, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { MonthEventSegmentViewModel, MonthWeekViewModel } from '../month-view-model';
import type { SavedCalendarEvent } from '../calendar-refresh-context';

const eventLanes = [0, 1, 2] as const;
const EVENT_MAX_HEIGHT = 22;
const EVENT_ROW_GAP = 1;
const OVERFLOW_ROW_HEIGHT = 14;

function hasHiddenEvents(week: MonthWeekViewModel): boolean {
  return week.days.some((day) => day.hiddenEventCount > 0);
}

export function getMonthWeekEventHeight(week: MonthWeekViewModel, availableHeight: number): number {
  const hasOverflow = hasHiddenEvents(week);
  const laneCount = hasOverflow ? eventLanes.length : week.segments.reduce((count, item) =>
    Math.max(count, item.lane + 1), 0);
  if (laneCount === 0) return EVENT_MAX_HEIGHT;
  const laneSpace = availableHeight - (hasOverflow ? OVERFLOW_ROW_HEIGHT : 0);
  // 整数ptに切り下げ、隣の行にはみ出さずに帯の高さを揃える。
  return Math.max(0, Math.min(EVENT_MAX_HEIGHT, Math.floor(laneSpace / laneCount - EVENT_ROW_GAP)));
}

function blockStyle(item: MonthEventSegmentViewModel) {
  return {
    left: `${(item.startWeekday / 7) * 100}%` as const,
    width: `${(item.spanDays / 7) * 100}%` as const,
  };
}

function formatJapaneseDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return `${year}年${month}月${day}日`;
}

function withOpacity(color: string, opacity: number): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return `${color}${Math.round(opacity * 255).toString(16).padStart(2, '0')}`;
  return color;
}

export function MonthWeekEventLayer({ week, onOpenDay, onEditEvent, onOpenExternalEvent, savedEvent, headerHeight, eventHeight }: Readonly<{
  week: MonthWeekViewModel;
  headerHeight: number;
  eventHeight: number | undefined;
  savedEvent?: SavedCalendarEvent | null;
  onOpenDay(date: string): void;
  onEditEvent?(id: string, originalOccurrenceDate?: string): void;
  onOpenExternalEvent?: CalendarEventActions['onOpenExternalEvent'];
}>) {
  const theme = useTheme();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const hasOverflow = hasHiddenEvents(week);

  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: headerHeight }]}>
      {eventLanes.map((lane) => (
        <View key={lane} pointerEvents="box-none" style={[styles.lane,
          eventHeight === undefined ? styles.flexLane : { height: eventHeight + EVENT_ROW_GAP }]}>
          {week.segments.filter((item) => item.lane === lane).map((item) => {
            const color = item.colorId === null ? theme.calendarEvent : getEventColor(item.colorId, scheme);
            const isOpaque = item.opacityStops.every((stop) => stop.opacity === 1);
            const hasOpaqueEnd = item.alignLabelToEnd && item.opacityStops.at(-1)?.opacity === 1;
            const eventText = item.colorId === null ? theme.calendarEventText : getEventColorText(item.colorId, scheme);
            const labelColor = isOpaque || hasOpaqueEnd ? eventText : theme.text;
            const edges = [item.startsInWeek && styles.start, item.endsInWeek && styles.end];
            const testID = `month-calendar.event-block.${item.id}`;
            const isSaved = item.externalEvent === undefined && savedEvent?.id === item.eventId
              && week.days.slice(item.startWeekday, item.startWeekday + item.spanDays).some((day) => day.date === savedEvent.date);
            const title = item.title;
            return (
              <Pressable key={item.id} testID={testID}
                accessibilityRole="button" accessibilityLabel={item.accessibilityLabel}
                onPress={getCalendarEventAction(item, { onEditEvent, onOpenExternalEvent })}
                style={({ pressed }) => [styles.block,
                  eventHeight === undefined ? styles.unmeasuredBlock : { height: eventHeight }, blockStyle(item), edges,
                  isOpaque && { backgroundColor: color }, pressed && styles.pressed]}
              >
                {!isOpaque ? <LinearGradient testID={`${testID}.gradient`}
                  accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
                  pointerEvents="none"
                  colors={item.opacityStops.map((stop) => withOpacity(color, stop.opacity)) as [string, string, ...string[]]}
                  locations={item.opacityStops.map((stop) => stop.offset) as [number, number, ...number[]]}
                  start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill}
                /> : null}
                {isSaved ? <View pointerEvents="none" testID={`${testID}.saved`}
                  style={[styles.savedOutline, edges, { borderColor: theme.calendarAccent }]} /> : null}
                <Text numberOfLines={1} style={[
                  styles.label,
                  { color: labelColor },
                  item.alignLabelToEnd && styles.labelAlignEnd,
                ]}>{item.spanDays === 1 || item.externalEvent !== undefined ? title : `${item.temporalLabel} ${title}`}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
      {hasOverflow ? (
        <View pointerEvents="box-none" style={[styles.lane,
          eventHeight === undefined ? styles.flexLane : { height: OVERFLOW_ROW_HEIGHT }]}>
          {week.days.map((day, index) => day.hiddenEventCount > 0 ? (
            <Pressable key={day.date}
              accessibilityRole="button" accessibilityLabel={`他${day.hiddenEventCount}件、${formatJapaneseDate(day.date)}の予定を開く`}
              onPress={() => onOpenDay(day.date)} style={[styles.more, { left: `${(index / 7) * 100}%` }]}
            >
              <Text numberOfLines={1} style={[styles.moreText, { color: theme.textSecondary }]}>他{day.hiddenEventCount}件</Text>
            </Pressable>
          ) : null)}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill },
  lane: { position: 'relative' },
  flexLane: { flex: 1 },
  block: {
    position: 'absolute',
    top: 0,
    paddingHorizontal: Spacing.one,
    minWidth: 0,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  unmeasuredBlock: { bottom: EVENT_ROW_GAP, maxHeight: EVENT_MAX_HEIGHT },
  pressed: { opacity: 0.65 },
  savedOutline: { ...StyleSheet.absoluteFill, borderWidth: 2 },
  start: { borderTopLeftRadius: Radii.monthEvent, borderBottomLeftRadius: Radii.monthEvent },
  end: { borderTopRightRadius: Radii.monthEvent, borderBottomRightRadius: Radii.monthEvent },
  label: { fontSize: Typography.caption, fontWeight: '600', lineHeight: 14 },
  labelAlignEnd: { textAlign: 'right' },
  more: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: '14.285714%',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  moreText: { fontSize: Typography.caption, lineHeight: 12 },
});
