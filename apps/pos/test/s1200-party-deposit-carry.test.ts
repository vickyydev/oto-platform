import * as React from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { PartySettleQuote } from '@oto/shared';

// The components' JSX reads React from scope, as the other party screen suites give it.
Object.assign(globalThis, { React });

// The windows' modules read the signed-in operator and the till on load; neither matters to these words.
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ operator: { id: 'acc-zz', name: 'ZZ TEST reception' }, locked: false, can: () => true }),
}));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: 'till-zz', name: 'Till 1' } }) }));
vi.mock('@/branch/BranchContext', () => ({ useBranch: () => ({ branch: { id: 'hkt-central', name: 'HKT Central' } }) }));
import { BIRTHDAY_DEPOSIT_CEILING_NOTE } from '@/components/parties/booking/BirthdayDepositStep';
import { partyDepositTabNote } from '@/components/parties/PartyDepositModal';
import { QuoteSummary } from '@/components/parties/PartySettleModal';
import { partyBillShown } from '@/lib/partySettlementBill';
import type { PartyBooking } from '@/types';

/**
 * SCRUM-1200 — A DEPOSIT IS A PAYMENT TOWARDS THE PARTY'S WHOLE BILL. Beyond
 * the package's total it is carried onto the party's tab as a payment when the
 * party is settled: the party page works "still to pay" out from the whole
 * deposit, the Settle party window says what is carried, and the deposit
 * windows say what a deposit above the package does.
 */

/** A party not settled, with ฿3,000 of guests' food on its tab. */
const party = (payments: { amount: number }[] = []) =>
  ({
    basePrice: 0,
    deposit: 0,
    lineItems: [],
    partyExtraCharges: [{ id: 'c1', kind: 'fnb', items: [], total: 3_000, chargedBy: 'ZZ TEST', chargedById: '', chargedAt: '2026-12-10T03:00:00.000Z' }],
    partyPayments: payments.map((p, i) => ({ id: `p${i}`, method: 'cash', takenBy: 'ZZ TEST', takenById: '', takenAt: '2026-12-10T03:00:00.000Z', ...p })),
    settlement: null,
  }) as unknown as PartyBooking;

const quote = (o: Partial<PartySettleQuote>): PartySettleQuote => ({
  partyDate: '2026-12-20',
  rateMode: 'weekday',
  packageName: 'ZZ TEST Floresta',
  lines: [],
  packageSatang: 1_690_000,
  extraChildren: 0,
  extraChildrenSatang: 0,
  extraAdults: 0,
  extraAdultsSatang: 0,
  freeSocks: 0,
  paidSocks: 0,
  socksSatang: 0,
  addOnsSatang: 0,
  entertainmentSatang: 0,
  totalSatang: 1_690_000,
  creditSatang: 0,
  depositSatang: 0,
  balanceSatang: 1_690_000,
  walkUps: 0,
  walkUpsSatang: 0,
  ...o,
});

interface El {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}
const isEl = (n: unknown): n is El => !!n && typeof n === 'object' && 'type' in n && 'props' in n;
const textOf = (node: unknown): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return ` ${textOf(node.props.children)} `;
  return '';
};
const flat = (tree: unknown) => textOf(tree).replace(/\s+/g, ' ');

describe('the party page reads still to pay from the whole deposit', () => {
  it('a deposit below the package: as before, the tab still owed beside it', () => {
    const bill = partyBillShown(party(), quote({ depositSatang: 500_000, balanceSatang: 1_190_000 }));
    expect(bill).toMatchObject({ total: 19_900, deposit: 5_000, outstanding: 14_900, settlementOwed: 11_900 });
  });

  it('a deposit above the package: the rest pays the tab, so only what is left is still to pay', () => {
    const bill = partyBillShown(
      party(),
      quote({ depositSatang: 1_690_000, depositCarriedSatang: 100_000, balanceSatang: 0 }),
    );
    expect(bill).toMatchObject({ total: 19_900, deposit: 17_900, outstanding: 2_000, settlementOwed: 0 });
  });
});

describe('the Settle party window says what is carried to the tab', () => {
  it('names the deposit carried, and the tab owed less it', () => {
    const text = flat(QuoteSummary({ quote: quote({ depositSatang: 1_690_000, depositCarriedSatang: 100_000, balanceSatang: 0 }), tabOwedSatang: 300_000 }));
    expect(text).toContain("Deposit carried to the party's tab ฿1,000");
    expect(text).toContain('Less the deposit carried to the tab −฿1,000');
    expect(text).toContain('Owed in all ฿2,000');
  });

  it('a deposit inside the package carries nothing and says nothing of it', () => {
    const text = flat(QuoteSummary({ quote: quote({ depositSatang: 500_000, balanceSatang: 1_190_000 }), tabOwedSatang: 300_000 }));
    expect(text).not.toContain('carried');
    expect(text).toContain('Owed in all ฿14,900');
  });
});

describe('the deposit windows say what a deposit above the package does', () => {
  it("the party page's window, with guests' orders on the tab", () => {
    expect(partyDepositTabNote(14_900, 3_000)).toBe(
      "Still to pay includes ฿3000 of guests' orders on the party's tab. A deposit above the package's ฿11900 is carried to the tab as a payment when the party is settled.",
    );
  });

  it("the booking's deposit step", () => {
    expect(BIRTHDAY_DEPOSIT_CEILING_NOTE).toContain('At most what the party owes today');
    expect(BIRTHDAY_DEPOSIT_CEILING_NOTE).toContain('carried to the tab when the party is settled');
  });
});
