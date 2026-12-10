import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiSale, settle } from './support/fixtures';
import { renderHook } from './support/hooks';
import { salesApi } from '@/api/sales';
import type { ApiSaleDetail, FoundDropOffCharge } from '@/api/history';
import { dropOffResumableHere, useLeftBehindSales } from '@/lib/leftBehindSale';
import { FOUND_CHARGE_UNREADABLE, foundDropOffPayment } from '@/lib/supervisionAddition';

/**
 * SCRUM-1204 — A FOUND ADD DROP-OFF CHARGE CAN BE RESUMED OR CANCELLED BY
 * STAFF: any staff member at that till who may add a Drop-Off, not only the
 * one who rang it up.
 *
 * A reload in the middle of an Add Drop-Off leaves its charge unpaid at the
 * till. The till finds it again and offers two actions, Resume and Cancel.
 * Resume goes on from where it stopped, on the SAME charge with its own ids
 * (never a second sale or charge), for the same child and visit: a form saved
 * whole opens the add's own payment window, whose payment step counts what is
 * already recorded and asks only for the rest; a form whose photo did not
 * save asks the photo first, on the same form. The platform's close of the
 * charge starts the stay once. A charge whose child has left or whose visit
 * has closed is refused in plain words, beside Cancel.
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
  it('offers Resume for every Add Drop-Off charge at this till, whoever rang it up, never as a ticket resume', async () => {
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
      ['my-charge', false, { mayResume: true }],
      ['their-charge', false, { mayResume: true }],
      ['ticket-sale', false, null],
    ]);
    // Never opened by itself: staff choose Resume or Cancel.
    expect(view.result.current.resumeId).toBeNull();
  });

  it('a charge rung up at another till, or no longer unpaid, is not resumed here', () => {
    expect(dropOffResumableHere({ status: 'tendering', stationId: 'station-1' }, 'station-1')).toBe(true);
    expect(dropOffResumableHere({ status: 'tendering', stationId: 'station-2' }, 'station-1')).toBe(false);
    expect(dropOffResumableHere({ status: 'voided', stationId: 'station-1' }, 'station-1')).toBe(false);
    expect(dropOffResumableHere({ status: 'finalised', stationId: 'station-1' }, 'station-1')).toBe(false);
  });
});

const found = (over: Partial<FoundDropOffCharge> = {}): FoundDropOffCharge => ({
  id: 'addition-1', status: 'pending', sourceSaleId: 'admission-1', sourceReceiptNumber: 'T1-000123',
  sourceCustomerTier: 'expat', sourceMemberId: 'member-1', bandId: 'band-1', bandShortCode: 'T1-AB12',
  checkinId: 'stay-1', registrationId: 'form-1', childName: 'ZZ TEST Child', service: 'drop_off', hours: 2,
  feeSatang: 22_500, foodSatang: 0, amountSatang: 22_500, createdAt: '2026-12-10T03:00:00.000Z', createdByName: 'ZZ TEST Staff',
  stayHours: 2, stayStatus: 'registered', payable: true, refusal: null, resumable: true, missing: [],
  guardianName: 'ZZ TEST Guardian', guardianPhone: '+66800000101', contactChannel: 'whatsapp', ...over,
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

describe('Resume on a found charge', () => {
  it('its form saved whole: opens the add’s own window on the SAME charge, for the same child, band, form and visit', () => {
    const plan = foundDropOffPayment(detail(), here);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    // Nothing left to ask: straight to the payment step.
    expect(plan.form).toBeNull();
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

  it('its photo did not save: resumed on the SAME form and charge, the photo asked first, showing what the form saved', () => {
    const plan = foundDropOffPayment(detail({}, found({ payable: false, missing: ['photo'] })), here);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.form).toEqual({ missing: ['photo'], guardianName: 'ZZ TEST Guardian', guardianPhone: '+66800000101', contactChannel: 'whatsapp' });
    expect(plan.charge.progress.sale.id).toBe('charge-1');
    expect(plan.charge).toMatchObject({ registrationId: 'form-1', checkinId: 'stay-1' });
  });

  it('the safety step is never skipped: a charge not payable for anything but the photo, or from an older platform, is refused', () => {
    expect(foundDropOffPayment(detail({}, found({ payable: false, resumable: false, missing: ['photo'] })), here))
      .toEqual({ ok: false, message: FOUND_CHARGE_UNREADABLE });
    const older = found({ payable: false });
    delete older.resumable;
    delete older.missing;
    expect(foundDropOffPayment(detail({}, older), here)).toEqual({ ok: false, message: FOUND_CHARGE_UNREADABLE });
    const message = "ZZ TEST Child's Drop-Off form has no consent from the guardian, so this charge cannot be resumed. Cancel it and start Add Drop-Off again: the form is asked again.";
    expect(foundDropOffPayment(detail({}, found({ payable: false, resumable: false, refusal: { code: 'CONSENT_REQUIRED', message } })), here))
      .toEqual({ ok: false, message });
  });

  it('refuses what is not this till’s to pay, a charge no longer open, and a platform that names no addition', () => {
    expect(foundDropOffPayment(detail({ stationId: 'station-2' }), here))
      .toEqual({ ok: false, message: 'This charge was rung up at another till. Resume or cancel it there.' });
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

  it('Resume reads the charge again and goes on from where it stopped; a refusal stays on the card', () => {
    expect(till).toContain('const plan = foundDropOffPayment(await getSale(saleId), foundChargeAt());');
    expect(till).toContain('if (plan.form) { setFoundChargeForm({ saleId, charge: plan.charge, form: plan.form }); return; }');
    expect(till).toContain('setAdditionCharge(plan.charge);');
    expect(till).toContain('resumeRefusal={foundChargeRefusal?.saleId === left.saleId ? foundChargeRefusal.message : null}');
  });

  it('Resume is recorded on the platform, which checks who may resume it, before the form or the payment opens', () => {
    const recorded = till.indexOf('await resumeSupervisionAdditionCharge(saleId, { actionId: newActionId(), stationId: station.stationId });');
    expect(recorded).toBeGreaterThan(-1);
    expect(recorded).toBeLessThan(till.indexOf('if (plan.form) { setFoundChargeForm({ saleId, charge: plan.charge, form: plan.form }); return; }'));
  });

  it('Resume and Cancel are for staff at this till who may add a Drop-Off, whoever rang the charge up', () => {
    expect(till).toContain("{...(left.dropOffCharge?.mayResume && can('pos:sale:create') && !resumed && !additionCharge && !foundChargeForm");
    expect(till).toContain('? { onResumeDropOff: () => void resumeFoundDropOffCharge(left.saleId) }');
    expect(till).toContain("{...(can('pos:sale:void') && (!left.dropOffCharge || can('pos:sale:create'))");
    // A colleague signing in over an open form sees it only with the same permission.
    expect(till).toContain("{foundChargeForm && !additionCharge && !locked && can('pos:sale:create') && <FoundDropOffForm");
  });

  it('the photo is saved on the SAME form, and only a payable charge then opens the payment window', () => {
    expect(till).toContain('await checkinApi.uploadPhoto(open.charge.registrationId, photo, [open.charge.checkinId]);');
    expect(till).toContain('const plan = foundDropOffPayment(await getSale(open.saleId), foundChargeAt());');
    expect(till).toContain("if (plan.form) return 'The photo is not on file yet, so the payment cannot be taken. Press Save again in a moment.';");
  });

  it('the window never rings up a second charge for a charge it was given, and reads what is recorded on it', () => {
    expect(window).toContain('if (chargeRef.current) return outcome(chargeRef.current);');
    expect(window).toContain('resumeSaleId: charge?.id,');
  });

  it('the card offers Resume and Cancel, in the till’s notice', () => {
    expect(notice).toContain('message="An Add Drop-Off payment at this till was left unpaid"');
    expect(notice).toContain('voidLabel="Cancel"');
    expect(notice).toContain('payLabel="Resume"');
    expect(notice).toContain('data-testid="resume-dropoff-charge"');
    expect(notice).toContain('{...(onResumeDropOff ? { onPay: onResumeDropOff } : {})}');
  });
});
