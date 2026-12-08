import { DEFAULT_UNDETERMINED_MINUTES, parseUndeterminedMinutes } from '@/domain/temporal/temporal-preferences';
import { defaultReminderTiming, defaultTimingIsValid, parseReminderTiming, type NotificationCategory, type ReminderTiming } from '@/domain/notifications/reminder-timing';
import { parseExactDuration, type ExactDuration } from '@/domain/calendar/event';
import { isPrimaryCalendarColorId, parsePrimaryCalendarColorId, type PrimaryCalendarColorId } from '@/domain/calendar/calendar-color';
import {
  DEFAULT_CALENDAR_VIEW_MODE,
  parseCalendarViewMode,
  type CalendarViewMode,
} from '@/domain/calendar/calendar-view-mode';
import type { ExternalCalendarDisplayPreference, ExternalCalendarDisplayRepository, ExternalCalendarKey, SettingsRepository } from '@/domain/calendar/repositories';
import { parseEventColorId } from '@/domain/calendar/event-color';
import { EXTERNAL_CALENDAR_DISPLAY_PREFIX } from './external-calendar-settings';
import type { AppDatabase } from './database';
import { DEFAULT_HOLIDAY_PREFERENCES, parseHolidayPreferences, type HolidayPreferencesV1 } from '@/domain/calendar/holiday-preferences';
import type { WeekStartsOn } from '@/domain/calendar/month';
import { DEFAULT_CALENDAR_WEEK_STARTS_ON, parseCalendarWeekStartsOn } from '@/domain/calendar/week-start';
import { DEFAULT_EXACT_DURATION } from '@/domain/calendar/default-exact-duration';
import type { ThisWeekDeadlineWeekday } from '@/domain/temporal/relative-date-resolution';

type SettingRow = Readonly<{ value_json: string }>;

const DEFAULT_FADE_MINUTES = DEFAULT_UNDETERMINED_MINUTES;
const DEFAULT_THIS_WEEK_DEADLINE: ThisWeekDeadlineWeekday = 5;
const PRIMARY_CALENDAR_COLOR_KEY = 'primary_calendar_color';

function parseJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return undefined;
  }
}

function getCalendarVisibilityKey(calendarId: string): string {
  if (calendarId.trim().length === 0) throw new Error('calendarId must not be empty');
  return `calendar_visible:${calendarId}`;
}

function externalCalendarDisplayKey({ source, calendarId }: ExternalCalendarKey): string {
  if (!calendarId.trim() || (source !== 'google' && source !== 'apple')) throw new Error('カレンダーを確認してください');
  return EXTERNAL_CALENDAR_DISPLAY_PREFIX + JSON.stringify([source, calendarId]);
}

export class SqliteSettingsRepository implements SettingsRepository, ExternalCalendarDisplayRepository {
  constructor(private readonly database: AppDatabase) {}

  async getNotificationDefault(category: NotificationCategory): Promise<ReminderTiming | null> {
    const row = await this.database.first<SettingRow>('SELECT value_json FROM app_settings WHERE key=$key', { $key: `notification_default_${category}` });
    const v = row ? parseJson(row.value_json) : null;
    if (typeof v === 'object' && v !== null && 'version' in v && v.version === 1 && 'timing' in v) {
      if (v.timing === null) return null;
      const timing = parseReminderTiming(v.timing);
      if (timing && defaultTimingIsValid(category, timing)) return timing;
    }
    return defaultReminderTiming(category);
  }

  async setNotificationDefault(category: NotificationCategory, timing: ReminderTiming | null, updatedAt: string): Promise<void> {
    const parsed = timing === null ? null : parseReminderTiming(timing);
    if (timing !== null && (!parsed || !defaultTimingIsValid(category, parsed))) throw new Error('Invalid notification default');
    await this.database.run('INSERT INTO app_settings(key,value_json,updated_at) VALUES($key,$json,$now) ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at', {
      $key: `notification_default_${category}`, $json: JSON.stringify({ version: 1, timing: parsed }), $now: updatedAt,
    });
  }

  async getHolidayPreferences(): Promise<HolidayPreferencesV1> {
    const row = await this.database.first<SettingRow>('SELECT value_json FROM app_settings WHERE key = $key', { $key: 'holiday_preferences' });
    return parseHolidayPreferences(row ? parseJson(row.value_json) : undefined) ?? DEFAULT_HOLIDAY_PREFERENCES;
  }

  async setHolidayPreferences(value: HolidayPreferencesV1, updatedAt: string): Promise<void> {
    const parsed = parseHolidayPreferences(value);
    if (parsed === null) throw new Error('Invalid holiday preferences');
    await this.database.run(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES ($key, $valueJson, $updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      { $key: 'holiday_preferences', $valueJson: JSON.stringify(parsed), $updatedAt: updatedAt },
    );
  }

  async getCalendarWeekStartsOn(): Promise<WeekStartsOn> {
    const row = await this.database.first<SettingRow>(
      'SELECT value_json FROM app_settings WHERE key = $key',
      { $key: 'calendar_week_starts_on' },
    );
    return parseCalendarWeekStartsOn(row ? parseJson(row.value_json) : undefined)
      ?? DEFAULT_CALENDAR_WEEK_STARTS_ON;
  }

  async setCalendarWeekStartsOn(value: WeekStartsOn, updatedAt: string): Promise<void> {
    if (parseCalendarWeekStartsOn(value) === null) throw new Error('Invalid calendar week start');
    await this.database.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ($key, $valueJson, $updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      { $key: 'calendar_week_starts_on', $valueJson: JSON.stringify(value), $updatedAt: updatedAt },
    );
  }

  /**
   * 旧instant seedは未選択として1時間へ解釈し、新形式の明示instantとは区別する。
   * 不正値・未知versionは読み取り時にfallbackし、保存内容は書き換えない。
   */
  async getDefaultExactDuration(): Promise<ExactDuration> {
    const row = await this.database.first<SettingRow>(
      'SELECT value_json FROM app_settings WHERE key = $key',
      { $key: 'default_exact_duration' },
    );
    if (!row) return DEFAULT_EXACT_DURATION;
    const value = parseJson(row.value_json);
    if (typeof value === 'object' && value !== null && 'version' in value) {
      if (value.version !== 1 || !('duration' in value)) return DEFAULT_EXACT_DURATION;
      const parsed = parseExactDuration(value.duration);
      return parsed.ok ? parsed.value : DEFAULT_EXACT_DURATION;
    }
    const legacy = parseExactDuration(value);
    // 設定UI導入前のinstantは未選択seed。明示選択はversion付きで区別する。
    return legacy.ok && legacy.value.type !== 'instant' ? legacy.value : DEFAULT_EXACT_DURATION;
  }

  /**
   * 利用者の明示選択をversion付きで保存し、旧seedとの区別を再起動後も維持する。
   * 設定一行だけを更新し、編集中・保存済み予定へ長さを遡及させない。
   */
  async setDefaultExactDuration(value: ExactDuration, updatedAt: string): Promise<void> {
    const parsed = parseExactDuration(value);
    if (!parsed.ok) throw new Error('Invalid default exact duration');
    await this.database.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ($key, $valueJson, $updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      {
        $key: 'default_exact_duration',
        $valueJson: JSON.stringify({ version: 1, duration: parsed.value }),
        $updatedAt: updatedAt,
      },
    );
  }

  async getUndeterminedFadeMinutes(): Promise<number> {
    const row = await this.database.first<SettingRow>(
      'SELECT value_json FROM app_settings WHERE key = $key',
      { $key: 'undetermined_fade_minutes' },
    );
    if (!row) return DEFAULT_FADE_MINUTES;
    const value = parseJson(row.value_json);
    return parseUndeterminedMinutes(value) ?? DEFAULT_FADE_MINUTES;
  }

  async setUndeterminedFadeMinutes(value: number, updatedAt: string): Promise<void> {
    if (parseUndeterminedMinutes(value) === null) throw new Error('未定の表示時間を確認してください');
    await this.database.run(
      `INSERT INTO app_settings(key,value_json,updated_at) VALUES($key,$valueJson,$updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json,updated_at=excluded.updated_at`,
      { $key: 'undetermined_fade_minutes', $valueJson: JSON.stringify(value), $updatedAt: updatedAt },
    );
  }

  async getPrimaryCalendarColor(): Promise<PrimaryCalendarColorId | null> {
    const row = await this.database.first<SettingRow>(
      'SELECT value_json FROM app_settings WHERE key = $key',
      { $key: PRIMARY_CALENDAR_COLOR_KEY },
    );
    return parsePrimaryCalendarColorId(row ? parseJson(row.value_json) : undefined);
  }

  async setPrimaryCalendarColor(colorId: PrimaryCalendarColorId, updatedAt: string): Promise<void> {
    if (!isPrimaryCalendarColorId(colorId)) throw new Error('カレンダーの色を確認してください');
    await this.database.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ($key, $valueJson, $updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      { $key: PRIMARY_CALENDAR_COLOR_KEY, $valueJson: JSON.stringify(colorId), $updatedAt: updatedAt },
    );
  }

  async getCalendarVisible(calendarId: string): Promise<boolean> {
    const row = await this.database.first<SettingRow>(
      'SELECT value_json FROM app_settings WHERE key = $key',
      { $key: getCalendarVisibilityKey(calendarId) },
    );
    if (!row) return true;
    const value = parseJson(row.value_json);
    return typeof value === 'boolean' ? value : true;
  }

  async setCalendarVisible(calendarId: string, visible: boolean, updatedAt: string): Promise<void> {
    await this.database.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ($key, $valueJson, $updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      {
        $key: getCalendarVisibilityKey(calendarId),
        $valueJson: JSON.stringify(visible),
        $updatedAt: updatedAt,
      },
    );
  }

  async getExternalCalendarDisplay(calendar: ExternalCalendarKey): Promise<ExternalCalendarDisplayPreference> {
    const row = await this.database.first<SettingRow>(
      'SELECT value_json FROM app_settings WHERE key = $key',
      { $key: externalCalendarDisplayKey(calendar) },
    );
    const value = row ? parseJson(row.value_json) : null;
    if (typeof value !== 'object' || value === null) return { colorId: null, visible: true };
    const color = parseEventColorId('colorId' in value ? value.colorId : null);
    return {
      colorId: color.ok ? color.value : null,
      visible: 'visible' in value && typeof value.visible === 'boolean' ? value.visible : true,
      ...(calendar.source === 'apple' && 'removed' in value && value.removed === true ? { removed: true } : {}),
    };
  }

  async setExternalCalendarDisplay(calendar: ExternalCalendarKey, value: ExternalCalendarDisplayPreference, updatedAt: string): Promise<void> {
    if ((value.colorId !== null && !parseEventColorId(value.colorId).ok) || typeof value.visible !== 'boolean'
      || (value.removed !== undefined && (calendar.source !== 'apple' || typeof value.removed !== 'boolean'))) {
      throw new Error('カレンダーの表示設定を確認してください');
    }
    await this.database.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ($key, $valueJson, $updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      { $key: externalCalendarDisplayKey(calendar), $valueJson: JSON.stringify(value), $updatedAt: updatedAt },
    );
  }

  async getLastCalendarViewMode(): Promise<CalendarViewMode> {
    const row = await this.database.first<SettingRow>(
      'SELECT value_json FROM app_settings WHERE key = $key',
      { $key: 'last_calendar_view_mode' },
    );
    if (!row) return DEFAULT_CALENDAR_VIEW_MODE;
    return parseCalendarViewMode(parseJson(row.value_json)) ?? DEFAULT_CALENDAR_VIEW_MODE;
  }

  async setLastCalendarViewMode(mode: CalendarViewMode, updatedAt: string): Promise<void> {
    if (parseCalendarViewMode(mode) === null) throw new Error('Invalid calendar view mode');
    await this.database.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ($key, $valueJson, $updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      {
        $key: 'last_calendar_view_mode',
        $valueJson: JSON.stringify(mode),
        $updatedAt: updatedAt,
      },
    );
  }

  async getThisWeekDeadlineWeekday(): Promise<ThisWeekDeadlineWeekday> {
    const row = await this.database.first<SettingRow>(
      'SELECT value_json FROM app_settings WHERE key = $key',
      { $key: 'this_week_deadline_weekday' },
    );
    const value = row ? parseJson(row.value_json) : undefined;
    return value === 5 || value === 6 || value === 7 ? value : DEFAULT_THIS_WEEK_DEADLINE;
  }

  async setThisWeekDeadlineWeekday(value: ThisWeekDeadlineWeekday, updatedAt: string): Promise<void> {
    if (value !== 5 && value !== 6 && value !== 7) throw new Error('Invalid this-week deadline weekday');
    await this.database.run(
      `INSERT INTO app_settings (key, value_json, updated_at)
       VALUES ($key, $valueJson, $updatedAt)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
      { $key: 'this_week_deadline_weekday', $valueJson: JSON.stringify(value), $updatedAt: updatedAt },
    );
  }
}
