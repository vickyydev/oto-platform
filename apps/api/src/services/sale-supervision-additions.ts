import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  account, auditLog, band, checkin, child, employee, paymentAttempt, registration, sale, saleLine, saleSupervisionAddition, station,
  ticketPackage,
} from '@oto/db';
import {
  ageOnDate, isoDateInTz, additionStayClock, bandShortCode, computeTaxBreakdown, newId, PAYMENT_ATTEMPT_TAKEN_STATUSES, PRICING_ENGINE_VERSION,
  requirementLabel, resolveDropOffPricing, resolveRequirement, SERVICE_FEE_ROW_KEY, SUPERVISION_ADDITION_REFUSALS,
  nannyHoursAllowed, supervisionAdditionCharge, type TaxableCategory,
} from '@oto/shared';
import { errors } from '../lib/errors';
import { audit } from './audit';
import { firstBandEntries } from './band-entry-times';
import { supervisionConfigOf } from './checkin';
import { refundedLineIdsOf } from './checkin-paid-at-till';
import { resolvePricingScope, resolveSalesChannel, saleViewOf, type ActorContext } from './sale';
import type { Exec, Tx } from './tx';
import { ACTIVE_STAYS, extraMinutesOf, foundSupervisionAdditionCharge } from './sale-supervision-addition-lifecycle';

/**
 * SCRUM-1204 — DROP-OFF OR NANNY ADDED TO A VISIT ALREADY INSIDE.
 *
 * A family is in the park on a paid ticket sale and the parent decides to
 * leave. The pattern is Add time's (`sale-extensions.ts`): a SEPARATE charge
 * sale linked to the admission, which stays frozen; nothing on the source sale,
 * its lines or its bands is changed.
 *
 *   1. The till takes the same supervision form as a fresh unaccompanied sale
 *      (`POST /checkin/registrations`: consent, confirmations, photo, the
 *      guardian contact rule, the age rules), which writes the registration
 *      and the child's `registered` stay.
 *   2. `createSupervisionAddition` charges exactly the service fee the fresh
 *      flow charges for that child and service, plus any prepaid food on the
 *      form, and no second play ticket.
 *   3. When the charge is finalised (`applySupervisionAddition`, called from
 *      the same place Add time is applied) the stay is tied to the child's
 *      EXISTING band and the charge sale: no band is minted and its code does
 *      not change. It starts at once when the band has already passed the
 *      entrance, otherwise at its first entrance scan
 *      (`startAdditionStayOnEntry`). It is booked until the band's current end.
 *   4. A void or refund of the charge (whole only) ends the stay
 *      (`cancelSupervisionAddition`).
 */

type AdditionRow = typeof saleSupervisionAddition.$inferSelect;
type BandRow = typeof band.$inferSelect;

export function supervisionAdditionView(row: AdditionRow) {
  return {
    id: row.id, chargeSaleId: row.chargeSaleId, bandId: row.bandId, checkinId: row.checkinId,
    registrationId: row.registrationId, service: row.service, hours: row.hours, feeSatang: row.feeSatang,
    foodSatang: row.foodSatang, amountSatang: row.amountSatang, status: row.status,
    createdAt: row.createdAt.toISOString(), createdByName: row.createdByName,
    appliedAt: row.appliedAt?.toISOString() ?? null, voidedAt: row.voidedAt?.toISOString() ?? null,
  };
}

async function sourceOf(db: Exec, actor: ActorContext, id: string) {
  const [source] = await db.select().from(sale).where(and(eq(sale.id, id), eq(sale.operatorId, actor.operatorId))).limit(1);
  if (!source) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed?.(source.branchId);
  return source;
}

/** A ticket admission: a finalised sale with a kids line sold from a ticket. */
function admissionOpen(source: typeof sale.$inferSelect, lines: readonly (typeof saleLine.$inferSelect)[]): boolean {
  return source.status === 'finalised' && lines.some((line) => line.kind === 'kids' && line.ticketPackageId !== null);
}

/** Why one kid band of the admission cannot take a Drop-Off now, or null. */
function bandRefusal(input: {
  row: BandRow;
  /** The child's own ticket line was refunded by item: the band no longer has a paid ticket. */
  refunded: boolean;
  supervised: boolean;
  pending: boolean;
  line: typeof saleLine.$inferSelect | undefined;
  entryAt: Date | null;
  extraMinutes: number;
  now: Date;
}): { code: string; message: string } | null {
  if (input.row.status !== 'active' || input.refunded) return { code: 'SUPERVISION_ADDITION_BAND_INACTIVE', message: SUPERVISION_ADDITION_REFUSALS.bandInactive };
  if (input.supervised) return { code: 'SUPERVISION_ADDITION_ALREADY_SUPERVISED', message: SUPERVISION_ADDITION_REFUSALS.alreadySupervised };
  if (input.pending) return { code: 'SUPERVISION_ADDITION_PENDING', message: 'This child already has an unfinished Drop-Off payment. Resume or void it first.' };
  if (!input.line || input.line.kind !== 'kids') return { code: 'SUPERVISION_ADDITION_BAND_NOT_ON_SALE', message: SUPERVISION_ADDITION_REFUSALS.bandNotOnSale };
  const clock = additionStayClock({ entryAt: input.entryAt, stayHours: input.line.stayHours, extraMinutes: input.extraMinutes, now: input.now });
  return clock.ok ? null : { code: clock.code, message: clock.message };
}

/** The admission's kid bands with what the add needs to know of each. */
async function kidBandsOf(db: Exec, sourceSaleId: string, lock = false) {
  const query = db.select().from(band).where(and(eq(band.saleId, sourceSaleId), eq(band.kind, 'kid'))).orderBy(asc(band.createdAt), asc(band.id));
  const rows = lock ? await query.for('update') : await query;
  const ids = rows.map((row) => row.id);
  const stays = ids.length ? await db.select({ id: checkin.id, bandId: checkin.bandId, childName: checkin.childName })
    .from(checkin).where(and(inArray(checkin.bandId, ids), inArray(checkin.status, [...ACTIVE_STAYS]))) : [];
  const pending = ids.length ? await db.select({ bandId: saleSupervisionAddition.bandId, chargeSaleId: saleSupervisionAddition.chargeSaleId })
    .from(saleSupervisionAddition).where(and(inArray(saleSupervisionAddition.bandId, ids), eq(saleSupervisionAddition.status, 'pending'))) : [];
  const childIds = [...new Set(rows.flatMap((row) => (row.childId ? [row.childId] : [])))];
  const children = childIds.length ? await db.select({ id: child.id, name: child.name, dateOfBirth: child.dateOfBirth, ageYears: child.ageYears }).from(child).where(inArray(child.id, childIds)) : [];
  return {
    rows,
    refundedLines: await refundedLineIdsOf(db, [sourceSaleId]),
    entries: await firstBandEntries(db, ids),
    extra: await extraMinutesOf(db, ids),
    supervisedBy: new Map(stays.map((row) => [row.bandId!, row])),
    pendingBy: new Map(pending.map((row) => [row.bandId, row])),
    children: new Map(children.map((row) => [row.id, row])),
  };
}

export async function readSupervisionAdditions(db: Exec, actor: ActorContext, sourceSaleId: string, now = new Date()) {
  const source = await sourceOf(db, actor, sourceSaleId);
  const lines = await db.select().from(saleLine).where(eq(saleLine.saleId, source.id));
  const lineOf = new Map(lines.map((line) => [line.id, line]));
  const open = admissionOpen(source, lines);
  const facts = await kidBandsOf(db, source.id);
  const rows = await db.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.sourceSaleId, source.id))
    .orderBy(asc(saleSupervisionAddition.createdAt));
  const tenders = rows.length ? await db.select({ saleId: paymentAttempt.saleId, method: paymentAttempt.method, methodCode: paymentAttempt.methodCode })
    .from(paymentAttempt).where(and(inArray(paymentAttempt.saleId, rows.map((row) => row.chargeSaleId)),
      inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES])))
    .orderBy(asc(paymentAttempt.createdAt)) : [];
  const stayNames = rows.length ? await db.select({ id: checkin.id, childName: checkin.childName, status: checkin.status })
    .from(checkin).where(inArray(checkin.id, rows.map((row) => row.checkinId))) : [];
  const stayOf = new Map(stayNames.map((row) => [row.id, row]));
  // The receipt each linked charge was given, for History's "Drop-Off added" card.
  const charges = rows.length ? await db.select({ id: sale.id, receiptNumber: sale.receiptNumber }).from(sale)
    .where(inArray(sale.id, rows.map((row) => row.chargeSaleId))) : [];
  const receiptOf = new Map(charges.map((row) => [row.id, row.receiptNumber]));
  // The chooser names each child's ticket as it was sold ("2 Hours Play"), not the line's "Kids".
  const packageIds = [...new Set(lines.flatMap((line) => (line.ticketPackageId ? [line.ticketPackageId] : [])))];
  const packages = packageIds.length ? await db.select({ id: ticketPackage.id, name: ticketPackage.name }).from(ticketPackage)
    .where(inArray(ticketPackage.id, packageIds)) : [];
  const packageName = new Map(packages.map((row) => [row.id, row.name]));
  const bands = open ? facts.rows.map((row) => {
    const line = row.saleLineId ? lineOf.get(row.saleLineId) : undefined;
    const entryAt = facts.entries.get(row.id) ?? null;
    const extraMinutes = facts.extra.get(row.id) ?? 0;
    const refusal = bandRefusal({ row, refunded: !!row.saleLineId && facts.refundedLines.has(row.saleLineId),
      supervised: facts.supervisedBy.has(row.id), pending: facts.pendingBy.has(row.id),
      line, entryAt, extraMinutes, now });
    const clock = line ? additionStayClock({ entryAt, stayHours: line.stayHours, extraMinutes, now }) : null;
    return {
      id: row.id, shortCode: bandShortCode(row.code), status: row.status, childId: row.childId,
      childName: (row.childId ? facts.children.get(row.childId)?.name : undefined) ?? facts.supervisedBy.get(row.id)?.childName ?? null,
      childAgeYears: row.childId
        ? ageOnDate(facts.children.get(row.childId)?.dateOfBirth ?? null, isoDateInTz(now, source.timezone))
          ?? facts.children.get(row.childId)?.ageYears ?? null
        : null,
      ticketLabel: (line?.ticketPackageId ? packageName.get(line.ticketPackageId) : undefined) ?? line?.label ?? null,
      stayHours: line?.stayHours ?? null,
      enteredAt: entryAt?.toISOString() ?? null,
      endsAt: clock?.ok && clock.endsAt ? clock.endsAt.toISOString() : null,
      eligible: refusal === null, refusal,
    };
  }) : [];
  return {
    open,
    refusal: open ? null : { code: 'SUPERVISION_ADDITION_SOURCE_UNAVAILABLE', message: SUPERVISION_ADDITION_REFUSALS.notTicketSale },
    bands,
    additions: rows.map((row) => ({
      ...supervisionAdditionView(row),
      receiptNumber: receiptOf.get(row.chargeSaleId) ?? null,
      childName: stayOf.get(row.checkinId)?.childName ?? null,
      stayStatus: stayOf.get(row.checkinId)?.status ?? null,
      paymentMethods: [...new Set(tenders.filter((entry) => entry.saleId === row.chargeSaleId).map((entry) => entry.methodCode ?? entry.method))],
    })),
  };
}

export interface CreateSupervisionAdditionInput {
  nannyHours?: number;
  actionId: string;
  stationId: string;
  bandId: string;
  registrationId: string;
  checkinId: string;
}

export async function createSupervisionAddition(tx: Tx, actor: ActorContext, sourceSaleId: string,
  input: CreateSupervisionAdditionInput, now = new Date()) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${actor.operatorId}:supervision-addition:${input.actionId}`}, 0))`);
  const [source] = await tx.select().from(sale).where(and(eq(sale.id, sourceSaleId), eq(sale.operatorId, actor.operatorId))).for('update').limit(1);
  if (!source) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed?.(source.branchId);
  const [already] = await tx.select().from(saleSupervisionAddition)
    .where(and(eq(saleSupervisionAddition.operatorId, actor.operatorId), eq(saleSupervisionAddition.actionId, input.actionId))).limit(1);
  if (already) {
    const [charge] = await tx.select().from(sale).where(eq(sale.id, already.chargeSaleId)).limit(1);
    if (!charge || already.sourceSaleId !== source.id || already.bandId !== input.bandId || already.checkinId !== input.checkinId
      || already.registrationId !== input.registrationId || charge.stationId !== input.stationId
      || (input.nannyHours !== undefined && input.nannyHours !== already.hours)) {
      throw errors.conflict('ACTION_ID_REUSED', 'That action already recorded a different Drop-Off charge.');
    }
    return { addition: supervisionAdditionView(already), sale: await saleViewOf(tx, charge), replay: true };
  }
  const lines = await tx.select().from(saleLine).where(eq(saleLine.saleId, source.id));
  if (!admissionOpen(source, lines)) {
    throw errors.conflict('SUPERVISION_ADDITION_SOURCE_UNAVAILABLE', SUPERVISION_ADDITION_REFUSALS.notTicketSale);
  }
  const facts = await kidBandsOf(tx, source.id, true);
  const target = facts.rows.find((row) => row.id === input.bandId);
  if (!target) throw errors.conflict('SUPERVISION_ADDITION_BAND_NOT_ON_SALE', SUPERVISION_ADDITION_REFUSALS.bandNotOnSale);
  const line = target.saleLineId ? lines.find((row) => row.id === target.saleLineId) : undefined;
  const entryAt = facts.entries.get(target.id) ?? null;
  const extraMinutes = facts.extra.get(target.id) ?? 0;
  const refusal = bandRefusal({ row: target, refunded: !!target.saleLineId && facts.refundedLines.has(target.saleLineId),
    supervised: facts.supervisedBy.has(target.id), pending: facts.pendingBy.has(target.id),
    line, entryAt, extraMinutes, now });
  if (refusal) throw errors.conflict(refusal.code, refusal.message, { bandId: target.id });

  // The stay the supervision form wrote: this registration's, still waiting,
  // on no sale and no band. Locked, so two counters cannot both charge it.
  const [stay] = await tx.select().from(checkin)
    .where(and(eq(checkin.id, input.checkinId), eq(checkin.operatorId, actor.operatorId))).for('update').limit(1);
  if (!stay || stay.registrationId !== input.registrationId) throw errors.notFound('No such child on this drop-off form');
  if (stay.branchId !== source.branchId) throw errors.conflict('CHECKIN_OTHER_PARK', `${stay.childName} was registered at another park.`);
  if (stay.status !== 'registered' || stay.saleId || stay.bandId || stay.scheduledFor) {
    throw errors.conflict('SUPERVISION_ADDITION_STAY_TAKEN', `${stay.childName}'s form is already used for another stay. Take the form again.`);
  }
  const [claimed] = await tx.select({ id: saleSupervisionAddition.id }).from(saleSupervisionAddition)
    .where(eq(saleSupervisionAddition.checkinId, stay.id)).limit(1);
  if (claimed) throw errors.conflict('SUPERVISION_ADDITION_STAY_TAKEN', `${stay.childName}'s form is already used for another stay. Take the form again.`);
  if (target.childId && stay.childId && target.childId !== stay.childId) {
    throw errors.conflict('SUPERVISION_ADDITION_OTHER_CHILD', `This wristband was issued to another child, not ${stay.childName}. Choose the right child's wristband.`);
  }
  const [reg] = await tx.select().from(registration).where(eq(registration.id, stay.registrationId)).limit(1);
  if (!reg?.consentRecordedAt) {
    throw errors.conflict('CONSENT_REQUIRED', 'The guardian has not given consent yet — finish the form on the customer screen.');
  }
  // The same minimum care applies when staff add a service after admission.
  const config = await supervisionConfigOf(tx, source.branchId);
  const required = resolveRequirement(stay.childAgeYears, config.policy);
  if (stay.service === 'none' || required === 'none' && stay.service !== 'nanny') {
    throw errors.conflict('SUPERVISION_ADDITION_NO_SERVICE', SUPERVISION_ADDITION_REFUSALS.noService);
  }
  if (stay.service !== 'nanny' && stay.service !== required) {
    throw errors.conflict('SERVICE_MISMATCH',
      `${stay.childName} is ${stay.childAgeYears} and needs ${requirementLabel(required)}, not ${requirementLabel(stay.service)} — check the age.`,
      { checkinId: stay.id, required });
  }
  const [counter] = await tx.select().from(station).where(eq(station.id, input.stationId)).limit(1);
  if (!counter || counter.operatorId !== actor.operatorId || counter.branchId !== source.branchId || counter.archivedAt) throw errors.notFound('Active counter not found at this park');
  if (counter.kind !== 'till' || !counter.codePrefix) throw errors.badRequest('A Drop-Off must be charged at a ticket till with a receipt prefix.');
  resolveSalesChannel(counter, 'till');
  const scope = await resolvePricingScope(tx, source.branchId, actor.operatorId, now);
  const pricing = resolveDropOffPricing(config.pricing, scope.pricingMode);
  const food = stay.foodProvision && stay.foodProvision.mode !== 'none' ? stay.foodProvision : null;
  if (input.nannyHours !== undefined && !nannyHoursAllowed(stay.service, input.nannyHours, line!.stayHours, pricing.fullDayHours)) {
    throw errors.badRequest('Nanny hours must fit within the play ticket, up to eight hours.');
  }
  const money = supervisionAdditionCharge({ service: stay.service, stayHours: line!.stayHours, nannyHours: input.nannyHours, pricing, foodPaidSatang: food?.paidSatang ?? 0 });
  if (money.totalSatang <= 0) {
    throw errors.conflict('SUPERVISION_ADDITION_NOTHING_TO_CHARGE', 'This park charges nothing for this service, so there is no payment to take.');
  }
  const foodCategory: TaxableCategory = food?.mode === 'prepaid_items' ? 'fnb' : 'stored_value';
  const parts: { category: TaxableCategory; base: number }[] = [
    ...(money.feeSatang > 0 ? [{ category: 'drop_off' as TaxableCategory, base: money.feeSatang }] : []),
    ...(money.foodSatang > 0 ? [{ category: foodCategory, base: money.foodSatang }] : []),
  ];
  const tax = computeTaxBreakdown(parts, 0, scope.taxConfig);
  const net = tax.grandTotal - tax.serviceChargeTotal - tax.inclusiveTaxTotal - tax.exclusiveTaxTotal;
  const chargeId = newId();
  const additionId = newId();
  const label = stay.service === 'nanny' ? (input.nannyHours !== undefined ? `Nanny (${input.nannyHours}h)` : 'Nanny') : 'Drop-off';
  const [charge] = await tx.insert(sale).values({
    id: chargeId, operatorId: actor.operatorId, branchId: source.branchId,
    stationId: counter.id, boxId: counter.boxId, businessDate: scope.businessDate,
    businessDayStart: scope.businessDayStart, timezone: scope.timezone, occurredAt: now,
    origin: 'cloud', clockTrust: 'trusted', salesChannel: 'till', actionId: `supervision-addition:${input.actionId}`,
    createdByAccountId: actor.accountId, memberId: source.memberId, customerTier: source.customerTier,
    pricingMode: scope.pricingMode, pricingModeReason: scope.pricingModeReason,
    holidayId: scope.holidayId, holidayName: scope.holidayName, engineVersion: PRICING_ENGINE_VERSION,
    taxConfig: scope.taxConfig, taxBreakdown: tax, subtotalSatang: money.totalSatang, netSatang: net,
    serviceChargeSatang: tax.serviceChargeTotal, taxInclusiveSatang: tax.inclusiveTaxTotal,
    taxExclusiveSatang: tax.exclusiveTaxTotal, grossSatang: tax.grandTotal, status: 'tendering',
    note: `${label} for ${stay.childName} on ${source.receiptNumber ?? source.id}`,
  }).returning();
  if (!charge) throw new Error('Drop-Off charge was not recorded');
  // The lines the fresh flow writes for the same money, on the stay's id, so
  // reports read them as drop-off revenue and the prepaid food loads as it
  // does at a fresh check-in (`prepaidChargeOf`). No kids line: no ticket,
  // no new band.
  let lineNo = 0;
  for (const part of parts) {
    const category = tax.categories.find((row) => row.category === part.category)!;
    const isFee = part.category === 'drop_off';
    const taxSatang = category.tax + category.secondaryTax;
    await tx.insert(saleLine).values({ id: newId(), saleId: charge.id, operatorId: actor.operatorId,
      branchId: source.branchId, businessDate: scope.businessDate, lineNo: ++lineNo, cartLineId: stay.id,
      kind: isFee ? 'service_fee' : 'food_provision', componentKey: isFee ? SERVICE_FEE_ROW_KEY : 'food-provision',
      label: isFee ? label : 'Prepaid food', revenueCategory: part.category, taxableCategory: part.category,
      quantity: 1, unitSatang: part.base, baseSatang: part.base, netSatang: category.gross - category.serviceCharge - taxSatang,
      serviceChargeSatang: category.serviceCharge, taxSatang,
      taxMode: category.taxMode, taxRateBp: Math.round(category.taxPercent * 100), taxRateId: category.taxRateId ?? null,
      taxName: category.taxName ?? null, grossSatang: category.gross, customerTier: source.customerTier,
      payload: { supervisionAdditionId: additionId, sourceSaleId: source.id, bandId: target.id, service: stay.service, hours: money.hours,
        ...(input.nannyHours !== undefined ? { nannyHours: input.nannyHours } : {}) } });
  }
  const [person] = await tx.select({ name: employee.name }).from(account).leftJoin(employee, eq(employee.id, account.employeeId)).where(eq(account.id, actor.accountId)).limit(1);
  const [addition] = await tx.insert(saleSupervisionAddition).values({ id: additionId, operatorId: actor.operatorId,
    branchId: source.branchId, sourceSaleId: source.id, chargeSaleId: charge.id, bandId: target.id, checkinId: stay.id,
    registrationId: stay.registrationId, actionId: input.actionId, service: stay.service, hours: money.hours,
    feeSatang: money.feeSatang, foodSatang: money.foodSatang, amountSatang: tax.grandTotal, createdAt: now,
    createdByAccountId: actor.accountId, createdByName: person?.name ?? null }).returning();
  if (!addition) throw new Error('Drop-Off addition was not recorded');
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: actor.operatorId, branchId: source.branchId,
    requestId: actor.requestId, actionId: input.actionId, action: 'sale.supervision_addition.create', entityType: 'sale_supervision_addition',
    entityId: additionId, after: { sourceSaleId: source.id, chargeSaleId: charge.id, bandId: target.id, checkinId: stay.id,
      registrationId: stay.registrationId, service: stay.service, hours: money.hours, feeSatang: money.feeSatang,
      foodSatang: money.foodSatang, amountSatang: tax.grandTotal } });
  return { addition: supervisionAdditionView(addition), sale: await saleViewOf(tx, charge), replay: false };
}

/**
 * SCRUM-1204 — RESUME AN ADD DROP-OFF CHARGE LEFT UNPAID AT A TILL. Any staff
 * member at the till the charge was rung up at who may add a Drop-Off
 * (`pos:sale:create`, checked at the charge's branch) resumes it: not only
 * the account that rang it up. Nothing about the charge changes here (it
 * keeps who rang it up, its amount and its ids); the resume is recorded,
 * naming who resumed it, and the charge as the till goes on with it is
 * answered: payable now, or its photo still to take (`missing`). A charge
 * whose child has left, whose visit has closed, whose form is no longer
 * waiting or has no consent, or whose play time ended is refused in plain
 * words; Cancel stays the void. Replays by actionId.
 */
export async function resumeSupervisionAddition(tx: Tx, actor: ActorContext, chargeSaleId: string,
  input: { actionId: string; stationId: string }, now = new Date()) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${actor.operatorId}:supervision-addition-resume:${input.actionId}`}, 0))`);
  const [charge] = await tx.select().from(sale).where(and(eq(sale.id, chargeSaleId), eq(sale.operatorId, actor.operatorId))).limit(1);
  if (!charge) throw errors.notFound('Sale not found');
  await actor.assertBranchAllowed?.(charge.branchId);
  const [addition] = await tx.select().from(saleSupervisionAddition).where(eq(saleSupervisionAddition.chargeSaleId, charge.id)).limit(1);
  if (!addition) throw errors.notFound('This sale is not a Drop-Off charge');
  const [done] = await tx.select({ id: auditLog.id }).from(auditLog)
    .where(and(eq(auditLog.action, 'sale.supervision_addition.resume'), eq(auditLog.entityId, addition.id), eq(auditLog.actionId, input.actionId))).limit(1);
  const found = await foundSupervisionAdditionCharge(tx, charge.id, now);
  if (done) return { supervisionAddition: found, replay: true };
  if (charge.stationId !== input.stationId) {
    throw errors.conflict('SUPERVISION_ADDITION_OTHER_TILL', 'This charge was rung up at another till. Resume or cancel it there.');
  }
  if (!found) {
    throw errors.conflict('SUPERVISION_ADDITION_NOT_PENDING', charge.status === 'voided' ? 'This charge is already cancelled.' : 'This charge is already paid.');
  }
  if (!found.resumable) {
    const refusal = found.refusal ?? { code: 'SUPERVISION_ADDITION_NOT_PENDING', message: 'This charge cannot be resumed. Cancel it.' };
    throw errors.conflict(refusal.code, refusal.message);
  }
  await audit.record(tx, { actorAccountId: actor.accountId, operatorId: actor.operatorId, branchId: charge.branchId,
    requestId: actor.requestId, actionId: input.actionId, action: 'sale.supervision_addition.resume', entityType: 'sale_supervision_addition',
    entityId: addition.id, after: { chargeSaleId: charge.id, sourceSaleId: addition.sourceSaleId, stationId: input.stationId,
      rungUpByAccountId: charge.createdByAccountId, missing: found.missing, payable: found.payable } });
  return { supervisionAddition: found, replay: false };
}
