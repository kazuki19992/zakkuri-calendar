import {JapaneseHolidayProvider} from '@/data/holidays/japanese-holiday-provider';
import type {HolidayProvider} from '@/domain/calendar/holiday';
import { SqliteNotificationRepository } from './notification-repository';
import type { GoogleSyncRepository } from '@/domain/google-sync/google-event';
import type { NotificationRepository } from '@/domain/notifications/ports';
import type {
  CalendarCollectionRepository,
  ExternalCalendarDisplayRepository,
  EventRepository,
  SettingsRepository,
  TemporalDefinitionRepository,
} from '@/domain/calendar/repositories';
import { SqliteCalendarRepository } from './calendar-repository';
import type { AppDatabase } from './database';
import { SqliteEventRepository } from './event-repository';
import { SqliteGoogleSyncRepository } from './google-sync-repository';
import { SqliteSettingsRepository } from './settings-repository';
import { SqliteTemporalDefinitionRepository } from './temporal-definition-repository';

export type RepositoryContainer = Readonly<{
  notifications: NotificationRepository;
  calendars: CalendarCollectionRepository;
  temporalDefinitions: TemporalDefinitionRepository;
  events: EventRepository;
  googleSync: GoogleSyncRepository;
  settings: SettingsRepository & ExternalCalendarDisplayRepository;
}>;

export function createRepositoryContainer(database: AppDatabase, holidayProvider:HolidayProvider=new JapaneseHolidayProvider()): RepositoryContainer {
  return {
    notifications: new SqliteNotificationRepository(database),
    calendars: new SqliteCalendarRepository(database),
    temporalDefinitions: new SqliteTemporalDefinitionRepository(database),
    events: new SqliteEventRepository(database,holidayProvider),
    googleSync: new SqliteGoogleSyncRepository(database),
    settings: new SqliteSettingsRepository(database),
  };
}
