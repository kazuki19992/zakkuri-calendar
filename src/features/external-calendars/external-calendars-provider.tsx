import { createContext, type PropsWithChildren, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import * as Crypto from 'expo-crypto';

import { appleDevice } from '@/data/external-calendars/apple-device';
import { useRepositories } from '@/data/sqlite/app-database-provider';
import { googleConfigured, hirogaruEmulationEnabled, membershipProductIds } from './device-calendar-config';
import { authorizeDeviceGoogle, disconnectDeviceGoogle, readDeviceGoogleToken } from './device-google-auth';
import { setGoogleBackgroundRegistration } from './device-google-background';
import { synchronizeDeviceGoogle } from './device-google-sync';
import { readHirogaruMembership } from './hirogaru-membership';

export type ExternalCalendarEvent = Readonly<{
  source: 'google' | 'apple';
  calendarId: string;
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  allDay: boolean;
  seriesId: string | null;
  link: string | null;
}>;

type GoogleConnection = { kind: 'disconnected' } | { kind: 'reconnect' } | { kind: 'connected'; calendarId: string; label: string };
type ApplePermission = Awaited<ReturnType<typeof appleDevice.getPermission>>;
type AppleCalendars = Awaited<ReturnType<typeof appleDevice.listCalendars>>;
type LoadStatus = 'loading' | 'ready' | 'error';

export type ExternalCalendarsContext = Readonly<{
  enabled: boolean;
  googleAvailable: boolean;
  busy: boolean;
  membership: 'unknown' | 'active' | 'inactive';
  membershipEmulated: boolean;
  membershipStatus: LoadStatus;
  googleConnectionStatus: LoadStatus;
  appleSelectionStatus: LoadStatus;
  google: GoogleConnection;
  lastGoogleSyncAt: string | null;
  applePermission: ApplePermission;
  appleCalendars: AppleCalendars;
  appleCalendarIds: readonly string[];
  error: string | null;
  revision: number;
  listEvents(from: string, through: string): Promise<ExternalCalendarEvent[]>;
  getEvent(source: ExternalCalendarEvent['source'], calendarId: string, id: string, date: string): Promise<ExternalCalendarEvent | null>;
  retryInitialization(): void;
  requestApplePermission(): Promise<void>;
  toggleAppleCalendar(id: string): Promise<void>;
  connectGoogle(): Promise<void>;
  disconnectGoogle(): Promise<void>;
  syncGoogle(): Promise<void>;
  purchase(id: string): Promise<void>;
  restore(): Promise<void>;
}>;

const DISCONNECTED = { kind: 'disconnected' } as const;
const noAction = async () => {};
const DISABLED: ExternalCalendarsContext = {
  enabled: false, googleAvailable: false, busy: false, membership: 'unknown', membershipEmulated: false, google: DISCONNECTED,
  membershipStatus: 'ready', googleConnectionStatus: 'ready', appleSelectionStatus: 'ready',
  lastGoogleSyncAt: null, applePermission: 'undetermined', appleCalendars: [], appleCalendarIds: [],
  error: null, revision: 0, listEvents: async () => [], getEvent: async () => null,
  retryInitialization: () => {},
  requestApplePermission: noAction, toggleAppleCalendar: noAction, connectGoogle: noAction, disconnectGoogle: noAction,
  syncGoogle: noAction, purchase: noAction, restore: noAction,
};
const Context = createContext<ExternalCalendarsContext>(DISABLED);

export function useExternalCalendars() {
  return useContext(Context);
}

export function ExternalCalendarsProvider({ children }: PropsWithChildren) {
  if (!appleDevice.isAvailable() || (!hirogaruEmulationEnabled && membershipProductIds.length === 0)) return <>{children}</>;
  return <DeviceCalendarsProvider>{children}</DeviceCalendarsProvider>;
}

function DeviceCalendarsProvider({ children }: PropsWithChildren) {
  const { googleSync: repository } = useRepositories();
  const [membership, setMembership] = useState<ExternalCalendarsContext['membership']>(hirogaruEmulationEnabled ? 'active' : 'unknown');
  const [membershipStatus, setMembershipStatus] = useState<LoadStatus>(hirogaruEmulationEnabled ? 'ready' : 'loading');
  const [googleConnectionStatus, setGoogleConnectionStatus] = useState<LoadStatus>(googleConfigured ? 'loading' : 'ready');
  const [appleSelectionStatus, setAppleSelectionStatus] = useState<LoadStatus>('loading');
  const [initializationAttempt, setInitializationAttempt] = useState(0);
  const [google, setGoogle] = useState<GoogleConnection>(DISCONNECTED);
  const [lastGoogleSyncAt, setLastGoogleSyncAt] = useState<string | null>(null);
  const [applePermission, setApplePermission] = useState<ApplePermission>('undetermined');
  const [appleCalendars, setAppleCalendars] = useState<AppleCalendars>([]);
  const [appleCalendarIds, setAppleCalendarIds] = useState<readonly string[]>([]);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');
  const operation = useRef<{ controller: AbortController; result: Promise<boolean> } | null>(null);
  const actionRunning = useRef(false);
  const appleSelectionVersion = useRef(0);
  const latestMembershipCheck = useRef<Promise<boolean> | null>(null);
  const blocked = useRef(false);

  const changed = useCallback(() => setRevision(value => value + 1), []);
  const cancelSync = useCallback(() => {
    operation.current?.controller.abort();
    operation.current = null;
  }, []);

  const refreshMembership = useCallback((): Promise<boolean> => {
    setMembershipStatus(previous => previous === 'error' ? 'loading' : previous);
    // 古い照会を待っている呼び出し元も、最新の資格判定を使う。
    const check: Promise<boolean> = readHirogaruMembership().then(active => {
      if (latestMembershipCheck.current !== check) return latestMembershipCheck.current ?? false;
      setMembership(active ? 'active' : 'inactive');
      setMembershipStatus('ready');
      if (!active) cancelSync();
      return active;
    }, (failure: unknown) => {
      if (latestMembershipCheck.current !== check) return latestMembershipCheck.current ?? false;
      setMembershipStatus('error');
      throw failure;
    });
    latestMembershipCheck.current = check;
    return check;
  }, [cancelSync]);

  const refreshApple = useCallback(async () => {
    try {
      const permission = await appleDevice.getPermission();
      setApplePermission(permission);
      setAppleCalendars(permission === 'granted' ? await appleDevice.listCalendars() : []);
    } catch {
      setApplePermission('restricted');
      setAppleCalendars([]);
    } finally {
      changed();
    }
  }, [changed]);

  const runSync = useCallback((): Promise<boolean> => {
    if (!googleConfigured || blocked.current) return Promise.resolve(true);
    if (operation.current) return operation.current.result;
    const controller = new AbortController();
    const result = synchronizeDeviceGoogle({
      repository,
      getMembership: refreshMembership,
      getAccessToken: readDeviceGoogleToken,
      signal: controller.signal,
    }).then(async outcome => {
      if (controller.signal.aborted) return true;
      if (outcome.kind === 'inactive') setLastGoogleSyncAt(null);
      if (outcome.kind === 'disconnected') {
        setGoogle(DISCONNECTED);
        setGoogleConnectionStatus('ready');
      }
      if (outcome.kind === 'reconnect') {
        setGoogle({ kind: 'reconnect' });
        setGoogleConnectionStatus('ready');
        setLastGoogleSyncAt(null);
        changed();
      }
      if (outcome.kind === 'synced') {
        const connection = await repository.getDeviceConnection();
        if (controller.signal.aborted || connection?.id !== outcome.calendarId) return true;
        setGoogle({ kind: 'connected', calendarId: connection.id, label: connection.label });
        setGoogleConnectionStatus('ready');
        setLastGoogleSyncAt(outcome.lastSyncedAt);
        changed();
      }
      if (outcome.kind === 'synced' || outcome.kind === 'reconnect') setError(null);
      return true;
    }).catch(() => {
      if (!controller.signal.aborted) setError('Google カレンダーを同期できませんでした。');
      return false;
    }).finally(() => {
      if (operation.current?.controller === controller) operation.current = null;
    });
    operation.current = { controller, result };
    return result;
  }, [changed, refreshMembership, repository]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      setForeground(state === 'active');
      if (state !== 'active') cancelSync();
    });
    return () => {
      subscription.remove();
      cancelSync();
    };
  }, [cancelSync]);

  useEffect(() => {
    if (!foreground) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 60_000;
    async function poll() {
      const success = await runSync();
      if (cancelled) return;
      delay = success ? 60_000 : Math.min(delay * 2, 480_000);
      timer = setTimeout(() => { void poll(); }, delay * (0.75 + Math.random() * 0.5));
    }
    async function loadAppleSelection() {
      setAppleSelectionStatus(previous => previous === 'error' ? 'loading' : previous);
      try {
        const selectionVersion = appleSelectionVersion.current;
        const [isMember, selected] = await Promise.all([refreshMembership(), repository.getAppleCalendarIds()]);
        if (cancelled) return;
        if (appleSelectionVersion.current === selectionVersion) setAppleCalendarIds(selected);
        if (isMember) await refreshApple();
        if (!cancelled) setAppleSelectionStatus('ready');
      } catch (failure) {
        if (!cancelled) setAppleSelectionStatus(previous => previous === 'ready' ? previous : 'error');
        throw failure;
      }
    }
    async function loadGoogleConnection() {
      if (!googleConfigured) return;
      setGoogleConnectionStatus(previous => previous === 'error' ? 'loading' : previous);
      try {
        const connection = await repository.getDeviceConnection();
        if (cancelled || blocked.current) return;
        if (connection) {
          const state = await repository.getSyncState(connection.id);
          const currentConnection = await repository.getDeviceConnection();
          if (cancelled || blocked.current || currentConnection?.id !== connection.id) return;
          setGoogle(previous => previous.kind === 'reconnect' ? previous : {
            kind: 'connected', label: connection.label, calendarId: connection.id,
          });
          setLastGoogleSyncAt(state?.lastSyncedAt ?? null);
        } else {
          setGoogle(DISCONNECTED);
          setLastGoogleSyncAt(null);
        }
        setGoogleConnectionStatus('ready');
      } catch (failure) {
        if (!cancelled) setGoogleConnectionStatus(previous => previous === 'ready' ? previous : 'error');
        throw failure;
      }
    }
    async function load() {
      const results = await Promise.allSettled([loadAppleSelection(), loadGoogleConnection()]);
      if (cancelled) return;
      if (results.some(result => result.status === 'rejected')) setError('外部カレンダーの設定を読み込めませんでした。');
      if (googleConfigured) void poll();
    }
    timer = setTimeout(() => { void load(); }, 0);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [foreground, initializationAttempt, refreshApple, refreshMembership, repository, runSync]);

  useEffect(() => {
    if (!foreground || hirogaruEmulationEnabled) return;
    const subscription = appleDevice.subscribeMembershipChange(() => {
      void refreshMembership().then(async active => {
        if (!active) return;
        await refreshApple();
        await runSync();
      }).catch(() => setError('購入資格を確認できませんでした。'));
    });
    return () => subscription.remove();
  }, [foreground, refreshApple, refreshMembership, runSync]);

  useEffect(() => {
    if (membership !== 'active' || applePermission !== 'granted' || !foreground) return;
    const subscription = appleDevice.subscribeCalendarChange(() => { void refreshApple(); });
    return () => subscription.remove();
  }, [applePermission, foreground, membership, refreshApple]);

  useEffect(() => {
    if (membership === 'unknown') return;
    void setGoogleBackgroundRegistration(membership === 'active' && google.kind === 'connected').catch(() => {
      // タスクを登録できない端末でも、起動時と表示中の取得を継続する。
    });
  }, [google.kind, membership]);

  const googleId = membership === 'active' && google.kind === 'connected' ? google.calendarId : null;
  const appleVisibleIds = membership === 'active' && applePermission === 'granted' ? appleCalendarIds : null;

  const listEvents = useCallback(async (from: string, through: string): Promise<ExternalCalendarEvent[]> => {
    const [fromGoogle, fromApple] = await Promise.all([
      googleId ? repository.listEvents(googleId, from, through).catch(() => []) : [],
      appleVisibleIds?.length ? appleDevice.listEvents(appleVisibleIds, from, through).catch(() => []) : [],
    ]);
    return [
      ...fromGoogle.map(({ googleUrl, ...event }) => ({
        ...event, source: 'google' as const, calendarId: googleId!, link: googleUrl,
      })),
      ...fromApple.map(event => ({ ...event, source: 'apple' as const, link: null })),
    ];
  }, [appleVisibleIds, googleId, repository]);

  const getEvent = useCallback(async (source: ExternalCalendarEvent['source'], calendarId: string, id: string, date: string): Promise<ExternalCalendarEvent | null> => {
    if (source === 'apple') {
      if (!appleVisibleIds?.includes(calendarId)) return null;
      const item = (await appleDevice.listEvents([calendarId], date, date)).find(event => event.id === id);
      return item ? { ...item, source, link: null } : null;
    }
    if (googleId !== calendarId) return null;
    const item = await repository.getEvent(calendarId, id);
    return item ? { ...item, source, calendarId, link: item.googleUrl } : null;
  }, [appleVisibleIds, googleId, repository]);

  async function act(work: () => Promise<void>, failureMessage: string) {
    if (actionRunning.current) return;
    actionRunning.current = true;
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch {
      setError(failureMessage);
    } finally {
      actionRunning.current = false;
      setBusy(false);
    }
  }

  async function afterPurchase() {
    if (!await refreshMembership()) return;
    await refreshApple();
    await runSync();
  }

  const value: ExternalCalendarsContext = {
    enabled: true, googleAvailable: googleConfigured, busy, membership, membershipEmulated: hirogaruEmulationEnabled,
    google, lastGoogleSyncAt,
    membershipStatus, googleConnectionStatus, appleSelectionStatus,
    applePermission, appleCalendars, appleCalendarIds, error, revision, listEvents, getEvent,
    retryInitialization: () => setInitializationAttempt(attempt => attempt + 1),
    requestApplePermission: () => act(async () => {
      if (!await refreshMembership()) return;
      await appleDevice.requestPermission();
      await refreshApple();
    }, 'カレンダーの許可を確認できませんでした。'),
    toggleAppleCalendar: id => act(async () => {
      if (membership !== 'active' || applePermission !== 'granted' || !appleCalendars.some(calendar => calendar.id === id)) return;
      const next = appleCalendarIds.includes(id) ? appleCalendarIds.filter(value => value !== id) : [...appleCalendarIds, id];
      appleSelectionVersion.current += 1;
      await repository.setAppleCalendarIds(next);
      setAppleCalendarIds(next);
      changed();
    }, 'カレンダーの表示を変更できませんでした。'),
    connectGoogle: () => act(async () => {
      if (!await refreshMembership()) return;
      blocked.current = true;
      cancelSync();
      try {
        const user = await authorizeDeviceGoogle();
        if (!user) return;
        const id = Crypto.randomUUID();
        await repository.setDeviceConnection({ ...user, id });
        setGoogle({ kind: 'connected', label: user.label, calendarId: id });
        setGoogleConnectionStatus('ready');
        setLastGoogleSyncAt(null);
        changed();
      } finally {
        blocked.current = false;
      }
      await runSync();
    }, 'Google カレンダーを連携できませんでした。'),
    disconnectGoogle: () => act(async () => {
      blocked.current = true;
      cancelSync();
      try {
        await repository.setDeviceConnection(null);
        setGoogle(DISCONNECTED);
        setGoogleConnectionStatus('ready');
        setLastGoogleSyncAt(null);
        changed();
        await disconnectDeviceGoogle();
      } finally {
        blocked.current = false;
      }
    }, 'Google カレンダーの解除を確認できませんでした。'),
    syncGoogle: () => act(async () => { await runSync(); }, 'Google カレンダーを同期できませんでした。'),
    purchase: hirogaruEmulationEnabled ? noAction : id => act(async () => {
      if (!membershipProductIds.includes(id)) return;
      const result = await appleDevice.purchase(id);
      if (result === 'purchased') await afterPurchase();
      if (result === 'pending') setError('購入の承認を待っています。');
    }, '購入を完了できませんでした。'),
    restore: hirogaruEmulationEnabled ? noAction : () => act(async () => {
      await appleDevice.restore();
      await afterPurchase();
    }, '購入を復元できませんでした。'),
  };
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
