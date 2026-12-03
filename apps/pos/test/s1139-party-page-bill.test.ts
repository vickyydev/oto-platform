import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PARTY_SETTLE_REFUSALS,
  type EventView,
  type PartyPlan,
  type PartySettleQuote,
  type PartySettlementView,
  type PaymentAttemptView,
} from '@oto/shared';
import { api, ApiError } from '@/api/client';
import { toOtoEvent } from '@/api/events';
import { partySettlementSaleOf } from '@/api/parties';
import { PartyDetail } from '@/components/parties/PartyDetail';
import { PartyBalanceModal } from '@/components/parties/PartyBalanceModal';
import { PartySettleModal } from '@/components/parties/PartySettleModal';
import { MobilePartyDetail } from '@/components/mobile/parties/MobilePartyDetail';
import {
  partyBillNoQuote,
  partyBillShown,
  partyListFigure,
  partySettledBill,
  type PlannedQuote,
} from '@/lib/partySettlementBill';
import { PartyRowFigure } from '@/pages/Events';
import { MobilePartyRowFigure } from '@/components/mobile/parties/MobileEventsList';
import type { PartyBooking } from '@/types';
import { asTab, billOne, billTwo, dishA, drinkB } from './support/party-additional-bills';
import { renderHook } from './support/hooks';

/**
 * SCRUM-1139 — WHAT THE POS PARTY PAGE SHOWS A CASHIER BEFORE MONEY IS TAKEN.
 *
 * Seen by the staging verification of 3 December 2026 (BEO-verification, items
 * B32 and B26, pictures c03 and c02), each confirmed by a second tester:
 *
 *   1. A party the POS cannot price (no package in the OTO App) read "Base
 *      package ฿0 · Total ฿0 · Deposit paid −฿0 · Outstanding ฿0" in green,
 *      with a disabled "Fully paid" and no reason, while the BEO record said
 *      "No quote from the POS" and why. The plan read's `no_package` gave no
 *      quote, `partyBillUnpriced` answered null for it, and the page fell back
 *      to the tab's ฿0 bill (SCRUM-936 kept "as before" for a party with no
 *      plan).
 *   2. A settled party (a ฿20,410 sale with a ฿500 cash deposit, receipt
 *      Z718-000012) read "Total ฿0 · Deposit paid −฿0": since SCRUM-804 the
 *      tab's bill zeroes the package and the deposit once a settlement holds
 *      them, and the page read only that once the sale was settled (SCRUM-916
 *      fixed the open settlement only).
 *
 * Now a party with no price says so and why, in the platform's words, and is
 * never paid, ฿0 or green; a settled party shows its sale's total, its deposit
 * and each tender, and a refunded one its refund and the deposit that stays.
 * Only what the page shows changes: what Take balance, Take a deposit and
 * Settle party take, and when they open, is as before (`partyBillShown`).
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1139';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';
const SALE = '0190a0a0-0000-7000-8000-00000000a139';
const T = '2026-12-03';

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const harness = await import('./support/hooks');
  const hooks = {
    useState: harness.useState,
    useRef: harness.useRef,
    useMemo: harness.useMemo,
    useCallback: harness.useCallback,
    useEffect: harness.useEffect,
  };
  return { ...real, ...hooks, default: { ...real, ...hooks } };
});
vi.mock('@/api/catalogBridge', () => ({
  apiBranchIdForSlug: (slug: string) => (slug === 'hkt-central' ? HKT_CENTRAL : null),
}));
vi.mock('@/api/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/client')>();
  return { ...original, api: { ...original.api, get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() } };
});
vi.mock('@/lib/lane', () => ({ currentLane: () => 'platform', viaLane: (onPlatform: () => unknown) => onPlatform() }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), useToast: () => ({ toasts: [], toast: vi.fn(), dismiss: vi.fn() }) }));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ operator: { id: 'acc-som', name: 'Som (Reception)' }, locked: false, can: () => true }),
}));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: TILL, name: 'ZZ TEST till' } }) }));
vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', name: 'HKT Central' } }) }));
vi.mock('@/i18n/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en', setLang: () => undefined, t: (key: string) => key }) }));
vi.mock('@/lib/customerDisplayPref', () => ({ useCustomerDisplayPref: () => [true, () => undefined] }));
vi.mock('@/lib/themePref', () => ({ useCustomerTheme: () => ['dark', () => undefined] }));

const getMock = vi.mocked(api.get);
const postMock = vi.mocked(api.post);

// --- The platform's answers, in the verification's own figures --------------------

const PLAN: PartyPlan = {
  eventId: PARTY,
  partyDate: T,
  startTime: '14:00',
  endTime: '17:00',
  package: {
    templateId: 'floresta',
    name: 'Birthday package, Central Floresta',
    hours: 3,
    kidsIncluded: 10,
    adultsIncluded: 4,
    socksIncluded: -1,
    priceWeekdaySatang: 1_690_000,
    priceWeekendSatang: 1_890_000,
    extraChildWeekdaySatang: null,
    extraChildWeekendSatang: null,
    extraAdultWeekdaySatang: 35_000,
    extraAdultWeekendSatang: 50_000,
    includedLines: [],
  },
  counts: { kidsExpected: 10, adultsExpected: 4 },
  addOns: [],
  entertainment: [],
  setMenu: [],
  barItems: [],
  kitchen: null,
  settlement: { depositSatang: 50_000, posSaleId: null },
};

/** Party 1 before money: the package ฿16,900 and ฿3,510 of dishes, ฿20,410 in all. */
const QUOTE: PartySettleQuote = {
  partyDate: T,
  rateMode: 'weekday',
  packageName: 'Birthday package, Central Floresta',
  lines: [],
  packageSatang: 1_690_000,
  extraChildren: 0,
  extraChildrenSatang: 0,
  extraAdults: 0,
  extraAdultsSatang: 0,
  freeSocks: 10,
  paidSocks: 0,
  socksSatang: 0,
  addOnsSatang: 351_000,
  entertainmentSatang: 0,
  totalSatang: 2_041_000,
  creditSatang: 0,
  depositSatang: 0,
  balanceSatang: 2_041_000,
  walkUps: 0,
  walkUpsSatang: 0,
};
/** The same after the ฿500 cash deposit (and after the refund, which leaves it with the party). */
const DEPOSITED: PartySettleQuote = { ...QUOTE, depositSatang: 50_000, balanceSatang: 1_991_000 };

/** Settled in cash: Z718-000012, ฿20,410 = deposit ฿500 + cash ฿19,910. */
const SETTLED: PartySettlementView = {
  id: 'settlement-1139',
  saleId: SALE,
  state: 'settled',
  receiptNumber: 'Z718-000012',
  grossSatang: 2_041_000,
  paidSatang: 2_041_000,
  outstandingSatang: 0,
  depositSatang: 50_000,
  kids: 10,
  adults: 4,
  createdAt: `${T}T13:13:00.000Z`,
  settledAt: `${T}T13:14:00.000Z`,
  writeBack: 'synced',
};
/** The manager's same-day whole refund: the cash back, the deposit's record on the sale cancelled. */
const REFUNDED: PartySettlementView = { ...SETTLED, state: 'refunded', paidSatang: 1_991_000 };

function attempt(over: Partial<PaymentAttemptView>): PaymentAttemptView {
  return {
    id: 'attempt',
    saleId: SALE,
    method: 'cash',
    provider: 'manual',
    status: 'approved',
    amountSatang: 0,
    tenderedSatang: null,
    changeSatang: null,
    terminalRef: null,
    tid: null,
    approvalCode: null,
    last4: null,
    invoiceNo: null,
    tranRef: null,
    actionId: null,
    offline: false,
    paidAt: `${T}T13:14:00.000Z`,
    createdAt: `${T}T13:14:00.000Z`,
    ...over,
  };
}
const DEPOSIT_ON_SALE = attempt({ id: 'attempt-deposit', method: 'other', amountSatang: 50_000, partyDeposit: true });
const CASH = attempt({ id: 'attempt-cash', amountSatang: 1_991_000, tenderedSatang: 2_000_000, changeSatang: 9_000 });

/** `GET /sales/:id` as History reads it. */
const saleDetail = (attempts: PaymentAttemptView[], refunds: unknown[] = []) => ({
  sale: { id: SALE, status: refunds.length ? 'refunded' : 'finalised', receiptNumber: 'Z718-000012' },
  lines: [],
  discounts: [],
  attempts,
  refunds,
});
const REFUND = {
  id: 'refund-1',
  saleId: SALE,
  stationId: TILL,
  number: 'Z718-R-000003',
  amountSatang: 1_991_000,
  retainedPartyDepositSatang: 50_000,
  mode: 'whole',
  reason: 'ZZ TEST',
  note: null,
  lines: [],
  tenderAllocation: [],
  approvedBy: { accountId: 'acc-manager', name: 'ZZ TEST manager' },
  createdBy: { accountId: 'acc-manager', name: 'ZZ TEST manager' },
  pending: false,
  createdAt: `${T}T13:16:00.000Z`,
};

function viewOf(settlement: PartySettlementView | null, money: { totalValueSatang?: number; depositSatang?: number } = {}): EventView {
  return {
    id: PARTY,
    branchId: HKT_CENTRAL,
    type: 'party',
    appEventType: 'birthday',
    status: 'upcoming',
    appStatus: 'upcoming',
    archived: false,
    title: 'ZZ TEST SCRUM-1139 party',
    startDate: T,
    endDate: T,
    cancelledDays: [],
    startTime: '14:00',
    endTime: '17:00',
    location: 'ZZ TEST Party Room V',
    expectedKids: 10,
    expectedAdults: 4,
    entryPrice: null,
    party: {
      childName: 'ZZ TEST child',
      kidTurningAge: 7,
      bookingName: null,
      parentName: 'ZZ TEST parent',
      parentPhone: null,
      activities: null,
      decoration: null,
      totalValueSatang: money.totalValueSatang ?? 0,
      depositSatang: money.depositSatang ?? 0,
      depositDate: T,
      walkUpCharges: [],
      charges: [],
      payments: [],
      lastEdited: null,
      editSync: null,
      settlement,
    },
    attendeeCount: 0,
    attendees: [],
    roster: { arrived: 0, expected: 0, currentlyIn: 0, outstanding: 0, all: 0 },
  };
}

const partyOf = (settlement: PartySettlementView | null, money?: { totalValueSatang?: number; depositSatang?: number }) =>
  toOtoEvent(viewOf(settlement, money), 'hkt-central') as unknown as PartyBooking;

/** What the platform answers: the plan read, Settle party's preview, and the settlement sale. */
function serve(opts: {
  plan?: PartyPlan | null;
  quote?: PartySettleQuote | Error;
  sale?: unknown;
}) {
  const plan = opts.plan === undefined ? PLAN : opts.plan;
  getMock.mockReset();
  getMock.mockImplementation((async (url: string) => {
    if (url.startsWith(`/parties/${PARTY}`)) {
      return { branchId: HKT_CENTRAL, date: T, event: viewOf(null), plan, planStatus: plan ? 'ready' : 'no_package' };
    }
    if (url === `/sales/${SALE}`) {
      if (opts.sale instanceof Error) throw opts.sale;
      return opts.sale ?? { member: null };
    }
    return { member: null };
  }) as unknown as typeof api.get);
  postMock.mockReset();
  postMock.mockImplementation((async (url: string) => {
    if (url === `/parties/${PARTY}/settle/preview`) {
      const quote = opts.quote ?? QUOTE;
      if (quote instanceof Error) throw quote;
      return { quote };
    }
    return undefined;
  }) as unknown as typeof api.post);
}

beforeEach(() => serve({}));

// --- Reading the screen (the s916 / s936 harness) ------------------------------------

interface El {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}
const isEl = (n: unknown): n is El => !!n && typeof n === 'object' && 'type' in n && 'props' in n;
function* walk(node: unknown): Generator<El> {
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child);
    return;
  }
  if (!isEl(node)) return;
  yield node;
  for (const value of Object.values(node.props)) {
    if (Array.isArray(value) || isEl(value)) yield* walk(value);
  }
}
const textOf = (node: unknown): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return ` ${textOf(node.props.children)} `;
  return '';
};
/** Each info row of the screen as "label value", in order. */
const rowsOf = (tree: unknown) =>
  [...walk(tree)]
    .filter((el) => typeof el.props.label === 'string' && el.props.value !== undefined)
    .map((el) => `${el.props.label as string} ${textOf(el.props.value).replace(/\s+/g, ' ').trim()}`);
const flat = (tree: unknown) => [textOf(tree), ...rowsOf(tree)].join(' ').replace(/\s+/g, ' ');
function buttonIn(tree: unknown, words: string): El | null {
  for (const el of walk(tree)) {
    if (!('onClick' in el.props) && !('disabled' in el.props)) continue;
    const text = textOf(el.props.children).replace(/\s+/g, ' ').trim();
    if (text === words) return el;
  }
  return null;
}
const elementOf = (tree: unknown, type: unknown): El | null => {
  for (const el of walk(tree)) if (el.type === type) return el;
  return null;
};
/** The Outstanding figure's element on either page (the big figure beside "Outstanding"). */
function outstandingOf(tree: unknown): El | null {
  for (const el of walk(tree)) {
    const kids = el.props.children;
    if (!Array.isArray(kids) || kids.length !== 2) continue;
    if (!isEl(kids[0]) || textOf(kids[0]).trim() !== 'Outstanding' || !isEl(kids[1])) continue;
    return kids[1];
  }
  return null;
}
async function settle() {
  for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
const partyPage = (party: PartyBooking) =>
  renderHook((p: Record<string, unknown>) => PartyDetail(p as never), {
    party,
    surface: 'till',
    onBack: () => undefined,
    onChanged: () => undefined,
  } as Record<string, unknown>);
const phonePage = (party: PartyBooking) =>
  renderHook((p: Record<string, unknown>) => MobilePartyDetail(p as never), {
    party,
    stationId: TILL,
    onBack: () => undefined,
    onTakePayment: vi.fn(),
    onAddFnb: () => undefined,
  } as Record<string, unknown>);

const NO_PACKAGE = PARTY_SETTLE_REFUSALS.NO_PLAN.message;
const EXTRA_CHILD = PARTY_SETTLE_REFUSALS.EXTRA_CHILD;
const extraChildRefused = () => new ApiError(409, EXTRA_CHILD.code, EXTRA_CHILD.message);

/** A party the POS cannot price: never paid, never ฿0, never green. */
function expectNoPrice(tree: unknown, reason: string) {
  const text = flat(tree);
  expect(text).toContain('Total No price yet');
  expect(text).toContain('Outstanding —');
  expect(text).toContain(reason);
  for (const wrong of ['Fully paid', 'Total ฿0', 'Outstanding ฿0', 'Paid']) expect(text.includes(wrong), wrong).toBe(false);
  const figure = outstandingOf(tree);
  expect(figure === null).toBe(false);
  expect(String(figure!.props.className)).toContain('text-muted-foreground');
  expect(String(figure!.props.className).includes('emerald')).toBe(false);
  return text;
}

// =============================================================================

describe('SCRUM-1139 — fault 1: a party the POS cannot price never reads paid', () => {
  it('the cause: no package gives no quote, and the bill now says so instead of the tab’s ฿0', async () => {
    serve({ plan: null });
    const page = partyPage(partyOf(null));
    await settle();
    // The money figures the page acts on are the tab's, exactly as before: nothing owed on the tab.
    expect(partyBillShown(partyOf(null))).toEqual({ total: 0, deposit: 0, paid: 0, outstanding: 0, settlementOwed: 0 });
    expectNoPrice(page.result.current, NO_PACKAGE);
    expect(rowsOf(page.result.current)).toContain('Base package —');
    expect(rowsOf(page.result.current)).toContain('Deposit paid −฿0');
  });

  it('no package, counter: the main button says it cannot be settled yet, off, with the reason under it', async () => {
    serve({ plan: null });
    const page = partyPage(partyOf(null));
    await settle();
    const tree = page.result.current;
    expect(buttonIn(tree, 'Fully paid')).toBeNull();
    expect(buttonIn(tree, 'Take balance —')).toBeNull();
    const main = buttonIn(tree, 'Cannot be settled yet');
    expect(main === null).toBe(false);
    expect(main!.props.disabled).toBe(true);
    expect(main!.props.title).toBe(NO_PACKAGE);
    // The reason stands under the buttons, and in the bill card.
    const said = [...walk(tree)].filter((el) => el.type === 'p' && textOf(el.props.children).trim() === NO_PACKAGE);
    expect(said.length).toBe(2);
  });

  it('no package, counter: Take a deposit stays off as the platform refuses it (nothing on the tab), and says why', async () => {
    serve({ plan: null });
    const page = partyPage(partyOf(null));
    await settle();
    const tree = page.result.current;
    const deposit = buttonIn(tree, 'Take a deposit');
    expect(deposit === null).toBe(false);
    expect(deposit!.props.disabled).toBe(true);
    expect(deposit!.props.title).toBe('Take a deposit opens once the party has a price.');
    expect(flat(tree)).toContain('Take a deposit opens once the party has a price.');
  });

  it('no package with food on its tab: the tab’s balance and a deposit against it are taken as before', async () => {
    serve({ plan: null });
    const charged: PartyBooking = {
      ...partyOf(null),
      partyExtraCharges: [{ id: 'fnb-1', kind: 'fnb', items: [{ name: 'ZZ TEST juice', qty: 2, lineTotal: 240 }], total: 240,
        chargedBy: 'Som', chargedById: 'acc-som', chargedAt: `${T}T08:00:00.000Z` }],
    };
    const page = partyPage(charged);
    await settle();
    const tree = page.result.current;
    // What the page may take is unchanged: the tab's ฿240, on the tab's balance screen.
    const take = buttonIn(tree, 'Take balance ฿240');
    expect(take === null).toBe(false);
    expect(take!.props.disabled).toBe(false);
    (take!.props.onClick as () => void)();
    await settle();
    expect(elementOf(page.result.current, PartyBalanceModal)?.props.open).toBe(true);
    expect(buttonIn(page.result.current, 'Take a deposit')!.props.disabled).toBe(false);
    // And the bill still says the party has no price, never a ฿240 total.
    const text = flat(page.result.current);
    expect(text).toContain('Total No price yet');
    expect(text).toContain('Extra charges +฿240');
    expect(text).toContain(NO_PACKAGE);
    expect(text.includes('Take a deposit opens once the party has a price.')).toBe(false);
  });

  it('an extra child the package names no price for: the platform’s own words, and nothing taken', async () => {
    serve({ quote: extraChildRefused() });
    const page = partyPage(partyOf(null));
    await settle();
    const tree = page.result.current;
    const text = expectNoPrice(tree, EXTRA_CHILD.message);
    expect(text.includes('could not be read')).toBe(false);
    expect(rowsOf(tree)).toContain('Birthday package, Central Floresta —');
    const main = buttonIn(tree, 'Cannot be settled yet');
    expect(main === null).toBe(false);
    expect(main!.props.disabled).toBe(true);
    expect(buttonIn(tree, 'Take a deposit')!.props.disabled).toBe(true);
    // Settle party itself still opens on the plan, where the platform says the same.
    expect(buttonIn(tree, 'Settle party') === null).toBe(false);
  });

  it('a preview that could not be read at all still says so, as before', async () => {
    serve({ quote: new Error('offline') });
    const page = partyPage(partyOf(null));
    await settle();
    const text = flat(page.result.current);
    expect(text).toContain('What this party owes could not be read from the platform — offline');
    expect(text).toContain('Total —');
    expect(buttonIn(page.result.current, 'Take balance —') === null).toBe(false);
  });

  it('the phone: Due —, no price yet and why, and its button says it cannot be settled yet', async () => {
    for (const [answer, reason] of [[{ plan: null }, NO_PACKAGE], [{ quote: extraChildRefused() }, EXTRA_CHILD.message]] as const) {
      serve(answer);
      const page = phonePage(partyOf(null));
      await settle();
      const tree = page.result.current;
      const text = expectNoPrice(tree, reason);
      expect(text).toContain('Due —');
      const button = buttonIn(tree, 'Cannot be settled yet');
      expect(button === null).toBe(false);
      expect(button!.props.disabled).toBe(true);
      const under = [...walk(tree)].filter((el) => el.type === 'p' && textOf(el.props.children).trim() === reason);
      expect(under.length).toBe(2);
    }
  });

  it('the parties lists name no figure for it, never Paid', async () => {
    serve({ plan: null });
    const desk = renderHook((p: { party: PartyBooking }) => PartyRowFigure(p), { party: partyOf(null) });
    const phone = renderHook((p: { party: PartyBooking }) => MobilePartyRowFigure(p), { party: partyOf(null) });
    await settle();
    expect(desk.result.current).toBeNull();
    expect(phone.result.current).toBeNull();
    const noQuote: PlannedQuote = { state: 'no_quote', reason: NO_PACKAGE, from: 'plan' };
    expect(partyListFigure(partyOf(null), noQuote)).toBeNull();
    expect(partyBillNoQuote(partyOf(null), noQuote)).toEqual({ reason: NO_PACKAGE });
    // A party whose tab carries its own price is priced by the tab, as before.
    expect(partyBillNoQuote(partyOf(null, { totalValueSatang: 1_690_000 }), noQuote)).toBeNull();
    expect(partyListFigure(partyOf(null, { totalValueSatang: 1_690_000 }), noQuote)).toEqual({ kind: 'owed', amount: 16_900 });
  });
});

describe('SCRUM-1139 — fault 2: a settled party shows what was billed and paid, from its sale', () => {
  it('the cause: the tab’s bill (what Take balance takes) is still zero, and the page reads the sale beside it', () => {
    const party = partyOf(SETTLED);
    expect(partyBillShown(party)).toEqual({ total: 0, deposit: 0, paid: 0, outstanding: 0, settlementOwed: 0 });
    const sale = partySettlementSaleOf(SALE, saleDetail([DEPOSIT_ON_SALE, CASH]));
    expect(sale).toEqual({ saleId: SALE, tenders: [{ label: 'Cash', amountSatang: 1_991_000 }], refunds: [] });
    expect(partySettledBill(party, sale)).toEqual({ total: 20_410, deposit: 500, payments: [{ label: 'Cash', amount: 19_910 }] });
    // Before the sale is read, or when its tenders do not add up: the settlement's own figure.
    expect(partySettledBill(party, undefined)).toEqual({ total: 20_410, deposit: 500, payments: [{ label: 'Payments taken', amount: 19_910 }] });
    expect(partySettledBill(party, partySettlementSaleOf(SALE, saleDetail([DEPOSIT_ON_SALE])))).toEqual({
      total: 20_410, deposit: 500, payments: [{ label: 'Payments taken', amount: 19_910 }],
    });
    expect(partySettledBill(partyOf(null), undefined)).toBeNull();
    expect(partySettledBill(partyOf(REFUNDED), undefined)).toBeNull();
  });

  it('counter: Party settled · Receipt, Total ฿20410, Deposit paid −฿500, Cash −฿19910, Outstanding ฿0', async () => {
    serve({ sale: saleDetail([DEPOSIT_ON_SALE, CASH]) });
    const page = partyPage(partyOf(SETTLED));
    await settle();
    const tree = page.result.current;
    // The bill's rows in order (Total and Outstanding are the card's own lines between them).
    expect(rowsOf(tree).slice(0, 3)).toEqual(['Party settled Receipt Z718-000012', 'Deposit paid −฿500', 'Cash −฿19910']);
    const text = flat(tree);
    expect(text).toContain('Total ฿20410');
    expect(text).toContain('Outstanding ฿0');
    for (const wrong of ['Total ฿0', 'Deposit paid −฿0']) expect(text.includes(wrong), wrong).toBe(false);
    // It is paid: Fully paid, off, and the settle button names the receipt, as before.
    expect(buttonIn(tree, 'Fully paid')!.props.disabled).toBe(true);
    expect(buttonIn(tree, 'Settled, receipt Z718-000012')!.props.disabled).toBe(true);
    expect(buttonIn(tree, 'Take a deposit')).toBeNull();
  });

  it('counter, the sale not read: the settlement’s own figures, never ฿0', async () => {
    serve({ sale: new Error('offline') });
    const page = partyPage(partyOf(SETTLED));
    await settle();
    const text = flat(page.result.current);
    expect(text).toContain('Total ฿20410');
    expect(text).toContain('Deposit paid −฿500');
    expect(text).toContain('Payments taken −฿19910');
    expect(text.includes('Total ฿0')).toBe(false);
  });

  it('phone: the same figures, and Fully paid', async () => {
    serve({ sale: saleDetail([DEPOSIT_ON_SALE, CASH]) });
    const page = phonePage(partyOf(SETTLED));
    await settle();
    const tree = page.result.current;
    const text = flat(tree);
    for (const words of ['Party settled Receipt Z718-000012', 'Total ฿20410', 'Deposit paid −฿500', 'Cash −฿19910', 'Outstanding ฿0']) {
      expect(text).toContain(words);
    }
    expect(text.includes('Deposit paid −฿0')).toBe(false);
    expect(buttonIn(tree, 'Fully paid')!.props.disabled).toBe(true);
  });

  it('settled, then refunded the same day: the refund, the deposit that stays, and the party owed again as the BEO says', async () => {
    serve({ quote: DEPOSITED, sale: saleDetail([{ ...DEPOSIT_ON_SALE, status: 'cancelled' }, CASH], [REFUND]) });
    const party = partyOf(REFUNDED, { depositSatang: 50_000 });
    const page = partyPage(party);
    await settle();
    const tree = page.result.current;
    const rows = rowsOf(tree);
    expect(rows.slice(0, 3)).toEqual([
      'Settlement refunded Receipt Z718-000012',
      'Birthday package, Central Floresta ฿16900',
      'Add-ons and extras ฿3510',
    ]);
    const text = flat(tree);
    expect(text).toContain('Total ฿20410');
    expect(text).toContain('Deposit paid −฿500');
    expect(text).toContain('Outstanding ฿19910');
    expect(text).toContain('Refund Z718-R-000003: ฿19910 given back.');
    expect(text).toContain('The deposit of ฿500 stays with the party.');
    // What may be taken is as before: the party can be settled again for what it owes.
    expect(partyBillShown(party, DEPOSITED)).toEqual({ total: 20_410, deposit: 500, paid: 0, outstanding: 19_910, settlementOwed: 19_910 });
    const take = buttonIn(tree, 'Take balance ฿19910');
    expect(take === null).toBe(false);
    (take!.props.onClick as () => void)();
    await settle();
    expect(elementOf(page.result.current, PartySettleModal)?.props.open).toBe(true);
  });

  it('phone, refunded: the same words', async () => {
    serve({ quote: DEPOSITED, sale: saleDetail([{ ...DEPOSIT_ON_SALE, status: 'cancelled' }, CASH], [REFUND]) });
    const page = phonePage(partyOf(REFUNDED, { depositSatang: 50_000 }));
    await settle();
    const text = flat(page.result.current);
    for (const words of ['Settlement refunded Receipt Z718-000012', 'Total ฿20410', 'Deposit paid −฿500', 'Outstanding ฿19910',
      'Refund Z718-R-000003: ฿19910 given back.', 'The deposit of ฿500 stays with the party.']) {
      expect(text).toContain(words);
    }
  });
});

describe('SCRUM-1139 — every other state reads as before', () => {
  it('priced and unpaid', async () => {
    serve({ quote: QUOTE });
    const page = partyPage(partyOf(null));
    await settle();
    const tree = page.result.current;
    expect(rowsOf(tree).slice(0, 2)).toEqual(['Birthday package, Central Floresta ฿16900', 'Add-ons and extras ฿3510']);
    const text = flat(tree);
    for (const words of ['Total ฿20410', 'Deposit paid −฿0', 'Outstanding ฿20410']) expect(text).toContain(words);
    expect(text.includes('No price yet')).toBe(false);
    expect(buttonIn(tree, 'Take balance ฿20410')!.props.disabled).toBe(false);
    expect(buttonIn(tree, 'Take a deposit')!.props.disabled).toBe(false);
    expect(buttonIn(tree, 'Take a deposit')!.props.title).toBeUndefined();
    expect(String(outstandingOf(tree)!.props.className)).toContain('text-amber-400');
  });

  it('a deposit taken', async () => {
    serve({ quote: DEPOSITED });
    const page = partyPage(partyOf(null, { depositSatang: 50_000 }));
    await settle();
    const text = flat(page.result.current);
    for (const words of ['Total ฿20410', 'Deposit paid −฿500', 'Outstanding ฿19910']) expect(text).toContain(words);
    expect(buttonIn(page.result.current, 'Take balance ฿19910')!.props.disabled).toBe(false);
    expect(text.includes('Refund')).toBe(false);
  });

  it('an additional bill open on a settled party: the bill’s own box, its Outstanding and Take balance as before', async () => {
    serve({ sale: saleDetail([DEPOSIT_ON_SALE, CASH]) });
    const party: PartyBooking = {
      ...partyOf(SETTLED),
      partyExtraCharges: [asTab(dishA), asTab(drinkB)],
      partyPayments: [{ id: 'pay-a', amount: 25.03, method: 'cash', takenBy: 'ZZ TEST staff', takenById: 'staff', takenAt: `${T}T14:05:00Z` }],
      additionalBills: [billOne, billTwo],
    };
    const before = partyBillShown(party);
    expect(before).toEqual({ total: 32.08, deposit: 0, paid: 25.03, outstanding: 7.05, settlementOwed: 0 });
    const page = partyPage(party);
    await settle();
    const tree = page.result.current;
    const text = flat(tree);
    expect(text).toContain('Additional bill 2 - open');
    expect(text).toContain('Total THB 7.05 - Paid THB 0 - Outstanding THB 7.05');
    expect(text).toContain('Outstanding ฿7.05');
    expect(buttonIn(tree, 'Take balance ฿7.05')!.props.disabled).toBe(false);
    // The settled sale beside the tab: its total and tenders, then the tab's own payment.
    expect(text).toContain('Total ฿20442.08');
    expect(text).toContain('Deposit paid −฿500');
    expect(text).toContain('Cash −฿19910');
    expect(text).toContain('Payments taken −฿25.03');
  });
});

describe('SCRUM-1139 review — the words on the bill say only what is so', () => {
  it('a refusal that is not about the price (settled at another till meanwhile) reads as on main, never "No price yet"', async () => {
    const already = PARTY_SETTLE_REFUSALS.ALREADY;
    serve({ quote: new ApiError(409, already.code, already.message) });
    const page = partyPage(partyOf(null));
    await settle();
    const tree = page.result.current;
    const text = flat(tree);
    expect(text).toContain(`What this party owes could not be read from the platform — ${already.message}`);
    expect(text).toContain('Total —');
    expect(text.includes('No price yet')).toBe(false);
    expect(buttonIn(tree, 'Take balance —')!.props.disabled).toBe(true);
    expect(buttonIn(tree, 'Cannot be settled yet')).toBeNull();
  });

  it('an adult or an entertainment line the package names no price for has no price yet, in the platform’s words', async () => {
    for (const refusal of [PARTY_SETTLE_REFUSALS.EXTRA_ADULT, PARTY_SETTLE_REFUSALS.ENTERTAINMENT]) {
      serve({ quote: new ApiError(409, refusal.code, refusal.message) });
      const page = partyPage(partyOf(null));
      await settle();
      expectNoPrice(page.result.current, refusal.message);
      expect(buttonIn(page.result.current, 'Cannot be settled yet')!.props.disabled).toBe(true);
    }
  });

  it('each tender in the till’s own word for it: QR and a card’s last four, never "Qr"', async () => {
    const QR = attempt({ id: 'attempt-qr', method: 'qr', provider: 'gateway', amountSatang: 991_000 });
    const CARD = attempt({ id: 'attempt-card', method: 'card', provider: 'terminal', last4: '4242', amountSatang: 1_000_000 });
    serve({ sale: saleDetail([DEPOSIT_ON_SALE, QR, CARD]) });
    const page = partyPage(partyOf(SETTLED));
    await settle();
    const rows = rowsOf(page.result.current);
    expect(rows).toContain('QR −฿9910');
    expect(rows).toContain('Card •••• 4242 −฿10000');
    expect(rows.some((row) => row.startsWith('Qr '))).toBe(false);
  });

  it('a refund not yet given back in full says so, never "given back"', async () => {
    const waiting = {
      ...REFUND,
      pending: true,
      tenderAllocation: [{ attemptId: 'attempt-card', method: 'card', methodCode: 'card', provider: 'terminal',
        route: 'terminal_void', amountSatang: 1_991_000, status: 'pending' }],
    };
    serve({ quote: DEPOSITED, sale: saleDetail([{ ...DEPOSIT_ON_SALE, status: 'cancelled' }, CASH], [waiting]) });
    const page = partyPage(partyOf(REFUNDED, { depositSatang: 50_000 }));
    await settle();
    const text = flat(page.result.current);
    expect(text).toContain('Refund Z718-R-000003: ฿19910, not all given back yet (History shows where it stands).');
    expect(text.includes('฿19910 given back')).toBe(false);
    expect(text).toContain('The deposit of ฿500 stays with the party.');
  });
});
