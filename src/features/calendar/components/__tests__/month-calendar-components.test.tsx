import { fireEvent, render, userEvent } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';
import type { ReactNode } from 'react';
import type { ViewProps } from 'react-native';
import { getContrastRatio, getEventColorText } from '@/constants/event-colors';
import { Colors, Radii } from '@/constants/theme';
import type { MonthDayViewModel, MonthWeekViewModel } from '../../month-view-model';
import { CalendarLoadState } from '../calendar-load-state';
import { MonthDayCell } from '../month-day-cell';
import { MonthGrid } from '../month-grid';
import { SelectedDayAgenda } from '../selected-day-agenda';

jest.mock('@/global.css', () => ({}));
jest.mock('expo-router', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    // iOSのプレビュー表示はネイティブに任せ、渡した背景色だけを検証する。
    Link: Object.assign(({ children, ...props }: { children: ReactNode } & ViewProps) => (
      <View {...props}>{children}</View>
    ), {
      Trigger: ({ children }: { children: ReactNode }) => children,
      Preview: ({ style }: ViewProps) => <View testID="month-calendar.link-preview" style={style} />,
    }),
  };
});

function createDays(): readonly MonthDayViewModel[] {
  const start = new Date(Date.UTC(2026, 7, 31));
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(start.getUTCDate() + index);
    const value = date.toISOString().slice(0, 10);
    return {
      date: value,
      dayNumber: date.getUTCDate(),
      weekday: date.getUTCDay(),
      isCurrentMonth: date.getUTCMonth() === 8,
      isToday: value === '2026-09-08',
      isSelected: value === '2026-09-21',
      hasEvents: value === '2026-09-21',
      holidaySupport: 'available',
      holidayName: value === '2026-09-21' ? '敬老の日' : null,
      accessibilityLabel:
        value === '2026-09-21'
          ? '2026年9月21日、敬老の日、選択中、予定あり'
          : `2026年${date.getUTCMonth() + 1}月${date.getUTCDate()}日`,
    };
  });
}

function createWeeks(days: readonly MonthDayViewModel[]): readonly MonthWeekViewModel[] {
  return Array.from({ length: 6 }, (_, weekIndex) => ({
    days: days.slice(weekIndex * 7, weekIndex * 7 + 7).map((day) => ({ ...day, hiddenEventCount: day.date === '2026-09-21' ? 1 : 0 })),
    segments: weekIndex === 3 ? [{
      id: 'series-1:recurrence:2026-09-21', eventId: 'series-1', originalOccurrenceDate: '2026-09-21',
      weekIndex, lane: 0, startWeekday: 0, spanDays: 3, position: 'start' as const, startsInWeek: true, endsInWeek: true,
      continuesFromPreviousWeek: false, continuesToNextWeek: false, colorId: 'red' as const,
      title: '通院', temporalLabel: '10:00', accessibilityLabel: '通院、10:00、繰り返し予定',
      isFuzzyRange: false, alignLabelToEnd: false, opacityStops: [{ offset: 0, opacity: 1 }, { offset: 1, opacity: 1 }],
    }] : [],
  }));
}

describe('独自月カレンダー表示', () => {
  it('月表示の日付セル内に祝日名を表示し、週の境界を引く', async () => {
    const days = createDays();
    const view = await render(<MonthGrid days={days} weekModels={createWeeks(days)}
      onSelectDate={jest.fn()} onOpenDay={jest.fn()} />);
    expect(view.getByText('敬老の日')).toBeOnTheScreen();
    expect(StyleSheet.flatten(view.getAllByTestId('month-calendar.week')[0].props.style).borderBottomWidth)
      .toBeGreaterThan(0);
  });

  it('日曜始まりの曜日見出しと土日色を実曜日に合わせる', async () => {
    const days = createDays();
    const sunday = { ...days[0], date: '2026-08-30', weekday: 0 };
    const view = await render(<MonthGrid days={[sunday, ...days.slice(0, 41)]} onSelectDate={jest.fn()} />);
    const labels = view.getAllByTestId('month-calendar.weekday');
    expect(labels.map((label) => label.props.children)).toEqual(['日', '月', '火', '水', '木', '金', '土']);
    expect(StyleSheet.flatten(labels[0].props.style).color).toBe(Colors.light.calendarHoliday);
    expect(StyleSheet.flatten(labels[6].props.style).color).toBe(Colors.light.calendarSaturday);
  });
  it('日付数字と他N件は1日ビューを開き、予定blockは発生回を編集する', async () => {
    const days = createDays();
    const onOpenDay = jest.fn();
    const onEditEvent = jest.fn();
    const user = userEvent.setup();
    const platform = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'android' });
    const view = await render(<MonthGrid days={days} weekModels={createWeeks(days)} onSelectDate={jest.fn()} onOpenDay={onOpenDay} onEditEvent={onEditEvent} />);

    await user.press(view.getByRole('button', { name: '2026年9月21日、敬老の日、選択中、予定ありを開く' }));
    await user.press(view.getByRole('button', { name: '他1件、2026年9月21日の予定を開く' }));
    await user.press(view.getByRole('button', { name: '通院、10:00、繰り返し予定' }));

    expect(onOpenDay).toHaveBeenNthCalledWith(1, '2026-09-21');
    expect(onOpenDay).toHaveBeenNthCalledWith(2, '2026-09-21');
    expect(onEditEvent).toHaveBeenCalledWith('series-1', '2026-09-21');
    expect(onOpenDay).toHaveBeenCalledTimes(2);
    expect(view.getByRole('button', { name: '通院、10:00、繰り返し予定' }).props.hitSlop).toBeUndefined();
    Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
  });

  it('単日予定の角丸は週の中の帯の件数にかかわらず固定する', async () => {
    const days = createDays();
    const weeks = createWeeks(days).map((week) => ({
      ...week, segments: week.segments.map((item) => ({ ...item, spanDays: 1 })),
    }));
    const renderGrid = (weekModels: readonly MonthWeekViewModel[]) =>
      <MonthGrid days={days} weekModels={weekModels} onSelectDate={jest.fn()} onOpenDay={jest.fn()} />;
    const view = await render(renderGrid(weeks));
    const id = 'month-calendar.event-block.series-1:recurrence:2026-09-21';
    const radii = {
      borderTopLeftRadius: 4, borderTopRightRadius: 4, borderBottomLeftRadius: 4, borderBottomRightRadius: 4,
    };
    expect(view.getByTestId(id)).toHaveStyle(radii);

    const busyWeeks = weeks.map((week) => ({
      ...week, segments: [...week.segments, ...week.segments.map((item) => ({ ...item, id: 'other-event', lane: 1 as const }))],
    }));
    await view.rerender(renderGrid(busyWeeks));
    expect(view.getByTestId(id)).toHaveStyle(radii);
  });

  it('祝日や予定の密度が異なる月に切り替えても予定帯の高さを15ptに保つ', async () => {
    const days = createDays();
    const originalWeeks = createWeeks(days);
    const [event] = originalWeeks[3].segments;
    const weeks = originalWeeks.map((week, index) => {
      if (index === 0) return { ...week, segments: [{ ...event, id: 'ordinary-week', weekIndex: 0 }] };
      if (index === 3) return {
        ...week,
        days: week.days.map((day) => ({ ...day, hiddenEventCount: 0 })),
        segments: [event, ...[1, 2].map((lane) => ({ ...event, id: `holiday-week-${lane}`, lane }))],
      };
      return week;
    });
    const renderGrid = (models: readonly MonthWeekViewModel[]) =>
      <MonthGrid days={days} weekModels={models} onSelectDate={jest.fn()} onOpenDay={jest.fn()} />;
    const view = await render(renderGrid(weeks));
    const firstWeek = view.getAllByTestId('month-calendar.week')[0];
    const setWeekHeight = (height: number) => fireEvent(firstWeek, 'layout', { nativeEvent: { layout: { height } } });
    const ordinaryBlock = view.getByTestId('month-calendar.event-block.ordinary-week');
    const lastHolidayBlock = view.getByTestId('month-calendar.event-block.holiday-week-2');

    await setWeekHeight(88);
    expect(ordinaryBlock).toHaveStyle({ height: 15 });
    expect(lastHolidayBlock).toHaveStyle({ height: 15 });
    expect(view.queryByRole('button', { name: /^他/ })).toBeNull();

    await view.rerender(renderGrid(originalWeeks));
    await setWeekHeight(132);
    expect(view.getByTestId('month-calendar.event-block.series-1:recurrence:2026-09-21')).toHaveStyle({ height: 15 });
  });

  it.each([
    { fontScale: 1, overflowHeight: 14, fontSize: 12, lineHeight: 14 },
    { fontScale: 1.5, overflowHeight: 21, fontSize: 12 * (15 / 14), lineHeight: 15 },
  ])('文字倍率$fontScaleを他N件の予約高に反映し、予定帯のタイトルに15pt以内の行高を渡す',
  async ({ fontScale, overflowHeight, fontSize, lineHeight }) => {
    const native = jest.requireActual<typeof import('react-native')>('react-native');
    const dimensions = jest.spyOn(native, 'useWindowDimensions')
      .mockReturnValue({ width: 430, height: 932, scale: 3, fontScale });
    try {
      const days = createDays();
      const view = await render(<MonthGrid days={days} weekModels={createWeeks(days)}
        onSelectDate={jest.fn()} onOpenDay={jest.fn()} />);
      await fireEvent(view.getAllByTestId('month-calendar.week')[0], 'layout', {
        nativeEvent: { layout: { height: 114 } },
      });

      const overflowButton = view.getByRole('button', { name: '他1件、2026年9月21日の予定を開く' });
      expect(overflowButton.parent).toHaveStyle({ height: overflowHeight });
      expect(view.getByTestId('month-calendar.event-block.series-1:recurrence:2026-09-21')).toHaveStyle({ height: 15 });
      const eventTitle = view.getByText('10:00 通院');
      expect(eventTitle.props.allowFontScaling).toBe(false);
      expect(eventTitle).toHaveStyle({ lineHeight, fontSize });
    } finally {
      dimensions.mockRestore();
    }
  });

  it('収まらない予定帯を、またがる日ごとの他N件へ加える', async () => {
    const days = createDays();
    const weeks = createWeeks(days).map((week, index) => index === 3 ? {
      ...week,
      segments: [...week.segments, { ...week.segments[0], id: 'second', lane: 1 },
        { ...week.segments[0], id: 'third', lane: 2 }],
    } : week);
    const openDay = jest.fn();
    const view = await render(<MonthGrid days={days} weekModels={weeks} onSelectDate={jest.fn()} onOpenDay={openDay} />);
    await fireEvent(view.getAllByTestId('month-calendar.week')[0], 'layout', {
      nativeEvent: { layout: { height: 100 } },
    });

    expect(view.getByTestId('month-calendar.event-block.second')).toHaveStyle({ height: 15 });
    expect(view.queryByTestId('month-calendar.event-block.third')).toBeNull();
    expect(view.getByRole('button', { name: '他2件、2026年9月21日の予定を開く' })).toBeOnTheScreen();
    await fireEvent.press(view.getByRole('button', { name: '他1件、2026年9月22日の予定を開く' }));
    expect(openDay).toHaveBeenCalledWith('2026-09-22');
    expect(view.queryByRole('button', { name: /2026年9月24日の予定を開く$/ })).toBeNull();
  });

  it('不透明な月表示の予定帯は指定色で塗り、週をまたぐ辺の角を丸めない', async () => {
    const days = createDays();
    const weeks = createWeeks(days).map((week) => ({
      ...week,
      segments: week.segments.map((item) => ({ ...item, startsInWeek: false, continuesFromPreviousWeek: true })),
    }));
    const view = await render(<MonthGrid days={days} weekModels={weeks} onSelectDate={jest.fn()} onOpenDay={jest.fn()} />);
    const blockId = 'month-calendar.event-block.series-1:recurrence:2026-09-21';
    const blockStyle = StyleSheet.flatten(view.getByTestId(blockId).props.style);

    expect(blockStyle).toMatchObject({
      backgroundColor: '#b02020',
      borderTopRightRadius: 4,
      borderBottomRightRadius: 4,
    });
    expect(blockStyle.borderTopLeftRadius ?? 0).toBe(0);
    expect(view.queryByTestId(`${blockId}.gradient`, { includeHiddenElements: true })).toBeNull();
    expect(StyleSheet.flatten(view.getByText('10:00 通院').props.style).color).toBe(getEventColorText('tomato', 'light'));
  });

  it('あさつゆの不透明な予定帯と文字のコントラスト比は4.5以上にする', async () => {
    const days = createDays();
    const weeks = createWeeks(days).map((week) => ({
      ...week,
      segments: week.segments.map((item) => ({ ...item, colorId: 'asatsuyu' as const })),
    }));
    const view = await render(<MonthGrid days={days} weekModels={weeks} onSelectDate={jest.fn()} onOpenDay={jest.fn()} />);
    const block = view.getByTestId('month-calendar.event-block.series-1:recurrence:2026-09-21');
    const { backgroundColor } = StyleSheet.flatten(block.props.style);
    const { color } = StyleSheet.flatten(view.getByText('10:00 通院').props.style);

    expect(getContrastRatio(backgroundColor, color)).toBeGreaterThanOrEqual(4.5);
  });

  it('今週中の予定は帯の右端に文字を置き、文字の下にもグラデーションを表示する', async () => {
    const days = createDays();
    const weeks = createWeeks(days).map((week) => ({
      ...week,
      segments: week.segments.map((item) => ({
        ...item,
        temporalLabel: '今週中',
        isFuzzyRange: true,
        alignLabelToEnd: true,
        opacityStops: [{ offset: 0, opacity: 0 }, { offset: 1, opacity: 1 }],
      })),
    }));
    const view = await render(<MonthGrid days={days} weekModels={weeks} onSelectDate={jest.fn()} onOpenDay={jest.fn()} />);
    const labelStyle = StyleSheet.flatten(view.getByText('今週中 通院').props.style);

    expect(labelStyle.textAlign).toBe('right');
    expect(labelStyle.backgroundColor).toBeUndefined();
    expect(view.getByTestId('month-calendar.event-block.series-1:recurrence:2026-09-21.gradient', {
      includeHiddenElements: true,
    })).toBeOnTheScreen();
  });

  it('選択日の発生回をタップすると表示keyではなく元シリーズIDを渡す', async () => {
    const onEditEvent = jest.fn();
    const user = userEvent.setup();
    const view = await render(
      <SelectedDayAgenda
        selectedDate="2026-09-21"
        holidayName={null}
        holidaySupport="available"
        items={[{
          id: 'series-1:recurrence:2026-09-21',
          eventId: 'series-1',
          originalOccurrenceDate: '2026-09-21',
          title: '通院',
          temporalLabel: '10:00',
          accessibilityLabel: '通院、10:00、繰り返し予定',
        }]}
        onEditEvent={onEditEvent}
      />,
    );

    await user.press(view.getByRole('button', { name: '通院、10:00、繰り返し予定' }));

    expect(onEditEvent).toHaveBeenCalledWith('series-1', '2026-09-21');
  });

  it('月曜日から日曜日の見出しと7列6行の日付を表示して選択できる', async () => {
    const onSelectDate = jest.fn();
    const user = userEvent.setup();
    const view = await render(<MonthGrid days={createDays()} onSelectDate={onSelectDate} />);

    expect(view.getAllByTestId('month-calendar.weekday').map((item) => item.props.children)).toEqual([
      '月', '火', '水', '木', '金', '土', '日',
    ]);
    expect(view.getAllByTestId('month-calendar.week')).toHaveLength(6);
    expect(view.getAllByRole('button')).toHaveLength(42);
    await user.press(view.getByLabelText('2026年9月21日、敬老の日、選択中、予定あり'));
    expect(onSelectDate).toHaveBeenCalledWith('2026-09-21');
  });

  it('iOSプレビュー用Linkを含め7列を画面幅へ均等配分する', async () => {
    const platform = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    try {
      const view = await render(<MonthGrid days={createDays()} onSelectDate={jest.fn()}
        onOpenDay={jest.fn()} />);

      expect(StyleSheet.flatten(view.getByTestId('month-calendar').props.style)).toMatchObject({
        alignSelf: 'stretch',
        width: '100%',
      });
      const dayLink = view.getByTestId('month-calendar.day-link.2026-09-08');
      expect(StyleSheet.flatten(dayLink.props.style)).toMatchObject({
        flex: 1, flexBasis: 0, minWidth: 0,
      });
      const dayButton = view.getByRole('button', { name: '2026年9月8日を開く' });
      expect(StyleSheet.flatten(dayButton.props.style)).toMatchObject({
        flex: 1, alignItems: 'center', justifyContent: 'flex-start', paddingTop: 2,
      });
      expect(StyleSheet.flatten(view.getByTestId('month-calendar.day-circle.2026-09-08').props.style))
        .toMatchObject({ backgroundColor: Colors.light.calendarAccent, borderRadius: Radii.full });
      expect(StyleSheet.flatten(view.getAllByTestId('month-calendar.link-preview')[0].props.style).backgroundColor)
        .toBe(Colors.light.background);
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    }
  });

  it('iOSの通常タップでも画面をpushせず対象日の切替callbackを一度呼ぶ', async () => {
    const onOpenDay = jest.fn();
    const onSelectDate = jest.fn();
    const platform = Platform.OS;
    Object.defineProperty(Platform, 'OS', { configurable: true, value: 'ios' });
    try {
      const view = await render(<MonthGrid days={createDays()} onSelectDate={onSelectDate} onOpenDay={onOpenDay} />);
      await userEvent.setup().press(view.getByRole('button', { name: '2026年9月21日、敬老の日、選択中、予定ありを開く' }));
      expect(onOpenDay).toHaveBeenCalledTimes(1);
      expect(onOpenDay).toHaveBeenCalledWith('2026-09-21');
      expect(onSelectDate).not.toHaveBeenCalled();
      const link = view.getByTestId('month-calendar.day-link.2026-09-21').children[0];
      expect(typeof link).not.toBe('string');
      if (typeof link !== 'string') {
        expect(link.props.asChild).toBe(true);
        expect(link.props.href).toEqual({ pathname: '/calendar/day/[date]', params: { date: '2026-09-21', request: expect.any(String) } });
      }
    } finally {
      Object.defineProperty(Platform, 'OS', { configurable: true, value: platform });
    }
  });

  it('選択日を読み上げ状態と淡い背景で示し、操作領域を44pt以上にする', async () => {
    const day = createDays().find((item) => item.date === '2026-09-21');
    if (day === undefined) throw new Error('テスト用の日付がありません');
    const view = await render(<MonthDayCell day={day} onPress={jest.fn()} />);

    expect(view.getByRole('button').props.accessibilityState).toEqual({ selected: true });
    expect(StyleSheet.flatten(view.getByRole('button').props.style)).toMatchObject({
      minHeight: 44,
      minWidth: 44,
      backgroundColor: Colors.light.backgroundSelected,
    });
    expect(StyleSheet.flatten(view.getByRole('button').props.style).borderRadius).toBeUndefined();
  });

  it('今日の日付数字を円形アクセントで示す', async () => {
    const day = createDays().find((item) => item.date === '2026-09-08');
    if (day === undefined) throw new Error('テスト用の日付がありません');
    const view = await render(<MonthDayCell day={day} onPress={jest.fn()} />);

    expect(StyleSheet.flatten(view.getByTestId('month-calendar.day-circle.2026-09-08').props.style))
      .toMatchObject({
        width: 30,
        height: 30,
        borderRadius: Radii.full,
        backgroundColor: Colors.light.calendarAccent,
      });
    expect(StyleSheet.flatten(view.getByText('8').props.style).color).toBe(Colors.light.calendarEventText);
  });

  it('相対予定を点ではなく破線の期間バーで示す', async () => {
    const baseDay = createDays().find((item) => item.date === '2026-09-21');
    if (baseDay === undefined) throw new Error('テスト用の日付がありません');
    const view = await render(<MonthDayCell day={{
      ...baseDay,
      hasFixedEvents: false,
      hasFuzzyRangeEvents: true,
    }} onPress={jest.fn()} />);

    expect(StyleSheet.flatten(view.getByTestId(
      'month-calendar.event-dot.2026-09-21',
      { includeHiddenElements: true },
    ).props.style).opacity)
      .toBe(0);
    const rangeBarStyle = StyleSheet.flatten(view.getByTestId(
      'month-calendar.fuzzy-range-bar.2026-09-21',
      { includeHiddenElements: true },
    ).props.style);
    expect(rangeBarStyle).toMatchObject({ borderStyle: 'dashed' });
    expect(rangeBarStyle.opacity).toBeUndefined();
  });

  it('選択日の相対予定を期間ラベル付きの破線項目で示す', async () => {
    const view = await render(<SelectedDayAgenda
      selectedDate="2026-09-21"
      holidayName={null}
      holidaySupport="available"
      items={[{
        kind: 'fuzzyRange', id: 'relative', eventId: 'relative', title: '今週やること',
        temporalLabel: '今週中・9月21日〜9月25日', rangeLabel: '9月21日〜9月25日',
        accessibilityLabel: '今週やること、今週中・9月21日〜9月25日、相対予定',
      }]}
    />);

    expect(StyleSheet.flatten(view.getByTestId('selected-day-agenda.fuzzy-range.relative').props.style))
      .toMatchObject({ borderStyle: 'dashed' });
    expect(view.getByText('今週中・9月21日〜9月25日')).toBeOnTheScreen();
  });

  it('読み込み失敗から再試行できる', async () => {
    const onRetry = jest.fn();
    const user = userEvent.setup();
    const view = await render(
      <CalendarLoadState status="error" onRetry={onRetry}>
        <MonthGrid days={createDays()} onSelectDate={jest.fn()} />
      </CalendarLoadState>,
    );

    await user.press(view.getByRole('button', { name: '再試行' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
