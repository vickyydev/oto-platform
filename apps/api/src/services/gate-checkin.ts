import { and, eq, isNull, sql } from 'drizzle-orm';
import { band, checkin, sale, saleLine } from '@oto/db';
import type { GateEventPayload } from '@oto/shared';
import { audit } from './audit';
import { refundedLineIdsOf } from './checkin-paid-at-till';
import type { Tx } from './tx';

/** Begin only a paid, explicitly waiting child's stay on its credited Entrance passage. */
export async function startStayOnEntry(
  tx: Tx,
  site: { branchId: string; operatorId: string },
  passage: GateEventPayload,
) {
  if (passage.kind !== 'entry' || passage.direction !== 'entry' || passage.revoked) return;
  const at = new Date(passage.occurredAt);
  const [stay] = await tx.select({ id: checkin.id, saleId: sale.id, lineId: saleLine.id }).from(checkin)
    .innerJoin(band, and(eq(band.id, checkin.bandId), eq(band.saleId, checkin.saleId)))
    .innerJoin(sale, eq(sale.id, checkin.saleId))
    .innerJoin(saleLine, and(eq(saleLine.id, band.saleLineId), eq(saleLine.saleId, sale.id), eq(saleLine.cartLineId, checkin.id)))
    .where(and(eq(checkin.operatorId, site.operatorId), eq(checkin.branchId, site.branchId),
      eq(band.id, passage.bandId), eq(band.branchId, site.branchId), eq(band.kind, 'kid'), eq(band.status, 'active'),
      eq(sale.branchId, site.branchId), eq(sale.status, 'finalised'), eq(checkin.status, 'registered'), isNull(checkin.scheduledFor),
      isNull(checkin.checkedInAt), eq(saleLine.kind, 'kids'),
      sql`${saleLine.payload}->'doorChoice'->>'arrival' in ('now','later')`));
  if (!stay || (await refundedLineIdsOf(tx, [stay.saleId])).has(stay.lineId)) return;
  const [started] = await tx.update(checkin).set({ status: 'in_park', checkedInAt: at, updatedAt: at })
    .where(and(eq(checkin.id, stay.id), eq(checkin.status, 'registered'), isNull(checkin.checkedInAt)))
    .returning({ id: checkin.id });
  if (started) await audit.record(tx, {
    actorAccountId: null, ...site, action: 'checkin.update', entityType: 'checkin', entityId: started.id,
    before: { status: 'registered' },
    after: { status: 'in_park', checkedInAt: passage.occurredAt, event: 'gate_entry', gateEventId: passage.eventId },
  });
}
