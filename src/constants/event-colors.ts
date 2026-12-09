import { DEFAULT_CALENDAR_COLOR_ID, parsePrimaryCalendarColorId } from '@/domain/calendar/calendar-color';
import type { EventColorId } from '@/domain/calendar/event-color';
import { getCalendarColorPreset } from './calendar-color-presets';

export type { EventColorId };

export function getEventColorPreset(id: EventColorId) {
  return getCalendarColorPreset(parsePrimaryCalendarColorId(id) ?? DEFAULT_CALENDAR_COLOR_ID);
}

export function getEventColor(id: EventColorId, colorScheme: 'light' | 'dark'): string {
  return getEventColorPreset(id)[colorScheme].accent;
}

export function getEventColorText(id: EventColorId, colorScheme: 'light' | 'dark'): string {
  const { accent, onAccent } = getEventColorPreset(id)[colorScheme];
  return getReadableAccentTextColor(accent, onAccent);
}

export function getReadableAccentTextColor(accent: string, onAccent: string): string {
  if (getContrastRatio(accent, onAccent) >= 4.5) return onAccent;
  return getContrastRatio(accent, '#FFFFFF') > getContrastRatio(accent, '#000000') ? '#FFFFFF' : '#000000';
}

function linearizeRgbChannel(value: number): number {
  const channel = value / 255;
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function getRelativeLuminance(hex: string): number {
  const channels = [hex.slice(1, 3), hex.slice(3, 5), hex.slice(5, 7)]
    .map((channel) => linearizeRgbChannel(Number.parseInt(channel, 16)));
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export function getContrastRatio(first: string, second: string): number {
  const brighter = Math.max(getRelativeLuminance(first), getRelativeLuminance(second));
  const darker = Math.min(getRelativeLuminance(first), getRelativeLuminance(second));
  return (brighter + 0.05) / (darker + 0.05);
}
