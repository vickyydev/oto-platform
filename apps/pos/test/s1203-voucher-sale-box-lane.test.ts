import { describe, expect, it, vi } from 'vitest';
import type { SaleCartPayload } from '@/api/sales';

/**
 * SCRUM-1203 — A GOLDEN TICKET SOLD FOR LATER NEEDS THE INTERNET.
 *
 * The Golden Ticket gift item's sale mints the Golden Ticket code on the
 * platform. A counter box cannot make that code, so a gift item sold through
 * the box lane took the money and handed the family no code. The till now
 * refuses such a sale on the box lane in plain words. Sell and enter now is
 * still taken offline: the family goes in on that sale, and the platform uses
 * up the code it mints when the box files the sale. Invented test data only.
 */

const GIFT = '018f0000-0000-7000-8000-0000000d0001';
const PLUSH = '018f0000-0000-7000-8000-0000000d0002';

vi.mock('@/store/catalogStore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/store/catalogStore')>()),
  getMerchItems: () => [
    { id: GIFT, name: 'ZZ TEST Golden Gift', active: true, price: { weekday: 1500, weekend: 1500 }, soldVoucherCode: 'golden-ticket', campaignOnly: true },
    { id: PLUSH, name: 'ZZ TEST Plush', active: true, price: { weekday: 300, weekend: 300 } },
  ],
}));

const { VOUCHER_SALE_NEEDS_INTERNET, cartSellsVoucherForLater, finaliseOnBox, rungUpOnBox, spendWalletOnBox } = await import('@/api/boxSales');

const ticketLine = (extra: Record<string, unknown> = {}) => ({
  id: 'zz-line', packageId: 'zz-package', kids: 1, adults: 1, socks: 0, addOns: [], lineTotalSatang: 0, ...extra,
});
const cartOf = (lines: unknown[], items: unknown[]) =>
  ({ branchId: 'zz-branch', stationId: 'zz-station', tier: 'tourist', lines, items, promos: [], manualDiscounts: [] }) as unknown as SaleCartPayload;
const saleOf = (cart: SaleCartPayload) => ({
  stationId: 'zz-station', saleId: 'zz-sale', actionId: 'zz-action', occurredAt: new Date().toISOString(), cart, visitId: null, note: null,
});

describe('SCRUM-1203 — the Golden Ticket on an offline counter', () => {
  it('selling the Golden Ticket for later (the gift from the Shop) is refused on the box lane, before the box is asked', async () => {
    const cart = cartOf([], [{ id: 'zz-item', productId: GIFT, quantity: 1, modifiers: [], lineTotalSatang: 150_000 }]);
    expect(cartSellsVoucherForLater(cart)).toBe(true);
    await expect(rungUpOnBox(saleOf(cart))).rejects.toThrow(VOUCHER_SALE_NEEDS_INTERNET);
    await expect(finaliseOnBox({ ...saleOf(cart), lane: 'platform', answer: null }, undefined, 'zz-press')).rejects.toThrow(
      VOUCHER_SALE_NEEDS_INTERNET,
    );
    expect(VOUCHER_SALE_NEEDS_INTERNET).toBe(
      'Selling a Golden Ticket or another voucher needs the internet — this counter is offline and cannot make its code. Take this sale when the connection is back.',
    );
  });

  it('credit that would close, on the box, a sale rung up online with the gift for later is refused too', async () => {
    const cart = cartOf([], [{ id: 'zz-item', productId: GIFT, quantity: 1, modifiers: [], lineTotalSatang: 150_000 }]);
    await expect(
      spendWalletOnBox({ ...saleOf(cart), lane: 'platform', answer: null }, { key: 'zz-band', actionId: 'zz-credit' }),
    ).rejects.toThrow(VOUCHER_SALE_NEEDS_INTERNET);
  });

  it('the gift as an add-on of a line that is not sold and entered now is refused too', () => {
    const cart = cartOf([ticketLine({ addOns: [{ id: GIFT, quantity: 1 }] })], []);
    expect(cartSellsVoucherForLater(cart)).toBe(true);
  });

  it('sell and enter now, and an ordinary shop item, are not refused by this rule', () => {
    const soldNow = cartOf([ticketLine({ goldenSoldNow: true, addOns: [{ id: GIFT, name: 'ZZ TEST Golden Gift', unitSatang: 150_000, quantity: 1 }] })], []);
    expect(cartSellsVoucherForLater(soldNow)).toBe(false);
    const plush = cartOf([], [{ id: 'zz-item', productId: PLUSH, quantity: 1, modifiers: [], lineTotalSatang: 30_000 }]);
    expect(cartSellsVoucherForLater(plush)).toBe(false);
  });
});
