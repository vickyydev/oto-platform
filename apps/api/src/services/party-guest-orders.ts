import { and, eq } from 'drizzle-orm';
import { partyGuestSale, sale } from '@oto/db';
import {
  PARTY_BAND_REFUSALS,
  businessDate,
  otoEventStatusOf,
  partyOrderPayerOf,
  type PartyBandAnswer,
  type PartyGuestOrderAnswer,
  type PartyGuestOrderBody,
} from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import { findBandsByCode } from './bands';
import { getBranchEvent, type SeamEvent } from './otoapp-events';
import { guestOrdersOf, partyBandDayRefusal, partyBandLabelOf, partyBandOf, partyBandRowOf, type PartyBandRow } from './party-guest-order-read';
import { lockParty } from './party-tab';
import { branchClockOf, partyOf, seamRead, stationAt, type PartyDeps } from './parties';
import type { ActorContext } from './sale';
import { withTx, type Exec, type OpContext } from './tx';

/**
 * SCRUM-1200 (wave 2) — GUESTS' ORDERS DURING A PARTY, BY THE HOST'S CHOICE.
 *
 * A party wristband is a band of one of the party's event check-ins
 * (`pos.band.event_checkin_id` → `pos.event_checkin.otoapp_event_id`), or a
 * band of the sale that settled the party (`pos.band.sale_id` →
 * `pos.party_settlement`), resolved in one place (`partyBandRowOf`). At the
 * food counter and the shop staff scan it before taking an order:
 *
 *   - `resolvePartyBand` (`GET /parties/band`) names the party and who pays
 *     by default, from the host's answer at booking (`guestOrdersPaidBy`; none:
 *     the host). A band of no party answers `not_party` and changes nothing; a
 *     band no longer active, or a party cancelled or completed, is refused in
 *     plain words;
 *   - the host pays: the order goes on the party bill by the party page's own
 *     path (`chargeParty`, `POST /parties/:id/charges`) with the band recorded
 *     on the charge (`partyBandOf` checks it is this party's);
 *   - the guest pays: the order is a normal food sale with its own payment and
 *     receipt, and `linkGuestOrder` (`POST /parties/:id/guest-orders`) records
 *     it under the party. It is never a charge on the tab, so it is never in the
 *     party bill or its settlement: the sale is its own revenue, counted once.
 */

/** Why a party cannot take an order now, or null. */
function partyClosedRefusal(event: Pick<SeamEvent, 'status'>): 'PARTY_CANCELLED' | 'PARTY_COMPLETED' | null {
  const status = otoEventStatusOf(event.status);
  if (status === 'cancelled') return 'PARTY_CANCELLED';
  if (status === 'completed') return 'PARTY_COMPLETED';
  return null;
}

/** `GET /parties/band` — a scanned wristband, resolved to its party at this branch. */
export async function resolvePartyBand(
  db: Exec,
  q: { operatorId: string; branchId: string; band: string },
): Promise<PartyBandAnswer> {
  // An event check-in's band, or a band of the sale that settled a party
  // (`partyBandRowOf`); any other band is no party's.
  const found = await findBandsByCode(db, q.operatorId, q.band, q.branchId);
  const rows: PartyBandRow[] = [];
  for (const b of found) {
    const held = await partyBandRowOf(db, q.operatorId, q.branchId, b.id);
    if (held) rows.push(held);
  }
  // No party band, or a short code that names more than one: an ordinary order.
  if (rows.length !== 1) return { status: 'not_party' };
  const row = rows[0]!;
  const event = await seamRead(() => getBranchEvent(db, { branchId: q.branchId, eventId: row.eventId }));
  if (!event || event.type !== 'party') return { status: 'not_party' };
  if (!row.active) {
    return { status: 'refused', code: 'BAND_NOT_ACTIVE', message: PARTY_BAND_REFUSALS.BAND_NOT_ACTIVE, eventId: event.id };
  }
  // SCRUM-1200 — on the party's own day only, and never a cancelled or completed party: else the
  // food counter takes the order as an ordinary one, and says why.
  const clock = await branchClockOf(db, q.operatorId, q.branchId);
  const closed = partyBandDayRefusal(event, businessDate(new Date(), clock.timezone, clock.dayStartMinutes));
  if (closed) return { status: 'refused', code: closed, message: PARTY_BAND_REFUSALS[closed], eventId: event.id };
  const guestOrdersPaidBy = event.guestOrdersPaidBy ?? null;
  return {
    status: 'party',
    band: {
      id: row.band.id,
      kind: row.band.kind,
      label: partyBandLabelOf(row.band, row.checkin),
    },
    party: {
      eventId: event.id,
      title: event.title,
      bookingNumber: event.bookingNumber ?? null,
      date: event.startDate,
      startTime: event.startTime,
      endTime: event.endTime,
      guestOrdersPaidBy,
      payer: partyOrderPayerOf(guestOrdersPaidBy),
    },
  };
}

/** `POST /parties/:id/guest-orders` — a guest's own paid food sale, recorded under the party. */
export async function linkGuestOrder(
  deps: PartyDeps,
  ctx: OpContext,
  actor: ActorContext,
  partyId: string,
  body: PartyGuestOrderBody,
  now: Date = new Date(),
): Promise<PartyGuestOrderAnswer> {
  const db = deps.db;
  const clock = await branchClockOf(db, actor.operatorId, body.branchId);
  await actor.assertBranchAllowed?.(clock.id);
  const event = await partyOf(db, clock.id, partyId);

  const answerOf = async (linkId: string, replayed: boolean): Promise<PartyGuestOrderAnswer> => {
    const orders = (await guestOrdersOf(db, { branchId: clock.id, eventIds: [event.id] })).get(event.id) ?? [];
    const guestOrder = orders.find((o) => o.id === linkId);
    if (!guestOrder) throw errors.notFound('Guest order not found');
    return { replayed, guestOrder };
  };
  const replayOf = async (row: typeof partyGuestSale.$inferSelect): Promise<PartyGuestOrderAnswer> => {
    if (row.operatorId !== actor.operatorId || row.otoappEventId !== event.id || row.saleId !== body.saleId) {
      throw errors.conflict('GUEST_ORDER_ID_IN_USE', 'That guest order id already belongs to another order', {
        linkId: row.id,
      });
    }
    return answerOf(row.id, true);
  };

  const [prior] = await db.select().from(partyGuestSale).where(eq(partyGuestSale.id, body.linkId)).limit(1);
  if (prior) return replayOf(prior);
  const [bySale] = await db.select().from(partyGuestSale).where(eq(partyGuestSale.saleId, body.saleId)).limit(1);
  if (bySale) {
    if (bySale.otoappEventId === event.id && bySale.operatorId === actor.operatorId) return answerOf(bySale.id, true);
    throw errors.conflict('SALE_ALREADY_LINKED', 'That sale is already recorded under another party', { saleId: body.saleId });
  }
  if (event.archived) throw errors.conflict('EVENT_ARCHIVED', 'This party has been archived in the OTO App');
  const closed = partyClosedRefusal(event);
  if (closed) throw errors.conflict(closed, PARTY_BAND_REFUSALS[closed]);

  const [saleRow] = await db
    .select({ id: sale.id, branchId: sale.branchId, status: sale.status })
    .from(sale)
    .where(and(eq(sale.id, body.saleId), eq(sale.operatorId, actor.operatorId)))
    .limit(1);
  if (!saleRow) throw errors.notFound('Sale not found');
  if (saleRow.branchId !== clock.id) throw errors.badRequest('That sale belongs to another branch');
  const bandRow = await partyBandOf(db, {
    operatorId: actor.operatorId,
    branchId: clock.id,
    eventId: event.id,
    bandId: body.bandId,
    day: { event, today: businessDate(now, clock.timezone, clock.dayStartMinutes) },
  });
  const at = await stationAt(db, actor.operatorId, clock.id, body.stationId);
  const actionId = body.actionId ?? null;

  const done: { raced: typeof partyGuestSale.$inferSelect | null } = { raced: null };
  await withTx(db, ctx, 'party.guest_order', async (tx) => {
    await lockParty(tx, event.id);
    const [again] = await tx.select().from(partyGuestSale).where(eq(partyGuestSale.id, body.linkId)).limit(1);
    if (again) {
      done.raced = again;
      return undefined;
    }
    await tx.insert(partyGuestSale).values({
      id: body.linkId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      otoappEventId: event.id,
      saleId: saleRow.id,
      bandId: bandRow.id,
      accountId: actor.accountId,
      stationId: at?.id ?? null,
      actionId,
      createdAt: now,
      updatedAt: now,
    });
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: actor.operatorId,
      branchId: clock.id,
      action: 'party.guest_order.link',
      entityType: 'party_guest_sale',
      entityId: body.linkId,
      actionId,
      requestId: actor.requestId,
      after: { eventId: event.id, saleId: saleRow.id, bandId: bandRow.id, stationId: at?.id ?? null },
    });
    return undefined;
  });
  if (done.raced) return replayOf(done.raced);
  return answerOf(body.linkId, false);
}
