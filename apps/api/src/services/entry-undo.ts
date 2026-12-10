import { and, eq, inArray, sql } from 'drizzle-orm';
import { band, checkin, paymentAttempt, sale, saleLine, voucher, voucherDefinition, voucherRedemption } from '@oto/db';
import { GOLDEN_TICKET_DEFINITION_CODE, PAYMENT_ATTEMPT_TAKEN_STATUSES, newId } from '@oto/shared';
import { errors } from '../lib/errors';
import type { Exec, Tx } from './tx';

/**
 * SCRUM-1203 — UNDO A ฿0 ENTRY.
 *
 * An entry rung up at ฿0 (a Golden Ticket redeemed by its code or by a
 * collected paper ticket, a campaign or comp entry whose total is 0) cannot be
 * refunded: there is no money to give back. History's "Undo this entry" is
 * the whole refund of such a sale with nothing to return (`refundSale`'s
 * `undoZeroEntry`): in its one transaction the entry's wristbands stop, the
 * free items it gave go back on the shelf, a stay it started is closed as a
 * refund closes it, the sale reads refunded so Today stops counting its
 * guests, and — here — its Golden Ticket is unused again. It prints nothing,
 * as there is no money to hand back.
 *
 * Refused in plain words, having written nothing, when:
 *   - the sale took money, or is not a closed sale (a refund, or a void);
 *   - a child of the entry is in the park on Drop-Off or the Nanny Service
 *     right now (release the child first);
 *   - an order taken against a wristband of the entry is still unpaid;
 *   - the entry used up a voucher other than a Golden Ticket, whose giving
 *     back nobody has decided (a credit voucher already loaded its wallet).
 */

export const ENTRY_UNDO_REFUSALS = {
  NOT_ZERO: {
    code: 'ENTRY_UNDO_NOT_ZERO',
    message: 'This sale took money, so it is refunded, not undone. Use Refund.',
  },
  CHILD_CHECKED_IN: {
    code: 'ENTRY_UNDO_CHILD_CHECKED_IN',
    message: 'A child of this entry is checked in to Drop-Off or the Nanny Service. Release the child first, then undo the entry.',
  },
  UNPAID_ORDERS: {
    code: 'ENTRY_UNDO_UNPAID_ORDERS',
    message: 'A wristband of this entry has an order that is not paid yet. Take payment for it or void it first, then undo the entry.',
  },
  OTHER_VOUCHER: {
    code: 'ENTRY_UNDO_OTHER_VOUCHER',
    message: 'This entry used a voucher that is not a Golden Ticket, so it cannot be undone here. Ask a manager.',
  },
} as const;

type SaleRow = typeof sale.$inferSelect;

/** Whether a sale shows "Undo this entry": closed, its total ฿0, nothing refunded. */
export function isZeroEntry(row: Pick<SaleRow, 'status' | 'grossSatang' | 'refundedSatang'>): boolean {
  return row.status === 'finalised' && row.grossSatang === 0 && row.refundedSatang === 0;
}

/** Refuse an undo the entry cannot take, in the words above; nothing is written. */
export async function assertEntryUndoable(tx: Exec, row: SaleRow): Promise<void> {
  if (!isZeroEntry(row)) throw errors.conflict(ENTRY_UNDO_REFUSALS.NOT_ZERO.code, ENTRY_UNDO_REFUSALS.NOT_ZERO.message);
  const taken = await tx
    .select({ id: paymentAttempt.id })
    .from(paymentAttempt)
    .where(and(eq(paymentAttempt.saleId, row.id), inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES]), sql`${paymentAttempt.amountSatang} > 0`))
    .limit(1);
  if (taken.length > 0) throw errors.conflict(ENTRY_UNDO_REFUSALS.NOT_ZERO.code, ENTRY_UNDO_REFUSALS.NOT_ZERO.message);

  const bandIds = (await tx.select({ id: band.id }).from(band).where(eq(band.saleId, row.id))).map((b) => b.id);
  // The entry's stays: the ones it paid for (a Golden Ticket child left with us), and any worn on its bands.
  const stays = await tx
    .select({ id: checkin.id, status: checkin.status, service: checkin.service })
    .from(checkin)
    .where(
      and(
        eq(checkin.operatorId, row.operatorId),
        bandIds.length > 0 ? sql`(${checkin.saleId} = ${row.id} or ${inArray(checkin.bandId, bandIds)})` : eq(checkin.saleId, row.id),
      ),
    );
  if (stays.some((s) => s.status === 'in_park' && (s.service === 'drop_off' || s.service === 'nanny'))) {
    throw errors.conflict(ENTRY_UNDO_REFUSALS.CHILD_CHECKED_IN.code, ENTRY_UNDO_REFUSALS.CHILD_CHECKED_IN.message);
  }
  if (stays.length > 0) {
    // An order taken against one of these stays' bands (`holder.checkinId`) and still not paid.
    const open = await tx
      .select({ id: sale.id })
      .from(sale)
      .innerJoin(saleLine, eq(saleLine.saleId, sale.id))
      .where(
        and(
          eq(sale.operatorId, row.operatorId),
          eq(sale.status, 'tendering'),
          inArray(sql<string>`${saleLine.payload}->'holder'->>'checkinId'`, stays.map((s) => s.id)),
        ),
      )
      .limit(1);
    if (open.length > 0) throw errors.conflict(ENTRY_UNDO_REFUSALS.UNPAID_ORDERS.code, ENTRY_UNDO_REFUSALS.UNPAID_ORDERS.message);
  }

  const used = await usedVouchersOf(tx, row);
  if (used.some((v) => v.definitionCode !== GOLDEN_TICKET_DEFINITION_CODE)) {
    throw errors.conflict(ENTRY_UNDO_REFUSALS.OTHER_VOUCHER.code, ENTRY_UNDO_REFUSALS.OTHER_VOUCHER.message);
  }
}

async function usedVouchersOf(db: Exec, row: Pick<SaleRow, 'id' | 'operatorId'>) {
  return db
    .select({ id: voucher.id, code: voucher.code, definitionCode: voucherDefinition.code, redeemedAt: voucher.redeemedAt })
    .from(voucher)
    .innerJoin(voucherDefinition, eq(voucherDefinition.id, voucher.voucherDefinitionId))
    .where(and(eq(voucher.saleId, row.id), eq(voucher.operatorId, row.operatorId), eq(voucher.status, 'redeemed')));
}

/**
 * The entry's Golden Tickets redeemed by their code, unused again: status
 * `issued`, the redemption stamps cleared, and a `released` row with reason
 * `entry_undone` after its `consumed` one on the append-only ledger. The code
 * can then be redeemed again. Answers what was given back, for the undo's one
 * audit record.
 */
export async function returnGoldenTicketsOfEntry(
  tx: Tx,
  actor: { accountId: string; requestId?: string | null },
  row: Pick<SaleRow, 'id' | 'operatorId' | 'branchId' | 'stationId'>,
  stationId: string | null,
  now: Date,
): Promise<{ voucherId: string; code: string; redeemedAt: string | null }[]> {
  const used = (await usedVouchersOf(tx, row)).filter((v) => v.definitionCode === GOLDEN_TICKET_DEFINITION_CODE);
  const back: { voucherId: string; code: string; redeemedAt: string | null }[] = [];
  for (const v of used) {
    const freed = await tx
      .update(voucher)
      .set({
        status: 'issued',
        redeemedAt: null,
        redeemedByAccountId: null,
        redeemedBranchId: null,
        redeemedStationId: null,
        saleId: null,
        updatedAt: now,
      })
      .where(and(eq(voucher.id, v.id), eq(voucher.status, 'redeemed'), eq(voucher.saleId, row.id)))
      .returning({ id: voucher.id });
    if (freed.length === 0) continue;
    await tx.insert(voucherRedemption).values({
      id: newId(),
      operatorId: row.operatorId,
      voucherId: v.id,
      kind: 'released',
      reason: 'entry_undone',
      saleId: row.id,
      branchId: row.branchId,
      stationId: stationId ?? row.stationId,
      accountId: actor.accountId,
      requestId: actor.requestId ?? null,
      occurredAt: now,
    });
    back.push({ voucherId: v.id, code: v.code, redeemedAt: v.redeemedAt?.toISOString() ?? null });
  }
  return back;
}

/** The entry's lines sold on a collected paper ticket: recorded as handed back by the undo. */
export function paperTicketsOf(
  lines: readonly { id: string; label: string; quantity: number; payload: unknown }[],
): { saleLineId: string; label: string; quantity: number }[] {
  return lines
    .filter((l) => (l.payload as { campaign?: { voucherCollected?: unknown } } | null)?.campaign?.voucherCollected === true)
    .map((l) => ({ saleLineId: l.id, label: l.label, quantity: l.quantity }));
}
