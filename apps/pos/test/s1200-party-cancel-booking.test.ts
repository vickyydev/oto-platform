import * as React from 'react';
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventView, PartyCancellationView } from '@oto/shared';
import { api, ApiError } from '@/api/client';
import { toOtoEvent } from '@/api/events';
import { cancelPartyOnPlatform } from '@/api/parties';
import { readFileSync } from 'node:fs';
import {
  PARTY_CANCEL_ASK_MANAGER,
  PartyCancelBookingDialog,
  PartyCancellationCard,
  partyCancelApprovalLabel,
  partyCancelWindowOf,
} from '@/components/parties/PartyCancelBooking';
import type { PartyBooking } from '@/types';

/**
 * SCRUM-1200 — "CANCEL BOOKING" ON THE TILL'S PARTY PAGE. Amounts read as the
 * party page writes them (`satangText`: "฿1500").
 *
 *   - the window says in plain words what will happen: how much goes back and
 *     how (newest deposit first), how much the park keeps;
 *   - staff without the permission a refund takes choose the amount they
 *     propose and ask a manager from the till (the approval request), or a
 *     manager signs in; the request carries the party and the amounts and the
 *     cancel press carries the approval;
 *   - the press sends the reason, the amount in satang and the deposit shown,
 *     under one cancellation id kept for a retry;
 *   - the page shows Cancelled, what went back, what was kept, who decided.
 */

Object.assign(globalThis, { React });

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1210';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';

vi.mock('@/api/catalogBridge', () => ({
  apiBranchIdForSlug: (slug: string) => (slug === 'hkt-central' ? HKT_CENTRAL : null),
}));
vi.mock('@/api/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/client')>();
  return { ...original, api: { ...original.api, get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() } };
});
vi.mock('@/lib/payments', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/payments')>();
  const kinds: Record<string, 'cash' | 'qr' | 'card' | 'other'> = { cash: 'cash', promptpay: 'qr', card: 'card', zz_bank_transfer: 'other' };
  const labels: Record<string, string> = { cash: 'Cash', promptpay: 'QR', card: 'Card', zz_bank_transfer: 'Bank transfer' };
  return {
    ...original,
    paymentMethodKind: (token: string) => kinds[token] ?? 'other',
    paymentMethodLabel: (token: string) => labels[token] ?? token,
  };
});
vi.mock('@/components/ui/dialog', () => {
  const pass = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return {
    Dialog: ({ children, open }: { children?: ReactNode; open?: boolean }) => (open ? createElement('div', null, children) : null),
    DialogContent: pass,
    DialogHeader: pass,
    DialogTitle: pass,
    DialogDescription: pass,
    DialogFooter: pass,
  };
});

const party = (over: Partial<PartyBooking> = {}): PartyBooking =>
  ({
    id: PARTY,
    branchId: 'hkt-central',
    title: "ZZ TEST Mila's birthday",
    status: 'upcoming',
    deposit: 4_500,
    partyDeposits: [
      { id: 'd1', amount: 3_000, method: 'cash', takenBy: 'ZZ TEST', takenById: 'a', takenAt: '2026-12-01T03:00:00.000Z' },
      { id: 'd2', amount: 1_000, method: 'zz_bank_transfer', takenBy: 'ZZ TEST', takenById: 'a', takenAt: '2026-12-05T03:00:00.000Z' },
    ],
    partyPayments: [],
    partyExtraCharges: [],
    ...over,
  }) as unknown as PartyBooking;

beforeEach(() => vi.mocked(api.post).mockReset());

describe('SCRUM-1200 — what the Cancel booking window says', () => {
  it('names how much goes back and how, newest deposit first, and what the park keeps', () => {
    const shown = partyCancelWindowOf(party(), '2500');
    expect(shown.depositSatang).toBe(400_000);
    expect(shown.handBackValid).toBe(true);
    expect(shown.back).toEqual([
      '฿1000 goes back by Bank transfer, handed back by hand where it was paid',
      '฿1500 goes back by cash, from this till’s drawer',
    ]);
    expect(shown.kept).toBe('฿1500 is kept by the park');
    // ฿500 of the one deposit was paid by link or entered in the OTO App.
    expect(shown.elsewhereSatang).toBe(50_000);
  });

  it('refuses an amount over the deposit taken at the till, or not whole baht', () => {
    expect(partyCancelWindowOf(party(), '4001').handBackValid).toBe(false);
    expect(partyCancelWindowOf(party(), '0').handBackValid).toBe(true);
    expect(partyCancelWindowOf(party(), '0').kept).toBe('฿4000 is kept by the park');
  });

  it('staff without the permission propose the amount and ask a manager from the till, or a manager signs in', () => {
    const markup = renderToStaticMarkup(
      createElement(PartyCancelBookingDialog, {
        open: true,
        party: party(),
        mayDecide: false,
        blocker: null,
        busy: false,
        error: null,
        onConfirm: () => undefined,
        onAskManager: () => undefined,
        onClose: () => undefined,
      }),
    );
    expect(markup).toContain(PARTY_CANCEL_ASK_MANAGER);
    expect(PARTY_CANCEL_ASK_MANAGER).toContain('Or ask a manager to sign in at this till.');
    expect(markup).toContain('Hand back, as proposed to the manager (of ฿4000 deposit taken at the till)');
    expect(markup).toContain('data-testid="party-cancel-ask-manager-send"');
    expect(markup).toContain('Ask a manager');
  });

  it('the manager reads the party and the amounts in the bell and popup', () => {
    expect(partyCancelApprovalLabel(party(), { handBack: 2_500, shownDeposit: 4_000 })).toBe(
      "Cancel ZZ TEST Mila's birthday: hand back ฿2500 of the ฿4000 deposit, the park keeps ฿1500",
    );
  });

  it('the party page sends the approval request with the party and the amounts, and cancels with the approval', () => {
    const page = readFileSync(new URL('../src/components/parties/PartyDetail.tsx', import.meta.url), 'utf8');
    expect(page).toContain('requestType="party_cancel_deposit"');
    expect(page).toContain("subject={{ type: 'party', id: party.id, label: partyCancelApprovalLabel(party, cancelAsk) }}");
    expect(page).toContain('handBackSatang: Math.round((cancelAsk.handBack ?? 0) * 100)');
    expect(page).toContain('void confirmCancelBooking(press, requestId);');
  });

  it('a manager sees the hand back field; a party with no deposit asks only for the reason', () => {
    const manager = renderToStaticMarkup(
      createElement(PartyCancelBookingDialog, {
        open: true, party: party(), mayDecide: true, blocker: null, busy: false, error: null,
        onConfirm: () => undefined, onAskManager: () => undefined, onClose: () => undefined,
      }),
    );
    expect(manager).toContain('id="party-cancel-hand-back"');
    expect(manager).not.toContain('party-cancel-ask-manager-send');
    expect(manager).toContain('Hand back (of ฿4000 deposit taken at the till)');
    const none = renderToStaticMarkup(
      createElement(PartyCancelBookingDialog, {
        open: true, party: party({ partyDeposits: [], deposit: 0 }), mayDecide: false, blocker: null, busy: false, error: null,
        onConfirm: () => undefined, onAskManager: () => undefined, onClose: () => undefined,
      }),
    );
    expect(none).not.toContain(PARTY_CANCEL_ASK_MANAGER);
    expect(none).not.toContain('party-cancel-hand-back');
    expect(none).toContain('A reason is required.');
  });
});

describe('SCRUM-1200 — the press and what the page shows after it', () => {
  const cancellation: PartyCancellationView = {
    id: '0190a0a0-0000-7000-8000-0000000ca001',
    reason: 'ZZ TEST moved abroad',
    businessDate: '2026-12-10',
    cancelledAt: '2026-12-10T05:00:00.000Z',
    cancelledBy: 'ZZ TEST reception',
    decidedBy: 'ZZ TEST manager',
    depositSatang: 400_000,
    handedBackSatang: 250_000,
    keptSatang: 150_000,
    slices: [
      { attemptId: 'a2', method: 'other', methodCode: 'zz_bank_transfer', route: 'manual', amountSatang: 100_000, status: 'done', fallback: null, detail: null },
      { attemptId: 'a1', method: 'cash', methodCode: 'cash', route: 'cash', amountSatang: 150_000, status: 'done', fallback: null, detail: null },
    ],
  };

  it('sends the reason, the amount in satang and the deposit shown, under one cancellation id', async () => {
    const view = { id: PARTY, branchId: HKT_CENTRAL, type: 'party', title: "ZZ TEST Mila's birthday", status: 'cancelled' } as unknown as EventView;
    vi.mocked(api.post).mockResolvedValueOnce({ replayed: false, party: view, cancellation, receiptNotes: [] });
    const outcome = await cancelPartyOnPlatform({
      party: party(),
      reason: ' ZZ TEST moved abroad ',
      handBack: 2_500,
      shownDeposit: 4_000,
      stationId: TILL,
      ids: { id: cancellation.id, actionId: 'act-1' },
    });
    expect(outcome.ok).toBe(true);
    const [url, body, opts] = vi.mocked(api.post).mock.calls[0]!;
    expect(url).toBe(`/parties/${PARTY}/cancel`);
    expect(body).toEqual({
      branchId: HKT_CENTRAL,
      stationId: TILL,
      cancellationId: cancellation.id,
      actionId: 'act-1',
      reason: 'ZZ TEST moved abroad',
      handBackSatang: 250_000,
      expectedDepositSatang: 400_000,
    });
    expect(opts).toMatchObject({ idempotencyKey: `party-cancel:${cancellation.id}`, headers: { 'x-oto-action-id': 'act-1' } });
  });

  it('with a manager’s approval from the OTO App, the press carries the approval id', async () => {
    const view = { id: PARTY, branchId: HKT_CENTRAL, type: 'party', title: "ZZ TEST Mila's birthday", status: 'cancelled' } as unknown as EventView;
    vi.mocked(api.post).mockResolvedValueOnce({ replayed: false, party: view, cancellation, receiptNotes: [] });
    const approval = '0190a0a0-0000-7000-8000-0000000ab001';
    const outcome = await cancelPartyOnPlatform({
      party: party(), reason: 'ZZ TEST moved abroad', handBack: 2_500, shownDeposit: 4_000, stationId: TILL,
      ids: { id: cancellation.id, actionId: 'act-2' }, approvalRequestId: approval,
    });
    expect(outcome.ok).toBe(true);
    expect(vi.mocked(api.post).mock.calls[0]![1]).toMatchObject({ handBackSatang: 250_000, approvalRequestId: approval });
  });

  it('a refusal comes back in the platform’s words; nothing answered may be pressed again', async () => {
    vi.mocked(api.post).mockRejectedValueOnce(new ApiError(403, 'PARTY_CANCEL_NEEDS_MANAGER', 'Ask a manager to sign in at this till.'));
    const refused = await cancelPartyOnPlatform({
      party: party(), reason: 'x', handBack: 0, shownDeposit: 4_000, stationId: TILL, ids: { id: 'c', actionId: 'a' },
    });
    expect(refused).toMatchObject({ ok: false, retryable: false });
  });

  it('the party read carries the cancellation onto the page', () => {
    const view = {
      id: PARTY, branchId: HKT_CENTRAL, type: 'party', title: 'x', status: 'cancelled', startDate: '2026-12-20', endDate: '2026-12-20',
      startTime: '13:00', endTime: '16:00', attendees: [],
      party: { childName: null, kidTurningAge: null, parentName: null, totalValueSatang: 0, depositSatang: 400_000, depositDate: null, walkUpCharges: [], cancellation },
    } as unknown as EventView;
    const mapped = toOtoEvent(view, 'hkt-central') as unknown as PartyBooking;
    expect(mapped.partyCancellation).toEqual(cancellation);
  });

  it('the page says Cancelled, what went back and how, what was kept, and who decided', () => {
    const markup = renderToStaticMarkup(createElement(PartyCancellationCard, { cancellation, when: () => '10 Dec 12:00' }));
    expect(markup).toContain('Cancelled · 10 Dec 12:00 · by ZZ TEST reception');
    expect(markup).toContain('Reason: ZZ TEST moved abroad');
    expect(markup).toContain('฿1000 Bank transfer, handed back by hand where it was paid; ฿1500 Cash, from the drawer');
    expect(markup).toContain('Kept by the park <span class="font-semibold tabular-nums">฿1500</span>, kept on cancellation as the deposit paid');
    expect(markup).toContain('Decided by ZZ TEST manager');
  });
});
