import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ApiSaleDetail } from '@/api/history';
import { setCorrectedOrder, takeCorrectedOrder, takeShopAddition } from '@/lib/correctedOrder';
import { additionBandOf, additionHandoff, additionTargetOf } from '@/lib/orderAddition';
import type { Member, Wristband } from '@/types';

/**
 * SCRUM-1222 — EDIT ORDER'S ADDED ITEM IS OFFERED THE BRACELET'S CREDIT.
 *
 * Staff scan a child's or an adult's bracelet in History, open the order, Edit
 * order, Add to this order. The food station and the shop then opened past
 * their scan step with no bracelet, so the added sale never read the credit
 * and offered no way to pay with it. The bracelet the order was found by is now
 * read again as the counters read a scan and carried over: its credit is
 * offered exactly as on a sale started by scanning that bracelet there.
 */

const SOURCE = '0193a000-0000-7000-8000-000000000001';
const BRANCH = '0193a000-0000-7000-8000-00000000000b';
const MEMBER = '0193a000-0000-7000-8000-00000000000c';

function detail(over: Partial<ApiSaleDetail['sale']> = {}, band: string | null = null): Pick<ApiSaleDetail, 'sale' | 'correctionBandShortCode'> {
  return {
    sale: { id: SOURCE, receiptNumber: 'T1-000123', branchId: BRANCH, memberId: MEMBER, customerTier: 'expat', ...over },
    correctionBandShortCode: band,
  } as unknown as Pick<ApiSaleDetail, 'sale' | 'correctionBandShortCode'>;
}

const member = { id: MEMBER, phone: '+66800000000', nickname: 'ZZ TEST Parent' } as unknown as Member;
const band: Wristband = { id: 'wallet-1', code: 'T1-ZZTEST', customerNickname: 'ZZ TEST Child', creditBalanceTHB: 150, gateAccess: false };
const src = (file: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', file), 'utf8');

describe('which bracelet an addition reads', () => {
  it('the one scanned in History, at the food station and the shop', () => {
    expect(additionBandOf('fnb', 'T1-ZZTEST', detail())).toBe('T1-ZZTEST');
    expect(additionBandOf('shop', ' T1-ZZTEST ', detail({}, 'T1-OTHER'))).toBe('T1-ZZTEST');
  });

  it('else the bracelet the order itself was rung on', () => {
    expect(additionBandOf('fnb', null, detail({}, 'T1-FOOD'))).toBe('T1-FOOD');
    expect(additionBandOf('shop', '', detail({}, 'T1-FOOD'))).toBe('T1-FOOD');
  });

  it('none for the ticket till, which takes no credit on any sale, and none when nothing names one', () => {
    expect(additionBandOf('till', 'T1-ZZTEST', detail({}, 'T1-FOOD'))).toBeNull();
    expect(additionBandOf('fnb', null, detail())).toBeNull();
  });
});

describe('the hand-over carries the bracelet and its credit', () => {
  it('the food station opens on the order with the bracelet', () => {
    const target = additionTargetOf(detail(), null);
    setCorrectedOrder(additionHandoff(detail(), 'fnb', target, null, band));
    expect(takeCorrectedOrder()).toMatchObject({ kind: 'fnb', lines: [], addTo: target, wristband: { code: 'T1-ZZTEST', creditBalanceTHB: 150 } });
  });

  it('the shop carries the order\'s customer and the bracelet', () => {
    const target = additionTargetOf(detail(), null);
    setCorrectedOrder(additionHandoff(detail(), 'shop', target, member, band));
    expect(takeShopAddition()).toEqual({
      kind: 'shop', branchId: BRANCH, addTo: target,
      customer: { memberId: MEMBER, name: 'ZZ TEST Parent', phone: '+66800000000' },
      wristband: band,
    });
  });

  it('a walk-in\'s order carries the bracelet alone; without one, nothing changes', () => {
    const target = additionTargetOf(detail(), null);
    expect(additionHandoff(detail({ memberId: null }), 'shop', target, null, band)).toEqual({ kind: 'shop', branchId: BRANCH, addTo: target, wristband: band });
    expect(additionHandoff(detail({ memberId: null }), 'shop', target, null, null)).toEqual({ kind: 'shop', branchId: BRANCH, addTo: target });
    expect(additionHandoff(detail(), 'fnb', target)).not.toHaveProperty('wristband');
  });

  it('the ticket till is handed no bracelet', () => {
    expect(additionHandoff(detail(), 'till', additionTargetOf(detail(), null), member, band)).not.toHaveProperty('wristband');
  });
});

describe('the screens pass it along', () => {
  it('History hands the bracelet the sale was found by to the sale on screen', () => {
    const history = src('pages/History.tsx');
    expect(history).toContain("scannedBand={view === 'band' ? (bandResult?.code ?? null) : lookup.search.kind === 'band' ? lookup.search.code : null}");
    expect(src('components/history/SaleDetail.tsx')).toContain('scannedBand: props.scannedBand ?? null,');
  });

  it('Edit order reads the bracelet as the counters read a scan, and a failed read opens nothing and says so', () => {
    const edit = src('components/history/OrderEdit.tsx');
    expect(edit).toContain('const band = additionBandOf(destination, scannedBand, detail);');
    expect(edit).toContain('wristband = await scanBand(band, detail.sale.branchId);');
    expect(edit).toContain('setError(ADDITION_BAND_UNREAD);');
    expect(edit).toContain('setCorrectedOrder(additionHandoff(detail, destination, target, member, wristband));');
  });

  it('the shop and the food station take the bracelet, so their payment offers its credit', () => {
    const shop = src('pages/MerchStation.tsx');
    const handoff = shop.slice(shop.indexOf('const handoff = takeShopAddition();'), shop.indexOf('const recordedPayments = useRecordedPaymentScope();'));
    expect(handoff).toContain('setWristband(handoff.wristband ?? null);');
    expect(handoff).toContain('setUseCredit(true);');
    expect(src('pages/OrderStation.tsx')).toContain('setWristband(correction.wristband ?? null);');
  });
});
