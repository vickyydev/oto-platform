import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { reprintOptions, type ApiIssuedVoucher } from '@/api/history';
import { SaleVoucherCodes, voucherStateText } from '@/components/history/SaleVoucherCodes';

/**
 * HISTORY SHOWS A SOLD GOLDEN TICKET'S CODE. The sale's detail lists each code
 * it sold and where it stands; the Reprint window's receipt row says the code
 * prints with it; a ticket used by its own sale shows as used, with no code.
 * Invented test data.
 */

Object.assign(globalThis, { React });

const markup = (el: React.ReactElement) =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');

const voucher = (over: Partial<ApiIssuedVoucher>): ApiIssuedVoucher => ({
  id: '018f0000-0000-7000-8000-0000000000b1',
  code: 'TVZZTEST0009',
  definitionCode: 'GOLDEN_TICKET',
  nameEn: 'Golden Ticket',
  productId: null,
  status: 'issued',
  issuedAt: '2026-12-09T10:00:00.000Z',
  expiresAt: null,
  usedOnIssuingSale: false,
  ...over,
});

const detail = (issuedVouchers?: ApiIssuedVoucher[]) => ({
  lines: [], bands: [], printJobs: [], pickupCode: null, ...(issuedVouchers ? { issuedVouchers } : {}),
}) as unknown as Parameters<typeof reprintOptions>[0];

describe('W9 — a sold Golden Ticket on History', () => {
  it('the detail shows the code and that it is not used yet', () => {
    const html = markup(createElement(SaleVoucherCodes, { vouchers: [voucher({})] }));
    expect(html).toContain('TVZZTEST0009');
    expect(html).toContain('Not used yet');
    expect(html).toContain('Reprint → Full receipt prints it again');
  });

  it('a ticket used on its own sale shows as used, with no code', () => {
    const html = markup(createElement(SaleVoucherCodes, { vouchers: [voucher({ status: 'redeemed', usedOnIssuingSale: true })] }));
    expect(html).toContain('Bought and used on this sale');
    expect(html).not.toContain('TVZZTEST0009');
    expect(html).not.toContain('prints it again');
  });

  it('the states read plainly', () => {
    expect(voucherStateText(voucher({ status: 'redeemed' }))).toBe('Used');
    expect(voucherStateText(voucher({ status: 'void' }))).toBe('No longer valid');
    expect(voucherStateText(voucher({ status: 'expired' }))).toBe('Expired');
  });

  it('nothing when the sale sold no code', () => {
    expect(markup(createElement(SaleVoucherCodes, { vouchers: [] }))).toBe('');
    expect(markup(createElement(SaleVoucherCodes, { vouchers: undefined }))).toBe('');
  });

  it('the Reprint window names the code on the receipt row; a used one is not named', () => {
    expect(reprintOptions(detail([voucher({})]), 'ticket')[0]).toEqual({
      kind: 'receipt', label: 'Full receipt', sublabel: 'with Golden Ticket TVZZTEST0009',
    });
    expect(reprintOptions(detail([voucher({ usedOnIssuingSale: true, status: 'redeemed' })]), 'ticket')[0]).toEqual({
      kind: 'receipt', label: 'Full receipt',
    });
    expect(reprintOptions(detail(), 'merch')[0]).toEqual({ kind: 'merch_receipt', label: 'Full receipt' });
  });
});
