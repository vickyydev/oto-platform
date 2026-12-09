import React, { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { RefundModal } from '@/components/history/RefundModal';
import { usedGiftRefundBlock } from '@/components/history/SaleVoucherCodes';
import type { ApiIssuedVoucher } from '@/api/history';

/**
 * WALK 2, X4 — A GOLDEN TICKET SOLD FOR LATER, ITS CODE ALREADY USED.
 *
 * The refund window offered "Whole sale −฿1500" on such a sale with no word
 * that the ticket had been used. The platform refuses to pay it back as
 * unused, whole sale or by its item (`SOLD_VOUCHER_USED`, apps/api's
 * golden-ticket test); the window now says so first, in plain words with the
 * time it was used, and offers neither. Amount stays as it was. A ticket not
 * yet used refunds as before. Invented test data.
 */

Object.assign(globalThis, { React });

// The dialog's portal draws nothing in a static render: its content is drawn in place here.
vi.mock('@/components/ui/dialog', () => {
  const pass = ({ children }: { children?: ReactNode }) => createElement('div', null, children);
  return {
    Dialog: ({ open, children }: { open: boolean; children?: ReactNode }) => (open ? createElement('div', null, children) : null),
    DialogContent: pass, DialogHeader: pass, DialogTitle: pass, DialogDescription: pass,
  };
});

const GOLD = '0192f000-0000-7000-8000-0000000000a1';
const PLUSH = '0192f000-0000-7000-8000-0000000000b2';

const voucher = (over: Partial<ApiIssuedVoucher>): ApiIssuedVoucher => ({
  id: 'zz-v-1', code: 'TVZZTEST7Z4TN', definitionCode: 'GOLDEN', nameEn: 'Golden Ticket', productId: GOLD,
  status: 'redeemed', issuedAt: '2026-12-09T05:00:00.000Z', expiresAt: null, usedOnIssuingSale: false,
  redeemedAt: '2026-12-09T07:05:00.000Z', ...over,
});

const options = [
  { id: 'row-gold', productIds: [GOLD] },
  { id: 'row-plush', productIds: [PLUSH] },
];

describe('X4 — what the refund window knows', () => {
  it('a code used on another sale: the ticket named, when it was used, and its row', () => {
    const block = usedGiftRefundBlock([voucher({})], options)!;
    expect(block.lineIds).toEqual(['row-gold']);
    expect(block.notice).toMatch(/^The Golden Ticket sold on this sale \(code ending Z4TN\) was already used on .+\. It cannot be refunded as unused, so Whole sale and its item are off\. A manager can refund an amount instead\.$/);
    expect(block.notice).toMatch(/14:05/);
  });

  it('nothing said for an unused code, a void one, or one used by its own sale (sell and enter now)', () => {
    expect(usedGiftRefundBlock([voucher({ status: 'issued', redeemedAt: null })], options)).toBeNull();
    expect(usedGiftRefundBlock([voucher({ status: 'void' })], options)).toBeNull();
    expect(usedGiftRefundBlock([voucher({ usedOnIssuingSale: true })], options)).toBeNull();
    expect(usedGiftRefundBlock(undefined, options)).toBeNull();
  });
});

const markup = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

function dialog(usedGift: ReturnType<typeof usedGiftRefundBlock>, lines = [
  { id: 'row-gold', label: 'Golden Ticket', amount: 1500 },
  { id: 'row-plush', label: 'ZZ TEST Plush', amount: 300 },
]): string {
  return markup(createElement(RefundModal, {
    open: true, onOpenChange: () => {}, maxRefund: lines.reduce((s, l) => s + l.amount, 0), restorableCredit: 0,
    lines, reasons: ['Other'], operatorName: 'ZZ TEST Manager', onConfirm: () => {}, usedGift,
  }));
}

const button = (html: string, name: string) => new RegExp(`<button[^>]*>${name}</button>`).exec(html)?.[0] ?? '';

describe('X4 — the refund window', () => {
  it('says the ticket was used, shuts Whole sale and the used row, opens By item on the rest', () => {
    const html = dialog(usedGiftRefundBlock([voucher({})], options));
    expect(html).toContain('data-testid="refund-used-gift"');
    expect(html).toContain('was already used on');
    expect(button(html, 'Whole sale')).toContain('disabled=""');
    expect(button(html, 'Amount')).not.toContain('disabled=""');
    // By item is open, its used row off and marked, the other row pickable.
    const row = (label: string) => new RegExp(`<button([^>]*aria-pressed[^>]*)>((?:(?!</button>).)*${label}(?:(?!</button>).)*)</button>`).exec(html);
    expect(row('Golden Ticket')?.[1]).toContain('disabled=""');
    expect(row('Golden Ticket')?.[2]).toContain('>Used<');
    expect(row('ZZ TEST Plush')?.[1]).not.toContain('disabled=""');
  });

  it('a sale of the used ticket alone opens on Amount, the only refund left', () => {
    const html = dialog(usedGiftRefundBlock([voucher({})], [options[0]!]), [{ id: 'row-gold', label: 'Golden Ticket', amount: 1500 }]);
    expect(button(html, 'Whole sale')).toContain('disabled=""');
    expect(button(html, 'By item')).toContain('disabled=""');
    expect(html).toContain('Amount to refund');
  });

  it('an unused ticket: the window is as it was (Whole sale on, nothing said)', () => {
    const html = dialog(null);
    expect(html).not.toContain('refund-used-gift');
    expect(button(html, 'Whole sale')).not.toContain('disabled=""');
  });
});
