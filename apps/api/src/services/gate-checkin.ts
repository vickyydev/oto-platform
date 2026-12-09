import { and, eq, isNull, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { band, checkin, sale, saleLine } from '@oto/db';
import type { GateEventPayload } from '@oto/shared';
import { audit } from './audit';
import { firstBandEntries } from './band-entry-times';
import { refundedLineIdsOf } from './checkin-paid-at-till';
import { startAdditionStayOnEntry } from './sale-supervision-addition-lifecycle';
import type { Tx } from './tx';

/** Set a paid child's stay start from the first trusted Entrance passage at the issuing park. */
export async function startStayOnEntry(
  tx: Tx,
  site: { branchId: string; operatorId: string },
  passage: GateEventPayload,
) {
  if (passage.kind !== 'entry' || passage.direction !== 'entry' || passage.revoked) return;
  const childStay = alias(checkin, 'child_stay');
  const eligible = or(
    and(eq(childStay.status, 'registered'), isNull(childStay.checkedInAt)),
    eq(childStay.status, 'in_park'),
  );
  const [stay] = await tx.select({ status: childStay.status, checkedInAt: childStay.checkedInAt, id: childStay.id, saleId: sale.id, lineId: saleLine.id }).from(childStay)
    .innerJoin(band, and(eq(band.id, childStay.bandId), eq(band.saleId, childStay.saleId)))
    .innerJoin(sale, eq(sale.id, childStay.saleId))
    .innerJoin(saleLine, and(eq(saleLine.id, band.saleLineId), eq(saleLine.saleId, sale.id), eq(saleLine.cartLineId, childStay.id)))
    .where(and(eq(childStay.operatorId, site.operatorId), eq(childStay.branchId, site.branchId),
      eq(band.id, passage.bandId), eq(band.branchId, site.branchId), eq(band.kind, 'kid'), eq(band.status, 'active'),
      eq(sale.branchId, site.branchId), eq(sale.status, 'finalised'), eligible, isNull(childStay.scheduledFor),
      eq(saleLine.kind, 'kids'),
      sql`${saleLine.payload}->'doorChoice'->>'arrival' in ('now','later')`))
    .for('update', { of: childStay });
  // SCRUM-1204 — a Drop-Off added inside before the band went in starts here too.
  if (!stay) return startAdditionStayOnEntry(tx, site, passage.bandId, passage.eventId ?? null);
  if ((await refundedLineIdsOf(tx, [stay.saleId])).has(stay.lineId)) return;
  // Read after locking the stay so concurrent and out-of-order uploads converge.
  const at = (await firstBandEntries(tx, [passage.bandId])).get(passage.bandId);
  if (!at || (stay.status === 'in_park' && stay.checkedInAt?.getTime() === at.getTime())) return;
  const [started] = await tx.update(checkin).set({ status: 'in_park', checkedInAt: at, updatedAt: new Date() })
    .where(eq(checkin.id, stay.id))
    .returning({ id: checkin.id });
  if (started) await audit.record(tx, {
    actorAccountId: null, ...site, action: 'checkin.update', entityType: 'checkin', entityId: started.id,
    before: { status: stay.status, checkedInAt: stay.checkedInAt?.toISOString() ?? null },
    after: { status: 'in_park', checkedInAt: at.toISOString(), event: 'gate_entry', gateEventId: passage.eventId },
  });
}
