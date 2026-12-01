import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

export type AppleCalendarPermission = 'undetermined' | 'granted' | 'denied' | 'restricted';

export type AppleCalendar = {
  id: string;
  title: string;
  accountName: string;
};

export type AppleCalendarEvent = {
  calendarId: string;
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  seriesId: string | null;
};

export type AppleMembershipProduct = {
  id: string;
  title: string;
  price: string;
  period: string | null;
};

export type ApplePurchaseResult = 'purchased' | 'pending' | 'cancelled';

type Subscription = { remove(): void };
type AppleDeviceEvent = 'onCalendarChange' | 'onMembershipChange';

type AppleDeviceNativeModule = {
  getPermission(): Promise<unknown>;
  requestPermission(): Promise<unknown>;
  listCalendars(): Promise<AppleCalendar[]>;
  listEvents(ids: readonly string[], from: string, through: string): Promise<AppleCalendarEvent[]>;
  listProducts(ids: readonly string[]): Promise<AppleMembershipProduct[]>;
  getMembership(ids: readonly string[]): Promise<unknown>;
  purchase(id: string): Promise<unknown>;
  restore(): Promise<void>;
  addListener(event: AppleDeviceEvent, callback: () => void): Subscription;
};

function optionalNativeModule(): AppleDeviceNativeModule | null {
  return Platform.OS === 'ios'
    ? requireOptionalNativeModule<AppleDeviceNativeModule>('ZakkuriAppleCalendar')
    : null;
}

function nativeModule(): AppleDeviceNativeModule {
  const module = optionalNativeModule();
  if (module === null) {
    throw new Error('Apple のカレンダーと購入を利用できません');
  }
  return module;
}

function normalizePermission(value: unknown): AppleCalendarPermission {
  switch (value) {
    case 'granted':
    case 'undetermined':
    case 'restricted':
      return value;
    default:
      return 'denied';
  }
}

function subscribe(event: AppleDeviceEvent, callback: () => void): Subscription {
  return optionalNativeModule()?.addListener(event, callback) ?? { remove() {} };
}

export const appleDevice = {
  isAvailable(): boolean {
    return optionalNativeModule() !== null;
  },
  async getPermission(): Promise<AppleCalendarPermission> {
    return normalizePermission(await nativeModule().getPermission());
  },
  async requestPermission(): Promise<AppleCalendarPermission> {
    return normalizePermission(await nativeModule().requestPermission());
  },
  async listCalendars(): Promise<AppleCalendar[]> {
    return nativeModule().listCalendars();
  },
  /** 端末のタイムゾーンの日付で照会する。終日予定の終了日は範囲に含まない。 */
  async listEvents(ids: readonly string[], from: string, through: string): Promise<AppleCalendarEvent[]> {
    return nativeModule().listEvents(ids, from, through);
  },
  async listProducts(ids: readonly string[]): Promise<AppleMembershipProduct[]> {
    return nativeModule().listProducts(ids);
  },
  async getMembership(ids: readonly string[]): Promise<boolean> {
    const membership = await nativeModule().getMembership(ids);
    if (typeof membership !== 'boolean') {
      throw new Error('会員資格を確認できませんでした');
    }
    return membership;
  },
  async purchase(id: string): Promise<ApplePurchaseResult> {
    const result = await nativeModule().purchase(id);
    if (result === 'purchased' || result === 'pending' || result === 'cancelled') {
      return result;
    }
    throw new Error('購入結果を確認できませんでした');
  },
  async restore(): Promise<void> {
    await nativeModule().restore();
  },
  subscribeCalendarChange(callback: () => void): Subscription {
    return subscribe('onCalendarChange', callback);
  },
  subscribeMembershipChange(callback: () => void): Subscription {
    return subscribe('onMembershipChange', callback);
  },
};
