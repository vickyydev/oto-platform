import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { band, branch, refund, sale, saleAddition, saleLine } from '@oto/db';
import { businessDate, newId, parseDayStart } from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import { withoutRemovedSocks } from './sale-free-socks';
import type { ActorContext } from './sale';
import type { Exec, Tx } from './tx';

/**
 * SCRUM-1204 — "EDIT ORDER": A SALE ADDED TO A PAID ORDER.
 *
 * A paid sale is frozen. Adding a ticket, a person, food or a shop item to it
 * is an ORDINARY sale of its own — written, paid and banded the ordinary way,
 * so its wristbands are only the people it adds — and this row says which
 * order it belongs to. Replace an item is the existing item refund on the
 * source, then the same addition. Nothing here touches the source sale, its
 * lines or its bands.
 */

/** The orders a sale may be added to: paid ones, including one refunded down to nothing (a replacement). */
const SOURCE_STATUSES = new Set(['finalised', 'refunded']);
/** The added sales History shows: paid ones. A cart still at the tender or abandoned is not part of the order yet. */
const SHOWN_STATUSES = ['finalised', 'refunded'] as const;

type SaleRow = typeof sale.$inferSelect;

// Only an adult admission still valid on this visit can accompany another child.
export async function originalOrderHasAdult(db: Exec, operatorId: string, branchId: string, sourceSaleId: string, memberId?: string | null) {
  const [original] = await db.select({ date: sale.businessDate, memberId: sale.memberId,
    timezone: branch.timezone, dayStart: branch.businessDayStart }).from(sale)
    .innerJoin(branch, eq(branch.id, sale.branchId))
    .where(and(eq(sale.id, sourceSaleId), eq(sale.operatorId, operatorId), eq(sale.branchId, branchId),
      eq(sale.status, 'finalised'))).limit(1).for('share');
  if (!original || original.date !== businessDate(new Date(), original.timezone, parseDayStart(original.dayStart))) return false;
  if (memberId !== undefined && original.memberId && original.memberId !== memberId) return false;
  const adults = await db.select({ id: saleLine.id, quantity: saleLine.quantity }).from(saleLine)
    .where(and(eq(saleLine.saleId, sourceSaleId), inArray(saleLine.kind, ['adults_paid', 'adults_free'])));
  if (!adults.length) return false;
  const refunds = await db.select({ lines: refund.lines }).from(refund).where(eq(refund.saleId, sourceSaleId));
  const bands = await db.select({ line: band.saleLineId, status: band.status }).from(band)
    .where(and(eq(band.saleId, sourceSaleId), eq(band.kind, 'adult')));
  return adults.some(adult => {
    const returned = refunds.flatMap(r => r.lines ?? []).filter(row => row.saleLineId === adult.id && !row.restockOnly)
      .reduce((sum, row) => sum + row.quantity, 0);
    const issued = bands.filter(row => row.line === adult.id);
    return adult.quantity > returned && (!issued.length || issued.some(row => row.status === 'active'));
  });
}

async function saleOf(db: Exec, actor: ActorContext, id: string): Promise<SaleRow> {
  const [row] = await db.select().from(sale).where(and(eq(sale.id, id), eq(sale.operatorId, actor.operatorId))).limit(1);
  if (!row) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed?.(row.branchId);
  return row;
}

function additionView(row: typeof saleAddition.$inferSelect) {
  return {
    id: row.id,
    sourceSaleId: row.sourceSaleId,
    addedSaleId: row.addedSaleId,
    createdAt: row.createdAt.toISOString(),
  };
}

export interface LinkAddedSaleInput {
  actionId: string;
  addedSaleId: string;
}

/**
 * Record that `addedSaleId` was added to `sourceSaleId`. Written by the till
 * right after the added sale is written; replays by actionId and by the added
 * sale (one added sale belongs to one order).
 */
export async function linkAddedSale(tx: Tx, actor: ActorContext, sourceSaleId: string, input: LinkAddedSaleInput) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${actor.operatorId}:sale-addition:${input.addedSaleId}`}, 0))`);
  const source = await saleOf(tx, actor, sourceSaleId);
  const added = await saleOf(tx, actor, input.addedSaleId);
  const [byAction] = await tx.select().from(saleAddition)
    .where(and(eq(saleAddition.operatorId, actor.operatorId), eq(saleAddition.actionId, input.actionId))).limit(1);
  const [byAdded] = await tx.select().from(saleAddition).where(eq(saleAddition.addedSaleId, added.id)).limit(1);
  const already = byAction ?? byAdded;
  if (already) {
    if (already.sourceSaleId !== source.id || already.addedSaleId !== added.id) {
      throw errors.conflict('SALE_ADDITION_ALREADY_LINKED', 'That sale is already recorded as part of another order.');
    }
    return { addition: additionView(already), replay: true };
  }
  if (source.id === added.id) throw errors.conflict('SALE_ADDITION_SAME_SALE', 'A sale cannot be added to itself.');
  if (!SOURCE_STATUSES.has(source.status)) {
    throw errors.conflict('SALE_ADDITION_SOURCE_NOT_PAID', 'Only a paid order can have something added to it.');
  }
  if (added.branchId !== source.branchId) {
    throw errors.conflict('SALE_ADDITION_OTHER_PARK', 'The added sale was rung up at another park.');
  }
  if (added.status === 'voided') {
    throw errors.conflict('SALE_ADDITION_VOIDED', 'That sale was cancelled, so it is not added to the order.');
  }
  const [parent] = await tx.select({ id: saleAddition.id }).from(saleAddition).where(eq(saleAddition.addedSaleId, source.id)).limit(1);
  if (parent) {
    throw errors.conflict('SALE_ADDITION_SOURCE_IS_ADDED', 'Add to the original order, not to a sale that was added to it.');
  }
  const id = newId();
  const [row] = await tx.insert(saleAddition).values({
    id, operatorId: actor.operatorId, branchId: source.branchId, sourceSaleId: source.id, addedSaleId: added.id,
    actionId: input.actionId, createdByAccountId: actor.accountId,
  }).returning();
  if (!row) throw new Error('The added sale was not linked');
  await audit.record(tx, {
    actorAccountId: actor.accountId, operatorId: actor.operatorId, branchId: source.branchId, requestId: actor.requestId,
    actionId: input.actionId, action: 'sale.addition.link', entityType: 'sale_addition', entityId: id,
    after: { sourceSaleId: source.id, addedSaleId: added.id },
  });
  return { addition: additionView(row), replay: false };
}

/** Lines of the sales named, as History lists them: what was bought and how many. */
async function itemsOf(db: Exec, saleIds: string[]) {
  if (!saleIds.length) return new Map<string, { label: string; quantity: number }[]>();
  const rows = await withoutRemovedSocks(db, await db.select().from(saleLine)
    .where(inArray(saleLine.saleId, saleIds)).orderBy(asc(saleLine.lineNo)));
  const out = new Map<string, { label: string; quantity: number }[]>();
  for (const row of rows) {
    const list = out.get(row.saleId) ?? [];
    const same = list.find((item) => item.label === row.label);
    if (same) same.quantity += row.quantity;
    else list.push({ label: row.label, quantity: row.quantity });
    out.set(row.saleId, list);
  }
  return out;
}

/**
 * Both directions for one sale: the paid sales added to it, and — when it
 * was itself added — the order it belongs to.
 */
export async function readSaleAdditions(db: Exec, actor: ActorContext, saleId: string) {
  const current = await saleOf(db, actor, saleId);
  const [parentLink] = await db.select().from(saleAddition).where(eq(saleAddition.addedSaleId, current.id)).limit(1);
  let addedTo: null | { saleId: string; receiptNumber: string | null; status: string; finalisedAt: string | null } = null;
  if (parentLink) {
    const [parent] = await db.select().from(sale).where(eq(sale.id, parentLink.sourceSaleId)).limit(1);
    if (parent) {
      addedTo = { saleId: parent.id, receiptNumber: parent.receiptNumber, status: parent.status,
        finalisedAt: parent.finalisedAt?.toISOString() ?? null };
    }
  }
  const links = await db.select().from(saleAddition).where(eq(saleAddition.sourceSaleId, current.id))
    .orderBy(asc(saleAddition.createdAt));
  const addedRows = links.length
    ? await db.select().from(sale).where(and(inArray(sale.id, links.map((link) => link.addedSaleId)),
      inArray(sale.status, [...SHOWN_STATUSES])))
    : [];
  const items = await itemsOf(db, addedRows.map((row) => row.id));
  const rowOf = new Map(addedRows.map((row) => [row.id, row]));
  const added = links.flatMap((link) => {
    const row = rowOf.get(link.addedSaleId);
    if (!row) return [];
    return [{
      saleId: row.id,
      receiptNumber: row.receiptNumber,
      status: row.status,
      finalisedAt: row.finalisedAt?.toISOString() ?? null,
      totalSatang: row.grossSatang,
      refundedSatang: row.refundedSatang,
      items: items.get(row.id) ?? [],
    }];
  });
  return { addedTo, added, originalHasAdult: await originalOrderHasAdult(db, actor.operatorId, current.branchId, addedTo?.saleId ?? current.id) };
}
