import { getCalendarEventAction, type CalendarEventActions } from '../calendar-event-actions';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, useColorScheme, View } from 'react-native';
import { getEventColor, getEventColorText } from '@/constants/event-colors';
import { Radii, Spacing, Typography } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { MonthEventSegmentViewModel, MonthWeekViewModel } from '../month-view-model';
import type { SavedCalendarEvent } from '../calendar-refresh-context';

const eventLanes = [0, 1, 2] as const;
const EVENT_HEIGHT = 15;
const EVENT_LABEL_LINE_HEIGHT = 14;
const EVENT_ROW_GAP = 1;
const EVENT_LANE_HEIGHT = EVENT_HEIGHT + EVENT_ROW_GAP;
const OVERFLOW_LINE_HEIGHT = 12;
const OVERFLOW_ROW_PADDING = 2;

function getVisibleLaneCount(availableHeight: number): number {
  return Math.max(0, Math.min(eventLanes.length, Math.floor(availableHeight / EVENT_LANE_HEIGHT)));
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

export function MonthWeekEventLayer({ week, onOpenDay, onEditEvent, onOpenExternalEvent, savedEvent, headerHeight, availableHeight, fontScale }: Readonly<{
  week: MonthWeekViewModel;
  headerHeight: number;
  availableHeight?: number;
  fontScale: number;
  savedEvent?: SavedCalendarEvent | null;
  onOpenDay(date: string): void;
  onEditEvent?(id: string, originalOccurrenceDate?: string): void;
  onOpenExternalEvent?: CalendarEventActions['onOpenExternalEvent'];
}>) {
  const theme = useTheme();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  // AndroidのTextでは倍率上限が行高に適用されないため、文字と行高に同じ倍率を明示する。
  const labelScale = Math.min(fontScale, EVENT_HEIGHT / EVENT_LABEL_LINE_HEIGHT);
  const labelSize = { fontSize: Typography.caption * labelScale, lineHeight: EVENT_LABEL_LINE_HEIGHT * labelScale };
  // 「他N件」はTextが適用する文字倍率に合わせて行の高さを確保する。
  const overflowRowHeight = Math.ceil((OVERFLOW_LINE_HEIGHT + OVERFLOW_ROW_PADDING) * Math.max(1, fontScale));
  const laneSpace = availableHeight ?? Infinity;
  const maxVisibleLanes = getVisibleLaneCount(laneSpace + EVENT_ROW_GAP);
  const hasOverflow = week.days.some((day) => day.hiddenEventCount > 0)
    || week.segments.some((item) => item.lane >= maxVisibleLanes);
  // 省略が必要な週は、件数表示を置く分も引いてから帯の本数を決める。
  const visibleLanes = hasOverflow ? getVisibleLaneCount(laneSpace - overflowRowHeight) : maxVisibleLanes;
  const hiddenSegments = week.segments.filter((item) => item.lane >= visibleLanes);

  return (
    <View pointerEvents="box-none" style={[styles.layer, { top: headerHeight }]}>
      {eventLanes.slice(0, visibleLanes).map((lane) => (
        <View key={lane} pointerEvents="box-none" style={[styles.lane, styles.eventLane]}>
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
                style={({ pressed }) => [styles.block, blockStyle(item), edges,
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
                <Text numberOfLines={1} allowFontScaling={false} style={[
                  styles.label,
                  labelSize,
                  { color: labelColor },
                  item.alignLabelToEnd && styles.labelAlignEnd,
                ]}>{item.spanDays === 1 || item.externalEvent !== undefined ? title : `${item.temporalLabel} ${title}`}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
      {hasOverflow ? (
        <View pointerEvents="box-none" style={[styles.lane, { height: overflowRowHeight }]}>
          {week.days.map((day, index) => {
            const hiddenCount = day.hiddenEventCount + hiddenSegments.filter((item) =>
              item.startWeekday <= index && index < item.startWeekday + item.spanDays).length;
            if (hiddenCount === 0) return null;
            return (
              <Pressable key={day.date}
                accessibilityRole="button" accessibilityLabel={`他${hiddenCount}件、${formatJapaneseDate(day.date)}の予定を開く`}
                onPress={() => onOpenDay(day.date)} style={[styles.more, { left: `${(index / 7) * 100}%` }]}
              >
                <Text numberOfLines={1} style={[styles.moreText, { color: theme.textSecondary }]}>他{hiddenCount}件</Text>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  layer: { ...StyleSheet.absoluteFill },
  lane: { position: 'relative' },
  eventLane: { height: EVENT_LANE_HEIGHT },
  block: {
    position: 'absolute',
    top: 0,
    height: EVENT_HEIGHT,
    paddingHorizontal: Spacing.one,
    minWidth: 0,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  pressed: { opacity: 0.65 },
  savedOutline: { ...StyleSheet.absoluteFill, borderWidth: 2 },
  start: { borderTopLeftRadius: Radii.monthEvent, borderBottomLeftRadius: Radii.monthEvent },
  end: { borderTopRightRadius: Radii.monthEvent, borderBottomRightRadius: Radii.monthEvent },
  label: { fontWeight: '600', includeFontPadding: false },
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
  moreText: { fontSize: Typography.caption, lineHeight: OVERFLOW_LINE_HEIGHT },
});
