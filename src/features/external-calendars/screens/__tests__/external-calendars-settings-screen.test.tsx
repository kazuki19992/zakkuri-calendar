import { fireEvent, render, screen } from '@testing-library/react-native';
import type { useExternalCalendars } from '../../external-calendars-provider';
import { ExternalCalendarsSettingsScreen } from '../external-calendars-settings-screen';

jest.mock('@/global.css', () => ({}));

function settings(overrides: Partial<ReturnType<typeof useExternalCalendars>> = {}): ReturnType<typeof useExternalCalendars> {
  const action = () => jest.fn().mockResolvedValue(undefined);
  return {
    enabled: true, googleAvailable: true, busy: false, membership: 'active',
    google: { kind: 'disconnected' }, lastGoogleSyncAt: null,
    applePermission: 'undetermined', appleCalendars: [], appleCalendarIds: [],
    products: [], error: null, revision: 0, listEvents: jest.fn().mockResolvedValue([]),
    getEvent: jest.fn().mockResolvedValue(null), requestApplePermission: action(),
    toggleAppleCalendar: action(), connectGoogle: action(), disconnectGoogle: action(),
    syncGoogle: action(), loadProducts: action(), purchase: action(), restore: action(),
    ...overrides,
  };
}

it('フルアクセスが必要な理由を説明してから権限を求め、Google の連携ボタンも表示する', async () => {
  const state = settings();
  await render(<ExternalCalendarsSettingsScreen state={state} />);
  expect(screen.getByText(/フルアクセス.*読み取り専用/)).toBeOnTheScreen();
  expect(screen.getByText(/同じ Google カレンダー.*両方/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: '端末のカレンダーへのアクセスを許可' }));
  expect(state.requestApplePermission).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Google カレンダーを連携' }));
  expect(state.connectGoogle).toHaveBeenCalledTimes(1);
});

it('Google の接続設定がなくても端末のカレンダーを個別に選べる', async () => {
  const state = settings({ googleAvailable: false, applePermission: 'granted',
    appleCalendars: [{ id: 'work', title: '予定', accountName: 'iCloud' },
      { id: 'home', title: '予定', accountName: 'Gmail' }], appleCalendarIds: ['home'] });
  await render(<ExternalCalendarsSettingsScreen state={state} />);
  expect(screen.queryByRole('button', { name: 'Google カレンダーを連携' })).toBeNull();
  const work = screen.getByHintText('iCloud');
  expect(work.props.value).toBe(false);
  expect(screen.getByHintText('Gmail').props.value).toBe(true);
  await fireEvent(work, 'valueChange', true);
  expect(state.toggleAppleCalendar).toHaveBeenCalledWith('work');
});

it('端末から取得した価格と期間を表示し、会員資格がない間は購入と復元を案内する', async () => {
  const state = settings({ membership: 'inactive', products: [{ id: 'monthly', title: 'ひろがる月額', price: '¥300', period: '1か月' }] });
  await render(<ExternalCalendarsSettingsScreen state={state} />);
  await fireEvent.press(screen.getByRole('button', { name: 'ひろがる月額、¥300 / 1か月' }));
  expect(state.purchase).toHaveBeenCalledWith('monthly');
  await fireEvent.press(screen.getByRole('button', { name: '購入を復元' }));
  expect(state.restore).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'Google カレンダーを連携' })).toBeNull();
  expect(screen.queryByRole('button', { name: '端末のカレンダーへのアクセスを許可' })).toBeNull();
});
