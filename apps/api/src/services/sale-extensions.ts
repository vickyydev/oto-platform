import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { account, auditLog, band, employee, paymentAttempt, sale, saleExtension, saleExtensionBand, saleLine, station, type ExtensionSelection } from '@oto/db';
import {
  bandShortCode, computeTaxBreakdown, EXTRA_HOUR_OPTIONS, EXTRA_HOUR_PER_CHILD_SATANG, extraHourChildBandIds, extraHourChildren, extraHourLineLabel,
  newId, PAYMENT_ATTEMPT_TAKEN_STATUSES, PRICING_ENGINE_VERSION,
} from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import { planBands } from './bands';
import { PAY_LATER_REFUSALS, supervisedOnAdmission } from './pay-later';
import { resolvePricingScope, resolveSalesChannel, saleViewOf, type ActorContext } from './sale';
import type { Exec, Tx } from './tx';

// SCRUM-797 — the owner's extra hour: 1, 2 or 3 hours at ฿300 per child per
// hour, before the branch's existing ticket tax calculation. It replaced the
// prototype's per-bracelet options (mockApi.getExtensionOptions: +30 minutes
// ฿60, +1 hour ฿100, +2 hours ฿180). No catalogue or invented expiry.
export const EXTENSION_OPTIONS = EXTRA_HOUR_OPTIONS;

/** The ledger fields of a sale line the extra hour reads ("the information in the order"). */
function extraHourLines(lines: readonly (typeof saleLine.$inferSelect)[]) {
  return lines.map((line) => ({ id: line.id, cartLineId: line.cartLineId,
    ticket: line.ticketPackageId !== null, kidCount: line.kidCount, stayHours: line.stayHours }));
}

/** "Depending on the information in the order": the children on its 1- and 2-hour tickets. */
function extraHourRule(lines: readonly (typeof saleLine.$inferSelect)[]) {
  return extraHourChildren(extraHourLines(lines));
}

type ExtensionRow = typeof saleExtension.$inferSelect;
export function extensionView(row: ExtensionRow) {
  return { id: row.id, chargeSaleId: row.chargeSaleId, optionId: row.optionId, label: row.label,
    minutesAdded: row.minutesAdded, braceletCount: row.braceletCount, amountSatang: row.amountSatang,
    selection: row.selection, status: row.status, createdAt: row.createdAt.toISOString(),
    createdByName: row.createdByName, appliedAt: row.appliedAt?.toISOString() ?? null,
    // SCRUM-1223 — given as Pay later: who and when; and a manager's "not collected".
    payLater: row.payLaterAt ? { at: row.payLaterAt.toISOString(), byName: row.payLaterByName } : null,
    notCollected: row.notCollectedAt ? { at: row.notCollectedAt.toISOString(), reason: row.notCollectedReason ?? '' } : null };
}

async function sourceOf(db: Exec, actor: ActorContext, id: string) {
  const [source] = await db.select().from(sale).where(and(eq(sale.id, id), eq(sale.operatorId, actor.operatorId))).limit(1);
  if (!source) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed?.(source.branchId);
  return source;
}

export async function readSaleExtensions(db: Exec, actor: ActorContext, sourceSaleId: string) {
  const source = await sourceOf(db, actor, sourceSaleId);
  const rows = await db.select().from(saleExtension).where(eq(saleExtension.sourceSaleId, source.id)).orderBy(asc(saleExtension.createdAt));
  const bands = await db.select().from(band).where(and(eq(band.saleId, source.id), eq(band.status, 'active'))).orderBy(asc(band.createdAt));
  const lines = await db.select().from(saleLine).where(eq(saleLine.saleId, source.id));
  // The approved History offers Add time on any admission with bracelets; a
  // part refund leaves its bracelets active, so only a whole refund (status
  // 'refunded', bracelets revoked) ends it. That also keeps an earlier
  // addition's bracelets repairable; the extra hour itself is sold only when
  // the order has children on a 1 or 2-hour ticket (SCRUM-797), and the
  // refusal is said in the platform's words.
  const open = source.status === 'finalised' && planBands(lines).length > 0;
  const rule = extraHourRule(lines);
  const eligible = open && rule.ok;
  const selected = rows.length ? await db.select().from(saleExtensionBand).where(inArray(saleExtensionBand.extensionId, rows.map((row) => row.id))) : [];
  // The 'Time added' card names the tender that took each charge, as the
  // approved History card does; money taken is read from the charge's attempts.
  const tenders = rows.length ? await db.select({ saleId: paymentAttempt.saleId, method: paymentAttempt.method, methodCode: paymentAttempt.methodCode })
    .from(paymentAttempt).where(and(inArray(paymentAttempt.saleId, rows.map((row) => row.chargeSaleId)),
      inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES])))
    .orderBy(asc(paymentAttempt.createdAt)) : [];
  const activeIds = new Set(bands.map((row) => row.id));
  // SCRUM-1223 — a Pay later still owed: its charge is open and unpaid.
  const charges = rows.length ? await db.select({ id: sale.id, status: sale.status }).from(sale)
    .where(inArray(sale.id, rows.map((row) => row.chargeSaleId))) : [];
  const openCharge = new Set(charges.filter((row) => row.status === 'tendering').map((row) => row.id));
  const supervised = eligible && await supervisedOnAdmission(db, actor.operatorId, source.id);
  // SCRUM-797 — every child on the order's 1- and 2-hour tickets is charged, so
  // each of their bracelets carries the time: the till keeps these ticked.
  const charged = new Set(extraHourChildBandIds(extraHourLines(lines), bands));
  return { options: eligible ? [...EXTENSION_OPTIONS] : [],
    children: rule.ok ? rule.children : 0,
    perChildHourSatang: EXTRA_HOUR_PER_CHILD_SATANG,
    refusal: open && !rule.ok ? { code: rule.code, message: rule.message } : null,
    // SCRUM-1223 — Pay later is offered only for a child in Drop-Off or Nanny care.
    payLater: { offered: supervised, reason: supervised ? null : PAY_LATER_REFUSALS.NOT_SUPERVISED },
    eligibleBands: open ? bands.map((row) => ({ id: row.id, shortCode: bandShortCode(row.code), kind: row.kind,
      charged: charged.has(row.id) })) : [],
    extensions: rows.map((row) => {
      const currentBandIds = selected.filter((entry) => entry.extensionId === row.id).map((entry) => entry.bandId);
      const paymentMethods = [...new Set(tenders.filter((entry) => entry.saleId === row.chargeSaleId)
        .map((entry) => entry.methodCode ?? entry.method))];
      return { ...extensionView(row), currentBandIds, paymentMethods,
        owed: Boolean(row.payLaterAt) && row.status === 'applied' && !row.notCollectedAt && openCharge.has(row.chargeSaleId),
        needsReselection: open && row.status !== 'voided' && row.selection.mode === 'bands'
          && (currentBandIds.length !== row.braceletCount || currentBandIds.some((id) => !activeIds.has(id))) };
    }) };

}

export interface CreateSaleExtensionInput {
  actionId: string;
  stationId: string;
  optionId: string;
  selection: ExtensionSelection;
}

function normalSelection(selection: ExtensionSelection): ExtensionSelection {
  return selection.mode === 'bands' ? { mode: 'bands', bandIds: [...selection.bandIds].sort() } : { mode: 'count', braceletCount: selection.braceletCount };
}

export async function createSaleExtension(tx: Tx, actor: ActorContext, sourceSaleId: string, input: CreateSaleExtensionInput, now = new Date()) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${actor.operatorId}:extension:${input.actionId}`}, 0))`);
  // Serialise two presses on the admission; a second pending charge would
  // otherwise give staff two balances to collect after a lost response.
  const [source] = await tx.select().from(sale).where(and(eq(sale.id, sourceSaleId), eq(sale.operatorId, actor.operatorId))).for('update').limit(1);
  if (!source) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed?.(source.branchId);
  const selection = normalSelection(input.selection);
  const [already] = await tx.select().from(saleExtension).where(and(eq(saleExtension.operatorId, actor.operatorId), eq(saleExtension.actionId, input.actionId))).limit(1);
  if (already) {
    const [charge] = await tx.select().from(sale).where(eq(sale.id, already.chargeSaleId)).limit(1);
    if (!charge || already.sourceSaleId !== source.id || already.optionId !== input.optionId || charge.stationId !== input.stationId || JSON.stringify(already.selection) !== JSON.stringify(selection)) {
      throw errors.conflict('ACTION_ID_REUSED', 'That action already recorded a different time extension.');
    }
    return { extension: extensionView(already), sale: await saleViewOf(tx, charge), replay: true };
  }
  if (source.status !== 'finalised') throw errors.conflict('EXTENSION_SOURCE_UNAVAILABLE', 'Extra time needs a finalised admission that has not been wholly refunded.');
  const [pending] = await tx.select({ chargeSaleId: saleExtension.chargeSaleId }).from(saleExtension)
    .where(and(eq(saleExtension.sourceSaleId, source.id), eq(saleExtension.status, 'pending'))).limit(1);
  if (pending) throw errors.conflict('EXTENSION_PENDING', 'Finish or void this admission’s pending time extension first.', pending);
  const option = EXTENSION_OPTIONS.find((row) => row.id === input.optionId);
  if (!option) throw errors.badRequest('Choose an available time extension.');
  const originalLines = await tx.select().from(saleLine).where(eq(saleLine.saleId, source.id));
  const originalCount = planBands(originalLines).length;
  if (originalCount === 0) throw errors.conflict('EXTENSION_NO_BRACELETS', 'This sale has no admission bracelets to extend.');
  // SCRUM-797 — charged per child on the order's 1- and 2-hour tickets; a
  // Full Day pass and an order with no child are refused before any charge.
  const rule = extraHourRule(originalLines);
  if (!rule.ok) throw errors.conflict(rule.code, rule.message);
  const children = rule.children;
  const allBands = await tx.select().from(band).where(eq(band.saleId, source.id)).for('update');
  const active = allBands.filter((row) => row.status === 'active');
  const count = selection.mode === 'bands' ? selection.bandIds.length : selection.braceletCount;
  if (!Number.isInteger(count) || count < 1 || count > originalCount) throw errors.badRequest('Choose between one and the original number of bracelets.');
  if (selection.mode === 'bands') {
    if (new Set(selection.bandIds).size !== count || selection.bandIds.some((id) => !active.some((row) => row.id === id))) {
      throw errors.conflict('EXTENSION_BAND_UNAVAILABLE', 'Select distinct active bands belonging to this admission.');
    }
  } else if (count > active.length) {
    throw errors.conflict('EXTENSION_BAND_UNAVAILABLE', 'The quantity exceeds the active bracelets on this admission.');
  }
  const [counter] = await tx.select().from(station).where(eq(station.id, input.stationId)).limit(1);
  if (!counter || counter.operatorId !== actor.operatorId || counter.branchId !== source.branchId || counter.archivedAt) throw errors.notFound('Active counter not found at this park');
  if (counter.kind !== 'till' || !counter.codePrefix) throw errors.badRequest('Extra time must be charged at a ticket till with a receipt prefix.');
  resolveSalesChannel(counter, 'till');
  const scope = await resolvePricingScope(tx, source.branchId, actor.operatorId, now);
  // hours × children × ฿300: the option's unit is one child's price for its
  // hours. The bracelets chosen below carry the added time; they never change
  // the money, which follows the order. The till keeps every charged child's
  // bracelet ticked (`charged` on the read); whether an extra hour can be
  // bought for only some of the children is the owner's open question.
  const base = option.unitSatang * children;
  const tax = computeTaxBreakdown([{ category: 'tickets', base }], 0, scope.taxConfig);
  const category = tax.categories[0]!;
  const net = tax.grandTotal - tax.serviceChargeTotal - tax.inclusiveTaxTotal - tax.exclusiveTaxTotal;
  const chargeId = newId();
  const extensionId = newId();
  const [charge] = await tx.insert(sale).values({
    id: chargeId, operatorId: actor.operatorId, branchId: source.branchId,
    stationId: counter.id, boxId: counter.boxId, businessDate: scope.businessDate,
    businessDayStart: scope.businessDayStart, timezone: scope.timezone, occurredAt: now,
    origin: 'cloud', clockTrust: 'trusted', salesChannel: 'till', actionId: `time-extension:${input.actionId}`,
    createdByAccountId: actor.accountId, memberId: source.memberId, customerTier: source.customerTier,
    pricingMode: scope.pricingMode, pricingModeReason: scope.pricingModeReason,
    holidayId: scope.holidayId, holidayName: scope.holidayName, engineVersion: PRICING_ENGINE_VERSION,
    taxConfig: scope.taxConfig, taxBreakdown: tax, subtotalSatang: base, netSatang: net,
    serviceChargeSatang: tax.serviceChargeTotal, taxInclusiveSatang: tax.inclusiveTaxTotal,
    taxExclusiveSatang: tax.exclusiveTaxTotal, grossSatang: tax.grandTotal, status: 'tendering',
    note: `Extra play for ${source.receiptNumber ?? source.id}`,
  }).returning();
  if (!charge) throw new Error('Time extension charge was not recorded');
  // An addon is a priced line without new admission participants. Its ticket
  // tax/revenue classification is explicit; product/package IDs stay empty,
  // so it grants no new bands, stock, food or stored value. One unit per
  // child, each unit one child's hours: the receipt reads "3 Extra hour x 2".
  await tx.insert(saleLine).values({ id: newId(), saleId: charge.id, operatorId: actor.operatorId,
    branchId: source.branchId, businessDate: scope.businessDate, lineNo: 1, cartLineId: newId(), kind: 'addon',
    componentKey: 'time_extension', label: extraHourLineLabel(option.hours), revenueCategory: 'tickets', taxableCategory: 'tickets',
    quantity: children, unitSatang: option.unitSatang, baseSatang: base, netSatang: net,
    serviceChargeSatang: tax.serviceChargeTotal, taxSatang: tax.inclusiveTaxTotal + tax.exclusiveTaxTotal,
    taxMode: category.taxMode, taxRateBp: Math.round(category.taxPercent * 100), taxRateId: category.taxRateId ?? null,
    taxName: category.taxName ?? null, grossSatang: tax.grandTotal, customerTier: source.customerTier,
    payload: { extensionId, sourceSaleId: source.id, minutesAdded: option.minutes, hours: option.hours, children,
      perChildHourSatang: EXTRA_HOUR_PER_CHILD_SATANG, perChildSatang: option.unitSatang } });
  const [person] = await tx.select({ name: employee.name }).from(account).leftJoin(employee, eq(employee.id, account.employeeId)).where(eq(account.id, actor.accountId)).limit(1);
  const [extension] = await tx.insert(saleExtension).values({ id: extensionId, operatorId: actor.operatorId,
    branchId: source.branchId, sourceSaleId: source.id, chargeSaleId: charge.id, actionId: input.actionId,
    optionId: option.id, label: option.label, minutesAdded: option.minutes, braceletCount: count,
    amountSatang: tax.grandTotal, selection, createdAt: now, createdByAccountId: actor.accountId,
    createdByName: person?.name ?? null }).returning();
  if (!extension) throw new Error('Time extension was not recorded');
  if (selection.mode === 'bands') await tx.insert(saleExtensionBand).values(selection.bandIds.map((bandId) => ({ id: newId(), extensionId, bandId, minutesAdded: option.minutes })));
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: actor.operatorId, branchId: source.branchId,
    requestId: actor.requestId, actionId: input.actionId, action: 'sale.extension.create', entityType: 'sale_extension', entityId: extensionId,
    after: { sourceSaleId: source.id, chargeSaleId: charge.id, optionId: option.id, hours: option.hours, children,
      braceletCount: count, amountSatang: tax.grandTotal, selection } });
  return { extension: extensionView(extension), sale: await saleViewOf(tx, charge), replay: false };
}

/** Repairs credential identity only; money, quantity, duration and original
 * selection remain frozen on the existing charge. */
export async function reselectExtensionBands(tx: Tx, actor: ActorContext, sourceSaleId: string, extensionId: string,
  input: { actionId: string; stationId: string; bandIds: string[] }) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${actor.operatorId}:extension-reselect:${input.actionId}`}, 0))`);
  await sourceOf(tx, actor, sourceSaleId);
  const [source] = await tx.select().from(sale).where(eq(sale.id, sourceSaleId)).for('update');
  if (!source) throw errors.notFound('Sale not found');
  const [extension] = await tx.select().from(saleExtension).where(and(eq(saleExtension.id, extensionId), eq(saleExtension.sourceSaleId, source.id))).for('update');
  if (!extension) throw errors.notFound('Time extension not found');
  const [counter] = await tx.select().from(station).where(eq(station.id, input.stationId));
  if (!counter || counter.operatorId !== actor.operatorId || counter.branchId !== source.branchId || counter.archivedAt || counter.kind !== 'till') throw errors.notFound('Active ticket counter not found at this park');
  const bandIds = [...input.bandIds].sort();
  const [previous] = await tx.select().from(auditLog).where(and(eq(auditLog.operatorId, actor.operatorId), eq(auditLog.action, 'sale.extension.reselect'), eq(auditLog.actionId, input.actionId))).limit(1);
  if (previous) {
    const saved = previous.after as { bandIds?: string[]; stationId?: string } | null;
    if (previous.entityId !== extension.id || saved?.stationId !== input.stationId || JSON.stringify(saved.bandIds) !== JSON.stringify(bandIds)) throw errors.conflict('ACTION_ID_REUSED', 'This action already selected different bracelets.');
    return { replay: true };
  }
  if (extension.status === 'voided' || extension.selection.mode !== 'bands' || source.status !== 'finalised') throw errors.conflict('EXTENSION_RESELECTION_UNAVAILABLE', 'Only an active selected-bracelet time addition can be repaired.');
  const current = await tx.select().from(saleExtensionBand).where(eq(saleExtensionBand.extensionId, extension.id));
  const active = await tx.select({ id: band.id }).from(band).where(and(eq(band.saleId, source.id), eq(band.status, 'active'))).for('update');
  const activeIds = new Set(active.map((row) => row.id));
  if (current.length === extension.braceletCount && current.every((row) => activeIds.has(row.bandId))) throw errors.conflict('EXTENSION_RESELECTION_UNAVAILABLE', 'The selected bracelets are still active.');
  if (bandIds.length !== extension.braceletCount || new Set(bandIds).size !== bandIds.length || bandIds.some((id) => !activeIds.has(id))) throw errors.conflict('EXTENSION_BAND_UNAVAILABLE', 'Select the same number of distinct active bracelets from this admission.');
  const preserved = current.filter((row) => activeIds.has(row.bandId));
  if (preserved.some((row) => !bandIds.includes(row.bandId))) throw errors.conflict('EXTENSION_ACTIVE_BAND_FIXED', 'Keep the bracelets that are still active and replace only the inactive ones.');
  if (current.length !== extension.braceletCount) throw errors.conflict('EXTENSION_SELECTION_INCOMPLETE', 'The recorded bracelet allocation needs review.');
  const replacementIds = bandIds.filter((id) => !preserved.some((row) => row.bandId === id));
  let next = 0;
  for (const row of current) {
    if (!activeIds.has(row.bandId)) {
      await tx.update(saleExtensionBand).set({ bandId: replacementIds[next++]! }).where(eq(saleExtensionBand.id, row.id));
    }
  }
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: actor.operatorId, branchId: source.branchId,
    requestId: actor.requestId, actionId: input.actionId, action: 'sale.extension.reselect', entityType: 'sale_extension', entityId: extension.id,
    before: { bandIds: current.map((row) => row.bandId) }, after: { bandIds, stationId: input.stationId, sourceSaleId, chargeSaleId: extension.chargeSaleId } });
  return { replay: false };
}
