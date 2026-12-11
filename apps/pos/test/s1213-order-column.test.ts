import * as React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ORDER_PANEL_FOLD_KEY,
  ORDER_RAIL_FRAME,
  createOrderPanelFold,
  type FoldStorage,
} from '@/lib/orderPanelFold';
import {
  DiscountOrVoucherButton,
  appliedDiscountWords,
  type AppliedDiscount,
} from '@/components/shared/DiscountOrVoucherWindow';
import { OrderSummary } from '@/components/till/OrderSummary';
import { FnbCart } from '@/components/fnb/FnbCart';
import { MerchCart } from '@/components/merch/MerchCart';
import { LeftBehindSaleNotice, TillRefusalNotice, appliedVoucherOf } from '@/components/till/RedeemVoucher';
import { computeLineTotal } from '@/lib/pricing';
import { getTicketTypes } from '@/store/catalogStore';
import type { CartLine, FnbOrderLine, MenuItem, MerchItem, MerchOrderLine } from '@/types';
import type { HeldVoucher } from '@/lib/tillVoucher';
import type { QuotedVoucher } from '@/api/sales';

/**
 * SCRUM-1213 — THE CURRENT ORDER COLUMN ON THE iPAD MINI (PLAN.md part 5).
 *
 *   - the column folds to a 96 px rail, and the device remembers it;
 *   - the promo code, voucher, Issue a voucher and manual discount open behind
 *     one "Discount or voucher" button, which says the discount the order
 *     carries and its amount, with its remove one press away;
 *   - the rail keeps the panel's own Pay (or Charge): the same words, the same
 *     disabled state and reason, and says when it is held;
 *   - the unpaid-sale card is a full-width bar with the card's own words,
 *     presses and permissions.
 */
beforeEach(() => {
  vi.stubGlobal('React', React);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const html = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');
/** The words a reader hears, tags gone. */
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const noop = () => undefined;

// --- the fold -------------------------------------------------------------------------

function memory(initial?: string) {
  const map = new Map<string, string>();
  if (initial !== undefined) map.set(ORDER_PANEL_FOLD_KEY, initial);
  const storage: FoldStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
  };
  return { map, storage };
}

describe('the fold, remembered on this device', () => {
  it('opens by default, and a fold is written and read back by the next page', () => {
    const { map, storage } = memory();
    const store = createOrderPanelFold(() => storage);
    expect(store.folded()).toBe(false);
    let heard = 0;
    const stop = store.subscribe(() => {
      heard += 1;
    });
    store.setFolded(true);
    expect(store.folded()).toBe(true);
    expect(map.get(ORDER_PANEL_FOLD_KEY)).toBe('folded');
    expect(heard).toBe(1);
    // The same choice again says nothing new.
    store.setFolded(true);
    expect(heard).toBe(1);
    stop();
    // A reload reads it back.
    expect(createOrderPanelFold(() => storage).folded()).toBe(true);
    store.setFolded(false);
    expect(map.get(ORDER_PANEL_FOLD_KEY)).toBe('open');
    expect(createOrderPanelFold(() => storage).folded()).toBe(false);
  });

  it('a storage that cannot be read leaves the panel open; one that cannot be written keeps the fold for this page', () => {
    expect(createOrderPanelFold(() => null).folded()).toBe(false);
    const broken: FoldStorage = {
      getItem: () => {
        throw new Error('private window');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    const store = createOrderPanelFold(() => broken);
    expect(store.folded()).toBe(false);
    store.setFolded(true);
    expect(store.folded()).toBe(true);
    expect(createOrderPanelFold(() => memory('anything else').storage).folded()).toBe(false);
  });

  it('the rail is 96 px wide', () => {
    expect(ORDER_RAIL_FRAME.split(' ')).toContain('w-24');
  });
});

// --- the button -----------------------------------------------------------------------

describe('the "Discount or voucher" button', () => {
  const code: AppliedDiscount = { key: 'code:ZZTEN', label: 'Promo code ZZTEN', amount: '-฿50', onRemove: noop };
  const manual: AppliedDiscount = { key: 'manual:1', label: 'Manual discount (10% off)', amount: '-฿20', onRemove: noop };

  it('says which discount the order carries and its amount', () => {
    expect(appliedDiscountWords([])).toBeNull();
    expect(appliedDiscountWords([code])).toBe('Promo code ZZTEN · -฿50');
    expect(appliedDiscountWords([{ ...code, amount: null }])).toBe('Promo code ZZTEN');
    expect(appliedDiscountWords([code, manual])).toBe('Promo code ZZTEN (+1 more) · -฿50');
  });

  it('with nothing applied it is the plain button', () => {
    const out = html(React.createElement(DiscountOrVoucherButton, { applied: [], onOpen: noop }));
    expect(text(out)).toBe('Discount or voucher');
    expect(out).toContain('data-testid="discount-or-voucher"');
    expect(out).not.toContain('discount-or-voucher-remove');
  });

  it('with one discount it names it, and its remove is one press', () => {
    const out = html(React.createElement(DiscountOrVoucherButton, { applied: [code], onOpen: noop }));
    expect(out).toContain('aria-label="Discount or voucher: Promo code ZZTEN · -฿50"');
    expect(out).toContain('aria-label="Remove Promo code ZZTEN"');
    const removed: string[] = [];
    const tree = DiscountOrVoucherButton({ applied: [{ ...code, onRemove: () => removed.push('ZZTEN') }], onOpen: noop });
    const bin = elements(tree).find((el) => el.props['data-testid'] === 'discount-or-voucher-remove');
    (bin?.props.onClick as () => void)();
    expect(removed).toEqual(['ZZTEN']);
  });

  it('with two (an order from before one-discount) each keeps its bin in the window', () => {
    const out = html(React.createElement(DiscountOrVoucherButton, { applied: [code, manual], onOpen: noop }));
    expect(out).toContain('Promo code ZZTEN (+1 more)');
    expect(out).not.toContain('discount-or-voucher-remove');
  });

  it('a voucher is named by its code and the card’s own figure; on a rung-up sale it has no remove', () => {
    const held = { code: 'ZZ-V1', saleId: 'zz-sale', view: { effect: { type: 'amount_off', valueSatang: 5_000 } } } as unknown as HeldVoucher;
    const quoted = { applicable: true, amountSatang: 5_000 } as unknown as QuotedVoucher;
    expect(appliedVoucherOf(held, quoted, noop)).toMatchObject({ label: 'Voucher ZZ-V1', amount: '-฿50' });
    expect(appliedVoucherOf(held, null).amount).toBe('…');
    expect(appliedVoucherOf(held, quoted)).not.toHaveProperty('onRemove');
  });
});

// --- the ticket till's column -----------------------------------------------------------

type El = React.ReactElement<Record<string, unknown>>;
function elements(node: unknown): El[] {
  return Array.isArray(node)
    ? node.flatMap(elements)
    : React.isValidElement<Record<string, unknown>>(node)
      ? [node, ...elements(node.props.children)]
      : [];
}

const oneHour = getTicketTypes().find((ticket) => ticket.id === 't-1h')!;
function ticketLine(id: string): CartLine {
  const priced = { ticketType: oneHour, tier: 'tourist', kids: 1, adults: 1, socks: 0, addOns: [] };
  return { id, ...priced, lineTotal: computeLineTotal(priced) };
}

function summary(over: Partial<Parameters<typeof OrderSummary>[0]> = {}) {
  return {
    tier: 'tourist', customerName: 'ZZ TEST Family', lines: [ticketLine('zz-1')], discounts: [], manualDiscounts: [],
    onUpdateLine: noop, onRemoveLine: noop, onRemoveDiscount: noop, onApplyPromoCode: noop,
    onAddManualDiscount: noop, onRemoveManualDiscount: noop, onPay: noop, onCancel: noop, canPay: true,
    column: { folded: false, onFold: noop },
    ...over,
  } as Parameters<typeof OrderSummary>[0];
}

/**
 * The open column's Pay: its words, then (SCRUM-1236, the owner's design) an
 * arrow drawn after them. The folded rail's Pay has the words alone.
 */
const PAY_BUTTON = /<button[^>]*>(Pay ฿[^<]*)(?:<svg[^>]*>[\s\S]*?<\/svg>)?<\/button>/;

describe('the ticket till’s column', () => {
  it('open: the title with its fold, the member line, the lines, one button, the totals with Cancel and Pay', () => {
    const out = html(React.createElement(OrderSummary, summary()));
    expect(out).toContain('Current Order');
    expect(out).toContain('aria-label="Fold the order panel"');
    expect(out).toContain('data-testid="order-member-line"');
    expect(out).toContain('ZZ TEST Family');
    expect(out).toContain('data-testid="order-scroll"');
    expect(out).toContain('Discount or voucher');
    expect(out).toMatch(/>Cancel<\/button>/);
    expect(out).toMatch(PAY_BUTTON);
    // The controls wait behind the button: the window is closed.
    expect(out).not.toContain('Promo code…');
    expect(out).not.toContain('Add manual discount');
    // The order of the column, top to bottom.
    const at = (needle: string) => out.indexOf(needle);
    expect(at('Current Order')).toBeLessThan(at('data-testid="order-scroll"'));
    expect(at('data-testid="order-scroll"')).toBeLessThan(at('data-testid="discount-or-voucher"'));
    expect(at('data-testid="discount-or-voucher"')).toBeLessThan(at('>Cancel<'));
  });

  it('the button names a held voucher, and a refusal waits above the totals while the window is closed', () => {
    const out = html(React.createElement(OrderSummary, summary({
      appliedVoucher: { key: 'voucher:ZZ-V1', label: 'Voucher ZZ-V1', amount: '-฿50', onRemove: noop },
      voucherNotice: React.createElement('p', { 'data-testid': 'zz-refusal' }, 'ZZ TEST refused'),
    })));
    expect(out).toContain('aria-label="Discount or voucher: Voucher ZZ-V1 · -฿50"');
    expect(out).toContain('aria-label="Remove Voucher ZZ-V1"');
    expect(out.match(/data-testid="zz-refusal"/g)).toHaveLength(1);
    expect(out.indexOf('zz-refusal')).toBeLessThan(out.indexOf('>Cancel<'));
  });

  it('folded: the rail carries the count, the total and the panel’s own Pay', () => {
    const open = html(React.createElement(OrderSummary, summary()));
    const pay = PAY_BUTTON.exec(open)?.[1];
    const out = html(React.createElement(OrderSummary, summary({ column: { folded: true, onFold: noop } })));
    expect(out).toContain('data-testid="order-rail"');
    expect(out).toContain('aria-label="Open the order panel"');
    expect(out).toContain('data-testid="order-rail-count">1<');
    expect(out).toMatch(/<button[^>]*>Pay ฿[^<]*<\/button>/);
    expect(/<button[^>]*>(Pay ฿[^<]*)<\/button>/.exec(out)?.[1]).toBe(pay);
    expect(out).not.toContain('Current Order');
    expect(out).not.toContain('Pay held');
  });

  it('folded, Pay keeps its disabled state and reason, and the rail says it is held', () => {
    const why = 'ZZ TEST Pay waits for the internet.';
    const out = html(React.createElement(OrderSummary, summary({
      column: { folded: true, onFold: noop },
      canPay: false,
      payBlockedReason: why,
    })));
    const pay = /<button[^>]*>Pay ฿[^<]*<\/button>/.exec(out)?.[0] ?? '';
    expect(pay).toContain('disabled=""');
    expect(pay).toContain(`title="${why}"`);
    expect(out).toContain('data-testid="order-rail-held"');
    expect(out).toContain('Pay held');
  });

  it('folded, a refusal waiting in the panel is flagged on the rail', () => {
    const quiet = html(React.createElement(OrderSummary, summary({ column: { folded: true, onFold: noop } })));
    expect(quiet).not.toContain('order-rail-attention');
    const out = html(React.createElement(OrderSummary, summary({
      column: { folded: true, onFold: noop },
      notices: React.createElement('p', null, 'ZZ TEST Cancel refused'),
    })));
    expect(out).toContain('data-testid="order-rail-attention"');
    expect(out).toContain('Needs attention');
  });

  it('folded, a card waiting in the lines (the Golden Ticket to ring up) is flagged on the rail', () => {
    const out = html(React.createElement(OrderSummary, summary({
      column: { folded: true, onFold: noop },
      belowLines: React.createElement('p', null, 'ZZ TEST Golden Ticket card'),
      belowLinesAttention: true,
    })));
    expect(out).toContain('data-testid="order-rail-attention"');
    // A list in the lines that waits on nobody (the branch's Held sales) leaves the rail quiet.
    const quiet = html(React.createElement(OrderSummary, summary({
      column: { folded: true, onFold: noop },
      belowLines: React.createElement('p', null, 'ZZ TEST Held sales'),
    })));
    expect(quiet).not.toContain('order-rail-attention');
  });

  it('without the column (the phone till, a party’s tickets) the panel is as it was', () => {
    const out = html(React.createElement(OrderSummary, summary({ column: undefined })));
    expect(out).not.toContain('Fold the order panel');
    expect(out).not.toContain('data-testid="discount-or-voucher"');
    expect(out).toContain('Add manual discount');
  });
});

// --- the F&B and Shop columns -----------------------------------------------------------

const taxBreakdown = { netSubtotal: 50, discountTotal: 0, serviceChargeTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 0, taxTotal: 0, categories: [], grandTotal: 50 };

describe('the F&B column', () => {
  const item = { id: 'juice', name: 'ZZ TEST Juice', price: 25, category: 'drinks' } as unknown as MenuItem;
  const lines: FnbOrderLine[] = [{ id: 'l-1', menuItem: item, qty: 2, selectedModifiers: [], lineTotal: 50 }];
  const cart = (over: Record<string, unknown> = {}) =>
    html(React.createElement(FnbCart, {
      wristband: null, lines, total: 50, manualDiscounts: [], manualAmounts: {}, taxBreakdown,
      onChangeQty: noop, onEditLine: noop, onClear: noop, onCheckout: noop, onSwitchTab: noop,
      onAddManualDiscount: noop, onRemoveManualDiscount: noop, onApplyPromoCode: noop, onRemovePromoCode: noop,
      column: { folded: false, onFold: noop },
      ...over,
    } as Parameters<typeof FnbCart>[0]));

  it('open: the fold, the lines in their own scroll, one button and Charge', () => {
    const out = cart();
    expect(out).toContain('aria-label="Fold the order panel"');
    expect(out).toContain('data-testid="fnb-cart-scroll"');
    expect(out).toContain('Discount or voucher');
    expect(out).toContain('Charge ฿50');
    expect(out).not.toContain('Add manual discount');
  });

  it('folded: the rail’s Charge, held with its reason', () => {
    const out = cart({ column: { folded: true, onFold: noop } });
    expect(out).toContain('data-testid="order-rail-count">2<');
    expect(out).toMatch(/<button[^>]*>Charge ฿50<\/button>/);
    const why = 'ZZ TEST The platform refused this order.';
    const held = cart({ column: { folded: true, onFold: noop }, chargeBlockedReason: why });
    const charge = /<button[^>]*>Charge ฿50<\/button>/.exec(held)?.[0] ?? '';
    expect(charge).toContain('disabled=""');
    expect(charge).toContain(`title="${why}"`);
    expect(held).toContain('Charge held');
  });
});

describe('the Shop column', () => {
  const item = { id: 'socks', name: 'ZZ TEST Socks', active: true, price: { weekday: 50, weekend: 50 } } as unknown as MerchItem;
  const lines: MerchOrderLine[] = [{ id: 'm-1', merchItem: item, qty: 3, lineTotal: 150 }];
  const cart = (over: Record<string, unknown> = {}) =>
    html(React.createElement(MerchCart, {
      wristband: null, lines, total: 150, manualDiscounts: [], manualAmounts: {}, taxBreakdown,
      onChangeQty: noop, onClear: noop, onCheckout: noop, onSwitchTab: noop,
      onAddManualDiscount: noop, onRemoveManualDiscount: noop, onApplyPromoCode: noop, onRemovePromoCode: noop,
      column: { folded: false, onFold: noop },
      ...over,
    } as Parameters<typeof MerchCart>[0]));

  it('open: the fold, the lines in their own scroll, one button and Charge', () => {
    const out = cart();
    expect(out).toContain('aria-label="Fold the order panel"');
    expect(out).toContain('data-testid="merch-cart-scroll"');
    expect(out).toContain('Discount or voucher');
    expect(out).toContain('Charge ฿150');
    expect(out).not.toContain('Add manual discount');
  });

  it('folded: the rail counts the items and keeps Charge; the phone till has no column', () => {
    const out = cart({ column: { folded: true, onFold: noop } });
    expect(out).toContain('data-testid="order-rail-count">3<');
    expect(out).toMatch(/<button[^>]*>Charge ฿150<\/button>/);
    const phone = cart({ column: undefined });
    expect(phone).toContain('Add manual discount');
    expect(phone).not.toContain('Fold the order panel');
  });
});

// --- the unpaid-sale bar ----------------------------------------------------------------

describe('the unpaid-sale bar', () => {
  const sale = { saleId: 'zz-sale', stationName: 'ZZ TEST Till', occurredAt: '2026-12-10T03:00:00.000Z', grossSatang: 50_000 };

  it('says and offers what the card does, in the same order, with presses a finger high', () => {
    const props = { sale, onDismiss: noop, onVoid: noop, onResume: noop };
    const card = html(React.createElement(LeftBehindSaleNotice, props));
    const bar = html(React.createElement(LeftBehindSaleNotice, { ...props, bar: true }));
    expect(text(bar)).toBe(text(card));
    expect(bar).toContain('data-testid="left-behind-sale"');
    expect(bar).toContain('data-testid="rung-up-sale"');
    expect(bar).toContain('data-testid="resume-sale"');
    expect(bar).toContain('role="alert"');
    expect(bar.indexOf('Resume this sale')).toBeLessThan(bar.indexOf('Void that unpaid sale'));
    expect(bar.match(/min-h-11/g)?.length).toBe(2);
    expect(bar).toContain('aria-label="Dismiss"');
    expect(bar).toMatch(/<button[^>]*class="[^"]*h-11 w-11[^"]*"[^>]*aria-label="Dismiss"/);
  });

  it('without the void permission the bar disables Void and explains why', () => {
    const bar = html(React.createElement(LeftBehindSaleNotice, { sale, onDismiss: noop, bar: true }));
    expect(bar).toContain('Voiding a sale needs the till');
    expect(bar).toMatch(/<button[^>]*disabled=""[^>]*>Void that unpaid sale<\/button>/);
  });

  it('an Add Drop-Off charge: Resume then Cancel, both waiting while Resume reads it', () => {
    const drop = { ...sale, dropOffCharge: { mayResume: true } };
    const bar = html(React.createElement(LeftBehindSaleNotice, { sale: drop, onDismiss: noop, onVoid: noop, onResumeDropOff: noop, paying: true, bar: true }));
    expect(bar).toContain('data-testid="left-behind-dropoff-charge"');
    expect(bar).toMatch(/>Resume<\/button>/);
    expect(bar).toMatch(/>Cancel<\/button>/);
    expect(bar.indexOf('>Resume<')).toBeLessThan(bar.indexOf('>Cancel<'));
    expect(bar.match(/<button[^>]*disabled=""/g)?.length).toBe(2);
  });

  it('a party settlement: the way to the party page', () => {
    const bar = html(React.createElement(LeftBehindSaleNotice, { sale: { ...sale, partySettlement: { eventId: 'zz-party' } }, onDismiss: noop, onOpenParty: noop, bar: true }));
    expect(bar).toContain('data-testid="left-behind-party-settlement"');
    expect(bar).toContain('data-testid="open-party-page"');
    expect(bar).toContain('Open the party page');
  });

  it('the refusal of a void says the platform’s words in the same bar', () => {
    const bar = html(React.createElement(TillRefusalNotice, { message: 'ZZ TEST This sale has taken money.', onDismiss: noop, testId: 'left-behind-refusal', bar: true }));
    expect(bar).toContain('data-testid="left-behind-refusal"');
    expect(bar).toContain('ZZ TEST This sale has taken money.');
    expect(bar).toContain('rounded-xl');
  });
});
