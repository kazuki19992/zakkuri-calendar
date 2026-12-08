import { CALENDAR_COLOR_IDS } from '../calendar-color';
import { parseEventColorId } from '../event-color';

describe('予定色ID', () => {
  it('以前の予定色IDを読み込める', () => {
    expect(parseEventColorId('blue')).toEqual({ ok: true, value: 'blue' });
    expect(parseEventColorId('removed-color')).toEqual({
      ok: false,
      error: { field: 'colorId', message: 'unknown event color id' },
    });
  });

  it.each(CALENDAR_COLOR_IDS)('共通プリセットのID %s を保存できる', (id) => {
    expect(parseEventColorId(id)).toEqual({ ok: true, value: id });
  });
});
