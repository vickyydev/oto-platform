import * as React from 'react';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { HeldSale } from '@oto/shared';
import { api, ApiError } from '@/api/client';
import { NO_TENDER, salesApi } from '@/api/sales';
import { HeldSalesPanel, SaleHeldNotice } from '@/components/till/HeldSales';
import { HeldSalesButton } from '@/components/till/HeldSalesButton';
import { OrderSummary } from '@/components/till/OrderSummary';
import {
  ANOTHER_SALE_ON_SCREEN,
  BOX_LANE_NO_RESUME,
  NOT_IN_HELD_SALES,
  takeBackReason,
  type HeldSaleDesk,
  type HeldSalesState,
  type SaleHeldView,
} from '@/lib/heldSales';
import { onSaleHeld, reportSaleHeld, saleHeldRefusalOf, type SaleHeldRefusal } from '@/lib/saleHeldRefusal';

/**
 * SCRUM-1225 — HELD SALES YOU CAN FIND, AND A WAY OUT OF "THIS SALE IS PARKED".
 *
 *   - the platform's `SALE_HELD` is read (sale, hold, what it is held under)
 *     and told to the till's desk by every money press that can meet it;
 *   - "Held sales · N" stands at the top of the Current Order panel and on
 *     its folded rail, opening the list in a window — no longer at the foot of
 *     the lines' scroll;
 *   - the payment step's notice for a held sale carries Resume here and Open
 *     Held sales, and a Resume here that is shut says why under it.
 */
Object.assign(globalThis, { React });

afterEach(() => {
  vi.restoreAllMocks();
});

const markup = (el: React.ReactElement): string =>
  renderToStaticMarkup(el).replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');
const src = (rel: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', rel), 'utf8');
const noop = () => undefined;

const SALE_ID = '0192f000-0000-7000-8000-00000000d301';
const HOLD_ID = '0192f000-0000-7000-8000-00000000e301';
const HELD_WORDS = 'This sale is parked in Held sales under ZZ TEST Khun Anna — resume it from Held sales on this till to take payment.';

describe('the platform’s refusal, read', () => {
  it('names the sale, the hold, its kind and what it is held under', () => {
    const refusal = saleHeldRefusalOf(SALE_ID, new ApiError(409, 'SALE_HELD', HELD_WORDS, { holdId: HOLD_ID, kind: 'held' }));
    expect(refusal).toEqual({ saleId: SALE_ID, holdId: HOLD_ID, kind: 'held', label: 'ZZ TEST Khun Anna', message: HELD_WORDS });
  });

  it('anything else is not it', () => {
    expect(saleHeldRefusalOf(SALE_ID, new ApiError(409, 'SALE_CLOSED', 'This sale is voided'))).toBeNull();
    expect(saleHeldRefusalOf(SALE_ID, new Error(HELD_WORDS))).toBeNull();
    expect(saleHeldRefusalOf(SALE_ID, null)).toBeNull();
  });

  it('the cash or other tender, the close after a card, and the credit spend each tell the desk, with their sale', async () => {
    const heard: SaleHeldRefusal[] = [];
    const stop = onSaleHeld((refusal) => heard.push(refusal));
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(409, 'SALE_HELD', HELD_WORDS, { holdId: HOLD_ID, kind: 'held' }));
    await expect(
      salesApi.finalise(SALE_ID, { ...NO_TENDER, tender: NO_TENDER, actionId: 'zz-press-1' }),
    ).rejects.toMatchObject({ code: 'SALE_HELD' });
    await expect(
      salesApi.spendWallet(SALE_ID, { actionId: 'zz-press-2', wallet: { key: 'zz-wallet', useCredit: true } }),
    ).rejects.toMatchObject({ code: 'SALE_HELD' });
    stop();
    expect(heard.map((r) => r.saleId)).toEqual([SALE_ID, SALE_ID]);
    // Stopped listening: told nothing more.
    reportSaleHeld(SALE_ID, new ApiError(409, 'SALE_HELD', HELD_WORDS));
    expect(heard).toHaveLength(2);
  });
});

describe('why Resume here is shut, in order', () => {
  const open = { canTakePayment: true, boxLane: false, stationId: 'zz-station', otherSaleOnScreen: false, listedHere: null };
  it('open when nothing stands in the way', () => {
    expect(takeBackReason(open)).toBeNull();
    expect(takeBackReason({ ...open, listedHere: true })).toBeNull();
  });
  it('the role, the box lane, the station, another sale on screen, then the list', () => {
    expect(takeBackReason({ ...open, canTakePayment: false, boxLane: true })).toBe('Your role cannot take payment — ask a manager.');
    expect(takeBackReason({ ...open, boxLane: true, otherSaleOnScreen: true })).toBe(BOX_LANE_NO_RESUME);
    expect(takeBackReason({ ...open, stationId: null })).toBe('Pick this till’s station first — the receipt and bands print here.');
    expect(takeBackReason({ ...open, otherSaleOnScreen: true, listedHere: false })).toBe(ANOTHER_SALE_ON_SCREEN);
    expect(takeBackReason({ ...open, listedHere: false })).toBe(NOT_IN_HELD_SALES);
  });
});

const sale = (over: Partial<HeldSale> = {}): HeldSale => ({
  holdId: HOLD_ID,
  saleId: SALE_ID,
  branchId: '0192f000-0000-7000-8000-00000000b001',
  kind: 'held',
  label: 'ZZ TEST Khun Anna',
  note: null,
  grossSatang: 55_000,
  paidSatang: 0,
  balanceSatang: 55_000,
  businessDate: '2026-12-10',
  heldAt: '2026-12-10T07:05:00.000Z',
  heldBy: { accountId: '0192f000-0000-7000-8000-00000000a002', name: 'ZZ TEST Staff' },
  heldStation: { id: '0192f000-0000-7000-8000-00000000c001', name: 'ZZ TEST Till 1' },
  flaggedAt: null,
  ...over,
});

const state = (sales: HeldSale[], over: Partial<HeldSalesState> = {}): HeldSalesState => ({
  sales,
  counts: {
    held: sales.filter((s) => s.kind === 'held').length,
    partPaid: sales.filter((s) => s.kind === 'part_paid').length,
  },
  error: null,
  loaded: true,
  refresh: noop,
  ...over,
});

describe('"Held sales · N", always in sight', () => {
  it('says how many are held, amber while any are; says when the list could not be read', () => {
    const two = markup(React.createElement(HeldSalesButton, { held: state([sale(), sale({ holdId: 'zz-2', kind: 'part_paid' })]), onOpen: noop }));
    expect(two).toContain('Held sales · 2');
    expect(two).toContain('bg-amber-500/10');
    const none = markup(React.createElement(HeldSalesButton, { held: state([]), onOpen: noop }));
    expect(none).toContain('Held sales · 0');
    expect(none).toContain('border-dashed');
    expect(markup(React.createElement(HeldSalesButton, { held: state([], { loaded: false }), onOpen: noop }))).toContain('>Held sales<');
    expect(markup(React.createElement(HeldSalesButton, { held: state([], { error: 'zz offline' }), onOpen: noop }))).toContain(
      'Held sales · list not read',
    );
  });

  const panel = (over: Partial<Parameters<typeof OrderSummary>[0]>) =>
    markup(
      React.createElement(OrderSummary, {
        tier: null, lines: [], discounts: [], manualDiscounts: [],
        onUpdateLine: noop, onRemoveLine: noop, onRemoveDiscount: noop, onApplyPromoCode: noop,
        onAddManualDiscount: noop, onRemoveManualDiscount: noop, onPay: noop, onCancel: noop, canPay: false,
        heldSales: { held: state([sale()]), onOpen: noop },
        ...over,
      } as Parameters<typeof OrderSummary>[0]),
    );

  it('at the top of the Current Order panel, above the lines’ scroll — not inside it', () => {
    const out = panel({ column: { folded: false, onFold: noop } });
    const at = (needle: string) => out.indexOf(needle);
    expect(out).toContain('Held sales · 1');
    expect(at('Current Order')).toBeLessThan(at('data-testid="held-sales-open"'));
    expect(at('data-testid="held-sales-open"')).toBeLessThan(at('data-testid="order-scroll"'));
  });

  it('on the folded rail too, and nowhere on a panel that does not ask for it', () => {
    const rail = panel({ column: { folded: true, onFold: noop } });
    expect(rail).toContain('data-testid="order-rail"');
    expect(rail).toContain('data-testid="held-sales-open"');
    expect(rail).toContain('title="Held sales · 1"');
    expect(panel({ column: { folded: false, onFold: noop }, heldSales: undefined })).not.toContain('held-sales-open');
  });
});

describe('the list in its window', () => {
  it('says when nothing is held, and gives the presses a finger’s size', () => {
    const props = {
      busyId: null, refusal: null, onResume: noop, onVoid: noop, onRefund: noop, onDismissRefusal: noop,
      actionsFor: () => ({ resumeReason: null, voidReason: null, refundReason: null }),
    };
    const empty = markup(React.createElement(HeldSalesPanel, { ...props, held: state([]), inWindow: true }));
    expect(empty).toContain('No sales are held at this branch right now.');
    const one = markup(React.createElement(HeldSalesPanel, { ...props, held: state([sale()]), inWindow: true }));
    expect(one).toContain('ZZ TEST Khun Anna');
    expect(one).toContain('฿550 to pay');
    expect(one).toMatch(/<button[^>]*h-10[^>]*>Resume<\/button>/);
    // Outside a window, an empty list still draws nothing.
    expect(markup(React.createElement(HeldSalesPanel, { ...props, held: state([]) }))).toBe('');
  });
});

const view = (over: Partial<SaleHeldView> = {}): SaleHeldView => ({
  refusal: { saleId: SALE_ID, holdId: HOLD_ID, kind: 'part_paid', label: 'ZZ TEST Khun Anna', message: HELD_WORDS },
  listed: null,
  reason: null,
  busy: false,
  error: null,
  ...over,
});
const deskWith = (saleHeld: SaleHeldView) => ({ saleHeld, takeBack: async () => undefined, openList: noop }) as unknown as HeldSaleDesk;

describe('the payment step’s notice for a held sale', () => {
  it('names it and offers Resume here and Open Held sales', () => {
    const out = markup(React.createElement(SaleHeldNotice, { desk: deskWith(view()) }));
    expect(out).toContain('This sale is in Held sales under ZZ TEST Khun Anna.');
    expect(out).toContain('Resume here — take the balance');
    expect(out).toContain('Open Held sales');
    expect(out).not.toMatch(/<button[^>]*disabled=""[^>]*>.*Resume here/);
  });

  it('a Resume here that is shut says why under it', () => {
    const out = markup(React.createElement(SaleHeldNotice, { desk: deskWith(view({ reason: ANOTHER_SALE_ON_SCREEN, refusal: { ...view().refusal, kind: 'held' } })) }));
    expect(out).toContain('Resume here and take payment');
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Resume here and take payment/);
    expect(out).toContain(ANOTHER_SALE_ON_SCREEN);
  });
});

describe('both ticket tills draw it', () => {
  it('the counter’s till and the phone’s: the button, the two windows and the notice, and no list left in a scroll', () => {
    for (const file of ['pages/Till.tsx', 'components/mobile/MobileTill.tsx']) {
      const text = src(file);
      expect(text, file).toContain('<HeldSalesWindow desk={heldDesk} timeZone={branch.timezone} />');
      expect(text, file).toContain('<SaleHeldWindow desk={heldDesk} timeZone={branch.timezone} />');
      expect(text, file).toContain('saleHeldHere ? <SaleHeldNotice desk={heldDesk} />');
      expect(text, file).not.toContain('HeldSaleDeskPanel');
    }
    expect(src('pages/Till.tsx')).toContain('heldSales={{ held: heldDesk.held, onOpen: heldDesk.openList }}');
    expect(src('components/mobile/MobileTill.tsx')).toContain('<HeldSalesButton held={heldDesk.held} onOpen={heldDesk.openList} />');
  });
});
