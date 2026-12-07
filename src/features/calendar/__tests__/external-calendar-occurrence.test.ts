import { createExternalCalendarOccurrence } from '../external-calendar-occurrence';
import { createDayTimelineItems } from '../timeline-layout';

const inNewYork = Intl.DateTimeFormat().resolvedOptions().timeZone === 'America/New_York';
const zoned = inNewYork ? it : it.skip;

function timelineItem(date: string, startsAt: string, endsAt: string) {
  const occurrence = createExternalCalendarOccurrence({
    source: 'google',
    calendarId: 'calendar',
    id: 'event',
    title: '外部予定',
    allDay: false,
    startsAt,
    endsAt,
    seriesId: null,
    link: null,
  });
  const [item] = createDayTimelineItems({
    date,
    occurrences: [occurrence],
    definitions: new Map(),
    undeterminedFadeMinutes: 120,
  });
  return item;
}

describe('外部予定のタイムライン表示', () => {
  zoned.each([
    ['夏時間開始', '2026-03-08', '01:30:00-05:00', '03:30:00-04:00', 90, 210, '01:30・60分'],
    ['夏時間終了', '2026-11-01', '01:50:00-04:00', '01:10:00-05:00', 110, 111, '01:50・20分'],
  ])('%sをまたぐ予定の描画位置を維持し、経過時間を表示する', (
    _, date, startTime, endTime, startMinute, endMinute, temporalLabel,
  ) => {
    const item = timelineItem(date, `${date}T${startTime}`, `${date}T${endTime}`);
    expect(item).toMatchObject({ startMinute, endMinute });
    expect(item.temporalLabel).toBe(temporalLabel);
    expect(item.accessibilityLabel).toContain(temporalLabel);
  });

  it('日をまたぐ1分未満の予定を前日から継続する1分の予定として表示する', () => {
    const item = timelineItem(
      '2026-01-16',
      new Date(2026, 0, 15, 23, 59, 40).toISOString(),
      new Date(2026, 0, 16, 0, 0, 20).toISOString(),
    );

    expect(item).toMatchObject({ startMinute: 0, endMinute: 1, continuesFromPreviousDay: true });
    expect(item.temporalLabel).toBe('23:59・1分');
  });
});
