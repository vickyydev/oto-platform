/**
 * A BEO's clock times (SCRUM-1027), on their own so every part of the BEO that reads a time reads
 * it the same way: the timeline (shared/beoTimeline.ts, which re-exports these) and a dish's own
 * serving time (shared/beoServingTimes.ts). Times are the park's clock as stored: no time zone is
 * applied.
 */

const DAY = 24 * 60;

/** A minute of the day as HH:MM, wrapped onto the clock as the stored offsets always were. */
export function clockAtMinute(minute: number): string {
  const m = ((minute % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/**
 * One clock time as a chat (or the model reading it) writes it: the hour, its minutes and a
 * 12-hour mark; then, for a range, the same again. Words before it ("from", "at", "с", "в",
 * "เวลา", "ตั้งแต่") and a unit after a time ("น.", "นาฬิกา", "h", "hrs", "ч") are allowed.
 */
const CHAT_TIME = String.raw`(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?\s?m\.?|p\.?\s?m\.?)?(?:\s*(?:น\.?|นาฬิกา|hrs?|h|ч\.?)(?![\p{L}]))?`;
const CHAT_CLOCK = new RegExp(
  String.raw`^\s*(?:(?:from|at|с|в)\s+|(?:เวลา|ตั้งแต่)\s*)?${CHAT_TIME}(?:\s*(?:-|–|—|~|to|till|until|до|ถึง)\s*${CHAT_TIME})?\s*$`,
  "iu",
);

/** One part of `CHAT_CLOCK` as HH:MM, or null when it is no time of the clock. */
function chatTimeOf(hours: string | undefined, minutes: string | undefined, meridiem: string | null, twelveHour: boolean): string | null {
  if (hours === undefined) return null;
  const h = Number(hours);
  const min = minutes === undefined ? 0 : Number(minutes);
  if (min > 59) return null;
  if (meridiem) {
    if (!twelveHour || h < 1 || h > 12) return null;
    const pm = meridiem.toLowerCase().startsWith("p");
    return clockAtMinute(((h % 12) + (pm ? 12 : 0)) * 60 + min);
  }
  // With no 12-hour mark, a time names its minutes: a bare "15" is no time.
  if (minutes === undefined || h > 23) return null;
  return clockAtMinute(h * 60 + min);
}

/**
 * SCRUM-1099 (BEO redesign story G; BUILD_PLAN 2.5, D29): a time as a chat, or the model reading
 * it, writes it, read as the BEO's HH:MM: "15:30", "9.30", "14.00 น.", and the start of a range
 * ("15:30-17:00", "15:00 to 17:00", "с 15:30 до 16:15"), its end given apart as `until`. A 12-hour
 * time ("3.30 pm", "3 pm", "3-5 pm") only when `twelveHour` is asked. Null for anything else
 * ("after lunch", "25:00", a bare "15"): never a guess.
 */
export function chatClockOf(value: unknown, options: { twelveHour?: boolean } = {}): { time: string; until: string | null } | null {
  if (typeof value !== "string") return null;
  const m = CHAT_CLOCK.exec(value.normalize("NFC"));
  if (!m) return null;
  const twelveHour = options.twelveHour === true;
  const endMark = m[6] ?? null;
  // "3-5 pm": the range's 12-hour mark is the start's too.
  const time = chatTimeOf(m[1], m[2], m[3] ?? (m[4] !== undefined ? endMark : null), twelveHour);
  if (time === null) return null;
  const until = m[4] !== undefined ? chatTimeOf(m[4], m[5], endMark ?? m[3] ?? null, twelveHour) : null;
  return { time, until };
}

/**
 * SCRUM-1127: every clock time a longer text writes ("Drinks at 14:30, the show 15:00-16:00",
 * "เป่าเค้ก 16.30 น.", "drinks at 3.30 pm"), each as HH:MM with where it stands in the text (read as
 * NFC): the forms `chatClockOf` reads, a range's start and end each a time of its own, a 12-hour
 * time unless `twelveHour` is false. A date ("12.12.2026"), an amount ("3.000") and a bare number
 * ("15 kids") are no time.
 */
const CHAT_TIME_IN = new RegExp(String.raw`(?<![\p{N}.:])${CHAT_TIME}(?![\p{N}\p{L}]|[.:]\p{N})`, "giu");
export function chatClocksIn(text: unknown, options: { twelveHour?: boolean } = {}): Array<{ time: string; start: number; end: number }> {
  if (typeof text !== "string" || !text) return [];
  const twelveHour = options.twelveHour !== false;
  const out: Array<{ time: string; start: number; end: number }> = [];
  for (const m of text.normalize("NFC").matchAll(CHAT_TIME_IN)) {
    const time = chatTimeOf(m[1], m[2], m[3] ?? null, twelveHour);
    if (time !== null) out.push({ time, start: m.index ?? 0, end: (m.index ?? 0) + m[0].trimEnd().length });
  }
  return out;
}

/** A stored clock time ("9:30", "09:30", "14:00:00") as HH:MM and its minute of the day; null when it is none. */
export function beoClockOf(value: unknown): { time: string; minute: number } | null {
  if (typeof value !== "string") return null;
  const m = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return { time: clockAtMinute(h * 60 + min), minute: h * 60 + min };
}

/** A real calendar day, YYYY-MM-DD. */
export function isCalendarDay(day: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}
