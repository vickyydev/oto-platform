import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiSale, settle } from './support/fixtures';
import { renderHook } from './support/hooks';
import { salesApi } from '@/api/sales';
import type { ApiSaleDetail, ApiSaleLine } from '@/api/history';
import { useLeftBehindSales } from '@/lib/leftBehindSale';
import { isSupervisionAdditionCharge, rebuildResumedSale } from '@/lib/resumeSale';
import { rememberSaleOnScreen } from '@/lib/saleOnScreen';

/**
 * SCRUM-1204 — THE ADD DROP-OFF FEE IS NEVER STRANDED.
 *
 * A child already inside gets Add Drop-Off; Continue to payment rings up a
 * separate charge and a pending addition on the child's band. Three ways
 * left that charge unpaid with no way back on the till:
 *
 *   - the till's lock unmounts its screens, and the window came back with a
 *     fresh action id: the platform refused it ("an unfinished Drop-Off
 *     payment"), so the fee could no longer be taken;
 *   - a tap outside the window, or Escape, closed it with no word;
 *   - the left-behind list, after a reload, rebuilt the charge (a fee line,
 *     maybe prepaid food, no ticket) as a ticket order with no child.
 *
 * Now the till keeps the add's action id and charge through the lock and the
 * window resumes that payment; outside taps and Escape never close it; Close
 * on a rung-up charge says the Drop-Off is NOT added and cancels the charge,
 * so the child can be added again; and the left-behind list offers such a
 * charge its Void only, never a ticket-order resume.
 */
vi.mock('react', () => import('./support/hooks'));
vi.mock('@/api/sales', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/sales')>();
  return { ...actual, salesApi: { ...actual.salesApi, get: vi.fn(), voidSale: vi.fn(), list: vi.fn() } };
});

const listSales = vi.mocked(salesApi.list);
const mine = { accountId: 'account-1', name: 'ZZ TEST Staff' };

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

const mount = () =>
  renderHook(() =>
    useLeftBehindSales({
      branchId: 'branch-1', stationId: 'station-1', stationName: 'Reception Till 1',
      accountId: 'account-1', enabled: true, ownsSale: () => false,
    }),
  );

describe('an Add Drop-Off charge left unpaid at this till', () => {
  it('is listed with its Void, never resumed as a ticket order, even when remembered on screen', async () => {
    rememberSaleOnScreen('station-1', 'addition-charge');
    listSales.mockResolvedValue({
      sales: [
        apiSale({ id: 'addition-charge', stationId: 'station-1', soldBy: mine, lineKinds: ['service_fee'] }),
        apiSale({ id: 'addition-with-food', stationId: 'station-1', soldBy: mine, lineKinds: ['service_fee', 'food_provision'] }),
      ],
    });
    const view = mount();
    await settle();
    expect(view.result.current.sales.map((s) => [s.saleId, s.resumable])).toEqual([
      ['addition-charge', false],
      ['addition-with-food', false],
    ]);
    expect(view.result.current.resumeId).toBeNull();
  });

  it('a ticket sale with a Drop-Off fee on it still resumes as before', async () => {
    listSales.mockResolvedValue({
      sales: [apiSale({ id: 'ticket-sale', stationId: 'station-1', soldBy: mine, lineKinds: ['kids', 'service_fee', 'food_provision'] })],
    });
    const view = mount();
    await settle();
    expect(view.result.current.resumeId).toBe('ticket-sale');
  });

  it('is read off its kinds: a fee, maybe prepaid food, and no ticket line', () => {
    expect(isSupervisionAdditionCharge(['service_fee'])).toBe(true);
    expect(isSupervisionAdditionCharge(['service_fee', 'food_provision'])).toBe(true);
    expect(isSupervisionAdditionCharge(['kids', 'service_fee'])).toBe(false);
    expect(isSupervisionAdditionCharge(['food_provision'])).toBe(false);
    expect(isSupervisionAdditionCharge([])).toBe(false);
  });
});

const row = (over: Partial<ApiSaleLine> & Pick<ApiSaleLine, 'kind' | 'cartLineId' | 'grossSatang'>): ApiSaleLine => ({
  id: `row-${over.kind}-${over.cartLineId}`, lineNo: 1, componentKey: null, ticketPackageId: null, label: over.kind,
  revenueCategory: 'drop_off', taxableCategory: 'drop_off', quantity: 1, unitSatang: over.grossSatang, baseSatang: over.grossSatang,
  discountSatang: 0, netSatang: over.grossSatang, serviceChargeSatang: 0, taxSatang: 0, taxMode: 'inclusive', taxRateBp: 700,
  taxName: 'VAT', customerTier: 'tourist', kidCount: 0, adultCount: 0, freeAdultCount: 0, stayHours: null, stayDurationLabel: null,
  ...over,
});

function detail(lines: ApiSaleLine[]): ApiSaleDetail {
  return {
    sale: {
      id: 'addition-charge', branchId: 'branch-1', stationId: 'station-1', memberId: null, visitId: null,
      businessDate: '2026-12-09', occurredAt: '2026-12-09T04:14:00.000Z', status: 'tendering',
      pricingMode: 'weekday', pricingModeReason: 'Weekday pricing', customerTier: 'tourist', engineVersion: 'engine-1',
      receiptNumber: null, receiptSeries: null, receiptSeq: null, finalisedAt: null, note: null,
      totals: {
        subtotalSatang: 45_000, manualDiscountSatang: 0, promoDiscountSatang: 0, discountSatang: 0,
        netSatang: 42_056, serviceChargeSatang: 0, taxInclusiveSatang: 2_944, taxExclusiveSatang: 0,
        grossSatang: 45_000, unappliedDiscountSatang: 0, refundedSatang: 0,
      },
    },
    taxBreakdown: null,
    lines,
    discounts: [],
    attempts: [],
  };
}

describe('the ticket resume never rebuilds an Add Drop-Off charge', () => {
  const catalogue = { ticketTypes: [], addOns: [], discountByCode: () => null };
  it('refuses a fee-only charge and one with prepaid food: a cart with no child sells nothing', () => {
    const fee = row({ kind: 'service_fee', cartLineId: 'stay-1', grossSatang: 30_000 });
    const food = row({ kind: 'food_provision', cartLineId: 'stay-1', grossSatang: 15_000 });
    expect(rebuildResumedSale(detail([fee]), catalogue)).toBeNull();
    expect(rebuildResumedSale(detail([fee, food]), catalogue)).toBeNull();
  });
});

describe('a sale whose Drop-Off payment is unfinished', () => {
  it('names where its unpaid charge is voided, so the child can be added again', async () => {
    const { addDropOffBlocked } = await import('@/lib/supervisionAddition');
    const pending = { id: 'a', chargeSaleId: 'c', bandId: 'b1', checkinId: 'k', registrationId: 'r', service: 'drop_off' as const,
      hours: 2, feeSatang: 22_500, foodSatang: 0, amountSatang: 22_500, status: 'pending' as const, createdAt: '2026-12-09T08:00:00.000Z',
      createdByName: null, appliedAt: null, voidedAt: null, childName: null, stayStatus: 'registered', paymentMethods: [] };
    const read = { open: true, refusal: null, bands: [{ id: 'b1', shortCode: 'T1-AAAA', status: 'active', childId: null,
      childName: 'ZZ TEST Child', ticketLabel: '2 Hours Play', stayHours: 2, enteredAt: null, endsAt: null, eligible: false, refusal: null }],
      additions: [pending] };
    expect(addDropOffBlocked({ online: true, mayCharge: true, hasStation: true, read }))
      .toBe('A Drop-Off payment on this sale is unfinished. Finish it, or void its unpaid charge in History, then add again.');
  });
});

describe('the Add Drop-Off window', () => {
  const read = (...parts: string[]) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', ...parts), 'utf8');
  const window = read('components', 'till', 'SupervisionAdditionPayment.tsx');
  const till = read('pages', 'Till.tsx');

  it('never closes on a tap outside it or on Escape', () => {
    expect(window).toContain('onInteractOutside={(event) => event.preventDefault()}');
    expect(window).toContain('onEscapeKeyDown={(event) => event.preventDefault()}');
  });

  it('starts from what the till kept through the lock: the same action id and the same charge', () => {
    expect(window).toContain('useRef<string | null>(progress?.actionId ?? null)');
    expect(window).toContain('useRef<ApiSale | null>(progress?.sale ?? null)');
    expect(window).toContain('onProgress?.({ actionId: actionIdRef.current });');
    expect(window).toContain('onProgress?.({ sale: result.sale, addition: result.addition });');
    expect(till).toContain('displayHandoff={linkedDisplay.handover} progress={additionCharge.progress}');
    expect(till).toContain('? { ...prev, progress: { ...prev.progress, ...patch } } : prev)} />}');
    // A refused action id is renewed in the window and forgotten by the till.
    expect(window).toContain('actionIdRef.current = null;\n        // The till forgets the refused id too, so a lock never brings it back.\n        onProgress?.({ actionId: undefined });');
  });

  it('Close on a rung-up charge says the Drop-Off is not added and cancels the unpaid charge', () => {
    expect(window).toContain('NOT added for {childName}: the fee is not taken, and this charge is cancelled.');
    expect(window).toContain('await salesApi.voidSale(chargeId, ADDITION_CHARGE_CANCELLED);');
    expect(window).toContain("if (chargeRef.current) setClosing(true);");
  });
});
