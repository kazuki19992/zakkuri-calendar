import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import ExternalEventDetailRoute from '@/app/events/external/[id]';
import { appleDevice } from '@/data/external-calendars/apple-device';
import { ExternalCalendarsProvider, useExternalCalendars } from '../external-calendars-provider';

const mockRepository = {
  getAppleCalendarIds: jest.fn(),
  setAppleCalendarIds: jest.fn(),
  getDeviceConnection: jest.fn(),
  getSyncState: jest.fn(),
  getEvent: jest.fn(),
  listEvents: jest.fn(),
};
let mockEmulationEnabled = false;
let mockMembershipProductIds: readonly string[] = ['hirogaru'];
jest.mock('@/data/sqlite/app-database-provider', () => ({ useRepositories: () => ({ googleSync: mockRepository }) }));
jest.mock('@/data/external-calendars/apple-device', () => ({
  appleDevice: {
    isAvailable: () => true, getMembership: jest.fn(), getPermission: jest.fn(), listCalendars: jest.fn(),
    listEvents: jest.fn(), subscribeMembershipChange: jest.fn(), purchase: jest.fn(), restore: jest.fn(),
    subscribeCalendarChange: () => ({ remove() {} }),
  },
}));
jest.mock('../device-calendar-config', () => ({
  googleConfigured: true,
  get hirogaruEmulationEnabled() { return mockEmulationEnabled; },
  get membershipProductIds() { return mockMembershipProductIds; },
}));
jest.mock('../device-google-auth', () => ({}));
jest.mock('../device-google-sync', () => ({ synchronizeDeviceGoogle: async () => ({ kind: 'skipped' }) }));
jest.mock('../device-google-background', () => ({ setGoogleBackgroundRegistration: async () => {} }));
jest.mock('@/global.css', () => ({}));
jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'same-id', source: 'google', calendarId: 'google-route', date: '2026-12-01' }),
}));

const date = '2026-12-01';
const event = { id: 'same-id', title: '予定', startsAt: date, endsAt: '2026-12-02', allDay: true, seriesId: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => { resolve = complete; });
  return { promise, resolve };
}

beforeEach(() => {
  mockEmulationEnabled = false;
  mockMembershipProductIds = ['hirogaru'];
  jest.resetAllMocks();
  jest.useFakeTimers();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  jest.mocked(appleDevice.getMembership).mockResolvedValue(true);
  jest.mocked(appleDevice.subscribeMembershipChange).mockReturnValue({ remove: jest.fn() });
  jest.mocked(appleDevice.getPermission).mockResolvedValue('granted');
  jest.mocked(appleDevice.listCalendars).mockResolvedValue([{ id: 'icloud', title: '個人', accountName: 'iCloud' }]);
  jest.mocked(appleDevice.listEvents).mockResolvedValue([{ ...event, calendarId: 'icloud' }]);
  mockRepository.getDeviceConnection.mockResolvedValue({ id: 'google-route', googleUserId: 'user', label: 'Google' });
  mockRepository.getAppleCalendarIds.mockResolvedValue(['icloud']);
  mockRepository.setAppleCalendarIds.mockResolvedValue(undefined);
  mockRepository.getSyncState.mockResolvedValue(null);
  mockRepository.listEvents.mockResolvedValue([{ ...event, googleUrl: null }]);
  mockRepository.getEvent.mockResolvedValue({ ...event, googleUrl: null });
});

afterEach(() => { jest.useRealTimers(); });

test('同じIDの予定を別経路で表示し、端末側の選択解除は Google に影響しない', async () => {
  const { result } = await renderHook(useExternalCalendars, { wrapper: ExternalCalendarsProvider });
  await waitFor(() => expect(result.current.google.kind).toBe('connected'));
  expect(await result.current.listEvents(date, date)).toEqual([
    expect.objectContaining({ source: 'google', calendarId: 'google-route' }),
    expect.objectContaining({ source: 'apple', calendarId: 'icloud' }),
  ]);
  await act(async () => { await result.current.toggleAppleCalendar('icloud'); });
  expect(await result.current.listEvents(date, date)).toEqual([expect.objectContaining({ source: 'google' })]);
  expect(mockRepository.setAppleCalendarIds).toHaveBeenCalledWith([]);
});

test('有料資格がない端末では両方の予定を取得しない', async () => {
  jest.mocked(appleDevice.getMembership).mockResolvedValue(false);
  const { result } = await renderHook(useExternalCalendars, { wrapper: ExternalCalendarsProvider });
  await waitFor(() => expect(result.current.membership).toBe('inactive'));
  expect(await result.current.listEvents(date, date)).toEqual([]);
  expect(appleDevice.listEvents).not.toHaveBeenCalled();
  expect(mockRepository.listEvents).not.toHaveBeenCalled();
});

test('開発フラグが有効ならStoreKit製品IDがなくても会員向けの端末カレンダーを使える', async () => {
  mockEmulationEnabled = true;
  mockMembershipProductIds = [];
  jest.mocked(appleDevice.getMembership).mockResolvedValue(false);
  const { result } = await renderHook(useExternalCalendars, { wrapper: ExternalCalendarsProvider });

  expect(result.current).toMatchObject({ enabled: true, membership: 'active', membershipEmulated: true });
  await waitFor(() => expect(result.current.appleCalendarIds).toEqual(['icloud']));
  expect(await result.current.listEvents(date, date)).toContainEqual(expect.objectContaining({ source: 'apple' }));
  await act(async () => { await result.current.purchase('hirogaru'); await result.current.restore(); });
  expect(appleDevice.getMembership).not.toHaveBeenCalled();
  expect(appleDevice.purchase).not.toHaveBeenCalled();
  expect(appleDevice.restore).not.toHaveBeenCalled();
});

test('直接開いた外部予定は会員資格と連携の確認が終わるまで読み込み中になる', async () => {
  const membership = deferred<boolean>();
  const connection = deferred<{ id: string; googleUserId: string; label: string }>();
  jest.mocked(appleDevice.getMembership).mockReturnValueOnce(membership.promise);
  mockRepository.getDeviceConnection.mockReturnValueOnce(connection.promise);

  await render(<ExternalCalendarsProvider><ExternalEventDetailRoute /></ExternalCalendarsProvider>);
  expect(screen.getByLabelText('予定を読み込み中')).toBeOnTheScreen();
  expect(mockRepository.getEvent).not.toHaveBeenCalled();

  await act(async () => { membership.resolve(true); });
  expect(screen.getByLabelText('予定を読み込み中')).toBeOnTheScreen();
  expect(mockRepository.getEvent).not.toHaveBeenCalled();

  await act(async () => { connection.resolve({ id: 'google-route', googleUserId: 'user', label: 'Google' }); });
  expect(await screen.findByRole('header', { name: '予定' })).toBeOnTheScreen();
});

test('会員資格の確認に失敗した外部予定は再読み込みで資格から確認し直す', async () => {
  jest.mocked(appleDevice.getMembership).mockRejectedValueOnce(new Error('StoreKit'));
  await render(<ExternalCalendarsProvider><ExternalEventDetailRoute /></ExternalCalendarsProvider>);

  expect(await screen.findByText('予定を読み込めませんでした')).toBeOnTheScreen();
  expect(mockRepository.getEvent).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '再読み込み' }));

  expect(await screen.findByRole('header', { name: '予定' })).toBeOnTheScreen();
  expect(appleDevice.getMembership).toHaveBeenCalledTimes(2);
});

test('保存済みのGoogle連携の取得に失敗した場合も詳細画面から再読み込みできる', async () => {
  mockRepository.getDeviceConnection.mockRejectedValueOnce(new Error('SQLite'));
  await render(<ExternalCalendarsProvider><ExternalEventDetailRoute /></ExternalCalendarsProvider>);

  expect(await screen.findByText('予定を読み込めませんでした')).toBeOnTheScreen();
  expect(mockRepository.getEvent).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: '再読み込み' }));

  expect(await screen.findByRole('header', { name: '予定' })).toBeOnTheScreen();
});

test('会員資格の失効を確認した後に古い有効の応答が届いても予定を表示しない', async () => {
  const { result } = await renderHook(useExternalCalendars, { wrapper: ExternalCalendarsProvider });
  await waitFor(() => expect(result.current.google.kind).toBe('connected'));
  const listener = jest.mocked(appleDevice.subscribeMembershipChange).mock.calls[0][0];
  const older = deferred<boolean>();
  jest.mocked(appleDevice.getMembership).mockReturnValueOnce(older.promise).mockResolvedValueOnce(false);
  await act(async () => { listener(); listener(); });
  expect(result.current.membership).toBe('inactive');

  await act(async () => { older.resolve(true); });
  expect(result.current.membership).toBe('inactive');
  expect(await result.current.listEvents(date, date)).toEqual([]);
});
