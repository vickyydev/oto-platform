import * as React from 'react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toTxn, type ApiSaleBand, type ApiSaleDetail, type ApiSalePrintJob, type HistoryTxn } from '@/api/history';
import { api } from '@/api/client';
import { stationLinkApi } from '@/station/link';
import { useSaleDetail } from '@/components/history/SaleDetail';
import { MobileTransactionDetail } from '@/components/mobile/history/MobileTransactionDetail';
import { bandPrintStates, bandsAwaitingPrinter, reprintFlash } from '@/lib/salePrintStatus';
import { settle } from './support/fixtures';
import { renderHook } from './support/hooks';

/**
 * HISTORY SAYS WHAT REALLY HAPPENED TO THE PAPER — SCRUM-1210.
 *
 * At a till with no printers, History's reprint banner said "Sent 1 item to
 * the printer — not confirmed yet" while the reprint list beside it said "Not
 * printed", and the sale's card was headed "Bracelets sent to the printer".
 * The banner now says "sent" only for what a printer was handed, and "not
 * printed" with why for what was skipped; the card names its list and each
 * band says its own state.
 */

vi.mock('react', async (original) => ({ ...await original<typeof import('react')>(), ...await import('./support/hooks') }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ active: { id: 'station-1' } }) }));
vi.mock('wouter', () => ({ useLocation: () => ['/', vi.fn()] }));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ operator: null, can: () => true, offlineUnlock: null }),
}));

beforeEach(() => {
  vi.stubGlobal('React', React);
});

const job = (over: Partial<ApiSalePrintJob>): ApiSalePrintJob => ({
  id: 'job-1',
  kind: 'receipt',
  role: 'receipt',
  status: 'queued',
  stationId: 'station-1',
  deviceId: 'device-1',
  deviceLabel: null,
  subjectType: 'sale',
  subjectId: 'sale-1',
  reprintOf: 'job-0',
  reprintReason: 'Reprint from History',
  requestedByName: null,
  errorCode: null,
  errorMessage: null,
  queuedAt: '2026-12-09T12:00:00.000Z',
  finishedAt: null,
  ...over,
});

const RECEIPT_SKIPPED = 'Receipt not printed — no receipt printer at this station';
const BAND_SKIPPED = 'Kids bracelet not printed — no kids band printer at this station';

const skippedReceipt = {
  jobs: [job({ status: 'skipped', deviceId: null })],
  notes: [RECEIPT_SKIPPED],
};
const sentReceipt = { jobs: [job({})], notes: [] };
const sentBands = {
  jobs: [
    job({ id: 'job-b1', kind: 'kids_wristband', role: 'kids_band', subjectType: 'band', subjectId: 'band-1' }),
    job({ id: 'job-b2', kind: 'kids_wristband', role: 'kids_band', subjectType: 'band', subjectId: 'band-2' }),
  ],
  notes: [],
};
const skippedBands = {
  jobs: [job({ id: 'job-b1', kind: 'kids_wristband', role: 'kids_band', status: 'skipped', deviceId: null, subjectType: 'band', subjectId: 'band-1' })],
  notes: [BAND_SKIPPED],
};

describe('reprintFlash — the banner after Reprint', () => {
  it('all sent: says sent again, and that Reprint history shows when it has printed (SCRUM-1231)', () => {
    expect(reprintFlash([sentReceipt])).toEqual({
      text: 'Sent 1 item to the printer again. Reprint history shows when it has printed.',
      tone: 'ok',
    });
    expect(reprintFlash([sentReceipt, sentBands])).toEqual({
      text: 'Sent 2 items to the printer again. Reprint history shows when they have printed.',
      tone: 'ok',
    });
  });

  it('all skipped: never says sent, says not printed and why', () => {
    expect(reprintFlash([skippedReceipt])).toEqual({ text: RECEIPT_SKIPPED, tone: 'bad' });
    expect(reprintFlash([skippedReceipt, skippedBands])).toEqual({ text: `${RECEIPT_SKIPPED} ${BAND_SKIPPED}`, tone: 'bad' });
    expect(reprintFlash([skippedReceipt]).text).not.toContain('Sent');
  });

  it('mixed: says what was sent and what was not printed', () => {
    expect(reprintFlash([skippedReceipt, sentBands])).toEqual({
      text: `Sent 1 item to the printer again. Reprint history shows when it has printed. ${RECEIPT_SKIPPED}`,
      tone: 'ok',
    });
  });

  it('a skip the answer gave no note for is still said, and an empty answer sends nothing', () => {
    expect(reprintFlash([{ jobs: [job({ status: 'skipped', deviceId: null })], notes: [] }]).text).toBe(RECEIPT_SKIPPED);
    expect(reprintFlash([{ jobs: [], notes: [] }])).toEqual({ text: 'Nothing was sent to the printer.', tone: 'bad' });
  });
});

describe('bandPrintStates — each band its own state', () => {
  it('reads the newest job of each band, and nothing for a band with none', () => {
    const states = bandPrintStates(
      [
        { id: 'band-1', printedJobId: 'job-b1' },
        { id: 'band-2', printedJobId: null },
        { id: 'band-3', printedJobId: null },
      ],
      [
        job({ id: 'job-b1', kind: 'kids_wristband', role: 'kids_band', status: 'skipped', deviceId: null, subjectType: 'band', subjectId: 'band-1', reprintOf: null, queuedAt: '2026-12-09T11:00:00.000Z' }),
        job({ id: 'job-b2', kind: 'kids_wristband', role: 'kids_band', status: 'printed', subjectType: 'band', subjectId: 'band-2', reprintOf: null, queuedAt: '2026-12-09T11:00:00.000Z' }),
        job({ id: 'job-b2c', kind: 'kids_wristband', role: 'kids_band', status: 'skipped', deviceId: null, subjectType: 'band', subjectId: 'band-2', reprintOf: 'job-b2', queuedAt: '2026-12-09T11:05:00.000Z' }),
      ],
    );
    expect(states.get('band-1')?.view.label).toBe('Not printed');
    expect(states.get('band-2')?.view.label).toBe('Not printed');
    expect(states.has('band-3')).toBe(false);
  });

  it('SCRUM-1231: a band the box reported printed reads Printed on the sale’s card', () => {
    const states = bandPrintStates(
      [{ id: 'band-1', printedJobId: 'job-b1' }],
      [job({ id: 'job-b1', kind: 'adult_wristband', role: 'adult_band', status: 'printed', subjectType: 'band', subjectId: 'band-1', reprintOf: null })],
    );
    expect(states.get('band-1')?.view.text).toBe('Printed');
  });
});

describe('SCRUM-1231 — bandsAwaitingPrinter: History reads again while a band waits', () => {
  const NOW = Date.parse('2026-12-09T12:05:00.000Z');
  const bandJob = (over: Partial<ApiSalePrintJob>) =>
    job({ id: 'job-b1', kind: 'kids_wristband', role: 'kids_band', subjectType: 'band', subjectId: 'band-1', reprintOf: null, ...over });
  const bands = [{ id: 'band-1', printedJobId: 'job-b1' }];
  it('waits while the band’s newest job is queued, and not once it printed, failed or is a day old', () => {
    expect(bandsAwaitingPrinter(bands, [bandJob({ status: 'queued' })], NOW)).toBe(true);
    expect(bandsAwaitingPrinter(bands, [bandJob({ status: 'printed' })], NOW)).toBe(false);
    expect(bandsAwaitingPrinter(bands, [bandJob({ status: 'failed', errorCode: 'PRINTER_PAPER_OUT' })], NOW)).toBe(false);
    expect(bandsAwaitingPrinter(bands, [bandJob({ status: 'queued', queuedAt: '2026-12-08T11:00:00.000Z' })], NOW)).toBe(false);
    expect(bandsAwaitingPrinter([], [bandJob({ status: 'queued' })], NOW)).toBe(false);
  });
});

// --- through the shared History controller and the phone card ---------------

function words(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(words).join('');
  return React.isValidElement<Record<string, unknown>>(node) ? words(node.props.children) : '';
}

const txn: HistoryTxn = toTxn(
  {
    id: 'sale-1',
    branchId: 'branch-1',
    stationId: 'station-1',
    memberId: null,
    visitId: null,
    businessDate: '2026-12-09',
    occurredAt: '2026-12-09T11:00:00.000Z',
    status: 'finalised',
    pricingMode: 'weekday',
    pricingModeReason: 'Weekday',
    customerTier: 'tourist',
    receiptNumber: 'T1-000001',
    receiptSeries: 'T1',
    receiptSeq: 1,
    finalisedAt: '2026-12-09T11:00:00.000Z',
    note: null,
    totals: {
      subtotalSatang: 30000,
      manualDiscountSatang: 0,
      promoDiscountSatang: 0,
      discountSatang: 0,
      netSatang: 30000,
      serviceChargeSatang: 0,
      taxInclusiveSatang: 0,
      taxExclusiveSatang: 0,
      grossSatang: 30000,
      unappliedDiscountSatang: 0,
      refundedSatang: 0,
    },
    soldBy: { accountId: 'account-1', name: 'Staff' },
    stationName: 'Reception Till 1',
    member: null,
    lineKinds: ['kids'],
    revenueCategories: ['tickets'],
  },
  {},
);

const band = (id: string, shortCode: string, printedJobId: string): ApiSaleBand => ({
  id,
  kind: 'kid',
  status: 'active',
  shortCode,
  saleLineId: null,
  childId: null,
  childName: null,
  printedJobId,
  createdAt: '2026-12-09T11:00:00.000Z',
});

describe('History at a till with no printers', () => {
  it('the banner after Reprint says the receipt was not printed, and why', async () => {
    const detail: ApiSaleDetail = { sale: txn.ledger, lines: [], discounts: [], taxBreakdown: null, refunds: [], printJobs: [] };
    const get = vi.spyOn(api, 'get').mockResolvedValue(detail);
    const link = vi.spyOn(stationLinkApi, 'read').mockResolvedValue({ stationId: 'station-1', boxId: null, offline: false });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ ...skippedReceipt, bands: [] });
    const hook = renderHook(() => useSaleDetail({ txn, onBack: vi.fn() }));
    try {
      await settle();
      hook.result.current.openReprint();
      await hook.result.current.confirmReprint(['Full receipt'], ['receipt']);
      expect(hook.result.current.flash).toEqual({ text: RECEIPT_SKIPPED, tone: 'bad' });
    } finally {
      hook.unmount(); get.mockRestore(); post.mockRestore(); link.mockRestore();
    }
  });

  it('the phone card names the sale’s bracelets and each band says it was not printed', async () => {
    const detail: ApiSaleDetail = {
      sale: txn.ledger,
      lines: [],
      discounts: [],
      taxBreakdown: null,
      refunds: [],
      bands: [band('band-1', 'T1-AAAAAA', 'job-b1'), band('band-2', 'T1-BBBBBB', 'job-b2')],
      printJobs: [
        job({ id: 'job-b1', kind: 'kids_wristband', role: 'kids_band', status: 'skipped', deviceId: null, subjectType: 'band', subjectId: 'band-1', reprintOf: null }),
        job({ id: 'job-b2', kind: 'kids_wristband', role: 'kids_band', status: 'skipped', deviceId: null, subjectType: 'band', subjectId: 'band-2', reprintOf: null }),
      ],
    };
    // The sale's paid-time read answers with nothing to add.
    const noExtensions = { options: [], children: 0, perChildHourSatang: 0, eligibleBands: [], extensions: [] };
    const get = vi.spyOn(api, 'get').mockImplementation((path: string) =>
      Promise.resolve(path.includes('/extensions') ? noExtensions : detail) as never);
    const link = vi.spyOn(stationLinkApi, 'read').mockResolvedValue({ stationId: 'station-1', boxId: null, offline: false });
    const page = renderHook(() => MobileTransactionDetail({ txn, onBack: vi.fn() }));
    try {
      await settle();
      const text = words(page.result.current);
      expect(text).toContain('Bracelets on this sale');
      expect(text).not.toContain('Bracelets sent to the printer');
      expect(text).toContain('T1-AAAAAA · Not printed');
      expect(text).toContain('T1-BBBBBB · Not printed');
    } finally {
      page.unmount(); get.mockRestore(); link.mockRestore();
    }
  });

  it('the desktop card has the same heading and band states', () => {
    const source = readFileSync(resolve(__dirname, '../src/components/history/SaleDetail.tsx'), 'utf8');
    expect(source).not.toContain('Bracelets sent to the printer');
    expect(source).toContain('Bracelets on this sale');
    expect(source).toContain('bandPrint.get(b.id)');
  });
});
