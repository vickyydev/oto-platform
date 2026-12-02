import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PARTY_ADULTS_NOT_CHOSEN,
  PARTY_NO_ADULTS_FOOD,
  type EventView,
  type PartyAdultsMode,
  type PartyKitchenPlan,
} from '@oto/shared';
import { api } from '@/api/client';
import { toOtoEvent, withPartyKitchen } from '@/api/events';
import { PartyDetail } from '@/components/parties/PartyDetail';
import { PartyKitchenPlanSection } from '@/components/parties/PartyKitchenPlanEditor';
import { MobilePartyDetail } from '@/components/mobile/parties/MobilePartyDetail';
import { partyAdultsFoodOf } from '@/lib/partyKitchen';
import { kitchenDraftOf } from '@/lib/partyKitchenEdit';
import type { PartyBooking } from '@/types';
import { renderHook, type RenderedHook } from './support/hooks';

/**
 * SCRUM-1097 (BEO redesign story E, E3; BUILD_PLAN.md 3.1; decision D6) — THE
 * ADULTS' FOOD ON THE POS'S PARTY PAGE AND KITCHEN EDITOR.
 *
 * The BEO chooses the adults' food and the plan the POS reads carries it
 * (`adultsMode`). An own menu lists the adults' dishes, marked, as before; the
 * kids' menu for both reads exactly as before; no adults' food says so where
 * the adults' food time was; not chosen yet says "Adults' food not chosen yet:
 * ask the birthday manager" (amber, as the page's other notes for staff) and
 * shows no adults' food. A plan with no mode (an OTO App before the view that
 * publishes it) reads as before.
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1097';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';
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
  useOperator: () => ({ operator: { id: 'acc-som', name: 'Som (Reception)' }, locked: false, can: () => true }),
}));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: TILL, name: 'ZZ TEST till' } }) }));
vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', name: 'HKT Central' } }) }));
vi.mock('@/i18n/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en', setLang: () => undefined, t: (key: string) => key }) }));
vi.mock('@/lib/customerDisplayPref', () => ({ useCustomerDisplayPref: () => [true, () => undefined] }));
vi.mock('@/lib/themePref', () => ({ useCustomerTheme: () => ['dark', () => undefined] }));

const getMock = vi.mocked(api.get);

/** The ZZ TEST party's kitchen plan with the kids' menu, as the view gives it when the adults hold no list of their own. */
const KIDS_ONLY: PartyKitchenPlan = {
  eventId: PARTY,
  partyDate: T,
  startTime: '14:00',
  endTime: '17:00',
  counts: { kidsExpected: 10, adultsExpected: 6 },
  setMenu: [
    { productCode: 'CF-24', name: 'Pizza', qty: 2, choiceGroup: 'Pizza', chosenOption: 'Margherita', note: null, origin: 'set_menu', onTillMenu: true },
    { productCode: 'CF-11', name: 'French fries', qty: 2, choiceGroup: null, chosenOption: null, note: null, origin: 'set_menu', onTillMenu: true },
  ],
  barItems: [],
  kitchen: { kidsFoodTime: '14:45', adultsFoodTime: '15:30', readyOffsetMinutes: 20, slipsTime: '11:00', barServiceTime: null },
  cake: null,
};

/** An own adults' menu: the kids' lines marked theirs, Pad Thai × 4 the adults'. */
const OWN: PartyKitchenPlan = {
  ...KIDS_ONLY,
  adultsMode: 'own',
  setMenu: [
    ...KIDS_ONLY.setMenu.map((m) => ({ ...m, audience: 'kids' as const })),
    { productCode: 'PT-1', name: 'Pad Thai', qty: 4, choiceGroup: null, chosenOption: null, note: null, origin: 'extra', onTillMenu: true, audience: 'adults' },
  ],
};

const withMode = (mode: PartyAdultsMode | undefined): PartyKitchenPlan =>
  mode === 'own' ? OWN : { ...KIDS_ONLY, ...(mode ? { adultsMode: mode } : {}) };

function viewOf(): EventView {
  return {
    id: PARTY,
    branchId: HKT_CENTRAL,
    type: 'party',
    appEventType: 'birthday',
    status: 'upcoming',
    appStatus: 'upcoming',
    archived: false,
    title: 'ZZ TEST Mila turns 6',
    startDate: T,
    endDate: T,
    cancelledDays: [],
    startTime: '14:00',
    endTime: '17:00',
    location: 'Party room 1',
    expectedKids: 10,
    expectedAdults: 6,
    entryPrice: null,
    party: {
      childName: 'Mila',
      kidTurningAge: 6,
      bookingName: null,
      parentName: 'ZZ TEST parent',
      parentPhone: null,
      activities: null,
      decoration: null,
      totalValueSatang: 0,
      depositSatang: 0,
      depositDate: null,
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
  } as unknown as EventView;
}
const partyOf = () => toOtoEvent(viewOf(), 'hkt-central') as unknown as PartyBooking;

function serve(kitchen: PartyKitchenPlan) {
  getMock.mockReset();
  getMock.mockImplementation((async (path: string) => {
    if (path.startsWith(`/parties/${PARTY}`)) {
      return { branchId: HKT_CENTRAL, date: T, event: viewOf(), plan: null, planStatus: 'no_package', kitchenPlan: kitchen, slips: null };
    }
    return { member: null };
  }) as unknown as typeof api.get);
}

beforeEach(() => serve(KIDS_ONLY));
afterEach(() => vi.useRealTimers());

// --- Reading the screen --------------------------------------------------------------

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
    .filter((el) => typeof el.props.label === 'string' && el.props.value !== undefined)
    .map((el) => `${el.props.label as string} ${textOf(el.props.value)}`);
  return [textOf(tree), ...rows].join(' ').replace(/\s+/g, ' ');
};
const byTestId = (tree: unknown, id: string) => [...walk(tree)].find((el) => el.props['data-testid'] === id) ?? null;
async function settle() {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}
function deskPage(): RenderedHook<Record<string, unknown>, unknown> {
  const props: Record<string, unknown> = { party: partyOf(), surface: 'fnb', onBack: () => undefined, onChanged: () => undefined };
  return renderHook((p: Record<string, unknown>) => PartyDetail(p as never), props);
}
function phonePage(): RenderedHook<Record<string, unknown>, unknown> {
  const props: Record<string, unknown> = { party: partyOf(), onBack: () => undefined, onTakePayment: () => undefined, onAddFnb: () => undefined };
  return renderHook((p: Record<string, unknown>) => MobilePartyDetail(p as never), props);
}
/** The edit form's Kitchen plan card, drawn as a plain function. */
function editorOf(plan: PartyKitchenPlan, readOnly = false): unknown {
  const props = { plan, draft: kitchenDraftOf(plan), onChange: vi.fn(), readOnly, choices: null, menu: [] };
  return (PartyKitchenPlanSection as (p: unknown) => unknown)(props);
}

// =============================================================================

describe("the words the POS says of the adults' food", () => {
  it('not chosen yet: the warning; none: "No adults\' food"; an own menu, the kids\' menu for both and a plan of before: nothing new', () => {
    expect(partyAdultsFoodOf(withMode('unset'))).toEqual({ words: PARTY_ADULTS_NOT_CHOSEN, warn: true });
    expect(partyAdultsFoodOf(withMode('none'))).toEqual({ words: PARTY_NO_ADULTS_FOOD, warn: false });
    for (const mode of ['own', 'same', undefined] as const) expect(partyAdultsFoodOf(withMode(mode))).toBeNull();
    expect(PARTY_ADULTS_NOT_CHOSEN).toBe("Adults' food not chosen yet: ask the birthday manager");
  });
});

describe('the desk party page', () => {
  it('Own: the adults\' dish listed and marked theirs, their food time shown; no warning', async () => {
    serve(OWN);
    const page = deskPage();
    await settle();
    const text = flat(page.result.current);
    expect(text).toContain("Adults' food 15:30");
    expect(text).toContain('Pad Thai · adults ×4');
    expect(text).toContain('Pizza · Margherita · kids only');
    expect(text).not.toContain(PARTY_ADULTS_NOT_CHOSEN);
    expect(text).not.toContain(PARTY_NO_ADULTS_FOOD);
  });

  it("Same, and a plan of before: the kids' dishes as they are, the adults' food time as before; nothing more", async () => {
    for (const mode of ['same', undefined] as const) {
      serve(withMode(mode));
      const page = deskPage();
      await settle();
      const text = flat(page.result.current);
      expect(text).toContain("Kids' food 14:45");
      expect(text).toContain("Adults' food 15:30");
      expect(text).toContain('Pizza · Margherita ×2');
      expect(text).not.toContain('adults ×');
      expect(text).not.toContain(PARTY_ADULTS_NOT_CHOSEN);
      expect(text).not.toContain(PARTY_NO_ADULTS_FOOD);
      expect(byTestId(page.result.current, 'party-adults-food-not-chosen')).toBeNull();
    }
  });

  it('None: "No adults\' food" where the adults\' food time was; no time for food nobody eats', async () => {
    serve(withMode('none'));
    const page = deskPage();
    await settle();
    const text = flat(page.result.current);
    expect(text).toContain(`Adults' food ${PARTY_NO_ADULTS_FOOD}`);
    expect(text).not.toContain('15:30');
    expect(text).not.toContain(PARTY_ADULTS_NOT_CHOSEN);
  });

  it('Not chosen: the warning, in amber as the page\'s notes for staff, and no adults\' food or time', async () => {
    serve(withMode('unset'));
    const page = deskPage();
    await settle();
    const note = byTestId(page.result.current, 'party-adults-food-not-chosen');
    expect(note).not.toBeNull();
    expect(textOf(note!.props.children).trim()).toBe(PARTY_ADULTS_NOT_CHOSEN);
    expect(String(note!.props.className)).toContain('bg-amber-500/10');
    // Readable on the staff's light theme as on the dark one (staging, 3 Dec: a pale amber-300 on
    // the light card), as the till's other amber notes for staff are.
    expect(String(note!.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['text-amber-800', 'dark:text-amber-300']));
    const text = flat(page.result.current);
    expect(text).not.toContain('15:30');
    expect(text).not.toContain('adults ×');
  });
});

describe('the phone party page', () => {
  it("says the adults' food in its Adults menu row: the warning, or none; nothing for an own menu or the kids' menu for both", async () => {
    const said = async (mode: PartyAdultsMode | undefined) => {
      serve(withMode(mode));
      const page = phonePage();
      await settle();
      return flat(page.result.current);
    };
    expect(await said('unset')).toContain(`Adults menu ${PARTY_ADULTS_NOT_CHOSEN}`);
    expect(await said('none')).toContain(`Adults menu ${PARTY_NO_ADULTS_FOOD}`);
    for (const mode of ['own', 'same', undefined] as const) expect(await said(mode)).not.toContain('Adults menu');
    expect(withPartyKitchen(partyOf(), withMode('unset')).kitchen.adultsMenu).toEqual([PARTY_ADULTS_NOT_CHOSEN]);
    expect(withPartyKitchen(partyOf(), withMode('same')).kitchen.adultsMenu).toEqual([]);
  });
});

describe("the edit form's kitchen card", () => {
  it('says the warning while the adults\' food is not chosen, and "No adults\' food" for none, to a manager and to reception alike', () => {
    for (const readOnly of [false, true]) {
      const unset = byTestId(editorOf(withMode('unset'), readOnly), 'kitchen-adults-food');
      expect(textOf(unset!.props.children).trim()).toBe(PARTY_ADULTS_NOT_CHOSEN);
      expect(String(unset!.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['text-amber-800', 'dark:text-amber-300']));
      const none = byTestId(editorOf(withMode('none'), readOnly), 'kitchen-adults-food');
      expect(textOf(none!.props.children).trim()).toBe(PARTY_NO_ADULTS_FOOD);
      for (const mode of ['own', 'same', undefined] as const) {
        expect(byTestId(editorOf(withMode(mode), readOnly), 'kitchen-adults-food')).toBeNull();
      }
    }
  });
});
