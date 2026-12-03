import { clockText, typedClockOf } from "./eventWindowModel";

/**
 * SCRUM-1136: what the record's time field (TimeField.tsx) marks, offers and gives, pure.
 *
 * The picker is always 24-hour: its hours and minutes are two digits made here, never the device's
 * own time words (a computer set to a 12-hour language still reads 00 to 23). A choice gives the time
 * exactly as typing it would ("16:05"), so every window reads it with its own rules.
 */

/** The picker's hours: always 24-hour, 00 to 23. */
export const PICKER_HOURS: readonly number[] = Array.from({ length: 24 }, (_, h) => h);
/** The picker's minutes: 5-minute steps, 00 to 55. */
export const PICKER_MINUTES: readonly number[] = Array.from({ length: 12 }, (_, i) => i * 5);
/** "07", "14": the picker's words for an hour or a minute. */
export const twoDigits = (n: number): string => String(n).padStart(2, "0");
/** The time a choice in the picker gives, as typing it would: "16:05". */
export const clockOfPick = (hour: number, minute: number): string => `${twoDigits(hour)}:${twoDigits(minute)}`;
/** The hour an empty box opens at when its window knows no hour (the party's start is the usual one). */
export const PICKER_NOON = 12;

/** Where the picker starts for a box's value. */
export interface PickerStart {
  /** The value as a time of day ("14:47" stays "14:47"), or null when the box holds no time. */
  clock: string | null;
  /** The hour marked as the value, or null. */
  hour: number | null;
  /** The minute marked as the value: only a 5-minute step (14:47 marks none). */
  minute: number | null;
  /** The hour the panel opens on: the value's, else the opening hour (the party's start, else 12). */
  openHour: number;
  /** The minute the keyboard starts on: the value's, down to its 5-minute step, else 00. */
  openMinute: number;
}

/**
 * What the picker marks and opens on for what the box holds (typed or stored, read as the windows read
 * it: "1447" is 14:47). `opensAt` is the hour an empty box opens at: a stored "14:00:00" reads 14.
 */
export function pickerStartOf(value: string, opensAt?: string | null): PickerStart {
  const clock = typedClockOf(value);
  if (clock) {
    const h = Number(clock.slice(0, 2));
    const m = Number(clock.slice(3, 5));
    return { clock, hour: h, minute: m % 5 === 0 ? m : null, openHour: h, openMinute: m - (m % 5) };
  }
  const at = typedClockOf(clockText(opensAt ?? ""));
  return { clock: null, hour: null, minute: null, openHour: at ? Number(at.slice(0, 2)) : PICKER_NOON, openMinute: 0 };
}

/** Where a column scrolls to show an item: centred as the panel opens, just into view as the keyboard moves. */
export function scrollTopFor(item: { top: number; height: number }, list: { scrollTop: number; height: number }, centre: boolean): number {
  if (centre) return Math.max(0, Math.round(item.top - (list.height - item.height) / 2));
  if (item.top < list.scrollTop) return item.top;
  if (item.top + item.height > list.scrollTop + list.height) return item.top + item.height - list.height;
  return list.scrollTop;
}

/** Leaving the box when its window has no rule of its own: a typed time is written as HH:MM ("1445" → "14:45"). */
export const tidyOnLeave = (onChange: (text: string) => void) => (text: string): void => {
  const clock = typedClockOf(text);
  if (clock && clock !== text) onChange(clock);
};
