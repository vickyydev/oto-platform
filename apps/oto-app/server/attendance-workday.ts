import type { TimeEvent } from "@shared/schema";
import { getLocalDateString, getMidnightInTimezone } from "./timezone-utils";

export function nextMidnight(date: string, timezone: string): Date {
  const next = new Date(date + "T12:00:00Z");
  next.setUTCDate(next.getUTCDate() + 1);
  return getMidnightInTimezone(next.toISOString().slice(0, 10), timezone);
}

export const AUTO_CLOCK_OUT_NOTE = "[Auto-clocked out at midnight \u2014 missing clock-out]";

export function attendanceDay(event: Pick<TimeEvent, "eventTime" | "eventType" | "notes">, timezone: string): string {
  const time = new Date(event.eventTime);
  // This generated OUT closes the prior workday. A real punch at 00:00 still
  // belongs to the new day. Retain the actual timestamp on the session.
  if (event.eventType === "OUT" && event.notes === AUTO_CLOCK_OUT_NOTE) time.setTime(time.getTime() - 1);
  return getLocalDateString(time, timezone);
}

