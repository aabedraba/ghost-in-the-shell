import { describe, expect, it } from 'vitest';
import { parseUntil, presets } from './logic';

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

describe('presets', () => {
  it.each([
    ['Tuesday morning', local(2026, 11, 3, 10), ['1h', '3h', 'evening', 'tomorrow', 'weekend', 'next-week']],
    ['Tuesday after 17:00', local(2026, 11, 3, 17, 30), ['1h', '3h', 'tomorrow', 'weekend', 'next-week']],
    ['Friday', local(2026, 11, 6, 10), ['1h', '3h', 'evening', 'tomorrow', 'next-week']],
  ])('offers the right choices on %s', (_, now, ids) => {
    expect(presets(now).map(preset => preset.id)).toEqual(ids);
  });

  it.each([
    ['tomorrow', local(2026, 11, 4, 9)],
    ['weekend', local(2026, 11, 7, 9)],
    ['next-week', local(2026, 11, 9, 9)],
  ])('puts %s at 09:00 on the right day', (id, until) => {
    expect(presets(local(2026, 11, 3, 10)).find(preset => preset.id === id)?.until).toBe(until);
  });

  it('puts next week on the Monday after a Sunday, not the same Sunday', () => {
    expect(presets(local(2026, 11, 8, 10)).find(preset => preset.id === 'next-week')?.until).toBe(local(2026, 11, 9, 9));
  });
});

describe('parseUntil', () => {
  const now = local(2026, 11, 3, 10);
  it.each([
    ['45m', now + 45 * 60_000],
    ['2h', now + 2 * 3_600_000],
    ['1w', now + 7 * 86_400_000],
    ['tomorrow', local(2026, 11, 4, 9)],
    ['2026-11-20T09:00:00Z', Date.parse('2026-11-20T09:00:00Z')],
    ['0h', null],
    ['2020-01-01', null],
    ['soon', null],
  ])('parses %s', (text, until) => {
    expect(parseUntil(text, now)).toBe(until);
  });
});
