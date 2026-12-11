import { useEffect, useState } from 'react';
import {
  PARTY_SETTLE_REFUSALS,
  partySettleFormDefaults,
  partySettlementLive,
  type PartyPlanStatus,
  type PartySettleQuote,
} from '@oto/shared';
import {
  partyStationAsked,
  previewSettlementOnPlatform,
  readPartyPlanOnPlatform,
  readSettlementSaleOnPlatform,
  type PartyPlanRead,
  type PartySettlePreviewOutcome,
  type PartySettlementSaleRead,
} from '@/api/parties';
import type { PartyBooking } from '@/types';
import {
  computePartyOutstanding,
  computePartyTotal,
  partyExtraChargesTotal,
  partyLineItemsTotal,
  partyPaymentsTotal,
} from './party';
import { satangText } from './bahtText';

/**
 * SCRUM-916 — THE PARTY BILL AS THE PARTY PAGE SHOWS IT, in baht.
 *
 * Since SCRUM-804 a party with a settlement open or settled carries its
 * package and its deposit on the settlement sale, so the tab's own bill
 * (`toOtoEvent`, `billOfParty`) zeroes them: it is the tab's charges less the
 * tab's payments, and nothing takes the package twice. Read on its own, that
 * bill said Total ฿0, Deposit paid ฿0 and a green Outstanding ฿0 — "Fully
 * paid" — while the open settlement still had its whole balance to take.
 *
 * While a settlement is OPEN, the page shows the settlement's own figures as
 * the platform answered them — its total, its deposit, the money its till
 * took and its balance, never summed again from parts — beside whatever the
 * tab holds of its own (a charge put on the tab meanwhile, and its payments).
 * `settlementOwed` is the settlement's balance alone: what Take balance takes
 * through the settlement's payment screen, the one place it is taken.
 *
 * SCRUM-936 — BEFORE A SETTLEMENT (none yet, or one cancelled or refunded), a
 * party the OTO App planned is owed its package, as the prototype's party page
 * shows it (`basePrice` in the bill, `components/parties/PartyDetail.tsx`):
 * the tab carries no package of its own when the OTO App's bill total is 0,
 * and the page read Total ฿0 and "Fully paid". With `planned` — the platform's
 * own preview of Settle party on the plan's counts — the bill is that quote's
 * total, deposit and balance beside the tab's charges and payments, and
 * `settlementOwed` is what Settle party will take.
 *
 * Anything else — no plan, no quote, or a settlement settled — is the tab's
 * bill exactly as the page read it before. So is a party the platform will
 * not settle as one sale (`settlesOnTab`): its balance is taken on the tab.
 *
 * SCRUM-1139 — this is what the page TAKES, and it stays so. What the page
 * SHOWS of a party with no price (`partyBillNoQuote`) and of a settled or
 * refunded settlement (`partySettledBill`, `partySettlementRefundNotes`) is
 * read beside it, never in place of it.
 */
export interface PartyBillShown {
  total: number;
  deposit: number;
  /** Taken so far, the deposit aside: the tab's payments, and the settlement till's while it is open. */
  paid: number;
  outstanding: number;
  /**
   * The open settlement's balance; before a settlement, the planned one's (what
   * Settle party will take); 0 otherwise.
   */
  settlementOwed: number;
}

const satang = (baht: number) => Math.round(baht * 100);

/**
 * SCRUM-1001 — THE SETTLEMENT'S LINE ON A PARTY BILL, the same on the counter
 * and phone tills' party pages: a settled party names its receipt ("Party
 * settled · Receipt T1-000089"), an open settlement what is left to take. The
 * phone page named the package at ฿0 once the party was settled, where the
 * counter's named the receipt. Staff only: no customer screen shows it. Null
 * before a settlement (the package line shows instead).
 */
export function partySettlementLine(settlement: PartyBooking['settlement'] | null | undefined): { label: string; value: string } | null {
  if (!settlement || !partySettlementLive(settlement)) return null;
  return settlement.state === 'settled'
    ? { label: 'Party settled', value: `Receipt ${settlement.receiptNumber ?? '—'}` }
    : { label: 'Settlement open', value: `฿${satangText(settlement.outstandingSatang)} to take` };
}

/**
 * SCRUM-936 — A PARTY THE PLATFORM WILL NOT SETTLE AS ONE SALE, though its
 * preview prices it: walk-up guests already on its tab (`PARTY_WALK_UPS_ON_TAB`,
 * which the preview reports as `walkUps`), or a tab that already took money
 * beyond its own charges (`PARTY_PAID_ON_TAB`, which the preview does not
 * flag) — the two refusals of `settleParty` (`services/party-settlement.ts`).
 * Its balance is taken on the tab, as the platform's refusal says, so its
 * page reads the tab's bill and Take balance opens the tab's balance screen.
 */
export function settlesOnTab(party: PartyBooking, quote: PartySettleQuote): boolean {
  if (quote.walkUps > 0 || quote.paidTabGuests?.packagePaymentOnTab) return true;
  return satang(partyPaymentsTotal(party)) > satang(partyLineItemsTotal(party) + partyExtraChargesTotal(party));
}

/** The quote a bill is read on: none for a party the platform settles on its tab. */
export function billQuoteOf(party: PartyBooking, quote: PartySettleQuote | null | undefined): PartySettleQuote | null {
  return quote && !settlesOnTab(party, quote) ? quote : null;
}

export function partyBillShown(party: PartyBooking, quote?: PartySettleQuote | null): PartyBillShown {
  const total = computePartyTotal(party);
  const outstanding = computePartyOutstanding(party);
  const paid = partyPaymentsTotal(party);
  const open = party.settlement?.state === 'open' ? party.settlement : null;
  const planned = billQuoteOf(party, quote);
  if (!open) {
    if (planned && !partySettlementLive(party.settlement)) {
      const totalSatang = planned.totalSatang + satang(partyLineItemsTotal(party) + partyExtraChargesTotal(party));
      // SCRUM-1200 — the WHOLE deposit: what is beyond the package's total is carried onto the
      // party's tab as a payment when it is settled, so it pays the guests' orders too.
      const depositSatang = planned.depositSatang + (planned.depositCarriedSatang ?? 0);
      return {
        total: totalSatang / 100,
        deposit: depositSatang / 100,
        paid,
        outstanding: Math.max(0, totalSatang - depositSatang - satang(paid)) / 100,
        settlementOwed: planned.balanceSatang / 100,
      };
    }
    return { total, deposit: party.availableDeposit ?? party.deposit, paid, outstanding, settlementOwed: 0 };
  }
  const takenAtTill = Math.max(0, open.paidSatang - open.depositSatang);
  return {
    total: (open.grossSatang + satang(total)) / 100,
    deposit: open.depositSatang / 100,
    paid: (takenAtTill + satang(paid)) / 100,
    outstanding: (open.outstandingSatang + satang(outstanding)) / 100,
    settlementOwed: open.outstandingSatang / 100,
  };
}

/**
 * SCRUM-936 — WHERE THE PLATFORM'S PRICE OF A PARTY NOT YET SETTLED STANDS:
 * nothing to price (no plan the platform holds, or a settlement open or
 * settled, which carries its own figures); being read (the plan, then the
 * Settle party preview on its counts); priced; or not priced, with the
 * sentence that says why (the platform's refusal, or no connection).
 */
export type PlannedQuote =
  | { state: 'none' }
  | { state: 'reading' }
  | { state: 'priced'; quote: PartySettleQuote }
  | { state: 'refused'; message: string }
  /**
   * SCRUM-1139 — the platform answered, and gives no price: it holds no plan
   * with a package for the party (`from: 'plan'`), or it refused to price the
   * plan's counts (`from: 'preview'`, its 409: a guest the package names no
   * price for). `reason` is its own sentence, the one the BEO record's Money
   * part shows beside "No quote from the POS".
   */
  | { state: 'no_quote'; reason: string; from: 'plan' | 'preview' };

export const NO_PLANNED_QUOTE: PlannedQuote = { state: 'none' };
/** SCRUM-1200 — how long the party page waits before asking again for a price nothing answered. */
export const PARTY_PRICE_RETRY_MS = 5_000;
const READING: PlannedQuote = { state: 'reading' };

/** What the bill says when the platform's price of the party could not be read. */
export const PARTY_BILL_UNREAD = 'What this party owes could not be read from the platform';

/** SCRUM-1139 — the words of a party the POS has no price for, on its bill and its buttons. */
export const PARTY_NO_PRICE_YET = 'No price yet';
export const PARTY_CANNOT_SETTLE_YET = 'Cannot be settled yet';
export const PARTY_DEPOSIT_NEEDS_PRICE = 'Take a deposit opens once the party has a price.';
/** A plan the platform could not read from the OTO App at all (its view missing, or not granted). */
export const PARTY_PLAN_UNREADABLE = "The platform cannot read this party's package from the OTO App, so it cannot be settled here";

/** Why the plan read gives no price: the platform's own sentence for a party with no package. */
export function noPlanReason(status: PartyPlanStatus): string {
  return status === 'seam_missing' || status === 'seam_not_granted' ? PARTY_PLAN_UNREADABLE : PARTY_SETTLE_REFUSALS.NO_PLAN.message;
}

/**
 * The preview's refusals that mean the platform has no price for the party:
 * no package, or a guest or an entertainment line the package names no price
 * for. Any other refusal (settled at another till meanwhile, a plan line gone)
 * is not about the price, and reads as a price not read, as before.
 */
const NO_PRICE_REFUSALS: ReadonlySet<string> = new Set([
  PARTY_SETTLE_REFUSALS.NO_PLAN.code,
  PARTY_SETTLE_REFUSALS.EXTRA_CHILD.code,
  PARTY_SETTLE_REFUSALS.EXTRA_ADULT.code,
  PARTY_SETTLE_REFUSALS.ENTERTAINMENT.code,
]);

/** The quote the bill is read on, once priced: none for a party settled on its tab. */
export function plannedQuoteOf(party: PartyBooking, planned: PlannedQuote): PartySettleQuote | null {
  return planned.state === 'priced' ? billQuoteOf(party, planned.quote) : null;
}

/**
 * SCRUM-936 — WHAT THE BILL CANNOT SAY YET. A party not settled whose tab
 * carries no package of its own (`basePrice` 0: the OTO App planned it, and
 * Settle party prices it) is owed its package. Until the platform's price is
 * in, its page shows a dash for the package, Total and Outstanding and takes
 * nothing — never "Fully paid"; when the platform would not price it, the
 * dash stays and `note` says why. Null when the bill can be read.
 */
export function partyBillUnpriced(party: PartyBooking, planned: PlannedQuote): { note: string | null } | null {
  if (partySettlementLive(party.settlement) || party.basePrice > 0) return null;
  if (planned.state === 'reading') return { note: null };
  if (planned.state === 'refused') return { note: planned.message };
  // SCRUM-1139: the platform's refusal of the plan's counts takes nothing, as a refusal always did.
  if (planned.state === 'no_quote' && planned.from === 'preview') return { note: planned.reason };
  return null;
}

/**
 * SCRUM-1139 — A PARTY THE POS HAS NO PRICE FOR. A party not settled whose tab
 * carries no package of its own (`basePrice` 0), for which the platform gives
 * no price: no package in the OTO App (the plan read's `no_package`), or its
 * refusal to price the plan's counts. Its page read the tab's ฿0 bill — "Total
 * ฿0", a green "Outstanding ฿0" and "Fully paid" — for a party that owes its
 * package. It now never reads paid, ฿0 or green: its Total says there is no
 * price yet, its Outstanding is a dash, the reason is the platform's own
 * sentence (the BEO record's), and its main button says it cannot be settled
 * yet. What may be taken is unchanged: with no package, money charged on its
 * tab is still taken there (`partyBillShown` reads the tab), and a refused
 * price takes nothing (`partyBillUnpriced`). Null when the bill has a price.
 */
export function partyBillNoQuote(party: PartyBooking, planned: PlannedQuote): { reason: string } | null {
  if (partySettlementLive(party.settlement) || party.basePrice > 0) return null;
  return planned.state === 'no_quote' ? { reason: planned.reason } : null;
}

/**
 * SCRUM-936 — WHAT A PARTIES LIST ROW SAYS ON ITS RIGHT: the outstanding the
 * party page shows (`partyBillShown` on the same quote, an open settlement's
 * balance included), else "Paid". While a party not settled is being priced
 * the row names no figure, and so does one whose package is owed but could
 * not be priced: never "Paid" while its package is owed. SCRUM-1139: nor for
 * a party the POS has no price for (`partyBillNoQuote`), as its page says.
 */
export type PartyListFigure = { kind: 'owed'; amount: number } | { kind: 'paid' } | null;

export function partyListFigure(party: PartyBooking, planned: PlannedQuote = NO_PLANNED_QUOTE): PartyListFigure {
  if (planned.state === 'reading' || partyBillUnpriced(party, planned) || partyBillNoQuote(party, planned)) return null;
  const bill = partyBillShown(party, plannedQuoteOf(party, planned));
  if (bill.outstanding > 0) return { kind: 'owed', amount: bill.outstanding };
  return { kind: 'paid' };
}

/**
 * What a planned quote is asked on: the party, its settlement, the counts
 * Settle party opens on, the plan with its kitchen plan, and the deposit (see
 * `usePlannedSettleQuote`). Two equal keys ask the same preview.
 */
export function plannedQuoteKey(
  party: PartyBooking,
  plan: NonNullable<PartyPlanRead['plan']>,
  kitchenPlan: PartyPlanRead['kitchenPlan'],
): string {
  return JSON.stringify([party.id, party.settlement?.id ?? null, party.settlement?.state ?? null,
    partySettleFormDefaults(plan, party), plan, kitchenPlan ?? null,
    party.deposit, party.availableDeposit ?? null]);
}

/**
 * SCRUM-1200 — THE BILL FROM THE PLAN READ ITSELF. The platform answers the
 * party read with the bill its preview would show for the plan it has just
 * read (`settleQuote`), so the page shows its bill after one read of the OTO
 * App's plan instead of two. It is taken only when it was asked for exactly
 * what the page would ask the preview: the same till, the same counts, and the
 * party as the read showed it is the party the page holds — its settlement and
 * its deposit the same (`plannedQuoteKey`). Anything else asks the preview, as
 * before. Shown only: Settle party prices the party again.
 */
export function openingQuoteOf(
  party: PartyBooking,
  planRead: PartyPlanRead,
  stationId: string | null,
  key: string,
): PartySettleQuote | null {
  const first = planRead.settleQuote;
  if (!first || !planRead.plan || first.stationId !== partyStationAsked(stationId)) return null;
  if (JSON.stringify(first.form) !== JSON.stringify(partySettleFormDefaults(planRead.plan, party))) return null;
  return plannedQuoteKey(first.party, planRead.plan, planRead.kitchenPlan) === key ? first.quote : null;
}

/**
 * SCRUM-936 — THE PLATFORM'S PRICE OF SETTLING A PARTY NOT YET SETTLED, on the
 * plan's counts (`partySettleFormDefaults`, the counts Settle party opens on),
 * through the same preview the Settle form reads (`POST /parties/:id/settle/
 * preview`, which writes nothing). `planRead` is the page's read of the plan
 * (`usePartyPlanReadState`): undefined while it is being read, null when it
 * could not be read.
 */
export function usePlannedSettleQuote(
  party: PartyBooking | null,
  planRead: PartyPlanRead | null | undefined,
  stationId: string | null,
): PlannedQuote {
  const [answer, setAnswer] = useState<{ key: string; outcome: PartySettlePreviewOutcome } | null>(null);
  const plan = planRead?.plan ?? null;
  const settling = party !== null && !partySettlementLive(party.settlement);
  /**
   * SCRUM-967 — the plan itself is in the key, the kitchen plan with it: the
   * platform prices each kitchen extra from the plan it reads, so a kitchen
   * change (saved on the till's Edit form, or in the OTO App and read at the
   * page's next read of the plan) moves the quote though the form's counts
   * stay as they were. While the new quote is read the bill and Take balance
   * wait (`reading`), never showing the figure from before the change.
   *
   * SCRUM-1100 — the party's deposit is in the key too: a deposit taken on the
   * page (Take a deposit), paid by link or at another till moves the quote's
   * deposit and balance though neither the plan nor the counts moved, so the
   * bill and Take balance never name the balance from before the deposit.
   */
  const key = party && settling && plan ? plannedQuoteKey(party, plan, planRead?.kitchenPlan) : null;
  // SCRUM-1200 — the bill the plan read answered for exactly this ask: no preview is asked for it.
  const opening = key && party && planRead ? openingQuoteOf(party, planRead, stationId, key) : null;
  // SCRUM-1200 — a price that could not be read because nothing answered (no connection, the
  // platform restarting) is asked again by itself, so the bill never waits on another press.
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!key || !plan || !party || opening) return;
    let live = true;
    let again: ReturnType<typeof setTimeout> | null = null;
    // SCRUM-1200 — an ask the screen no longer waits for (it left, or the plan moved) is stopped.
    const stop = new AbortController();
    // SCRUM-1218 — the bill: priced without the party day's door rule, as the deposit's ceiling is.
    void previewSettlementOnPlatform({ party, form: partySettleFormDefaults(plan, party), stationId, signal: stop.signal, bill: true }).then((outcome) => {
      if (!live) return;
      setAnswer({ key, outcome });
      if (!outcome.ok && (outcome.unanswered || (outcome.status !== undefined && outcome.status >= 500))) {
        again = setTimeout(() => setRetry((n) => n + 1), PARTY_PRICE_RETRY_MS);
      }
    });
    return () => {
      live = false;
      stop.abort();
      if (again) clearTimeout(again);
    };
    // The key holds everything the quote is asked on; a bill from the plan read asks nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, retry, opening !== null]);
  if (!settling) return NO_PLANNED_QUOTE;
  if (planRead === undefined) return READING;
  if (planRead === null) return { state: 'refused', message: `${PARTY_BILL_UNREAD}. Open the party again to read it.` };
  // SCRUM-1139 — the platform holds no plan with a package for it: no price, and its reason.
  if (!plan) return { state: 'no_quote', reason: noPlanReason(planRead.status), from: 'plan' };
  if (!key) return NO_PLANNED_QUOTE;
  if (opening) return { state: 'priced', quote: opening };
  if (answer?.key !== key) return READING;
  if (answer.outcome.ok) return { state: 'priced', quote: answer.outcome.quote };
  // SCRUM-1139 — the platform refused to price the plan's counts: its own words, as the BEO shows them.
  if (answer.outcome.status === 409 && answer.outcome.code !== undefined && NO_PRICE_REFUSALS.has(answer.outcome.code)) {
    return { state: 'no_quote', reason: answer.outcome.message, from: 'preview' };
  }
  return { state: 'refused', message: `${PARTY_BILL_UNREAD} — ${answer.outcome.message}` };
}

/**
 * SCRUM-1139 — WHAT A SETTLED PARTY WAS BILLED AND PAID, AS ITS PAGE SHOWS IT.
 * Since SCRUM-804 the tab's own bill zeroes the package and the deposit once a
 * settlement holds them, and `partyBillShown` reads that bill for a settled
 * party — it is what Take balance takes, and stays so. Shown on its own it
 * said "Total ฿0 · Deposit paid −฿0" for a party paid in full (SCRUM-916 put
 * the settlement's figures on the page while it is open only). The page now
 * shows the settlement sale's own figures beside the tab's: its total, the
 * deposit it recorded as paid in advance, and each tender its till took in
 * the receipt's words (`readSettlementSaleOnPlatform`) — or, until that read
 * answers, or when its tenders do not add up to the settlement's own money
 * taken, that figure in one "Payments taken" row. The tab's own payments
 * follow; Outstanding stays the tab's. Null unless the settlement is settled.
 */
export interface PartySettledBill {
  /** The sale's total, with what the tab holds of its own. */
  total: number;
  /** The deposit the sale recorded as paid in advance. */
  deposit: number;
  /** The rows under the deposit: each tender of the sale, then the tab's own payments. */
  payments: { label: string; amount: number }[];
}

export function partySettledBill(party: PartyBooking, sale: PartySettlementSaleRead | null | undefined): PartySettledBill | null {
  const s = party.settlement;
  if (!s || s.state !== 'settled') return null;
  const tab = partyBillShown(party);
  const tabPaid = satang(tab.paid);
  const takenAtTill = Math.max(0, s.paidSatang - s.depositSatang);
  const tenders = sale && sale.saleId === s.saleId ? sale.tenders : [];
  const named = tenders.length > 0 && tenders.reduce((sum, t) => sum + t.amountSatang, 0) === takenAtTill;
  const payments = named
    ? [
        ...tenders.map((t) => ({ label: t.label, amount: t.amountSatang / 100 })),
        ...(tabPaid > 0 ? [{ label: 'Payments taken', amount: tab.paid }] : []),
      ]
    : takenAtTill + tabPaid > 0
      ? [{ label: 'Payments taken', amount: (takenAtTill + tabPaid) / 100 }]
      : [];
  return { total: (s.grossSatang + satang(tab.total)) / 100, deposit: s.depositSatang / 100, payments };
}

/**
 * SCRUM-1139 — A SETTLEMENT REFUNDED. A refunded settlement releases the
 * party, which is priced again as before (the bill reads the platform's quote,
 * and the deposit stays with it: the owner's ruling of 3 December). Its page
 * names the refund above the package: the settlement's receipt here, and under
 * the bill each refund's number and what it gave back, and the deposit it left
 * with the party (`partySettlementRefundNotes`). Null otherwise.
 */
export function partySettlementRefundLine(settlement: PartyBooking['settlement'] | null | undefined): { label: string; value: string } | null {
  if (!settlement || settlement.state !== 'refunded') return null;
  return { label: 'Settlement refunded', value: `Receipt ${settlement.receiptNumber ?? '—'}` };
}

/** Each refund of the settlement sale, and the deposit it left with the party, as sentences. */
export function partySettlementRefundNotes(
  settlement: PartyBooking['settlement'] | null | undefined,
  sale: PartySettlementSaleRead | null | undefined,
): string[] {
  if (!settlement || !sale || sale.saleId !== settlement.saleId) return [];
  if (settlement.state !== 'settled' && settlement.state !== 'refunded') return [];
  return sale.refunds.flatMap((r) => [
    r.givenBack
      ? `Refund ${r.number}: ฿${satangText(r.amountSatang)} given back.`
      : `Refund ${r.number}: ฿${satangText(r.amountSatang)}, not all given back yet (History shows where it stands).`,
    ...(r.retainedDepositSatang > 0 ? [`The deposit of ฿${satangText(r.retainedDepositSatang)} stays with the party.`] : []),
  ]);
}

/**
 * SCRUM-1139 — the settlement sale of a party settled or refunded, read once
 * for each state of it (`readSettlementSaleOnPlatform`): undefined while it is
 * read, null when there is none to read or it could not be read.
 */
export function usePartySettlementSale(
  settlement: PartyBooking['settlement'] | null | undefined,
): PartySettlementSaleRead | null | undefined {
  const [read, setRead] = useState<{ key: string; sale: PartySettlementSaleRead | null } | null>(null);
  const saleId = settlement && (settlement.state === 'settled' || settlement.state === 'refunded') ? settlement.saleId : null;
  const key = saleId && settlement ? JSON.stringify([saleId, settlement.state, settlement.paidSatang]) : null;
  useEffect(() => {
    if (!key || !saleId) return;
    let live = true;
    void readSettlementSaleOnPlatform(saleId).then((sale) => {
      if (live) setRead({ key, sale });
    });
    return () => {
      live = false;
    };
    // The key holds the sale and the state it is read for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!key) return null;
  return read?.key === key ? read.sale : undefined;
}

/**
 * SCRUM-936 — the same price for a screen that has not read the party's plan:
 * a parties list row. Reads the plan (`GET /parties/:id`) once for a party not
 * yet settled, then asks for the price as the party pages do. The party pages
 * (counter and phone) price it from their own plan read
 * (`usePartyPlanReadState`), the one that also feeds their kitchen sections.
 */
export function usePartyPlannedQuote(party: PartyBooking | null, stationId: string | null): PlannedQuote {
  const [read, setRead] = useState<{ id: string; read: PartyPlanRead | null } | null>(null);
  const id = party && !partySettlementLive(party.settlement) ? party.id : null;
  useEffect(() => {
    if (!id || !party) return;
    let live = true;
    // SCRUM-1200 — the read answers the row's bill too, at this till; a row that leaves (a party
    // opened, another day) stops its read, so the page it opened is not kept waiting behind it.
    const stop = new AbortController();
    void readPartyPlanOnPlatform({ id: party.id, branchId: party.branchId }, { stationId, signal: stop.signal }).then((answer) => {
      if (live) setRead({ id, read: answer });
    });
    return () => {
      live = false;
      stop.abort();
    };
    // The party's id is what the plan is read for.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return usePlannedSettleQuote(party, id && read?.id === id ? read.read : undefined, stationId);
}
