export const CHANGED_CHANNEL = 'snoozes-changed';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MORNING = 9;

export type PresetId = '3h' | 'tomorrow' | 'in-3-days' | 'next-week';

export interface Preset {
  id: PresetId;
  label: string;
  until: number;
}

function at(base: Date, dayOffset: number, hour: number): number {
  const date = new Date(base);
  date.setDate(date.getDate() + dayOffset);
  date.setHours(hour, 0, 0, 0);
  return date.getTime();
}

function time(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function weekday(ms: number): string {
  return new Date(ms).toLocaleDateString([], { weekday: 'short' });
}

/** The snooze choices for the moment `now`, in the local time zone of the caller. */
export function presets(now: number): Preset[] {
  const today = new Date(now);
  const tomorrow = at(today, 1, MORNING);
  const inThreeDays = at(today, 3, MORNING);
  const monday = at(today, ((8 - today.getDay()) % 7) || 7, MORNING);
  return [
    { id: '3h', label: 'In 3 hours', until: now + 3 * HOUR },
    { id: 'tomorrow', label: `Tomorrow, ${time(tomorrow)}`, until: tomorrow },
    { id: 'in-3-days', label: `In 3 days, ${weekday(inThreeDays)} ${time(inThreeDays)}`, until: inThreeDays },
    { id: 'next-week', label: `Next week, ${weekday(monday)} ${time(monday)}`, until: monday },
  ];
}

export function presetUntil(id: string, now: number): number | null {
  return presets(now).find(preset => preset.id === id)?.until ?? null;
}

/** A short wake time, such as "6:00 PM", "tomorrow 9:00 AM", "Mon 9:00 AM" or "Nov 20, 9:00 AM". */
export function formatUntil(until: number, now: number): string {
  const startOfToday = at(new Date(now), 0, 0);
  const days = Math.floor((until - startOfToday) / DAY);
  if (days <= 0) return time(until);
  if (days === 1) return `tomorrow ${time(until)}`;
  if (days < 7) return `${weekday(until)} ${time(until)}`;
  const date = new Date(until).toLocaleDateString([], { month: 'short', day: 'numeric' });
  return `${date}, ${time(until)}`;
}

const UNIT_MS: Record<string, number> = { m: 60 * 1000, h: HOUR, d: DAY, w: 7 * DAY };

/**
 * Parses the wake time that the CLI accepts: a duration such as `45m`, `2h`,
 * `1d` or `1w`, a preset id, or an ISO date. Returns null for a time that is
 * not in the future.
 */
export function parseUntil(text: string, now: number): number | null {
  const duration = /^(\d+)([mhdw])$/.exec(text.trim());
  const until = duration
    ? now + Number(duration[1]) * UNIT_MS[duration[2]!]!
    : presetUntil(text, now) ?? Date.parse(text);
  return Number.isFinite(until) && until > now ? until : null;
}
