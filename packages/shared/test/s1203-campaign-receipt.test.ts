import { describe, expect, it } from 'vitest';
import { TicketCampaignSchema, saleReceiptDocument, type SalePrintSnapshot } from '../src/index';

/**
 * SCRUM-1203 — a campaign ticket sold against a physical voucher (the Thai Kid
 * Voucher, the Golden Ticket entry) prints a line telling staff to attach the
 * collected voucher to the receipt; any other ticket prints as before.
 */

const ticketLine = (payload: SalePrintSnapshot['lines'][number]['payload']): SalePrintSnapshot['lines'][number] => ({
  id: 'l-kids', kind: 'kids', label: 'Thai Kid Voucher 2 Hours', quantity: 1, grossSatang: 20_000,
  ticket: true, payload, stayHours: 2, stayDurationLabel: '2 Hours',
});

const snapshot = (lines: SalePrintSnapshot['lines']): SalePrintSnapshot => ({
  saleId: '018f0000-0000-7000-8000-0000005a1e03',
  receiptNumber: 'T1-000045',
  at: '2026-12-09T07:05:00.000Z',
  timezone: 'Asia/Bangkok',
  operatorName: 'OTO',
  branchName: 'HKT Central',
  staffName: 'ZZ TEST Staff',
  memberNickname: null,
  lines,
  subtotalSatang: 20_000,
  grossSatang: 20_000,
  taxBreakdown: {
    netSubtotal: 18_692,
    discountTotal: 0,
    serviceChargeTotal: 0,
    exclusiveTaxTotal: 0,
    inclusiveTaxTotal: 1_308,
    taxTotal: 1_308,
    categories: [],
  } as unknown as SalePrintSnapshot['taxBreakdown'],
  tenders: [],
  bands: [],
  orderChildren: [],
  note: null,
});

describe('SCRUM-1203 — the voucher line on the receipt', () => {
  it('asks staff to attach the collected voucher under a voucher ticket', () => {
    const doc = saleReceiptDocument(snapshot([ticketLine({ campaign: { name: 'Thai Kid Voucher', voucherRequired: true } })]));
    expect(doc.lines[0]!.note).toBe('Voucher collected: attach it to this receipt');
  });

  it('a Golden Ticket Entry: ฿0, named with its Full Day, the free socks shown, the collected ticket attached', () => {
    const golden: SalePrintSnapshot['lines'][number] = {
      id: 'l-golden', kind: 'kids', label: 'Golden Ticket Child + Adult', quantity: 1, grossSatang: 0,
      ticket: true, stayHours: 8, stayDurationLabel: 'Full Day',
      payload: { campaign: { name: 'Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_adult' } },
    };
    const adult: SalePrintSnapshot['lines'][number] = {
      id: 'l-adult', kind: 'adults', label: 'Golden Ticket Child + Adult', quantity: 1, grossSatang: 0,
      ticket: true, stayHours: 8, stayDurationLabel: 'Full Day', payload: null,
    };
    const socks: SalePrintSnapshot['lines'][number] = {
      id: 'l-socks', kind: 'socks', label: 'Regular Socks', quantity: 1, grossSatang: 0, payload: null,
      ticket: false, stayHours: null, stayDurationLabel: null,
    };
    const doc = saleReceiptDocument({ ...snapshot([golden, adult, socks]), subtotalSatang: 0, grossSatang: 0 });
    const text = JSON.stringify(doc);
    expect(text).toContain('Golden Ticket Child + Adult');
    expect(text).toContain('Full Day');
    expect(doc.lines[0]!.note).toBe(['Golden Ticket Entry · Full Day', 'Golden Ticket collected: attach it to this receipt'].join('\n  '));
    expect(doc.lines.some((l) => /Socks/.test(JSON.stringify(l)))).toBe(true);
  });

  it('a Golden Ticket child left with us: the Drop-Off or the Nanny printed as included', () => {
    const child = (service: string): SalePrintSnapshot['lines'][number] => ({
      id: `l-${service}`, kind: 'kids', label: 'Golden Ticket Child + Drop-Off', quantity: 1, grossSatang: 0,
      ticket: true, stayHours: 8, stayDurationLabel: 'Full Day',
      payload: { doorChoice: { service }, campaign: { name: 'Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_dropoff' } },
    });
    const doc = saleReceiptDocument({ ...snapshot([child('nanny'), child('drop_off')]), subtotalSatang: 0, grossSatang: 0 });
    expect(doc.lines[0]!.note).toBe(['Golden Ticket Entry · Full Day', 'Nanny included', 'Golden Ticket collected: attach it to this receipt'].join('\n  '));
    expect(doc.lines[1]!.note).toBe(['Golden Ticket Entry · Full Day', 'Drop-Off included', 'Golden Ticket collected: attach it to this receipt'].join('\n  '));
  });

  it('sell and enter now: the Golden Ticket at its price, the entry says it was bought and used on this sale, the Nanny included', () => {
    const child: SalePrintSnapshot['lines'][number] = {
      id: 'l-now', kind: 'kids', label: 'Golden Ticket Child + Drop-Off', quantity: 1, grossSatang: 0,
      ticket: true, stayHours: 8, stayDurationLabel: 'Full Day',
      payload: { doorChoice: { service: 'nanny' }, campaign: { name: 'Golden Ticket Entry', voucherRequired: true, goldenOption: 'child_dropoff', goldenSoldNow: true } },
    };
    const gift: SalePrintSnapshot['lines'][number] = {
      id: 'l-gift', kind: 'addon', label: 'ZZ TEST Golden Gift', quantity: 1, grossSatang: 150_000, payload: null,
      ticket: false, stayHours: null, stayDurationLabel: null,
    };
    const doc = saleReceiptDocument({ ...snapshot([child, gift]), subtotalSatang: 150_000, grossSatang: 150_000 });
    expect(doc.lines[0]!.note).toBe(['Golden Ticket Entry · Full Day', 'Nanny included', 'Golden Ticket bought and used on this sale'].join('\n  '));
    expect(doc.lines[1]!.note).toBeUndefined();
    expect(JSON.stringify(doc)).toContain('ZZ TEST Golden Gift');
  });

  it('prints nothing more under any other ticket', () => {
    expect(saleReceiptDocument(snapshot([ticketLine(null)])).lines[0]!.note).toBeUndefined();
    const noVoucher = ticketLine({ campaign: { name: 'Emirates Campaign', voucherRequired: false } });
    expect(saleReceiptDocument(snapshot([noVoucher])).lines[0]!.note).toBeUndefined();
  });

  it('one voucher per child: a voucher ticket for several children asks for each voucher', () => {
    const three = { ...ticketLine({ campaign: { name: 'Thai Kid Voucher', voucherRequired: true } }), quantity: 3, grossSatang: 60_000 };
    expect(saleReceiptDocument(snapshot([three])).lines[0]!.note)
      .toBe('Attach the 3 collected vouchers to this receipt (one per child)');
  });

  it('a group admission names the ticket, the number of children and the price per child', () => {
    const school = {
      ...ticketLine({ campaign: { name: 'School Admission Ticket', voucherRequired: false, mode: 'group' } }),
      label: 'School Admission Ticket', quantity: 12, grossSatang: 12 * 20_000,
    };
    const printed = saleReceiptDocument(snapshot([school])).lines[0]!;
    expect(printed).toMatchObject({ qty: 12, name: 'School Admission Ticket · 2 Hours' });
    expect(printed.note).toBe('12 children × ฿200 per child');
    // A standard campaign ticket prints no group line.
    const emirates = ticketLine({ campaign: { name: 'Emirates Campaign', voucherRequired: false, mode: 'standard' } });
    expect(saleReceiptDocument(snapshot([emirates])).lines[0]!.note).toBeUndefined();
  });

  it('the campaign shape is the one both campaign lanes build to', () => {
    expect(TicketCampaignSchema.parse({
      name: 'Golden Ticket Entry', mode: 'standard', validFrom: null, validUntil: null,
      voucherRequired: true, fixedTier: null, goldenOption: 'child_dropoff',
    })).toMatchObject({ goldenOption: 'child_dropoff' });
    expect(TicketCampaignSchema.safeParse({ name: '', mode: 'group' }).success).toBe(false);
  });
});
