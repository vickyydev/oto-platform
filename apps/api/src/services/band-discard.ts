import { and, eq, inArray } from 'drizzle-orm';
import { band, bandEvent, checkin } from '@oto/db';
import {
  BAND_DISCARD_REFUSALS,
  bandShortCode,
  newId,
  type BandDiscardAnswer,
  type BandDiscardBody,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { audit } from './audit';
import { discardViewOf } from './bands';
import { staffNameOf } from './event-writes';
import { withTx, type Exec, type OpContext } from './tx';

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
      },
    });
    return answerOf(updated, { createdAt: now, detail });
  });
}

function answerOf(row: BandRow, event: { createdAt: Date; detail: Record<string, unknown> }): BandDiscardAnswer {
  return {
    band: { id: row.id, kind: row.kind, status: row.status, shortCode: bandShortCode(row.code) },
    discarded: discardViewOf(event),
  };
}
