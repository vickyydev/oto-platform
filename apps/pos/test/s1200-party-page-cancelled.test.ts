import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventView, PartyPlan, PartySettleQuote } from '@oto/shared';
import { api, ApiError, NetworkError } from '@/api/client';
import { toOtoEvent } from '@/api/events';
import { PartyDetail } from '@/components/parties/PartyDetail';
import { partyDepositTabNote } from '@/components/parties/PartyDepositModal';
import { PartySlipsBlock, PartySlipsCard } from '@/components/parties/PartySlipsCard';
import { PARTY_PRICE_RETRY_MS } from '@/lib/partySettlementBill';
import type { PartyBooking } from '@/types';
import { renderHook } from './support/hooks';

/**
 * SCRUM-1200 — THE PARTY PAGE OF A PARTY BOOKED AT THE TILL, and of one cancelled.
 *
 *   W10. The page opened straight after a booking prices the package through the
 *        platform (its tab carries no package: `totalValueSatang` is none). A
 *        price nothing answered (no connection, the platform restarting) is
 *        asked again by itself, and the bill shows once it answers: never a
 *        dash until another press.
 *   W11. A cancelled party offers neither "Take balance" nor "Settle party";
 *        the page says so in plain words, and its deposit stays listed as paid.
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1201';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';
const T = '2027-03-16';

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

const PLAN = {
  eventId: PARTY,
  partyDate: T,
  startTime: '14:00',
  endTime: '16:00',
  package: {
    templateId: 'zz-after-school-10',
    name: 'ZZ TEST After School Party',
    hours: 2,
    kidsIncluded: 10,
    adultsIncluded: 10,
    socksIncluded: 0,
    priceWeekdaySatang: 1_090_000,
    priceWeekendSatang: 1_090_000,
    extraChildWeekdaySatang: null,
    extraChildWeekendSatang: null,
    extraAdultWeekdaySatang: null,
    extraAdultWeekendSatang: null,
    includedLines: [],
  },
  counts: { kidsExpected: 3, adultsExpected: 2 },
  addOns: [],
  entertainment: [],
  setMenu: [],
  barItems: [],
  kitchen: null,
  settlement: { depositSatang: 10_000, posSaleId: null },
} as unknown as PartyPlan;

const QUOTE = {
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
  paidSocks: 0,
  socksSatang: 0,
  addOnsSatang: 0,
  entertainmentSatang: 0,
  totalSatang: 1_090_000,
  creditSatang: 0,
  depositSatang: 10_000,
  balanceSatang: 1_080_000,
  walkUps: 0,
  walkUpsSatang: 0,
} as unknown as PartySettleQuote;

/** A party booked at the till: no total of its own on the tab, a 100 deposit taken at the counter. */
function viewOf(status: 'upcoming' | 'cancelled'): EventView {
  return {
    id: PARTY,
    branchId: HKT_CENTRAL,
    type: 'party',
    appEventType: 'birthday',
    status,
    appStatus: status,
    archived: false,
    title: "ZZ TEST Birthday Kid's birthday",
    startDate: T,
    endDate: T,
    cancelledDays: [],
    startTime: '14:00',
    endTime: '16:00',
    location: null,
    expectedKids: 3,
    expectedAdults: 2,
    entryPrice: null,
    party: {
      childName: 'ZZ TEST Birthday Kid',
      kidTurningAge: null,
      bookingName: 'ZZ TEST Host',
      parentName: 'ZZ TEST Host',
      parentPhone: null,
      activities: null,
      decoration: null,
      totalValueSatang: null,
      depositSatang: 10_000,
      depositDate: '2026-12-09',
      walkUpCharges: [],
      charges: [],
      payments: [],
      deposits: [
        {
          additionalBillId: null, id: 'deposit-1', amountSatang: 10_000, method: 'cash', kind: 'cash', takenBy: 'ZZ TEST reception',
          takenById: 'acc-zz', takenAt: '2026-12-09T16:20:00.000Z', businessDate: '2026-12-09', attemptId: 'attempt-1',
          writeBack: { editId: 'edit-1', syncState: 'synced', syncError: null },
        },
      ],
      lastEdited: null,
      editSync: null,
      settlement: null,
      bookingNumber: 'B-1038',
      guestOrdersPaidBy: 'host_pays',
    },
    attendeeCount: 0,
    attendees: [],
    roster: { arrived: 0, expected: 0, currentlyIn: 0, outstanding: 0, all: 0 },
  } as unknown as EventView;
}

const partyOf = (status: 'upcoming' | 'cancelled') => toOtoEvent(viewOf(status), 'hkt-central') as unknown as PartyBooking;

let previewFailures = 0;

beforeEach(() => {
  previewFailures = 0;
  getMock.mockReset();
  getMock.mockImplementation((async (path: string) => {
    if (path.startsWith(`/parties/${PARTY}/arrivals`)) throw new ApiError(404, 'NOT_FOUND', 'none');
    if (path.startsWith(`/parties/${PARTY}`)) return { branchId: HKT_CENTRAL, date: T, event: viewOf('upcoming'), plan: PLAN, planStatus: 'ready' };
    return { member: null };
  }) as unknown as typeof api.get);
  postMock.mockReset();
  postMock.mockImplementation((async (path: string) => {
    if (path === `/parties/${PARTY}/settle/preview`) {
      if (previewFailures > 0) {
        previewFailures -= 1;
        throw new NetworkError('Failed to fetch');
      }
      return { quote: QUOTE };
    }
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
const flat = (tree: unknown) => textOf(tree).replace(/\s+/g, ' ');
const buttonTexts = (tree: unknown) =>
  [...walk(tree)]
    .filter((el) => typeof el.props.onClick === 'function' || el.props.disabled !== undefined)
    .map((el) => textOf(el.props.children).replace(/\s+/g, ' ').trim())
    .filter((t) => t.length > 0);
async function settle(ms = 0) {
  if (ms > 0) await new Promise((resolve) => setTimeout(resolve, ms));
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
const page = (party: PartyBooking) =>
  renderHook((p: Record<string, unknown>) => PartyDetail(p as never), { party, surface: 'till', onBack: () => undefined, onChanged: () => undefined });

// =============================================================================

describe('W10. the page of a party booked at the till shows its bill from the first open', () => {
  it('reads the package price on the first open: Take balance names what is still owed', async () => {
    const shown = page(partyOf('upcoming'));
    await settle();
    expect(buttonTexts(shown.result.current)).toContain('Take balance ฿10800');
  });

  it('a price nothing answered is asked again by itself, and the bill shows when it answers', async () => {
    previewFailures = 1;
    const shown = page(partyOf('upcoming'));
    await settle();
    expect(buttonTexts(shown.result.current)).toContain('Take balance —');
    await settle(PARTY_PRICE_RETRY_MS + 200);
    expect(buttonTexts(shown.result.current)).toContain('Take balance ฿10800');
    expect(postMock.mock.calls.filter((c) => c[0] === `/parties/${PARTY}/settle/preview`)).toHaveLength(2);
  }, 15_000);
});

describe('W10 (walk 2). the first open reads the party once and says it is reading the bill', () => {
  const DETAIL = `/parties/${PARTY}?branchId=${HKT_CENTRAL}`;
  const SLIPS = { slipsTime: '11:00', station: null, latest: { kitchen: null, bar: null }, runs: [] };

  it('while the price is on its way the page says "Reading the bill…", never a bare dash', async () => {
    postMock.mockImplementation((() => new Promise(() => undefined)) as unknown as typeof api.post);
    const shown = page(partyOf('upcoming'));
    await settle();
    const tree = shown.result.current;
    expect(buttonTexts(tree)).toContain('Reading the bill…');
    expect(buttonTexts(tree)).not.toContain('Take balance —');
    expect(flat(tree)).toContain('Reading the bill…');
    const outstanding = [...walk(tree)].find((el) => el.props['data-testid'] === 'party-bill-reading');
    expect(outstanding).toBeDefined();
  });

  it("the slips block takes its slips from the page's own read: no second read of the party", async () => {
    getMock.mockImplementation((async (path: string) => {
      if (path.startsWith(`/parties/${PARTY}/arrivals`)) throw new ApiError(404, 'NOT_FOUND', 'none');
      if (path.startsWith(`/parties/${PARTY}`)) return { branchId: HKT_CENTRAL, date: T, event: viewOf('upcoming'), plan: PLAN, planStatus: 'ready', slips: SLIPS };
      return { member: null };
    }) as unknown as typeof api.get);
    const shown = page(partyOf('upcoming'));
    // While the page's read is on its way, the block waits for it rather than reading too.
    expect([...walk(shown.result.current)].find((el) => el.type === PartySlipsCard)!.props.fromPageRead).toBe(true);
    await settle();
    const block = [...walk(shown.result.current)].find((el) => el.type === PartySlipsCard)!;
    expect(block.props).toMatchObject({ fromPageRead: true, pageSlips: SLIPS });
    expect(getMock.mock.calls.filter((c) => String(c[0]).startsWith(DETAIL))).toHaveLength(1);
  });

  it('the block given the page read reads nothing itself; on its own it reads the party as before', async () => {
    getMock.mockClear();
    const given = renderHook((p: Parameters<typeof PartySlipsCard>[0]) => PartySlipsCard(p), {
      party: partyOf('upcoming'), fromPageRead: true, pageSlips: SLIPS as never,
    });
    await settle();
    expect(getMock.mock.calls.filter((c) => String(c[0]).startsWith(DETAIL))).toHaveLength(0);
    expect((given.result.current as unknown as { props: { slips: unknown } }).props.slips).toEqual(SLIPS);
    renderHook((p: Parameters<typeof PartySlipsCard>[0]) => PartySlipsCard(p), { party: partyOf('upcoming') });
    await settle();
    expect(getMock.mock.calls.filter((c) => String(c[0]).startsWith(DETAIL))).toHaveLength(1);
  });
});

describe('W11. a cancelled party offers neither Take balance nor Settle party', () => {
  it('says the party is cancelled in their place, and keeps its deposit as paid', async () => {
    const shown = page(partyOf('cancelled'));
    await settle();
    const buttons = buttonTexts(shown.result.current);
    expect(buttons.some((t) => t.startsWith('Take balance'))).toBe(false);
    expect(buttons).not.toContain('Settle party');
    expect(buttons).toContain('Party cancelled');
    const text = flat(shown.result.current);
    expect(text).toContain('This party is cancelled, so no balance is taken and it is not settled. Its deposits stay listed as paid.');
  });

  it('shows no outstanding amount to collect, and Add F&B and Print party slips now are off (walk 2, X7)', async () => {
    const shown = page(partyOf('cancelled'));
    await settle();
    const tree = shown.result.current;
    const outstanding = [...walk(tree)].find((el) => el.props['data-testid'] === 'party-outstanding-cancelled');
    expect(outstanding && flat(outstanding.props.children).trim()).toBe('Party cancelled');
    expect(flat(tree)).not.toMatch(/Outstanding ฿/);
    // The deposit stays listed as paid.
    const deposit = [...walk(tree)].find((el) => el.props.label === 'Deposit paid');
    expect(deposit?.props.value).toBe('−฿100');
    const fnb = [...walk(tree)].find((el) => el.props['data-testid'] === 'party-add-fnb')!;
    expect(fnb.props.disabled).toBe(true);
    const slips = [...walk(tree)].find((el) => el.type === PartySlipsCard)!;
    expect(slips.props.cancelled).toBe(true);
    const block = PartySlipsBlock({
      slips: { slipsTime: '11:00', station: null, latest: { kitchen: null, bar: null } } as never,
      busy: false,
      onPrint: () => undefined,
      cancelled: true,
    });
    const print = [...walk(block)].find((el) => el.props['data-testid'] === 'party-slips-print')!;
    expect(print.props.disabled).toBe(true);
    expect(flat(block)).toContain('Party cancelled');
  });

  it('offers neither Edit party nor Message parent (owner, 11 Dec)', async () => {
    const shown = page(partyOf('cancelled'));
    await settle();
    const buttons = buttonTexts(shown.result.current);
    expect(buttons).not.toContain('Edit party');
    expect(buttons).not.toContain('Message parent');
  });

  it('an open party still offers both', async () => {
    const shown = page(partyOf('upcoming'));
    await settle();
    const buttons = buttonTexts(shown.result.current);
    expect(buttons).toContain('Edit party');
    expect(buttons).toContain('Message parent');
    expect(buttons).toContain('Settle party');
    expect(buttons.some((t) => t.startsWith('Take balance'))).toBe(true);
    expect(buttons).not.toContain('Party cancelled');
    const tree = shown.result.current;
    expect([...walk(tree)].find((el) => el.props['data-testid'] === 'party-add-fnb')!.props.disabled).toBe(false);
    expect([...walk(tree)].find((el) => el.type === PartySlipsCard)!.props.cancelled).toBe(false);
    expect(flat(tree)).toContain('Outstanding ฿10800');
  });
});

describe("L2. the deposit window offers the party's whole bill: the package's balance and the tab's orders", () => {
  it("offers what is left on the package and the tab together, and says a deposit above the package is carried to the tab", async () => {
    const withTab = (): EventView => {
      const v = viewOf('upcoming');
      v.party!.charges = [
        {
          id: 'charge-juice', kind: 'fnb', items: [{ name: 'ZZ TEST juice', qty: 1, lineTotalSatang: 23_000 }], totalSatang: 23_000,
          chargedBy: 'ZZ TEST reception', chargedById: 'acc-zz', chargedAt: '2026-12-09T16:30:00.000Z',
        },
      ] as never;
      return v;
    };
    const shown = page(toOtoEvent(withTab(), 'hkt-central') as unknown as PartyBooking);
    await settle();
    const modal = [...walk(shown.result.current)].find((el) => (el.type as { name?: string }).name === 'PartyDepositModal')!;
    expect(modal.props.stillToPay).toBe(11_030);
    expect(modal.props.tabOwed).toBe(230);
    expect(partyDepositTabNote(modal.props.stillToPay as number, modal.props.tabOwed as number)).toBe(
      "Still to pay includes ฿230 of guests' orders on the party's tab. A deposit above the package's ฿10800 is carried to the tab as a payment when the party is settled.",
    );
  });

  it('with nothing on the tab, the deposit may be the whole of what is left, and no note is asked for', async () => {
    const shown = page(partyOf('upcoming'));
    await settle();
    const modal = [...walk(shown.result.current)].find((el) => (el.type as { name?: string }).name === 'PartyDepositModal')!;
    expect(modal.props.stillToPay).toBe(10_800);
    expect(modal.props.tabOwed).toBe(0);
  });
});
