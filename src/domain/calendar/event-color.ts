import type { Result } from '@/domain/shared/result';
import { isLegacyEventColorId, isPrimaryCalendarColorId, type LegacyEventColorId, type PrimaryCalendarColorId } from './calendar-color';

export type EventColorId = PrimaryCalendarColorId | LegacyEventColorId;

// 旧DBの既定カレンダー色を読み分けるためのseed値。
export const DEFAULT_EVENT_COLOR_ID = 'blue' satisfies EventColorId;

export function parseEventColorId(
  value: unknown,
): Result<EventColorId, Readonly<{ field: string; message: string }>> {
  if (isPrimaryCalendarColorId(value) || isLegacyEventColorId(value)) return { ok: true, value };
  return { ok: false, error: { field: 'colorId', message: 'unknown event color id' } };
}
