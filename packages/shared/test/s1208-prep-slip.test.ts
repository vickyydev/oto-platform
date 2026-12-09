import { describe, expect, it } from 'vitest';
import { salePrepDocument, salePrintDocumentOf, type SalePrintSnapshot } from '../src/index';

/**
 * SCRUM-1208 — what a sale's kitchen and bar slip document carries for the
 * slip a cook reads from the rail: the day, the till, who took the order, the
 * band's short code, that the order was on no wristband, a reprint's mark, and
 * a dish's options one by one. Every one is optional and added beside the
 * fields a box's older renderer reads, which keep their values.
 */

const line = (
  id: string,
  label: string,
  station: string,
  payload: Record<string, unknown> = {},
  quantity = 1,
): SalePrintSnapshot['lines'][number] => ({
  id,
  kind: 'fnb_item',
  label,
  quantity,
  grossSatang: 10_000,
  ticket: false,
  payload: { prepStation: station, pickupCode: '42', ...payload },
  stayHours: null,
  stayDurationLabel: null,
});

const snapshot = (over: Partial<SalePrintSnapshot> = {}): SalePrintSnapshot => ({
  saleId: 'sale-1',
  receiptNumber: 'T1-000001',
  at: '2026-12-09T12:42:00.000Z',
  timezone: 'Asia/Bangkok',
  operatorName: 'OTO',
  branchName: 'ZZ TEST Park',
  staffName: 'ZZ Tester',
  stationName: 'Till 1',
  memberNickname: null,
  lines: [
    line('l1', 'Cheeseburger', 'kitchen', { variant: { variantLabel: 'Double' }, modifiers: [{ optionName: 'Extra cheese' }, { optionName: 'No onions' }], note: 'well done' }, 2),
    line('l2', 'Margherita Pizza', 'kitchen'),
    line('l3', 'Iced Latte', 'bar', { modifiers: [{ optionName: 'No sugar' }] }),
  ],
  subtotalSatang: 0,
  grossSatang: 0,
  taxBreakdown: { rows: [] } as never,
  tenders: [],
  bands: [],
  orderChildren: [],
  bandHolder: { name: 'ZZ TEST Child', allergiesMedical: 'Peanuts', shortCode: 'PI1-8NJZGF' },
  note: 'Together, please',
  ...over,
});

describe('SCRUM-1208 — the kitchen and bar slip document', () => {
  it('carries the day, the till, the first name of who took it and the band beside the holder', () => {
    const doc = salePrepDocument(snapshot(), 'kitchen');
    expect(doc).toMatchObject({
      title: 'Kitchen',
      orderRef: '42',
      time: '19:42',
      holderName: 'ZZ TEST Child',
      allergiesMedical: 'Peanuts',
      orderNote: 'Together, please',
      date: '9 Dec',
      till: 'Till 1',
      takenBy: 'ZZ',
      bandCode: 'PI1-8NJZGF',
    });
    expect(doc).not.toHaveProperty('guestOrder');
    expect(doc).not.toHaveProperty('copy');
  });

  it("splits a dish's options into lines, and keeps them folded into the name for an older renderer", () => {
    const doc = salePrepDocument(snapshot(), 'kitchen');
    expect(doc.lines).toEqual([
      {
        qty: 2,
        name: 'Cheeseburger (Double, Extra cheese, No onions)',
        note: 'well done',
        dishName: 'Cheeseburger',
        options: ['Double', 'Extra cheese', 'No onions'],
      },
      // A dish with no options carries neither field: its line is as before.
      { qty: 1, name: 'Margherita Pizza', note: undefined },
    ]);
    expect(salePrepDocument(snapshot(), 'bar').lines).toEqual([
      { qty: 1, name: 'Iced Latte (No sugar)', note: undefined, dishName: 'Iced Latte', options: ['No sugar'] },
    ]);
  });

  it('says an order on no wristband is a guest order, and still names a member as before', () => {
    const guest = salePrepDocument(snapshot({ bandHolder: null }), 'kitchen');
    expect(guest.guestOrder).toBe(true);
    expect(guest.holderName).toBeUndefined();
    expect(guest).not.toHaveProperty('bandCode');
    const member = salePrepDocument(snapshot({ bandHolder: null, memberNickname: 'ZZ TEST Member' }), 'kitchen');
    expect(member.holderName).toBe('ZZ TEST Member');
    expect(member.guestOrder).toBe(true);
  });

  it('marks a reprint, and only a reprint, as a copy; the title stays as an older renderer prints it', () => {
    const request = { kind: 'kitchen_ticket' as const, subjectType: 'sale' as const, subjectId: 'sale-1' };
    const first = salePrintDocumentOf(snapshot(), request);
    const again = salePrintDocumentOf(snapshot(), request, true);
    expect(first?.data).not.toHaveProperty('copy');
    expect(again?.data).toMatchObject({ title: 'Kitchen', copy: true });
  });

  it('a snapshot from before SCRUM-1208 (no till, no band code) leaves those fields out', () => {
    const { stationName: _s, ...old } = snapshot({ bandHolder: { name: 'ZZ TEST Child', allergiesMedical: null } });
    const doc = salePrepDocument(old as SalePrintSnapshot, 'kitchen');
    expect(doc).not.toHaveProperty('till');
    expect(doc).not.toHaveProperty('bandCode');
    expect(doc.holderName).toBe('ZZ TEST Child');
    expect(salePrepDocument(snapshot({ staffName: null }), 'kitchen')).not.toHaveProperty('takenBy');
  });
});
