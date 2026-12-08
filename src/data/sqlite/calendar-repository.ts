import { DEFAULT_CALENDAR_ID, type Calendar } from '@/domain/calendar/calendar';
import { parseEventColorId, type EventColorId } from '@/domain/calendar/event-color';
import type { CalendarCollectionRepository } from '@/domain/calendar/repositories';
import type { AppDatabase } from './database';
import { mapCalendarRow, type CalendarRow } from './row-mappers';

export class SqliteCalendarRepository implements CalendarCollectionRepository {
  constructor(private readonly database: AppDatabase) {}

  async getDefault(): Promise<Calendar> {
    const row = await this.database.first<CalendarRow>(
      'SELECT * FROM calendars WHERE id = $id',
      { $id: DEFAULT_CALENDAR_ID },
    );
    if (!row) throw new Error(`Calendar not found: ${DEFAULT_CALENDAR_ID}`);
    return mapCalendarRow(row);
  }

  async list(): Promise<Calendar[]> {
    const rows = await this.database.all<CalendarRow>(
      'SELECT * FROM calendars ORDER BY id <> $defaultId, created_at, id',
      { $defaultId: DEFAULT_CALENDAR_ID },
    );
    return rows.map(mapCalendarRow);
  }

  async create({ id, name, colorId, now }: Parameters<CalendarCollectionRepository['create']>[0]): Promise<Calendar> {
    const label = name.trim();
    if (!id.trim() || !label || !parseEventColorId(colorId).ok) throw new Error('カレンダーの名前と色を確認してください');
    const primary = await this.getDefault();
    const calendar = { id, name: label, timeZoneId: primary.timeZoneId, colorId, createdAt: now, updatedAt: now };
    await this.database.exclusiveTransaction(async (transaction) => {
      await transaction.run(
        `INSERT INTO calendars (id, name, time_zone_id, color_id, created_at, updated_at)
         VALUES ($id, $name, $timeZoneId, $colorId, $now, $now)`,
        { $id: id, $name: label, $timeZoneId: calendar.timeZoneId, $colorId: colorId, $now: now },
      );
      // 追加時点の時間表現を複製し、予定と所属カレンダーの定義を同じID空間で扱う。
      await transaction.run(
        `INSERT INTO temporal_definitions (
           id, calendar_id, key, label, granularity, resolver_type, resolver_config_json,
           fade_in_ratio, fade_out_ratio, is_system, is_enabled, sort_order, created_at, updated_at
         )
         SELECT $id || ':' || key, $id, key, label, granularity, resolver_type, resolver_config_json,
                fade_in_ratio, fade_out_ratio, is_system, is_enabled, sort_order, $now, $now
         FROM temporal_definitions WHERE calendar_id = $defaultId`,
        { $id: id, $defaultId: DEFAULT_CALENDAR_ID, $now: now },
      );
    }, 'write');
    return calendar;
  }

  async setColor(id: string, colorId: EventColorId, updatedAt: string): Promise<void> {
    if (!parseEventColorId(colorId).ok) throw new Error('Invalid calendar color');
    await this.database.run(
      'UPDATE calendars SET color_id = $colorId, updated_at = $updatedAt WHERE id = $id',
      { $id: id, $colorId: colorId, $updatedAt: updatedAt },
    );
  }
}
