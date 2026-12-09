import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventView, PartyPlan, PartySettleQuote, PartySettlementView } from '@oto/shared';
import { api, ApiError } from '@/api/client';
import { toOtoEvent } from '@/api/events';
import { PartyDetail } from '@/components/parties/PartyDetail';
import {
  PartySettleModal,
  QuoteSummary,
  SETTLE_BILL_CHANGED,
  SETTLE_BILL_NOT_WORKED_OUT,
  partyTabOwedSatang,
  stockShortWords,
} from '@/components/parties/PartySettleModal';
import { BOOKING_NOTE_HINT, countShown } from '@/components/parties/booking/BirthdayBookingFlow';
import type { PartyBooking } from '@/types';
import { renderHook } from './support/hooks';

/**
 * SCRUM-1200 — SETTLE PARTY AT THE TILL, the faults of the till's evening of
 * 9 December: an After School party (10 kids, 10 adults, weekday 10,900, no
 * socks in the package), a 3,000 deposit, one 230 food charge on its tab, and
 * a settle form moved from 5 pairs of socks to 0.
 *
 *   1. Confirm sends a preview's total only for exactly the form on screen; while
 *      a preview is being worked out Confirm is off; a total the platform priced
 *      differently works the bill out again and says so.
 *   2. The tab's own charges are shown beside the settlement, on the settle
 *      screen and on the party page.
 *   3. Stock short is said at the socks row as soon as the bill is worked out.
 *   4. A bill that could not be worked out is never "Internal server error".
 *   6. The booking form's counts are steppers; the note says what belongs there.
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1200';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';
const T = '2026-12-09';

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
  useOperator: () => ({ operator: { id: 'acc-zz', name: 'ZZ TEST reception' }, locked: false, can: () => true }),
}));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: TILL, name: 'Till 1' } }) }));
vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', name: 'HKT Central' } }) }));
vi.mock('@/i18n/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en', setLang: () => undefined, t: (key: string) => key }) }));
vi.mock('@/lib/customerDisplayPref', () => ({ useCustomerDisplayPref: () => [true, () => undefined] }));
vi.mock('@/lib/themePref', () => ({ useCustomerTheme: () => ['dark', () => undefined] }));

const getMock = vi.mocked(api.get);
const postMock = vi.mocked(api.post);

const PLAN: PartyPlan = {
  eventId: PARTY,
  partyDate: T,
  startTime: '15:00',
  endTime: '18:00',
  package: {
    templateId: 'zz-after-school-10',
    name: 'After School Birthday Package, Central (10 kids)',
    hours: 3,
    kidsIncluded: 10,
    adultsIncluded: 10,
    socksIncluded: 0,
    priceWeekdaySatang: 1_090_000,
    priceWeekendSatang: 1_090_000,
    extraChildWeekdaySatang: 109_000,
    extraChildWeekendSatang: 109_000,
    extraAdultWeekdaySatang: null,
    extraAdultWeekendSatang: null,
    includedLines: [{ label: 'Table reservation' }],
  },
  counts: { kidsExpected: 7, adultsExpected: 4 },
  addOns: [],
  entertainment: [],
  setMenu: [],
  barItems: [],
  kitchen: { kidsFoodTime: null, adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: null },
  settlement: { depositSatang: 300_000, posSaleId: null },
} as unknown as PartyPlan;

const SOCKS_SATANG = 6_000;

/** The platform's quote for a form, as it priced the evening's party. */
function quoteFor(form: { socksGiven: number }): PartySettleQuote {
  const socks = form.socksGiven * SOCKS_SATANG;
  const total = 1_090_000 + socks;
  return {
    partyDate: T,
    rateMode: 'weekday',
    packageName: PLAN.package.name,
    lines: [],
    packageSatang: 1_090_000,
    extraChildren: 0,
    extraChildrenSatang: 0,
    extraAdults: 0,
    extraAdultsSatang: 0,
    freeSocks: 0,
    paidSocks: form.socksGiven,
    socksSatang: socks,
    addOnsSatang: 0,
    entertainmentSatang: 0,
    totalSatang: total,
    creditSatang: 0,
    depositSatang: 300_000,
    balanceSatang: total - 300_000,
    walkUps: 0,
    walkUpsSatang: 0,
  };
}

function viewOf(settlement: PartySettlementView | null = null): EventView {
  return {
    id: PARTY,
    branchId: HKT_CENTRAL,
    type: 'party',
    appEventType: 'birthday',
    status: 'upcoming',
    appStatus: 'upcoming',
    archived: false,
    title: 'ZZ TEST party',
    startDate: T,
    endDate: T,
    cancelledDays: [],
    startTime: '15:00',
    endTime: '18:00',
    location: 'Party room 1',
    expectedKids: 7,
    expectedAdults: 4,
    entryPrice: null,
    party: {
      childName: 'ZZ TEST child',
      kidTurningAge: 7,
      bookingName: null,
      parentName: 'ZZ TEST host',
      parentPhone: null,
      activities: null,
      decoration: null,
      totalValueSatang: 0,
      depositSatang: 300_000,
      depositDate: T,
      walkUpCharges: [],
      charges: [
        {
          id: 'charge-porridge',
          kind: 'fnb',
          items: [{ name: 'Porridge', qty: 1, lineTotalSatang: 23_000 }],
          totalSatang: 23_000,
          chargedBy: 'ZZ TEST reception',
          chargedById: 'acc-zz',
          chargedAt: `${T}T11:30:07.000Z`,
        },
      ],
      payments: [],
      lastEdited: null,
      editSync: null,
      settlement,
    },
    attendeeCount: 0,
    attendees: [],
    roster: { arrived: 0, expected: 0, currentlyIn: 0, outstanding: 0, all: 0 },
  } as unknown as EventView;
}

const partyOf = (settlement: PartySettlementView | null = null) => toOtoEvent(viewOf(settlement), 'hkt-central') as unknown as PartyBooking;

/** How the platform answers the settle press; the test sets it. */
let settleAnswer: (body: { socksGiven: number; expectedTotalSatang: number; settlementId: string; saleId: string }) => unknown;

beforeEach(() => {
  getMock.mockReset();
  getMock.mockImplementation((async (path: string) => {
    if (path.startsWith(`/parties/${PARTY}/arrivals`)) throw new ApiError(404, 'NOT_FOUND', 'none');
    if (path.startsWith(`/parties/${PARTY}`)) return { branchId: HKT_CENTRAL, date: T, event: viewOf(), plan: PLAN, planStatus: 'ready' };
    return { member: null };
  }) as unknown as typeof api.get);
  settleAnswer = (b) => {
    const quote = quoteFor(b);
    if (b.expectedTotalSatang !== quote.totalSatang) {
      throw new ApiError(409, 'SALE_TOTAL_MISMATCH', 'The till and the platform priced this cart differently — nothing was saved');
    }
    return {
      replayed: false,
      quote,
      settlement: { id: b.settlementId, saleId: b.saleId, state: 'open', receiptNumber: null, grossSatang: quote.totalSatang, paidSatang: 300_000, outstandingSatang: quote.balanceSatang, depositSatang: 300_000, kids: 7, adults: 4, createdAt: `${T}T11:32:42.000Z`, settledAt: null, writeBack: null },
      sale: { id: b.saleId, status: 'tendering', receiptNumber: null, grossSatang: quote.totalSatang, outstandingSatang: quote.balanceSatang },
      printingNotes: [],
    };
  };
  postMock.mockReset();
  postMock.mockImplementation((async (path: string, body: unknown) => {
    const b = body as Parameters<typeof settleAnswer>[0];
    if (path === `/parties/${PARTY}/settle/preview`) return { quote: quoteFor(b) };
    if (path === `/parties/${PARTY}/settle`) return settleAnswer(b);
    throw new Error(`unexpected POST ${path}`);
  }) as unknown as typeof api.post);
});

// --- Reading the screen ----------------------------------------------------------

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
const flat = (tree: unknown) => {
  const rows = [...walk(tree)]
    .filter((el) => typeof el.props.label === 'string' && (el.props.value !== undefined || el.props.warning !== undefined))
    .map((el) => `${el.props.label as string} ${textOf(el.props.value)} ${typeof el.props.warning === 'string' ? el.props.warning : ''}`);
  return [textOf(tree), ...rows].join(' ').replace(/\s+/g, ' ');
};
const withProp = (tree: unknown, prop: string, value: unknown): El | null => {
  for (const el of walk(tree)) if (el.props[prop] === value) return el;
  return null;
};
function buttonIn(tree: unknown, words: string | RegExp): El | null {
  for (const el of walk(tree)) {
    if (typeof el.props.onClick !== 'function') continue;
    const text = textOf(el.props.children).replace(/\s+/g, ' ').trim();
    if (typeof words === 'string' ? text === words || text.startsWith(words) : words.test(text)) return el;
  }
  return null;
}
const press = (el: El | null) => (el!.props.onClick as () => unknown)();
async function settle(ms = 0) {
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

function modal(party: PartyBooking = partyOf()) {
  const props = { open: true, onOpenChange: vi.fn(), party, plan: PLAN, stationId: TILL, resumeSaleId: null, onSettled: vi.fn() };
  return renderHook((p: typeof props) => PartySettleModal(p), props);
}
const setSocks = (tree: unknown, n: number) => (withProp(tree, 'label', 'Socks given')!.props.onChange as (n: number) => void)(n);
const settles = () =>
  postMock.mock.calls.filter((c) => c[0] === `/parties/${PARTY}/settle`).map((c) => c[1] as { socksGiven: number; expectedTotalSatang: number });
const previews = () => postMock.mock.calls.filter((c) => c[0] === `/parties/${PARTY}/settle/preview`);

// =============================================================================

describe('1. Confirm sends only the total of a preview made for the form on screen', () => {
  it("the evening's sequence: socks 5, then 0 pressed before the new bill was in, is never sent with the old total", async () => {
    const host = modal();
    await settle(300);
    setSocks(host.result.current, 5);
    await settle(300);
    expect(buttonIn(host.result.current, 'Confirm · ฿8,200 to pay')).not.toBeNull();
    // Socks back to 0, and Confirm pressed at once: the bill on screen is still the one for 5 pairs.
    setSocks(host.result.current, 0);
    await settle();
    const pending = buttonIn(host.result.current, 'Working the bill out…');
    expect(pending).not.toBeNull();
    expect(pending!.props.disabled).toBe(true);
    await press(pending);
    expect(settles()).toHaveLength(0);
    expect(flat(host.result.current)).toContain('Working the new bill out…');
    // The bill for 0 pairs is in: Confirm sends exactly its total, and the platform agrees.
    await settle(300);
    press(buttonIn(host.result.current, 'Confirm · ฿7,900 to pay'));
    await settle();
    expect(settles()).toEqual([expect.objectContaining({ socksGiven: 0, expectedTotalSatang: 1_090_000 })]);
  });

  it('a total the platform priced differently works the bill out again by itself and says so in plain words', async () => {
    const host = modal();
    await settle(300);
    // The platform's price moved after the bill was worked out (the next bill reads 230 more).
    let moved = false;
    const answered = postMock.getMockImplementation()!;
    postMock.mockImplementation((async (path: string, body: unknown, opts?: unknown) => {
      if (path === `/parties/${PARTY}/settle/preview` && moved) {
        const q = quoteFor(body as { socksGiven: number });
        return { quote: { ...q, totalSatang: q.totalSatang + 23_000, balanceSatang: q.balanceSatang + 23_000 } };
      }
      if (path === `/parties/${PARTY}/settle` && !moved) {
        moved = true;
        throw new ApiError(409, 'SALE_TOTAL_MISMATCH', 'The till and the platform priced this cart differently — nothing was saved');
      }
      return (answered as (p: string, b: unknown, o?: unknown) => Promise<unknown>)(path, body, opts);
    }) as unknown as typeof api.post);
    const asked = previews().length;
    press(buttonIn(host.result.current, 'Confirm · ฿7,900 to pay'));
    await settle();
    expect(flat(host.result.current)).toContain(SETTLE_BILL_CHANGED);
    expect(buttonIn(host.result.current, 'Working the bill out…')!.props.disabled).toBe(true);
    await settle(300);
    expect(previews().length).toBeGreaterThan(asked);
    // The new figure is on the button; never the platform's words about carts.
    expect(buttonIn(host.result.current, 'Confirm · ฿8,130 to pay')).not.toBeNull();
    expect(flat(host.result.current)).not.toContain('priced this cart differently');
  });
});

describe("2. the party's tab is owed beside the settlement, and shown", () => {
  it('the tab holds the 230 of food: the settle screen shows it and what is owed in all', async () => {
    expect(partyTabOwedSatang(partyOf())).toBe(23_000);
    const host = modal();
    await settle(300);
    // The bill block is handed the tab; read as it renders.
    const summary = [...walk(host.result.current)].find((el) => el.type === QuoteSummary)!;
    expect(summary.props.tabOwedSatang).toBe(23_000);
    const text = flat(QuoteSummary(summary.props as unknown as Parameters<typeof QuoteSummary>[0]));
    expect(text).toContain("Also owed on the party's tab (Add F&B to party) ฿230");
    expect(text).toContain('Owed in all ฿8,130');
    expect(text).toContain('Take it with Take balance on the party page once this balance is paid');
    // The customer display shows it too.
    expect(flat(host.result.current)).toContain("Also on the party's tab ฿230");
    // The settlement sale itself is unchanged: its total and balance are the platform's.
    expect(buttonIn(host.result.current, 'Confirm · ฿7,900 to pay')).not.toBeNull();
  });

  it('a party with nothing on its tab shows no tab line', async () => {
    const view = viewOf();
    view.party!.charges = [];
    const host = modal(toOtoEvent(view, 'hkt-central') as unknown as PartyBooking);
    await settle(300);
    const summary = [...walk(host.result.current)].find((el) => el.type === QuoteSummary)!;
    expect(summary.props.tabOwedSatang).toBe(0);
    expect(flat(QuoteSummary(summary.props as unknown as Parameters<typeof QuoteSummary>[0]))).not.toContain("Also owed on the party's tab");
    expect(flat(host.result.current)).not.toContain("Also on the party's tab");
  });

  it('the party page, with the settlement open, says how much of the outstanding is the tab', async () => {
    const open: PartySettlementView = {
      id: 'settlement-1', saleId: 'sale-1', state: 'open', receiptNumber: null, grossSatang: 1_090_000, paidSatang: 300_000,
      outstandingSatang: 790_000, depositSatang: 300_000, kids: 7, adults: 4, createdAt: `${T}T11:32:42.000Z`, settledAt: null, writeBack: null,
    } as PartySettlementView;
    const props: Record<string, unknown> = { party: partyOf(open), surface: 'till', onBack: () => undefined, onChanged: () => undefined };
    const page = renderHook((p: Record<string, unknown>) => PartyDetail(p as never), props);
    await settle();
    const text = flat(page.result.current);
    expect(text).toContain("is the party's settlement and ฿230 is on the party's tab");
  });
});

describe('3. stock short is said at the socks row before Confirm', () => {
  it("Regular Socks out of stock: the row says so, Confirm is off and says why", async () => {
    const answered = postMock.getMockImplementation()!;
    postMock.mockImplementation((async (path: string, body: unknown, opts?: unknown) => {
      if (path === `/parties/${PARTY}/settle/preview` && (body as { socksGiven: number }).socksGiven > 0) {
        const q = quoteFor(body as { socksGiven: number });
        return { quote: { ...q, stockShort: [{ name: 'Regular Socks', requested: q.paidSocks, available: 0, socks: true }] } };
      }
      return (answered as (p: string, b: unknown, o?: unknown) => Promise<unknown>)(path, body, opts);
    }) as unknown as typeof api.post);
    const host = modal();
    await settle(300);
    setSocks(host.result.current, 5);
    await settle(300);
    const row = withProp(host.result.current, 'label', 'Socks given')!;
    expect(row.props.warning).toBe('Regular Socks is out of stock. Set it to 0 to settle.');
    const confirm = buttonIn(host.result.current, 'Confirm · not enough stock');
    expect(confirm!.props.disabled).toBe(true);
    await press(confirm);
    expect(settles()).toHaveLength(0);
    // Back to 0 pairs: the warning goes and Confirm is on.
    setSocks(host.result.current, 0);
    await settle(300);
    expect(withProp(host.result.current, 'label', 'Socks given')!.props.warning).toBeNull();
    expect(buttonIn(host.result.current, 'Confirm · ฿7,900 to pay')!.props.disabled).toBe(false);
  });

  it('a few pairs left are named with the count', () => {
    expect(stockShortWords({ name: 'Regular Socks', requested: 5, available: 2 })).toBe('Only 2 Regular Socks in stock, 5 asked. Lower it to settle.');
  });
});

describe('4. a bill that could not be worked out is never "Internal server error"', () => {
  it('asks once more by itself after a second, and shows the bill when that answers', async () => {
    postMock.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'Internal server error'));
    const host = modal();
    await settle(300);
    expect(flat(host.result.current)).not.toContain('Internal server error');
    await settle(1100);
    expect(buttonIn(host.result.current, 'Confirm · ฿7,900 to pay')).not.toBeNull();
    expect(previews()).toHaveLength(2);
  });

  it('when the second ask fails too, says so in plain words and offers Try again', async () => {
    postMock.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'Internal server error'));
    postMock.mockRejectedValueOnce(new ApiError(500, 'INTERNAL', 'Internal server error'));
    const host = modal();
    await settle(1400);
    const text = flat(host.result.current);
    expect(text).toContain(SETTLE_BILL_NOT_WORKED_OUT);
    expect(text).not.toContain('Internal server error');
    expect(buttonIn(host.result.current, 'Confirm')!.props.disabled).toBe(true);
    press(buttonIn(host.result.current, 'Try again'));
    await settle(300);
    expect(buttonIn(host.result.current, 'Confirm · ฿7,900 to pay')).not.toBeNull();
  });

  it("a refusal in the platform's words stays its words, with no Try again", async () => {
    postMock.mockRejectedValueOnce(new ApiError(409, 'PARTY_EXTRA_ADULT_NOT_PRICED', 'The package names no price for an adult beyond its included count — set it in the OTO App'));
    const host = modal();
    await settle(300);
    expect(flat(host.result.current)).toContain('The package names no price for an adult beyond its included count');
    expect(buttonIn(host.result.current, 'Try again')).toBeNull();
  });
});

describe('6. the booking form counts guests', () => {
  it('a count is shown as its stepper holds it; the note says what belongs there', () => {
    expect(countShown('')).toBe(0);
    expect(countShown('7')).toBe(7);
    expect(countShown('7 kids, can be more')).toBe(0);
    expect(BOOKING_NOTE_HINT).toContain('more kids may come');
  });
});
