import { fireEvent, render, screen } from '@testing-library/react-native';
import { appleDevice } from '@/data/external-calendars/apple-device';
import type { useExternalCalendars } from '../../external-calendars-provider';
import { ExternalCalendarsSettingsScreen } from '../external-calendars-settings-screen';

jest.mock('@/global.css', () => ({}));
jest.mock('@/data/external-calendars/apple-device', () => ({ appleDevice: { listProducts: jest.fn() } }));
jest.mock('../../device-calendar-config', () => ({ membershipProductIds: ['monthly'] }));

const monthly = { id: 'monthly', title: 'ひろがる月額', price: '¥200', period: '1か月' };

beforeEach(() => {
  jest.mocked(appleDevice.listProducts).mockReset().mockResolvedValue([monthly]);
});

function settings(overrides: Partial<ReturnType<typeof useExternalCalendars>> = {}): ReturnType<typeof useExternalCalendars> {
  const action = () => jest.fn().mockResolvedValue(undefined);
  return {
    enabled: true, googleAvailable: true, busy: false, membership: 'active', membershipEmulated: false,
    membershipStatus: 'ready', googleConnectionStatus: 'ready', appleSelectionStatus: 'ready',
    google: { kind: 'disconnected' }, lastGoogleSyncAt: null,
    applePermission: 'undetermined', appleCalendars: [], appleCalendarIds: [],
    error: null, revision: 0, listEvents: jest.fn().mockResolvedValue([]),
    getEvent: jest.fn().mockResolvedValue(null), requestApplePermission: action(),
    toggleAppleCalendar: action(), connectGoogle: action(), disconnectGoogle: action(),
    syncGoogle: action(), purchase: action(), restore: action(), retryInitialization: jest.fn(),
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

it('テスト用の会員資格では連携操作を表示し、空のひろがるグループや購入復元の操作を出さない', async () => {
  await render(<ExternalCalendarsSettingsScreen state={settings({ membershipEmulated: true })} />);
  expect(screen.queryByText('ひろがる')).toBeNull();
  expect(screen.getByRole('button', { name: 'Google カレンダーを連携' })).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: '購入を復元' })).toBeNull();
});

it('会員資格がない場合は画面を開くだけで価格と期間を表示し、購入と復元を案内する', async () => {
  const state = settings({ membership: 'inactive' });
  await render(<ExternalCalendarsSettingsScreen state={state} />);
  await fireEvent.press(await screen.findByRole('button', { name: 'ひろがる月額、¥200 / 1か月' }));
  expect(appleDevice.listProducts).toHaveBeenCalledWith(['monthly']);
  expect(state.purchase).toHaveBeenCalledWith('monthly');
  await fireEvent.press(screen.getByRole('button', { name: '購入を復元' }));
  expect(state.restore).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('button', { name: 'Google カレンダーを連携' })).toBeNull();
  expect(screen.queryByRole('button', { name: '端末のカレンダーへのアクセスを許可' })).toBeNull();
});

it('プラン取得に失敗したら再試行でプランを取得できる', async () => {
  jest.mocked(appleDevice.listProducts).mockRejectedValueOnce(new Error('StoreKit'));
  await render(<ExternalCalendarsSettingsScreen state={settings({ membership: 'inactive' })} />);
  expect(await screen.findByRole('alert')).toHaveTextContent('購入プランを読み込めませんでした。');
  await fireEvent.press(screen.getByRole('button', { name: 'プランを再読み込み' }));
  expect(await screen.findByRole('button', { name: 'ひろがる月額、¥200 / 1か月' })).toBeOnTheScreen();
});

it('ストアから商品が返らなかった場合は利用できるプランがないと案内する', async () => {
  jest.mocked(appleDevice.listProducts).mockResolvedValueOnce([]);
  await render(<ExternalCalendarsSettingsScreen state={settings({ membership: 'inactive' })} />);
  expect(await screen.findByText('現在利用できるプランがありません。')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'プランを再読み込み' })).toBeOnTheScreen();
});
