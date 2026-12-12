import { describe, expect, it } from 'vitest';
import {
  cartUnits,
  childPickupSaleId,
  computeTicketCartTotals,
  mintBandCode,
  planLedgerBands,
  priceCartLine,
  printsOnReceiptOnly,
  SOCKS_PRODUCT_CODES,
  salePrintDocumentOf,
  salePrintRequests,
  bandDayLabel,
  saleBandDocument,
  saleReceiptDocument,
  splitLedgerUnitMoney,
  ulidFromUuid,
  type PricingContext,
  type SalePrintSnapshot,
  type TaxConfigShape,
  type TicketCartLine,
} from '../src/index';

/**
 * THE ONE COMPOSER (offline plan §2.5, Round 4). A sale's receipt, bands, prep
 * tickets and item vouchers come out of one pure function over one snapshot,
 * which the platform feeds from the ledger and a box with no internet from
 * its own finalise. These cases pin what the documents say; the api suite
 * (`offline-selling.test.ts`) holds the two feeders to the same answer.
 */

const TZ = 'Asia/Bangkok';
const KEY = 'composer-test-band-key';

const snapshot = (over: Partial<SalePrintSnapshot> = {}): SalePrintSnapshot => ({
  saleId: '018f0000-0000-7000-8000-0000005a1e01',
  receiptNumber: 'T1-000043',
  at: '2026-09-30T07:05:00.000Z',
  timezone: TZ,
  operatorName: 'OTO',
  branchName: 'HKT Central',
  staffName: 'Nok',
  memberNickname: 'Mali',
  lines: [
    { id: 'l-kids', kind: 'kids', label: '2 Hours Play — Kids', quantity: 2, grossSatang: 70_000, ticket: true, payload: null, stayHours: 2, stayDurationLabel: '2 Hours' },
    { id: 'l-adult', kind: 'adults_paid', label: '2 Hours Play — Adults', quantity: 1, grossSatang: 0, ticket: true, payload: null, stayHours: 2, stayDurationLabel: '2 Hours' },
    { id: 'l-socks', kind: 'socks', label: 'Grip Socks', quantity: 2, grossSatang: 10_000, ticket: true, payload: null, stayHours: null, stayDurationLabel: null },
    {
      id: 'l-latte',
      kind: 'fnb_item',
      label: 'Latte',
      quantity: 1,
      grossSatang: 10_500,
      ticket: false,
      payload: { modifiers: [{ optionName: 'Oat' }], note: 'extra hot', prepStation: 'bar', pickupCode: '42' },
      stayHours: null,
      stayDurationLabel: null,
    },
  ],
  subtotalSatang: 90_500,
  grossSatang: 90_500,
  taxBreakdown: {
    netSubtotal: 84_579,
    discountTotal: 0,
    serviceChargeTotal: 0,
    exclusiveTaxTotal: 0,
    inclusiveTaxTotal: 5_921,
    taxTotal: 5_921,
    categories: [
      {
        category: 'tickets',
        base: 80_000,
        taxMode: 'inclusive',
        taxPercent: 7,
        tax: 5_234,
        taxName: 'VAT',
        taxRateId: 'vat',
        serviceCharge: 0,
        secondaryTaxMode: 'none',
        secondaryTax: 0,
      },
      {
        category: 'fnb',
        base: 10_500,
        taxMode: 'inclusive',
        taxPercent: 7,
        tax: 687,
        taxName: 'VAT',
        taxRateId: 'vat',
        serviceCharge: 0,
        secondaryTaxMode: 'none',
        secondaryTax: 0,
      },
    ],
    grandTotal: 90_500,
  } as never,
  tenders: [{ method: 'cash', last4: null, amountSatang: 90_500, tenderedSatang: 100_000, changeSatang: 9_500 }],
  bands: [
    {
      id: '018f0000-0000-7000-8000-0000000b0001',
      kind: 'kid',
      code: mintBandCode('T1', ulidFromUuid('018f0000-0000-7000-8000-0000000b0001'), KEY),
      saleLineId: 'l-kids',
      entryStartedAt: '2026-09-30T07:05:00.000Z',
      childName: 'Ploy',
      allergies: 'Peanuts',
      medicalNotes: 'Inhaler',
      dietary: 'No dairy',
    },
    {
      id: '018f0000-0000-7000-8000-0000000b0002',
      kind: 'adult',
      code: mintBandCode('T1', ulidFromUuid('018f0000-0000-7000-8000-0000000b0002'), KEY),
      saleLineId: 'l-adult',
      entryStartedAt: '2026-09-30T07:05:00.000Z',
      childName: null,
      allergies: null,
      medicalNotes: null,
      dietary: null,
    },
  ],
  orderChildren: [{ name: 'Ploy', allergies: 'Peanuts', medicalNotes: null }],
  note: 'Birthday table',
  ...over,
});

describe('the receipt', () => {
  it('includes the configured receipt company on both the original and the copy', () => {
    const sale = snapshot({ legalName: 'ZZ TEST RECEIPT CO', taxBranchNumber: '00042', taxId: 'ZZ-TEST-TAX' });
    for (const copy of [false, true]) {
      expect(saleReceiptDocument(sale, copy).taxInvoiceLines?.slice(3, 6))
        .toEqual(['ZZ TEST RECEIPT CO', 'Branch no. 00042', 'Tax ID ZZ-TEST-TAX']);
    }
  });

  it('prints each admission’s own duration on the first receipt and every copy', () => {
    const base = snapshot();
    const [child, adult, socks] = base.lines;
    const lines = [
      { ...child!, label: 'Kids', stayDurationLabel: '1 Hour', stayHours: 1 },
      { ...adult!, label: 'Adults', stayDurationLabel: null, stayHours: 2 },
      { ...adult!, kind: 'adults_free', label: 'Adults (free)', stayDurationLabel: 'Full Day', stayHours: null },
      { ...child!, label: '2 Hours Play — Kids' },
      { ...adult!, label: 'Adults', stayHours: null, stayDurationLabel: null, packageName: null },
      { ...socks!, stayDurationLabel: 'Full Day' },
    ];
    for (const copy of [false, true]) {
      const receipt = saleReceiptDocument({ ...base, lines }, copy);
      expect(receipt.lines.map(row => row.name)).toEqual([
        'Kids · 1 Hour', 'Adults · 2 hours', 'Adults (free) · Full Day', '2 Hours Play — Kids', 'Adults', 'Grip Socks',
      ]);
      expect(receipt.lines.map(row => row.qty)).toEqual(lines.map(line => line.quantity));
    }
  });

  it('issues one opaque lookup for a numbered child-only sale and reproduces it on reprint', () => {
    const base = snapshot();
    const walkIn = base.lines[0]!;
    const kids = { ...walkIn, payload: { doorChoice: { service: 'drop_off' } } };
    const adult = base.lines[1]!;
    const food = base.lines[3]!;
    const receipt = (lines: typeof base.lines, copy = false) => saleReceiptDocument({ ...base, lines }, copy);
    expect(receipt([walkIn, food]).childPickupReference).toBeUndefined();
    const reference = receipt([kids, food]).childPickupReference!;
    expect(childPickupSaleId(reference)).toBe(base.saleId);
    expect(receipt([kids, food], true).childPickupReference).toBe(reference);
    expect(receipt([kids, adult]).childPickupReference).toBeUndefined();
    expect(receipt([kids, { ...adult, kind: 'adults_free' }]).childPickupReference).toBeUndefined();
    expect(receipt([food]).childPickupReference).toBeUndefined();
    expect(saleReceiptDocument({ ...base, lines: [kids], receiptNumber: null }).childPickupReference).toBeUndefined();
    expect(childPickupSaleId(reference + '/')).toBeNull();
    expect(childPickupSaleId(base.saleId)).toBeNull();
  });
  it('prints the same nanny pickup reference on both copies and uses care hours even with an accompanying adult', () => {
    const base = snapshot();
    const kid = { ...base.lines[0]!, quantity: 1, payload: { doorChoice: { service: 'nanny', arrival: 'later', nannyHours: 1 } } };
    for (const kind of ['adults_free', 'adults_paid']) {
      const sale = { ...base, lines: [kid, { ...base.lines[1]!, kind }] };
      const receipt = saleReceiptDocument(sale);
      expect(childPickupSaleId(receipt.childPickupReference!)).toBe(base.saleId);
      expect(receipt.childPickupTimes).toEqual(['1 hour after entry']);
      expect(saleReceiptDocument(sale, true).childPickupReference).toBe(receipt.childPickupReference);
      expect(saleReceiptDocument({ ...sale, receiptNumber: null }).childPickupReference).toBeUndefined();
    }
  });

  it('includes only the cared-for band on an admission reprint, and requires a real stay on a separate fee receipt', () => {
    const base = snapshot();
    const stay = { service: 'nanny' as const, checkedInAt: '2026-09-30T08:00:00Z', scheduledFor: null, bookedMinutes: 60 };
    const child = base.bands[0]!;
    const bands = [{ ...child, supervisionBadge: 'NANNY' as const, pickupStay: stay }, { ...child, id: 'sibling', entryStartedAt: null }];
    const original = saleReceiptDocument({ ...base, bands }, true);
    expect(childPickupSaleId(original.childPickupReference!)).toBe(base.saleId);
    expect(original.childPickupTimes).toEqual(['16:00 (30 Sep)']);
    const fee = { ...base.lines[0]!, kind: 'service_fee', ticket: false, quantity: 1, label: 'Nanny (1 hour)' };
    expect(saleReceiptDocument({ ...base, lines: [fee], bands: [] }).childPickupReference).toBeUndefined();
    const addition = saleReceiptDocument({ ...base, lines: [{ ...fee, pickupStay: stay }], bands: [] });
    expect(childPickupSaleId(addition.childPickupReference!)).toBe(base.saleId);
    expect(addition.childPickupTimes).toEqual(original.childPickupTimes);
  });

  it('prints a pickup estimate before entry and each recorded due time after entry in branch time', () => {
    const base = snapshot();
    const kid = { ...base.lines[0]!, quantity: 1, stayHours: 1, payload: { doorChoice: { service: 'drop_off', arrival: 'now' } } };
    const receipt = (lines: typeof base.lines) => saleReceiptDocument({ ...base, lines });
    expect(receipt([kid]).childPickupTimes).toEqual(['Estimated 15:05 (30 Sep) - 1 hour after entry']);
    const stay = { checkedInAt: '2026-09-30T16:50:00Z', bookedMinutes: 90, scheduledFor: null };
    expect(receipt([{ ...kid, pickupStay: stay }, { ...kid, id: 'another', pickupStay: { ...stay, bookedMinutes: 60 } }]).childPickupTimes)
      .toEqual(['Child 1: 01:20 (1 Oct)', 'Child 2: 00:50 (1 Oct)']);
    expect(receipt([{ ...kid, payload: { doorChoice: { service: 'drop_off', arrival: 'later' } } }]).childPickupTimes)
      .toEqual(['1 hour after entry']);
  });
  it('is the abbreviated tax invoice, with the ledger’s lines, the change, the short band codes and what is owed', () => {
    const receipt = saleReceiptDocument(snapshot());
    expect(receipt.title).toBe('Receipt');
    expect(receipt.taxInvoiceLines).toEqual([
      'ใบกำกับภาษีอย่างย่อ',
      'ABBREVIATED TAX INVOICE',
      'OTO · HKT Central',
      'VAT included',
    ]);
    expect(receipt.receiptNumber).toBe('T1-000043');
    expect(receipt.dateTime).toBe('2026-09-30 14:05');
    expect(receipt.staffName).toBe('Nok');
    expect(receipt.lines.map((l) => [l.qty, l.name, l.price])).toEqual([
      [2, '2 Hours Play — Kids', '฿700'],
      [1, '2 Hours Play — Adults', '฿0'],
      [2, 'Grip Socks', '฿100'],
      [1, 'Latte (Oat)', '฿105'],
    ]);
    expect(receipt.tenders).toEqual([
      { label: 'Cash', amount: '฿905' },
      { label: 'Cash tendered', amount: '฿1,000' },
      { label: 'Change', amount: '฿95' },
    ]);
    expect(receipt.bandCodes).toBeUndefined();
    expect(receipt.creditGrants).toEqual(['2× Grip Socks to collect']);
    expect(receipt.orderNote).toBe('Birthday table');
    expect(receipt.vat).toBe('฿59.21');
  });

  it('says it is a copy when one is asked for, and never prints a signed band code', () => {
    const copy = saleReceiptDocument(snapshot(), true);
    expect(copy.title).toBe('Receipt (copy)');
    expect(JSON.stringify(copy)).not.toContain(snapshot().bands[0]!.code);
  });

  it('SCRUM-527: lists each discount under the subtotal as History words it, and none when there are none', () => {
    expect(saleReceiptDocument(snapshot()).discounts).toBeUndefined();
    const receipt = saleReceiptDocument({
      ...snapshot(),
      discounts: [
        { kind: 'promo', label: 'SONGKRAN', targetLabel: null, amountSatang: 10000, reason: null, note: null, appliedByName: null },
        { kind: 'manual', label: null, targetLabel: 'Kids', amountSatang: 5050, reason: 'Birthday', note: 'staff family', appliedByName: 'Nok' },
        { kind: 'manual', label: null, targetLabel: null, amountSatang: 3000, reason: 'Staff benefit', note: null, appliedByName: null },
        { kind: 'promo', label: null, targetLabel: null, amountSatang: 0, reason: null, note: null, appliedByName: null },
      ],
    });
    expect(receipt.discounts).toEqual([
      { label: 'SONGKRAN', amount: '−฿100' },
      { label: 'Discount · Kids', amount: '−฿50.50', detail: 'Birthday — staff family · by Nok' },
      { label: 'Discount', amount: '−฿30', detail: 'Staff benefit' },
      { label: 'Promo', amount: '−฿0' },
    ]);
  });

  it('carries each wallet’s credit — figure, QR, holder, band — and none when the sale granted none', () => {
    expect(saleReceiptDocument(snapshot()).creditVouchers).toBeUndefined();
    expect(saleReceiptDocument({ ...snapshot(), credits: [] }).creditVouchers).toBeUndefined();
    const receipt = saleReceiptDocument({
      ...snapshot(),
      credits: [
        { creditSatang: 35_000, qrCode: 'QR-7KMQ4XB9TZ2D5HVR8NWC', holderName: 'Walk-in guest', bandShortCode: 'T1-A7K3M1' },
        { creditSatang: 130_050, qrCode: null, holderName: null, bandShortCode: null },
      ],
    });
    expect(receipt.creditVouchers).toEqual([
      { balance: '฿350', qrCode: 'QR-7KMQ4XB9TZ2D5HVR8NWC', holderName: 'Walk-in guest', bandCode: 'T1-A7K3M1' },
      { balance: '฿1,300.50' },
    ]);
  });
});

describe('the bands, the prep ticket and the voucher', () => {
  it('a kids band carries the allergy line and how long the band admits, and no name', () => {
    const s = snapshot();
    const kid = saleBandDocument(s, s.bands[0]!);
    expect(kid).toEqual({
      duration: '2 Hours · valid until 16:05',
      // SCRUM-1109 — the band's own lines, beside the old `duration`.
      plan: '2 Hours',
      date: 'Printed 14:05 · 30 Sep',
      printedTime: 'Printed 14:05',
      ticketTiming: { bandId: s.bands[0]!.id, timezone: TZ, stayHours: 2, extraMinutes: 0, entryStartedAt: s.at },
      timeRange: '14:05 – 16:05',
      dietaryRequirement: 'No dairy',
      allergy: 'Peanuts; Inhaler',
      bandCode: s.bands[0]!.code,
      shortCode: expect.stringMatching(/^T1-/),
    });
    const adult = saleBandDocument(s, s.bands[1]!);
    expect(adult.allergy).toBeUndefined();
  });

  it('SCRUM-1109 — no band carries a name, the nanny’s name, the adult’s number or the receipt number', () => {
    // The owner, 1 December 2026: "remove the name and nanny name an tel number".
    // Not sent, so a box whose renderer still draws them prints none either.
    const s = snapshot({ customerPhone: '+66812345678' });
    const nanny = { ...s.bands[0]!, supervisionBadge: 'NANNY' as const, nannyName: 'Fon' };
    const bands = [s.bands[0]!, nanny, s.bands[1]!];
    for (const band of bands) {
      const doc = saleBandDocument({ ...s, bands }, band) as Record<string, unknown>;
      for (const key of ['holderName', 'assignedNannyName', 'guardianPhone', 'reference']) {
        expect(doc, `${band.kind} band: ${key}`).not.toHaveProperty(key);
      }
      const words = JSON.stringify(doc);
      for (const gone of ['Ploy', 'Mali', 'Fon', '+66', 'T1-000043']) expect(words).not.toContain(gone);
    }
    expect(saleBandDocument({ ...s, bands }, { ...nanny, nannyNickname: 'ZZ TEST Fon' }).nannyNickname).toBe('ZZ TEST Fon');
    expect(saleBandDocument({ ...s, bands }, nanny).nannyNickname).toBeUndefined();
    // The care badge stays.
    expect(saleBandDocument({ ...s, bands }, nanny).supervisionMode).toBe('NANNY');
    // The document the box and the platform both print from carries none of them either.
    const printed = salePrintDocumentOf(s, { kind: 'kids_wristband', subjectType: 'band', subjectId: s.bands[0]!.id });
    expect(printed?.data).not.toHaveProperty('guardianPhone');
    expect(printed?.data).not.toHaveProperty('holderName');
  });

  describe('SCRUM-1109 — the plan, the day and the window', () => {
    const withPackage = (over: Partial<SalePrintSnapshot> = {}) => {
      const s = snapshot(over);
      return { ...s, lines: s.lines.map((l) => (l.ticket && l.stayHours ? { ...l, packageName: '2 Hours Play' } : l)) };
    };

    it('the plan is the ticket package as sold, else the stay label', () => {
      const s = withPackage();
      expect(saleBandDocument(s, s.bands[0]!).plan).toBe('2 Hours Play');
      expect(saleBandDocument(s, s.bands[1]!).plan).toBe('2 Hours Play');
      expect(saleBandDocument(snapshot(), snapshot().bands[0]!).plan).toBe('2 Hours');
    });

    it('reprints the same unused QR with a fresh estimate, then keeps the confirmed entry window', () => {
      const s = withPackage();
      const waiting = { ...s.bands[0]!, issuedAt: '2026-10-02T07:15:00Z', entryStartedAt: null };
      const first = saleBandDocument(s, waiting, new Date('2026-10-02T07:15:00Z'));
      expect(first).toMatchObject({ date: 'Printed 14:15 · 2 Oct', duration: '2 Hours from entry', timeRange: 'Est. end 16:15' });
      const later = saleBandDocument(s, waiting, new Date('2026-10-02T07:40:00Z'));
      expect(later).toMatchObject({ printedTime: 'Printed 14:40', timeRange: 'Est. end 16:40', bandCode: first.bandCode });
      expect(saleBandDocument(s, { ...waiting, entryStartedAt: '2026-10-02T07:50:00Z' }, new Date('2026-10-02T08:10:00Z')))
        .toMatchObject({ date: 'Printed 15:10 · 2 Oct', timeRange: '14:50 – 16:50', bandCode: first.bandCode });
    });

    it('estimates across midnight with paid extra time for an old snapshot with no entry information', () => {
      const s = withPackage();
      const band = { ...s.bands[0]!, entryStartedAt: undefined, extraMinutes: 30 };
      expect(saleBandDocument(s, band, new Date('2026-12-11T16:15:00Z'))).toMatchObject({
        date: 'Printed 23:15 · 11 Dec', timeRange: 'Est. end 01:45 · 12 Dec',
      });
      const untimed = { ...s, lines: s.lines.map(line => ({ ...line, stayHours: null })) };
      expect(saleBandDocument(untimed, band).timeRange).toBe('Starts at entry');
    });

    it('an Add time moves the window and says so on the plan; the old duration still reads as it did', () => {
      const s = withPackage();
      const band = { ...s.bands[0]!, extraMinutes: 60 };
      const doc = saleBandDocument({ ...s, bands: [band, s.bands[1]!] }, band);
      expect(doc.plan).toBe('2 Hours Play + 1 hour');
      expect(doc.timeRange).toBe('14:05 – 17:05');
      expect(doc.duration).toBe('2 Hours + 1 hour · valid until 17:05');
    });

    it('a ticket with no stay hours prints the time it started from', () => {
      const s = snapshot();
      const lines = s.lines.map((l) => (l.id === 'l-kids' ? { ...l, stayHours: null, stayDurationLabel: 'Day pass' } : l));
      const doc = saleBandDocument({ ...s, lines }, s.bands[0]!);
      expect(doc.timeRange).toBe('From 14:05');
      expect(doc.plan).toBe('Day pass');
    });

    it('the print date uses the branch’s zone regardless of the machine clock zone', () => {
      // 17:30 UTC on the 30th is 00:30 on 1 October in Bangkok.
      const s = snapshot({ at: '2026-09-30T17:30:00.000Z' });
      expect(saleBandDocument(s, s.bands[0]!).date).toBe('Printed 00:30 · 1 Oct');
      expect(bandDayLabel('2026-12-01')).toBe('1 Dec');
      expect(bandDayLabel('2027-01-31')).toBe('31 Jan');
      expect(bandDayLabel('not a date')).toBe('not a date');
    });
  });

  it('asks for the receipt, the kids bands, the adult bands, the vouchers, then each prep station — in that order', () => {
    const s = snapshot({
      lines: [
        ...snapshot().lines,
        { id: 'l-locker', kind: 'addon', label: 'Locker Rental', quantity: 1, grossSatang: 5_000, ticket: true, payload: null, stayHours: null, stayDurationLabel: null },
      ],
    });
    expect(salePrintRequests(s).map((r) => [r.kind, r.subjectType, r.subjectId])).toEqual([
      ['receipt', 'sale', s.saleId],
      ['kids_wristband', 'band', s.bands[0]!.id],
      ['adult_wristband', 'band', s.bands[1]!.id],
      ['item_voucher', 'sale_line', 'l-locker'],
      ['bar_ticket', 'sale', s.saleId],
    ]);
    const bar = salePrintDocumentOf(s, { kind: 'bar_ticket', subjectType: 'sale', subjectId: s.saleId });
    expect(bar).toMatchObject({
      kind: 'bar_ticket',
      data: {
        title: 'Bar',
        orderRef: '42',
        time: '14:05',
        holderName: 'Mali',
        allergiesMedical: 'Ploy: Peanuts',
        lines: [{ qty: 1, name: 'Latte (Oat)', note: 'extra hot' }],
        orderNote: 'Birthday table',
      },
    });
    const voucher = salePrintDocumentOf(s, { kind: 'item_voucher', subjectType: 'sale_line', subjectId: 'l-locker' });
    expect(voucher).toEqual({ kind: 'item_voucher', data: { label: 'Locker Rental', quantity: 1 } });
  });
});

describe('SCRUM-765 — socks are on the receipt only', () => {
  /** Two kids, one adult, two pairs of socks, a free ice cream from a promo code, and an F&B latte. */
  const withFreeItem = (): SalePrintSnapshot =>
    snapshot({
      lines: [
        ...snapshot().lines,
        { id: 'l-cone', kind: 'promo_item', label: 'Ice Cream Cone', quantity: 1, grossSatang: 0, ticket: true, payload: null, stayHours: null, stayDurationLabel: null },
      ],
    });

  it('queues the receipt and the bands but no socks slip, while a free item keeps its slip', () => {
    const s = withFreeItem();
    expect(salePrintRequests(s).map((r) => [r.kind, r.subjectId])).toEqual([
      ['receipt', s.saleId],
      ['kids_wristband', s.bands[0]!.id],
      ['adult_wristband', s.bands[1]!.id],
      ['item_voucher', 'l-cone'],
      ['bar_ticket', s.saleId],
    ]);
    const slips = salePrintRequests(s).filter((r) => r.kind === 'item_voucher');
    expect(slips.map((r) => r.subjectId)).not.toContain('l-socks');
    expect(salePrintDocumentOf(s, slips[0]!)).toEqual({
      kind: 'item_voucher',
      data: { label: 'Ice Cream Cone', quantity: 1 },
    });
  });

  it('a socks-only ticket sale queues the receipt and its bands and nothing else', () => {
    const s = snapshot({ lines: snapshot().lines.filter((l) => l.kind !== 'fnb_item') });
    expect(salePrintRequests(s).map((r) => r.kind)).toEqual(['receipt', 'kids_wristband', 'adult_wristband']);
  });

  it('keeps the socks on the receipt as they were: their priced line and their row to collect', () => {
    const receipt = saleReceiptDocument(withFreeItem());
    expect(receipt.lines.map((l) => [l.qty, l.name, l.price])).toContainEqual([2, 'Grip Socks', '฿100']);
    expect(receipt.creditGrants).toEqual(['2× Grip Socks to collect', '1× Ice Cream Cone to collect']);
  });

  it('a socks slip queued before the change still reprints with the socks it was printed for', () => {
    const s = withFreeItem();
    expect(salePrintDocumentOf(s, { kind: 'item_voucher', subjectType: 'sale_line', subjectId: 'l-socks' }, true)).toEqual({
      kind: 'item_voucher',
      data: { label: 'Grip Socks', quantity: 2 },
    });
  });

  it('socks picked from the add-ons — Regular or Grip, by catalogue code — print on the receipt only too', () => {
    const s = snapshot({
      lines: [
        ...snapshot().lines.filter((l) => l.kind !== 'socks' && l.kind !== 'fnb_item'),
        { id: 'l-addon-socks', kind: 'addon', label: 'Regular Socks', quantity: 2, grossSatang: 10_000, ticket: true, payload: null, stayHours: null, stayDurationLabel: null, productCode: 'AO-SOCKS' },
        { id: 'l-grip-socks', kind: 'addon', label: 'Grip Socks', quantity: 1, grossSatang: 8_000, ticket: true, payload: null, stayHours: null, stayDurationLabel: null, productCode: 'AO-GRIPSOCKS' },
        { id: 'l-locker', kind: 'addon', label: 'Locker Rental', quantity: 1, grossSatang: 10_000, ticket: true, payload: null, stayHours: null, stayDurationLabel: null, productCode: 'AO-LOCKER' },
      ],
    });
    expect(SOCKS_PRODUCT_CODES).toEqual(['AO-SOCKS', 'AO-GRIPSOCKS']);
    expect(salePrintRequests(s).map((r) => [r.kind, r.subjectId])).toEqual([
      ['receipt', s.saleId],
      ['kids_wristband', s.bands[0]!.id],
      ['adult_wristband', s.bands[1]!.id],
      ['item_voucher', 'l-locker'],
    ]);
    const receipt = saleReceiptDocument(s);
    expect(receipt.lines.map((l) => [l.qty, l.name, l.price])).toContainEqual([2, 'Regular Socks', '฿100']);
    expect(receipt.lines.map((l) => [l.qty, l.name, l.price])).toContainEqual([1, 'Grip Socks', '฿80']);
    expect(receipt.creditGrants).toEqual([
      '2× Regular Socks to collect',
      '1× Grip Socks to collect',
      '1× Locker Rental to collect',
    ]);
  });

  it('names socks by kind or catalogue code, never by the label: an add-on called socks with another code keeps its slip', () => {
    const s = snapshot({
      lines: [
        ...snapshot().lines.filter((l) => l.kind !== 'fnb_item'),
        { id: 'l-addon-socks', kind: 'addon', label: 'Grip Socks', quantity: 1, grossSatang: 5_000, ticket: true, payload: null, stayHours: null, stayDurationLabel: null, productCode: 'AO-TOWEL' },
      ],
    });
    expect(printsOnReceiptOnly(s.lines.find((l) => l.id === 'l-socks')!)).toBe(true);
    expect(printsOnReceiptOnly(s.lines.find((l) => l.id === 'l-addon-socks')!)).toBe(false);
    const slips = salePrintRequests(s).filter((r) => r.kind === 'item_voucher');
    expect(slips.map((r) => r.subjectId)).toEqual(['l-addon-socks']);
    expect(salePrintDocumentOf(s, slips[0]!)).toEqual({ kind: 'item_voucher', data: { label: 'Grip Socks', quantity: 1 } });
    // The receipt still counts both as one row to collect, as it always has.
    expect(saleReceiptDocument(s).creditGrants).toEqual(['3× Grip Socks to collect']);
  });
});

describe('the ledger’s lines, shared with the box', () => {
  const TAX: TaxConfigShape = {
    rates: [{ id: 'vat', name: 'VAT', percent: 7 }],
    categoryRules: [{ category: 'tickets', taxRateId: 'vat', taxMode: 'inclusive' }],
    discountPlacement: 'before_tax',
  } as TaxConfigShape;
  const ctx: PricingContext = { mode: 'weekday', socks: { addOnId: 'a-socks', price: 5_000, label: 'Socks' } };

  it('splits each category’s money across its units so the parts sum back exactly', () => {
    const line: TicketCartLine = {
      id: 'line-1',
      packageId: 'pkg',
      package: { prices: { tourist: { weekday: 33_333, weekend: 40_000 } }, adultRules: null as never },
      tier: 'tourist',
      kids: 3,
      adults: 1,
      socks: 2,
      addOns: [],
      lineTotal: 0,
    };
    line.lineTotal = priceCartLine(line, ctx);
    const totals = computeTicketCartTotals([line], [], [], TAX, ctx);
    const units = cartUnits([line], ctx);
    const money = splitLedgerUnitMoney(units, totals);
    expect(money.reduce((sum, m) => sum + m.gross, 0)).toBe(totals.taxBreakdown.grandTotal);
    expect(money.reduce((sum, m) => sum + m.taxInclusive, 0)).toBe(totals.taxBreakdown.inclusiveTaxTotal);
  });

  it('plans one kids band per child and one adult band per adult, free adults included, in cart order', () => {
    const plan = planLedgerBands([
      { id: 'k1', cartLineId: 'a', kind: 'kids', ticket: true, kidCount: 2, adultCount: 2, freeAdultCount: 0 },
      { id: 'p1', cartLineId: 'a', kind: 'adults_paid', ticket: true, kidCount: 2, adultCount: 2, freeAdultCount: 0 },
      { id: 'f1', cartLineId: 'a', kind: 'adults_free', ticket: true, kidCount: 2, adultCount: 2, freeAdultCount: 1 },
      { id: 'x1', cartLineId: 'b', kind: 'fnb_item', ticket: false, kidCount: 0, adultCount: 0, freeAdultCount: 0 },
    ]);
    expect(plan.map((p) => [p.kind, p.saleLineId])).toEqual([
      ['kid', 'k1'],
      ['kid', 'k1'],
      ['adult', 'p1'],
      ['adult', 'p1'],
    ]);
  });
});

it('keeps the receipt and pickup number for every combination of food service options', () => {
  const source = snapshot().lines.find(line => line.kind === 'fnb_item')!;
  for (const takeaway of [false, true]) {
    for (const noServe of [false, true]) {
      const order = snapshot({ lines: ['kitchen', 'bar'].map(prepStation => ({
        ...source, id: prepStation, payload: { ...source.payload, prepStation, pickupCode: '5', takeaway, noServe },
      })), bands: [] });
      const jobs = salePrintRequests(order).map(j => j.kind);
      expect(jobs).toContain('receipt');
      expect(jobs.includes('kitchen_ticket')).toBe(!noServe);
      expect(jobs.includes('bar_ticket')).toBe(!noServe);
      expect(saleReceiptDocument(order).foodPickupLabel).toBe(takeaway ? 'TAKEAWAY - #5' : 'Pick-up #5');
      if (noServe) expect(salePrintDocumentOf(order, { kind: 'bar_ticket', subjectType: 'sale', subjectId: order.saleId }, true)).toBeNull();
    }
  }
});
