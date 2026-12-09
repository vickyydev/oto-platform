import { and, asc, eq, inArray } from 'drizzle-orm';
import { band, eventCheckin, partyGuestSale, sale } from '@oto/db';
import { PARTY_BAND_REFUSALS, bandShortCode, type PartyGuestOrderView } from '@oto/shared';
import { errors } from '../lib/errors';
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

/** The event check-in behind a party band, and the band. */
export async function bandWithCheckin(db: Exec, operatorId: string, branchId: string, bandId: string) {
  const [row] = await db
    .select({ band, checkin: eventCheckin })
    .from(band)
    .innerJoin(eventCheckin, eq(eventCheckin.id, band.eventCheckinId))
    .where(and(eq(band.id, bandId), eq(band.operatorId, operatorId), eq(eventCheckin.branchId, branchId)))
    .limit(1);
  return row ?? null;
}

/** Whether a band can still order: active, and its check-in neither undone nor checked out. */
export function bandActive(row: { band: typeof band.$inferSelect; checkin: typeof eventCheckin.$inferSelect }): boolean {
  return row.band.status === 'active' && !row.checkin.undoneAt && !row.checkin.checkedOutAt;
}

/**
 * A band named on a charge or a guest order: one of THIS party's wristbands,
 * still active. Refused in plain words otherwise, so nothing is recorded
 * against the wrong party.
 */
export async function partyBandOf(
  db: Exec,
  q: { operatorId: string; branchId: string; eventId: string; bandId: string },
): Promise<typeof band.$inferSelect> {
  const row = await bandWithCheckin(db, q.operatorId, q.branchId, q.bandId);
  if (!row || row.checkin.otoappEventId.toLowerCase() !== q.eventId.toLowerCase()) {
    throw errors.conflict('PARTY_BAND_NOT_OF_PARTY', 'That wristband is not one of this party\'s wristbands.', {
      bandId: q.bandId,
    });
  }
  if (!bandActive(row)) throw errors.conflict('BAND_NOT_ACTIVE', PARTY_BAND_REFUSALS.BAND_NOT_ACTIVE, { bandId: q.bandId });
  return row.band;
}

