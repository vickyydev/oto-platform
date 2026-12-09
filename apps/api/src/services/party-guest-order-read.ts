import { and, asc, eq, inArray } from 'drizzle-orm';
import { band, eventCheckin, partyGuestSale, partySettlement, sale } from '@oto/db';
import {
  PARTY_BAND_REFUSALS,
  bandShortCode,
  eventListedOn,
  otoEventStatusOf,
  type PartyBandRefusalCode,
  type PartyGuestOrderView,
} from '@oto/shared';
import { errors } from '../lib/errors';
import type { SeamEvent } from './otoapp-events';
import type { Exec } from './tx';

/**
 * SCRUM-1200 (wave 2) — THE READS BEHIND A PARTY'S GUEST ORDERS, kept apart
 * from the writes (`party-guest-orders.ts`) so the party tab's read
 * (`party-tab.ts`) can use them without importing the party services.
 */

type BandRow = Pick<typeof band.$inferSelect, 'kind' | 'code'>;
type CheckinNames = { childName: string | null; parentName: string | null } | null;

/** A party wristband in words: who wears it and its printed short code. */
export function partyBandLabelOf(row: BandRow, names: CheckinNames): string {
  const wearer =
    row.kind === 'kid'
      ? names?.childName?.trim() || 'Child'
      : names?.parentName?.trim() || (names?.childName?.trim() ? `Adult with ${names.childName.trim()}` : 'Adult');
  return `${wearer} · ${bandShortCode(row.code)}`;
}

/** A sale's state as the party page words it. */
export function guestOrderStateOf(status: string): PartyGuestOrderView['state'] {
  if (status === 'finalised' || status === 'paid') return 'paid';
  if (status === 'voided') return 'voided';
  if (status === 'refunded') return 'refunded';
  return 'open';
}

/** The guests' own orders of some parties, oldest first, in one read for all of them. */
export async function guestOrdersOf(
  db: Exec,
  q: { branchId: string; eventIds: readonly string[] },
): Promise<Map<string, PartyGuestOrderView[]>> {
  const out = new Map<string, PartyGuestOrderView[]>();
  if (q.eventIds.length === 0) return out;
  const rows = await db
    .select({
      link: partyGuestSale,
      saleStatus: sale.status,
      receiptNumber: sale.receiptNumber,
      grossSatang: sale.grossSatang,
      bandKind: band.kind,
      bandCode: band.code,
      childName: eventCheckin.childName,
      parentName: eventCheckin.parentName,
    })
    .from(partyGuestSale)
    .innerJoin(sale, eq(sale.id, partyGuestSale.saleId))
    .innerJoin(band, eq(band.id, partyGuestSale.bandId))
    .leftJoin(eventCheckin, eq(eventCheckin.id, band.eventCheckinId))
    .where(and(eq(partyGuestSale.branchId, q.branchId), inArray(partyGuestSale.otoappEventId, [...q.eventIds])))
    .orderBy(asc(partyGuestSale.createdAt), asc(partyGuestSale.id));
  for (const r of rows) {
    const list = out.get(r.link.otoappEventId) ?? [];
    list.push({
      id: r.link.id,
      saleId: r.link.saleId,
      receiptNumber: r.receiptNumber,
      state: guestOrderStateOf(r.saleStatus),
      totalSatang: r.grossSatang,
      bandId: r.link.bandId,
      bandLabel: partyBandLabelOf({ kind: r.bandKind, code: r.bandCode }, r.childName === null && r.parentName === null ? null : { childName: r.childName, parentName: r.parentName }),
      orderedAt: r.link.createdAt.toISOString(),
    });
    out.set(r.link.otoappEventId, list);
  }
  return out;
}

/** The sum of the guests' own orders that count: paid ones, never voided or refunded ones. */
export function guestOrdersPaidSatang(orders: readonly PartyGuestOrderView[]): number {
  return orders.filter((o) => o.state === 'paid').reduce((sum, o) => sum + o.totalSatang, 0);
}

/** A party wristband, however it was issued, and the event it belongs to. */
export interface PartyBandRow {
  band: typeof band.$inferSelect;
  /** The OTO App's event the band belongs to (a party's, for a settlement's band). */
  eventId: string;
  /** The check-in that issued it, for the wearer's names and allergy; null on a settlement's band. */
  checkin: Pick<typeof eventCheckin.$inferSelect, 'childName' | 'parentName' | 'allergy'> | null;
  /** Whether it can still order: active, and its check-in (if any) neither undone nor checked out. */
  active: boolean;
}

/**
 * SCRUM-1200 — THE ONE ANSWER TO "WHICH PARTY IS THIS WRISTBAND'S", used by
 * the band look-up, the charge, the guest-order link and the kitchen ticket.
 *
 * A party band is either a band of one of the event's check-ins
 * (`pos.band.event_checkin_id`: issued as guests arrive, or to named roster
 * guests) or a band of the sale that settled the party (`pos.band.sale_id` →
 * `pos.party_settlement`: printed when the party is settled). A settlement's
 * band whose sale was voided or refunded, or whose settlement a later one
 * replaced, is no party's. Null: no event band at this branch.
 */
export async function partyBandRowOf(db: Exec, operatorId: string, branchId: string, bandId: string): Promise<PartyBandRow | null> {
  const [held] = await db
    .select({ band, checkin: eventCheckin })
    .from(band)
    .leftJoin(eventCheckin, eq(eventCheckin.id, band.eventCheckinId))
    .where(and(eq(band.id, bandId), eq(band.operatorId, operatorId)))
    .limit(1);
  if (!held) return null;
  if (held.band.eventCheckinId) {
    const c = held.checkin;
    if (!c || c.branchId !== branchId) return null;
    return {
      band: held.band,
      eventId: c.otoappEventId,
      checkin: c,
      active: held.band.status === 'active' && !c.undoneAt && !c.checkedOutAt,
    };
  }
  if (!held.band.saleId) return null;
  const [settled] = await db
    .select({ eventId: partySettlement.otoappEventId, releasedAt: partySettlement.releasedAt, saleStatus: sale.status })
    .from(partySettlement)
    .innerJoin(sale, eq(sale.id, partySettlement.saleId))
    .where(
      and(
        eq(partySettlement.saleId, held.band.saleId),
        eq(partySettlement.operatorId, operatorId),
        eq(partySettlement.branchId, branchId),
      ),
    )
    .limit(1);
  if (!settled || settled.releasedAt || settled.saleStatus === 'voided' || settled.saleStatus === 'refunded') return null;
  return { band: held.band, eventId: settled.eventId, checkin: null, active: held.band.status === 'active' };
}

/**
 * SCRUM-1200 — whether a party's band may order on the party now: only on the
 * party's own business day, and only while the party is neither cancelled nor
 * completed. A band kept from a past party, or worn the day after, is an
 * ordinary band at the food counter; nothing goes on that party's bill.
 */
export function partyBandDayRefusal(
  event: Pick<SeamEvent, 'status' | 'type' | 'startDate' | 'endDate'>,
  today: string,
): Exclude<PartyBandRefusalCode, 'BAND_NOT_ACTIVE'> | null {
  const status = otoEventStatusOf(event.status);
  if (status === 'cancelled') return 'PARTY_CANCELLED';
  if (status === 'completed') return 'PARTY_COMPLETED';
  if (!eventListedOn(event, today)) return 'PARTY_NOT_TODAY';
  return null;
}

/**
 * A band named on a charge or a guest order: one of THIS party's wristbands,
 * still active, on the party's own day while it is neither cancelled nor
 * completed (`partyBandDayRefusal`). Refused in plain words otherwise, so
 * nothing is recorded against the wrong party.
 */
export async function partyBandOf(
  db: Exec,
  q: {
    operatorId: string;
    branchId: string;
    eventId: string;
    bandId: string;
    /** The party as read for this write, and the branch's business date now. */
    day: { event: Pick<SeamEvent, 'status' | 'type' | 'startDate' | 'endDate'>; today: string };
  },
): Promise<typeof band.$inferSelect> {
  const row = await partyBandRowOf(db, q.operatorId, q.branchId, q.bandId);
  if (!row || row.eventId.toLowerCase() !== q.eventId.toLowerCase()) {
    throw errors.conflict('PARTY_BAND_NOT_OF_PARTY', 'That wristband is not one of this party\'s wristbands.', {
      bandId: q.bandId,
    });
  }
  if (!row.active) throw errors.conflict('BAND_NOT_ACTIVE', PARTY_BAND_REFUSALS.BAND_NOT_ACTIVE, { bandId: q.bandId });
  const refusal = partyBandDayRefusal(q.day.event, q.day.today);
  if (refusal) {
    throw errors.conflict(refusal, PARTY_BAND_REFUSALS[refusal], {
      bandId: q.bandId,
      partyDate: q.day.event.startDate,
      today: q.day.today,
    });
  }
  return row.band;
}

