import { describe, expect, it } from 'vitest';
import { isZeroEntry, paperTicketsOf } from '../src/services/entry-undo';

/**
 * SCRUM-1203 — the undo of a ฿0 entry, its rules without a database: which
 * sale may be undone, and which lines were sold on a collected paper ticket
 * (recorded on the undo's audit record as handed back).
 */
describe('SCRUM-1203 — undo a ฿0 entry: the rules', () => {
  it('only a closed sale of ฿0 with nothing refunded', () => {
    expect(isZeroEntry({ status: 'finalised', grossSatang: 0, refundedSatang: 0 })).toBe(true);
    expect(isZeroEntry({ status: 'finalised', grossSatang: 1, refundedSatang: 0 })).toBe(false);
    expect(isZeroEntry({ status: 'refunded', grossSatang: 0, refundedSatang: 0 })).toBe(false);
    expect(isZeroEntry({ status: 'voided', grossSatang: 0, refundedSatang: 0 })).toBe(false);
    expect(isZeroEntry({ status: 'tendering', grossSatang: 0, refundedSatang: 0 })).toBe(false);
  });

  it('a line sold on a collected paper ticket is handed back; a line on a code or with no campaign is not', () => {
    const lines = [
      { id: 'l1', label: 'ZZ TEST Golden Ticket Entry', quantity: 1, payload: { campaign: { voucherCollected: true } } },
      { id: 'l2', label: 'ZZ TEST Golden Ticket Entry', quantity: 1, payload: { campaign: { voucherCollected: false, goldenByCode: true } } },
      { id: 'l3', label: 'Regular Socks', quantity: 1, payload: null },
    ];
    expect(paperTicketsOf(lines)).toEqual([{ saleLineId: 'l1', label: 'ZZ TEST Golden Ticket Entry', quantity: 1 }]);
  });
});
