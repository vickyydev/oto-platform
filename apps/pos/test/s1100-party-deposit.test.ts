import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EventView, PartyPaymentView, PartyWriteAnswer } from '@oto/shared';
import { api, ApiError, NetworkError } from '@/api/client';
import { toOtoEvent } from '@/api/events';
import {
  cardConfirmedByStaff,
  isPartyDepositTender,
  partyDepositPress,
  partyDepositTenderOrder,
  printPartyDepositSlipAgain,
  startPartyDepositTenderOnPlatform,
  takePartyDepositOnPlatform,
} from '@/api/parties';
import { computePartyOutstanding, partyPaymentsTotal } from '@/lib/party';
import type { PartyBooking } from '@/types';

/**
 * SCRUM-1100 (H1, D32 A) — "Take a deposit" on the POS party page, the till's
 * side: the request it sends (the amount, the tender, the deposit it showed,
 * under the ids of the press), what it makes of the answers, and the deposits
 * read back inside the party's deposit, never as tab payments (the bill
 * subtracts each once). The money rules themselves are the platform's
 * (`apps/api/test/party-counter-deposit.test.ts`).
 */

const HKT_CENTRAL = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e0e04';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';
const T = '2026-12-02';

vi.mock('@/api/catalogBridge', () => ({
  apiBranchIdForSlug: (slug: string) => (slug === 'hkt-central' ? HKT_CENTRAL : null),
}));
vi.mock('@/api/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/client')>();
  return { ...original, api: { ...original.api, get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() } };
});
vi.mock('@/lib/lane', () => ({ currentLane: () => 'platform' }));

const postMock = vi.mocked(api.post);
beforeEach(() => postMock.mockReset());

const deposit = (over: Partial<PartyPaymentView> = {}): PartyPaymentView => ({
  id: 'd1',
  amountSatang: 300_000,
  method: 'cash',
  kind: 'cash',
  takenBy: 'ZZ TEST Host',
  takenById: 'acc',
  takenAt: `${T}T05:00:00.000Z`,
  businessDate: T,
  attemptId: 'att-d1',
  writeBack: { editId: 'e-d1', syncState: 'synced', syncError: null },
  ...over,
});

const partyView = (): EventView => ({
  id: PARTY,
  branchId: HKT_CENTRAL,
  type: 'party',
  appEventType: 'birthday',
  status: 'upcoming',
  appStatus: 'upcoming',
  archived: false,
  title: 'ZZ TEST Mila turns 6',
  startDate: '2026-12-12',
  endDate: '2026-12-12',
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
    // ฿2,000 by link and ฿3,000 at the POS: the one deposit.
    depositSatang: 500_000,
    depositDate: T,
    walkUpCharges: [],
    charges: [],
    payments: [],
    deposits: [deposit()],
    lastEdited: null,
    editSync: null,
    bill: { baseSatang: 1_690_000, chargesSatang: 0, totalSatang: 1_690_000, depositSatang: 500_000, paidSatang: 0, outstandingSatang: 1_190_000 },
    settlement: null,
    additionalBills: [],
  },
  attendeeCount: null,
  roster: null,
});

const party = (): PartyBooking => toOtoEvent(partyView(), 'hkt-central') as unknown as PartyBooking;

describe('the party read back: a deposit taken at the POS is part of the deposit, never a tab payment', () => {
  it('maps the deposits beside the payments, and the bill subtracts the deposit once', () => {
    const p = party();
    expect(p.deposit).toBe(5_000);
    expect(p.partyPayments).toEqual([]);
    expect(p.partyDeposits).toEqual([expect.objectContaining({ id: 'd1', amount: 3_000, method: 'cash' })]);
    expect(partyPaymentsTotal(p)).toBe(0);
    expect(computePartyOutstanding(p)).toBe(11_900);
  });
});

describe('takePartyDepositOnPlatform — the press, as the till sends it', () => {
  const answer = (): PartyWriteAnswer => ({
    replayed: false,
    party: partyView(),
    deposit: deposit({ id: 'pay-1', amountSatang: 100_000 }),
    edit: { id: 'e-pay-1', syncState: 'synced', syncError: null, ignored: [] },
  });

  it('sends the amount in satang, the tender and the deposit shown, under the press ids, keyed for a retry', async () => {
    postMock.mockResolvedValueOnce(answer());
    const outcome = await takePartyDepositOnPlatform({
      party: party(),
      amount: 1_000,
      method: 'cash',
      shownDeposit: 5_000,
      stationId: TILL,
      ids: { id: 'pay-1', actionId: 'act-1' },
    });
    expect(outcome.ok).toBe(true);
    expect(postMock).toHaveBeenCalledTimes(1);
    const [url, body, options] = postMock.mock.calls[0]!;
    expect(url).toBe(`/parties/${PARTY}/deposits`);
    expect(body).toEqual({
      branchId: HKT_CENTRAL,
      stationId: TILL,
      paymentId: 'pay-1',
      actionId: 'act-1',
      amountSatang: 100_000,
      tender: { method: 'cash', kind: 'cash' },
      expectedDepositSatang: 500_000,
    });
    expect(options).toEqual({ idempotencyKey: 'party-deposit:pay-1', headers: { 'x-oto-action-id': 'act-1' } });
  });

  it('a bank transfer carries its reference; a blank one is not sent', async () => {
    postMock.mockResolvedValue(answer());
    await takePartyDepositOnPlatform({
      party: party(), amount: 1_000, method: 'bank_transfer', shownDeposit: 5_000, reference: '  ZZ REF 7 ', stationId: TILL, ids: { id: 'pay-2', actionId: 'act-2' },
    });
    await takePartyDepositOnPlatform({
      party: party(), amount: 1_000, method: 'bank_transfer', shownDeposit: 5_000, reference: '   ', stationId: TILL, ids: { id: 'pay-3', actionId: 'act-3' },
    });
    expect((postMock.mock.calls[0]![1] as { tender: unknown }).tender).toEqual({ method: 'bank_transfer', kind: 'other', reference: 'ZZ REF 7' });
    expect((postMock.mock.calls[1]![1] as { tender: unknown }).tender).toEqual({ method: 'bank_transfer', kind: 'other' });
  });

  it('SCRUM-1238 — a card confirmed by staff carries the reference from its payment receipt, trimmed, as the approval code; no TID', async () => {
    postMock.mockResolvedValue(answer());
    await takePartyDepositOnPlatform({
      party: party(), amount: 1_000, method: 'card', shownDeposit: 5_000, slip: cardConfirmedByStaff(' ZZ 1238 '), stationId: TILL, ids: { id: 'pay-4', actionId: 'act-4' },
    });
    expect((postMock.mock.calls.at(-1)![1] as { tender: unknown }).tender).toEqual({ method: 'card', kind: 'card', staffConfirmed: true, approvalCode: 'ZZ 1238' });
  });

  it('a refusal in words is final; nothing answered may be pressed again', async () => {
    postMock.mockRejectedValueOnce(new ApiError(409, 'PARTY_DEPOSIT_TOO_MUCH', 'A deposit of ฿20,000 is more than the ฿11,900 still to pay on this party. Nothing was taken.'));
    const refused = await takePartyDepositOnPlatform({
      party: party(), amount: 20_000, method: 'cash', shownDeposit: 5_000, stationId: TILL, ids: { id: 'pay-4', actionId: 'act-4' },
    });
    expect(refused).toEqual({ ok: false, retryable: false, message: expect.stringContaining('Nothing was taken') });
    postMock.mockRejectedValueOnce(new NetworkError('offline'));
    const lost = await takePartyDepositOnPlatform({
      party: party(), amount: 1_000, method: 'cash', shownDeposit: 5_000, stationId: TILL, ids: { id: 'pay-5', actionId: 'act-5' },
    });
    expect(lost).toMatchObject({ ok: false, retryable: true });
  });

  it('a party not linked to the platform sends nothing', async () => {
    const outcome = await takePartyDepositOnPlatform({
      party: { ...party(), branchId: 'elsewhere' }, amount: 1_000, method: 'cash', shownDeposit: 5_000, stationId: TILL, ids: { id: 'pay-6', actionId: 'act-6' },
    });
    expect(outcome.ok).toBe(false);
    expect(postMock).not.toHaveBeenCalled();
  });
});

describe('the press and the tenders', () => {
  it('one press is its amount, tender, deposit shown and reference; another of them is another press', () => {
    const one = partyDepositPress(1_000, 'cash', 5_000);
    expect(partyDepositPress(1_000, 'cash', 5_000, '')).toBe(one);
    expect(partyDepositPress(1_000, 'cash', 5_100)).not.toBe(one);
    expect(partyDepositPress(1_000, 'bank_transfer', 5_000, 'ZZ REF')).not.toBe(partyDepositPress(1_000, 'bank_transfer', 5_000));
    // SCRUM-1224: a card confirmed by staff is one press; the same confirmation again is the same press.
    // SCRUM-1238: its receipt's reference is part of the press, as the slip was.
    expect(partyDepositPress(1_000, 'card', 5_000, '', cardConfirmedByStaff('ZZ1'))).toBe(
      partyDepositPress(1_000, 'card', 5_000, '', cardConfirmedByStaff(' ZZ1 ')),
    );
    expect(partyDepositPress(1_000, 'card', 5_000, '', cardConfirmedByStaff('ZZ1'))).not.toBe(partyDepositPress(1_000, 'card', 5_000, '', cardConfirmedByStaff('ZZ2')));
    expect(partyDepositPress(1_000, 'card', 5_000, '', cardConfirmedByStaff('ZZ1'))).not.toBe(partyDepositPress(1_000, 'card', 5_000));
  });

  it('a deposit is taken by QR through the gateway, in cash, an "Other" tender (bank transfer) or a card with its slip (SCRUM-1200)', () => {
    expect(['cash', 'other', 'card', 'qr', 'wallet'].filter(isPartyDepositTender)).toEqual(['cash', 'other', 'card', 'qr']);
  });

  it('SCRUM-1200: QR is first in the deposit window, the rest as configured', () => {
    const methods = [
      { id: 'cash', kind: 'cash' },
      { id: 'card', kind: 'card' },
      { id: 'zz_bank_transfer', kind: 'other' },
      { id: 'promptpay', kind: 'qr' },
      { id: 'zz_wallet', kind: 'wallet' },
    ];
    expect(partyDepositTenderOrder(methods).map((m) => m.id)).toEqual(['promptpay', 'cash', 'card', 'zz_bank_transfer']);
  });
});

describe('SCRUM-1200 — startPartyDepositTenderOnPlatform: a QR deposit, as the till opens it', () => {
  const qrAnswer = {
    route: 'gateway' as const,
    attempt: null,
    replayed: false,
    outstandingSatang: 1_190_000,
    qrPayload: 'ZZ-QR',
    qrImageUrl: null,
    expiresAt: null,
    expiryTimerMs: 120_000,
  };

  it('opens the QR on /deposits/tender with the amount and the deposit shown, keyed for a retry, and records nothing itself', async () => {
    postMock.mockResolvedValueOnce(qrAnswer);
    const outcome = await startPartyDepositTenderOnPlatform({
      party: party(),
      amount: 1_000,
      method: 'promptpay',
      shownDeposit: 5_000,
      stationId: TILL,
      ids: { id: 'qr-1', actionId: 'act-q1' },
    });
    expect(outcome).toEqual({ ok: true, answer: qrAnswer });
    expect(postMock).toHaveBeenCalledTimes(1);
    const [url, body, options] = postMock.mock.calls[0]!;
    expect(url).toBe(`/parties/${PARTY}/deposits/tender`);
    expect(body).toEqual({
      branchId: HKT_CENTRAL,
      stationId: TILL,
      paymentId: 'qr-1',
      actionId: 'act-q1',
      amountSatang: 100_000,
      tender: { method: 'promptpay', kind: 'qr' },
      expectedDepositSatang: 500_000,
    });
    expect(options).toEqual({ idempotencyKey: 'party-deposit-tender:qr-1', headers: { 'x-oto-action-id': 'act-q1' } });
  });

  it('a device that is not a till on the platform shows no QR and sends nothing', async () => {
    const outcome = await startPartyDepositTenderOnPlatform({
      party: party(), amount: 1_000, method: 'promptpay', shownDeposit: 5_000, stationId: null, ids: { id: 'qr-2', actionId: 'act-q2' },
    });
    expect(outcome.ok).toBe(false);
    expect(postMock).not.toHaveBeenCalled();
  });

  it('a refusal keeps its code and details, so a waiting QR deposit comes back to the window', async () => {
    postMock.mockRejectedValueOnce(
      new ApiError(409, 'PAYMENT_IN_FLIGHT', 'A QR deposit on this party is still waiting for an answer.', {
        waiting: [{ attemptId: 'att-q', paymentId: 'qr-0', stationId: TILL, status: 'awaiting_staff_confirmation' }],
      }),
    );
    const outcome = await startPartyDepositTenderOnPlatform({
      party: party(), amount: 1_000, method: 'promptpay', shownDeposit: 5_000, stationId: TILL, ids: { id: 'qr-3', actionId: 'act-q3' },
    });
    expect(outcome).toMatchObject({ ok: false, code: 'PAYMENT_IN_FLIGHT', details: { waiting: [{ paymentId: 'qr-0' }] } });
  });
});

describe('SCRUM-1200 — the deposit slip, "Print again" on the line of a deposit', () => {
  it('posts the branch and this till, keyed by the press, and reads what printed', async () => {
    postMock.mockResolvedValueOnce({ replayed: false, printed: true, printJobId: 'job-1', note: null });
    const outcome = await printPartyDepositSlipAgain({ party: party(), depositId: 'd1', stationId: TILL, actionId: 'act-slip' });
    expect(outcome).toEqual({ ok: true, printed: true, note: null });
    expect(postMock).toHaveBeenCalledWith(
      `/parties/${PARTY}/deposits/d1/slip`,
      { branchId: HKT_CENTRAL, stationId: TILL, actionId: 'act-slip' },
      { idempotencyKey: 'party-deposit-slip:act-slip', headers: { 'x-oto-action-id': 'act-slip' } },
    );
  });

  it('a till with no receipt printer says so; no answer may be pressed again; a party not linked sends nothing', async () => {
    postMock.mockResolvedValueOnce({ replayed: false, printed: false, printJobId: null, note: 'No deposit slip was printed: this till has no receipt printer.' });
    expect(await printPartyDepositSlipAgain({ party: party(), depositId: 'd1', stationId: TILL, actionId: 'a1' })).toEqual({
      ok: true,
      printed: false,
      note: 'No deposit slip was printed: this till has no receipt printer.',
    });
    postMock.mockRejectedValueOnce(new NetworkError('offline'));
    expect(await printPartyDepositSlipAgain({ party: party(), depositId: 'd1', stationId: TILL, actionId: 'a2' })).toMatchObject({
      ok: false,
      retryable: true,
    });
    postMock.mockClear();
    expect((await printPartyDepositSlipAgain({ party: { ...party(), branchId: 'elsewhere' }, depositId: 'd1', stationId: TILL, actionId: 'a3' })).ok).toBe(false);
    expect(postMock).not.toHaveBeenCalled();
  });
});
