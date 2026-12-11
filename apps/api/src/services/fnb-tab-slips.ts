import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { prepSlipPrint, sale, saleLine, station } from '@oto/db';
import { clockOf, newId, prepSlipTargets, prepSlipTitle, refundPrepSlips, salePrepDocument, salePrintRequests, wallClockMinutesInTz } from '@oto/shared';
import { errors } from '../lib/errors';
import type { TabActor } from './fnb-tab-read';
import type { PrepSlipTarget, RefundPrepSlipsInput } from './prep-slips';
import { salePrintSnapshotOf, writeJob } from './sale-printing';
import type { Tx } from './tx';

type Counter = typeof station.$inferSelect;

/** Send a paid tab's corrections to the counters and pickup numbers that actually received the food. */
export async function tabRefundTargets(tx: Tx, input: RefundPrepSlipsInput, byName: string | null) {
  const original = alias(saleLine, 'tab_original_line');
  const links = await tx.select({ billLine: saleLine.id, sourceLine: original.id, sourceId: original.saleId })
    .from(saleLine).innerJoin(original, eq(original.id, saleLine.fnbTabSourceLineId)).where(eq(saleLine.saleId, input.saleRow.id));
  const sources = [...new Set(links.map(l => l.sourceId))];
  if (!sources.length) return [];
  const originals = await tx.select({ slip: prepSlipPrint, order: sale, counter: station }).from(prepSlipPrint)
    .innerJoin(sale, eq(sale.id, prepSlipPrint.saleId)).innerJoin(station, eq(station.id, sale.stationId))
    .where(and(inArray(prepSlipPrint.saleId, sources), eq(prepSlipPrint.source, 'fnb_tab'), eq(prepSlipPrint.variant, 'order'), isNotNull(prepSlipPrint.printJobId)));
  const result: { saleId: string; targets: PrepSlipTarget[] }[] = [];
  for (const saleId of sources) {
    const sent = originals.filter(row => row.order.id === saleId);
    if (!sent[0]) continue;
    const translate = (ids: readonly string[]) => links.filter(l => l.sourceId === saleId && ids.includes(l.billLine)).map(l => l.sourceLine);
    const coveredLineIds = translate(input.refund.coveredLineIds);
    if (!input.refund.full && !coveredLineIds.length) continue;
    const snapshot = await salePrintSnapshotOf(tx, sent[0].order);
    const slips = refundPrepSlips({ snapshot, time: clockOf(wallClockMinutesInTz(input.now, sent[0].order.timezone)),
      refund: { ...input.refund, coveredLineIds, earlierLineIds: translate(input.refund.earlierLineIds), byName } });
    const targets: PrepSlipTarget[] = [];
    for (const target of prepSlipTargets(slips)) {
      const routed = sent.find(row => row.slip.station === target.station);
      if (!routed) continue;
      const { orderRef } = routed.slip.document as { orderRef: string };
      targets.push({ ...target, document: { ...target.document, orderRef }, stationRow: routed.counter });
    }
    if (targets.length) result.push({ saleId, targets });
  }
  return result;
}

async function queueSlip(tx: Tx, actor: TabActor, counter: Counter, slip: typeof prepSlipPrint.$inferSelect, now: Date, copy: boolean) {
  if (!counter.boxId) return;
  const job = await writeJob(tx, { operatorId: actor.operatorId, branchId: actor.branchId, saleId: slip.saleId,
    stationRow: counter, actorAccountId: actor.accountId, requestId: actor.requestId, actionId: newId(), now },
  { kind: slip.station === 'kitchen' ? 'kitchen_ticket' : 'bar_ticket', subjectType: 'prep_slip', subjectId: slip.id,
    ...(copy ? { reprintOf: slip.printJobId, reprintReason: 'F&B tab prep slip reprint' } : {}) }, 0);
  if (job.status === 'queued') {
    await tx.update(prepSlipPrint).set({ printJobId: job.id, status: 'printed', printedAt: now }).where(eq(prepSlipPrint.id, slip.id));
  }
}

export async function prepareTabSlips(tx: Tx, actor: TabActor, source: typeof sale.$inferSelect, counter: Counter,
  reference: string, now: Date, cancelReason?: string) {
  const snapshot = await salePrintSnapshotOf(tx, source);
  const variant = cancelReason ? 'void' : 'order';
  for (const request of salePrintRequests(snapshot)) {
    if (request.kind !== 'kitchen_ticket' && request.kind !== 'bar_ticket') continue;
    const target = request.kind === 'kitchen_ticket' ? 'kitchen' : 'bar';
    const original = salePrepDocument(snapshot, target);
    const document = { ...original, orderRef: original.orderRef === reference ? reference : `${reference} / ${original.orderRef}`,
      ...(cancelReason ? { variant, title: prepSlipTitle(target, 'void'), details: [cancelReason] } : {}) };
    const [slip] = await tx.insert(prepSlipPrint).values({ id: newId(), source: 'fnb_tab', saleId: source.id,
      operatorId: actor.operatorId, branchId: actor.branchId, station: target, variant, document, status: 'no_printer',
      requestedByAccountId: actor.accountId }).returning();
    await queueSlip(tx, actor, counter, slip!, now, false);
  }
}

export async function retryTabSlip(tx: Tx, actor: TabActor, saleId: string, slipId: string, now: Date) {
  const [slip] = await tx.select().from(prepSlipPrint).where(and(eq(prepSlipPrint.id, slipId),
    eq(prepSlipPrint.source, 'fnb_tab'), eq(prepSlipPrint.saleId, saleId), eq(prepSlipPrint.branchId, actor.branchId),
    eq(prepSlipPrint.operatorId, actor.operatorId))).for('update');
  if (!slip) throw errors.notFound('F&B prep slip not found at this park');
  const [source] = await tx.select({ counter: station }).from(sale).innerJoin(station, eq(station.id, sale.stationId)).where(eq(sale.id, saleId));
  if (!source?.counter.boxId) throw errors.conflict('FNB_TAB_NO_PRINTER', 'The original food station still needs a printer connection.');
  await queueSlip(tx, actor, source.counter, slip, now, !!slip.printJobId);
}
