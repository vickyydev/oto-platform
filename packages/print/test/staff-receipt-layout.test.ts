import { describe, expect, it } from 'vitest';
import { renderJob, type PrintTemplate, type ReceiptData } from '../src/index';
import { PROFILES } from './fixtures';

const receipt: ReceiptData = {
  guestReceipt: true,
  title: 'Receipt',
  receiptNumber: 'T001',
  total: '฿105',
  lines: [{ qty: 2, name: 'Eggs', price: '฿100', unitPrice: '฿50' }],
  taxInvoiceLines: ['ABBREVIATED TAX INVOICE'],
  dateTime: '11 Dec 2026',
  staffName: 'Frame',
  taxRows: [{ label: 'VAT included', amount: '฿6.87', kind: 'tax_included' }],
  tenders: [{ label: 'Cash', amount: '฿105' }],
};
const template: PrintTemplate = {
  id: 'sample',
  type: 'receipt',
  name: 'Guest receipt',
  showLogo: true,
  fields: { itemizedLines: true, taxServiceBreakdown: true },
  footerText: 'Wi-Fi: Previous network\nPassword: [configured value]',
};

for (const profile of ['escpos512', 'escpos576']) {
  const device = PROFILES[profile]!;
  describe(`staff receipt layouts on ${profile}`, () => {
    for (const kind of ['kitchen_ticket', 'bar_ticket'] as const) {
      it(`places the highlighted takeaway directly beside the actual pickup code on ${kind}`, () => {
        for (const code of ['Mia', 'WWWWWWWWWWWW']) {
          const data = {
            title: 'Prep',
            orderRef: code,
            time: '10:28',
            saleOrder: { pickupCode: code, number: 'T001' },
            takeaway: true,
            lines: [{ qty: 1, name: 'Eggs', note: 'White omelet' }],
          };
          const job = renderJob({ kind, data }, { device });
          expect(job.overflow).toEqual([]);
          const labels = job.layout.items.filter((i) => i.k === 'text');
          const pickup = labels.find((i) => i.text === code)!;
          const badge = labels.find((i) => i.text === 'TAKEAWAY')!;
          expect(badge.x).toBeGreaterThan(pickup.x);
          expect(labels.map((i) => i.text)).toContain('Order number: T001');
          const background = job.layout.items.find((i) => i.k === 'invert')!;
          expect([8, 9]).toContain(background.x - pickup.x - pickup.widthDots);
          expect(badge.baselineY).toBeLessThan(background.y + background.h);
          expect(labels.find((i) => i.text === 'Note: White omelet')!.x).toBe(
            labels.find((i) => i.text === 'Eggs')!.x,
          );
          const ordinary = renderJob({ kind, data: { ...data, takeaway: false } }, { device });
          expect(ordinary.layout.items.some((i) => i.k === 'invert')).toBe(false);
        }
      });
    }
    it('prints paid amounts and keeps the configured password separate from the bold network name', () => {
      const job = renderJob({ kind: 'receipt', data: receipt }, { device, templates: [template] });
      expect(job.overflow).toEqual([]);
      const labels = job.layout.items.filter((i) => i.k === 'text');
      const words = labels.map((i) => i.text);
      expect(words).toEqual(
        expect.arrayContaining([
          'THB',
          '100.00',
          '฿105.00',
          'Paid · Cash',
          'Password: [configured value]',
          'Guest Copy',
        ]),
      );
      expect(labels.find((i) => i.text === 'Wi-Fi: @otoplaypark')?.style.weight).toBe('bold');
      expect(words.join(' ')).not.toContain('Previous network');
    });
    it('keeps the unpaid bill free of payment claims, credit and redeemable codes', () => {
      const data = {
        ...receipt,
        amountDue: '฿105',
        creditVouchers: [{ balance: '฿350', qrCode: 'SAMPLE' }],
      };
      const job = renderJob({ kind: 'receipt', data }, { device, templates: [template] });
      const words = job.layout.items.flatMap((i) => (i.k === 'text' ? [i.text] : [])).join(' ');
      expect(words).toContain('PENDING PAYMENT');
      expect(words).toContain('Amount to pay');
      expect(words).not.toMatch(/Paid ·|ABBREVIATED TAX INVOICE|FOOD CREDIT|Guest Copy/);
      expect(job.layout.items.some((i) => i.k === 'qr')).toBe(false);
    });
  });
}
