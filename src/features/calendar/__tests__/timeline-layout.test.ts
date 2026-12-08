import { PixelRatio } from 'react-native';
import type { CalendarEvent } from '@/domain/calendar/event';
import type { EventOccurrence } from '@/domain/calendar/event-occurrence';
import type { TemporalDefinition } from '@/domain/temporal/temporal-definition';
import {
  HOUR_HEIGHT,
  MIN_EVENT_HEIGHT,
  NOW_LINE_HEIGHT,
  TIMELINE_HEIGHT,
  computeHourLineTop,
  doesTimelineLabelOverlap,
  getTimelineHourLabelOpacity,
  getTimelineItemFrame,
  computeNowLineTop,
  computePeakOpacityOffset,
  computeTimelineScale,
  createDayTimelineItems,
  resolveTextAnchor,
} from '../timeline-layout';

const base = {
  calendarId: 'personal-default',
  createdTimeZoneId: 'Asia/Tokyo',
  location: null,
  noteDocument: null,
  colorId: null,
  recurrenceRule: null,
  createdAt: '2026-09-01T00:00:00.000Z',
  updatedAt: '2026-09-01T00:00:00.000Z',
} as const;

function exact(
  id: string,
  startTime: string,
  duration: Extract<CalendarEvent, { temporalType: 'exact' }>['duration'],
  anchorDate = '2026-09-09',
): CalendarEvent {
  return { ...base, id, title: id, anchorDate, temporalType: 'exact', startTime, duration };
}

function fuzzy(
  id: string,
  definition: TemporalDefinition,
  anchorDate = '2026-09-09',
): CalendarEvent {
  return {
    ...base,
    id,
    title: id,
    anchorDate,
    temporalType: 'fuzzy',
    temporalDefinitionId: definition.id,
    endDate: anchorDate,
    resolutionContext: null,
  };
}

function asOccurrence(event: CalendarEvent): EventOccurrence {
  return {
    key: event.id,
    eventId: event.id,
    occurrenceIdentity: null,
    occurrenceStartDate: event.anchorDate,
    occurrenceThroughDate: event.anchorDate,
    isRecurring: false,
    event,
  };
}

function asOccurrences(events: readonly CalendarEvent[]): readonly EventOccurrence[] {
  return events.map(asOccurrence);
}

function definition(
  id: string,
  startMinute: number,
  endMinute: number,
  fadeInRatio: number,
  fadeOutRatio: number,
): TemporalDefinition {
  return {
    id,
    calendarId: 'personal-default',
    key: id,
    label: id,
    granularity: 'day',
    resolverConfig: { kind: 'timeOfDay', startMinute, endMinute },
    fadeInRatio,
    fadeOutRatio,
    isSystem: false,
    isEnabled: true,
    sortOrder: 1,
    createdAt: base.createdAt,
    updatedAt: base.updatedAt,
  };
}

describe('日別タイムライン配置', () => {
  it('発生開始日を起点に日跨ぎを配置し表示keyと元シリーズIDを分離する', () => {
    const event = exact('series-1', '23:30', { type: 'fixed', minutes: 60 }, '2026-09-08');
    const occurrence: EventOccurrence = {
      key: 'series-1:recurrence:2026-09-15',
      eventId: 'series-1',
      occurrenceIdentity: { seriesEventId: 'series-1', originalOccurrenceDate: '2026-09-15' },
      occurrenceStartDate: '2026-09-15',
      occurrenceThroughDate: '2026-09-16',
      isRecurring: true,
      event,
    };

    const [item] = createDayTimelineItems({
      date: '2026-09-16',
      occurrences: [occurrence],
      definitions: new Map(),
      undeterminedFadeMinutes: 120,
    });

    expect(item).toMatchObject({
      id: occurrence.key,
      eventId: 'series-1',
      continuesFromPreviousDay: true,
      accessibilityLabel: expect.stringContaining('繰り返し予定'),
    });
  });

  it('14時30分の30分予定を時間軸上の位置と高さへ変換する', () => {
    const [item] = createDayTimelineItems({
      date: '2026-09-09',
      occurrences: asOccurrences([{ ...exact('会議', '14:30', { type: 'fixed', minutes: 30 }), colorId: 'red' }]),
      definitions: new Map(),
      undeterminedFadeMinutes: 120,
    });

    expect(item).toMatchObject({
      startMinute: 870,
      endMinute: 900,
      top: 870 * HOUR_HEIGHT / 60,
      height: MIN_EVENT_HEIGHT,
      temporalLabel: '14:30・30分',
      colorId: 'red',
      opacityStops: [{ offset: 0, opacity: 1 }, { offset: 1, opacity: 1 }],
    });
    expect(TIMELINE_HEIGHT).toBe(24 * HOUR_HEIGHT);
  });

  it('予定色が未指定ならテーマ既定色を表す値を時間軸予定へ引き継ぐ', () => {
    const [item] = createDayTimelineItems({
      date: '2026-09-09',
      occurrences: asOccurrences([exact('色未指定', '09:00', { type: 'fixed', minutes: 30 })]),
      definitions: new Map(), undeterminedFadeMinutes: 120,
    });

    expect(item.colorId).toBeNull();
  });

  it('瞬間予定は最小表示高を持ち、時刻の位置を保持する', () => {
    const [item] = createDayTimelineItems({
      date: '2026-09-09',
      occurrences: asOccurrences([exact('薬', '08:00', { type: 'instant' })]),
      definitions: new Map(),
      undeterminedFadeMinutes: 120,
    });

    expect(item).toMatchObject({
      startMinute: 480,
      endMinute: 480,
      height: MIN_EVENT_HEIGHT,
      isInstant: true,
      temporalLabel: '08:00・瞬間',
    });
  });

  it('日跨ぎ予定を前半と後半へ分けて元範囲のグラデーションを保つ', () => {
    const lateNight = definition('深夜', 1320, 1560, 0.25, 0.25);
    const event = fuzzy('読書', lateNight);
    const input = {
      occurrences: asOccurrences([event]),
      definitions: new Map([[lateNight.id, lateNight]]),
      undeterminedFadeMinutes: 120,
    };

    const [first] = createDayTimelineItems({ ...input, date: '2026-09-09' });
    const [second] = createDayTimelineItems({ ...input, date: '2026-09-10' });

    expect(first).toMatchObject({
      startMinute: 1320,
      endMinute: 1440,
      continuesToNextDay: true,
      continuesFromPreviousDay: false,
      opacityStops: [
        { offset: 0, opacity: 0 },
        { offset: 0.5, opacity: 1 },
        { offset: 1, opacity: 1 },
      ],
    });
    expect(second).toMatchObject({
      startMinute: 0,
      endMinute: 120,
      continuesToNextDay: false,
      continuesFromPreviousDay: true,
      opacityStops: [
        { offset: 0, opacity: 1 },
        { offset: 0.5, opacity: 1 },
        { offset: 1, opacity: 0 },
      ],
    });
    expect(second.accessibilityLabel).toContain('前日から継続');
  });

  it.each([
    [0, 0, [{ offset: 0, opacity: 1 }, { offset: 1, opacity: 1 }]],
    [0.25, 0, [{ offset: 0, opacity: 0 }, { offset: 0.25, opacity: 1 }, { offset: 1, opacity: 1 }]],
    [0, 0.25, [{ offset: 0, opacity: 1 }, { offset: 0.75, opacity: 1 }, { offset: 1, opacity: 0 }]],
    [0.5, 0.5, [{ offset: 0, opacity: 0 }, { offset: 0.5, opacity: 1 }, { offset: 1, opacity: 0 }]],
  ] as const)('フェード比率%d/%dを表示stopへ変換する', (fadeInRatio, fadeOutRatio, expected) => {
    const target = definition('対象', 600, 720, fadeInRatio, fadeOutRatio);
    const [item] = createDayTimelineItems({
      date: '2026-09-09',
      occurrences: asOccurrences([fuzzy('対象予定', target)]),
      definitions: new Map([[target.id, target]]),
      undeterminedFadeMinutes: 120,
    });

    expect(item.opacityStops).toEqual(expected);
  });

  it('終了と次の開始が近い予定は同じ列に置き、縮尺を変えても表示が重ならない', () => {
    const items = createDayTimelineItems({
      date: '2026-09-09',
      occurrences: asOccurrences([
        exact('先の予定', '18:24', { type: 'fixed', minutes: 35 }),
        exact('次の予定', '19:00', { type: 'fixed', minutes: 60 }),
      ]),
      definitions: new Map(),
      undeterminedFadeMinutes: 120,
    });
    expect(items.map(({ overlapCount }) => overlapCount)).toEqual([1, 1]);
    for (const scale of [0.5, 1.4]) {
      const first = getTimelineItemFrame(items[0], scale);
      const next = getTimelineItemFrame(items[1], scale);
      expect(first.top + first.height).toBeLessThanOrEqual(next.top + 1e-6);
    }
  });

  it('日末で隣接する予定も時刻順の同じ列に収める', () => {
    const items = createDayTimelineItems({
      date: '2026-09-09',
      occurrences: asOccurrences([
        exact('先の予定', '23:50', { type: 'fixed', minutes: 9 }),
        exact('日末', '23:59', { type: 'instant' }),
      ]),
      definitions: new Map(),
      undeterminedFadeMinutes: 120,
    });
    expect(items.map(({ overlapCount }) => overlapCount)).toEqual([1, 1]);
    const first = getTimelineItemFrame(items[0], 1);
    const last = getTimelineItemFrame(items[1], 1);
    expect(first.top + first.height).toBeLessThanOrEqual(last.top + 1e-6);
    expect(last.top + last.height).toBeCloseTo(TIMELINE_HEIGHT);
    expect(last.height).toBeGreaterThan(0);
  });

  it('重なる予定へ決定的な横レーンを割り当てる', () => {
    const items = createDayTimelineItems({
      date: '2026-09-09',
      occurrences: asOccurrences([
        exact('後発', '10:15', { type: 'fixed', minutes: 30 }),
        exact('先発', '10:00', { type: 'fixed', minutes: 60 }),
        exact('別枠', '11:00', { type: 'fixed', minutes: 30 }),
      ]),
      definitions: new Map(),
      undeterminedFadeMinutes: 120,
    });

    expect(items.map(({ id, overlapIndex, overlapCount }) => ({ id, overlapIndex, overlapCount })))
      .toEqual([
        { id: '先発', overlapIndex: 0, overlapCount: 2 },
        { id: '後発', overlapIndex: 1, overlapCount: 2 },
        { id: '別枠', overlapIndex: 0, overlapCount: 1 },
      ]);
  });

  it('表示日の外にある予定と未解決予定は時間軸へ含めない', () => {
    const unresolved = {
      ...base,
      id: '未解決',
      title: '未解決',
      anchorDate: '2026-09-09',
      temporalType: 'fuzzy',
      temporalDefinitionId: 'missing',
      endDate: '2026-09-09',
      resolutionContext: null,
    } as const satisfies CalendarEvent;
    expect(createDayTimelineItems({
      date: '2026-09-10',
      occurrences: asOccurrences([
        exact('前日朝', '08:00', { type: 'fixed', minutes: 30 }),
        unresolved,
      ]),
      definitions: new Map(),
      undeterminedFadeMinutes: 120,
    })).toEqual([]);
  });
});

describe('タイムライン表示の縮尺計算', () => {
  it('計測した高さを24時間分の基準高さに対する倍率へ変換する', () => {
    expect(computeTimelineScale(TIMELINE_HEIGHT)).toBe(1);
    expect(computeTimelineScale(TIMELINE_HEIGHT / 2)).toBe(0.5);
  });

  it('未計測(0以下)の高さは基準高さのまま等倍で表示する', () => {
    expect(computeTimelineScale(0)).toBe(1);
    expect(computeTimelineScale(-10)).toBe(1);
  });

  it('24で割り切れない高さでも、1時間の高さを実機ピクセルへ揃える', () => {
    const hourHeight = HOUR_HEIGHT * computeTimelineScale(569);

    expect(PixelRatio.roundToNearestPixel(hourHeight)).toBe(hourHeight);
  });

  // 切り上げると24時間分の全高が計測高を超え、overflow:hiddenで24:00付近が切れる。
  it.each([516, 569, 620, 700, 812.4, 900])(
    '計測高%pに対し、24時間分の全高が計測高を超えない',
    (availableHeight) => {
      const totalHeight = TIMELINE_HEIGHT * computeTimelineScale(availableHeight);

      expect(totalHeight).toBeLessThanOrEqual(availableHeight);
      // 切り捨てても1物理ピクセル分より多くは余らせない。
      expect(availableHeight - totalHeight).toBeLessThan(24 / PixelRatio.get());
    },
  );
});

describe('罫線位置の物理ピクセルへの吸着', () => {
  // 1時間の高さが物理ピクセルの整数倍にならない縮尺(例: 2xで21.5pt = 43px)では、
  // ptのまま配置すると罫線が1本おきに半ピクセル境界へ落ち、アンチエイリアスで
  // 薄くなって消えたように見える(間隔が1時間分飛んで見える原因)。
  it('各罫線のtopを物理ピクセル境界へ吸着させる', () => {
    const scale = computeTimelineScale(516); // 1時間 = 21.5pt → 2xで43px

    for (let hour = 0; hour <= 24; hour += 1) {
      const top = computeHourLineTop(hour, scale);
      expect(PixelRatio.roundToNearestPixel(top)).toBe(top);
      expect(top * PixelRatio.get()).toBeCloseTo(Math.round(top * PixelRatio.get()), 10);
    }
  });

  it('吸着後も隣接する罫線の間隔のばらつきを物理ピクセル1つ以内に収める', () => {
    const scale = computeTimelineScale(516);
    const tops = Array.from({ length: 25 }, (_, hour) => computeHourLineTop(hour, scale));
    const gaps = tops.slice(1).map((top, index) => top - tops[index]);

    expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThanOrEqual(1 / PixelRatio.get() + 1e-9);
  });

  it('0時は常に先頭、24時は24時間分の位置に対応する', () => {
    expect(computeHourLineTop(0, 0.5)).toBe(0);
    expect(computeHourLineTop(24, 1)).toBe(TIMELINE_HEIGHT);
  });
});

describe('現在時刻の位置計算', () => {
  it('23:59でも線全体が下端の内側へ収まるよう、線の太さ分だけ位置を制限する', () => {
    expect(computeNowLineTop(1439, 1)).toBe(TIMELINE_HEIGHT - NOW_LINE_HEIGHT);
    expect(computeNowLineTop(1439, 0.5)).toBe(TIMELINE_HEIGHT * 0.5 - NOW_LINE_HEIGHT);
  });

  it('0時からの分数と縮尺から現在時刻線のtop位置を求める', () => {
    expect(computeNowLineTop(0, 1)).toBe(0);
    expect(computeNowLineTop(90, 1)).toBe(84); // 1時間30分 * 56pt/時
    expect(computeNowLineTop(90, 0.5)).toBe(42);
  });
});

describe('時間軸ラベルの表示計算', () => {
  it('奇数時ラベルを0.66から0.78の倍率でフェード表示する', () => {
    expect(getTimelineHourLabelOpacity(2, 0.4)).toBe(1);
    expect(getTimelineHourLabelOpacity(1, 0.66)).toBe(0);
    expect(getTimelineHourLabelOpacity(1, 0.72)).toBeCloseTo(0.5, 10);
    expect(getTimelineHourLabelOpacity(1, 0.78)).toBe(1);
  });

  it('不正な倍率でも補助ラベルの不透明度を制限する', () => {
    expect(getTimelineHourLabelOpacity(1, Number.NaN)).toBe(0);
    expect(getTimelineHourLabelOpacity(1, -1)).toBe(0);
    expect(getTimelineHourLabelOpacity(1, 2)).toBe(1);
  });

  it('現在時刻ラベルと交差する定時ラベルだけを判定する', () => {
    expect(doesTimelineLabelOverlap(100, 100, 13)).toBe(true);
    expect(doesTimelineLabelOverlap(100, 110, 13)).toBe(true);
    expect(doesTimelineLabelOverlap(100, 113, 13)).toBe(false);
  });
});

describe('予定テキストの配置(不透明度が最も濃い位置へ寄せる)', () => {
  it.each([
    [[{ offset: 0, opacity: 1 }, { offset: 1, opacity: 1 }] as const, 0.5],
    [[{ offset: 0, opacity: 0 }, { offset: 0.25, opacity: 1 }, { offset: 1, opacity: 1 }] as const, 0.625],
    [[{ offset: 0, opacity: 1 }, { offset: 0.75, opacity: 1 }, { offset: 1, opacity: 0 }] as const, 0.375],
    [[{ offset: 0, opacity: 0 }, { offset: 0.5, opacity: 1 }, { offset: 1, opacity: 0 }] as const, 0.5],
  ])('opacityStops %o の最も濃い区間の中心offsetは%p', (stops, expected) => {
    expect(computePeakOpacityOffset(stops)).toBe(expected);
  });

  it.each([
    [0, 'flex-start'],
    [0.3, 'flex-start'],
    [1 / 3, 'flex-start'],
    [0.5, 'center'],
    [2 / 3, 'flex-end'],
    [0.9, 'flex-end'],
    [1, 'flex-end'],
  ] as const)('中心offset%pを3段階のFlexbox配置%pへ変換する', (offset, expected) => {
    expect(resolveTextAnchor(offset)).toBe(expected);
  });
});
