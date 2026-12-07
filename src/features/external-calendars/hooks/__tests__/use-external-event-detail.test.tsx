import { renderHook, waitFor } from '@testing-library/react-native';
import { useExternalEventDetail } from '../use-external-event-detail';

it('端末にある発生回を開始日で取得し、複数日の終日予定を末日まで表示する', async () => {
  const getEvent = jest.fn().mockResolvedValue({
    source: 'apple', calendarId: 'icloud', id: 'event-1', title: '帰省',
    startsAt: '2026-09-08', endsAt: '2026-09-10', allDay: true, seriesId: null, link: null,
  });
  const { result, rerender } = await renderHook(({ visible }: { visible: boolean }) => useExternalEventDetail({
    id: 'event-1', calendarId: 'icloud', source: 'apple', date: '2026-09-08',
    access: visible ? 'visible' : 'hidden', revision: 0, getEvent, retryAccess: jest.fn(),
  }), { initialProps: { visible: true } });
  await waitFor(() => expect(result.current).toMatchObject({
    status: 'ready', title: '帰省', timeLabel: '2026年9月8日〜2026年9月9日　終日', googleUrl: null,
  }));
  expect(getEvent).toHaveBeenCalledWith('apple', 'icloud', 'event-1', '2026-09-08');
  await rerender({ visible: false });
  expect(result.current.status).toBe('missing');
});

it('Google カレンダー以外のリンクは詳細に出さない', async () => {
  const getEvent = jest.fn().mockResolvedValue({
    source: 'google', calendarId: 'conn', id: 'event-1', title: '集合',
    startsAt: '2026-09-08', endsAt: '2026-09-09', allDay: true, seriesId: null, link: 'https://example.com/calendar',
  });
  const { result } = await renderHook(() => useExternalEventDetail({
    id: 'event-1', calendarId: 'conn', source: 'google', date: '2026-09-08',
    access: 'visible', revision: 0, getEvent, retryAccess: jest.fn(),
  }));
  await waitFor(() => expect(result.current).toMatchObject({ status: 'ready', googleUrl: null }));
});
