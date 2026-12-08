import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useExternalCalendarMenu } from '../hooks/use-external-calendar-menu';

const connected: Parameters<typeof useExternalCalendarMenu>[0] = {
  enabled: true,
  membership: 'active',
  google: { kind: 'connected', label: '仕事用', calendarId: 'google' },
  applePermission: 'granted',
  appleCalendars: [{ id: 'apple', title: '家庭用', accountName: 'iCloud' }],
  appleCalendarIds: ['apple'],
  busy: false,
  error: null,
  appleSelectionStatus: 'ready',
  toggleAppleCalendar: jest.fn().mockResolvedValue(undefined),
};

it('保存済みの色と表示設定を提供元ごとに復元し、片方だけを切り替える', async () => {
  const settings = {
    getExternalCalendarDisplay: jest.fn().mockImplementation(async ({ source }) =>
      ({ visible: source === 'apple', colorId: source === 'google' ? 'orange' : 'purple' })),
    setExternalCalendarDisplay: jest.fn().mockResolvedValue(undefined),
  };
  const { result, rerender } = await renderHook((external: typeof connected) => useExternalCalendarMenu(external, settings), {
    initialProps: connected,
  });
  await waitFor(() => expect(result.current.calendars).toMatchObject([
    { name: '仕事用', visible: false, colorId: 'orange', isBusy: false },
    { name: '家庭用', visible: true, colorId: 'purple', isBusy: false },
  ]));
  expect(result.current.canShow('google', 'google')).toBe(false);
  expect(result.current.canShow('apple', 'apple')).toBe(true);

  await act(async () => { await result.current.setVisible(result.current.calendars[0].id, true); });
  expect(settings.setExternalCalendarDisplay).toHaveBeenCalledWith(
    expect.objectContaining({ source: 'google', calendarId: 'google' }),
    { visible: true, colorId: 'orange' }, expect.any(String),
  );
  expect(result.current.canShow('google', 'google')).toBe(true);
  expect(result.current.getColor('apple', 'apple')).toBe('purple');

  await rerender({ ...connected, membership: 'inactive' });
  expect(result.current.canShow('google', 'google')).toBe(false);
  expect(result.current.calendars).toEqual([]);
});

it('未選択の端末カレンダーも並べ、個別に表示を開始できる', async () => {
  const toggleAppleCalendar = jest.fn().mockResolvedValue(undefined);
  const settings = {
    getExternalCalendarDisplay: jest.fn().mockResolvedValue({ colorId: null, visible: true }),
    setExternalCalendarDisplay: jest.fn(),
  };
  const { result } = await renderHook(() => useExternalCalendarMenu({
    ...connected,
    appleCalendarIds: [],
    toggleAppleCalendar,
  }, settings));
  await waitFor(() => expect(result.current.calendars.find(({ name }) => name === '家庭用')).toMatchObject({
    visible: false, isBusy: false,
  }));
  const calendar = result.current.calendars.find(({ name }) => name === '家庭用')!;
  await act(async () => { await result.current.setVisible(calendar.id, true); });
  expect(toggleAppleCalendar).toHaveBeenCalledWith('apple');
});

it('端末カレンダーをリストと予定表示から外し、同じ色で戻せる', async () => {
  const settings = {
    getExternalCalendarDisplay: jest.fn().mockResolvedValue({ colorId: 'purple', visible: true }),
    setExternalCalendarDisplay: jest.fn().mockResolvedValue(undefined),
  };
  const { result } = await renderHook(() => useExternalCalendarMenu(connected, settings));
  await waitFor(() => expect(result.current.calendars.find(({ name }) => name === '家庭用')).toMatchObject({
    visible: true, isBusy: false,
  }));
  const calendar = result.current.calendars.find(({ name }) => name === '家庭用')!;
  await act(async () => { await result.current.setRemoved(calendar.id, true); });
  expect(settings.setExternalCalendarDisplay).toHaveBeenLastCalledWith(
    expect.objectContaining({ source: 'apple', calendarId: 'apple' }),
    { colorId: 'purple', visible: true, removed: true }, expect.any(String),
  );
  expect(result.current.calendars.map(({ name }) => name)).toEqual(['仕事用']);
  expect(result.current.canShow('apple', 'apple')).toBe(false);
  expect(result.current.removedCalendars).toMatchObject([{ id: calendar.id, name: '家庭用' }]);
  await act(async () => { await result.current.setRemoved(calendar.id, false); });
  expect(result.current.canShow('apple', 'apple')).toBe(true);
  expect(result.current.calendars.find(({ name }) => name === '家庭用')).toMatchObject({ colorId: 'purple' });
});
