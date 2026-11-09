import { describe, expect, it } from 'vitest';
import { parseUntil, presets } from './logic';

const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

describe('presets', () => {
  it('offers the four choices in order', () => {
    expect(presets(local(2026, 11, 3, 10)).map(preset => preset.id)).toEqual(['3h', 'tomorrow', 'in-3-days', 'next-week']);
  });

  it.each([
    ['tomorrow', local(2026, 11, 4, 9)],
    ['in-3-days', local(2026, 11, 6, 9)],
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
