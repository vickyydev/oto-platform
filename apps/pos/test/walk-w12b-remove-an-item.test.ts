import { describe, expect, it } from 'vitest';
import type { ApiSaleDetail, SaleAdditionsRead } from '@/api/history';
import { addedItemRows, removeItemNote } from '@/lib/orderAddition';

/**
 * "REMOVE AN ITEM" LISTS WHAT CAN TRULY BE REMOVED. A line of several people
 * says plainly that the whole line is refunded (the refund takes no part of
 * such a line); a shop line of several units says the refund asks how many
 * (it already can); the items added to the order later are on the list, each
 * refunded from its own sale. Invented test data.
 */

const lines = [
  { id: 'l1', cartLineId: 'c-play', kind: 'kids', quantity: 1 },
  { id: 'l2', cartLineId: 'c-play', kind: 'adults_paid', quantity: 1 },
  { id: 'l3', cartLineId: 'c-solo', kind: 'kids', quantity: 1 },
  { id: 'l4', cartLineId: 'c-socks', kind: 'merch_item', quantity: 3 },
] as unknown as ApiSaleDetail['lines'];

describe('W12b — Remove an item', () => {
  it('a line of several people is refunded whole, and says so', () => {
    expect(removeItemNote({ id: 'c-play', amountSatang: 104_000 }, { lines }))
      .toBe('฿1040 · the whole line is refunded, all 2 people on it');
  });

  it('a line of one person, or with no people, is its price alone', () => {
    expect(removeItemNote({ id: 'c-solo', amountSatang: 69_000 }, { lines })).toBe('฿690');
    expect(removeItemNote({ id: 'c-other', amountSatang: 10_000 }, null)).toBe('฿100');
  });

  it('a shop line of several units: the refund asks how many', () => {
    const item = { id: 'c-socks', label: 'ZZ TEST Socks · 3 sold', amountSatang: 18_000, units: { sold: 3, returned: 0 } };
    expect(removeItemNote(item, { lines })).toBe('฿180 · 3 left: choose how many in the refund');
    expect(removeItemNote({ ...item, units: { sold: 3, returned: 2 } }, { lines })).toBe('฿180');
  });

  it('items added to the order later are listed, refunded from their own sale; a refunded addition is not', () => {
    const read: SaleAdditionsRead = {
      addedTo: null,
      added: [
        { saleId: 's-add', receiptNumber: 'ZZ-000025', status: 'finalised', finalisedAt: null, totalSatang: 10_000, refundedSatang: 0,
          items: [{ label: 'ZZ TEST Bracelet', quantity: 1 }] },
        { saleId: 's-gone', receiptNumber: 'ZZ-000026', status: 'refunded', finalisedAt: null, totalSatang: 5_000, refundedSatang: 5_000,
          items: [{ label: 'ZZ TEST Cap', quantity: 1 }] },
      ],
    };
    expect(addedItemRows(read)).toEqual([
      { key: 's-add:0', title: '1 × ZZ TEST Bracelet', note: 'Added on its own sale ZZ-000025: refund it from that sale in History.' },
    ]);
    expect(addedItemRows(null)).toEqual([]);
  });
});
