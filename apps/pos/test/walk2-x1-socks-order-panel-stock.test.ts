import { readFileSync } from 'node:fs';
import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OrderSummary } from '@/components/till/OrderSummary';
import { StepPayment } from '@/components/till/StepPayment';
import { holdButtonReasons, SALE_NOT_SAVED } from '@/lib/heldSales';
import { socksLeftForCart } from '@/lib/stockPrecheck';
import { getAddOns } from '@/store/catalogStore';
import { getTicketTypes } from '@/mockApi';
import type { PaymentStageController } from '@/lib/usePaymentStage';
import type { CartLine, InventoryItem } from '@/types';

/**
 * WALK 2, X1 — A PAIR OF SOCKS THE SHELF DOES NOT HOLD NEVER REACHES PAY.
 *
 * The Configure panel greys Regular Socks with "Out of stock" when the shelf
 * is empty, but the + on the socks row of the Current Order panel still added
 * a pair (on an ordinary ticket and on a Golden Ticket redeem). At Confirm the
 * till's stock check refused the sale, and its sentence was drawn in the
 * tender, under the foot that stays put on an iPad held sideways: staff saw
 * nothing happen, and Hold sale said "still being saved".
 *
 * Now the + is off, with the Configure panel's words, once the cart holds
 * every pair the shelf has; the refusal is drawn in the payment step's foot
 * over Back and Confirm; and Hold sale says the sale was not saved.
 * Invented test data.
 */

Object.assign(globalThis, { React });

let shelf: number | null = 0;
vi.mock('@/api/stock', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/api/stock')>()),
  inventoryFor: (id: string | null | undefined): InventoryItem | undefined =>
    id === 'inv-a-socks' && shelf !== null
      ? { id, name: 'Regular Socks', linkedKind: 'addon', linkedId: 'a-socks', variants: [{ id: 'v-default', label: 'Default', stock: shelf }] }
      : undefined,
  useSellableStockVersion: () => 0,
}));

const markup = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const line = (socks: number, id = 'zz-line-1'): CartLine => ({
  id, ticketType: getTicketTypes()[0]!, tier: 'tourist', kids: 1, adults: 1, socks, addOns: [], lineTotal: 1040,
});

function panel(lines: CartLine[]): string {
  const props = {
    tier: 'tourist', lines, discounts: [], manualDiscounts: [], onUpdateLine: () => {}, onRemoveLine: () => {},
    onRemoveDiscount: () => {}, onAddManualDiscount: () => {}, onRemoveManualDiscount: () => {}, onPay: () => {},
    onCancel: () => {}, canPay: true,
  } as Parameters<typeof OrderSummary>[0];
  return markup(createElement(OrderSummary, props));
}

/** The socks row's + button, as drawn. */
const socksPlus = (html: string) => /<button[^>]*aria-label="Add one Regular Socks"[^>]*>/.exec(html)?.[0] ?? '';

describe('X1 — the order panel never adds socks the shelf does not hold', () => {
  it('an empty shelf: the + is off and the row says "Out of stock"', () => {
    shelf = 0;
    const html = panel([line(0)]);
    expect(socksPlus(html)).toContain('disabled=""');
    expect(html).toContain('data-testid="qty-add-blocked-Regular Socks">Out of stock<');
    // Kids and Adults are not stock: their + stays on.
    expect(/<button[^>]*aria-label="Add one Kids"[^>]*>/.exec(html)?.[0]).not.toContain('disabled=""');
  });

  it('the shelf counts every pair on the cart, across lines', () => {
    shelf = 2;
    expect(socksLeftForCart([line(1), line(0, 'zz-line-2')], getAddOns())).toBe(1);
    expect(socksPlus(panel([line(1), line(0, 'zz-line-2')]))).not.toContain('disabled=""');
    expect(socksLeftForCart([line(1), line(1, 'zz-line-2')], getAddOns())).toBe(0);
    const full = panel([line(1), line(1, 'zz-line-2')]);
    expect(socksPlus(full)).toContain('disabled=""');
    // The − stays on: a pair can always be taken off.
    expect(/<button[^>]*aria-label="Remove one Regular Socks"[^>]*>/.exec(full)?.[0]).not.toContain('disabled=""');
  });

  it('a Regular Socks add-on takes from the same shelf', () => {
    shelf = 1;
    const withAddOn: CartLine = { ...line(0), addOns: [{ ...getAddOns().find((a) => a.id === 'a-socks')!, price: 50, quantity: 1 }] };
    expect(socksLeftForCart([withAddOn], getAddOns())).toBe(0);
    expect(socksPlus(panel([withAddOn]))).toContain('disabled=""');
  });

  it('a shelf this till does not know never shuts the +', () => {
    shelf = null;
    expect(socksLeftForCart([line(3)], getAddOns())).toBe(Infinity);
    const html = panel([line(3)]);
    expect(socksPlus(html)).not.toContain('disabled=""');
    expect(html).not.toContain('Out of stock');
  });
});

const REFUSAL = 'Cannot complete sale — stock too low: Regular Socks (need 1, have 0)';

function stage(error: string | null): PaymentStageController {
  return {
    state: {
      phase: error ? 'failed' : 'ready', saleId: null, method: 'cash', kind: null, outstandingSatang: 110_000,
      amountSatang: 110_000, tenderedSatang: 110_000, settlements: [], attempt: null, qr: {}, error, retryable: false,
    },
    busy: false, locked: false, online: true, canSubmit: true, canBack: true, canCancel: false, canInquire: false,
    canConfirm: false, selectMethod: () => {}, setAmountSatang: () => {}, setTenderedSatang: () => {},
    submit: async () => {}, cancel: async () => {}, retry: async () => {}, inquire: async () => {},
    confirm: async () => {}, manual: async () => {},
  } as unknown as PaymentStageController;
}

const pay = (paymentStage: PaymentStageController, extra: Partial<Parameters<typeof StepPayment>[0]> = {}) =>
  markup(createElement(StepPayment, {
    total: 1100, selectedMethod: 'cash', onSelectMethod: () => {}, onComplete: () => {}, onBack: () => {}, paymentStage,
    holdControls: createElement('div', { 'data-testid': 'hold-controls' }), ...extra,
  }));

describe('X1 — the stock refusal at Confirm is drawn beside Confirm', () => {
  it("the payment's refusal sits in the foot with Back and Confirm, after Hold sale, and once", () => {
    const html = pay(stage(REFUSAL));
    const foot = html.slice(html.indexOf('data-testid="hold-controls"'));
    expect(foot).toContain(`data-testid="payment-foot-refusal" class="order-first basis-full`);
    expect(foot).toContain(REFUSAL);
    expect(html.split(REFUSAL)).toHaveLength(2);
    // Drawn after Confirm in the source, first on screen (`order-first`), on a line of its own.
    expect(/<div class="(mt-auto pt-6 [^"]*)"><button/.exec(html)?.[1]).toContain(' flex-wrap');
  });

  it('a refusal as the step opened is drawn there too', () => {
    const html = pay(stage(null), { saveRefusal: REFUSAL });
    expect(html).toContain('data-testid="payment-foot-refusal"');
    expect(html).toContain(REFUSAL);
  });

  it('no refusal: the foot is the row it was', () => {
    const html = pay(stage(null));
    expect(html).not.toContain('payment-foot-refusal');
    expect(/<div class="(mt-auto pt-6 [^"]*)"><button/.exec(html)?.[1]).not.toContain('flex-wrap');
  });

  it("the party modals' footer (stickyFoot off) keeps the refusal in the tender, as before", () => {
    const html = pay(stage(REFUSAL), { stickyFoot: false });
    expect(html).not.toContain('payment-foot-refusal');
    expect(html).toContain(REFUSAL);
  });

  it('a refusal shown as the step opened goes once the shelf holds the cart (no stale refusal over a sale that goes through)', () => {
    const till = readFileSync(new URL('../src/pages/Till.tsx', import.meta.url), 'utf8');
    const prepare = till.slice(till.indexOf('const preparePaymentSale = async'), till.indexOf('const recordSaleOnPlatform = async'));
    const stockRefused = prepare.indexOf('TILL_STOCK_REFUSED);');
    const cleared = prepare.indexOf('setEntryRefusal((shown) => (shown?.scope === scope ? null : shown));');
    expect(stockRefused).toBeGreaterThan(0);
    expect(cleared).toBeGreaterThan(stockRefused);
    expect(cleared).toBeLessThan(prepare.indexOf('preflightSale()'));
  });

  it('Hold sale says the sale was not saved, never "still being saved"', () => {
    const base = { saleId: null, online: true, paymentInProgress: false, paidSatang: 0, outstandingSatang: 110_000, canHold: true };
    expect(holdButtonReasons({ ...base, notSaved: true }).hold).toBe(SALE_NOT_SAVED);
    expect(holdButtonReasons(base).hold).toBe('The sale is still being saved — wait a moment.');
  });
});
