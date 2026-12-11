import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { auditLog, band, eventCheckin, partySettlement, sale } from '@oto/db';
import { linksOfEvents } from './event-writes';
import { waitingOn } from './parties';
import { partyLedgersOf, type PartyLedgers } from './party-tab';
import type { Exec } from './tx';

export interface WalkUpsOnTab {
  count: number;
  satang: number;
  paidLinkIds?: Set<string>;
  packagePaymentOnTab?: boolean;
  paid?: { kids: number; adults: number };
}

/** A normal board walk-up stays on the tab. Only a late arrival recorded against
 * a refunded settlement can keep its separate payment on a replacement sale. */
export async function walkUpsOnTab(db: Exec, branchId: string, eventId: string, held?: PartyLedgers): Promise<WalkUpsOnTab> {
  const links = (await linksOfEvents(db, { branchId, eventIds: [eventId] })).filter(l => l.billing === 'party_tab');
  const total = { count: links.length, satang: links.reduce((sum, l) => sum + l.priceSnapshotSatang, 0) };
  if (!links.length) return total;
  const ledgers = held ?? (await partyLedgersOf(db, { branchId, eventIds: [eventId] })).get(eventId);
  if (!ledgers?.settlement) return total;

  const linked = await db.select({ linkId: eventCheckin.linkId, checkinId: eventCheckin.id }).from(eventCheckin)
    .innerJoin(auditLog, and(eq(auditLog.entityType, 'event_checkin'), eq(auditLog.action, 'party.arrival'),
      eq(auditLog.branchId, branchId), sql`${auditLog.entityId} = ${eventCheckin.id}::text`))
    .innerJoin(partySettlement, and(eq(partySettlement.branchId, branchId), eq(partySettlement.otoappEventId, eventId),
      sql`${auditLog.after}->>'settlementId' = ${partySettlement.id}::text`))
    .innerJoin(sale, and(eq(sale.id, partySettlement.saleId), eq(sale.status, 'refunded')))
    .where(and(eq(eventCheckin.otoappEventId, eventId), inArray(eventCheckin.linkId, links.map(l => l.id))));
  if (!linked.length) return total;
  const refundedArrivals = new Set(linked.map(row => row.linkId));

  // Tab tenders are unallocated. A cleared main tab proves every then-posted
  // guest was paid. A later guest or room charge cannot undo that payment.
  const charges = ledgers.charges.filter(c => !c.additionalBillId);
  const payments = ledgers.payments.filter(p => !p.additionalBillId && p.kind !== 'deposit_carry' && p.amountSatang > 0)
    .sort((a, b) => a.takenAt.localeCompare(b.takenAt));
  const paidLinkIds = new Set<string>();
  let collected = 0;
  for (const payment of payments) {
    collected += payment.amountSatang;
    const at = Date.parse(payment.takenAt);
    const guests = links.filter(l => l.createdAt.getTime() <= at);
    const charged = charges.reduce((sum, c) => sum + (Date.parse(c.chargedAt) <= at ? c.totalSatang : 0), 0)
      + guests.reduce((sum, l) => sum + l.priceSnapshotSatang, 0);
    if (collected >= charged) {
      for (const guest of guests) {
        if (guest.priceSnapshotSatang > 0 && refundedArrivals.has(guest.id)) paidLinkIds.add(guest.id);
      }
    }
  }
  const released = ledgers.settlement.state === 'refunded' || ledgers.settlement.state === 'voided';
  if (!released || paidLinkIds.size !== links.length || (await waitingOn(db, branchId, eventId)).some(p => !p.additionalBillId)) {
    return { ...total, paidLinkIds };
  }
  const active = await db.select({ kind: band.kind }).from(band)
    .innerJoin(eventCheckin, eq(band.eventCheckinId, eventCheckin.id))
    .where(and(inArray(eventCheckin.id, linked.map(r => r.checkinId)), isNull(eventCheckin.undoneAt), eq(band.status, 'active')));
  const tabCharges = charges.reduce((sum, charge) => sum + charge.totalSatang, total.satang);
  return { ...total, paidLinkIds, packagePaymentOnTab: collected > tabCharges, paid: {
    kids: active.filter(b => b.kind === 'kid').length,
    adults: active.filter(b => b.kind === 'adult').length,
  } };
}
