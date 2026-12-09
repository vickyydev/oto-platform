import { and, eq, inArray } from 'drizzle-orm';
import { band, bandEvent, checkin, eventAttendeeLink, eventCheckin } from '@oto/db';
import {
  BAND_DISCARD_REFUSALS,
  bandDiscardTabNote,
  bandShortCode,
  newId,
  type BandDiscardAnswer,
  type BandDiscardBody,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { discardViewOf } from './bands';
import { staffNameOf } from './event-writes';
import { depositQrsWaiting, liveBill, waitingOn } from './parties';
import { lockParty } from './party-tab';
import { withTx, type Exec, type OpContext, type Tx } from './tx';

/**
 * SCRUM-1200 — DISCARD A BAND ISSUED BY MISTAKE.
 *
 * One band, stopped on purpose: its status becomes `revoked`, the state the
 * gate already refuses (the box's deny list names every revoked band of the
 * branch, `sync.ts`), so no box release is needed. A `revoked` band event
 * records the discard with `discarded: true`, the staff member's account and
 * name, and the reason — which is how History and a scan tell a discard from a
 * full refund's revoke (`revokeSaleBands`, whose event names a refund).
 *
 * Any band can be discarded: a sale's, an event check-in's, a party arrival's.
 * Nothing is refunded and no money moves. Refused, with nothing written: a band
 * already revoked or replaced, and a band that carries a drop-off or nanny stay
 * that is still open (`pos.checkin`, registered or in the park) — that band is
 * how the child is handed back, so the stay is ended the proper way first.
 *
 * A party's arrived count drops by itself: it counts the party's live bands.
 * The OTO App's own record of a party guest's check-in is left as it is: the
 * platform has no path that takes an OTO App check-in back (only the OTO App's
 * own "Undo check-in" does, which the platform reads).
 */

type BandRow = typeof band.$inferSelect;

export interface BandDiscardActor {
  accountId: string;
  operatorId: string;
  stationId: string | null;
  requestId?: string;
  assertBranchAllowed: (branchId: string) => Promise<void>;
}

function refuse(r: { code: string; message: string }, details?: Record<string, unknown>): AppError {
  return new AppError(409, r.code, r.message, details);
}

/** `POST /bands/:id/discard` — stop one band issued by mistake, recorded with who and when. */
export async function discardBand(
  db: Exec,
  ctx: OpContext,
  actor: BandDiscardActor,
  bandId: string,
  body: BandDiscardBody,
  now: Date = new Date(),
): Promise<BandDiscardAnswer> {
  const [found] = await db.select().from(band).where(eq(band.id, bandId)).limit(1);
  if (!found || found.operatorId !== actor.operatorId) throw errors.notFound('Band not found');
  await actor.assertBranchAllowed(found.branchId);
  const reason = body.reason?.trim() ? body.reason.trim() : null;
  const byName = await staffNameOf(db, actor.accountId);

  return withTx(db, ctx, 'band.discard', async (tx) => {
    // Locked, so two presses at two tills cannot both discard it.
    const [current] = await tx.select().from(band).where(eq(band.id, found.id)).limit(1).for('update');
    if (!current || current.status !== 'active') {
      throw refuse(BAND_DISCARD_REFUSALS.notActive, { bandId: found.id, status: current?.status ?? null });
    }
    const [stay] = await tx
      .select({ id: checkin.id, status: checkin.status })
      .from(checkin)
      .where(
        and(
          eq(checkin.bandId, current.id),
          inArray(checkin.service, ['drop_off', 'nanny']),
          inArray(checkin.status, ['registered', 'in_park']),
        ),
      )
      .limit(1);
    if (stay) throw refuse(BAND_DISCARD_REFUSALS.activeStay, { bandId: current.id, checkinId: stay.id });

    const [updated] = await tx
      .update(band)
      .set({ status: 'revoked', updatedAt: now })
      .where(and(eq(band.id, current.id), eq(band.status, 'active')))
      .returning();
    if (!updated) throw refuse(BAND_DISCARD_REFUSALS.notActive, { bandId: current.id });
    // SCRUM-1200 — a party guest banded after the party was settled is on its tab: the charge goes with the band.
    const tabCharge = await takeTabChargeOff(tx, current, now);
    const detail = { discarded: true, reason, accountId: actor.accountId, byName };
    await tx.insert(bandEvent).values({
      id: newId(),
      bandId: current.id,
      kind: 'revoked',
      stationId: actor.stationId,
      boxId: null,
      // Who, when and why. Never the code: it is a gate credential.
      detail,
      createdAt: now,
    });
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: current.branchId,
      action: 'band.discard',
      entityType: 'band',
      entityId: current.id,
      actionId: body.actionId ?? null,
      requestId: actor.requestId,
      before: { status: current.status },
      after: {
        status: 'revoked',
        discarded: true,
        reason,
        kind: current.kind,
        saleId: current.saleId,
        eventCheckinId: current.eventCheckinId,
        stationId: actor.stationId,
        ...(tabCharge ? { tabCharge: tabCharge.audit } : {}),
      },
    });
    return answerOf(updated, { createdAt: now, detail }, tabCharge?.answer);
  });
}

/**
 * SCRUM-1200 — THE TAB CHARGE OF A DISCARDED PARTY BAND. A guest banded after
 * the party was settled is on the party's tab at the package's extra price
 * (`party-arrivals.ts`). Discarding that band takes the charge off the tab in
 * the same transaction, under the party's lock (the one Take balance takes),
 * while the tab's unpaid balance still holds it: the band issued in its place
 * is then charged once. Once Take balance has collected it, the charge stays
 * and the answer says a manager must refund it. Null for any other band.
 *
 * A payment still waiting for its answer on the party's bill (a Take balance
 * QR or card, a deposit QR) may yet collect it: the tab's balance less what
 * those payments hold must still cover the charge, read as Take balance reads
 * it (the party's lock, then the bill, then what waits). Otherwise the charge
 * stays and the answer says a payment is waiting.
 */
async function takeTabChargeOff(
  tx: Tx,
  row: BandRow,
  now: Date,
): Promise<{ answer: NonNullable<BandDiscardAnswer['tabCharge']>; audit: Record<string, unknown> } | null> {
  if (!row.eventCheckinId) return null;
  const [arrival] = await tx
    .select({ eventId: eventCheckin.otoappEventId, linkId: eventCheckin.linkId })
    .from(eventCheckin)
    .where(eq(eventCheckin.id, row.eventCheckinId))
    .limit(1);
  if (!arrival?.linkId) return null;
  const [link] = await tx.select().from(eventAttendeeLink).where(eq(eventAttendeeLink.id, arrival.linkId)).limit(1);
  if (!link || link.billing !== 'party_tab' || link.archivedAt || link.priceSnapshotSatang <= 0) return null;
  await lockParty(tx, arrival.eventId);
  const { bill } = await liveBill(tx, link.branchId, arrival.eventId);
  const waiting = (await waitingOn(tx, link.branchId, arrival.eventId)).filter((a) => (a.additionalBillId ?? null) === null);
  const depositQrs = await depositQrsWaiting(tx, link.branchId, arrival.eventId);
  const reserved = [...waiting, ...depositQrs].reduce((sum, a) => sum + a.amountSatang, 0);
  const price = link.priceSnapshotSatang;
  const takenOff = bill.outstandingSatang - reserved >= price;
  const paymentWaiting = !takenOff && bill.outstandingSatang >= price;
  if (takenOff) {
    await tx
      .update(eventAttendeeLink)
      .set({ billing: 'free', priceSnapshotSatang: 0, updatedAt: now })
      .where(eq(eventAttendeeLink.id, link.id));
  }
  return {
    answer: { priceSatang: price, takenOff, note: bandDiscardTabNote(price, takenOff, { paymentWaiting }) },
    audit: {
      eventId: arrival.eventId,
      linkId: link.id,
      priceSatang: price,
      takenOff,
      tabOutstandingSatang: bill.outstandingSatang,
      ...(reserved > 0 ? { reservedSatang: reserved } : {}),
    },
  };
}

function answerOf(
  row: BandRow,
  event: { createdAt: Date; detail: Record<string, unknown> },
  tabCharge?: BandDiscardAnswer['tabCharge'],
): BandDiscardAnswer {
  return {
    band: { id: row.id, kind: row.kind, status: row.status, shortCode: bandShortCode(row.code) },
    discarded: discardViewOf(event),
    ...(tabCharge ? { tabCharge } : {}),
  };
}
