import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ManualDiscountModal } from '@/components/shared/ManualDiscountModal';
import { OrderSummary } from '@/components/till/OrderSummary';
import { FnbCart } from '@/components/fnb/FnbCart';
import { DiscountOrVoucherButton, DiscountOrVoucherWindow } from '@/components/shared/DiscountOrVoucherWindow';
import { computeLineTotal } from '@/lib/pricing';
import { getTicketTypes } from '@/store/catalogStore';
import type { CartLine, FnbOrderLine, MenuItem } from '@/types';
import { renderHook } from './support/hooks';

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
beforeEach(() => { vi.stubGlobal('React', React); });
afterEach(() => { vi.unstubAllGlobals(); });

/**
 * SCRUM-1213 — THE "DISCOUNT OR VOUCHER" WINDOW, pressed. The button opens it;
 * inside are the panel's own controls, unchanged: "Add manual discount" is
 * greyed with SCRUM-1205's reason while the order has its one discount, and a
 * press on it closes this window before the manual discount window opens. A
 * voucher's refusal is drawn once: in the window while it is open, else above
 * the totals. The fold button folds.
 */

type El = React.ReactElement<Record<string, unknown>>;
const elements = (node: unknown): El[] => Array.isArray(node) ? node.flatMap(elements) :
  React.isValidElement<Record<string, unknown>>(node) ? [node, ...elements(node.props.children)] : [];
const words = (node: unknown): string => typeof node === 'string' || typeof node === 'number' ? String(node) :
  Array.isArray(node) ? node.map(words).join('') : React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';
const ofType = (tree: unknown, type: unknown) => elements(tree).filter((el) => el.type === type);
const pressable = (tree: unknown, said: string) =>
  elements(tree).find((el) => typeof el.props.onClick === 'function' && words(el).trim() === said);
const noop = () => {};

const oneHour = getTicketTypes().find((ticket) => ticket.id === 't-1h')!;
function ticketLine(id: string): CartLine {
  const priced = { ticketType: oneHour, tier: 'tourist', kids: 1, adults: 1, socks: 0, addOns: [] };
  return { id, ...priced, lineTotal: computeLineTotal(priced) };
}

function summary(over: Partial<Parameters<typeof OrderSummary>[0]> = {}) {
  return {
    tier: 'tourist', lines: [ticketLine('zz-1')], discounts: [], manualDiscounts: [],
    onUpdateLine: noop, onRemoveLine: noop, onRemoveDiscount: noop, onApplyPromoCode: noop,
    onAddManualDiscount: noop, onRemoveManualDiscount: noop, onPay: noop, onCancel: noop, canPay: true,
    column: { folded: false, onFold: noop },
    ...over,
  } as Parameters<typeof OrderSummary>[0];
}

describe('the ticket till’s window', () => {
  it('labels the native fixed discount input in baht', () => {
    const hook = renderHook(() => ManualDiscountModal({ open: true, onOpenChange: noop, subtotal: 100,
      lines: [], reasons: [], operatorId: 'test', operatorName: 'ZZ TEST', onApply: noop }));
    (pressable(hook.result.current, 'Fixed ฿')!.props.onClick as () => void)();
    const field = elements(hook.result.current).find(el => el.props['aria-label'] === 'Amount off');
    expect(field?.type).toBe('input');
    expect(field?.props.inputMode).toBe('numeric');
    expect(elements(hook.result.current).some(el => el.type === 'label' && words(el.props.children) === '฿')).toBe(true);
    hook.unmount();
  });

  it('opens from the button with the panel’s controls; Add manual discount closes it and opens its own', () => {
    let asked = 0;
    const hook = renderHook(() => OrderSummary(summary({ onAddManualDiscount: () => { asked += 1; } })));
    const closed = hook.result.current;
    expect(ofType(closed, DiscountOrVoucherWindow)[0]?.props.open).toBe(false);
    (ofType(closed, DiscountOrVoucherButton)[0]?.props.onOpen as () => void)();
    const open = hook.result.current;
    const win = ofType(open, DiscountOrVoucherWindow)[0]!;
    expect(win.props.open).toBe(true);
    const add = pressable(win, 'Add manual discount')!;
    expect(add.props.disabled).toBe(false);
    expect(elements(win).some((el) => el.props.placeholder === 'Promo code…')).toBe(true);
    (add.props.onClick as () => void)();
    expect(asked).toBe(1);
    expect(ofType(hook.result.current, DiscountOrVoucherWindow)[0]?.props.open).toBe(false);
  });

  it('with the order’s one discount on, the controls are greyed and the reason is said inside', () => {
    const note = 'ZZ TEST This order already has its discount: Promo code ZZTEN.';
    const hook = renderHook(() => OrderSummary(summary({ oneDiscountNote: note })));
    (ofType(hook.result.current, DiscountOrVoucherButton)[0]?.props.onOpen as () => void)();
    const win = ofType(hook.result.current, DiscountOrVoucherWindow)[0]!;
    expect(pressable(win, 'Add manual discount')?.props.disabled).toBe(true);
    expect(elements(win).find((el) => el.props['data-testid'] === 'one-discount-note')?.props.children).toBe(note);
    expect(elements(win).find((el) => el.props.placeholder === 'Promo code…')?.props.disabled).toBe(true);
  });

  it('a voucher’s refusal is drawn once: above the totals while closed, under the voucher entry while open', () => {
    const notice = React.createElement('p', { 'data-testid': 'zz-refusal' }, 'ZZ TEST refused');
    const entry = React.createElement('div', { 'data-testid': 'zz-voucher-entry' });
    const hook = renderHook(() => OrderSummary(summary({ voucher: entry, voucherNotice: notice })));
    const count = (tree: unknown) => elements(tree).filter((el) => el.props['data-testid'] === 'zz-refusal').length;
    const closed = hook.result.current;
    expect(count(closed)).toBe(1);
    expect(count(ofType(closed, DiscountOrVoucherWindow)[0])).toBe(0);
    (ofType(closed, DiscountOrVoucherButton)[0]?.props.onOpen as () => void)();
    const open = hook.result.current;
    const win = ofType(open, DiscountOrVoucherWindow)[0]!;
    expect(count(open)).toBe(1);
    expect(count(win)).toBe(1);
    const inside = elements(win).map((el) => el.props['data-testid']);
    expect(inside.indexOf('zz-voucher-entry')).toBeLessThan(inside.indexOf('zz-refusal'));
  });

  it('the fold button folds the column', () => {
    const folds: boolean[] = [];
    const tree = renderHook(() => OrderSummary(summary({ column: { folded: false, onFold: (next) => folds.push(next) } }))).result.current;
    const fold = elements(tree).find((el) => el.props['data-testid'] === 'order-fold')!;
    expect(fold.props['aria-label']).toBe('Fold the order panel');
    (fold.props.onClick as () => void)();
    expect(folds).toEqual([true]);
  });
});

describe('the F&B counter’s window', () => {
  const item = { id: 'juice', name: 'ZZ TEST Juice', price: 25, category: 'drinks' } as unknown as MenuItem;
  const lines: FnbOrderLine[] = [{ id: 'l-1', menuItem: item, qty: 2, selectedModifiers: [], lineTotal: 50 }];
  const taxBreakdown = { netSubtotal: 50, discountTotal: 0, serviceChargeTotal: 0, exclusiveTaxTotal: 0, inclusiveTaxTotal: 0, taxTotal: 0, categories: [], grandTotal: 50 };

  it('Scan staff benefit and Add manual discount each close the window before their own opens', () => {
    const asked: string[] = [];
    const hook = renderHook(() => FnbCart({
      wristband: null, lines, total: 50, manualDiscounts: [], manualAmounts: {}, taxBreakdown,
      onChangeQty: noop, onEditLine: noop, onClear: noop, onCheckout: noop, onSwitchTab: noop,
      onAddManualDiscount: () => asked.push('manual'), onRemoveManualDiscount: noop,
      onScanStaffBenefit: () => asked.push('benefit'),
      column: { folded: false, onFold: noop },
    } as Parameters<typeof FnbCart>[0]));
    for (const [press, said] of [['Scan staff benefit', 'benefit'], ['Add manual discount', 'manual']] as const) {
      (ofType(hook.result.current, DiscountOrVoucherButton)[0]?.props.onOpen as () => void)();
      const win = ofType(hook.result.current, DiscountOrVoucherWindow)[0]!;
      expect(win.props.open).toBe(true);
      (pressable(win, press)?.props.onClick as () => void)();
      expect(asked.at(-1)).toBe(said);
      expect(ofType(hook.result.current, DiscountOrVoucherWindow)[0]?.props.open).toBe(false);
    }
  });
});
