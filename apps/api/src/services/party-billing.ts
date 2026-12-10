import { and, asc, eq, inArray } from 'drizzle-orm';
import { branch, operator, partySettlement, paymentAttempt, sale, saleLine, station } from '@oto/db';
import {
  PARTY_BILLING_BATCH_DAYS,
  PARTY_BILLING_BATCH_MAX,
  PARTY_BILLING_BATCH_REFUSALS,
  PARTY_LINE_ROLES,
  PARTY_SETTLE_REFUSALS,
  PAYMENT_ATTEMPT_TAKEN_STATUSES,
  isPartyDepositAttempt,
  partyAdultsPreorderOf,
  partySettleFormDefaults,
  partySettlementLive,
  receiptTenderLabel,
  type PartyBillingAnswer,
  type PartyBillingBatchAnswer,
  type PartyBillingBatchItem,
  type PartyBillingSale,
  type PartyLineRole,
  type PartyLineSource,
  type PartySettleLine,
  type PartySettlementView,
} from '@oto/shared';
import { AppError, errors } from '../lib/errors';
import { beoBilledLinesOf } from './beo-additional-charges';
import { eventPackagesNotGranted, getEventAtBranches } from './otoapp-events';
import { seamRead } from './parties';
import { readPartyPlan, readPartyPlansForMoney, type PartyMoneyPlanRead } from './party-plan';
import { partyLineSourceOf, quotePartySettlement } from './party-settlement';
import { overlayPartyEdits, partyLedgersOf } from './party-tab';
import type { Exec } from './tx';

/**
 * SCRUM-822 — THE PARTY'S MONEY, AS THE TILL HOLDS IT, for the OTO App.
 *
 * The owner's ruling (10 November): one place for the money — the till's
 * payments are the ledger — and the app's billing kept, mounted in the BEO and
 * fed from here over the API so the two never disagree. The app's server asks
 * with its provisioning key (`GET /otoapp/parties/:eventId/billing`); the
 * operator is the key's, and an event at none of its branches is not found.
 *
 * Read, never written: the same request twice answers the same figures for the
 * same state of the party. Two answers, from the code the till itself runs:
 *
 *   - BEFORE settlement, the QUOTE: what the till's Settle form would show
 *     today — the counts it opens with (`partySettleFormDefaults`, the form's
 *     own rule) priced by `quotePartySettlement`, the preview's own code: the
 *     package at the party's day price (a branch holiday counts as weekend),
 *     the extras, the add-ons and entertainment, the items the BEO added
 *     (SCRUM-828), the free lines at 0, the deposit the app recorded (SCRUM-813)
 *     as paid in advance, and the balance. Where the till would refuse the
 *     counts (no package, an extra the package names no price for) the answer
 *     is `no_quote` with the till's own words. SCRUM-1218: children with no
 *     adult are quoted, as the party page's bill is (the door rule is the
 *     settlement's);
 *   - AFTER settlement — a settlement sale open or paid holds the party — the
 *     SALE: its receipt number, its lines as the receipt lists them, every
 *     payment taken on it (the deposit among them), its totals, when it was
 *     settled and at which till. A voided or refunded settlement releases the
 *     party, so it is quoted again.
 *
 * SCRUM-1097 (E4, D7): with either, the adults' preorder as the POS prices it
 * (`partyAdultsPreorderOf`, off the same lines), so the BEO shows the POS's
 * total for the adults' own menu and adds nothing up itself.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const partyNotFound = () => errors.notFound('Party not found');

const roleOf = (payload: unknown): PartyLineRole | null => {
  const role = (payload as { party?: { role?: unknown } } | null)?.party?.role;
  return typeof role === 'string' && (PARTY_LINE_ROLES as readonly string[]).includes(role) ? (role as PartyLineRole) : null;
};

/**
 * SCRUM-1100 (H4) — each line of the settlement sale with its source: the
 * settlement's priced snapshot names it (`plan.quote.lines`, in the sale's own
 * order of its party lines), so a kitchen or bar charge names the BEO lines it
 * covered when it was settled; a snapshot from before names none, and the line
 * is named by its component key alone.
 */
function saleLineSourcesOf(
  lines: readonly { role: PartyLineRole | null; label: string; grossSatang: number; componentKey: string | null }[],
  snapshot: readonly PartySettleLine[] | undefined,
): (PartyLineSource | undefined)[] {
  let next = 0;
  return lines.map((line) => {
    if (!line.role) return undefined;
    const kept = snapshot?.[next];
    next += 1;
    if (kept?.source && kept.label === line.label && kept.totalSatang === line.grossSatang) return kept.source;
    return partyLineSourceOf({ role: line.role, componentKey: line.componentKey }, new Map());
  });
}

/** The settlement sale, read live: its lines, the payments taken on it, and the till it was settled at. */
async function saleOf(db: Exec, s: PartySettlementView): Promise<PartyBillingSale> {
  const [row] = await db
    .select({ receiptNumber: sale.receiptNumber, stationName: station.name, plan: partySettlement.plan })
    .from(partySettlement)
    .innerJoin(sale, eq(sale.id, partySettlement.saleId))
    .leftJoin(station, eq(station.id, partySettlement.stationId))
    .where(eq(partySettlement.id, s.id))
    .limit(1);
  const read = await db
    .select({
      label: saleLine.label,
      quantity: saleLine.quantity,
      unitSatang: saleLine.unitSatang,
      grossSatang: saleLine.grossSatang,
      payload: saleLine.payload,
      componentKey: saleLine.componentKey,
    })
    .from(saleLine)
    .where(eq(saleLine.saleId, s.saleId))
    .orderBy(asc(saleLine.lineNo));
  const roled = read.map((l) => ({ ...l, role: roleOf(l.payload) }));
  const sources = saleLineSourcesOf(roled, (row?.plan as { quote?: { lines?: PartySettleLine[] } } | null)?.quote?.lines);
  const lines = roled.map((l, i) => ({ ...l, source: sources[i] }));
  const taken = await db
    .select()
    .from(paymentAttempt)
    .where(and(eq(paymentAttempt.saleId, s.saleId), inArray(paymentAttempt.status, [...PAYMENT_ATTEMPT_TAKEN_STATUSES])))
    .orderBy(asc(paymentAttempt.createdAt));
  return {
    saleId: s.saleId,
    settlementId: s.id,
    state: s.state,
    receiptNumber: row?.receiptNumber ?? s.receiptNumber,
    lines: lines.map((l) => ({
      role: l.role,
      label: l.label,
      quantity: l.quantity,
      unitSatang: l.unitSatang,
      totalSatang: l.grossSatang,
      ...(l.source ? { source: l.source } : {}),
    })),
    payments: taken.map((a) => ({
      id: a.id,
      label: receiptTenderLabel({ method: a.methodCode ?? a.method, last4: a.last4 }),
      methodCode: a.methodCode ?? a.method,
      amountSatang: a.amountSatang,
      deposit: isPartyDepositAttempt(a),
      paidAt: (a.paidAt ?? a.createdAt)?.toISOString() ?? null,
    })),
    grossSatang: s.grossSatang,
    paidSatang: s.paidSatang,
    depositSatang: s.depositSatang,
    outstandingSatang: s.outstandingSatang,
    kids: s.kids,
    adults: s.adults,
    createdAt: s.createdAt,
    settledAt: s.settledAt,
    stationName: row?.stationName ?? null,
  };
}

/** The operator's name and parks, the two things every billing read of its parties starts from. */
interface BillingScope {
  operatorId: string;
  operatorName: string;
  parks: { id: string; name: string; address: string | null }[];
}

async function billingScopeOf(db: Exec, operatorId: string): Promise<BillingScope | null> {
  const [op] = await db.select({ name: operator.name }).from(operator).where(eq(operator.id, operatorId)).limit(1);
  if (!op) return null;
  const parks = await db
    .select({ id: branch.id, name: branch.name, address: branch.address })
    .from(branch)
    .where(eq(branch.operatorId, operatorId));
  return { operatorId, operatorName: op.name, parks };
}

type FoundParty = NonNullable<Awaited<ReturnType<typeof getEventAtBranches>>>;

/** One of the operator's parties, as the seam reads it; null for anything else. */
async function findParty(db: Exec, scope: BillingScope, eventId: string): Promise<FoundParty | null> {
  if (!UUID.test(eventId)) return null;
  const found = await seamRead(() => getEventAtBranches(db, { branchIds: scope.parks.map((p) => p.id), eventId }));
  return found && found.type === 'party' ? found : null;
}

/** `GET /otoapp/parties/:eventId/billing` — the quote before settlement, the sale after it. */
export async function partyBillingForOtoApp(
  db: Exec,
  q: { operatorId: string; eventId: string },
  now: Date = new Date(),
): Promise<PartyBillingAnswer> {
  if (!UUID.test(q.eventId)) throw partyNotFound();
  const scope = await billingScopeOf(db, q.operatorId);
  if (!scope) throw partyNotFound();
  const found = await findParty(db, scope, q.eventId);
  if (!found) throw partyNotFound();
  return billingOfParty(db, scope, found, now);
}

/**
 * SCRUM-1100 (H4) — `GET /otoapp/parties/billing?eventIds=…`: each party's
 * deposit and still to pay, from the single read's own answer party by party
 * (`billingOfParty`), so the Events cards and the month's totals are the
 * record's figures. Every party is found first: a set of parties spread over
 * more than a month, or more than `PARTY_BILLING_BATCH_MAX`, is refused with
 * nothing priced; ids that are not the operator's parties are named back.
 */
export async function partyBillingBatchForOtoApp(
  db: Exec,
  q: { operatorId: string; eventIds: readonly string[] },
  now: Date = new Date(),
): Promise<PartyBillingBatchAnswer> {
  const ids = [...new Set(q.eventIds.map((id) => id.toLowerCase()))];
  if (ids.length === 0) throw new AppError(400, PARTY_BILLING_BATCH_REFUSALS.NONE.code, PARTY_BILLING_BATCH_REFUSALS.NONE.message);
  if (ids.length > PARTY_BILLING_BATCH_MAX) {
    throw new AppError(400, PARTY_BILLING_BATCH_REFUSALS.TOO_MANY.code, PARTY_BILLING_BATCH_REFUSALS.TOO_MANY.message, {
      asked: ids.length,
      max: PARTY_BILLING_BATCH_MAX,
    });
  }
  const scope = await billingScopeOf(db, q.operatorId);
  if (!scope) return { parties: [], notFound: ids };
  const found: FoundParty[] = [];
  const notFound: string[] = [];
  for (const id of ids) {
    const party = await findParty(db, scope, id);
    if (party) found.push(party);
    else notFound.push(id);
  }
  const days = found.map((p) => p.startDate).sort();
  if (days.length > 1) {
    const spread = (Date.parse(`${days[days.length - 1]}T00:00:00Z`) - Date.parse(`${days[0]}T00:00:00Z`)) / 86_400_000;
    if (spread > PARTY_BILLING_BATCH_DAYS) {
      throw new AppError(400, PARTY_BILLING_BATCH_REFUSALS.TOO_WIDE.code, PARTY_BILLING_BATCH_REFUSALS.TOO_WIDE.message, {
        from: days[0],
        to: days[days.length - 1],
        maxDays: PARTY_BILLING_BATCH_DAYS,
      });
    }
  }
  // SCRUM-1129: the plans of each park's parties in one read (the money read), then each party
  // priced as its single read prices it, one after another. A money read that fails (it runs in
  // its own transaction, so nothing else is lost) leaves its parties to read their own plans as
  // their single reads do: a settled party reads none and is answered from its sale, and a party
  // still quoted fails as its single read fails.
  const plans = new Map<string, PartyMoneyPlanRead>();
  for (const branchId of new Set(found.map((p) => p.branchId))) {
    const eventIds = found.filter((p) => p.branchId === branchId).map((p) => p.id);
    let reads: Map<string, PartyMoneyPlanRead>;
    try {
      reads = await readPartyPlansForMoney(db, { branchId, eventIds });
    } catch {
      continue;
    }
    for (const [eventId, read] of reads) plans.set(eventId, read);
  }
  const parties: PartyBillingBatchItem[] = [];
  for (const party of found) {
    parties.push(batchItemOf(await billingOfParty(db, scope, party, now, plans.get(party.id.toLowerCase()))));
  }
  return { parties, notFound };
}

/**
 * The two figures of one party as its single read answers them, and as the BEO
 * says them (`tillFiguresOf`, `partyBillStateOf` in the app's shared/tillBilling.ts):
 * before settlement the quote's deposit and balance; once settled the sale's
 * deposit, and its outstanding plus every additional bill still open.
 */
export function batchItemOf(answer: PartyBillingAnswer): PartyBillingBatchItem {
  const base = { eventId: answer.eventId, state: answer.state, date: answer.party.date };
  if (answer.state === 'quote' && answer.quote) {
    return {
      ...base,
      depositSatang: answer.quote.depositSatang,
      stillToPaySatang: answer.quote.balanceSatang,
      totalSatang: answer.quote.totalSatang,
      noQuote: null,
    };
  }
  if (answer.state === 'sale' && answer.sale) {
    const openBills = (answer.additionalBills ?? [])
      .filter((bill) => bill.state === 'open')
      .reduce((sum, bill) => sum + bill.outstandingSatang, 0);
    return {
      ...base,
      depositSatang: answer.sale.depositSatang,
      stillToPaySatang: answer.sale.outstandingSatang + openBills,
      totalSatang: answer.sale.grossSatang,
      noQuote: null,
    };
  }
  return { ...base, depositSatang: null, stillToPaySatang: null, totalSatang: null, noQuote: answer.noQuote };
}

/**
 * One party's billing answer: the quote before settlement, the sale after it.
 * `moneyPlan` is the party's plan from the batch's money read (SCRUM-1129);
 * without it the plan is read here, as the single read always has.
 */
async function billingOfParty(
  db: Exec,
  scope: BillingScope,
  found: FoundParty,
  now: Date,
  moneyPlan?: PartyMoneyPlanRead,
): Promise<PartyBillingAnswer> {
  const q = { operatorId: scope.operatorId };
  const op = { name: scope.operatorName };
  const park = scope.parks.find((p) => p.id === found.branchId)!;
  const branchId = park.id;
  const ledgers = (await partyLedgersOf(db, { branchId, eventIds: [found.id] })).get(found.id)!;
  // The party as the till shows it: the app's, under a till's edits it has not taken yet.
  const event = overlayPartyEdits(found, ledgers.edits);
  const base = {
    eventId: found.id,
    additionalBills: ledgers.additionalBills ?? [],
    // SCRUM-1002 ruling 3: what of each BEO line is billed and paid, so the BEO keeps a paid line.
    beoLines: await beoBilledLinesOf(db, q.operatorId, found.id, ledgers),
    unassignedTab: { charges: ledgers.charges.filter((row) => !row.additionalBillId), payments: ledgers.payments.filter((row) => !row.additionalBillId) },
    park: { name: op.name, branchName: park.name, address: park.address?.trim() ? park.address.trim() : null },
  };
  const party = (packageName: string | null, kids: number | null, adults: number | null) => ({
    title: event.title,
    date: event.startDate,
    startTime: event.startTime ?? null,
    endTime: event.endTime ?? null,
    packageName,
    kids,
    adults,
  });

  const settlement = ledgers.settlement;
  if (settlement && partySettlementLive(settlement)) {
    const [row] = await db
      .select({ plan: partySettlement.plan })
      .from(partySettlement)
      .where(eq(partySettlement.id, settlement.id))
      .limit(1);
    const packageName = (row?.plan as { package?: { name?: unknown } } | null)?.package?.name;
    const sold = await saleOf(db, settlement);
    return {
      ...base,
      state: 'sale',
      party: party(typeof packageName === 'string' ? packageName : null, settlement.kids, settlement.adults),
      quote: null,
      sale: sold,
      noQuote: null,
      adultsPreorder: partyAdultsPreorderOf(sold.lines),
    };
  }

  const { plan, status } = moneyPlan ?? (await readPartyPlan(db, { branchId, eventId: event.id }));
  if (status === 'seam_not_granted') {
    const err = eventPackagesNotGranted();
    throw new AppError(503, 'EVENTS_SEAM_NOT_GRANTED', err.message, { missing: err.missing });
  }
  if (!plan) {
    return {
      ...base,
      state: 'no_quote',
      party: party(null, event.expectedKids, event.expectedAdults),
      quote: null,
      sale: null,
      noQuote: { code: PARTY_SETTLE_REFUSALS.NO_PLAN.code, message: PARTY_SETTLE_REFUSALS.NO_PLAN.message },
      adultsPreorder: null,
    };
  }
  const form = partySettleFormDefaults(plan, event);
  try {
    // Nobody is at a till: priced as the Settle form's preview, with no account and no station.
    // SCRUM-1218 — what the party owes, as its page at the till shows it: without the party day's
    // door rule, so a party booked with children and no adult shows its quote in the BEO. Settle
    // party keeps the rule.
    const quote = await quotePartySettlement(
      db,
      { accountId: null, operatorId: q.operatorId, branchId },
      { branchId, event, plan, body: { branchId, ...form } },
      now,
      { withoutDoorRule: true },
    );
    return {
      ...base,
      state: 'quote',
      party: party(plan.package.name, form.kids, form.adults),
      quote,
      sale: null,
      noQuote: null,
      adultsPreorder: partyAdultsPreorderOf(quote.lines),
    };
  } catch (err) {
    // The till's own refusal of these counts: said, as the Settle form says it.
    if (err instanceof AppError && err.statusCode === 409) {
      return {
        ...base,
        state: 'no_quote',
        party: party(plan.package.name, form.kids, form.adults),
        quote: null,
        sale: null,
        noQuote: { code: err.code, message: err.message },
        adultsPreorder: null,
      };
    }
    throw err;
  }
}
