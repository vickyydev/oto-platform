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
    expect(doc.lines[0]!.note).toBe('Attach the collected voucher to this receipt');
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
    expect(printed).toMatchObject({ qty: 12, name: 'School Admission Ticket' });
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
