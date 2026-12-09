export const CALENDAR_COLOR_IDS = [
  'matcha', 'wakaba', 'himawari', 'mikan', 'yuuyake', 'tomato',
  'sakura', 'tasogare', 'hoshizora', 'umi', 'ramune', 'asatsuyu',
] as const;

export type PrimaryCalendarColorId = (typeof CALENDAR_COLOR_IDS)[number];

export const DEFAULT_CALENDAR_COLOR_ID = 'matcha' satisfies PrimaryCalendarColorId;

// 保存済みIDとプリセットの対応だけを残す。色値・表示名は共通プリセットを使用する。
const LEGACY_COLOR_IDS = {
  'default-teal': 'matcha',
  blue: 'umi',
  teal: 'ramune',
  green: 'wakaba',
  ochre: 'himawari',
  orange: 'mikan',
  red: 'tomato',
  purple: 'tasogare',
  gray: 'matcha',
} as const satisfies Readonly<Record<string, PrimaryCalendarColorId>>;

export type LegacyEventColorId = Exclude<keyof typeof LEGACY_COLOR_IDS, 'default-teal'>;

export function isLegacyEventColorId(value: unknown): value is LegacyEventColorId {
  return typeof value === 'string' && value !== 'default-teal' && Object.hasOwn(LEGACY_COLOR_IDS, value);
}

export function isPrimaryCalendarColorId(value: unknown): value is PrimaryCalendarColorId {
  return CALENDAR_COLOR_IDS.some((id) => id === value);
}

export function parsePrimaryCalendarColorId(value: unknown): PrimaryCalendarColorId | null {
  if (isPrimaryCalendarColorId(value)) return value;
  if (typeof value === 'string' && Object.hasOwn(LEGACY_COLOR_IDS, value)) {
    return LEGACY_COLOR_IDS[value as keyof typeof LEGACY_COLOR_IDS];
  }
  return null;
}
