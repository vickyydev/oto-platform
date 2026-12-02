import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventView, PartyKitchenPlan, PartyProgrammeRow } from '@oto/shared';
import { api } from '@/api/client';
import { toOtoEvent } from '@/api/events';
import { partyEditOf, readPartyPlanOnPlatform } from '@/api/parties';
import { PartyDetail } from '@/components/parties/PartyDetail';
import { PartyEditForm, type PartyEditPatch } from '@/components/parties/PartyEditForm';
import { Field } from '@/components/parties/partyEditParts';
import { MobilePartyDetail } from '@/components/mobile/parties/MobilePartyDetail';
import { PARTY_PROGRAMME_NO_TIME, PARTY_PROGRAMME_OUTSIDE, partyProgrammeLinesOf } from '@/lib/partyProgramme';
import type { PartyBooking } from '@/types';
import { renderHook, type RenderedHook } from './support/hooks';

/**
 * SCRUM-1100 (story H, part 2: H3; BUILD_PLAN.md 3.5, R7; decision D36 A) —
 * ACTIVITIES LEAVE THE POS'S EDIT PARTY, AND THE PARTY PAGE SHOWS THE
 * PROGRAMME.
 *
 * The BEO's Activities box is gone: the programme is planned in the BEO, one
 * list, and the HR app's view publishes its rows (app migration 0065,
 * `programme`). So the POS's Edit party no longer sends `activities` (an
 * older text stays readable, never typed over from here), and the party page
 * lists the programme rows: time, name, and "Outside company" where one runs
 * it. A platform or a view from before (no programme) and a party with
 * nothing planned read exactly as today: no programme block.
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1103';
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

/** The ZZ TEST party's programme as the view publishes it: timed rows by minute, then a row with no time. */
const PROGRAMME: PartyProgrammeRow[] = [
  { id: 'act-bubbles', time: '14:30', name: 'ZZ TEST Bubble show', outsideCompany: false },
  { id: 'act-magician', time: '15:00', name: 'ZZ TEST Magician', outsideCompany: true },
  { id: 'act-later', time: null, name: 'Entertainment', outsideCompany: false },
];

const KITCHEN: PartyKitchenPlan = {
  eventId: PARTY,
  partyDate: T,
  startTime: '14:00',
  endTime: '17:00',
  counts: { kidsExpected: 10, adultsExpected: 6 },
  setMenu: [],
  barItems: [],
  kitchen: { kidsFoodTime: '14:45', adultsFoodTime: '15:30', readyOffsetMinutes: 20, slipsTime: '11:00', barServiceTime: null },
  cake: null,
};

function viewOf(activities: string | null = null): EventView {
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
      childName: 'ZZ TEST Mila',
      kidTurningAge: 6,
      bookingName: null,
      parentName: 'ZZ TEST Family',
      parentPhone: null,
      activities,
      decoration: null,
      totalValueSatang: 1_690_000,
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
const partyOf = (activities: string | null = null) => toOtoEvent(viewOf(activities), 'hkt-central') as unknown as PartyBooking;

/** The party page's read: `programme` as given, or none at all (a platform or a view from before). */
function serve(programme: PartyProgrammeRow[] | undefined, activities: string | null = null) {
  getMock.mockReset();
  getMock.mockImplementation((async (path: string) => {
    if (path.startsWith(`/parties/${PARTY}`)) {
      return {
        branchId: HKT_CENTRAL,
        date: T,
        event: viewOf(activities),
        plan: null,
        planStatus: 'no_package',
        kitchenPlan: KITCHEN,
        slips: null,
        ...(programme === undefined ? {} : { programme }),
      };
    }
    return { member: null };
  }) as unknown as typeof api.get);
}

beforeEach(() => serve(PROGRAMME));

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
function deskPage(surface: 'fnb' | 'till' = 'till', activities: string | null = null): RenderedHook<Record<string, unknown>, unknown> {
  const props: Record<string, unknown> = { party: partyOf(activities), surface, onBack: () => undefined, onChanged: () => undefined };
  return renderHook((p: Record<string, unknown>) => PartyDetail(p as never), props);
}
function phonePage(): RenderedHook<Record<string, unknown>, unknown> {
  const props: Record<string, unknown> = { party: partyOf(), onBack: () => undefined, onTakePayment: () => undefined, onAddFnb: () => undefined };
  return renderHook((p: Record<string, unknown>) => MobilePartyDetail(p as never), props);
}

// =============================================================================
// Edit party sends no activities
// =============================================================================

describe("Edit party's request holds no activities (D36 A)", () => {
  it('a draft whose activities differ (an older form, a typed value) sends none; the other changes go as before', () => {
    const before = partyOf('ZZ TEST older activities text');
    const patch = { ...before, activities: 'ZZ TEST slime and bubbles', decoration: 'ZZ TEST Dinosaurs' } as unknown as PartyEditPatch;
    const { fields, keptInOtoApp } = partyEditOf(before, patch);
    expect(fields).toEqual({ decoration: 'ZZ TEST Dinosaurs' });
    expect('activities' in fields).toBe(false);
    expect(keptInOtoApp).toEqual([]);
  });

  it('a draft that changes only the activities sends nothing at all', () => {
    const before = partyOf(null);
    const { fields } = partyEditOf(before, { ...before, activities: 'ZZ TEST face painting' } as unknown as PartyEditPatch);
    expect(fields).toEqual({});
  });

  it('the Edit form has no Activities box to type in; an older text shows read-only with where the programme is planned', () => {
    const fieldsOf = (tree: unknown) => [...walk(tree)].filter((el) => el.type === Field).map((el) => el.props.label);
    const formOf = (party: PartyBooking) => {
      const props = { party, onSave: vi.fn(), onCancel: vi.fn(), kitchenPlan: null, mayEditKitchen: false, kitchenChoices: null, mayEditMoney: false };
      return renderHook((p: typeof props) => PartyEditForm(p), props).result.current;
    };
    const none = formOf(partyOf(null));
    expect(fieldsOf(none)).not.toContain('Activities');
    expect(byTestId(none, 'party-edit-activities-older')).toBeNull();

    const older = formOf(partyOf('ZZ TEST older activities text'));
    const box = byTestId(older, 'party-edit-activities-older');
    expect(box).not.toBeNull();
    expect(box!.props).toMatchObject({ readOnly: true, disabled: true, value: 'ZZ TEST older activities text' });
    expect(textOf(older)).toContain('The programme is planned in the BEO');
    // No change handler: nothing typed here can reach the request.
    expect(box!.props.onChange).toBeUndefined();
  });
});

// =============================================================================
// The programme rows on the party page
// =============================================================================

describe('the programme rows the view publishes', () => {
  it('each row as time, name and the outside-company mark; a row with no time says so', () => {
    expect(partyProgrammeLinesOf(PROGRAMME)).toEqual([
      { key: 'act-bubbles', time: '14:30', name: 'ZZ TEST Bubble show', mark: null },
      { key: 'act-magician', time: '15:00', name: 'ZZ TEST Magician', mark: PARTY_PROGRAMME_OUTSIDE },
      { key: 'act-later', time: PARTY_PROGRAMME_NO_TIME, name: 'Entertainment', mark: null },
    ]);
    expect(PARTY_PROGRAMME_OUTSIDE).toBe('Outside company');
  });

  it('none from a platform or a view of before, and none planned, read alike: no lines', () => {
    expect(partyProgrammeLinesOf(undefined)).toEqual([]);
    expect(partyProgrammeLinesOf(null)).toEqual([]);
    expect(partyProgrammeLinesOf([])).toEqual([]);
  });

  it("the party's read passes the programme on, and leaves it absent when the platform sends none", async () => {
    const party = partyOf();
    expect((await readPartyPlanOnPlatform(party))?.programme).toEqual(PROGRAMME);
    serve(undefined);
    const older = await readPartyPlanOnPlatform(party);
    expect(older).not.toBeNull();
    expect(older!.programme).toBeUndefined();
  });

  for (const surface of ['till', 'fnb'] as const) {
    it(`the desk party page (${surface}) lists them under Programme`, async () => {
      const page = deskPage(surface);
      await settle();
      const block = byTestId(page.result.current, 'party-programme');
      expect(block).not.toBeNull();
      const text = flat(block).replace(/\s+/g, ' ');
      expect(text).toContain('14:30 ZZ TEST Bubble show');
      expect(text).toContain(`15:00 ZZ TEST Magician · ${PARTY_PROGRAMME_OUTSIDE}`);
      expect(text).toContain(`${PARTY_PROGRAMME_NO_TIME} Entertainment`);
      expect(text.indexOf('14:30')).toBeLessThan(text.indexOf('15:00'));
    });
  }

  it('the phone party page lists them too', async () => {
    const page = phonePage();
    await settle();
    const block = byTestId(page.result.current, 'party-programme');
    expect(block).not.toBeNull();
    expect(flat(block)).toContain(`15:00 ZZ TEST Magician · ${PARTY_PROGRAMME_OUTSIDE}`);
  });

  it('an empty programme and an answer of before draw the page exactly as today: no Programme block', async () => {
    serve([]);
    const empty = deskPage();
    await settle();
    expect(byTestId(empty.result.current, 'party-programme')).toBeNull();
    serve(undefined);
    const before = deskPage();
    await settle();
    expect(byTestId(before.result.current, 'party-programme')).toBeNull();
    expect(flat(empty.result.current)).toBe(flat(before.result.current));
    serve(undefined);
    const phone = phonePage();
    await settle();
    expect(byTestId(phone.result.current, 'party-programme')).toBeNull();
  });

  it("an older party's Activities text stays readable on the page beside the programme", async () => {
    serve(PROGRAMME, 'ZZ TEST older activities text');
    const page = deskPage('till', 'ZZ TEST older activities text');
    await settle();
    const text = flat(page.result.current);
    expect(text).toContain('Activities ZZ TEST older activities text');
    expect(byTestId(page.result.current, 'party-programme')).not.toBeNull();
  });
});
