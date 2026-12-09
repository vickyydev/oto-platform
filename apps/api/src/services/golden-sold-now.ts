import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { saleLine, voucher, voucherDefinition, voucherRedemption, voucherSaleItem } from '@oto/db';
import { GOLDEN_TICKET_DEFINITION_CODE, newId } from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import type { Exec, Tx } from './tx';

/**
 * SCRUM-1203 — SELL AND ENTER NOW: a Golden Ticket bought and used on the
 * same sale.
 *
 * The family pays the Golden Ticket's price and goes in at once. One sale
 * carries both: the Golden Ticket gift item (a shop line, priced, taxed and
 * counted as revenue exactly as when it is sold for another day) and the
 * Golden Ticket Entry line (฿0, the entry it gives), marked `goldenSoldNow`.
 *
 *   - AT COMMIT (`assertGoldenSoldNow`, from `priceCart`): every line marked
 *     `goldenSoldNow` is a Golden Ticket Entry line, and the cart carries one
 *     unit of the Golden Ticket gift item for each, or nothing is saved.
 *     Such a line needs no "Golden Ticket collected" tick: the ticket is the
 *     one bought on this sale (`assertCampaignLine`).
 *   - AT CLOSE (`useGoldenTicketsSoldNow`, right after `issueSaleVouchers`
 *     minted the sale's codes, in the same transaction): one Golden Ticket
 *     voucher this sale minted is used up by this same sale for each such
 *     entry, as the till uses up any voucher (status `redeemed`, a `consumed`
 *     redemption row, `voucher.redeem` audit). Nothing redeemable is left
 *     behind, and the slip that would print the code is never printed (the
 *     receipt reads only the codes still `issued`).
 *   - ONCE, however often the close runs: a replay counts the codes this sale
 *     already used and uses only the shortfall.
 */

/** The cart lines this file reads: the line's id and its `goldenSoldNow` mark. */
export interface GoldenSoldNowLine {
  id: string;
  goldenSoldNow?: boolean;
  /** The till rings the Golden Ticket itself up as an add-on of its entry line. */
  addOns?: readonly { id: string; quantity: number }[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The refusal the till names when the gift item is missing from the cart. */
export const GOLDEN_SOLD_NOW_WITHOUT_TICKET = 'GOLDEN_SOLD_NOW_WITHOUT_TICKET';

/** The refusal of a refund that names only part of a sell-and-enter-now sale. */
export const GOLDEN_SOLD_NOW_REFUND_WHOLE = 'GOLDEN_SOLD_NOW_REFUND_WHOLE';

/**
 * SCRUM-1203 — A SELL-AND-ENTER-NOW SALE IS REFUNDED WHOLE, OR NOT AT ALL.
 *
 * Its Golden Ticket was used up by its own entry, so the gift line and the
 * entry line are one thing: an items refund that names one of them without
 * naming every line still on the sale is refused in plain words, having
 * written nothing (even when that one line carries all the money: staff are
 * told to use the whole-sale refund). The whole-sale refund goes through
 * (`voidSoldVouchersForRefund` then voids the code used here), and a refund
 * of the sale's other lines is untouched.
 */
export async function assertGoldenSoldNowRefundWhole(
  db: Exec,
  saleRow: { id: string; operatorId: string },
  picked: readonly { productId: string | null; payload: unknown }[],
  picksEveryLine: boolean,
): Promise<void> {
  if (picksEveryLine || picked.length === 0) return;
  const usedHere = await db
    .select({ definitionId: voucher.voucherDefinitionId })
    .from(voucher)
    .where(
      and(
        eq(voucher.issuedSaleId, saleRow.id),
        eq(voucher.operatorId, saleRow.operatorId),
        eq(voucher.saleId, saleRow.id),
        eq(voucher.status, 'redeemed'),
      ),
    );
  if (usedHere.length === 0) return;
  const giftItems = new Set(
    (
      await db
        .select({ productId: voucherSaleItem.productId })
        .from(voucherSaleItem)
        .where(
          and(
            eq(voucherSaleItem.operatorId, saleRow.operatorId),
            inArray(voucherSaleItem.voucherDefinitionId, [...new Set(usedHere.map((v) => v.definitionId))]),
          ),
        )
    ).map((r) => r.productId),
  );
  const soldNowEntry = (payload: unknown): boolean =>
    (payload as { campaign?: { goldenSoldNow?: unknown } } | null)?.campaign?.goldenSoldNow === true;
  if (picked.some((l) => (l.productId !== null && giftItems.has(l.productId)) || soldNowEntry(l.payload))) {
    throw errors.conflict(
      GOLDEN_SOLD_NOW_REFUND_WHOLE,
      'This Golden Ticket was bought and used on this same sale. Refund the whole sale to undo it: the money goes back and the wristbands are switched off.',
    );
  }
}

/** The shop items that sell the Golden Ticket, among these product ids. */
async function goldenGiftProducts(db: Exec, operatorId: string, productIds: string[]): Promise<Set<string>> {
  if (productIds.length === 0) return new Set();
  const rows = await db
    .select({ productId: voucherSaleItem.productId })
    .from(voucherSaleItem)
    .innerJoin(voucherDefinition, eq(voucherDefinition.id, voucherSaleItem.voucherDefinitionId))
    .where(
      and(
        eq(voucherSaleItem.operatorId, operatorId),
        eq(voucherDefinition.code, GOLDEN_TICKET_DEFINITION_CODE),
        inArray(voucherSaleItem.productId, productIds),
      ),
    );
  return new Set(rows.map((r) => r.productId));
}

/**
 * Refuse a cart whose `goldenSoldNow` entries are not each paid by a unit of
 * the Golden Ticket gift item on the same cart. `goldenLineIds` are the cart
 * lines whose package is a Golden Ticket Entry option.
 */
export async function assertGoldenSoldNow(
  db: Exec,
  operatorId: string,
  lines: readonly GoldenSoldNowLine[],
  goldenLineIds: ReadonlySet<string>,
  items: readonly { productId: string; quantity: number }[],
): Promise<void> {
  const soldNow = lines.filter((l) => l.goldenSoldNow === true);
  if (soldNow.length === 0) return;
  for (const line of soldNow) {
    if (!goldenLineIds.has(line.id)) {
      throw errors.badRequest('Only a Golden Ticket Entry can be sold and entered now', { cartLineId: line.id });
    }
  }
  // The Golden Ticket on the cart: a shop line, or an add-on of a ticket line (as the till rings it).
  const sold = [
    ...items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
    ...lines.flatMap((l) => (l.addOns ?? []).map((a) => ({ productId: a.id, quantity: a.quantity }))),
  ].filter((u) => UUID_RE.test(u.productId));
  const gifts = await goldenGiftProducts(db, operatorId, [...new Set(sold.map((u) => u.productId))]);
  const units = sold.filter((u) => gifts.has(u.productId)).reduce((sum, u) => sum + Math.max(0, u.quantity), 0);
  if (units < soldNow.length) {
    throw errors.conflict(
      GOLDEN_SOLD_NOW_WITHOUT_TICKET,
      'Sell and enter now needs the Golden Ticket itself on the same sale, one for each child. Nothing was saved.',
      { entries: soldNow.length, goldenTickets: units },
    );
  }
}

/**
 * Use up, on this sale, one Golden Ticket voucher it minted for each entry it
 * rang up as sold and entered now. Returns the ids used up by this run.
 */
export async function useGoldenTicketsSoldNow(
  tx: Tx,
  saleRow: { id: string; operatorId: string; branchId: string; stationId: string },
  actor: { accountId: string | null; requestId?: string | null },
  now: Date,
): Promise<string[]> {
  const entries = await tx
    .selectDistinct({ cartLineId: saleLine.cartLineId })
    .from(saleLine)
    .where(
      and(
        eq(saleLine.saleId, saleRow.id),
        sql`(${saleLine.payload} -> 'campaign' ->> 'goldenSoldNow') = 'true'`,
      ),
    );
  if (entries.length === 0) return [];
  const goldenTypes = (
    await tx
      .select({ id: voucherDefinition.id })
      .from(voucherDefinition)
      .where(and(eq(voucherDefinition.operatorId, saleRow.operatorId), eq(voucherDefinition.code, GOLDEN_TICKET_DEFINITION_CODE)))
  ).map((d) => d.id);
  if (goldenTypes.length === 0) return [];
  const minted = await tx
    .select()
    .from(voucher)
    .where(
      and(
        eq(voucher.issuedSaleId, saleRow.id),
        eq(voucher.operatorId, saleRow.operatorId),
        inArray(voucher.voucherDefinitionId, goldenTypes),
      ),
    )
    .orderBy(asc(voucher.issuedAt), asc(voucher.id))
    .for('update');
  const usedHere = minted.filter((v) => v.status === 'redeemed' && v.saleId === saleRow.id).length;
  const unused = minted.filter((v) => v.status === 'issued' && !v.heldSaleId);
  const toUse = unused.slice(0, Math.max(0, entries.length - usedHere));
  const used: string[] = [];
  for (const v of toUse) {
    const [row] = await tx
      .update(voucher)
      .set({
        status: 'redeemed',
        redeemedAt: now,
        redeemedByAccountId: actor.accountId,
        redeemedBranchId: saleRow.branchId,
        redeemedStationId: saleRow.stationId,
        saleId: saleRow.id,
        updatedAt: now,
      })
      .where(and(eq(voucher.id, v.id), eq(voucher.status, 'issued')))
      .returning({ id: voucher.id });
    if (!row) continue;
    await tx.insert(voucherRedemption).values({
      id: newId(),
      operatorId: saleRow.operatorId,
      voucherId: v.id,
      kind: 'consumed',
      saleId: saleRow.id,
      branchId: saleRow.branchId,
      stationId: saleRow.stationId,
      accountId: actor.accountId,
      requestId: actor.requestId ?? null,
      occurredAt: now,
    });
    await audit.record(tx, {
      actorAccountId: actor.accountId,
      operatorId: saleRow.operatorId,
      branchId: saleRow.branchId,
      action: 'voucher.redeem',
      entityType: 'voucher',
      entityId: v.id,
      requestId: actor.requestId ?? null,
      before: { status: 'issued', issuedSaleId: saleRow.id },
      // The code is a bearer credential: its last four only.
      after: {
        status: 'redeemed',
        codeLast4: v.code.slice(-4),
        saleId: saleRow.id,
        branchId: saleRow.branchId,
        stationId: saleRow.stationId,
        soldAndEnteredNow: true,
        redeemedAt: now.toISOString(),
      },
    });
    used.push(row.id);
  }
  return used;
}
