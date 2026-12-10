import * as React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  PARTY_KITCHEN_READ_ONLY,
  PARTY_NOT_ON_TILL_MENU,
  type EventView,
  type PartyKitchenChoicesAnswer,
  type PartyKitchenEditAnswer,
  type PartyKitchenPlan,
  type PartySettleQuote,
} from '@oto/shared';
import { api, ApiError } from '@/api/client';
import { toOtoEvent } from '@/api/events';
import { editPartyKitchenOnPlatform, readPartyKitchenChoicesOnPlatform } from '@/api/parties';
import { PartyDetail } from '@/components/parties/PartyDetail';
import { PartyEditForm } from '@/components/parties/PartyEditForm';
import { PartyBarPlanSection, PartyKitchenPlanSection } from '@/components/parties/PartyKitchenPlanEditor';
import { PartySettleModal } from '@/components/parties/PartySettleModal';
import { SelectItem } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import {
  addedKitchenLine,
  kitchenChangesOf,
  kitchenChoiceOptions,
  kitchenDraftOf,
  kitchenLineRemovable,
  kitchenMenuMatches,
  kitchenReadAgainSaid,
  KITCHEN_READ_AGAIN_ASK,
  type KitchenDraft,
} from '@/lib/partyKitchenEdit';
import type { PartyBooking } from '@/types';
import { renderHook } from './support/hooks';

/**
 * SCRUM-907 — A MANAGER CHANGES A PARTY'S KITCHEN PLAN ON THE TILL'S EDIT
 * FORM, AND THE BEO IS CHANGED (the owner's decision 7 of 12 November); and
 * SCRUM-950 — Settle party names each extra it charges before Confirm.
 *
 * The form's kitchen and bar sections are filled from the plan the till reads
 * (SCRUM-906); a manager changes a count and a note, adds a line from the
 * till's menu or typed, removes an EXTRA, changes a set-menu choice and the
 * cake's time and note, and Save sends only that, under one edit id; reception
 * see the same sections read-only with one line saying a manager changes them.
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e0907';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';
const T = '2026-11-18';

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
vi.mock('@/mockApi', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/mockApi')>();
  return {
    ...original,
    getMenuItems: () => [
      { id: 'm-cal', name: 'Calamari', code: 'CF-14', category: 'starters', price: { weekday: 295, weekend: 295 } },
      { id: 'm-hum', name: 'Hummus', code: 'CF-13', category: 'starters', price: { weekday: 275, weekend: 275 } },
      { id: 'm-x', name: 'No code dish', category: 'starters', price: { weekday: 10, weekend: 10 } },
    ],
  };
});
vi.mock('@/lib/lane', () => ({ currentLane: () => 'platform', viaLane: (onPlatform: () => unknown) => onPlatform() }));
vi.mock('@/hooks/use-toast', () => ({ toast: vi.fn(), useToast: () => ({ toasts: [], toast: vi.fn(), dismiss: vi.fn() }) }));
const access = vi.hoisted(() => ({ kitchen: true }));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({
    operator: { id: 'acc-noi', name: 'Noi (Manager)' },
    locked: false,
    can: (permission: string) => permission !== 'pos:party:kitchen_update' || access.kitchen,
  }),
}));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: TILL, name: 'Till 1' } }) }));
vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', name: 'HKT Central' } }) }));
vi.mock('@/i18n/LanguageContext', () => ({ useLanguage: () => ({ lang: 'en', setLang: () => undefined, t: (key: string) => key }) }));
vi.mock('@/lib/customerDisplayPref', () => ({ useCustomerDisplayPref: () => [true, () => undefined] }));
vi.mock('@/lib/themePref', () => ({ useCustomerTheme: () => ['dark', () => undefined] }));

const getMock = vi.mocked(api.get);
const putMock = vi.mocked(api.put);
const toastMock = vi.mocked(toast);

// --- The plan the till reads -----------------------------------------------------------

const KITCHEN: PartyKitchenPlan = {
  eventId: PARTY,
  partyDate: T,
  startTime: '13:00',
  endTime: '16:00',
  counts: { kidsExpected: 10, adultsExpected: 4 },
  setMenu: [
    { lineId: 'set_rice', productCode: null, name: 'Fried rice', qty: 3, choiceGroup: 'Fried rice', chosenOption: 'Veggie', note: null, origin: 'set_menu', onTillMenu: false },
    { lineId: 'set_fries', productCode: 'CF-11', name: 'French fries', qty: 2, choiceGroup: null, chosenOption: null, note: null, origin: 'set_menu', onTillMenu: true },
    // An open group no BEO line holds yet.
    { productCode: null, name: 'Pizza', qty: 2, choiceGroup: 'Pizza', chosenOption: null, note: null, origin: 'set_menu', onTillMenu: false },
    { lineId: 'm1', productCode: 'CF-14', name: 'Calamari', qty: 2, choiceGroup: null, chosenOption: null, note: null, origin: 'extra', onTillMenu: true, unitPriceSatang: 12_000 },
    { lineId: 'm2', productCode: null, name: 'ZZ fruit plate', qty: 1, choiceGroup: null, chosenOption: null, note: 'cut small', origin: 'extra', onTillMenu: false },
  ],
  barItems: [
    { lineId: 'b1', productCode: 'CF-65-6', name: 'Mineral water', qty: 2, note: null, origin: 'extra', onTillMenu: true },
    { lineId: 'b2', productCode: 'CF-63-1', name: 'Orange juice', qty: 4, note: null, origin: 'set_menu', onTillMenu: true },
  ],
  kitchen: { kidsFoodTime: '14:00', adultsFoodTime: null, readyOffsetMinutes: 20, slipsTime: '11:00', barServiceTime: '19:15' },
  cake: { type: 'our', qty: 1, time: '20:30', note: 'ZZ unicorn' },
};

function viewOf(): EventView {
  return {
    id: PARTY,
    branchId: HKT_CENTRAL,
    type: 'party',
    appEventType: 'birthday',
    status: 'upcoming',
    appStatus: 'upcoming',
    archived: false,
    title: "Mali's 6th",
    startDate: T,
    endDate: T,
    cancelledDays: [],
    startTime: '13:00',
    endTime: '16:00',
    location: 'Party room 1',
    expectedKids: 10,
    expectedAdults: 4,
    entryPrice: null,
    party: {
      childName: 'Mali',
      kidTurningAge: 6,
      bookingName: null,
      parentName: 'Nok',
      parentPhone: '+66812345678',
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
  };
}
const partyOf = () => toOtoEvent(viewOf(), 'hkt-central') as unknown as PartyBooking;
const detailAnswer = (kitchen: PartyKitchenPlan) => ({
  branchId: HKT_CENTRAL,
  date: T,
  event: viewOf(),
  plan: null,
  planStatus: 'no_package',
  kitchenPlan: kitchen,
  slips: null,
});

beforeEach(() => {
  access.kitchen = true;
  toastMock.mockReset();
  putMock.mockReset();
  getMock.mockReset();
  getMock.mockImplementation((async (path: string) => {
    if (path.startsWith(`/parties/${PARTY}/kitchen-plan/choices`)) {
      return { status: 'ok', message: null, groups: [{ label: 'Fried rice', options: ['Veggie', 'Chicken', 'Shrimp'], allowMultiple: false }, { label: 'Pizza', options: ['Margherita', 'Hawaiian'], allowMultiple: false }] };
    }
    if (path.startsWith(`/parties/${PARTY}`)) return detailAnswer(KITCHEN);
    return { member: null };
  }) as unknown as typeof api.get);
});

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
const flat = (tree: unknown) => textOf(tree).replace(/\s+/g, ' ');
const elementOf = (tree: unknown, type: unknown): El | null => {
  for (const el of walk(tree)) if (el.type === type) return el;
  return null;
};
function buttonIn(tree: unknown, words: string): El | null {
  for (const el of walk(tree)) {
    if (typeof el.props.onClick !== 'function') continue;
    if (textOf(el.props.children).replace(/\s+/g, ' ').trim() === words) return el;
  }
  return null;
}
/** A child component the harness handed over as an element, drawn as a plain function (it uses no hook). */
const draw = (el: El | null): unknown => (el && typeof el.type === 'function' ? (el.type as (p: unknown) => unknown)(el.props) : null);
/** Every function component under a tree drawn too, as far as `depth` levels. */
function drawAll(node: unknown, depth = 3): unknown {
  if (depth < 0) return node;
  if (Array.isArray(node)) return node.map((n) => drawAll(n, depth));
  if (!isEl(node)) return node;
  if (typeof node.type === 'function' && !/MenuPickInput/.test((node.type as { name?: string }).name ?? '')) {
    return drawAll((node.type as (p: unknown) => unknown)(node.props), depth - 1);
  }
  const children = node.props.children;
  return { ...node, props: { ...node.props, children: drawAll(children, depth) } };
}
async function settle() {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
}

// =============================================================================

describe('the draft and what Save sends', () => {
  it('the plan as the form opens it: every food and bar line, the cake; nothing changed sends nothing', () => {
    const draft = kitchenDraftOf(KITCHEN);
    expect(draft.lines.map((l) => [l.list, l.lineId, l.name, l.qty])).toEqual([
      ['food', 'set_rice', 'Fried rice', 3],
      ['food', 'set_fries', 'French fries', 2],
      ['food', null, 'Pizza', 2],
      ['food', 'm1', 'Calamari', 2],
      ['food', 'm2', 'ZZ fruit plate', 1],
      ['bar', 'b1', 'Mineral water', 2],
      ['bar', 'b2', 'Orange juice', 4],
    ]);
    expect(draft.cake).toEqual({ time: '20:30', note: 'ZZ unicorn' });
    expect(kitchenChangesOf(KITCHEN, draft)).toEqual([]);
  });

  it('a count and a note, an EXTRA removed, a choice, an open group chosen, a till item and a typed line added, the cake: only those, in order', () => {
    const draft = kitchenDraftOf(KITCHEN);
    const by = (key: string) => draft.lines.find((l) => l.key === key)!;
    by('food:m1').qty = 3;
    by('food:m1').note = 'no sauce';
    by('food:m2').removed = true;
    by('food:set_rice').chosenOption = 'Chicken';
    by('food:place-2').chosenOption = 'Hawaiian';
    by('bar:b1').qty = 4;
    const picked = addedKitchenLine('food', { name: 'Hummus', code: 'CF-13' });
    const typed = { ...addedKitchenLine('food'), name: 'ZZ mango sticky rice', qty: 2, note: 'no nuts' };
    const blank = addedKitchenLine('bar');
    const next: KitchenDraft = { lines: [...draft.lines, picked, typed, blank], cake: { time: '21:00', note: 'ZZ rainbow' } };
    expect(kitchenChangesOf(KITCHEN, next)).toEqual([
      { op: 'choose', choiceGroup: 'Fried rice', lineId: 'set_rice', option: 'Chicken' },
      { op: 'choose', choiceGroup: 'Pizza', lineId: null, option: 'Hawaiian' },
      { op: 'set', lineId: 'm1', qty: 3, note: 'no sauce' },
      { op: 'remove', lineId: 'm2' },
      { op: 'set', lineId: 'b1', qty: 4 },
      { op: 'add', id: picked.added, list: 'food', name: 'Hummus', productCode: 'CF-13', qty: 1 },
      { op: 'add', id: typed.added, list: 'food', name: 'ZZ mango sticky rice', productCode: null, qty: 2, note: 'no nuts' },
      { op: 'cake', time: '21:00', note: 'ZZ rainbow' },
    ]);
  });

  it('a set-menu dish is never removed from the till, and a line the BEO does not hold by id changes nothing but its choice', () => {
    const draft = kitchenDraftOf(KITCHEN);
    expect(draft.lines.map((l) => [l.key, kitchenLineRemovable(l)])).toEqual([
      ['food:set_rice', false],
      ['food:set_fries', false],
      ['food:place-2', false],
      ['food:m1', true],
      ['food:m2', true],
      ['bar:b1', true],
      ['bar:b2', false],
    ]);
    const tried = { ...draft, lines: draft.lines.map((l) => (l.key === 'food:set_fries' || l.key === 'food:place-2' ? { ...l, removed: l.key === 'food:set_fries', qty: 5 } : l)) };
    expect(kitchenChangesOf(KITCHEN, tried)).toEqual([]);
  });

  it("the picker finds the till's items by name or code, the closest first", () => {
    const menu = [
      { name: 'Grilled chicken', code: 'CF-10-11' },
      { name: 'Chicken schnitzel', code: 'CF-30' },
      { name: 'Calamari', code: 'CF-14' },
    ];
    expect(kitchenMenuMatches(menu, 'chicken').map((m) => m.code)).toEqual(['CF-30', 'CF-10-11']);
    expect(kitchenMenuMatches(menu, 'cf-14').map((m) => m.name)).toEqual(['Calamari']);
    expect(kitchenMenuMatches(menu, '  ')).toEqual([]);
  });
});

describe('the platform calls', () => {
  it('Save sends PUT /parties/:id/kitchen-plan under the edit id, as one Idempotency-Key', async () => {
    putMock.mockResolvedValueOnce({ ...detailAnswer(KITCHEN), kitchenEdit: { id: 'e1', replayed: false } } as unknown as PartyKitchenEditAnswer);
    const outcome = await editPartyKitchenOnPlatform({
      party: { id: PARTY, branchId: 'hkt-central' },
      changes: [{ op: 'set', lineId: 'm1', qty: 3 }],
      stationId: TILL,
      ids: { id: '0190a0a0-0000-7000-8000-0000000ed001', actionId: 'act-1' },
    });
    expect(outcome.ok).toBe(true);
    expect(putMock).toHaveBeenCalledWith(
      `/parties/${PARTY}/kitchen-plan`,
      { branchId: HKT_CENTRAL, editId: '0190a0a0-0000-7000-8000-0000000ed001', actionId: 'act-1', stationId: TILL, changes: [{ op: 'set', lineId: 'm1', qty: 3 }] },
      { idempotencyKey: 'party-kitchen:0190a0a0-0000-7000-8000-0000000ed001' },
    );
  });

  it("a refusal is the OTO App's words and asks afresh; no answer may go again", async () => {
    putMock.mockRejectedValueOnce(new ApiError(409, 'OTOAPP_SET_MENU_LINE', 'The OTO App did not change the kitchen plan: French fries is a dish of the set menu.'));
    const refused = await editPartyKitchenOnPlatform({ party: { id: PARTY, branchId: 'hkt-central' }, changes: [{ op: 'remove', lineId: 'set_fries' }], ids: { id: 'x', actionId: 'y' } });
    expect(refused).toEqual({ ok: false, message: 'The OTO App did not change the kitchen plan: French fries is a dish of the set menu.', retryable: false });
    putMock.mockRejectedValueOnce(new ApiError(502, 'OTOAPP_NOT_ANSWERED', 'The OTO App did not answer'));
    const silent = await editPartyKitchenOnPlatform({ party: { id: PARTY, branchId: 'hkt-central' }, changes: [{ op: 'remove', lineId: 'm2' }], ids: { id: 'x', actionId: 'y' } });
    expect(silent).toMatchObject({ ok: false, retryable: true });
  });

  it('the refusals asking to read the party again say so; no other does', async () => {
    for (const code of ['OTOAPP_LINE_NOT_FOUND', 'OTOAPP_CHOICE_ALREADY_MADE']) {
      putMock.mockRejectedValueOnce(new ApiError(409, code, 'The OTO App did not change the kitchen plan: read the party again.'));
      const refused = await editPartyKitchenOnPlatform({ party: { id: PARTY, branchId: 'hkt-central' }, changes: [{ op: 'set', lineId: 'm1', qty: 3 }], ids: { id: 'x', actionId: 'y' } });
      // SCRUM-967 — the code comes with it, so the till can say it in its own words.
      expect(refused).toEqual({ ok: false, message: 'The OTO App did not change the kitchen plan: read the party again.', retryable: false, readAgain: true, code });
    }
    putMock.mockRejectedValueOnce(new ApiError(409, 'OTOAPP_NOT_A_PARTY', 'Only a party.'));
    const other = await editPartyKitchenOnPlatform({ party: { id: PARTY, branchId: 'hkt-central' }, changes: [{ op: 'set', lineId: 'm1', qty: 3 }], ids: { id: 'x', actionId: 'y' } });
    expect(other).not.toHaveProperty('readAgain');
  });

  it('the choices are read for the form; a till not linked reads none', async () => {
    expect(await readPartyKitchenChoicesOnPlatform({ id: PARTY, branchId: 'hkt-central' })).toMatchObject({ status: 'ok' });
    expect(getMock).toHaveBeenCalledWith(`/parties/${PARTY}/kitchen-plan/choices?branchId=${HKT_CENTRAL}`);
    expect(await readPartyKitchenChoicesOnPlatform({ id: PARTY, branchId: 'not-linked' })).toBeNull();
  });
});

describe('the Edit form', () => {
  function form(mayEditKitchen: boolean) {
    const onSave = vi.fn();
    const props = { party: partyOf(), onSave, onCancel: vi.fn(), kitchenPlan: KITCHEN, mayEditKitchen, kitchenChoices: null };
    return { onSave, host: renderHook((p: typeof props) => PartyEditForm(p), props) };
  }

  it('a settled party confirms priced additions on Save, retains cancellation and retry ids, and names unresolved prices', () => {
    const confirm = vi.fn().mockReturnValue(false);
    vi.stubGlobal('window', { confirm });
    const onSave = vi.fn();
    const props = { party: { ...partyOf(), settlement: { state: 'settled' } as NonNullable<PartyBooking['settlement']> }, onSave, onCancel: vi.fn(), kitchenPlan: KITCHEN, mayEditKitchen: true, kitchenChoices: null };
    const host = renderHook((p: typeof props) => PartyEditForm(p), props);
    try {
      const section = elementOf(host.result.current, PartyKitchenPlanSection)!;
      const draft = section.props.draft as KitchenDraft;
      const priced = { ...addedKitchenLine('food', { name: 'ZZ TEST agreed dish', code: 'PARTY-00112233' }), unitPriceSatang: 12500, qty: 2 };
      const unknown = { ...addedKitchenLine('food'), name: 'ZZ TEST unpriced request' };
      (section.props.onChange as (draft: KitchenDraft) => void)({ ...draft, lines: [...draft.lines, priced, unknown] });
      const save = () => (buttonIn(host.result.current, 'Save and charge new items')!.props.onClick as () => void)();
      save();
      expect(onSave).not.toHaveBeenCalled();
      expect(confirm.mock.calls[0]?.[0]).toMatch(/Known selling-price subtotal: THB 250 before tax and service/);
      expect(confirm.mock.calls[0]?.[0]).toMatch(/selling price unresolved/);
      expect(confirm.mock.calls[0]?.[0]).toMatch(/original receipt stays unchanged/);
      confirm.mockReturnValue(true);
      save();
      save();
      expect(onSave).toHaveBeenCalledTimes(2);
      expect(onSave.mock.calls[0]?.[1]).toEqual(onSave.mock.calls[1]?.[1]);
      expect(onSave.mock.calls[0]?.[1]).toContainEqual(expect.objectContaining({ id: priced.added, unitPriceSatang: 12500, qty: 2 }));
    } finally {
      host.unmount();
      vi.unstubAllGlobals();
    }
  });

  it("a manager's form fills the kitchen and bar sections from the plan and Save hands over what changed", () => {
    const { onSave, host } = form(true);
    const tree = host.result.current;
    const kitchen = elementOf(tree, PartyKitchenPlanSection)!;
    expect(kitchen.props).toMatchObject({ plan: KITCHEN, readOnly: false });
    expect(elementOf(tree, PartyBarPlanSection)!.props).toMatchObject({ readOnly: false });
    // The till's menu for the picker: its coded items only.
    expect(kitchen.props.menu).toEqual([
      { name: 'Calamari', code: 'CF-14' },
      { name: 'Hummus', code: 'CF-13' },
    ]);
    const draft = kitchen.props.draft as KitchenDraft;
    (kitchen.props.onChange as (d: KitchenDraft) => void)({
      ...draft,
      lines: draft.lines.map((l) => (l.key === 'food:m1' ? { ...l, qty: 5 } : l)),
    });
    const save = buttonIn(host.result.current, 'Save changes');
    (save!.props.onClick as () => void)();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0]![1]).toEqual([{ op: 'set', lineId: 'm1', qty: 5 }]);
  });

  it('reception see the same sections read-only, told a manager changes them, and Save sends no kitchen change', () => {
    const { onSave, host } = form(false);
    const kitchen = elementOf(host.result.current, PartyKitchenPlanSection)!;
    expect(kitchen.props.readOnly).toBe(true);
    const drawn = drawAll(draw(kitchen));
    const words = flat(drawn);
    expect(words).toContain(PARTY_KITCHEN_READ_ONLY);
    expect(buttonIn(drawn, 'Add item')).toBeNull();
    expect(buttonIn(drawAll(draw(elementOf(host.result.current, PartyBarPlanSection))), 'Add item')).toBeNull();
    (buttonIn(host.result.current, 'Save changes')!.props.onClick as () => void)();
    expect(onSave.mock.calls[0]![1]).toEqual([]);
  });

  it("a manager's kitchen section offers Add item and a remove on an EXTRA, never on a set-menu dish, and names a line the till does not sell", () => {
    const { host } = form(true);
    const drawn = drawAll(draw(elementOf(host.result.current, PartyKitchenPlanSection)));
    expect(buttonIn(drawn, 'Add item')).not.toBeNull();
    const removes = [...walk(drawn)].map((el) => el.props['aria-label']).filter((l): l is string => typeof l === 'string' && l.startsWith('Remove') && l.endsWith(' item'));
    expect(removes).toEqual(['Remove Calamari item', 'Remove ZZ fruit plate item']);
    const values = [...walk(drawn)].map((el) => el.props.value).filter((v): v is string => typeof v === 'string');
    // SCRUM-967 — the name box holds the dish; its mark is whole on a line of its own under it
    // (it was at the end of the one-line box, where a long name cut it).
    const dishNames = [...walk(drawn)].filter((el) => el.props.role === 'textbox');
    expect(dishNames.map((el) => textOf(el.props.children))).toContain('Fried rice · Veggie');
    const setDish = dishNames.find((el) => textOf(el.props.children) === 'Fried rice · Veggie')!;
    expect(setDish.type).toBe('div');
    expect(setDish.props['aria-readonly']).toBe('true');
    expect(setDish.props.contentEditable).toBeUndefined();
    expect(setDish.props.onChange).toBeUndefined();
    const marks = [...walk(drawn)].filter((el) => el.props['data-testid'] === 'kitchen-line-marks').map((el) => textOf(el.props.children).trim());
    expect(marks).toContain(PARTY_NOT_ON_TILL_MENU);
    expect(values).toContain('20:30');
    expect(values).toContain('ZZ unicorn');
  });

  it('a read of the page landing while the form is open changes neither its sections nor what Save sends', () => {
    const { onSave, host } = form(true);
    const draft = elementOf(host.result.current, PartyKitchenPlanSection)!.props.draft as KitchenDraft;
    // The BEO moved meanwhile: Calamari now ×4 there. The form stays on the plan it opened on.
    const moved: PartyKitchenPlan = { ...KITCHEN, setMenu: KITCHEN.setMenu.map((m) => (m.lineId === 'm1' ? { ...m, qty: 4 } : m)) };
    host.rerender({ party: partyOf(), onSave, onCancel: vi.fn(), kitchenPlan: moved, mayEditKitchen: true, kitchenChoices: null });
    expect(elementOf(host.result.current, PartyKitchenPlanSection)!.props.plan).toBe(KITCHEN);
    (elementOf(host.result.current, PartyKitchenPlanSection)!.props.onChange as (d: KitchenDraft) => void)({
      ...draft,
      lines: draft.lines.map((l) => (l.key === 'food:m2' ? { ...l, note: 'cut very small' } : l)),
    });
    (buttonIn(host.result.current, 'Save changes')!.props.onClick as () => void)();
    // Only the note: never Calamari set back to ×2 under the BEO's ×4.
    expect(onSave.mock.calls[0]![1]).toEqual([{ op: 'set', lineId: 'm2', note: 'cut very small' }]);
  });

  it("the Kitchen card says what the plan says, and a choice's saved dish shows though the template no longer lists it", () => {
    const sectionOf = (plan: PartyKitchenPlan, choices: PartyKitchenChoicesAnswer | null) =>
      draw({ type: PartyKitchenPlanSection, props: { plan, draft: kitchenDraftOf(plan), onChange: vi.fn(), readOnly: false, choices, menu: [] } });
    const switchOf = (tree: unknown) => [...walk(tree)].find((el) => el.props['aria-label'] === 'Kitchen service needed')!;
    // On when the plan gives the kitchen a food line or a cake, as the party page reads it; off for a bar alone.
    expect(switchOf(sectionOf(KITCHEN, null)).props.checked).toBe(true);
    const barOnly: PartyKitchenPlan = { ...KITCHEN, setMenu: [], cake: null };
    expect(switchOf(sectionOf(barOnly, null)).props.checked).toBe(false);
    expect(switchOf(sectionOf({ ...barOnly, cake: KITCHEN.cake }, null)).props.checked).toBe(true);

    // The template now offers Chicken and Shrimp; the BEO saved Veggie: it shows first, not to be picked again.
    const tree = sectionOf(KITCHEN, { status: 'ok', message: null, groups: [{ label: 'Fried rice', options: ['Chicken', 'Shrimp'], allowMultiple: false }] });
    const food = [...walk(tree)].find((el) => typeof el.type === 'function' && /LineRows/.test((el.type as { name?: string }).name ?? '') && el.props.list === 'food')!;
    const items = [...walk(draw(food))].filter((el) => el.type === SelectItem).map((el) => [el.props.value, el.props.disabled, flat(el.props.children).trim()]);
    expect(items).toEqual([
      ['Veggie', true, 'Fried rice: Veggie'],
      ['Chicken', false, 'Fried rice: Chicken'],
      ['Shrimp', false, 'Fried rice: Shrimp'],
    ]);
    expect(kitchenChoiceOptions(['Veggie', 'Chicken'], 'Veggie')).toEqual([
      { value: 'Veggie', saved: false },
      { value: 'Chicken', saved: false },
    ]);
    expect(kitchenChoiceOptions(['Veggie'], null)).toEqual([{ value: 'Veggie', saved: false }]);
  });

  it('without a plan read, the sections are the prototype\'s own, as before', () => {
    const props = { party: partyOf(), onSave: vi.fn(), onCancel: vi.fn() };
    const host = renderHook((p: typeof props) => PartyEditForm(p), props);
    expect(elementOf(host.result.current, PartyKitchenPlanSection)).toBeNull();
    expect(flat(host.result.current)).toContain('Kitchen service needed');
  });
});

describe('the party page saves the kitchen plan to the BEO', () => {
  function page() {
    const onChanged = vi.fn();
    const props: Record<string, unknown> = { party: partyOf(), surface: 'fnb', onBack: () => undefined, onChanged };
    return { onChanged, host: renderHook((p: Record<string, unknown>) => PartyDetail(p as never), props) };
  }
  async function openEdit(host: ReturnType<typeof page>['host']) {
    await settle();
    (buttonIn(host.result.current, 'Edit party')!.props.onClick as () => void)();
    await settle();
    return elementOf(host.result.current, PartyEditForm)!;
  }

  it('a manager: the form has the plan and the choices; Save writes the kitchen plan, closes and reads the plan again', async () => {
    const { host } = page();
    const editForm = await openEdit(host);
    expect(editForm.props).toMatchObject({ kitchenPlan: KITCHEN, mayEditKitchen: true });
    expect((editForm.props.kitchenChoices as { status: string } | null)?.status).toBe('ok');
    putMock.mockResolvedValueOnce({ ...detailAnswer({ ...KITCHEN }), kitchenEdit: { id: 'e1', replayed: false } } as unknown as PartyKitchenEditAnswer);
    const readsBefore = getMock.mock.calls.filter((c) => String(c[0]).startsWith(`/parties/${PARTY}?branchId=${HKT_CENTRAL}`)).length;
    // The party's own fields as they were: only the kitchen plan changed.
    await (editForm.props.onSave as (p: unknown, c: unknown) => Promise<void>)({ ...partyOf() }, [{ op: 'set', lineId: 'm1', qty: 3 }]);
    await settle();
    expect(putMock).toHaveBeenCalledTimes(1);
    expect(putMock.mock.calls[0]![0]).toBe(`/parties/${PARTY}/kitchen-plan`);
    expect(putMock.mock.calls[0]![1]).toMatchObject({ branchId: HKT_CENTRAL, changes: [{ op: 'set', lineId: 'm1', qty: 3 }] });
    expect(elementOf(host.result.current, PartyEditForm)).toBeNull();
    expect(toastMock).toHaveBeenCalledWith({ title: 'Kitchen plan saved', description: 'The BEO in the OTO App now has the change.' });
    const readsAfter = getMock.mock.calls.filter((c) => String(c[0]).startsWith(`/parties/${PARTY}?branchId=${HKT_CENTRAL}`)).length;
    expect(readsAfter).toBeGreaterThan(readsBefore);
  });

  it("a refusal keeps the form open and says the OTO App's words", async () => {
    const { host } = page();
    const editForm = await openEdit(host);
    putMock.mockRejectedValueOnce(new ApiError(409, 'OTOAPP_SET_MENU_LINE', 'The OTO App did not change the kitchen plan: French fries is a dish of the set menu.'));
    await (editForm.props.onSave as (p: unknown, c: unknown) => Promise<void>)(
      { ...partyOf() },
      [{ op: 'remove', lineId: 'set_fries' }],
    );
    await settle();
    expect(elementOf(host.result.current, PartyEditForm)).not.toBeNull();
    expect(toastMock).toHaveBeenCalledWith({
      title: 'Kitchen plan not saved',
      description: 'The OTO App did not change the kitchen plan: French fries is a dish of the set menu.',
      variant: 'destructive',
    });
  });

  // --- The OTO App says "read the party again": the BEO moved since the form opened ------------
  const LINE_GONE =
    'The OTO App did not change the kitchen plan: A line of the kitchen plan was changed in the BEO since the till read it (m1). Read the party again and make the change once more.';
  /** The BEO as the OTO App holds it after another hand changed it there: Calamari gone. */
  const MOVED: PartyKitchenPlan = { ...KITCHEN, setMenu: KITCHEN.setMenu.filter((m) => m.lineId !== 'm1') };
  const planReads = () => getMock.mock.calls.filter((c) => String(c[0]).startsWith(`/parties/${PARTY}?branchId=${HKT_CENTRAL}`)).length;
  /** The party's reads answer the BEO as `beo.now` holds it; while `beo.hold`, they wait until released. */
  function beoReads(beo: { now: PartyKitchenPlan; hold: boolean; waiting: Array<() => void> }) {
    getMock.mockImplementation((async (path: string) => {
      if (path.startsWith(`/parties/${PARTY}/kitchen-plan/choices`)) return { status: 'ok', message: null, groups: [] };
      if (path.startsWith(`/parties/${PARTY}`)) {
        if (beo.hold) await new Promise<void>((resolve) => beo.waiting.push(resolve));
        return detailAnswer(beo.now);
      }
      return { member: null };
    }) as unknown as typeof api.get);
  }
  const saveOn = (form: El, changes: unknown[], patch: Partial<PartyBooking> = {}) =>
    (form.props.onSave as (p: unknown, c: unknown) => Promise<void>)({ ...partyOf(), ...patch }, changes);

  it('a refusal asking to read the party again reads it now; Cancel reads it again and Edit opens on the BEO as it is', async () => {
    const beo = { now: KITCHEN, hold: false, waiting: [] as Array<() => void> };
    beoReads(beo);
    const { host, onChanged } = page();
    const editForm = await openEdit(host);
    expect(editForm.props.kitchenPlan).toEqual(KITCHEN);
    beo.now = MOVED;
    putMock.mockRejectedValueOnce(new ApiError(409, 'OTOAPP_LINE_NOT_FOUND', LINE_GONE));
    const readsBefore = planReads();
    const changedBefore = onChanged.mock.calls.length;
    await saveOn(editForm, [{ op: 'set', lineId: 'm1', qty: 3 }]);
    await settle();
    // The form stays open; the party and its plan are read again at once.
    expect(elementOf(host.result.current, PartyEditForm)).not.toBeNull();
    expect(planReads()).toBeGreaterThan(readsBefore);
    expect(onChanged.mock.calls.length).toBeGreaterThan(changedBefore);
    expect(toastMock).toHaveBeenCalledWith({
      title: 'Kitchen plan not saved',
      // SCRUM-967 — the dish by its name from the till's own copy of the plan, and one thing to do.
      // It said the OTO App's sentence with the line's id (m1) and two instructions before.
      description: 'Calamari was changed in the BEO since this form opened. Close this form and open it again to see the latest plan.',
      variant: 'destructive',
    });
    const readsAtCancel = planReads();
    (elementOf(host.result.current, PartyEditForm)!.props.onCancel as () => void)();
    await settle();
    expect(elementOf(host.result.current, PartyEditForm)).toBeNull();
    expect(planReads()).toBeGreaterThan(readsAtCancel);
    const reopened = await openEdit(host);
    expect(reopened.props.kitchenPlan).toEqual(MOVED);
  });

  it('Edit pressed before that read has answered is asked again, and never opens on the plan the BEO moved past', async () => {
    const beo = { now: KITCHEN, hold: false, waiting: [] as Array<() => void> };
    beoReads(beo);
    const { host } = page();
    const editForm = await openEdit(host);
    beo.now = MOVED;
    beo.hold = true;
    putMock.mockRejectedValueOnce(
      new ApiError(
        409,
        'OTOAPP_CHOICE_ALREADY_MADE',
        'The OTO App did not change the kitchen plan: Fried rice was chosen in the BEO since the till read it. Read the party again and change the choice once more.',
      ),
    );
    await saveOn(editForm, [{ op: 'choose', choiceGroup: 'Fried rice', lineId: 'set_rice', option: 'Chicken' }]);
    await settle();
    (elementOf(host.result.current, PartyEditForm)!.props.onCancel as () => void)();
    await settle();
    toastMock.mockClear();
    (buttonIn(host.result.current, 'Edit party')!.props.onClick as () => void)();
    await settle();
    expect(elementOf(host.result.current, PartyEditForm)).toBeNull();
    expect(toastMock).toHaveBeenCalledWith({
      title: 'Reading the party again',
      description: 'The kitchen plan is being read from the BEO. Press Edit party again in a moment.',
    });
    beo.hold = false;
    for (const go of beo.waiting.splice(0)) go();
    await settle();
    const reopened = await openEdit(host);
    expect(reopened.props.kitchenPlan).toEqual(MOVED);
  });

  it('another refusal keeps the plan the form opened on and reads nothing again', async () => {
    const { host } = page();
    const editForm = await openEdit(host);
    putMock.mockRejectedValueOnce(new ApiError(409, 'OTOAPP_SET_MENU_LINE', 'The OTO App did not change the kitchen plan: French fries is a dish of the set menu.'));
    await saveOn(editForm, [{ op: 'remove', lineId: 'set_fries' }]);
    await settle();
    const reads = planReads();
    (elementOf(host.result.current, PartyEditForm)!.props.onCancel as () => void)();
    await settle();
    expect(planReads()).toBe(reads);
    expect((await openEdit(host)).props.kitchenPlan).toEqual(KITCHEN);
  });

  // --- The kitchen plan and the party's own fields in one Save -------------------------------
  const patchMock = vi.mocked(api.patch);
  const saved = (kitchen: PartyKitchenPlan) =>
    ({ ...detailAnswer(kitchen), kitchenEdit: { id: 'e1', replayed: false } }) as unknown as PartyKitchenEditAnswer;

  it('a Save of the kitchen plan alone still says what is kept in the OTO App', async () => {
    const { host } = page();
    const editForm = await openEdit(host);
    putMock.mockResolvedValueOnce(saved(KITCHEN));
    // The date of birth is kept in the OTO App: no field of the party is sent, only the kitchen plan.
    await saveOn(editForm, [{ op: 'set', lineId: 'm1', qty: 3 }], { kidDob: '2020-11-18' });
    await settle();
    expect(elementOf(host.result.current, PartyEditForm)).toBeNull();
    expect(toastMock).toHaveBeenCalledWith({
      title: 'Kitchen plan saved',
      description: 'The BEO in the OTO App now has the change. Date of birth is kept in the OTO App — change it there.',
    });
  });

  it('the kitchen plan and the fields together: the fields fail, and Save again sends the same kitchen edit and the fields again', async () => {
    patchMock.mockReset();
    const { host } = page();
    const editForm = await openEdit(host);
    putMock.mockResolvedValue(saved(KITCHEN));
    patchMock.mockRejectedValueOnce(new ApiError(503, 'OTOAPP_NOT_ANSWERED', 'The OTO App did not answer'));
    await saveOn(editForm, [{ op: 'set', lineId: 'm1', qty: 3 }], { title: 'ZZ TEST new title' });
    await settle();
    expect(putMock).toHaveBeenCalledTimes(1);
    expect(patchMock).toHaveBeenCalledTimes(1);
    expect(elementOf(host.result.current, PartyEditForm)).not.toBeNull();
    patchMock.mockResolvedValueOnce({ replayed: false, party: viewOf(), edit: { id: 'x', syncState: 'synced', syncError: null, ignored: [] } });
    await saveOn(elementOf(host.result.current, PartyEditForm)!, [{ op: 'set', lineId: 'm1', qty: 3 }], { title: 'ZZ TEST new title' });
    await settle();
    // The kitchen edit again under its first id and key: the OTO App writes it once.
    expect(putMock).toHaveBeenCalledTimes(2);
    const [first, second] = putMock.mock.calls;
    expect((second![1] as { editId: string }).editId).toBe((first![1] as { editId: string }).editId);
    expect(second![2]).toEqual(first![2]);
    expect(second![1]).toEqual(first![1]);
    // Then the party's fields again, under the same edit key.
    expect(patchMock).toHaveBeenCalledTimes(2);
    expect(patchMock.mock.calls[1]![1]).toMatchObject({ title: 'ZZ TEST new title' });
    expect(patchMock.mock.calls[1]![2]).toEqual(patchMock.mock.calls[0]![2]);
    expect(elementOf(host.result.current, PartyEditForm)).toBeNull();
  });

  it('the kitchen plan written and the fields refused: Cancel reads the plan again and Edit opens on the BEO as it is', async () => {
    patchMock.mockReset();
    const beo = { now: KITCHEN, hold: false, waiting: [] as Array<() => void> };
    beoReads(beo);
    const { host } = page();
    const editForm = await openEdit(host);
    const after: PartyKitchenPlan = { ...KITCHEN, setMenu: KITCHEN.setMenu.map((m) => (m.lineId === 'm1' ? { ...m, qty: 3 } : m)) };
    putMock.mockImplementationOnce((async () => {
      beo.now = after;
      return saved(after);
    }) as unknown as typeof api.put);
    patchMock.mockRejectedValueOnce(new ApiError(409, 'PARTY_EDIT_REFUSED', 'The party was not saved.'));
    await saveOn(editForm, [{ op: 'set', lineId: 'm1', qty: 3 }], { title: 'ZZ TEST new title' });
    await settle();
    expect(elementOf(host.result.current, PartyEditForm)).not.toBeNull();
    const reads = planReads();
    (elementOf(host.result.current, PartyEditForm)!.props.onCancel as () => void)();
    await settle();
    expect(elementOf(host.result.current, PartyEditForm)).toBeNull();
    expect(planReads()).toBeGreaterThan(reads);
    expect((await openEdit(host)).props.kitchenPlan).toEqual(after);
  });

  it('reception open the form read-only and the choices are not asked for', async () => {
    access.kitchen = false;
    const { host } = page();
    const editForm = await openEdit(host);
    expect(editForm.props).toMatchObject({ mayEditKitchen: false, kitchenChoices: null });
    expect(getMock.mock.calls.some((c) => String(c[0]).includes('/kitchen-plan/choices'))).toBe(false);
  });
});

describe('SCRUM-950 — Settle party names each extra it charges', () => {
  const QUOTE: PartySettleQuote = {
    partyDate: T,
    rateMode: 'weekday',
    packageName: 'Floresta Birthday',
    lines: [],
    packageSatang: 1_690_000,
    extraChildren: 0,
    extraChildrenSatang: 0,
    extraAdults: 0,
    extraAdultsSatang: 0,
    freeSocks: 10,
    paidSocks: 0,
    socksSatang: 0,
    addOnsSatang: 400_000 + 81_500,
    entertainmentSatang: 0,
    totalSatang: 1_690_000 + 481_500,
    creditSatang: 0,
    depositSatang: 300_000,
    balanceSatang: 1_690_000 + 481_500 - 300_000,
    walkUps: 0,
    walkUpsSatang: 0,
    extras: [
      { name: 'Calamari', productCode: 'CF-14', qty: 2, unitSatang: 12_000, totalSatang: 24_000, charged: true },
      { name: 'Hummus', productCode: 'CF-13', qty: 1, unitSatang: 27_500, totalSatang: 27_500, charged: true },
      { name: 'ZZ mango sticky rice', productCode: null, qty: 2, unitSatang: 9_000, totalSatang: 18_000, charged: true },
      { name: 'Mineral water', productCode: 'CF-65-6', qty: 2, unitSatang: 6_000, totalSatang: 12_000, charged: true },
      { name: 'ZZ fruit plate', productCode: null, qty: 1, unitSatang: null, totalSatang: 0, charged: false },
    ],
  };
  /** The form's figures, drawn: the summary element the modal hands over is drawn with its quote. */
  async function summaryOf(quote: PartySettleQuote) {
    const postMock = vi.mocked(api.post);
    postMock.mockReset();
    postMock.mockResolvedValue({ quote });
    const plan = {
      eventId: PARTY,
      partyDate: T,
      startTime: '13:00',
      endTime: '16:00',
      package: {
        templateId: 'f',
        name: 'Floresta Birthday',
        hours: 3,
        kidsIncluded: 10,
        adultsIncluded: 4,
        socksIncluded: -1,
        priceWeekdaySatang: 1_690_000,
        priceWeekendSatang: 2_090_000,
        extraChildWeekdaySatang: 130_000,
        extraChildWeekendSatang: 150_000,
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
      settlement: { depositSatang: 300_000, posSaleId: null },
    };
    const props = { open: true, onOpenChange: vi.fn(), party: partyOf(), plan, stationId: TILL, resumeSaleId: null, onSettled: vi.fn() };
    const host = renderHook((p: typeof props) => PartySettleModal(p as never), props);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await settle();
    for (const el of walk(host.result.current)) if (el.props.quote === quote) return flat(draw(el));
    return '';
  }

  it('each charged extra with its count, the price of one and its amount; one not charged says so; the add-ons row keeps the plan\'s own', async () => {
    const text = await summaryOf(QUOTE);
    for (const words of [
      'Calamari · 2 × ฿120 ฿240',
      'Hummus · 1 × ฿275 ฿275',
      'ZZ mango sticky rice · 2 × ฿90 ฿180',
      'Mineral water · 2 × ฿60 ฿120',
      'ZZ fruit plate Not charged',
      'Add-ons ฿4,000',
      'Total ฿21,715',
    ]) {
      expect(text).toContain(words);
    }
    expect(text).not.toContain('Add-ons ฿4,815');
  });

  it('an extra of a thousand baht or more is grouped like the form\'s other figures', async () => {
    const big = [
      { name: 'ZZ seafood platter', productCode: null, qty: 2, unitSatang: 65_000, totalSatang: 130_000, charged: true },
      { name: 'ZZ cake tower', productCode: null, qty: 1, unitSatang: 125_000, totalSatang: 125_000, charged: true },
    ];
    const addOnsSatang = QUOTE.addOnsSatang + 130_000 + 125_000;
    const text = await summaryOf({
      ...QUOTE,
      addOnsSatang,
      totalSatang: QUOTE.packageSatang + addOnsSatang,
      balanceSatang: QUOTE.packageSatang + addOnsSatang - QUOTE.depositSatang,
      extras: [...(QUOTE.extras ?? []), ...big],
    });
    for (const words of [
      'ZZ seafood platter · 2 × ฿650 ฿1,300',
      'ZZ cake tower · 1 × ฿1,250 ฿1,250',
      'Calamari · 2 × ฿120 ฿240',
      'Add-ons ฿4,000',
      'Total ฿24,265',
    ]) {
      expect(text).toContain(words);
    }
    expect(text).not.toContain('฿1300');
    expect(text).not.toContain('฿1250');
  });

  it('a quote from a platform before it keeps the one add-ons row', async () => {
    const { extras: _extras, ...before } = QUOTE;
    const text = await summaryOf(before);
    expect(text).toContain('Add-ons ฿4,815');
    expect(text).not.toContain('Calamari');
  });
});

describe('SCRUM-967 — the BEO moved under the form: the dish by its name, and one thing to do', () => {
  const ASK = 'Close this form and open it again to see the latest plan.';
  it('names a line the till’s copy of the plan knows by its dish, never by the BEO’s id', () => {
    expect(KITCHEN_READ_AGAIN_ASK).toBe(ASK);
    const said = kitchenReadAgainSaid({ code: 'OTOAPP_LINE_NOT_FOUND', message:
      'The OTO App did not change the kitchen plan: A line of the kitchen plan was changed in the BEO since the till read it (b2). Read the party again and make the change once more.' }, KITCHEN);
    expect(said).toBe(`Orange juice was changed in the BEO since this form opened. ${ASK}`);
    expect(said).not.toContain('(b2)');
    expect(said.match(/again/g)).toHaveLength(1);
  });

  it('a line it does not know is a line of the kitchen plan; still no id, still one instruction', () => {
    const said = kitchenReadAgainSaid({ code: 'OTOAPP_LINE_NOT_FOUND', message:
      'The OTO App did not change the kitchen plan: A line of the kitchen plan was changed in the BEO since the till read it (menu_1731450000000). Read the party again and make the change once more.' }, KITCHEN);
    expect(said).toBe(`A line of the kitchen plan was changed in the BEO since this form opened. ${ASK}`);
    expect(said).not.toContain('menu_');
  });

  it('a choice made in the BEO keeps the app’s own first sentence and the one instruction', () => {
    expect(kitchenReadAgainSaid({ code: 'OTOAPP_CHOICE_ALREADY_MADE', message:
      'The OTO App did not change the kitchen plan: Fried rice was chosen in the BEO since the till read it. Read the party again and change the choice once more.' }, KITCHEN))
      .toBe(`The OTO App did not change the kitchen plan: Fried rice was chosen in the BEO since the till read it. ${ASK}`);
  });
});
