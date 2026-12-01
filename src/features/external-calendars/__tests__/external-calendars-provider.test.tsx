import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import { appleDevice } from '@/data/external-calendars/apple-device';
import { ExternalCalendarsProvider, useExternalCalendars } from '../external-calendars-provider';

const mockRepository = {
  getAppleCalendarIds: jest.fn(),
  setAppleCalendarIds: jest.fn(),
  getDeviceConnection: jest.fn(),
  getSyncState: jest.fn(),
  listEvents: jest.fn(),
};
jest.mock('@/data/sqlite/app-database-provider', () => ({ useRepositories: () => ({ googleSync: mockRepository }) }));
jest.mock('@/data/external-calendars/apple-device', () => ({
  appleDevice: {
    isAvailable: () => true, getMembership: jest.fn(), getPermission: jest.fn(), listCalendars: jest.fn(),
    listEvents: jest.fn(), subscribeMembershipChange: () => ({ remove() {} }),
    subscribeCalendarChange: () => ({ remove() {} }),
  },
}));
jest.mock('../device-calendar-config', () => ({ googleConfigured: true, membershipProductIds: ['hirogaru'] }));
jest.mock('../device-google-auth', () => ({}));
jest.mock('../device-google-sync', () => ({ synchronizeDeviceGoogle: async () => ({ kind: 'skipped' }) }));
jest.mock('../device-google-background', () => ({ setGoogleBackgroundRegistration: async () => {} }));

const date = '2026-12-01';
const event = { id: 'same-id', title: '予定', startsAt: date, endsAt: '2026-12-02', allDay: true, seriesId: null };

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  jest.spyOn(AppState, 'addEventListener').mockReturnValue({ remove: jest.fn() });
  jest.mocked(appleDevice.getMembership).mockResolvedValue(true);
  jest.mocked(appleDevice.getPermission).mockResolvedValue('granted');
  jest.mocked(appleDevice.listCalendars).mockResolvedValue([{ id: 'icloud', title: '個人', accountName: 'iCloud' }]);
  jest.mocked(appleDevice.listEvents).mockResolvedValue([{ ...event, calendarId: 'icloud' }]);
  mockRepository.getDeviceConnection.mockResolvedValue({ id: 'google-route', googleUserId: 'user', label: 'Google' });
  mockRepository.getAppleCalendarIds.mockResolvedValue(['icloud']);
  mockRepository.setAppleCalendarIds.mockResolvedValue(undefined);
  mockRepository.getSyncState.mockResolvedValue(null);
  mockRepository.listEvents.mockResolvedValue([{ ...event, googleUrl: null }]);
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
