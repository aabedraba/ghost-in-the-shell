export const CHANGED_CHANNEL = 'snoozes-changed';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const MORNING = 9;
const EVENING = 18;

export type PresetId = '1h' | '3h' | 'evening' | 'tomorrow' | 'weekend' | 'next-week';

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
  const day = today.getDay();
  const list: Preset[] = [
    { id: '1h', label: 'In 1 hour', until: now + HOUR },
    { id: '3h', label: 'In 3 hours', until: now + 3 * HOUR },
  ];
  const evening = at(today, 0, EVENING);
  // An evening that starts in less than one hour is no better than "In 1 hour".
  if (evening - now > HOUR) list.push({ id: 'evening', label: `This evening, ${time(evening)}`, until: evening });
  const tomorrow = at(today, 1, MORNING);
  list.push({ id: 'tomorrow', label: `Tomorrow, ${time(tomorrow)}`, until: tomorrow });
  // On Friday, Saturday and Sunday the weekend is now or tomorrow, so it adds nothing.
  if (day >= 1 && day <= 4) {
    const saturday = at(today, 6 - day, MORNING);
    list.push({ id: 'weekend', label: `This weekend, ${weekday(saturday)} ${time(saturday)}`, until: saturday });
  }
  const monday = at(today, ((8 - day) % 7) || 7, MORNING);
  list.push({ id: 'next-week', label: `Next week, ${weekday(monday)} ${time(monday)}`, until: monday });
  return list;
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
