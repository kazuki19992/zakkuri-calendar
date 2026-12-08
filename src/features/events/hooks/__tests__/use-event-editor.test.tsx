import {TemporalConflictError, temporalDefinitionToken} from '@/domain/temporal/temporal-preferences';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import type { Calendar } from '@/domain/calendar/calendar';
import type { CalendarEvent } from '@/domain/calendar/event';
import { eventNoteFromPlainText } from '@/domain/calendar/event-note';
import type { EventAggregate } from '@/domain/calendar/event-reminder';
import type { CalendarRepository, EventRepository, SettingsRepository, TemporalDefinitionRepository } from '@/domain/calendar/repositories';
import type { TemporalDefinition } from '@/domain/temporal/temporal-definition';
import { useEventEditor } from '../use-event-editor';

const calendar: Calendar = { id: 'personal-default', name: 'マイカレンダー', timeZoneId: 'Asia/Tokyo', colorId: 'blue', createdAt: '2026-09-01T00:00:00.000Z', updatedAt: '2026-09-01T00:00:00.000Z' };
const morning: TemporalDefinition = { id: 'personal-default:morning', calendarId: calendar.id, key: 'morning', label: '朝', granularity: 'day', resolverConfig: { kind: 'timeOfDay', startMinute: 360, endMinute: 720 }, fadeInRatio: 0.2, fadeOutRatio: 0.2, isSystem: true, isEnabled: true, sortOrder: 1, createdAt: calendar.createdAt, updatedAt: calendar.updatedAt };
const nextWeek: TemporalDefinition = { ...morning, id: 'personal-default:next_week_first_half', key: 'next_week_first_half', label: '来週前半', granularity: 'week', resolverConfig: { kind: 'week', selectionWeekOffset: 1, startWeekday: 1, endWeekday: 3 }, sortOrder: 20 };
const exactEvent: Extract<CalendarEvent, { temporalType: 'exact' }> = {
  id: 'event-1', calendarId: calendar.id, title: '歯医者', anchorDate: '2026-09-09', temporalType: 'exact', startTime: '23:30', duration: { type: 'fixed', minutes: 2_940 }, createdTimeZoneId: 'Asia/Tokyo', location: '渋谷区', noteDocument: eventNoteFromPlainText('保険証を持参'), colorId: 'teal', recurrenceRule: { version: 1, frequency: 'weekly', interval: 2, weekdays: [3, 5], end: { type: 'count', count: 5 } }, createdAt: calendar.createdAt, updatedAt: calendar.updatedAt,
};
const exactAggregate: EventAggregate = { event: exactEvent, reminders: [
  { id: 'reminder-1', eventId: exactEvent.id, minutesBefore: 30, sortOrder: 0 },
  { id: 'reminder-2', eventId: exactEvent.id, minutesBefore: 10, sortOrder: 1 },
] };

function createRepositories(): Readonly<{ calendars: jest.Mocked<CalendarRepository>; events: jest.Mocked<EventRepository>; settings: jest.Mocked<SettingsRepository>; temporalDefinitions: jest.Mocked<TemporalDefinitionRepository> }> {
  return {
    calendars: { getDefault: jest.fn().mockResolvedValue(calendar), setColor: jest.fn() },
    events: { create: jest.fn(), getById: jest.fn().mockResolvedValue(null), listByAnchorRange: jest.fn(),
      readTemporalSchedule: jest.fn(), listSchedule: jest.fn(), getOccurrenceEditData: jest.fn(), saveOccurrenceException: jest.fn(),
      deleteOccurrenceException: jest.fn(), applyRecurrenceMutation: jest.fn(), update: jest.fn(), delete: jest.fn() },
    settings: {
      getPrimaryCalendarColor: jest.fn().mockResolvedValue(null), setPrimaryCalendarColor: jest.fn().mockResolvedValue(undefined),
      getNotificationDefault: jest.fn().mockResolvedValue(null), setNotificationDefault: jest.fn(), getHolidayPreferences: jest.fn().mockResolvedValue({ version: 1, calendarId: 'jp', adjustThisWeekDeadline: false }), setHolidayPreferences: jest.fn().mockResolvedValue(undefined), getCalendarWeekStartsOn: jest.fn().mockResolvedValue(1), setCalendarWeekStartsOn: jest.fn(), getDefaultExactDuration: jest.fn(), setDefaultExactDuration: jest.fn(), setUndeterminedFadeMinutes: jest.fn(), getUndeterminedFadeMinutes: jest.fn(), getCalendarVisible: jest.fn(), setCalendarVisible: jest.fn(), getLastCalendarViewMode: jest.fn().mockResolvedValue('twoDay'), setLastCalendarViewMode: jest.fn().mockResolvedValue(undefined), getThisWeekDeadlineWeekday: jest.fn().mockResolvedValue(5), setThisWeekDeadlineWeekday: jest.fn(),
    },
    temporalDefinitions: { listEditable: jest.fn(), previewUpdate: jest.fn(), updateDefinition: jest.fn(), listEnabled: jest.fn().mockResolvedValue([morning]), getById: jest.fn(), disable: jest.fn() },
  };
}
const initial = { date: '2026-09-09', startTime: '09:30', endTime: '11:45', temporalType: 'fuzzy' as const };

describe('予定編集の主要状態', () => {
  it('保存済み期間は維持し、別表現から再指定したときだけ新policyで調整する', async () => {
    const repositories = createRepositories();
    const thisWeek: TemporalDefinition = { ...nextWeek, id: 'this-week', key: 'this_week', label: '今週中', resolverConfig: { kind: 'weekRemainder', selectionWeekOffset: 0 } };
    const context = { version: 1, referenceDate: '2026-03-16', periodAnchorDate: '2026-03-16', parameterSnapshot: { thisWeekDeadlineWeekday: 5 } } as const;
    repositories.events.getById.mockResolvedValue({ event: { ...exactEvent, temporalType: 'fuzzy', recurrenceRule: null,
      anchorDate: '2026-03-16', endDate: '2026-03-20', temporalDefinitionId: thisWeek.id, resolutionContext: context }, reminders: [] });
    repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning, thisWeek]);
    repositories.settings.getHolidayPreferences.mockResolvedValue({ version: 1, calendarId: 'jp', adjustThisWeekDeadline: true });
    const holidayProvider = { list: jest.fn().mockReturnValue({ status: 'available', holidays: [{ date: '2026-03-20', name: '春分の日' }] }) };
    const { result } = await renderHook(() => useEventEditor({ ...repositories, holidayProvider, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.setTitle('タイトルのみ変更'); await result.current.save(); });
    expect(repositories.events.update.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ event: expect.objectContaining({ endDate: '2026-03-20', resolutionContext: context }) }));
    expect(holidayProvider.list).not.toHaveBeenCalled();
    await act(async () => { result.current.selectDefinition(morning.id); });
    await act(async () => { result.current.selectDefinition(thisWeek.id); });
    expect(result.current.relativeDatePreview).toContain('3月19日');
    await act(async () => { await result.current.save(); });
    expect(repositories.events.update.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ event: expect.objectContaining({ endDate: '2026-03-19' }) }));
  });

  it('祝日設定の読込失敗を既定値で保存しない', async () => {
    const repositories = createRepositories();
    repositories.settings.getHolidayPreferences.mockRejectedValue(new Error('failed'));
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial }));
    await waitFor(() => expect(result.current.status).toBe('error'));
    await act(async () => { expect(await result.current.save()).toBe(false); });
    expect(repositories.events.create).not.toHaveBeenCalled();
  });
  it('今週中の祝日締切を繰り上げ、contextを保存する', async () => {
    const repositories = createRepositories();
    const thisWeek: TemporalDefinition = { ...nextWeek, id: 'this-week', key: 'this_week', label: '今週中', resolverConfig: { kind: 'weekRemainder', selectionWeekOffset: 0 } };
    repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning, thisWeek]);
    repositories.settings.getHolidayPreferences.mockResolvedValue({ version: 1, calendarId: 'jp', adjustThisWeekDeadline: true });
    const holidayProvider = { list: jest.fn().mockReturnValue({ status: 'available', holidays: [{ date: '2026-03-20', name: '春分の日' }] }) };
    const { result } = await renderHook(() => useEventEditor({ ...repositories, holidayProvider,
      initial: { ...initial, date: '2026-03-16' }, createId: () => 'new' }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.setTitle('提出'); result.current.selectDefinition(thisWeek.id); });
    expect(result.current.relativeDatePreview).toContain('3月19日');
    await act(async () => { expect(await result.current.save()).toBe(true); });
    expect(repositories.events.create.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ event: expect.objectContaining({
      anchorDate: '2026-03-16', endDate: '2026-03-19', resolutionContext: expect.objectContaining({
        parameterSnapshot: { thisWeekDeadlineWeekday: 5, deadlineAdjustment: { version: 1, calendarId: 'jp', unadjustedDeadlineDate: '2026-03-20' } },
      }),
    }) }));
  });

  it.each(['noBusinessDay', 'unsupported'] as const)('締切が%sでは本文を維持して保存を拒否する', async (reason) => {
    const repositories = createRepositories();
    const thisWeek: TemporalDefinition = { ...nextWeek, id: 'this-week', resolverConfig: { kind: 'weekRemainder', selectionWeekOffset: 0 } };
    repositories.temporalDefinitions.listEnabled.mockResolvedValue([thisWeek]);
    repositories.settings.getHolidayPreferences.mockResolvedValue({ version: 1, calendarId: 'jp', adjustThisWeekDeadline: true });
    const holidayProvider = { list: jest.fn().mockReturnValue(reason === 'unsupported' ? { status: 'unsupported' } : { status: 'available', holidays: [{ date: '2026-03-20', name: '春分の日' }] }) };
    const { result } = await renderHook(() => useEventEditor({ ...repositories, holidayProvider, initial: { ...initial, date: '2026-03-20' } }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.setTitle('残す本文'); });
    expect(result.current.isSaveDisabled).toBe(true);
    await act(async () => { expect(await result.current.save()).toBe(false); });
    expect(result.current.dateError).toContain(reason === 'unsupported' ? '祝日情報' : '対象となる平日');
    expect(result.current.title).toBe('残す本文');
    expect(repositories.events.create).not.toHaveBeenCalled();
  });
  it('繰り返しOccurrenceは保存時に範囲を選び単発例外として保存できる', async () => {
    const repositories = createRepositories();
    repositories.events.getOccurrenceEditData.mockResolvedValue({
      series: exactAggregate,
      exception: null,
      replacement: null,
      exceptions: [],
    });
    const { result } = await renderHook(() => useEventEditor({
      ...repositories,
      initial,
      eventId: exactEvent.id,
      occurrenceDate: '2026-09-23',
      createId: () => 'replacement-1',
      now: () => '2026-09-20T00:00:00.000Z',
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.startDate).toBe('2026-09-23');

    await act(async () => { result.current.setTitle('この回だけ変更'); });
    let saveResult = true;
    await act(async () => { saveResult = await result.current.save(); });
    expect(saveResult).toBe(false);
    expect(repositories.events.update).not.toHaveBeenCalled();
    expect({ titleError: result.current.titleError, dateError: result.current.dateError,
      endTimeError: result.current.endTimeError, recurrenceError: result.current.recurrenceError,
      saveError: result.current.saveError }).toEqual({ titleError: null, dateError: null,
      endTimeError: null, recurrenceError: null, saveError: null });
    expect(result.current.scopeRequest).toEqual({
      operation: 'save', needsExceptionResetConfirmation: false,
      options: [
        { scope: 'occurrence', label: 'この予定' },
        { scope: 'following', label: 'これ以降の予定' },
        { scope: 'series', label: 'すべての予定' },
      ],
    });
    await act(async () => { result.current.cancelScope(); });
    expect(result.current.title).toBe('この回だけ変更');

    await act(async () => { await result.current.save(); });
    await act(async () => { await result.current.selectScope('occurrence'); });
    expect(repositories.events.saveOccurrenceException).toHaveBeenCalledWith(expect.objectContaining({
      identity: { seriesEventId: 'event-1', originalOccurrenceDate: '2026-09-23' },
      overrideFields: ['title'],
      replacement: expect.objectContaining({ event: expect.objectContaining({
        id: 'replacement-1', title: 'この回だけ変更', recurrenceRule: null,
      }) }),
    }));
  });

  it('繰り返し規則を変えると単発範囲を表示しない', async () => {
    const repositories = createRepositories();
    repositories.events.getOccurrenceEditData.mockResolvedValue({
      series: exactAggregate, exception: null, replacement: null, exceptions: [],
    });
    const { result } = await renderHook(() => useEventEditor({
      ...repositories, initial, eventId: exactEvent.id, occurrenceDate: '2026-09-23',
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.setRecurrencePreset('daily'); });
    await act(async () => { await result.current.save(); });
    expect(result.current.scopeRequest).toMatchObject({
      needsExceptionResetConfirmation: true,
      options: [{ scope: 'following' }, { scope: 'series' }],
    });
  });

  it('既存の個別変更は無変更保存でmaskを維持する', async () => {
    const repositories = createRepositories();
    repositories.events.getOccurrenceEditData.mockResolvedValue({
      series: exactAggregate,
      exception: {
        seriesEventId: exactEvent.id, originalOccurrenceDate: '2026-09-23', kind: 'replaced',
        replacementEventId: 'replacement-1', overrideFields: ['title'],
        createdAt: calendar.createdAt, updatedAt: calendar.updatedAt,
      },
      replacement: { event: { ...exactEvent, id: 'replacement-1', title: 'この回だけ',
        anchorDate: '2026-09-23', recurrenceRule: null }, reminders: exactAggregate.reminders },
      exceptions: [],
    });
    const { result } = await renderHook(() => useEventEditor({
      ...repositories, initial, eventId: exactEvent.id, occurrenceDate: '2026-09-23',
      now: () => '2026-09-20T00:00:00.000Z',
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { await result.current.save(); });
    await act(async () => { await result.current.selectScope('occurrence'); });

    expect(repositories.events.saveOccurrenceException).toHaveBeenCalledWith(
      expect.objectContaining({ overrideFields: ['title'] }),
    );
  });

  it('既存の個別値をこれ以降のシリーズへ広げない', async () => {
    const repositories = createRepositories();
    repositories.events.getOccurrenceEditData.mockResolvedValue({
      series: exactAggregate,
      exception: {
        seriesEventId: exactEvent.id, originalOccurrenceDate: '2026-09-23', kind: 'replaced',
        replacementEventId: 'replacement-1', overrideFields: ['title'],
        createdAt: calendar.createdAt, updatedAt: calendar.updatedAt,
      },
      replacement: { event: { ...exactEvent, id: 'replacement-1', title: 'この回だけ',
        anchorDate: '2026-09-23', recurrenceRule: null }, reminders: exactAggregate.reminders },
      exceptions: [],
    });
    const { result } = await renderHook(() => useEventEditor({
      ...repositories, initial, eventId: exactEvent.id, occurrenceDate: '2026-09-23',
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.noteSession.change({sessionId:result.current.noteSession.getSnapshot().sessionId,revision:1,document:eventNoteFromPlainText('今回追加')}); });
    await act(async () => { await result.current.save(); });
    await act(async () => { await result.current.selectScope('following'); });

    expect(repositories.events.applyRecurrenceMutation).toHaveBeenCalledWith(expect.objectContaining({
      plan: expect.objectContaining({ nextSeries: expect.objectContaining({
        event: expect.objectContaining({ title: '歯医者', noteDocument: eventNoteFromPlainText('今回追加') }),
      }) }),
    }));
  });

  it('シリーズ全体の削除は旧シリーズ削除を明示する', async () => {
    const repositories = createRepositories();
    repositories.events.getOccurrenceEditData.mockResolvedValue({
      series: exactAggregate, exception: null, replacement: null, exceptions: [],
    });
    const { result } = await renderHook(() => useEventEditor({
      ...repositories, initial, eventId: exactEvent.id, occurrenceDate: '2026-09-23',
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { await result.current.remove(); });
    await act(async () => { await result.current.selectScope('series'); });

    expect(repositories.events.applyRecurrenceMutation).toHaveBeenCalledWith(expect.objectContaining({
      plan: expect.objectContaining({ removePreviousSeries: true, nextSeries: null }),
    }));
  });

  it('相対定義を選ぶと期間をpreviewして繰り返しなしで保存する', async () => {
    const repositories = createRepositories();
    repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning, nextWeek]);
    const { result } = await renderHook(() => useEventEditor({
      ...repositories, initial: { ...initial, date: '2026-09-30' },
      createId: () => 'relative-event', now: () => '2026-09-30T12:00:00.000Z',
      getTimeZoneId: () => 'Asia/Tokyo',
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.selectDefinition(nextWeek.id); result.current.setTitle('来週の準備'); });

    expect(result.current).toMatchObject({
      isDateEditable: false,
      isRecurrenceEditable: true,
      relativeDatePreview: '10月5日（月）〜10月7日（水）',
    });
    await act(async () => { await result.current.save(); });
    expect(repositories.events.create.mock.calls[0]?.[0]).toEqual(expect.objectContaining({
      event: expect.objectContaining({
        anchorDate: '2026-10-05', endDate: '2026-10-07', recurrenceRule: null,
        resolutionContext: expect.objectContaining({ referenceDate: '2026-09-30', periodAnchorDate: '2026-10-05' }),
      }),
    }));
  });

  it('保存済み相対定義を取得できなくても期間と解決条件を維持する', async () => {
    const repositories = createRepositories();
    const relativeEvent: CalendarEvent = {
      ...exactEvent,
      temporalType: 'fuzzy',
      temporalDefinitionId: nextWeek.id,
      anchorDate: '2026-10-05',
      endDate: '2026-10-07',
      resolutionContext: {
        version: 1,
        referenceDate: '2026-09-30',
        periodAnchorDate: '2026-10-05',
        parameterSnapshot: {},
      },
      recurrenceRule: null,
    };
    repositories.events.getById.mockResolvedValue({ event: relativeEvent, reminders: [] });
    repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning]);
    repositories.temporalDefinitions.getById.mockResolvedValue(null);
    const { result } = await renderHook(() => useEventEditor({
      ...repositories,
      initial: { ...initial, date: '2026-09-30' },
      eventId: relativeEvent.id,
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    expect(result.current.relativeDatePreview).toBe('10月5日（月）〜10月7日（水）');
    await act(async () => { await result.current.save(); });

    expect(repositories.events.update).toHaveBeenCalledWith(expect.objectContaining({
      event: expect.objectContaining({
        anchorDate: '2026-10-05',
        endDate: '2026-10-07',
        resolutionContext: relativeEvent.resolutionContext,
      }),
    }));
  });
  it('タイムラインから時刻を指定された新規作成は、読込後もきっちりで開く', async () => {
    const repositories = createRepositories();
    repositories.settings.getDefaultExactDuration.mockResolvedValue({ type: 'fixed', minutes: 60 });
    const { result } = await renderHook(() => useEventEditor({ ...repositories,
      initial: { temporalType: 'exact', date: '2026-11-26', startTime: '20:00' },
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await waitFor(() => expect(result.current.exactDurationStatus).toBe('ready'));
    expect(result.current).toMatchObject({
      editorTab: 'exact', startDate: '2026-11-26', startTime: '20:00', endTime: '21:00',
    });
  });

  it('追加カレンダーへざっくり予定を保存し、入力と対応する時間表現を引き継ぐ', async () => {
    const repositories = createRepositories();
    const work = { ...calendar, id: 'work', name: '仕事', colorId: 'purple' } as const;
    const workMorning = { ...morning, id: 'work:morning', calendarId: work.id };
    const calendars = { ...repositories.calendars, list: jest.fn().mockResolvedValue([calendar, work]) };
    repositories.temporalDefinitions.listEnabled.mockImplementation(async (id) => id === work.id ? [workMorning] : [morning]);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, calendars, initial, createId: () => 'new' }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.setTitle('会議'));
    await act(() => result.current.selectDefinition(morning.id));
    await act(async () => { await result.current.selectCalendar?.(work.id); });
    expect(result.current).toMatchObject({ calendarId: work.id, title: '会議', selectedDefinitionId: workMorning.id });
    await act(async () => { expect(await result.current.save()).toBe(true); });
    expect(repositories.events.create).toHaveBeenCalledWith(
      expect.objectContaining({ event: expect.objectContaining({ calendarId: work.id, temporalDefinitionId: workMorning.id }) }),
      expect.anything(),
    );
  });

  it('新規作成はざっくりで開き、タブ往復では入力を保持する', async () => {
    const repositories = createRepositories();
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.editorTab).toBe('fuzzy');
    await act(() => result.current.setEditorTab('exact'));
    await act(() => result.current.setStartTime('08:15'));
    await act(() => result.current.setEditorTab('fuzzy'));
    await act(() => result.current.setEditorTab('exact'));
    expect(result.current.startTime).toBe('08:15');
  });

  it.each(['保存', '破棄'] as const)('新規作成をきっちりにして%sしても次はざっくりで開く', async (action) => {
    const repositories = createRepositories();
    const create = await renderHook(() => useEventEditor({
      ...repositories, initial, createId: () => 'new-exact', getTimeZoneId: () => 'Asia/Tokyo',
    }));
    await waitFor(() => expect(create.result.current.status).toBe('ready'));
    await act(() => create.result.current.setEditorTab('exact'));
    if (action === '保存') {
      await act(() => create.result.current.setTitle('新規予定'));
      await waitFor(() => expect(create.result.current.isSaveDisabled).toBe(false));
      await act(async () => { expect(await create.result.current.save()).toBe(true); });
    } else {
      await act(async () => { expect(await create.result.current.confirmLeave()).toBe(true); });
    }
    await create.unmount();
    const reopened = await renderHook(() => useEventEditor({ ...repositories, initial }));
    await waitFor(() => expect(reopened.result.current.status).toBe('ready'));
    expect(reopened.result.current.editorTab).toBe('fuzzy');
  });

  it.each([
    { label: '夕方', startMinute: 960, endMinute: 1140, startTime: '16:00', endTime: '19:00', endDate: '2026-12-31', duration: 180 },
    { label: '設定変更後の深夜', startMinute: 1350, endMinute: 1545, startTime: '22:30', endTime: '01:45', endDate: '2027-01-01', duration: 195 },
  ])('$labelの解決済みの範囲をきっちりの初期値にし、そのまま保存できる', async (range) => {
    const repositories = createRepositories();
    const definition: TemporalDefinition = {
      ...morning, id: 'saved-day-band', label: range.label,
      resolverConfig: { kind: 'timeOfDay', startMinute: range.startMinute, endMinute: range.endMinute },
    };
    const event: CalendarEvent = {
      ...exactEvent, temporalType: 'fuzzy', anchorDate: '2026-12-31', endDate: '2026-12-31',
      temporalDefinitionId: definition.id, resolutionContext: null, recurrenceRule: null,
    };
    repositories.events.getById.mockResolvedValue({ event, reminders: [] });
    repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning, definition]);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: event.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    await act(async () => result.current.setEditorTab('exact'));

    expect(result.current).toMatchObject({
      editorTab: 'exact', isAllDay: false, exactDurationType: 'fixed',
      startDate: '2026-12-31', startTime: range.startTime, endDate: range.endDate, endTime: range.endTime,
    });
    await act(async () => { expect(await result.current.save()).toBe(true); });
    expect(repositories.events.update).toHaveBeenCalledWith(expect.objectContaining({
      event: expect.objectContaining({
        temporalType: 'exact', anchorDate: '2026-12-31', startTime: range.startTime,
        duration: { type: 'fixed', minutes: range.duration },
      }),
    }));
  });

  it('保存済みの日内ざっくりを変換した後はタブを往復しても編集した時刻を維持する', async () => {
    const repositories = createRepositories();
    const event: CalendarEvent = {
      ...exactEvent, temporalType: 'fuzzy', endDate: exactEvent.anchorDate,
      temporalDefinitionId: morning.id, resolutionContext: null, recurrenceRule: null,
    };
    repositories.events.getById.mockResolvedValue({ event, reminders: [] });
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: event.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => result.current.setEditorTab('exact'));
    await act(async () => {
      result.current.setStartTime('07:15');
      result.current.setEndTime('07:45');
      result.current.setEditorTab('fuzzy');
    });

    await act(async () => result.current.setEditorTab('exact'));

    expect(result.current).toMatchObject({ startTime: '07:15', endTime: '07:45' });
  });

  it.each([['exact', 'exact'], ['allDay', 'fuzzy']] as const)(
    '新規作成に%sを指定すると%sで開き、入力は指定値を引き継ぐ',
    async (temporalType, editorTab) => {
      const repositories = createRepositories();
      const { result } = await renderHook(() => useEventEditor({
        ...repositories, initial: { ...initial, temporalType, startTime: '14:00' },
      }));
      await waitFor(() => expect(result.current.status).toBe('ready'));
      expect(result.current.editorTab).toBe(editorTab);
      await act(() => result.current.setEditorTab('exact'));
      expect(result.current).toMatchObject({ startTime: '14:00', isAllDay: temporalType === 'allDay' });
    },
  );

  it('ざっくりの終日を日付・通常の繰り返し・終日通知と一緒に保存する', async () => {
    const repositories = createRepositories();
    const timing = { version: 1, kind: 'relativeDate', anchor: 'start', daysBefore: 0, time: '09:00' } as const;
    repositories.settings.getNotificationDefault.mockImplementation(async (category) => category === 'all_day' ? timing : null);
    repositories.temporalDefinitions.listEnabled.mockResolvedValue([nextWeek]);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, createId: () => 'all-day', createReminderId: () => 'all-day-reminder' }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ editorTab: 'fuzzy', isDateEditable: false });
    await act(async () => { result.current.setTitle('休暇'); result.current.setAllDay(true); });
    expect(result.current).toMatchObject({
      editorTab: 'fuzzy', isDateEditable: true, relativeDatePreview: null, reminderCategory: 'all_day',
    });
    await act(async () => {
      result.current.setStartDate('2026-09-24');
      result.current.setRecurrencePreset('daily');
    });
    await act(async () => { result.current.setEndDate('2026-09-26'); });
    await act(async () => { result.current.setEditorTab('exact'); });
    expect(result.current).toMatchObject({ isAllDay: true, endDate: '2026-09-26', recurrenceDraft: { preset: 'daily' } });
    await act(async () => { result.current.setEditorTab('fuzzy'); });
    let saved = false;
    await act(async () => { saved = await result.current.save(); });
    expect({ saved, dateError: result.current.dateError, recurrenceError: result.current.recurrenceError,
      reminderError: result.current.reminderError, saveError: result.current.saveError }).toEqual({
      saved: true, dateError: null, recurrenceError: null, reminderError: null, saveError: null,
    });
    expect(repositories.events.create).toHaveBeenCalledWith(expect.objectContaining({
      event: expect.objectContaining({
        temporalType: 'allDay', anchorDate: '2026-09-24', endDate: '2026-09-26',
        recurrenceRule: { version: 1, frequency: 'daily', interval: 1, weekdays: [], end: { type: 'never' } },
      }),
      reminders: [expect.objectContaining({ timing })],
    }));
  });

  it('相対日付と終日を往復すると各々の繰り返し入力を復元する', async () => {
    const repositories = createRepositories();
    repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning, nextWeek]);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.selectDefinition(nextWeek.id); });
    await act(async () => { result.current.setRecurrencePreset('weekly'); });

    await act(async () => { result.current.setAllDay(true); });
    expect(result.current.recurrenceDraft.preset).toBe('none');
    await act(async () => { result.current.setRecurrencePreset('daily'); });
    await act(async () => { result.current.setAllDay(false); });
    expect(result.current).toMatchObject({
      selectedDefinitionId: nextWeek.id, recurrenceDraft: { preset: 'weekly' },
    });

    await act(async () => { result.current.setAllDay(true); });
    expect(result.current.recurrenceDraft.preset).toBe('daily');
  });

  it('既存の終日予定はきっちりタブと複数日の終日入力へ展開する', async () => {
    const repositories = createRepositories();
    repositories.events.getById.mockResolvedValue({ event: { ...exactEvent, temporalType: 'allDay', anchorDate: '2026-09-09', endDate: '2026-09-11' }, reminders: [] });
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ editorTab: 'exact', isAllDay: true, startDate: '2026-09-09', endDate: '2026-09-11' });
  });

  it('49時間の予定を複数日の終了日時へ展開し開始日移動でも期間を保持する', async () => {
    const repositories = createRepositories(); repositories.events.getById.mockResolvedValue(exactAggregate);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ startDate: '2026-09-09', startTime: '23:30', endDate: '2026-09-12', endTime: '00:30' });
    await act(async () => { result.current.setStartDate('2026-09-20'); });
    expect(result.current.endDate).toBe('2026-09-23');
  });

  it('複数日の日時と終日をそれぞれ保存する', async () => {
    const repositories = createRepositories();
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, createId: () => 'event-new', now: () => '2026-09-09T12:00:00.000Z', getTimeZoneId: () => 'Asia/Tokyo' }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.setEditorTab('exact'));
    await act(async () => { result.current.setTitle('旅行'); result.current.setEndDate('2026-09-11'); result.current.setEndTime('10:00'); });
    await act(async () => { await result.current.save(); });
    expect(repositories.events.create).toHaveBeenLastCalledWith(expect.objectContaining({ event: expect.objectContaining({ temporalType: 'exact', duration: { type: 'fixed', minutes: 2_910 } }) }));
    await act(async () => { result.current.setAllDay(true); });
    await act(async () => { await result.current.save(); });
    expect(repositories.events.create).toHaveBeenLastCalledWith(expect.objectContaining({ event: expect.objectContaining({ temporalType: 'allDay', endDate: '2026-09-11' }) }));
  });

  it.each(['instant', 'undetermined'] as const)('%sを保持し終了種別を明示するとfixedへ変換する', async (type) => {
    const repositories = createRepositories(); const event = { ...exactEvent, duration: { type } }; repositories.events.getById.mockResolvedValue({ event, reminders: [] });
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: event.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { await result.current.save(); });
    expect(repositories.events.update.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ event: expect.objectContaining({ duration: { type } }) }));
    await act(async () => { result.current.setExactDurationType('fixed'); });
    await act(async () => { result.current.setEndDate('2026-09-10'); result.current.setEndTime('00:30'); });
    await act(async () => { await result.current.save(); });
    expect(repositories.events.update.mock.calls.at(-1)?.[0]).toEqual(expect.objectContaining({ event: expect.objectContaining({ duration: { type: 'fixed', minutes: 60 } }) }));
  });

  it('終了日時が開始以前なら保存しない', async () => {
    const repositories = createRepositories(); const { result } = await renderHook(() => useEventEditor({ ...repositories, initial }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.setEditorTab('exact'));
    await act(async () => { result.current.setTitle('不正な予定'); result.current.setEndDate('2026-09-08'); });
    await act(async () => { await result.current.save(); });
    expect(result.current.endTimeError).not.toBeNull(); expect(repositories.events.create).not.toHaveBeenCalled();
  });
});

describe('予定編集の追加情報', () => {
  it('既存の追加情報と通知を展開する', async () => {
    const repositories = createRepositories(); repositories.events.getById.mockResolvedValue(exactAggregate);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current).toMatchObject({ calendarName: 'マイカレンダー', calendarColorId: 'blue', colorId: 'teal', noteSummary: '保険証を持参', recurrenceDraft: { preset: 'custom', frequency: 'weekly', intervalText: '2', weekdays: [3, 5], endType: 'count', countText: '5' }, reminders: [{ id: 'reminder-1', minutesBefore: 30 }, { id: 'reminder-2', minutesBefore: 10 }] });
  });

  it('メモ入力ではdraftだけを更新し予定保存時に文書を永続化する', async () => {
    const repositories = createRepositories(); repositories.events.getById.mockResolvedValue(exactAggregate);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const document = eventNoteFromPlainText('メモ本文');
    await act(async () => { result.current.noteSession.change({sessionId:result.current.noteSession.getSnapshot().sessionId,revision:1,document}); });
    expect(repositories.events.update).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ noteSummary: 'メモ本文' });

    await act(async () => { result.current.setLocation('  新宿  '); result.current.setColorId('red'); result.current.moveReminder('reminder-2', -1); });
    await act(async () => { await result.current.save(); });
    expect(repositories.events.update).toHaveBeenCalledWith({ event: expect.objectContaining({ location: '新宿', noteDocument: document, colorId: 'red', recurrenceRule: exactEvent.recurrenceRule }), reminders: [
      { id: 'reminder-2', eventId: exactEvent.id, minutesBefore: 10, sortOrder: 0 },
      { id: 'reminder-1', eventId: exactEvent.id, minutesBefore: 30, sortOrder: 1 },
    ] });
  });

  it('未編集の予定取消は元のメモを保持しDBを書き換えない', async () => {
    const repositories = createRepositories(); repositories.events.getById.mockResolvedValue(exactAggregate);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { expect(await result.current.confirmLeave()).toBe(true); });
    expect(repositories.events.update).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ noteSummary: '保険証を持参' });
  });

  it('選択linkはhttp系だけを外部browserで開き失敗を固定文言で示す', async () => {
    const repositories = createRepositories();
    const openBrowser = jest.fn().mockResolvedValue(undefined);
    const { result } = await renderHook(() => useEventEditor({
      ...repositories, initial, openBrowser,
    }));
    await waitFor(() => expect(result.current.status).toBe('ready'));

    await act(async () => { await result.current.openNoteLink('javascript:alert(1)'); });
    expect(openBrowser).not.toHaveBeenCalled();
    expect(result.current.noteLinkError).toBe('リンクを開けませんでした。');

    await act(async () => { await result.current.openNoteLink('https://example.com/path'); });
    expect(openBrowser).toHaveBeenCalledWith('https://example.com/path');
    expect(result.current.noteLinkError).toBeNull();

    openBrowser.mockRejectedValueOnce(new Error('failed'));
    await act(async () => { await result.current.openNoteLink('http://example.com/'); });
    expect(result.current.noteLinkError).toBe('リンクを開けませんでした。');
  });

  it('通知の重複を避けて追加・削除し新規IDを保存する', async () => {
    const repositories = createRepositories(); const reminderIds = ['reminder-a', 'reminder-b'];
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, createId: () => 'event-new', createReminderId: () => reminderIds.shift() ?? 'unused', now: () => '2026-09-09T12:00:00.000Z', getTimeZoneId: () => 'Asia/Tokyo' }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.addReminder(30); });
    await act(async () => { result.current.addReminder(30); });
    await act(async () => { result.current.addReminder(5); });
    await act(async () => { result.current.removeReminder('reminder-a'); result.current.setTitle('朝の予定'); });
    await act(async () => { await result.current.save(); });
    expect(repositories.events.create.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ event: expect.objectContaining({ id: 'event-new' }), reminders: [{ id: 'reminder-b', eventId: 'event-new', minutesBefore: 5, sortOrder: 0 }] }));
  });

  it('不正な繰り返しは入力を保持して保存しない', async () => {
    const repositories = createRepositories(); const { result } = await renderHook(() => useEventEditor({ ...repositories, initial }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.setTitle('予定'); result.current.setRecurrencePreset('custom'); result.current.setRecurrenceIntervalText('0'); });
    await act(async () => { await result.current.save(); });
    expect(result.current.recurrenceError).toBe('繰り返し間隔は1以上の整数で入力してください'); expect(repositories.events.create).not.toHaveBeenCalled();
  });
});

describe('初期長設定と終了の指定', () => {
  const withoutEnd = { date: '2026-12-31', startTime: '23:30', temporalType: 'fuzzy' as const };
  it.each([
    [{ type: 'fixed', minutes: 30 }, '2027-01-01', '00:00'],
    [{ type: 'instant' }, '2026-12-31', '23:30'],
    [{ type: 'undetermined' }, '2026-12-31', '23:30'],
  ] as const)('設定%sを一度だけ適用し終了種別に沿って保存する', async (duration, endDate, endTime) => {
    const repositories = createRepositories();
    repositories.settings.getDefaultExactDuration.mockResolvedValue(duration);
    const { result } = await renderHook(() => useEventEditor({ createId: () => 'event-new', ...repositories, initial: withoutEnd }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await waitFor(() => expect(result.current.exactDurationStatus).toBe('ready'));
    expect(result.current.endDate).toBe(endDate);
    expect(result.current.endTime).toBe(endTime);
    await act(async () => { result.current.setTitle('合成予定'); result.current.setEditorTab('exact'); });
    await act(async () => { await result.current.save(); });
    expect(repositories.events.create.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ event: expect.objectContaining({ duration }) }));
    await act(async () => { result.current.setEditorTab('fuzzy'); });
    await act(async () => { result.current.setEditorTab('exact'); });
    expect(repositories.settings.getDefaultExactDuration).toHaveBeenCalledTimes(1);
  });

  it('明示終了と既存予定は設定を取得せず保存値を優先する', async () => {
    const repositories = createRepositories();
    const { result } = await renderHook(() => useEventEditor({ createId: () => 'event-new', ...repositories, initial }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.endTime).toBe('11:45');
    expect(repositories.settings.getDefaultExactDuration).not.toHaveBeenCalled();
  });

  it('初期長読込失敗でも入力を保持し、ざっくりと終日の保存を妨げない', async () => {
    const repositories = createRepositories();
    repositories.settings.getDefaultExactDuration.mockRejectedValueOnce(new Error('synthetic'));
    const { result } = await renderHook(() => useEventEditor({ createId: () => 'event-new', ...repositories, initial: withoutEnd }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await waitFor(() => expect(result.current.exactDurationStatus).toBe('error'));
    await act(async () => { result.current.setTitle('入力保持'); result.current.setEditorTab('exact'); });
    expect(result.current.isSaveDisabled).toBe(true);
    await act(async () => { expect(await result.current.save()).toBe(false); });
    await act(async () => { result.current.setAllDay(true); });
    expect(result.current.isSaveDisabled).toBe(false);
    await act(async () => { expect(await result.current.save()).toBe(true); });
    await act(async () => { result.current.setAllDay(false); result.current.setEditorTab('fuzzy'); });
    await act(async () => { expect(await result.current.save()).toBe(true); });
    repositories.settings.getDefaultExactDuration.mockResolvedValue({ type: 'fixed', minutes: 15 });
    await act(async () => { await result.current.retryExactDuration(); });
    expect(result.current.title).toBe('入力保持');
    expect(result.current.exactDurationStatus).toBe('ready');
  });

  it('遅延初期化は終日の入力を壊さず、完了後は変更した開始日から終了を作る', async () => {
    const repositories = createRepositories();
    let resolve!: (duration: { type: 'fixed'; minutes: number }) => void;
    repositories.settings.getDefaultExactDuration.mockReturnValue(new Promise((done) => { resolve = done; }));
    const { result } = await renderHook(() => useEventEditor({ createId: () => 'event-new', ...repositories, initial: withoutEnd }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => {
      result.current.setEditorTab('exact'); result.current.setAllDay(true);
    });
    await act(async () => { result.current.setStartDate('2027-01-05'); });
    await act(async () => { result.current.setEndDate('2027-01-08'); });
    await act(async () => { resolve({ type: 'fixed', minutes: 60 }); });
    expect(result.current.endDate).toBe('2027-01-08');
    await act(async () => { result.current.setAllDay(false); });
    expect(result.current.endDate).toBe('2027-01-06');
    expect(result.current.endTime).toBe('00:30');
  });

  it('終了種別を変えたら無効な終了を保存に使わず最後の有効な長さへ戻せる', async () => {
    const repositories = createRepositories();
    const { result } = await renderHook(() => useEventEditor({ createId: () => 'event-new', ...repositories, initial: { ...initial, temporalType: 'exact' } }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.setTitle('合成予定'); result.current.setEditorTab('exact'); result.current.setExactDurationType('instant'); });
    await act(async () => { result.current.setStartTime('23:30'); result.current.setExactDurationType('undetermined'); });
    await act(async () => { await result.current.save(); });
    expect(repositories.events.create).toHaveBeenLastCalledWith(expect.objectContaining({ event: expect.objectContaining({ duration: { type: 'undetermined' } }) }));
    await act(async () => { result.current.setExactDurationType('fixed'); });
    expect(result.current.endTime).toBe('01:45');
    expect(result.current.endDate).toBe('2026-09-10');
  });

  it.each(['instant', 'undetermined'] as const)('既存の%sを再編集しても初期長で上書きしない', async (type) => {
    const repositories = createRepositories();
    repositories.events.getById.mockResolvedValue({ event: { ...exactEvent, duration: { type } }, reminders: [] });
    const { result } = await renderHook(() => useEventEditor({ createId: () => 'event-new', ...repositories, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.exactDurationType).toBe(type);
    expect(repositories.settings.getDefaultExactDuration).not.toHaveBeenCalled();
    await act(async () => { await result.current.save(); });
    expect(repositories.events.update).toHaveBeenCalledWith(expect.objectContaining({ event: expect.objectContaining({ duration: { type } }) }));
  });
});

describe('終了種別の境界', () => {
  it('無効になる直前の有効なfixed長を復帰時に使い、同時刻は自動で長さなしにしない', async () => {
    const repositories = createRepositories();
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.setEditorTab('exact'));
    await act(async () => { result.current.setEndTime('10:00'); });
    await act(async () => { result.current.setEndTime('09:30'); result.current.setTitle('境界'); });
    await act(async () => { expect(await result.current.save()).toBe(false); });
    expect(result.current.exactDurationType).toBe('fixed');
    await act(async () => { result.current.setExactDurationType('instant'); });
    expect(result.current.endTimeError).toBeNull();
    await act(async () => { result.current.setExactDurationType('fixed'); });
    expect(result.current.endTime).toBe('10:00');
  });
});


describe('通知初期値の新規draft適用', () => {
  test('日内ざっくりの終了通知を初期化し、手動削除後はタブ往復でも復活させない', async () => {
    const r = createRepositories();
    r.settings.getNotificationDefault.mockImplementation(async category => category === 'fuzzy_day'
      ? { version: 1, kind: 'relativeMinutes', anchor: 'end', minutesBefore: 60 }
      : { version: 1, kind: 'relativeMinutes', anchor: 'start', minutesBefore: 10 });
    const { result } = await renderHook(() => useEventEditor({ ...r, initial }));
    await waitFor(() => expect(result.current.reminders).toHaveLength(1));
    expect(result.current.reminders[0].timing).toEqual({ version: 1, kind: 'relativeMinutes', anchor: 'end', minutesBefore: 60 });
    await act(async () => { result.current.removeReminder(result.current.reminders[0].id); result.current.setEditorTab('exact'); });
    await act(async () => { result.current.setEditorTab('fuzzy'); });
    expect(result.current.reminders).toEqual([]);
  });
  test('複数通知の追加・変更を保存し既定値の再読込みで潰さない', async () => {
    const r = createRepositories();
    const { result } = await renderHook(() => useEventEditor({ ...r, initial }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(async () => { result.current.addReminder({ version:1,kind:'relativeMinutes',anchor:'end',minutesBefore:60 }); });
    await act(async () => { result.current.addReminder({ version:1,kind:'relativeMinutes',anchor:'start',minutesBefore:10 }); });
    expect(result.current.reminders).toHaveLength(2);
    await act(async () => { result.current.updateReminder(result.current.reminders[0].id,{version:1,kind:'relativeMinutes',anchor:'end',minutesBefore:30}); });
    expect(result.current.reminders[0].timing?.kind).toBe('relativeMinutes');
    expect(result.current.reminders[0].timing).toMatchObject({minutesBefore:30});
  });
  test('新規通知既定値の読込み失敗を通知なしとして保存しない', async () => {
    const r=createRepositories(); r.settings.getNotificationDefault.mockRejectedValue(Error('read'));
    const {result}=await renderHook(()=>useEventEditor({...r,initial}));
    await waitFor(()=>expect(result.current.notificationDefaultStatus).toBe('error'));
    expect(result.current.isSaveDisabled).toBe(true);
    r.settings.getNotificationDefault.mockResolvedValue(null);
    await act(async()=>{result.current.retryNotificationDefaults();});
    await waitFor(()=>expect(result.current.notificationDefaultStatus).toBe('ready'));
  });
});

test('既存予定の初期通知への置換が遅れても、その後の手動編集を上書きしない',async()=>{
 const r=createRepositories();r.events.getById.mockResolvedValue(exactAggregate);
 let finish!:(value:null)=>void;r.settings.getNotificationDefault.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const {result}=await renderHook(()=>useEventEditor({...r,initial,eventId:exactEvent.id}));
 await waitFor(()=>expect(result.current.status).toBe('ready'));
 await act(async()=>{result.current.resetReminderDefaults();});
 await act(async()=>{result.current.addReminder({version:1,kind:'relativeMinutes',anchor:'start',minutesBefore:5});});
 await act(async()=>{finish(null);});
 expect(result.current.reminders).toHaveLength(3);
});

test('時刻付きの旧開始通知と同条件の新通知を追加・更新で重複させない', async () => {
 const r=createRepositories();r.events.getById.mockResolvedValue(exactAggregate);
 const {result}=await renderHook(()=>useEventEditor({...r,initial,eventId:exactEvent.id}));
 await waitFor(()=>expect(result.current.status).toBe('ready'));
 await act(async()=>{result.current.addReminder({version:1,kind:'relativeMinutes',anchor:'start',minutesBefore:30});});
 expect(result.current.reminders).toHaveLength(2);
 await act(async()=>{result.current.updateReminder('reminder-2',{version:1,kind:'relativeMinutes',anchor:'start',minutesBefore:30});});
 expect(result.current.reminders[1].minutesBefore).toBe(10);
 await act(async()=>{result.current.addReminder({version:1,kind:'relativeMinutes',anchor:'end',minutesBefore:30});});
 expect(result.current.reminders).toHaveLength(3);
});

it('時間表現の競合時は本文を保持して最新定義を読み直し再確認を求める', async () => {
  const repositories = createRepositories();
  const {result} = await renderHook(() => useEventEditor({...repositories, initial, createId: () => 'conflict-event', now: () => '2026-11-13T00:00:00.000Z', getTimeZoneId: () => 'Asia/Tokyo'}));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await waitFor(() => expect(result.current.notificationDefaultStatus).toBe('ready'));
  await act(async () => { result.current.setTitle('保持するタイトル'); });
  const updated = {...morning, resolverConfig: {kind:'timeOfDay',startMinute:420,endMinute:660} as const};
  repositories.temporalDefinitions.listEnabled.mockResolvedValue([updated]);
  repositories.events.create.mockRejectedValueOnce(new TemporalConflictError());
  await act(async () => { expect(await result.current.save()).toBe(false); });
  expect(repositories.events.create).toHaveBeenCalledTimes(1);
  expect(result.current.title).toBe('保持するタイトル');
  expect(result.current.definitions).toContainEqual(updated);
  expect(result.current.saveError).toContain('再確認');
  await act(async () => { await result.current.save(); });
  expect(repositories.events.create).toHaveBeenLastCalledWith(expect.anything(), {id:morning.id,token:temporalDefinitionToken(updated)});
});

it('週のざっくり予定を毎週として保存し、次の2回を確認できる',async()=>{
  const repositories=createRepositories();repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning,nextWeek]);
  const {result}=await renderHook(()=>useEventEditor({...repositories,initial:{...initial,date:'2026-09-30'},createId:()=> 'relative-recurring',now:()=> '2026-11-17T00:00:00Z',getTimeZoneId:()=> 'Asia/Tokyo'}));
  await waitFor(()=>expect(result.current.status).toBe('ready'));
  await act(async()=>{result.current.selectDefinition(nextWeek.id);result.current.setTitle('毎週の予定');});
  await act(async()=>result.current.setRecurrencePreset('weekly'));
  expect(result.current.isRecurrenceEditable).toBe(true);
  expect(result.current.relativeRecurrence?.preview).toHaveLength(3);
  await act(async()=>{expect(await result.current.save()).toBe(true);});
  expect(repositories.events.create.mock.calls[0][0].event).toMatchObject({recurrenceRule:{version:2,frequency:'weekly',interval:1}});
});

it('V2の今週中はタブを往復しても保存済みの金曜締切を日曜設定で置換しない',async()=>{
  const repositories=createRepositories();
  const definition={...nextWeek,id:'this-week-v2',key:'this_week',label:'今週中',resolverConfig:{kind:'weekRemainder',selectionWeekOffset:0} as const};
  const event={...exactEvent,temporalType:'fuzzy' as const,temporalDefinitionId:definition.id,anchorDate:'2026-11-18',endDate:'2026-11-20',resolutionContext:{version:1 as const,referenceDate:'2026-11-18',periodAnchorDate:'2026-11-16',parameterSnapshot:{thisWeekDeadlineWeekday:5 as const}},recurrenceRule:{version:2 as const,kind:'relativePeriod' as const,frequency:'weekly' as const,interval:1,end:{type:'never' as const},deadlinePolicy:{version:1 as const,weekday:5 as const,adjustNonWorkingDays:false,holidayCalendarId:'none' as const}}};
  repositories.events.getById.mockResolvedValue({event,reminders:[]});repositories.temporalDefinitions.listEnabled.mockResolvedValue([definition]);repositories.settings.getThisWeekDeadlineWeekday.mockResolvedValue(7);
  const {result}=await renderHook(()=>useEventEditor({...repositories,initial,eventId:event.id}));await waitFor(()=>expect(result.current.status).toBe('ready'));
  await act(async()=>result.current.setEditorTab('exact'));await act(async()=>result.current.setEditorTab('fuzzy'));
  expect(result.current.relativeDatePreview).toContain('11月20日');
  expect(result.current.relativeRecurrence?.policyDescription).toContain('金曜日');
});

it('月末の回を月初identityから開いて内容だけ変更し、確認した範囲で分割する',async()=>{
  const repositories=createRepositories();
  const definition={...nextWeek,id:'monthly-end',key:'month_end',label:'月末',granularity:'month' as const,resolverConfig:{kind:'monthLastDays',selectionMonthOffset:0,count:5} as const};
  const series={...exactEvent,temporalType:'fuzzy' as const,temporalDefinitionId:definition.id,anchorDate:'2027-01-27',endDate:'2027-01-31',resolutionContext:{version:1 as const,referenceDate:'2027-01-18',periodAnchorDate:'2027-01-01',parameterSnapshot:{}},recurrenceRule:{version:2 as const,kind:'relativePeriod' as const,frequency:'monthly' as const,interval:1,end:{type:'count' as const,count:5},deadlinePolicy:null}};
  const resolved={...series,anchorDate:'2027-02-24',endDate:'2027-02-28',resolutionContext:{...series.resolutionContext,referenceDate:'2027-02-01',periodAnchorDate:'2027-02-01'},recurrenceRule:null};
  repositories.events.getOccurrenceEditData.mockResolvedValue({series:{event:series,reminders:[]},resolvedOccurrence:resolved,exception:null,replacement:null,exceptions:[]});repositories.temporalDefinitions.listEnabled.mockResolvedValue([definition]);
  const {result}=await renderHook(()=>useEventEditor({...repositories,initial,eventId:series.id,occurrenceDate:'2027-02-01',createId:()=> 'next-relative-series',now:()=> '2026-11-17T00:00:00Z'}));
  await waitFor(()=>expect(result.current.status).toBe('ready'));
  expect(result.current.relativeDatePreview).toContain('2月24日');
  await act(async()=>result.current.setTitle('変更したタイトル'));
  await act(async()=>{expect(await result.current.save()).toBe(false);});
  expect(result.current.scopeRequest?.relativePreviews?.series?.join(' ')).toContain('1月27日');
  await act(async()=>{expect(await result.current.selectScope('following')).toBe(true);});
  expect(repositories.events.applyRecurrenceMutation).toHaveBeenCalledWith(expect.objectContaining({plan:expect.objectContaining({nextSeries:expect.objectContaining({event:expect.objectContaining({anchorDate:'2027-02-24',endDate:'2027-02-28',recurrenceRule:expect.objectContaining({end:{type:'count',count:4}})})})})}));
});

it('週月の表現を往復すると元の繰り返しdraftを復元する',async()=>{
  const repositories=createRepositories();const month={...nextWeek,id:'month-cache',key:'month_end',granularity:'month' as const,resolverConfig:{kind:'monthLastDays',selectionMonthOffset:0,count:5} as const};
  repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning,nextWeek,month]);
  const {result}=await renderHook(()=>useEventEditor({...repositories,initial}));await waitFor(()=>expect(result.current.status).toBe('ready'));
  await act(async()=>result.current.selectDefinition(nextWeek.id));await act(async()=>{result.current.setRecurrencePreset('custom');result.current.setRecurrenceIntervalText('2');result.current.setRecurrenceEndType('count');result.current.setRecurrenceCountText('4');});
  await act(async()=>result.current.selectDefinition(month.id));expect(result.current.recurrenceDraft.preset).toBe('none');
  await act(async()=>result.current.selectDefinition(nextWeek.id));expect(result.current.recurrenceDraft).toMatchObject({preset:'custom',intervalText:'2',endType:'count',countText:'4'});
});
it('タブごとに繰り返し入力を保持し、きっちりの変更をざっくりへ混ぜない',async()=>{
  const repositories=createRepositories();repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning,nextWeek]);
  const {result}=await renderHook(()=>useEventEditor({...repositories,initial}));await waitFor(()=>expect(result.current.status).toBe('ready'));
  await act(async()=>result.current.selectDefinition(nextWeek.id));await act(async()=>result.current.setRecurrencePreset('weekly'));
  await act(async()=>result.current.setEditorTab('exact'));await act(async()=>result.current.setRecurrencePreset('daily'));
  await act(async()=>result.current.setEditorTab('fuzzy'));expect(result.current.recurrenceDraft.preset).toBe('weekly');
});

function relativeOccurrenceFixture(){
  const repositories=createRepositories();
  const definition={...nextWeek,id:'v2-source-month',key:'month_end',label:'月末',granularity:'month' as const,resolverConfig:{kind:'monthLastDays',selectionMonthOffset:0,count:5} as const};
  const other={...definition,id:'v2-target-month',key:'month_start',label:'月初',resolverConfig:{kind:'monthDays',selectionMonthOffset:0,startDay:1,endDay:5} as const};
  const series={...exactEvent,temporalType:'fuzzy' as const,temporalDefinitionId:definition.id,anchorDate:'2027-01-27',endDate:'2027-01-31',resolutionContext:{version:1 as const,referenceDate:'2027-01-18',periodAnchorDate:'2027-01-01',parameterSnapshot:{}},recurrenceRule:{version:2 as const,kind:'relativePeriod' as const,frequency:'monthly' as const,interval:1,end:{type:'count' as const,count:5},deadlinePolicy:null}};
  const resolved={...series,anchorDate:'2027-02-24',endDate:'2027-02-28',resolutionContext:{...series.resolutionContext,referenceDate:'2027-02-01',periodAnchorDate:'2027-02-01'},recurrenceRule:null};
  const data={series:{event:series,reminders:[]},resolvedOccurrence:resolved,exception:null,replacement:null,exceptions:[]};
  repositories.events.getOccurrenceEditData.mockResolvedValue(data);repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning,definition,other,nextWeek]);
  return {repositories,definition,other,series,resolved,data};
}
it.each(['same','week','exact'])('V2から%sへ日時だけ変更する単回例外を作成できる',async mode=>{
  const f=relativeOccurrenceFixture();const {result}=await renderHook(()=>useEventEditor({...f.repositories,initial,eventId:f.series.id,occurrenceDate:'2027-02-01',createId:()=> 'single-v2',now:()=> '2026-11-17T00:00:00Z'}));
  await waitFor(()=>expect(result.current.status).toBe('ready'));
  await act(async()=>{if(mode==='exact')result.current.setEditorTab('exact');else result.current.selectDefinition(mode==='same'?f.other.id:nextWeek.id);});
  await act(async()=>{expect(await result.current.save()).toBe(false);});
  expect(result.current.scopeRequest?.options.map(o=>o.scope)).toContain('occurrence');
  await act(async()=>{expect(await result.current.selectScope('occurrence')).toBe(true);});
  expect(f.repositories.events.saveOccurrenceException).toHaveBeenCalledWith(expect.objectContaining({overrideFields:expect.arrayContaining(['temporal']),replacement:expect.objectContaining({event:expect.objectContaining({recurrenceRule:null,temporalType:mode==='exact'?'exact':'fuzzy'})})}));
});
it('月シリーズの週単位の個別例外を再度開いてタイトルだけ編集できる',async()=>{
  const f=relativeOccurrenceFixture();const replacement={...f.resolved,id:'week-override',temporalDefinitionId:nextWeek.id,anchorDate:'2027-02-22',endDate:'2027-02-24',resolutionContext:{version:1 as const,referenceDate:'2027-02-22',periodAnchorDate:'2027-02-22',parameterSnapshot:{}}};
  f.repositories.events.getOccurrenceEditData.mockResolvedValue({...f.data,replacement:{event:replacement,reminders:[]},exception:{seriesEventId:f.series.id,originalOccurrenceDate:'2027-02-01',kind:'replaced',replacementEventId:replacement.id,overrideFields:['temporal'],createdAt:'old',updatedAt:'old'}});
  const {result}=await renderHook(()=>useEventEditor({...f.repositories,initial,eventId:f.series.id,occurrenceDate:'2027-02-01',createId:()=> 'single-v2',now:()=> '2026-11-17T00:00:00Z'}));
  await waitFor(()=>expect(result.current.status).toBe('ready'));expect(result.current.isSaveDisabled).toBe(false);
  await act(async()=>result.current.setTitle('タイトルだけ変更'));
  await act(async()=>{await result.current.save();});await act(async()=>{expect(await result.current.selectScope('occurrence')).toBe(true);});
  expect(f.repositories.events.saveOccurrenceException).toHaveBeenCalledWith(expect.objectContaining({overrideFields:expect.arrayContaining(['temporal','title']),replacement:expect.objectContaining({event:expect.objectContaining({anchorDate:'2027-02-22',endDate:'2027-02-24'})})}));
});
it('保存済みの月単発からカスタム2か月ごとへ変換できる',async()=>{
  const f=relativeOccurrenceFixture();f.repositories.events.getById.mockResolvedValue({event:{...f.series,recurrenceRule:null},reminders:[]});
  const {result}=await renderHook(()=>useEventEditor({...f.repositories,initial,eventId:f.series.id,now:()=> '2026-11-17T00:00:00Z'}));await waitFor(()=>expect(result.current.status).toBe('ready'));
  await act(async()=>{result.current.setRecurrencePreset('custom');result.current.setRecurrenceIntervalText('2');});
  await act(async()=>{expect(await result.current.save()).toBe(true);});
  expect(f.repositories.events.update.mock.calls[0][0].event.recurrenceRule).toMatchObject({version:2,frequency:'monthly',interval:2});
});
it('保存済み単発から毎週へ変換するときもタブ往復では締切snapshotを置換しない',async()=>{
  const repositories=createRepositories();const definition={...nextWeek,id:'saved-single-deadline',key:'this_week',label:'今週中',resolverConfig:{kind:'weekRemainder',selectionWeekOffset:0} as const};
  const event={...exactEvent,temporalType:'fuzzy' as const,temporalDefinitionId:definition.id,anchorDate:'2026-11-18',endDate:'2026-11-20',resolutionContext:{version:1 as const,referenceDate:'2026-11-18',periodAnchorDate:'2026-11-16',parameterSnapshot:{thisWeekDeadlineWeekday:5 as const}},recurrenceRule:null};
  repositories.events.getById.mockResolvedValue({event,reminders:[]});repositories.temporalDefinitions.listEnabled.mockResolvedValue([definition]);repositories.settings.getThisWeekDeadlineWeekday.mockResolvedValue(7);
  const {result}=await renderHook(()=>useEventEditor({...repositories,initial,eventId:event.id,now:()=> '2026-11-17T00:00:00Z'}));await waitFor(()=>expect(result.current.status).toBe('ready'));
  await act(async()=>result.current.setEditorTab('exact'));await act(async()=>result.current.setEditorTab('fuzzy'));await act(async()=>result.current.setRecurrencePreset('weekly'));
  await act(async()=>{expect(await result.current.save()).toBe(true);});
  expect(repositories.events.update.mock.calls[0][0].event).toMatchObject({endDate:'2026-11-20',recurrenceRule:{deadlinePolicy:{weekday:5}}});
});

it.each(['fuzzy', 'exact'] as const)('未訪問の%sタブへ繰り返し入力を混ぜず、戻ると復元する', async tab => {
  const repositories = createRepositories();
  const first = tab === 'fuzzy' ? 'exact' : 'fuzzy';
  const {result} = await renderHook(() => useEventEditor({...repositories, initial}));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(() => result.current.setEditorTab(first));
  await act(async () => result.current.setRecurrencePreset('daily'));
  await act(async () => result.current.setEditorTab(tab));
  expect(result.current.recurrenceDraft.preset).toBe('none');
  await act(async () => result.current.setEditorTab(first));
  expect(result.current.recurrenceDraft.preset).toBe('daily');
});
it('週から来月を経て週へ切り替えてもoffsetを再適用しない', async () => {
  const repositories = createRepositories();
  const month:TemporalDefinition = {...nextWeek, id:'next-month-offset',key:'next_month',granularity:'month',label:'来月',resolverConfig:{kind:'monthDays',selectionMonthOffset:1,startDay:1,endDay:'last'}};
  repositories.temporalDefinitions.listEnabled.mockResolvedValue([morning,nextWeek,month]);
  const {result} = await renderHook(() => useEventEditor({...repositories, initial:{...initial,date:'2026-09-30'}}));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(async () => result.current.selectDefinition(nextWeek.id));
  expect(result.current.relativeDatePreview).toContain('10月5日');
  await act(async () => result.current.selectDefinition(month.id));
  expect(result.current.relativeDatePreview).toContain('10月1日');
  await act(async () => result.current.selectDefinition(nextWeek.id));
  expect(result.current.relativeDatePreview).toBe('9月28日（月）〜9月30日（水）');
});
it.each(['noBusinessDay','unsupportedHolidayRange'] as const)('休日調整が%sのプレビューは調整済みと誤表示しない', async reason => {
  const repositories = createRepositories();
  const definition:TemporalDefinition = {...nextWeek,id:'warning-preview',key:'this_week',resolverConfig:{kind:'weekRemainder',selectionWeekOffset:0}};
  repositories.temporalDefinitions.listEnabled.mockResolvedValue([definition]);
  repositories.settings.getHolidayPreferences.mockResolvedValue({version:1,calendarId:'jp',adjustThisWeekDeadline:true});
  const holidayProvider = {list:jest.fn().mockReturnValue(reason === 'noBusinessDay' ? {status:'available',holidays:[{date:'2026-03-20',name:'祝日'}]} : {status:'unsupported'})};
  const {result} = await renderHook(() => useEventEditor({...repositories,initial:{...initial,date:'2026-03-20'},holidayProvider}));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(async () => result.current.setRecurrencePreset('weekly'));
  expect(result.current.relativeDatePreview).toContain('締切を要確認');
  expect(result.current.relativeDatePreview).not.toContain('考慮した締切');
});
it('開催読込後に定義一覧が更新されても保存には開催読込時のtokenを使う', async () => {
  const f = relativeOccurrenceFixture();
  const expected = {id:f.definition.id,token:temporalDefinitionToken(f.definition)};
  f.repositories.events.getOccurrenceEditData.mockResolvedValue({...f.data,definitionExpectations:[expected]});
  f.repositories.temporalDefinitions.listEnabled.mockResolvedValue([{...f.definition,fadeInRatio:0.1,updatedAt:'2026-11-18T00:00:00Z'}]);
  const {result} = await renderHook(() => useEventEditor({...f.repositories,initial,eventId:f.series.id,occurrenceDate:'2027-02-01'}));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(async () => result.current.setTitle('保持する本文'));
  await act(async () => {await result.current.save();});
  await act(async () => {expect(await result.current.selectScope('occurrence')).toBe(true);});
  expect(f.repositories.events.saveOccurrenceException).toHaveBeenCalledWith(expect.objectContaining({expectedDefinition:expected,expectedDefinitions:[expected]}));
});

function attachInlineSession(state:ReturnType<typeof useEventEditor>,document=eventNoteFromPlainText('最後の文字')){
 const session=state.noteSession;const sessionId=session.getSnapshot().sessionId;
 const transport={request:jest.fn((requestId:number)=>session.receive({sessionId,requestId,revision:1,document})),release:jest.fn(),blur:jest.fn()};session.attach(transport);session.ready(sessionId);return {session,sessionId,transport};
}
it('保存はDOMの最新本文を待ち、通知前の一文字も保存し連打を抑止する',async()=>{
 const repositories=createRepositories();const {result}=await renderHook(()=>useEventEditor({...repositories,initial,createId:()=> 'inline-created'}));await waitFor(()=>expect(result.current.status).toBe('ready'));
 await act(async()=>result.current.setTitle('最新メモ'));
 let f!:ReturnType<typeof attachInlineSession>;await act(async()=>{f=attachInlineSession(result.current);f.transport.request.mockImplementation(()=>{});});
 let saving!:Promise<boolean>;await act(async()=>{saving=result.current.save();});
 expect(result.current.isSaving).toBe(true);expect(repositories.events.create).not.toHaveBeenCalled();
 await act(async()=>{expect(await result.current.save()).toBe(false);f.session.receive({sessionId:f.sessionId,requestId:1,revision:1,document:eventNoteFromPlainText('最後の文字')});expect(await saving).toBe(true);});
 expect(repositories.events.create.mock.calls[0][0].event.noteDocument).toEqual(eventNoteFromPlainText('最後の文字'));
});
it.each(['database','validation'])('%sの失敗後も取得した最新メモを保持する',async reason=>{
 const repositories=createRepositories();if(reason==='database')repositories.events.create.mockRejectedValue(new Error('failed'));
 const {result}=await renderHook(()=>useEventEditor({...repositories,initial,createId:()=> 'inline-created'}));await waitFor(()=>expect(result.current.status).toBe('ready'));
 if(reason==='database')await act(async()=>result.current.setTitle('失敗時保持'));
 await act(async()=>{attachInlineSession(result.current);expect(await result.current.save()).toBe(false);});
 expect(result.current.noteDocument).toEqual(eventNoteFromPlainText('最後の文字'));expect(result.current.isSaving).toBe(false);if(reason==='database')expect(repositories.events.create).toHaveBeenCalledTimes(1);
});
it.each(['occurrence','following','series'] as const)('範囲%sの保存と取消に最新メモを引き継ぐ',async scope=>{
 const f=relativeOccurrenceFixture();const {result}=await renderHook(()=>useEventEditor({...f.repositories,initial,createId:()=> 'inline-created',eventId:f.series.id,occurrenceDate:'2027-02-01'}));await waitFor(()=>expect(result.current.status).toBe('ready'));
 await act(async()=>{attachInlineSession(result.current);await result.current.save();});
 await act(async()=>result.current.cancelScope());expect(result.current.noteDocument).toEqual(eventNoteFromPlainText('最後の文字'));
 await act(async()=>{await result.current.save();});await act(async()=>{expect(await result.current.selectScope(scope)).toBe(true);});
 if(scope==='occurrence')expect(f.repositories.events.saveOccurrenceException.mock.calls[0][0].replacement.event.noteDocument).toEqual(eventNoteFromPlainText('最後の文字'));
 else expect(f.repositories.events.applyRecurrenceMutation.mock.calls[0][0].plan.nextSeries?.event.noteDocument).toEqual(eventNoteFromPlainText('最後の文字'));
});
it('メモを空にして保存でき、未準備の保存では元文書を使う',async()=>{
 const repositories=createRepositories();repositories.events.getById.mockResolvedValue(exactAggregate);
 const {result}=await renderHook(()=>useEventEditor({...repositories,initial,eventId:exactEvent.id}));await waitFor(()=>expect(result.current.status).toBe('ready'));
 await act(async()=>{expect(await result.current.save()).toBe(true);});expect(repositories.events.update.mock.calls[0][0].event.noteDocument).toEqual(exactEvent.noteDocument);
 await act(async()=>{attachInlineSession(result.current,{version:1,blocks:[]});expect(await result.current.save()).toBe(true);});expect(repositories.events.update.mock.calls[1][0].event.noteDocument).toBeNull();
});
it('取消でも最新本文を確認し、変更があれば予定全体の破棄を一度だけ確認する',async()=>{
 const {Alert}=jest.requireActual<typeof import('react-native')>('react-native');const alert=jest.spyOn(Alert,'alert').mockImplementation(()=>{});
 const repositories=createRepositories();const {result}=await renderHook(()=>useEventEditor({...repositories,initial,createId:()=> 'inline-created'}));await waitFor(()=>expect(result.current.status).toBe('ready'));
 await act(async()=>{attachInlineSession(result.current);result.current.noteSession.markEditingStarted();});let leave!:Promise<boolean>;await act(async()=>{leave=result.current.confirmLeave();});
 expect(alert).toHaveBeenCalledTimes(1);expect(repositories.events.create).not.toHaveBeenCalled();
 await act(async()=>{alert.mock.calls[0][2]![0].onPress?.();expect(await leave).toBe(false);});expect(result.current.noteDocument).toEqual(eventNoteFromPlainText('最後の文字'));alert.mockRestore();
});
it('未操作で開いた予定はメモの応答を要求せず確認なしで閉じる', async () => {
  const repositories = createRepositories();
  repositories.events.getById.mockResolvedValue(exactAggregate);
  const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: exactEvent.id }));
  await waitFor(() => expect(result.current.status).toBe('ready'));
  await act(async () => {
    const note = attachInlineSession(result.current);
    expect(await result.current.confirmLeave()).toBe(true);
    expect(note.transport.request).not.toHaveBeenCalled();
  });
});

it('新規作成で時間形式のタブを見ただけなら確認なしで閉じる', async () => {
  const { Alert } = jest.requireActual<typeof import('react-native')>('react-native');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.[0].onPress?.();
  });
  try {
    const repositories = createRepositories();
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.setEditorTab('exact'));
    await act(() => result.current.setEditorTab('fuzzy'));
    await act(async () => { expect(await result.current.confirmLeave()).toBe(true); });
    expect(alert).not.toHaveBeenCalled();
  } finally {
    alert.mockRestore();
  }
});

it('本文以外に変更があれば破棄を確認し、元に戻せば確認なしで閉じる', async () => {
  const { Alert } = jest.requireActual<typeof import('react-native')>('react-native');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  try {
    const repositories = createRepositories();
    repositories.events.getById.mockResolvedValue(exactAggregate);
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.setTitle('変更後のタイトル'));
    let leave!: Promise<boolean>;
    await act(async () => { leave = result.current.confirmLeave(); });
    expect(alert).toHaveBeenCalledTimes(1);
    await act(async () => { alert.mock.calls[0][2]?.[0].onPress?.(); expect(await leave).toBe(false); });
    await act(() => result.current.setTitle(exactEvent.title));
    await act(async () => { expect(await result.current.confirmLeave()).toBe(true); });
    expect(alert).toHaveBeenCalledTimes(1);
  } finally {
    alert.mockRestore();
  }
});

it('繰り返しを元に戻すと非表示の入力を変更として扱わない', async () => {
  const { Alert } = jest.requireActual<typeof import('react-native')>('react-native');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => {
    buttons?.[0].onPress?.();
  });
  try {
    const repositories = createRepositories();
    repositories.events.getById.mockResolvedValue({ ...exactAggregate, event: { ...exactEvent, recurrenceRule: null } });
    const { result } = await renderHook(() => useEventEditor({ ...repositories, initial, eventId: exactEvent.id }));
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.setRecurrencePreset('custom'));
    await act(() => result.current.setRecurrenceIntervalText('2'));
    await act(() => result.current.setRecurrencePreset('none'));
    await act(async () => { expect(await result.current.confirmLeave()).toBe(true); });
    expect(alert).not.toHaveBeenCalled();
  } finally {
    alert.mockRestore();
  }
});

it('保存内容の範囲確認中はDOMの固定を解除せず、範囲取消で再編集を許可する',async()=>{
 const f=relativeOccurrenceFixture();const {result}=await renderHook(()=>useEventEditor({...f.repositories,initial,eventId:f.series.id,occurrenceDate:'2027-02-01',createId:()=> 'scope-note'}));await waitFor(()=>expect(result.current.status).toBe('ready'));
 let note!:ReturnType<typeof attachInlineSession>;await act(async()=>{note=attachInlineSession(result.current);await result.current.save();});
 expect(result.current.scopeRequest).not.toBeNull();expect(note.transport.release).not.toHaveBeenCalled();
 await act(async()=>result.current.cancelScope());expect(note.transport.release).toHaveBeenCalledWith(1);
});
it('メモ側の再試行で本文要求中の場合は予定保存を重ねない',async()=>{
 const repositories=createRepositories();const {result}=await renderHook(()=>useEventEditor({...repositories,initial,createId:()=> 'note-retry'}));await waitFor(()=>expect(result.current.status).toBe('ready'));await act(async()=>result.current.setTitle('再試行'));
 let f!:ReturnType<typeof attachInlineSession>;let pending!:Promise<unknown>;
 await act(async()=>{f=attachInlineSession(result.current);f.transport.request.mockImplementation(()=>{});pending=f.session.capture();});
 const busy=result.current.isBusy;let saved!:Promise<boolean>;await act(async()=>{saved=result.current.save();f.session.receive({sessionId:f.sessionId,requestId:1,revision:1,document:eventNoteFromPlainText('最新')});await pending;expect(await saved).toBe(false);f.session.release();});
 expect(busy).toBe(true);expect(repositories.events.create).not.toHaveBeenCalled();
});
