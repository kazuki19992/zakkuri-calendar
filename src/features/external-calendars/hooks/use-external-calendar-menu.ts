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
  'enabled' | 'membership' | 'google' | 'applePermission' | 'appleCalendars' | 'appleCalendarIds'>, settings: ExternalCalendarDisplayRepository) {
  const isConnected = useExternalCalendarVisibility(external);
  const { google, appleCalendars } = external;
  const linked = useMemo(() => {
    const calendars: LinkedCalendar[] = [];
    if (google.kind === 'connected' && isConnected('google', google.calendarId)) {
      calendars.push({ source: 'google', calendarId: google.calendarId, name: google.label, sourceLabel: EXTERNAL_CALENDAR_LABELS.google });
    }
    for (const { id, title, accountName } of appleCalendars) {
      if (isConnected('apple', id)) {
        calendars.push({ source: 'apple', calendarId: id, name: title, sourceLabel: accountName || EXTERNAL_CALENDAR_LABELS.apple });
      }
    }
    return calendars;
  }, [google, appleCalendars, isConnected]);
  const [preferences, setPreferences] = useState<Record<string, ExternalCalendarDisplayPreference>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const writing = useRef(false);

  useEffect(() => {
    const missing = linked.filter((item) => preferences[keyFor(item)] === undefined);
    if (missing.length === 0) return;
    let cancelled = false;
    void Promise.all(missing.map(async (item) => [keyFor(item), await settings.getExternalCalendarDisplay(item)] as const))
      .then((entries) => {
        if (!cancelled) setPreferences((current) => ({ ...Object.fromEntries(entries), ...current }));
      })
      .catch(() => { if (!cancelled) setError('外部カレンダーの表示設定を読み込めませんでした'); });
    return () => { cancelled = true; };
  }, [linked, preferences, settings]);

  const save = async (id: string, change: Partial<ExternalCalendarDisplayPreference>) => {
    const item = linked.find((calendar) => keyFor(calendar) === id);
    if (!item) return;
    const previous = preferences[id];
    if (writing.current || previous === undefined || !isConnected(item.source, item.calendarId)) return;
    writing.current = true;
    setSaving(true);
    setError(null);
    const next = { ...previous, ...change };
    try {
      await settings.setExternalCalendarDisplay(item, next, new Date().toISOString());
      setPreferences((current) => ({ ...current, [id]: next }));
    } catch {
      setError('外部カレンダーの表示設定を保存できませんでした');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const canShow = useCallback((source: ExternalCalendarKey['source'], calendarId: string) =>
    isConnected(source, calendarId) && preferences[keyFor({ source, calendarId })]?.visible === true,
  [isConnected, preferences]);
  const getColor = useCallback((source: ExternalCalendarKey['source'], calendarId: string) => {
    const key = { source, calendarId };
    return preferences[keyFor(key)]?.colorId ?? defaultColor(key);
  }, [preferences]);

  return {
    canShow,
    getColor,
    error,
    setVisible: (id: string, visible: boolean) => save(id, { visible }),
    setColor: (id: string, colorId: EventColorId) => save(id, { colorId }),
    calendars: linked.map((item) => {
      const id = keyFor(item);
      const preference = preferences[id] ?? defaultPreference;
      return {
        id, name: item.name, sourceLabel: item.sourceLabel,
        visible: preference.visible, colorId: getColor(item.source, item.calendarId),
        isBusy: saving || preferences[id] === undefined,
      };
    }),
  };
}
