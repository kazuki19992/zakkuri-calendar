import { randomUUID } from 'expo-crypto';
import { useRef, useState } from 'react';
import { EVENT_COLOR_IDS, type EventColorId } from '@/domain/calendar/event-color';
import type { CalendarCollectionRepository } from '@/domain/calendar/repositories';
import { readHirogaruMembership } from '@/features/external-calendars/hirogaru-membership';

export function useLocalCalendarMenuActions(calendars: CalendarCollectionRepository, refresh: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const writing = useRef(false);

  const run = async (task: () => Promise<void>, message: string): Promise<boolean> => {
    if (writing.current) return false;
    writing.current = true;
    setBusy(true);
    setError(null);
    try {
      await task();
      refresh();
      return true;
    } catch {
      setError(message);
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  };

  return {
    busy,
    error,
    create: (name: string) => run(async () => {
      if (!await readHirogaruMembership()) throw new Error('ひろがるの会員資格を確認できませんでした');
      const existing = await calendars.list();
      const usedColors = new Set(existing.map(({ colorId }) => colorId));
      const colorId = EVENT_COLOR_IDS.find((color) => !usedColors.has(color)) ?? EVENT_COLOR_IDS[existing.length % EVENT_COLOR_IDS.length];
      await calendars.create({ id: randomUUID(), name, colorId, now: new Date().toISOString() });
    }, 'ローカルカレンダーを追加できませんでした。名前と会員資格を確認してください。'),
    setColor: (id: string, colorId: EventColorId) => run(
      () => calendars.setColor(id, colorId, new Date().toISOString()),
      'カレンダーの色を保存できませんでした。',
    ),
  };
}
