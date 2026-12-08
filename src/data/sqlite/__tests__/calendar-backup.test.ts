import { backupDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { writeCalendarBackup } from '../calendar-backup';

const mockDelete = jest.fn();
const mockCreate = jest.fn();
jest.mock('expo-file-system', () => ({
  Paths: { cache: 'file:///test/cache/' },
  Directory: jest.fn(() => ({ uri: 'file:///test/cache/backup/', exists: true, create: mockCreate, delete: mockDelete })),
  File: jest.fn((directory, name) => ({ uri: directory.uri + name })),
}));
jest.mock('expo-sqlite', () => ({ backupDatabaseAsync: jest.fn(), openDatabaseAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));

const source = {} as SQLiteDatabase;
const closeAsync = jest.fn();
const destination = { closeAsync, execAsync: jest.fn(), runAsync: jest.fn() } as unknown as SQLiteDatabase;

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(destination.execAsync).mockReset();
  jest.mocked(isAvailableAsync).mockResolvedValue(true);
  jest.mocked(openDatabaseAsync).mockResolvedValue(destination);
});

it('稼働中のDBから整合した複製を作り、閉じてから共有し、一時ファイルを片付ける', async () => {
  await writeCalendarBackup(source);
  expect(backupDatabaseAsync).toHaveBeenCalledWith({ sourceDatabase: source, destDatabase: destination });
  expect(shareAsync).toHaveBeenCalledWith(expect.stringMatching(/\.sqlite$/), expect.any(Object));
  expect(closeAsync.mock.invocationCallOrder[0]).toBeLessThan(jest.mocked(shareAsync).mock.invocationCallOrder[0]);
  expect(mockDelete).toHaveBeenCalledTimes(1);
});

it('複製したDBからGoogleの予定・カーソル・外部カレンダーの設定を消去してから共有する', async () => {
  const execAsync = jest.mocked(destination.execAsync);

  await writeCalendarBackup(source);

  const cleanup = execAsync.mock.calls.findIndex(([sql]) => sql.includes('DELETE FROM google_calendar_events'));
  expect(cleanup).toBeGreaterThanOrEqual(0);
  expect(execAsync.mock.calls[cleanup][0]).toContain('DELETE FROM google_calendar_sync_state');
  const vacuum = execAsync.mock.calls.findIndex(([sql]) => sql.includes('VACUUM'));
  expect(vacuum).toBeGreaterThanOrEqual(cleanup);
  expect(destination.runAsync).toHaveBeenCalledWith(
    expect.stringContaining('DELETE FROM app_settings'),
    {
      $googleConnection: 'google_calendar_connection',
      $appleCalendarIds: 'apple_calendar_ids',
      $externalCalendarDisplay: 'external_calendar_display:*',
    },
  );
  const settingsCleanupOrder = jest.mocked(destination.runAsync).mock.invocationCallOrder[0];
  expect(settingsCleanupOrder).toBeLessThan(execAsync.mock.invocationCallOrder[vacuum]);
  expect(execAsync.mock.invocationCallOrder[vacuum]).toBeLessThan(jest.mocked(shareAsync).mock.invocationCallOrder[0]);
  expect(jest.mocked(backupDatabaseAsync).mock.invocationCallOrder[0]).toBeLessThan(execAsync.mock.invocationCallOrder[cleanup]);
  expect(execAsync.mock.invocationCallOrder[cleanup]).toBeLessThan(jest.mocked(shareAsync).mock.invocationCallOrder[0]);
});

it('複製からGoogleの予定を消去できなければ共有しない', async () => {
  jest.mocked(destination.execAsync).mockImplementationOnce(async () => undefined)
    .mockRejectedValueOnce(new Error('cleanup failed'));

  await expect(writeCalendarBackup(source)).rejects.toThrow('cleanup failed');

  expect(shareAsync).not.toHaveBeenCalled();
  expect(closeAsync).toHaveBeenCalledTimes(1);
  expect(mockDelete).toHaveBeenCalledTimes(1);
});

it('ファイル名に端末のローカル日付を使う', async () => {
  jest.useFakeTimers({ now: new Date(2026, 8, 8, 0, 30) });
  try {
    await writeCalendarBackup(source);

    expect(openDatabaseAsync).toHaveBeenCalledWith('zakkuri-calendar-2026-09-08.sqlite', {}, expect.any(String));
    expect(shareAsync).toHaveBeenCalledWith(expect.stringMatching(/zakkuri-calendar-2026-09-08\.sqlite$/), expect.any(Object));
  } finally {
    jest.useRealTimers();
  }
});

it('複製に失敗したら共有せず、一時ファイルを片付ける', async () => {
  jest.mocked(backupDatabaseAsync).mockRejectedValueOnce(new Error('copy failed'));
  await expect(writeCalendarBackup(source)).rejects.toThrow('copy failed');
  expect(shareAsync).not.toHaveBeenCalled();
  expect(closeAsync).toHaveBeenCalledTimes(1);
  expect(mockDelete).toHaveBeenCalledTimes(1);
});
