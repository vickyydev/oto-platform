import * as React from 'react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FnbOrder, MerchOrder, Sale } from '@/types';
import { changeToGive, type ChangeSettlement } from '@/lib/changeToGive';
import { StepConfirmation } from '@/components/till/StepConfirmation';
import { FnbConfirmation } from '@/components/fnb/FnbConfirmation';
import { MerchConfirmation } from '@/components/merch/MerchConfirmation';

/**
 * SCRUM-1232 — THE CHANGE TO GIVE, AFTER CONFIRM.
 *
 * The owner at the counter, 10 Dec: a sale paid with more cash than it cost
 * showed the change on the payment step and nothing once it was confirmed.
 * Every completed-sale screen on the staff side now shows "Change to give ฿460"
 * large near its top, with "Cash received ฿1,000" under it, from the
 * settlements the payment stage closed the sale with (`changeToGive`). Nothing
 * is drawn when no change is due.
 */
// The sale's print status reads the lock from the operator context, which needs a browser to load.
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ operator: { id: 'acc-zz', name: 'ZZ TEST staff' }, can: () => true, locked: false, offlineUnlock: null }),
}));

beforeEach(() => {
  vi.stubGlobal('React', React);
});

const html = (el: React.ReactElement) => renderToStaticMarkup(el).replace(/&#x27;/g, "'");
const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const src = (rel: string) => readFileSync(join(SRC, rel), 'utf8');

const cash = (amountSatang: number, tenderedSatang: number): ChangeSettlement => ({
  kind: 'cash', amountSatang, tenderedSatang, changeSatang: tenderedSatang - amountSatang,
});
const card = (amountSatang: number): ChangeSettlement => ({ kind: 'card', amountSatang, tenderedSatang: amountSatang, changeSatang: 0 });
const credit = (amountSatang: number): ChangeSettlement => ({ kind: 'other', amountSatang, tenderedSatang: amountSatang, changeSatang: 0 });

describe('changeToGive', () => {
  it('cash with change: the change and the cash received', () => {
    expect(changeToGive([cash(54_000, 100_000)])).toEqual({ changeSatang: 46_000, receivedSatang: 100_000 });
  });

  it('exact cash: nothing', () => {
    expect(changeToGive([cash(54_000, 54_000)])).toBeNull();
  });

  it('card only: nothing', () => {
    expect(changeToGive([card(54_000)])).toBeNull();
  });

  it('split cash + card: the cash part\'s change and cash', () => {
    expect(changeToGive([card(30_000), cash(24_000, 50_000)])).toEqual({ changeSatang: 26_000, receivedSatang: 50_000 });
  });

  it('credit only: nothing', () => {
    expect(changeToGive([credit(54_000)])).toBeNull();
  });

  it('a QR part or no settlement at all: nothing', () => {
    expect(changeToGive([{ kind: 'qr', amountSatang: 54_000, tenderedSatang: 54_000, changeSatang: 0 }])).toBeNull();
    expect(changeToGive([])).toBeNull();
  });

  it('a party deposit taken on another day is left out', () => {
    expect(changeToGive([{ ...cash(50_000, 60_000), partyDeposit: true }])).toBeNull();
    expect(changeToGive([{ ...cash(50_000, 60_000), partyDeposit: true }, cash(20_000, 50_000)]))
      .toEqual({ changeSatang: 30_000, receivedSatang: 50_000 });
  });
});

const CHANGE = { changeSatang: 46_000, receivedSatang: 100_000 };

describe('the four completed-sale screens draw the line', () => {
  const sale = {
    id: 'local-sale-1232',
    operatorId: 'o',
    operatorName: 'Staff',
    tier: 'tourist',
    lines: [],
    manualDiscounts: [],
    total: 540,
    paymentMethod: 'cash',
    quoted: { taxRows: [] },
    creditGrants: [],
    bracelets: { adults: 0, children: 0 },
    createdAt: '2026-12-10T13:54:00.000Z',
    status: 'paid',
    refunds: [],
  } as unknown as Sale;

  it('Tickets: under the paid line, above the bracelets', () => {
    const out = html(React.createElement(StepConfirmation, { sale, onNewSale: () => undefined, saleNumber: { kind: 'receipt', number: 'T1-001232' }, change: CHANGE }));
    expect(out).toContain('Change to give ฿460');
    expect(out).toContain('Cash received ฿1,000');
    expect(out.indexOf('Payment Successful')).toBeLessThan(out.indexOf('Change to give'));
    expect(out.indexOf('Change to give')).toBeLessThan(out.indexOf('Bracelets to Print'));
    const none = html(React.createElement(StepConfirmation, { sale, onNewSale: () => undefined, saleNumber: { kind: 'receipt', number: 'T1-001232' } }));
    expect(none).not.toContain('Change to give');
  });

  const fnb = {
    id: '0042', operatorId: 'op', operatorName: 'Nok', lines: [], manualDiscounts: [], total: 540, pickupCode: '042',
    payment: { creditUsed: 0, cash: 540, card: 0, promptpay: 0 }, createdAt: '2026-12-10T13:54:00.000Z', status: 'paid', refunds: [],
  } as unknown as FnbOrder;

  it('F&B: under "Order Confirmed", above the pick-up code', () => {
    const out = html(React.createElement(FnbConfirmation, { order: fnb, newBalance: null, onNewOrder: () => undefined, change: CHANGE }));
    expect(out).toContain('Change to give ฿460');
    expect(out).toContain('Cash received ฿1,000');
    expect(out.indexOf('Order Confirmed')).toBeLessThan(out.indexOf('Change to give'));
    expect(out.indexOf('Change to give')).toBeLessThan(out.indexOf('Pick-up code'));
    expect(html(React.createElement(FnbConfirmation, { order: fnb, newBalance: null, onNewOrder: () => undefined }))).not.toContain('Change to give');
  });

  const merch = {
    id: '0007', operatorId: 'op', operatorName: 'Nok', lines: [], manualDiscounts: [], total: 540,
    payment: { creditUsed: 0, cash: 540, card: 0, promptpay: 0 }, createdAt: '2026-12-10T13:54:00.000Z', status: 'paid', refunds: [],
  } as unknown as MerchOrder;

  it('Shop: under "Sale Confirmed", above the items', () => {
    const out = html(React.createElement(MerchConfirmation, { order: merch, newBalance: null, onNewOrder: () => undefined, change: CHANGE }));
    expect(out).toContain('Change to give ฿460');
    expect(out).toContain('Cash received ฿1,000');
    expect(out.indexOf('Sale Confirmed')).toBeLessThan(out.indexOf('Change to give'));
    expect(out.indexOf('Change to give')).toBeLessThan(out.indexOf('Items'));
    expect(html(React.createElement(MerchConfirmation, { order: merch, newBalance: null, onNewOrder: () => undefined }))).not.toContain('Change to give');
  });

  it('phone till: its "Payment Successful" header draws the line under the paid line, outside the scroll', () => {
    const mobile = src('components/mobile/MobileTill.tsx');
    const header = mobile.slice(mobile.indexOf('function MobileConfirmation('), mobile.indexOf('<ScrollArea className="flex-1">'));
    expect(header).toContain('Payment Successful');
    expect(header).toContain('<ChangeToGiveNotice change={change}');
    expect(mobile).toContain('<MobileConfirmation sale={shownResult} saleNumber={saleNumber} onNewSale={resetSale} change={saleChange} />');
  });
});

describe('each station takes the change from the settlements it completed with, and clears it for the next sale', () => {
  const stations: [string, string, string][] = [
    ['pages/Till.tsx', 'setSaleChange', 'change={saleChange}'],
    ['pages/OrderStation.tsx', 'setOrderChange', 'change={orderChange}'],
    ['pages/MerchStation.tsx', 'setSaleChange', 'change={saleChange}'],
    ['components/mobile/MobileTill.tsx', 'setSaleChange', 'change={saleChange}'],
    ['components/mobile/order-station/MobileOrderStation.tsx', 'setOrderChange', 'change={orderChange}'],
  ];
  for (const [file, setter, passed] of stations) {
    it(file, () => {
      const text = src(file);
      expect(text).toContain(`${setter}(changeToGive(settlements));`);
      expect(text).toContain(`${setter}(null);`);
      expect(text).toContain(passed);
    });
  }

  it('the till sets it in the completion a retry runs again, with the retried settlements', () => {
    const till = src('pages/Till.tsx');
    const complete = till.slice(till.indexOf('const completeSale = ('), till.indexOf('const handleRetrySaleWrite'));
    expect(complete).toMatch(/if \(finalizeSale\([^)]*\)[^{]*\) \{[\s\S]*?setSaleChange\(changeToGive\(settlements\)\);[\s\S]*?\} else \{\s*setCompletionRetry\(\{ sale: recorded, settlements,/);
    expect(till).toContain('completeSale(completionRetry.sale, completionRetry.settlements);');
  });

  it('staff side only: no customer display draws it', () => {
    const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : [];
    });
    const users = files(SRC)
      .filter((path) => /<ChangeToGiveNotice\b/.test(readFileSync(path, 'utf8')))
      .map((path) => path.replace(/\\/g, '/').replace(/^.*\/src\//, ''))
      .sort();
    expect(users).toEqual([
      'components/fnb/FnbConfirmation.tsx',
      'components/merch/MerchConfirmation.tsx',
      'components/mobile/MobileTill.tsx',
      'components/till/StepConfirmation.tsx',
      'pages/MerchStation.tsx',
    ]);
  });
});
