import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventView, PartyPlan, PartySettleQuote } from '@oto/shared';
import { api } from '@/api/client';
import { toOtoEvent } from '@/api/events';
import { PartyDetail } from '@/components/parties/PartyDetail';
import { MobilePartyDetail } from '@/components/mobile/parties/MobilePartyDetail';
import { PartyRowFigure } from '@/pages/Events';
import type { PartyBooking } from '@/types';
import { renderHook } from './support/hooks';

/**
 * SCRUM-1200 — A PARTY'S PAGE SHOWS ITS BILL AFTER ONE READ OF ITS PLAN.
 *
 * The page read the party with its plan (`GET /parties/:id`), then asked
 * Settle party's preview on the plan's counts, which read the OTO App's plan
 * a second time before the bill showed. The read now answers the bill itself
 * (`settleQuote`), asked at this till: the page shows it and asks no preview —
 * but only when it was asked for exactly what the page would ask (this till,
 * the counts Settle party opens on, the party with the same settlement and
 * deposit). Anything else asks the preview as before. A parties list row
 * leaving (a party opened) stops its read.
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1200';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';
const OTHER_TILL = '0190a0a0-0000-7000-8000-00000000c002';
const T = '2026-12-12';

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
  useOperator: () => ({ operator: { id: 'acc-zz', name: 'ZZ TEST Reception' }, locked: false, can: () => true }),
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
    templateId: 'zz-test',
    name: 'ZZ TEST Birthday package',
    hours: 3,
    kidsIncluded: 2,
    adultsIncluded: 2,
    socksIncluded: -1,
    priceWeekdaySatang: 1_690_000,
    priceWeekendSatang: 1_890_000,
    extraChildWeekdaySatang: 130_000,
    extraChildWeekendSatang: 150_000,
    extraAdultWeekdaySatang: 35_000,
    extraAdultWeekendSatang: 50_000,
    includedLines: [],
  },
  counts: { kidsExpected: 2, adultsExpected: 2 },
  addOns: [],
  entertainment: [],
  setMenu: [],
  barItems: [],
  kitchen: null,
  settlement: { depositSatang: 100_000, posSaleId: null },
};

/** The bill: ฿16,900, a ฿1,000 deposit, ฿15,900 to take. */
const QUOTE: PartySettleQuote = {
  partyDate: T,
  rateMode: 'weekend',
  packageName: 'ZZ TEST Birthday package',
  lines: [],
  packageSatang: 1_690_000,
  extraChildren: 0,
  extraChildrenSatang: 0,
  extraAdults: 0,
  extraAdultsSatang: 0,
  freeSocks: 2,
  paidSocks: 0,
  socksSatang: 0,
  addOnsSatang: 0,
  entertainmentSatang: 0,
  totalSatang: 1_690_000,
  creditSatang: 0,
  depositSatang: 100_000,
  balanceSatang: 1_590_000,
  walkUps: 0,
  walkUpsSatang: 0,
};
/** What the preview answers, when asked: a different figure, so which one the page shows is plain. */
const PREVIEWED: PartySettleQuote = { ...QUOTE, totalSatang: 1_700_000, balanceSatang: 1_600_000 };
const FORM = { kids: 2, adults: 2, socksGiven: 2, addOnIds: [], entertainmentIds: [] };

function viewOf(depositSatang = 100_000): EventView {
  return {
    id: PARTY,
    branchId: HKT_CENTRAL,
    type: 'party',
    appEventType: 'birthday',
    status: 'upcoming',
    appStatus: 'upcoming',
    archived: false,
    title: 'ZZ TEST SCRUM-1200 party',
    startDate: T,
    endDate: T,
    cancelledDays: [],
    startTime: '15:00',
    endTime: '18:00',
    location: 'Party room 1',
    expectedKids: 2,
    expectedAdults: 2,
    entryPrice: null,
    party: {
      childName: 'ZZ TEST Kid',
      kidTurningAge: 7,
      bookingName: null,
      parentName: 'ZZ TEST Host',
      parentPhone: '+66800000431',
      activities: null,
      decoration: null,
      totalValueSatang: 0,
      depositSatang,
      depositDate: T,
      walkUpCharges: [],
      charges: [],
      payments: [],
      lastEdited: null,
      editSync: null,
      settlement: null,
    },
    attendeeCount: 0,
    attendees: [],
    roster: { arrived: 0, expected: 0, currentlyIn: 0, outstanding: 0, all: 0 },
  };
}
const party = (depositSatang = 100_000) => toOtoEvent(viewOf(depositSatang), 'hkt-central') as unknown as PartyBooking;

/** The platform's read of the party, answering the bill as it was asked for (`first`), or none. */
function serve(first: { stationId: string | null; form?: typeof FORM; depositSatang?: number } | null) {
  getMock.mockReset();
  getMock.mockImplementation((async (url: string) => {
    if (url.startsWith(`/parties/${PARTY}`)) {
      return {
        branchId: HKT_CENTRAL,
        date: T,
        event: viewOf(first?.depositSatang),
        plan: PLAN,
        planStatus: 'ready',
        ...(first ? { settleQuote: { stationId: first.stationId, form: first.form ?? FORM, quote: QUOTE } } : {}),
      };
    }
    return { member: null };
  }) as unknown as typeof api.get);
  postMock.mockReset();
  postMock.mockImplementation((async (url: string) => {
    if (url === `/parties/${PARTY}/settle/preview`) return { quote: PREVIEWED };
    return undefined;
  }) as unknown as typeof api.post);
}

beforeEach(() => serve({ stationId: TILL }));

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
function buttonIn(tree: unknown, words: string): El | null {
  for (const el of walk(tree)) {
    if (!('onClick' in el.props) && !('disabled' in el.props)) continue;
    if (textOf(el.props.children).replace(/\s+/g, ' ').trim() === words) return el;
  }
  return null;
}
async function settle() {
  for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
const partyPage = (p: PartyBooking) =>
  renderHook((props: Record<string, unknown>) => PartyDetail(props as never), {
    party: p,
    surface: 'till',
    onBack: () => undefined,
    onChanged: () => undefined,
  } as Record<string, unknown>);
const phonePage = (p: PartyBooking) =>
  renderHook((props: Record<string, unknown>) => MobilePartyDetail(props as never), {
    party: p,
    stationId: TILL,
    onBack: () => undefined,
    onTakePayment: vi.fn(),
    onAddFnb: () => undefined,
  } as Record<string, unknown>);

const planReads = () => getMock.mock.calls.filter((c) => String(c[0]).startsWith(`/parties/${PARTY}`));
const previews = () => postMock.mock.calls.filter((c) => c[0] === `/parties/${PARTY}/settle/preview`).length;

describe('SCRUM-1200 — the counter’s party page shows its bill from the one read of its plan', () => {
  it('asks the read at this till and shows its bill: no preview asked', async () => {
    const page = partyPage(party());
    await settle();
    expect(planReads()).toHaveLength(1);
    expect(String(planReads()[0]![0])).toBe(`/parties/${PARTY}?branchId=${HKT_CENTRAL}&stationId=${TILL}`);
    expect(previews()).toBe(0);
    expect(flat(page.result.current)).toContain('Outstanding ฿15900');
    expect(buttonIn(page.result.current, 'Take balance ฿15900')?.props.disabled).toBe(false);
  });

  it('a read that answered no bill asks the preview, as before', async () => {
    serve(null);
    const page = partyPage(party());
    await settle();
    expect(previews()).toBe(1);
    expect(postMock.mock.calls[0]![1]).toMatchObject({ branchId: HKT_CENTRAL, stationId: TILL, ...FORM });
    expect(buttonIn(page.result.current, 'Take balance ฿16000')).not.toBeNull();
  });

  it('a bill priced at another till, on other counts, or for a party with another deposit is not taken: the preview is asked', async () => {
    for (const first of [
      { stationId: OTHER_TILL },
      { stationId: null },
      { stationId: TILL, form: { ...FORM, kids: 3 } },
      // The read saw a deposit the page's party does not hold yet: the page's own figures ask again.
      { stationId: TILL, depositSatang: 200_000 },
    ]) {
      serve(first);
      const page = partyPage(party());
      await settle();
      expect(previews(), JSON.stringify(first)).toBe(1);
      expect(buttonIn(page.result.current, 'Take balance ฿16000'), JSON.stringify(first)).not.toBeNull();
    }
  });

  it('the phone’s party page takes the same bill from its read', async () => {
    const page = phonePage(party());
    await settle();
    expect(String(planReads()[0]![0])).toContain(`&stationId=${TILL}`);
    expect(previews()).toBe(0);
    expect(flat(page.result.current)).toContain('Outstanding ฿15900');
  });
});

describe('SCRUM-1200 — a parties list row', () => {
  it('reads the party once, at this till, and shows its bill with no preview', async () => {
    const row = renderHook((p: { party: PartyBooking }) => PartyRowFigure(p), { party: party() });
    await settle();
    expect(planReads()).toHaveLength(1);
    expect(previews()).toBe(0);
    expect(flat(row.result.current)).toContain('฿15900');
  });

  it('stops its read when it leaves (a party opened over the list)', async () => {
    let seen: AbortSignal | undefined;
    getMock.mockImplementation(((url: string, opts?: { signal?: AbortSignal }) => {
      if (url.startsWith(`/parties/${PARTY}`)) seen = opts?.signal;
      return new Promise(() => undefined);
    }) as unknown as typeof api.get);
    const row = renderHook((p: { party: PartyBooking }) => PartyRowFigure(p), { party: party() });
    await settle();
    expect(seen?.aborted).toBe(false);
    row.unmount();
    expect(seen?.aborted).toBe(true);
  });

  it('stops its preview when it leaves', async () => {
    serve(null);
    let seen: AbortSignal | undefined;
    postMock.mockImplementation(((url: string, _body: unknown, opts?: { signal?: AbortSignal }) => {
      if (url === `/parties/${PARTY}/settle/preview`) seen = opts?.signal;
      return new Promise(() => undefined);
    }) as unknown as typeof api.post);
    const row = renderHook((p: { party: PartyBooking }) => PartyRowFigure(p), { party: party() });
    await settle();
    expect(seen?.aborted).toBe(false);
    row.unmount();
    expect(seen?.aborted).toBe(true);
  });
});
