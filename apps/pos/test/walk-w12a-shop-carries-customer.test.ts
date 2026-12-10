import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * "ADD TO THIS ORDER" AT THE SHOP CARRIES THE ORDER'S CUSTOMER OVER, as the
 * window says: the Shop opens on the order (no wristband to scan, no "continue
 * as guest"), the sale is written under the order's member, and the cart and
 * the confirmation name them rather than "Guest". The hand-over itself is
 * pinned in s1204-order-edit.test.ts.
 */
const src = (file: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', file), 'utf8');

describe('W12a — the Shop takes the order\'s customer', () => {
  const shop = src('pages/MerchStation.tsx');

  it('the hand-over with a customer opens the order stage, never the wristband scan', () => {
    const handoff = shop.slice(shop.indexOf('const handoff = takeShopAddition();'), shop.indexOf('const recordedPayments = useRecordedPaymentScope();'));
    expect(handoff).toContain('setOrderCustomer(handoff.customer ?? null);');
    expect(handoff).toContain("setStage('order');");
  });

  it('the sale is the member\'s, and a new sale forgets them', () => {
    expect(shop).toContain('memberId: orderCustomer?.memberId ?? null,');
    expect(shop).toContain('customerPhone: orderCustomer?.phone ?? null,');
    const reset = shop.slice(shop.indexOf('const resetOrder = () => {'), shop.indexOf('const resetOrder = () => {') + 1500);
    expect(reset).toContain('setOrderCustomer(null);');
  });

  it('the cart and the confirmation name the customer, "Guest" only without one', () => {
    expect(shop).toContain('customerName={orderCustomer?.name ?? null}');
    expect(src('components/merch/MerchCart.tsx')).toContain("{customerName || 'Guest sale'}");
    expect(src('components/merch/MerchConfirmation.tsx')).toContain("order.customerName ? ` • ${order.customerName}` : ' • Guest'");
  });

  it('History reads the member for the shop, and a failed read never stops the addition', () => {
    const edit = src('components/history/OrderEdit.tsx');
    expect(edit).toContain("destination === 'shop' && detail.sale.memberId");
    expect(edit).toContain('await membersApi.get(detail.sale.memberId).then((r) => apiMemberToMember(r.member), () => null)');
  });
});
