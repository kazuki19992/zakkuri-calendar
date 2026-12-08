import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EventColorId } from '@/domain/calendar/event-color';
import type {
  ExternalCalendarDisplayPreference,
  ExternalCalendarDisplayRepository,
  ExternalCalendarKey,
} from '@/domain/calendar/repositories';
import { EXTERNAL_CALENDAR_LABELS } from '../external-calendar-labels';
import type { ExternalCalendarsContext } from '../external-calendars-provider';
import { useExternalCalendarVisibility } from './use-external-calendar-visibility';

type LinkedCalendar = ExternalCalendarKey & Readonly<{ name: string; sourceLabel: string }>;

function keyFor({ source, calendarId }: ExternalCalendarKey): string {
  return JSON.stringify([source, calendarId]);
}

const initialColors = ['purple', 'orange', 'teal', 'red', 'blue', 'ochre', 'gray', 'green'] as const;

function defaultColor({ source, calendarId }: ExternalCalendarKey): EventColorId {
  if (source === 'google') return 'blue';
  // 選択中のカレンダーが入れ替わっても既存の予定は同じ色で表示する。
  const index = Array.from(calendarId).reduce((hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0, 0);
  return initialColors[index % initialColors.length];
}

const defaultPreference: ExternalCalendarDisplayPreference = { visible: true, colorId: null };

export function useExternalCalendarMenu(external: Pick<ExternalCalendarsContext,
  'enabled' | 'membership' | 'google' | 'applePermission' | 'appleCalendars' | 'appleCalendarIds'
  | 'appleSelectionStatus' | 'busy' | 'toggleAppleCalendar' | 'error'>, settings: ExternalCalendarDisplayRepository) {
  const isConnected = useExternalCalendarVisibility(external);
  const { google, appleCalendars, busy, appleSelectionStatus, toggleAppleCalendar } = external;
  const hasAppleAccess = external.enabled && external.membership === 'active' && external.applePermission === 'granted';
  const linked = useMemo(() => {
    const calendars: LinkedCalendar[] = [];
    if (google.kind === 'connected' && isConnected('google', google.calendarId)) {
      calendars.push({ source: 'google', calendarId: google.calendarId, name: google.label, sourceLabel: EXTERNAL_CALENDAR_LABELS.google });
    }
    if (hasAppleAccess) {
      for (const { id, title, accountName } of appleCalendars) {
        calendars.push({ source: 'apple', calendarId: id, name: title, sourceLabel: accountName || EXTERNAL_CALENDAR_LABELS.apple });
      }
    }
    return calendars;
  }, [google, appleCalendars, hasAppleAccess, isConnected]);
  const [preferences, setPreferences] = useState<Record<string, ExternalCalendarDisplayPreference>>({});
  const [readError, setReadError] = useState<string | null>(null);
  const [writeError, setWriteError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);

  useEffect(() => {
    const missing = linked.filter((item) => preferences[keyFor(item)] === undefined);
    if (missing.length === 0) return;
    let cancelled = false;
    void Promise.all(missing.map(async (item) => [keyFor(item), await settings.getExternalCalendarDisplay(item)] as const))
      .then((entries) => {
        if (!cancelled) {
          setPreferences((current) => ({ ...Object.fromEntries(entries), ...current }));
          setReadError(null);
        }
      })
      .catch(() => { if (!cancelled) setReadError('外部カレンダーの表示設定を読み込めませんでした'); });
    return () => { cancelled = true; };
  }, [linked, preferences, settings, loadAttempt]);

  const save = async (id: string, change: Partial<ExternalCalendarDisplayPreference>) => {
    const item = linked.find((calendar) => keyFor(calendar) === id);
    if (!item) return;
    const previous = preferences[id];
    const apple = item.source === 'apple';
    if (writing.current || previous === undefined || (apple && (busy || appleSelectionStatus !== 'ready'))) return;
    if ((change.removed !== undefined && !apple) || (previous.removed && change.removed !== false)) return;
    writing.current = true;
    setSaving(true);
    setWriteError(null);
    const next = { ...previous, ...change };
    try {
      const appleVisibilityChange = apple && change.visible !== undefined;
      // 端末カレンダーのオン・オフは設定画面と同じ選択を利用する。
      // 以前のプレビューで非表示にした設定は、明示的にオンにした時点で引き継ぎを終える。
      if (!appleVisibilityChange || (change.visible === true && previous.visible === false)) {
        await settings.setExternalCalendarDisplay(item, next, new Date().toISOString());
        setPreferences((current) => ({ ...current, [id]: next }));
      }
      if (appleVisibilityChange && isConnected('apple', item.calendarId) !== change.visible) {
        await toggleAppleCalendar(item.calendarId);
      }
    } catch {
      setWriteError('外部カレンダーの表示設定を保存できませんでした');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const canShow = useCallback((source: ExternalCalendarKey['source'], calendarId: string) => {
    const preference = preferences[keyFor({ source, calendarId })];
    return isConnected(source, calendarId) && preference?.visible === true && preference.removed !== true;
  }, [isConnected, preferences]);
  const getColor = useCallback((source: ExternalCalendarKey['source'], calendarId: string) => {
    const key = { source, calendarId };
    return preferences[keyFor(key)]?.colorId ?? defaultColor(key);
  }, [preferences]);

  const canRetryLoad = readError !== null && linked.some((item) => preferences[keyFor(item)] === undefined);
  return {
    canShow,
    getColor,
    error: (canRetryLoad ? readError : null) ?? writeError ?? external.error,
    retryLoad: canRetryLoad ? () => setLoadAttempt((attempt) => attempt + 1) : undefined,
    setRemoved: (id: string, removed: boolean) => save(id, { removed }),
    setVisible: (id: string, visible: boolean) => save(id, { visible }),
    setColor: (id: string, colorId: EventColorId) => save(id, { colorId }),
    removedCalendars: linked.flatMap((item) => {
      const id = keyFor(item);
      return preferences[id]?.removed === true
        ? [{ id, name: item.name, sourceLabel: item.sourceLabel, isBusy: saving || busy || appleSelectionStatus !== 'ready' }]
        : [];
    }),
    calendars: linked.flatMap((item) => {
      const id = keyFor(item);
      const preference = preferences[id] ?? defaultPreference;
      if (preference.removed) return [];
      return [{
        id, name: item.name, sourceLabel: item.sourceLabel,
        visible: isConnected(item.source, item.calendarId) && preference.visible,
        colorId: getColor(item.source, item.calendarId),
        isBusy: saving || preferences[id] === undefined || (item.source === 'apple' && (busy || appleSelectionStatus !== 'ready')),
        canRemove: item.source === 'apple',
      }];
    }),
  };
}
