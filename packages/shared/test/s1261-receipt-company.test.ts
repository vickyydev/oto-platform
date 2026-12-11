import { describe, expect, it } from 'vitest';
import {
  endOfDayReceiptDocument, partyCancelReceiptDocument, partyDepositSlipCopy,
  partyDepositSlipDocument, receiptCompanyLines, refundReceiptDocument,
} from '../src/index';

const company = { legalName: 'ZZ TEST RECEIPT CO', taxBranchNumber: '00042', taxId: 'ZZ-TEST-TAX' };
const expected = ['ZZ TEST RECEIPT CO', 'Branch no. 00042', 'Tax ID ZZ-TEST-TAX'];
const place = { ...company, operatorName: null, branchName: null, staffName: null, timezone: 'Asia/Bangkok' };
const at = new Date('2026-12-11T05:00:00Z');

describe('SCRUM-1261 receipt company details', () => {
  it('leaves optional and legacy fields blank and preserves leading zeroes', () => {
    expect(receiptCompanyLines({})).toEqual([]);
    expect(receiptCompanyLines({ legalName: null, taxBranchNumber: '00000' })).toEqual(['Branch no. 00000']);
  });

  it('includes the same details on fixed and custom deposits and their stored copies', () => {
    const deposit = { ...place, partyTitle: 'ZZ TEST', bookingNumber: null, partyDate: '2026-12-11',
      partyStartTime: null, amountSatang: 100, methodLabel: 'Cash', tenderedSatang: 100, changeSatang: 0,
      reference: null, totalSatang: 200, paidSoFarSatang: 100, balanceSatang: 100, takenAt: at };
    for (const partyLines of [null, [{ name: 'ZZ TEST item', quantity: 1, totalSatang: 200 }]]) {
      const slip = partyDepositSlipDocument({ ...deposit, partyLines });
      expect(slip.data.taxInvoiceLines).toEqual(expected);
      expect(partyDepositSlipCopy(slip).data.taxInvoiceLines).toEqual(expected);
    }
  });

  it('includes the details on guest, drawer and reprinted refund and cancellation receipts', () => {
    const base = { ...place, at, reason: 'ZZ TEST', slices: [] };
    for (const drawerCopy of [false, true]) {
      for (const copy of [false, true]) {
        const refund = refundReceiptDocument({ ...base, drawerCopy, copy, refundNumber: null, originalReceiptNumber: null,
          lines: [], amountSatang: 100, saleGrossSatang: 100, saleTaxBreakdown: null, note: null, paidSatang: 100, refundedSoFarSatang: 100 });
        const cancel = partyCancelReceiptDocument({ ...base, drawerCopy, copy, bookingNumber: null, partyTitle: null,
          depositSatang: 100, handedBackSatang: 100, keptSatang: 0 });
        expect(refund.data.taxInvoiceLines?.slice(0, 3)).toEqual(expected);
        expect(cancel.data.taxInvoiceLines?.slice(0, 3)).toEqual(expected);
      }
    }
  });

  it('keeps the same company details on an end-of-day document and its copy', () => {
    for (const copy of [false, true]) {
      const doc = endOfDayReceiptDocument({ ...place, date: '2026-12-11', receiptNumber: null, closedAt: at,
        closedByName: null, lines: [], labelOf: channel => channel, countedSatang: 0, floatSatang: 0,
        floatLeftSatang: 0, totalExpectedSatang: 0, totalActualSatang: 0, totalDifferenceSatang: 0, override: null, copy });
      expect(doc.data.taxInvoiceLines?.slice(0, 3)).toEqual(expected);
    }
  });
});
