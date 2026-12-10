import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PARTY_MONEY_READ_ONLY, type EventView } from '@oto/shared';
import { toOtoEvent } from '@/api/events';
import { partyEditOf } from '@/api/parties';
import { PartyEditForm, type PartyEditPatch } from '@/components/parties/PartyEditForm';
import { Field } from '@/components/parties/partyEditParts';
import { DateField } from '@/components/shared/DateField';
import type { PartyBooking } from '@/types';
import { renderHook } from './support/hooks';

/**
 * SCRUM-1100 (H2, D34 A) — EDIT PARTY CLOSES THE BACK DOOR, the till's side.
 *
 * A manager or an admin (`pos:party:deposit_update`) changes the party's base
 * price, its deposit and the deposit's date on the Edit form; anyone else sees
 * the three read-only, told a manager changes them, and Save never sends them,
 * whatever was typed. The platform refuses them from anyone else too
 * (`apps/api/test/s1100-party-money-controls.test.ts`).
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1100';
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
vi.mock('@/lib/lane', () => ({ currentLane: () => 'platform', viaLane: (onPlatform: () => unknown) => onPlatform() }));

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
    expectedAdults: 4,
    entryPrice: null,
    party: {
      childName: 'ZZ TEST Mila',
      kidTurningAge: 6,
      bookingName: null,
      parentName: 'ZZ TEST Family',
      parentPhone: null,
      activities: null,
      decoration: null,
      totalValueSatang: 1_690_000,
      depositSatang: 300_000,
      depositDate: '2026-12-01',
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
function buttonIn(tree: unknown, words: string): El | null {
  for (const el of walk(tree)) {
    if (typeof el.props.onClick !== 'function') continue;
    if (textOf(el.props.children).replace(/\s+/g, ' ').trim() === words) return el;
  }
  return null;
}
/** The input inside the form's field with this label. */
function inputOf(tree: unknown, label: string): El {
  for (const el of walk(tree)) {
    if (el.type !== Field || el.props.label !== label) continue;
    const input = [...walk(el.props.children)].find((child) => 'value' in child.props);
    if (input) return input;
  }
  throw new Error(`no field ${label}`);
}

function form(mayEditMoney: boolean) {
  const onSave = vi.fn<(patch: PartyEditPatch, changes: unknown[]) => void>();
  const props = { party: partyOf(), onSave, onCancel: vi.fn(), kitchenPlan: null, mayEditKitchen: false, kitchenChoices: null, mayEditMoney };
  return { onSave, host: renderHook((p: typeof props) => PartyEditForm(p), props) };
}

const MONEY = ['Base price (฿)', 'Deposit paid (฿)', 'Deposit date'] as const;
// SCRUM-1219 — the deposit date is the till's own date field, which hands over the `yyyy-mm-dd` itself.
const type = (host: ReturnType<typeof form>['host'], label: string, value: string) => {
  const input = inputOf(host.result.current, label);
  if (input.type === DateField) (input.props.onChange as (next: string) => void)(value);
  else (input.props.onChange as (e: { target: { value: string } }) => void)({ target: { value } });
};
const save = (host: ReturnType<typeof form>['host']) => (buttonIn(host.result.current, 'Save changes')!.props.onClick as () => void)();

// =============================================================================

describe('the Edit form, for reception', () => {
  it('shows the base price, the deposit and its date read-only, and says a manager changes them', () => {
    const { host } = form(false);
    for (const label of MONEY) {
      expect(inputOf(host.result.current, label).props, label).toMatchObject({ readOnly: true, disabled: true });
    }
    expect(inputOf(host.result.current, 'Base price (฿)').props.value).toBe(16_900);
    expect(inputOf(host.result.current, 'Deposit paid (฿)').props.value).toBe(3_000);
    expect(textOf(host.result.current)).toContain(PARTY_MONEY_READ_ONLY);
    // Every other field stays editable.
    expect(inputOf(host.result.current, 'Party title').props.readOnly).toBeUndefined();
  });

  it('whatever is typed into them, Save sends neither of the three, and the patch names none', () => {
    const { host, onSave } = form(false);
    type(host, 'Deposit paid (฿)', '9000');
    type(host, 'Base price (฿)', '1');
    type(host, 'Deposit date', '2026-12-05');
    type(host, 'Party title', 'ZZ TEST Mila (room 2)');
    save(host);
    const patch = onSave.mock.calls[0]![0];
    expect([patch.basePrice, patch.deposit, patch.depositDate]).toEqual([16_900, 3_000, '2026-12-01']);
    expect(partyEditOf(partyOf(), patch).fields).toEqual({ title: 'ZZ TEST Mila (room 2)' });
  });
});

describe('the Edit form on a Custom Party (SCRUM-1200, D3.3)', () => {
  const custom = (customParty: boolean) => {
    const onSave = vi.fn<(patch: PartyEditPatch, changes: unknown[]) => void>();
    const props = { party: partyOf(), onSave, onCancel: vi.fn(), kitchenPlan: null, mayEditKitchen: false, kitchenChoices: null, mayEditMoney: true, customParty };
    return { onSave, host: renderHook((p: typeof props) => PartyEditForm(p), props) };
  };

  it('shows the kids and adults read-only and says where they change; Save sends neither', () => {
    const { host, onSave } = custom(true);
    for (const label of ['Expected kids', 'Expected adults']) {
      expect(inputOf(host.result.current, label).props, label).toMatchObject({ readOnly: true, disabled: true });
    }
    expect(textOf(host.result.current)).toContain('Change them in Change lines');
    type(host as never, 'Expected kids', '30');
    type(host as never, 'Expected adults', '2');
    type(host as never, 'Party title', 'ZZ TEST Mila (room 2)');
    save(host as never);
    expect(partyEditOf(partyOf(), onSave.mock.calls[0]![0]).fields).toEqual({ title: 'ZZ TEST Mila (room 2)' });
  });

  it('shows the package as Custom Party, no base price and no Add line item, and points to Change lines (walk 2, X5)', () => {
    const { host, onSave } = custom(true);
    expect(inputOf(host.result.current, 'Package name').props).toMatchObject({ value: 'Custom Party', readOnly: true, disabled: true });
    expect(() => inputOf(host.result.current, 'Base price (฿)')).toThrow(/no field/);
    expect(buttonIn(host.result.current, 'Add line item')).toBeNull();
    expect(textOf(host.result.current).replace(/\s+/g, ' ')).toContain('lines and their prices change in Change lines on the party page.');
    // The deposit stays where it was.
    expect(inputOf(host.result.current, 'Deposit paid (฿)').props.value).toBe(3_000);
    save(host as never);
    expect(partyEditOf(partyOf(), onSave.mock.calls[0]![0]).fields).toEqual({});
  });

  it('Edit opened before the plan said Custom Party: what was typed in the fields it then hides is never sent', () => {
    const { host, onSave } = custom(false);
    type(host as never, 'Base price (฿)', '1');
    type(host as never, 'Package name', 'ZZ TEST typed');
    (buttonIn(host.result.current, 'Add line item')!.props.onClick as () => void)();
    type(host as never, 'Party title', 'ZZ TEST Mila (room 2)');
    // The plan's read lands: the form is a Custom Party's, with no base price, package name or line items to edit.
    host.rerender({ party: partyOf(), onSave, onCancel: vi.fn(), kitchenPlan: null, mayEditKitchen: false, kitchenChoices: null, mayEditMoney: true, customParty: true });
    expect(buttonIn(host.result.current, 'Add line item')).toBeNull();
    save(host as never);
    expect(partyEditOf(partyOf(), onSave.mock.calls[0]![0]).fields).toEqual({ title: 'ZZ TEST Mila (room 2)' });
  });

  it('a fixed package booked at the till shows its name read-only from the plan; its base price stays as it was', () => {
    const onSave = vi.fn<(patch: PartyEditPatch, changes: unknown[]) => void>();
    const props = { party: { ...partyOf(), packageName: undefined }, onSave, onCancel: vi.fn(), kitchenPlan: null, mayEditKitchen: false, kitchenChoices: null, mayEditMoney: false, planPackageName: 'ZZ TEST After School 10 kids' };
    const host = renderHook((p: typeof props) => PartyEditForm(p), props);
    expect(inputOf(host.result.current, 'Package name').props).toMatchObject({ value: 'ZZ TEST After School 10 kids', readOnly: true, disabled: true });
    expect(inputOf(host.result.current, 'Base price (฿)').props).toMatchObject({ readOnly: true, disabled: true });
    expect(buttonIn(host.result.current, 'Add line item')).not.toBeNull();
  });

  it('a fixed party keeps its counts editable, as before', () => {
    const { host, onSave } = custom(false);
    expect(inputOf(host.result.current, 'Expected kids').props.readOnly).toBe(false);
    expect(textOf(host.result.current)).not.toContain('Change them in Change lines');
    type(host as never, 'Expected kids', '30');
    save(host as never);
    expect(partyEditOf(partyOf(), onSave.mock.calls[0]![0]).fields).toMatchObject({ expectedKids: 30 });
  });
});

describe('the Edit form, for a manager or an admin', () => {
  it('the three are editable, with no read-only line', () => {
    const { host } = form(true);
    for (const label of MONEY) {
      expect(inputOf(host.result.current, label).props.readOnly, label).toBe(false);
    }
    expect(textOf(host.result.current)).not.toContain(PARTY_MONEY_READ_ONLY);
  });

  it('a changed deposit, its date and the base price are what Save sends, in the platform words', () => {
    const { host, onSave } = form(true);
    type(host, 'Deposit paid (฿)', '4000');
    type(host, 'Deposit date', '2026-12-05');
    type(host, 'Base price (฿)', '18000');
    save(host);
    expect(partyEditOf(partyOf(), onSave.mock.calls[0]![0]).fields).toEqual({
      basePriceSatang: 1_800_000,
      depositSatang: 400_000,
      depositDate: '2026-12-05',
    });
  });
});
