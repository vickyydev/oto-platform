import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { band, checkin, sale, saleExtensionBand, saleLine, saleSupervisionAddition } from '@oto/db';
import { additionStayClock, SUPERVISION_ADDITION_REFUSALS } from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import { firstBandEntries } from './band-entry-times';
import type { Exec, Tx } from './tx';
import { loadChildPrepaid } from './wallet';

/**
 * SCRUM-1204 — the life of a Drop-Off or Nanny added to a visit already
 * inside, after its charge exists (`sale-supervision-additions.ts` writes the
 * charge): applied when the charge is paid, ended when it is voided or
 * refunded, started at the band's first entrance when it had not gone in, and
 * moved by Add time as a fresh drop-off's clock is. Kept apart from the
 * charge writer so the sale finaliser can call it without importing the sale
 * service back.
 */

type CheckinRow = typeof checkin.$inferSelect;
type Actor = { accountId: string | null; requestId?: string | null };

export const ACTIVE_STAYS = ['registered', 'in_park'] as const;

/** Minutes Add time put on each band and did not take back (as the gate and the paper read them). */
export async function extraMinutesOf(db: Exec, bandIds: readonly string[]): Promise<Map<string, number>> {
  if (bandIds.length === 0) return new Map();
  const rows = await db.select({ bandId: saleExtensionBand.bandId, minutes: saleExtensionBand.minutesAdded })
    .from(saleExtensionBand)
    .where(and(inArray(saleExtensionBand.bandId, [...bandIds]), isNotNull(saleExtensionBand.appliedAt), isNull(saleExtensionBand.revokedAt)));
  const out = new Map<string, number>();
  for (const row of rows) out.set(row.bandId, (out.get(row.bandId) ?? 0) + row.minutes);
  return out;
}

/**
 * The paid charge ties the stay to the child's existing band. Called inside
 * the charge's paid finalisation, beside `applySaleExtension`; a sale that is
 * not an addition's charge returns at once.
 */
export async function applySupervisionAddition(tx: Tx, charge: typeof sale.$inferSelect, actor: Actor, now: Date): Promise<boolean> {
  const [addition] = await tx.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, charge.id)).for('update').limit(1);
  if (!addition || addition.status !== 'pending') return false;
  const [stay] = await tx.select().from(checkin).where(eq(checkin.id, addition.checkinId)).for('update').limit(1);
  const [worn] = await tx.select().from(band).where(eq(band.id, addition.bandId)).for('update').limit(1);
  if (!stay || !worn) throw new Error('Drop-Off addition lost its stay or band');
  if (stay.status !== 'registered' || stay.saleId || stay.bandId) {
    throw errors.conflict('SUPERVISION_ADDITION_STAY_TAKEN', `${stay.childName}'s form is already used for another stay. Void this charge and take the form again.`);
  }
  if (worn.status !== 'active') throw errors.conflict('SUPERVISION_ADDITION_BAND_INACTIVE', SUPERVISION_ADDITION_REFUSALS.bandInactive);
  const [other] = await tx.select({ id: checkin.id }).from(checkin)
    .where(and(eq(checkin.bandId, worn.id), inArray(checkin.status, [...ACTIVE_STAYS]))).limit(1);
  if (other) throw errors.conflict('SUPERVISION_ADDITION_ALREADY_SUPERVISED', SUPERVISION_ADDITION_REFUSALS.alreadySupervised);
  const [line] = worn.saleLineId ? await tx.select().from(saleLine).where(eq(saleLine.id, worn.saleLineId)).limit(1) : [];
  const entryAt = (await firstBandEntries(tx, [worn.id])).get(worn.id) ?? null;
  const extraMinutes = (await extraMinutesOf(tx, [worn.id])).get(worn.id) ?? 0;
  const clock = additionStayClock({ entryAt, stayHours: line?.stayHours ?? null, extraMinutes, now });
  // Money taken is never refused here: a band whose time ran out while the
  // family paid still gets its stay, booked for the minute it has left.
  const startNow = clock.ok ? clock.startNow : true;
  const bookedMinutes = clock.ok ? clock.bookedMinutes : 1;
  const patch = {
    status: startNow ? 'in_park' as const : 'registered' as const,
    checkedInAt: startNow ? now : null,
    checkedInByAccountId: startNow ? actor.accountId : null,
    bookedMinutes,
    saleId: charge.id,
    bandId: worn.id,
    updatedAt: now,
  };
  await tx.update(checkin).set(patch).where(eq(checkin.id, stay.id));
  await tx.update(saleSupervisionAddition).set({ status: 'applied', appliedAt: now, updatedAt: now }).where(eq(saleSupervisionAddition.id, addition.id));
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: stay.operatorId, branchId: stay.branchId,
    requestId: actor.requestId ?? null, action: 'checkin.update', entityType: 'checkin', entityId: stay.id,
    before: { status: stay.status, saleId: stay.saleId, bandId: stay.bandId, bookedMinutes: stay.bookedMinutes },
    after: { status: patch.status, saleId: charge.id, bandId: worn.id, bookedMinutes, checkedInAt: patch.checkedInAt?.toISOString() ?? null,
      event: startNow ? 'supervision_added_inside' : 'supervision_added_for_entry', sourceSaleId: addition.sourceSaleId } });
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: addition.operatorId, branchId: addition.branchId,
    requestId: actor.requestId ?? null, action: 'sale.supervision_addition.apply', entityType: 'sale_supervision_addition',
    entityId: addition.id, after: { chargeSaleId: charge.id, sourceSaleId: addition.sourceSaleId, bandId: worn.id, checkinId: stay.id, startNow } });
  // The prepaid food credit goes on the child's own band, as at a fresh check-in.
  if (actor.accountId) {
    const [updated] = await tx.select().from(checkin).where(eq(checkin.id, stay.id)).limit(1);
    await loadChildPrepaid(tx, { accountId: actor.accountId, operatorId: stay.operatorId, requestId: actor.requestId ?? null },
      { stay: updated!, saleRow: charge, bandCode: worn.code, now });
  }
  return true;
}

/**
 * A void or refund of the charge (whole only) ends the supervision it paid
 * for: a stay still waiting or in the park is cancelled, checked out of the
 * count at that moment, and let go of the band, so the band is the plain
 * ticket band it was before. A child already collected is left as they are.
 */
export async function cancelSupervisionAddition(tx: Tx, charge: typeof sale.$inferSelect, actor: Actor, now: Date): Promise<void> {
  const [addition] = await tx.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, charge.id)).for('update').limit(1);
  if (!addition || addition.status === 'voided') return;
  await tx.update(saleSupervisionAddition).set({ status: 'voided', voidedAt: now, updatedAt: now }).where(eq(saleSupervisionAddition.id, addition.id));
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: addition.operatorId, branchId: addition.branchId,
    requestId: actor.requestId ?? null, action: 'sale.supervision_addition.cancel', entityType: 'sale_supervision_addition', entityId: addition.id,
    before: { status: addition.status }, after: { status: 'voided', chargeSaleId: charge.id, sourceSaleId: addition.sourceSaleId, reason: charge.status } });
  const [stay] = await tx.select().from(checkin).where(eq(checkin.id, addition.checkinId)).for('update').limit(1);
  if (!stay || (stay.status !== 'registered' && stay.status !== 'in_park')) return;
  const ended = endedStayPatch(stay, charge.status === 'voided' ? 'voided' : 'refunded', actor, now);
  await tx.update(checkin).set(ended).where(eq(checkin.id, stay.id));
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: stay.operatorId, branchId: stay.branchId,
    requestId: actor.requestId ?? null, action: 'checkin.update', entityType: 'checkin', entityId: stay.id,
    before: { status: stay.status, bandId: stay.bandId, checkedOutAt: stay.checkedOutAt?.toISOString() ?? null },
    after: { status: 'cancelled', bandId: null, checkedOutAt: ended.checkedOutAt?.toISOString() ?? null,
      event: 'supervision_addition_refunded', chargeSaleId: charge.id, reason: ended.cancelReason } });
}

function endedStayPatch(stay: CheckinRow, how: 'voided' | 'refunded', actor: Actor, now: Date) {
  return {
    status: 'cancelled' as const,
    cancelledAt: now,
    cancelledByAccountId: actor.accountId,
    cancelReason: `The Drop-Off charge was ${how}.`,
    // Out of the live count from now; a stay that never started has nothing to close.
    checkedOutAt: stay.checkedInAt ? now : null,
    bandId: null,
    updatedAt: now,
  };
}

/** The refund writer asks this: an addition's charge is refunded whole only. */
export async function assertSupervisionAdditionRefund(tx: Exec, chargeSaleId: string, amountSatang: number, remainingSatang: number) {
  const [addition] = await tx.select({ id: saleSupervisionAddition.id }).from(saleSupervisionAddition)
    .where(eq(saleSupervisionAddition.chargeSaleId, chargeSaleId)).limit(1);
  if (addition && amountSatang !== remainingSatang) {
    throw errors.conflict('SUPERVISION_ADDITION_FULL_REFUND_ONLY', 'Refund the whole Drop-Off charge. A part refund of it is not available.');
  }
}

/**
 * Before a charge is collected: the band and the stay are still free. Money
 * already taken is never refused by this (`applySupervisionAddition` decides
 * at the close).
 */
export async function assertSupervisionAdditionCollectable(tx: Tx, chargeSaleId: string) {
  const [addition] = await tx.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, chargeSaleId)).limit(1);
  if (!addition || addition.status !== 'pending') return;
  const [source] = await tx.select({ status: sale.status }).from(sale).where(eq(sale.id, addition.sourceSaleId)).limit(1);
  if (source?.status !== 'finalised') throw errors.conflict('SUPERVISION_ADDITION_SOURCE_UNAVAILABLE', SUPERVISION_ADDITION_REFUSALS.notTicketSale);
  const [worn] = await tx.select({ status: band.status }).from(band).where(eq(band.id, addition.bandId)).limit(1);
  if (worn?.status !== 'active') throw errors.conflict('SUPERVISION_ADDITION_BAND_INACTIVE', SUPERVISION_ADDITION_REFUSALS.bandInactive);
  // The form's stay is still waiting for this charge, and no other stay took the band meanwhile.
  const [stay] = await tx.select({ status: checkin.status, saleId: checkin.saleId, bandId: checkin.bandId, childName: checkin.childName })
    .from(checkin).where(eq(checkin.id, addition.checkinId)).limit(1);
  if (!stay || stay.status !== 'registered' || stay.saleId || stay.bandId) {
    throw errors.conflict('SUPERVISION_ADDITION_STAY_TAKEN', `${stay?.childName ?? 'This child'}'s Drop-Off form is no longer waiting for this charge. Void the charge and take the form again.`);
  }
  const [other] = await tx.select({ id: checkin.id }).from(checkin)
    .where(and(eq(checkin.bandId, addition.bandId), inArray(checkin.status, [...ACTIVE_STAYS]))).limit(1);
  if (other) throw errors.conflict('SUPERVISION_ADDITION_ALREADY_SUPERVISED', SUPERVISION_ADDITION_REFUSALS.alreadySupervised);
}

/**
 * A band's own first entrance starts a stay added to it before it went in.
 * Only a stay waiting for its start: a stay that started at the counter keeps
 * the moment the park took the child over.
 */
export async function startAdditionStayOnEntry(tx: Tx, site: { branchId: string; operatorId: string }, bandId: string, eventId: string | null) {
  const [found] = await tx.select({ id: checkin.id }).from(saleSupervisionAddition)
    .innerJoin(checkin, eq(checkin.id, saleSupervisionAddition.checkinId))
    .innerJoin(band, eq(band.id, saleSupervisionAddition.bandId))
    .where(and(eq(saleSupervisionAddition.bandId, bandId), eq(saleSupervisionAddition.status, 'applied'),
      eq(saleSupervisionAddition.operatorId, site.operatorId), eq(saleSupervisionAddition.branchId, site.branchId),
      eq(checkin.bandId, bandId), eq(band.status, 'active'))).limit(1);
  if (!found) return;
  // Locked and read again, so concurrent and out-of-order uploads converge.
  const [stay] = await tx.select().from(checkin).where(eq(checkin.id, found.id)).for('update').limit(1);
  if (!stay || stay.status !== 'registered' || stay.checkedInAt || stay.bandId !== bandId) return;
  const at = (await firstBandEntries(tx, [bandId])).get(bandId);
  if (!at) return;
  await tx.update(checkin).set({ status: 'in_park', checkedInAt: at, updatedAt: new Date() }).where(eq(checkin.id, stay.id));
  await audit.record(tx, {
    actorAccountId: null, ...site, action: 'checkin.update', entityType: 'checkin', entityId: stay.id,
    before: { status: stay.status, checkedInAt: null },
    after: { status: 'in_park', checkedInAt: at.toISOString(), event: 'gate_entry', gateEventId: eventId },
  });
}

/**
 * Add time bought later on the admission moves an added stay's clock as it
 * moves a fresh drop-off's (`moveExtraHourClocks`): the stays added to the
 * bands this extension paid for, still booked or in the park.
 */
export async function additionStaysForExtension(tx: Tx, sourceSaleId: string, bandLineIds: readonly string[]): Promise<CheckinRow[]> {
  if (bandLineIds.length === 0) return [];
  const rows = await tx.select({ checkinId: saleSupervisionAddition.checkinId }).from(saleSupervisionAddition)
    .innerJoin(band, eq(band.id, saleSupervisionAddition.bandId))
    .where(and(eq(saleSupervisionAddition.sourceSaleId, sourceSaleId), eq(saleSupervisionAddition.status, 'applied'),
      inArray(band.saleLineId, [...bandLineIds])));
  if (rows.length === 0) return [];
  return tx.select().from(checkin).where(and(inArray(checkin.id, rows.map((row) => row.checkinId)),
    inArray(checkin.status, [...ACTIVE_STAYS]))).for('update');
}
