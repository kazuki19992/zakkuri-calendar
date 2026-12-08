import { format } from 'date-fns';
import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { backupDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { APPLE_CALENDAR_IDS_KEY, EXTERNAL_CALENDAR_DISPLAY_PREFIX, GOOGLE_CONNECTION_KEY } from './external-calendar-settings';

export async function writeCalendarBackup(sourceDatabase: SQLiteDatabase): Promise<void> {
  if (!(await isAvailableAsync())) throw new Error('Backup sharing is unavailable');

  const now = new Date();
  const folder = new Directory(Paths.cache, `zakkuri-backup-${now.getTime()}-${Math.random().toString(36).slice(2)}`);
  const filename = `zakkuri-calendar-${format(now, 'yyyy-MM-dd')}.sqlite`;
  folder.create();
  try {
    const destDatabase = await openDatabaseAsync(filename, {}, folder.uri);
    try {
      // 稼働中のDBをファイルコピーせず、WALも含め一貫した内容をSQLite自身で複製する。
      await backupDatabaseAsync({ sourceDatabase, destDatabase });
      await destDatabase.execAsync('PRAGMA journal_mode = DELETE');
      // 共有用の複製から外部カレンダーの予定と連携情報を除き、空きページに残る削除済みデータも消去する。
      await destDatabase.execAsync(`
        DELETE FROM google_calendar_events;
        DELETE FROM google_calendar_sync_state;
      `);
      await destDatabase.runAsync('DELETE FROM app_settings WHERE key IN ($googleConnection, $appleCalendarIds) OR key GLOB $externalCalendarDisplay', {
        $googleConnection: GOOGLE_CONNECTION_KEY,
        $appleCalendarIds: APPLE_CALENDAR_IDS_KEY,
        $externalCalendarDisplay: `${EXTERNAL_CALENDAR_DISPLAY_PREFIX}*`,
      });
      await destDatabase.execAsync('VACUUM');
    } finally {
      await destDatabase.closeAsync();
    }

    await shareAsync(new File(folder, filename).uri, {
      dialogTitle: 'カレンダーのバックアップを書き出す',
      mimeType: 'application/vnd.sqlite3',
      UTI: 'public.database',
    });
  } finally {
    if (folder.exists) folder.delete();
  }
}
