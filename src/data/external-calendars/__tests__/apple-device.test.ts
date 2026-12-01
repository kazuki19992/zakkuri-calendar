import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { appleDevice } from '../apple-device';

jest.mock('expo', () => ({ requireOptionalNativeModule: jest.fn() }));

const originalPlatform = Platform.OS;
const loadNativeModule = jest.mocked(requireOptionalNativeModule);
const native = {
  getPermission: jest.fn(),
  requestPermission: jest.fn(),
  listCalendars: jest.fn(),
  listEvents: jest.fn(),
  listProducts: jest.fn(),
  getMembership: jest.fn(),
  purchase: jest.fn(),
  restore: jest.fn(),
  addListener: jest.fn(),
};

beforeEach(() => {
  jest.resetAllMocks();
  Platform.OS = 'ios';
  loadNativeModule.mockReturnValue(native);
});

afterAll(() => {
  Platform.OS = originalPlatform;
});

test.each(['android', 'web'] as const)('%s では iOS モジュールにアクセスしない', async (platform) => {
  Platform.OS = platform;

  expect(appleDevice.isAvailable()).toBe(false);
  await expect(appleDevice.getMembership(['membership'])).rejects.toThrow();
  expect(loadNativeModule).not.toHaveBeenCalled();
});

test('iOS でもネイティブモジュールがなければ購入・復元を利用できない', async () => {
  loadNativeModule.mockReturnValue(null);

  expect(appleDevice.isAvailable()).toBe(false);
  await expect(appleDevice.restore()).rejects.toThrow();
});

test.each(['undetermined', 'granted', 'denied', 'restricted'] as const)(
  'カレンダー権限の %s を利用側へ返す',
  async (permission) => {
    native.getPermission.mockResolvedValue(permission);
    native.requestPermission.mockResolvedValue(permission);

    await expect(appleDevice.getPermission()).resolves.toBe(permission);
    await expect(appleDevice.requestPermission()).resolves.toBe(permission);
  },
);

test('未知のカレンダー権限を読み取り可能として扱わない', async () => {
  native.getPermission.mockResolvedValue('writeOnly');

  await expect(appleDevice.getPermission()).resolves.toBe('denied');
});

test('カレンダー名と所属アカウント名を返す', async () => {
  const calendars = [{ id: 'local', title: '家族', accountName: 'iCloud' }];
  native.listCalendars.mockResolvedValue(calendars);

  await expect(appleDevice.listCalendars()).resolves.toEqual(calendars);
});

test('選択中のカレンダーと両端を含むローカル日付を EventKit に渡す', async () => {
  const events = [{
    calendarId: 'local',
    id: 'event:2026-12-01',
    title: '終日の予定',
    startsAt: '2026-12-01',
    endsAt: '2026-12-03',
    allDay: true,
    seriesId: 'series',
  }];
  native.listEvents.mockResolvedValue(events);

  await expect(appleDevice.listEvents(['local'], '2026-12-01', '2026-12-02')).resolves.toEqual(events);
  expect(native.listEvents).toHaveBeenCalledWith(['local'], '2026-12-01', '2026-12-02');
});

test('StoreKit が返す価格と契約期間で商品を表示できる', async () => {
  const products = [{ id: 'membership', title: 'ひろがる', price: '¥400', period: '1か月' }];
  native.listProducts.mockResolvedValue(products);

  await expect(appleDevice.listProducts(['membership'])).resolves.toEqual(products);
  expect(native.listProducts).toHaveBeenCalledWith(['membership']);
});

test.each([true, false])('StoreKit の資格結果 %s を返す', async (verified) => {
  native.getMembership.mockResolvedValue(verified);

  await expect(appleDevice.getMembership(['membership'])).resolves.toBe(verified);
  expect(native.getMembership).toHaveBeenCalledWith(['membership']);
});

test('不正な資格結果を失効や有効として扱わず検証エラーを返す', async () => {
  native.getMembership.mockResolvedValue('true');

  await expect(appleDevice.getMembership(['membership'])).rejects.toThrow();
});

test.each(['purchased', 'pending', 'cancelled'] as const)('購入結果 %s を返す', async (result) => {
  native.purchase.mockResolvedValue(result);

  await expect(appleDevice.purchase('membership')).resolves.toBe(result);
  expect(native.purchase).toHaveBeenCalledWith('membership');
});

test('未知の購入結果を購入成功として扱わない', async () => {
  native.purchase.mockResolvedValue('success');

  await expect(appleDevice.purchase('membership')).rejects.toThrow();
});

test('復元できなければ StoreKit の失敗を呼び出し元に返す', async () => {
  native.restore.mockRejectedValue(new Error('App Store と通信できません'));

  await expect(appleDevice.restore()).rejects.toThrow('App Store と通信できません');
});

test.each([
  ['subscribeCalendarChange', 'onCalendarChange'],
  ['subscribeMembershipChange', 'onMembershipChange'],
] as const)('%s でネイティブの変更通知を受け取り購読解除できる', (subscribe, event) => {
  const listener = jest.fn();
  const remove = jest.fn();
  native.addListener.mockReturnValue({ remove });

  const subscription = appleDevice[subscribe](listener);
  expect(native.addListener).toHaveBeenCalledWith(event, listener);

  subscription.remove();
  expect(remove).toHaveBeenCalledTimes(1);
});
