import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { band, branch, checkin, eventCheckin, partySettlement, sale, saleExtensionBand, saleLine, ticketPackage } from '@oto/db';
import {
  bandValidUntil,
  businessDate,
  businessDayEndsAt,
  isPartyTicketLine,
  parseDayStart,
  readGuestLanguage,
  type BandGateDetails,
} from '@oto/shared';
import type { Exec } from './tx';
import { firstBandEntries } from './band-entry-times';
import { packageGateAccess } from './bands';
import { isGroupCampaignLine } from './campaigns';
import { exitPassesOf } from './band-exit-pass';
import { refundedLineIdsOf } from './checkin-paid-at-till';

type BandRow = typeof band.$inferSelect;

/**
 * SCRUM-68 — the `bands` scope's rows with what the gate shows and checks:
 * the ticket's name, the stay label, and `validUntil`, computed with
 * the band print's own rule (`bandValidUntil` in `@oto/shared`): the first credited
 * entrance, plus the line's stay hours, plus the
 * extra play applied to THAT band and not taken back (SCRUM-861, as
 * `sale-printing.ts` reads it for the paper).
 *
 * Computed on every read, so an Add time on the till reaches the box on its
 * next pull of the scope. Fields are added beside the band row, never in
 * place of one: an older box ignores them.
 *
 * SCRUM-1077 — and the language the guest chose at the till for the band's
 * sale (`pos.sale.guest_language`), null when nobody chose, so the gate shows
 * that guest's messages in it. Wording only: the gate's decision never reads it.
 *
 * SCRUM-1205 — and a staff "Allow exit" pass that is still valid and not yet
 * followed by an exit (`exitPassesOf`), as `exitPassFrom` / `exitPassUntil`.
 * Only on a band that holds one: every other row is exactly as before.
 *
 * `childEntryAllowed` (a kids band may open the ENTRANCE by itself; the box
 * never lets one open the exit) is given to an active kids band that is:
 *   - a kids line of a finalised ticket sale with gate access, at the band's
 *     branch, whose stay is not out or cancelled; or
 *   - SCRUM-1200 — a kids line of a birthday party's settlement sale
 *     (`pos.party_settlement`), at the band's branch, while that sale is open
 *     or finalised (a party pays its balance at the end), on the same stay
 *     test. The party's adult bands open the gate on the party's admission
 *     line (`planBands`: `owesPartyBands`), and so do its kids; or
 *   - SCRUM-1200 — a band of a party's event check-in (an arrival, or a named
 *     guest of the roster) at the band's branch, not checked out or taken
 *     back, until the end of the party's day: the end the party's adult bands
 *     carry as `validUntil` (`partyBandDays`).
 */
export async function withBandGateDetails(
  db: Exec,
  rows: readonly BandRow[],
  now: Date = new Date(),
): Promise<Array<BandRow & BandGateDetails>> {
  if (rows.length === 0) return [];
  const facts = await childEntryFactsOf(db, rows);
  const { lines, sales } = facts;
  const extra = await db
    .select({ bandId: saleExtensionBand.bandId, minutes: saleExtensionBand.minutesAdded })
    .from(saleExtensionBand)
    .where(
      and(
        inArray(
          saleExtensionBand.bandId,
          rows.map((r) => r.id),
        ),
        isNotNull(saleExtensionBand.appliedAt),
        isNull(saleExtensionBand.revokedAt),
      ),
    );
  const lineOf = new Map(lines.map((l) => [l.id, l]));
  const entries = await firstBandEntries(db, rows.map(row => row.id));
  const passes = await exitPassesOf(db, rows.map(row => row.id));
  const languageOf = new Map(sales.map((s) => [s.id, readGuestLanguage(s.guestLanguage)]));
  const extraOf = new Map<string, number>();
  for (const e of extra) extraOf.set(e.bandId, (extraOf.get(e.bandId) ?? 0) + e.minutes);

  return rows.map((r) => {
    const line = r.saleLineId ? lineOf.get(r.saleLineId) : undefined;
    const partyDay = facts.partyDays.get(r.id);
    const start = r.saleId && line?.saleId === r.saleId ? entries.get(r.id) : undefined;
    // SCRUM-1206 — a sale's band admits on its day only. Never scanned, it has
    // no end while that day lasts (the box counts the play from its own first
    // entrance when the copy sends none), and the day's end once it has
    // passed, so the box refuses it; nor does its kids band enter alone after
    // it. The count needs no copy of this: a band refused at the entrance has
    // no entrance of its own to be counted from.
    const dayEnd = saleBandDayEnd(r, facts);
    const dayOver = dayEnd && now.getTime() > dayEnd.getTime() ? dayEnd : null;
    const until = line && start ? bandValidUntil(start, line.stayHours, extraOf.get(r.id)) : (partyDay?.end ?? dayOver);
    const stayLabel =
      line?.stayDurationLabel ??
      (line?.stayHours && line.stayHours > 0 ? `${line.stayHours} hours` : null);
    return {
      ...r,
      ...(start ? { entryStartedAt: start.toISOString() } : {}),
      ...(childEntryOfRow(r, facts, now) === 'allowed' && !dayOver ? { childEntryAllowed: true } : {}),
      ticketLabel: line ? (line.packageName ?? line.label) : null,
      stayLabel,
      ...(line?.stayHours && line.stayHours > 0 ? { playMinutes: line.stayHours * 60 + (extraOf.get(r.id) ?? 0) } : {}),
      validUntil: until ? until.toISOString() : null,
      guestLanguage: r.saleId ? (languageOf.get(r.saleId) ?? null) : null,
      ...(passes.has(r.id)
        ? { exitPassFrom: passes.get(r.id)!.from.toISOString(), exitPassUntil: passes.get(r.id)!.until.toISOString() }
        : {}),
    };
  });
}

/**
 * SCRUM-1206 — WHETHER A KIDS BAND OPENS THE ENTRANCE BY ITSELF, for the
 * occupancy count: the `childEntryAllowed` rule above, read through the same
 * function the gate's rows are built with (`childEntryOfRow`), never a copy.
 *
 *   - `allowed` — the band carries `childEntryAllowed` at `now`: the child
 *     scans in on their own band;
 *   - `ended` — a kids band of a kind that opens the entrance (a kids line of
 *     a gate-access ticket sale or of a party's settlement sale, or a party's
 *     event check-in band) whose right has ended: its stay is out or
 *     cancelled, the party guest was checked out or taken back, the party's
 *     day is over, or the band is no longer active;
 *   - absent — every other band: it cannot open the entrance by itself.
 */
export type ChildEntry = 'allowed' | 'ended';

export async function childEntryOf(
  db: Exec,
  rows: readonly BandRow[],
  now: Date = new Date(),
): Promise<Map<string, ChildEntry>> {
  const out = new Map<string, ChildEntry>();
  if (rows.length === 0) return out;
  const facts = await childEntryFactsOf(db, rows);
  for (const r of rows) {
    const entry = childEntryOfRow(r, facts, now);
    if (entry) out.set(r.id, entry);
  }
  return out;
}

type ChildEntryFacts = Awaited<ReturnType<typeof childEntryFactsOf>>;

/** What the `childEntryAllowed` rule reads, loaded once for a set of bands. */
async function childEntryFactsOf(db: Exec, rows: readonly BandRow[]) {
  const lineIds = [...new Set(rows.flatMap((r) => (r.saleLineId ? [r.saleLineId] : [])))];
  const saleIds = [...new Set(rows.flatMap((r) => (r.saleId ? [r.saleId] : [])))];
  // A ticket unit's own label is its component ("Adults", "Kids"): the
  // ticket's name is its package's, and the unit's label stands in only for
  // a line sold from no package.
  const lines = lineIds.length
    ? await db
        .select({
          id: saleLine.id,
          label: saleLine.label,
          packageName: ticketPackage.name,
          packageGateAccess: ticketPackage.gateAccess,
          ticketPackageId: saleLine.ticketPackageId,
          saleId: saleLine.saleId,
          kind: saleLine.kind,
          stayHours: saleLine.stayHours,
          stayDurationLabel: saleLine.stayDurationLabel,
          payload: saleLine.payload,
        })
        .from(saleLine)
        .leftJoin(ticketPackage, eq(ticketPackage.id, saleLine.ticketPackageId))
        .where(inArray(saleLine.id, lineIds))
    : [];
  const sales = saleIds.length
    ? await db
        .select({
          id: sale.id,
          guestLanguage: sale.guestLanguage,
          status: sale.status,
          branchId: sale.branchId,
          businessDate: sale.businessDate,
          businessDayStart: sale.businessDayStart,
          timezone: sale.timezone,
        })
        .from(sale)
        .where(inArray(sale.id, saleIds))
    : [];
  const childBandIds = rows.filter(r => r.kind === 'kid' && r.saleId && r.saleLineId).map(r => r.id);
  const stays = childBandIds.length ? await db.select({ bandId: checkin.bandId, saleId: checkin.saleId,
    status: checkin.status, checkedInAt: checkin.checkedInAt }).from(checkin)
    .where(inArray(checkin.bandId, childBandIds)) : [];
  const stayByBand = new Map(stays.map(row => [row.bandId, row]));
  // SCRUM-1203 — a group ticket's kids line passes the gate on its regular
  // ticket of the same length's Gate access, as its bands were minted with.
  const groupLines = lines.filter((l) => l.packageGateAccess !== true && isGroupCampaignLine(l.payload));
  const groupAccess = groupLines.length ? await packageGateAccess(db, groupLines) : new Map<string, boolean>();
  const lineOf = new Map(
    lines.map((l) => [
      l.id,
      l.ticketPackageId && groupAccess.get(l.ticketPackageId) === true ? { ...l, packageGateAccess: true } : l,
    ]),
  );
  const paidBranch = new Map(sales.filter(s => s.status === 'finalised').map(s => [s.id, s.branchId]));
  // SCRUM-1206 — a kids line a refund paid back admits nobody, even on a band
  // minted before its refund revoked it.
  const refundedLines = await refundedLineIdsOf(db, saleIds);
  // SCRUM-1200 — a party's settlement sale admits its kids while it is open or
  // finalised: not once it is voided or fully refunded.
  const settlementSales = saleIds.length
    ? await db
        .select({ saleId: partySettlement.saleId, partyDate: partySettlement.partyDate })
        .from(partySettlement)
        .where(inArray(partySettlement.saleId, saleIds))
    : [];
  const settlementIds = new Set(settlementSales.map((s) => s.saleId));
  // SCRUM-1200 — a settlement sale's bands admit until the end of the party's own day.
  const partyDateOfSale = new Map(settlementSales.map((s) => [s.saleId, s.partyDate]));
  const partySaleBranch = new Map(
    sales
      .filter((s) => settlementIds.has(s.id) && (s.status === 'tendering' || s.status === 'paid' || s.status === 'finalised'))
      .map((s) => [s.id, s.branchId]),
  );
  const partyDays = await partyBandDays(db, rows);
  return { lines, sales, lineOf, stayByBand, paidBranch, partySaleBranch, partyDays, refundedLines, partyDateOfSale };
}

/**
 * SCRUM-1206 — THE LAST DAY A SALE'S BAND ADMITS ON: the end of its sale's
 * trading day, or of the day the band itself was issued when that is later
 * (a stay checked in on its booked day, "Print wristbands" pressed later), on
 * the day start and zone frozen on the sale. Undefined for a band of no sale.
 *
 * SCRUM-1200 — a party's settlement sale's band: the end of the PARTY's own
 * day when that is later still, so a party settled and banded before its day
 * is admitted on it. Every other sale's band is as before.
 */
function saleBandDayEnd(r: BandRow, facts: ChildEntryFacts): Date | undefined {
  const s = r.saleId ? facts.sales.find((row) => row.id === r.saleId) : undefined;
  if (!s) return undefined;
  const dayStart = parseDayStart(s.businessDayStart);
  const issued = businessDate(r.createdAt, s.timezone, dayStart);
  const partyDate = facts.partyDateOfSale.get(s.id);
  const last = [issued, s.businessDate, ...(partyDate ? [partyDate] : [])].reduce((a, b) => (b > a ? b : a));
  return businessDayEndsAt(last, s.timezone, dayStart);
}

/**
 * The `childEntryAllowed` rule for one band (see `withBandGateDetails`):
 * `allowed` when it carries it at `now`, `ended` when it is a kids band of a
 * kind that would carry it but its right has ended, null otherwise.
 */
function childEntryOfRow(r: BandRow, facts: ChildEntryFacts, now: Date): ChildEntry | null {
  if (r.kind !== 'kid') return null;
  const line = r.saleLineId ? facts.lineOf.get(r.saleLineId) : undefined;
  const stay = facts.stayByBand.get(r.id);
  const partyDay = facts.partyDays.get(r.id);
  // The band's own kids line of its own sale.
  const kidsLine = !!r.saleId && line?.saleId === r.saleId && line.kind === 'kids';
  const stayOver = stay?.status === 'out' || stay?.status === 'cancelled';
  const paidTicketKind = kidsLine && facts.paidBranch.get(r.saleId!) === r.branchId && line?.packageGateAccess === true;
  const partySaleKind = kidsLine && facts.partySaleBranch.get(r.saleId!) === r.branchId && isPartyTicketLine(line?.payload);
  const partyDayKind = !r.saleId && !!partyDay && partyDay.branchId === r.branchId;
  if (!paidTicketKind && !partySaleKind && !partyDayKind) return null;
  // Its stay not out or cancelled; a party guest not checked out or taken back, until the end of the party's day.
  // SCRUM-1206 — a sale's kids band: its line not refunded.
  const saleKidOpen = !stayOver && !facts.refundedLines.has(r.saleLineId!);
  const paidTicketKid = paidTicketKind && saleKidOpen;
  const partySaleKid = partySaleKind && saleKidOpen;
  const partyDayKid = partyDayKind && !partyDay!.left && now.getTime() <= partyDay!.end.getTime();
  return r.status === 'active' && (paidTicketKid || partySaleKid || partyDayKid) ? 'allowed' : 'ended';
}

/**
 * SCRUM-1200 (wave 2) — A PARTY BAND IS GOOD FOR THE PARTY'S WHOLE DAY, not
 * for the package's hours: guests go out and come back through the gate with
 * it. Its end is the end of the business day its check-in is for (the next
 * day's start on the branch's wall clock), so the gate refuses it after the
 * party's day (the box's `playTimeEnded`), where before it had no end time.
 * A camp's or an event's band is left as it was.
 *
 * With the end: the check-in's branch, and whether the guest has left it
 * (checked out, or the check-in taken back), for the kids band's entry.
 */
interface PartyBandDay {
  end: Date;
  branchId: string;
  left: boolean;
}

async function partyBandDays(db: Exec, rows: readonly BandRow[]): Promise<Map<string, PartyBandDay>> {
  const checkinIds = [...new Set(rows.flatMap((r) => (r.eventCheckinId && !r.saleId ? [r.eventCheckinId] : [])))];
  if (checkinIds.length === 0) return new Map();
  const days = await db
    .select({
      id: eventCheckin.id,
      date: eventCheckin.attendanceDate,
      branchId: eventCheckin.branchId,
      checkedOutAt: eventCheckin.checkedOutAt,
      undoneAt: eventCheckin.undoneAt,
      timezone: branch.timezone,
      dayStart: branch.businessDayStart,
    })
    .from(eventCheckin)
    .innerJoin(branch, eq(branch.id, eventCheckin.branchId))
    .where(and(inArray(eventCheckin.id, checkinIds), eq(eventCheckin.eventType, 'party')));
  const dayOf = new Map<string, PartyBandDay>(
    days.map((d) => [
      d.id,
      {
        end: businessDayEndsAt(d.date, d.timezone, parseDayStart(d.dayStart)),
        branchId: d.branchId,
        left: d.checkedOutAt !== null || d.undoneAt !== null,
      },
    ]),
  );
  const out = new Map<string, PartyBandDay>();
  for (const r of rows) {
    const day = r.eventCheckinId ? dayOf.get(r.eventCheckinId) : undefined;
    if (day) out.set(r.id, day);
  }
  return out;
}
