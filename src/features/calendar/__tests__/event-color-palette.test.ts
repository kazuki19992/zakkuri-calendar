import { CALENDAR_COLOR_PRESETS, getCalendarColorPreset } from '@/constants/calendar-color-presets';
import { Colors, resolveCalendarTheme } from '@/constants/theme';
import {
  getContrastRatio,
  getEventColor,
  getEventColorPreset,
  getEventColorText,
} from '@/constants/event-colors';

jest.mock('@/global.css', () => ({}));

it('カレンダーの色はすとろりあの12色を同じ順序と名前で提供する', () => {
  expect(CALENDAR_COLOR_PRESETS.map((preset) => preset.label)).toEqual([
    'まっちゃ', 'わかば', 'ひまわり', 'みかん', 'ゆうやけ', 'トマト', 'さくら', 'たそがれ',
    'ほしぞら', 'うみ', 'ラムネ', 'あさつゆ',
  ]);
});

describe('予定の固定色パレット', () => {
  it.each([
    ['blue', 'umi'], ['teal', 'ramune'], ['green', 'wakaba'], ['ochre', 'himawari'],
    ['orange', 'mikan'], ['red', 'tomato'], ['purple', 'tasogare'], ['gray', 'matcha'],
  ] as const)('以前の %s は共通プリセットの %s で表示する', (legacyId, id) => {
    expect(getEventColorPreset(legacyId)).toBe(getCalendarColorPreset(id));
  });

  it.each(['light', 'dark'] as const)('%sで既定の予定色はアクセントと一致し、明示した青を保持する', (scheme) => {
    const theme = Colors[scheme];
    expect(theme.calendarAccent).toBe(scheme === 'light' ? '#1f7a5c' : '#73c7a2');
    expect(theme.calendarEvent).toBe(theme.calendarAccent);
    expect(getContrastRatio(theme.calendarEvent, theme.calendarEventText)).toBeGreaterThanOrEqual(4.5);
    expect(getEventColor('blue', scheme)).not.toBe(theme.calendarAccent);
  });

  it.each(['light', 'dark'] as const)('%sで明示したカレンダー色をアクセントと継承色に使う', (scheme) => {
    const initial = resolveCalendarTheme(scheme, null);
    expect(initial).toBe(Colors[scheme]);
    expect(resolveCalendarTheme(scheme, 'matcha')).toBe(initial);
    for (const swatch of CALENDAR_COLOR_PRESETS) {
      const theme = resolveCalendarTheme(scheme, swatch.id);
      expect(theme.calendarAccent).toBe(swatch[scheme].accent);
      expect(theme.calendarEvent).toBe(swatch[scheme].accent);
      expect(theme.calendarEventBorder).toBe(swatch[scheme].accent);
      expect(getContrastRatio(theme.calendarAccent, theme.calendarEventText)).toBeGreaterThanOrEqual(4.5);
      for (const background of [theme.background, theme.backgroundElement, theme.backgroundSelected, theme.calendarOverlay]) {
        expect(getContrastRatio(theme.calendarAccentText, background)).toBeGreaterThanOrEqual(4.5);
      }
      expect(getEventColor(swatch.id, scheme)).toBe(swatch[scheme].accent);
      expect(getContrastRatio(swatch[scheme].accent, getEventColorText(swatch.id, scheme))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('祝日の文字色と専用背景色も両テーマで4.5対1以上を保つ', () => {
    expect(getContrastRatio(Colors.light.calendarHoliday, Colors.light.calendarHolidayBackground))
      .toBeGreaterThanOrEqual(4.5);
    expect(getContrastRatio(Colors.dark.calendarHoliday, Colors.dark.calendarHolidayBackground))
      .toBeGreaterThanOrEqual(4.5);
  });
});
