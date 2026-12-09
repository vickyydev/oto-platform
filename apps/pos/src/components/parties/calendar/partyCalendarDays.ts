import { PARTY_BOOKING_LABEL_WORDS, addDaysToIsoDate, type EventCalendarItem } from '@oto/shared';

/**
 * SCRUM-1200 — THE 30-DAY CALENDAR'S ARITHMETIC: which days it shows, in
 * week rows from Monday, and the one short line each party gets in a day's
 * cell. Calendar dates only: no clock and no timezone (the branch's today is
 * the caller's, `eventsToday`). No React here, so the unit runner reads it.
 */

export const CALENDAR_DAYS = 30;

/** 0 for Monday … 6 for Sunday. */
export function weekdayIndexOf(iso: string): number {
  const day = new Date(`${iso}T00:00:00Z`).getUTCDay();
  return (day + 6) % 7;
}

/**
 * The calendar for the 30 days from `start`: the window itself (`first` to
 * `last`) and the grid around it, from the Monday on or before `first` to the
 * Sunday on or after `last` (at most 42 days, what one calendar read covers).
 */
export function calendarGridOf(start: string, days = CALENDAR_DAYS): {
  first: string;
  last: string;
  from: string;
  to: string;
  weeks: string[][];
} {
  const first = start;
  const last = addDaysToIsoDate(start, days - 1);
  const from = addDaysToIsoDate(first, -weekdayIndexOf(first));
  const to = addDaysToIsoDate(last, 6 - weekdayIndexOf(last));
  const weeks: string[][] = [];
  for (let d = from; d <= to; d = addDaysToIsoDate(d, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDaysToIsoDate(d, i)));
  }
  return { first, last, from, to, weeks };
}

/** The calendar's rows by day, in the order they came (date, then start time); cancelled ones left out unless asked. */
export function itemsByDate(items: readonly EventCalendarItem[], keepCancelled = false): Map<string, EventCalendarItem[]> {
  const out = new Map<string, EventCalendarItem[]>();
  for (const item of items) {
    if (!keepCancelled && item.status === 'cancelled') continue;
    out.set(item.date, [...(out.get(item.date) ?? []), item]);
  }
  return out;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "12 kids · 10 adults", or what is known of it. */
export function guestsLineOf(item: Pick<EventCalendarItem, 'kids' | 'adults'>): string | null {
  const parts = [
    item.kids !== null ? plural(item.kids, 'kid', 'kids') : null,
    item.adults !== null ? plural(item.adults, 'adult', 'adults') : null,
  ].filter((p): p is string => p !== null);
  return parts.length ? parts.join(' · ') : null;
}

/** A party in one short line for a day's cell: start time, package, kids and adults, the label. */
export function calendarLineOf(item: EventCalendarItem): string {
  return [
    item.startTime,
    item.packageName ?? item.title,
    item.kids !== null || item.adults !== null ? `${item.kids ?? 0}k ${item.adults ?? 0}a` : null,
    item.label ? PARTY_BOOKING_LABEL_WORDS[item.label] : null,
  ]
    .filter((p): p is string => !!p)
    .join(' · ');
}

/** "Tue 15 Dec", for a cell's heading and a day's list. */
export function dayHeadingOf(iso: string, long = false): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', {
    timeZone: 'UTC',
    weekday: long ? 'long' : 'short',
    day: 'numeric',
    month: 'short',
    ...(long ? { year: 'numeric' } : {}),
  });
}
