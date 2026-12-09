import { and, eq, isNull } from 'drizzle-orm';
import { branchHoliday } from '@oto/db';
import {
  addDaysToIsoDate,
  eventCalendarRangeProblem,
  eventListedOn,
  getRateModeForDate,
  otoEventStatusOf,
  partyBookingLabelOf,
  type EventCalendarAnswer,
  type EventCalendarItem,
  type OtoEventType,
} from '@oto/shared';
import { errors } from '../lib/errors';
import { listBranchEvents, listEventPackagesForMoney, type SeamEvent } from './otoapp-events';
import { branchClockOf, seamRead } from './parties';
import { overlayPartyEdits, partyLedgersOf } from './party-tab';
import type { Exec } from './tx';

/**
 * SCRUM-1200 — THE CALENDAR READ: the branch's events between two dates, one
 * row per day each is listed on, with only what a calendar cell and a day's
 * list need (time, package, kids and adults, the booking label and number).
 *
 * The same source as the day's list (`eventsForDay`): the OTO App's events
 * through the read-only repository, the `eventListedOn` rule (a camp on every
 * day of its range, minus its cancelled days), archived events left out, a
 * party as the till last edited it (`overlayPartyEdits`, so a deposit taken at
 * the POS reads "Confirmed" here as it does on the day's list). Cancelled rows
 * are returned; the screens decide. No family's name, phone number or note.
 */

/** The package's name from the plan the OTO App publishes, read tolerantly; null when it has none. */
function packageNameOf(pkg: unknown): string | null {
  if (!pkg || typeof pkg !== 'object' || Array.isArray(pkg)) return null;
  const name = (pkg as Record<string, unknown>).name;
  return typeof name === 'string' && name.trim() ? name.trim() : null;
}

/** Every date from `from` to `to`, both counted. */
function datesOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDaysToIsoDate(d, 1)) out.push(d);
  return out;
}

const hhmm = (t: string | null): string | null => (t ? t.slice(0, 5) : null);

export async function eventsCalendar(
  db: Exec,
  q: { operatorId: string; branchId: string; from: string; to: string; type?: OtoEventType },
): Promise<EventCalendarAnswer> {
  const problem = eventCalendarRangeProblem(q.from, q.to);
  if (problem) throw errors.badRequest(problem);
  const clock = await branchClockOf(db, q.operatorId, q.branchId);
  const holidays = await db
    .select({ name: branchHoliday.name, startsOn: branchHoliday.startsOn, endsOn: branchHoliday.endsOn })
    .from(branchHoliday)
    .where(and(eq(branchHoliday.branchId, clock.id), isNull(branchHoliday.archivedAt)));
  const dates = datesOf(q.from, q.to);
  const days = dates.map((date) => ({ date, rateMode: getRateModeForDate(date, holidays).mode }));
  return seamRead(async () => {
    const listed = (await listBranchEvents(db, { branchId: clock.id, from: q.from, to: q.to })).filter(
      (e) => !e.archived && (q.type === undefined || e.type === q.type),
    );
    const partyIds = listed.filter((e) => e.type === 'party').map((e) => e.id);
    const tabs = await partyLedgersOf(db, { branchId: clock.id, eventIds: partyIds });
    // The package names, in one read for all the parties; a plan that cannot be read names none.
    const plans = await listEventPackagesForMoney(db, { branchId: clock.id, eventIds: partyIds }).catch(() => null);
    const events: EventCalendarItem[] = [];
    for (const seamEvent of listed) {
      const tab = seamEvent.type === 'party' ? (tabs.get(seamEvent.id) ?? null) : null;
      const e: SeamEvent = tab ? overlayPartyEdits(seamEvent, tab.edits) : seamEvent;
      const label = e.type === 'party'
        ? partyBookingLabelOf({ appEventType: e.appEventType, appStatus: e.status, depositSatang: e.depositSatang ?? null })
        : null;
      const packageName = e.type === 'party' ? packageNameOf(plans?.rows.get(e.id.toLowerCase())?.package) : null;
      for (const date of dates) {
        if (!eventListedOn(e, date)) continue;
        events.push({
          id: e.id,
          date,
          type: e.type,
          appEventType: e.appEventType,
          status: otoEventStatusOf(e.status),
          title: e.title,
          startTime: hhmm(e.startTime) ?? '',
          endTime: hhmm(e.endTime),
          packageName,
          kids: e.expectedKids,
          adults: e.expectedAdults,
          label,
          bookingNumber: e.type === 'party' ? (e.bookingNumber ?? null) : null,
        });
      }
    }
    events.sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title));
    return { branchId: clock.id, from: q.from, to: q.to, days, events };
  });
}
