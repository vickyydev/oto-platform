import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiSale, settle } from './support/fixtures';
import { renderHook } from './support/hooks';
import { salesApi } from '@/api/sales';
import type { ApiSaleDetail, FoundDropOffCharge } from '@/api/history';
import { useLeftBehindSales } from '@/lib/leftBehindSale';
import { FOUND_CHARGE_UNREADABLE, foundDropOffPayment } from '@/lib/supervisionAddition';

/**
 * SCRUM-1204 — A FOUND ADD DROP-OFF CHARGE CAN BE PAID, NOT ONLY CANCELLED.
 *
 * A reload in the middle of paying an Add Drop-Off fee leaves its charge
 * unpaid at the till. The till finds it again and offers two actions, Pay it
 * and Cancel it. Pay it opens the add's own payment window on the SAME charge
 * with its own ids (never a second sale or charge), for the same child and
 * visit, with every tender the fee offers; the window's payment step counts
 * what is already recorded on the charge and asks only for the rest, and the
 * platform's close of the charge starts the stay once. A charge whose child
 * has left or whose visit has closed is refused in plain words, beside Cancel.
 */
vi.mock('react', () => import('./support/hooks'));
vi.mock('@/api/sales', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/sales')>();
  return { ...actual, salesApi: { ...actual.salesApi, get: vi.fn(), voidSale: vi.fn(), list: vi.fn() } };
});

const listSales = vi.mocked(salesApi.list);
const mine = { accountId: 'account-1', name: 'ZZ TEST Staff' };
const colleague = { accountId: 'account-2', name: 'ZZ TEST Colleague' };

function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => void map.set(key, value),
    removeItem: (key: string) => void map.delete(key),
    clear: () => map.clear(),
    key: (index: number) => [...map.keys()][index] ?? null,
    get length() { return map.size; },
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('sessionStorage', memoryStorage());
  vi.stubGlobal('localStorage', memoryStorage());
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the till finds an Add Drop-Off charge left unpaid', () => {
  it('offers Pay it for its own charge, never as a ticket resume, and Cancel only for a colleague’s', async () => {
    listSales.mockResolvedValue({
      sales: [
        apiSale({ id: 'my-charge', stationId: 'station-1', soldBy: mine, lineKinds: ['service_fee'] }),
        apiSale({ id: 'their-charge', stationId: 'station-1', soldBy: colleague, lineKinds: ['service_fee', 'food_provision'] }),
        apiSale({ id: 'ticket-sale', stationId: 'station-1', soldBy: colleague, lineKinds: ['kids'] }),
      ],
    });
    const view = renderHook(() =>
      useLeftBehindSales({
        branchId: 'branch-1', stationId: 'station-1', stationName: 'Reception Till 1',
        accountId: 'account-1', enabled: true, ownsSale: () => false,
      }),
    );
    await settle();
    expect(view.result.current.sales.map((s) => [s.saleId, s.resumable, s.dropOffCharge ?? null])).toEqual([
      ['my-charge', false, { mayPay: true }],
      ['their-charge', false, { mayPay: false }],
      ['ticket-sale', false, null],
    ]);
    // Never opened by itself: staff choose Pay it or Cancel it.
    expect(view.result.current.resumeId).toBeNull();
  });
});

const found = (over: Partial<FoundDropOffCharge> = {}): FoundDropOffCharge => ({
  id: 'addition-1', status: 'pending', sourceSaleId: 'admission-1', sourceReceiptNumber: 'T1-000123',
  sourceCustomerTier: 'expat', sourceMemberId: 'member-1', bandId: 'band-1', bandShortCode: 'T1-AB12',
  checkinId: 'stay-1', registrationId: 'form-1', childName: 'ZZ TEST Child', service: 'drop_off', hours: 2,
  feeSatang: 22_500, foodSatang: 0, amountSatang: 22_500, createdAt: '2026-12-10T03:00:00.000Z', createdByName: 'ZZ TEST Staff',
  stayHours: 2, stayStatus: 'registered', payable: true, refusal: null, ...over,
});

/** `'absent'`: an older platform's answer, with no `supervisionAddition` at all. */
function detail(over: { status?: 'tendering' | 'paid' | 'voided' | 'finalised'; stationId?: string; branchId?: string } = {},
  addition: FoundDropOffCharge | null | 'absent' = found()): Pick<ApiSaleDetail, 'sale' | 'supervisionAddition'> {
  return {
    sale: {
      id: 'charge-1', branchId: over.branchId ?? 'branch-1', stationId: over.stationId ?? 'station-1', memberId: 'member-1', visitId: null,
      businessDate: '2026-12-10', occurredAt: '2026-12-10T03:00:00.000Z', status: over.status ?? 'tendering',
      pricingMode: 'weekday', pricingModeReason: 'Weekday pricing', customerTier: 'expat', engineVersion: 'engine-1',
      receiptNumber: null, receiptSeries: null, receiptSeq: null, finalisedAt: null, note: null,
      totals: {
        subtotalSatang: 22_500, manualDiscountSatang: 0, promoDiscountSatang: 0, discountSatang: 0,
        netSatang: 21_028, serviceChargeSatang: 0, taxInclusiveSatang: 1_472, taxExclusiveSatang: 0,
        grossSatang: 22_500, unappliedDiscountSatang: 0, refundedSatang: 0,
      },
    },
    ...(addition === 'absent' ? {} : { supervisionAddition: addition }),
  };
}

const here = { branchId: 'branch-1', stationId: 'station-1' };

describe('Pay it on a found charge', () => {
  it('opens the add’s own window on the SAME charge, for the same child, band, form and visit', () => {
    const plan = foundDropOffPayment(detail(), here);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    // The charge as it is: its own id and amount. The window then rings nothing up.
    expect(plan.charge.progress.sale).toMatchObject({ id: 'charge-1', status: 'tendering', totals: { grossSatang: 22_500 } });
    expect(plan.charge.progress.addition).toMatchObject({ id: 'addition-1', chargeSaleId: 'charge-1', bandId: 'band-1',
      checkinId: 'stay-1', registrationId: 'form-1', service: 'drop_off', status: 'pending' });
    expect(plan.charge).toMatchObject({ checkinId: 'stay-1', registrationId: 'form-1', childName: 'ZZ TEST Child' });
    expect(plan.charge.handoff).toMatchObject({ sourceSaleId: 'admission-1', receiptNumber: 'T1-000123', branchId: 'branch-1',
      bandId: 'band-1', bandShortCode: 'T1-AB12', childName: 'ZZ TEST Child', stayHours: 2, tier: 'expat', memberId: 'member-1' });
    // No action id: the add's create is never pressed again for a found charge.
    expect('actionId' in plan.charge.progress).toBe(false);
  });

  it('a part-paid charge (its money recorded, the answer lost) opens the same way: the window counts what is recorded', () => {
    const plan = foundDropOffPayment(detail({ status: 'paid' }), here);
    expect(plan.ok && plan.charge.progress.sale.id).toBe('charge-1');
  });

  it('a child who has left, or a visit that has closed, cannot be paid: the platform’s plain words', () => {
    const left = "ZZ TEST Child's wristband is no longer active: the child has left or the wristband was replaced. Cancel this charge.";
    expect(foundDropOffPayment(detail({}, found({ payable: false, refusal: { code: 'SUPERVISION_ADDITION_BAND_INACTIVE', message: left } })), here))
      .toEqual({ ok: false, message: left });
    const closed = 'The visit this Drop-Off was for has closed: its ticket sale is no longer paid. Cancel this charge.';
    expect(foundDropOffPayment(detail({}, found({ payable: false, refusal: { code: 'SUPERVISION_ADDITION_SOURCE_UNAVAILABLE', message: closed } })), here))
      .toEqual({ ok: false, message: closed });
  });

  it('a form never finished is never skipped: the charge is refused and Add Drop-Off asks the form again', () => {
    const message = "ZZ TEST Child's Drop-Off form was not finished, so this charge cannot be paid. Cancel it and start Add Drop-Off again: the form is asked again.";
    expect(foundDropOffPayment(detail({}, found({ payable: false, refusal: { code: 'CONSENT_REQUIRED', message } })), here))
      .toEqual({ ok: false, message });
  });

  it('refuses what is not this till’s to pay, a charge no longer open, and a platform that names no addition', () => {
    expect(foundDropOffPayment(detail({ stationId: 'station-2' }), here))
      .toEqual({ ok: false, message: 'This charge was rung up at another till. Pay or cancel it there.' });
    expect(foundDropOffPayment(detail({ branchId: 'branch-2' }), here).ok).toBe(false);
    expect(foundDropOffPayment(detail({ status: 'voided' }), here)).toEqual({ ok: false, message: 'This charge is already cancelled.' });
    expect(foundDropOffPayment(detail({ status: 'finalised' }), here)).toEqual({ ok: false, message: 'This charge is already paid.' });
    expect(foundDropOffPayment(detail({}, 'absent'), here)).toEqual({ ok: false, message: FOUND_CHARGE_UNREADABLE });
    expect(foundDropOffPayment(detail({}, null), here)).toEqual({ ok: false, message: FOUND_CHARGE_UNREADABLE });
  });
});

describe('the till and the window', () => {
  const read = (...parts: string[]) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', ...parts), 'utf8');
  const till = read('pages', 'Till.tsx');
  const window = read('components', 'till', 'SupervisionAdditionPayment.tsx');
  const notice = read('components', 'till', 'RedeemVoucher.tsx');

  it('Pay it reads the charge again and opens the add’s window on it; a refusal stays on the card', () => {
    expect(till).toContain('const plan = foundDropOffPayment(await getSale(saleId), { branchId: branch.apiId ?? null, stationId: station?.stationId ?? null });');
    expect(till).toContain('setAdditionCharge(plan.charge);');
    expect(till).toContain("{ onPayDropOff: () => void payFoundDropOffCharge(left.saleId) }");
    expect(till).toContain('payRefusal={foundChargeRefusal?.saleId === left.saleId ? foundChargeRefusal.message : null}');
  });

  it('the window never rings up a second charge for a charge it was given, and reads what is recorded on it', () => {
    expect(window).toContain('if (chargeRef.current) return outcome(chargeRef.current);');
    expect(window).toContain('resumeSaleId: charge?.id,');
  });

  it('the card offers Pay it and Cancel it, in the till’s notice', () => {
    expect(notice).toContain('message="An Add Drop-Off payment at this till was left unpaid"');
    expect(notice).toContain('voidLabel="Cancel it"');
    expect(notice).toContain('data-testid="pay-dropoff-charge"');
    expect(notice).toMatch(/\{onPay && !payRefusal && \(\s*<Button[\s\S]*?Pay it\s*<\/Button>/);
    expect(notice).toContain('{...(onPayDropOff ? { onPay: onPayDropOff } : {})}');
  });
});
