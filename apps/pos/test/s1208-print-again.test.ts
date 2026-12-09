import * as React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { toTxn, type ApiSaleDetail, type ApiSalePrintJob, type HistoryTxn } from '@/api/history';
import type { ApiPanelJob, ApiPanelPrinter } from '@/api/platform';
import { stationLinkApi } from '@/station/link';
import { REPRINT_REFRESH_MS, useSaleDetail } from '@/components/history/SaleDetail';
import { SALE_PRINT_POLL_MS, SalePrintStatus, type SalePrintStatusProps } from '@/components/printing/SalePrintStatus';
import {
  reprintsAwaitingPrinter,
  salePrintCounts,
  salePrintGroups,
  salePrintWaiting,
} from '@/lib/salePrintStatus';
import { settle } from './support/fixtures';
import { renderHook } from './support/hooks';

/**
 * SCRUM-1208 — "BANDS DID NOT COME OUT? PRINT AGAIN".
 *
 * A band printer with its cover open, or its band off the black mark, takes a
 * band job and prints nothing, and cannot say so. Pinned here:
 *
 *  1. the payment confirmation's rows: each kind of paper the sale sent, in the
 *     Printing panel's four states and from its read, read again every few
 *     seconds while anything is waiting, with a "Print again" that reprints
 *     that kind for this sale and asks first where the reprint window would;
 *  2. History's reprint list reading the sale again by itself while a copy is
 *     pending, and stopping when nothing is, or when the sale is closed;
 *  3. never "Printed" for a band printer, which cannot confirm.
 */

vi.mock('react', async (original) => ({ ...(await original<typeof import('react')>()), ...(await import('./support/hooks')) }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: { stationId: '0190a0a0-0000-7000-8000-00000000c208' } }) }));
vi.mock('wouter', () => ({ useLocation: () => ['/', vi.fn()] }));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ operator: { id: 'acc-zz', name: 'ZZ TEST staff' }, can: () => true, offlineUnlock: null }),
}));

const STATION = '0190a0a0-0000-7000-8000-00000000c208';
const SALE = '0190a0a0-0000-7000-8000-0000000c1208';
const KID_BAND = '0190a0a0-0000-7000-8000-0000000b0001';
const ADULT_BAND = '0190a0a0-0000-7000-8000-0000000b0002';
const BAND_PRINTER = '0190a0a0-0000-7000-8000-0000000d0001';
const RECEIPT_PRINTER = '0190a0a0-0000-7000-8000-0000000d0002';

const NOW = Date.parse('2026-12-09T12:00:00.000Z');
const minutesAgo = (m: number) => new Date(NOW - m * 60_000).toISOString();

const printer = (over: Partial<ApiPanelPrinter>): ApiPanelPrinter => ({
  deviceId: BAND_PRINTER,
  label: 'ZZ TEST kids band printer',
  role: 'kids_band',
  kind: 'printer',
  reachability: 'reachable',
  paperStatus: 'ok',
  lastError: null,
  lastSeenAt: null,
  queued: 0,
  family: 'band',
  confirms: false,
  ...over,
});
const bandPrinter = printer({});
const receiptPrinter = printer({ deviceId: RECEIPT_PRINTER, label: 'ZZ TEST receipt printer', role: 'receipt', family: 'receipt', confirms: true });

const job = (over: Partial<ApiPanelJob>): ApiPanelJob => ({
  id: 'job-kid',
  deviceId: BAND_PRINTER,
  deviceLabel: 'ZZ TEST kids band printer',
  role: 'kids_band',
  kind: 'kids_wristband',
  status: 'printed',
  errorCode: null,
  errorMessage: null,
  reprintOf: null,
  subjectType: 'band',
  subjectId: KID_BAND,
  attempts: 1,
  queuedAt: minutesAgo(20),
  startedAt: null,
  finishedAt: null,
  dispatch: 'taken',
  ...over,
});
const receiptJob = (over: Partial<ApiPanelJob> = {}) =>
  job({ id: 'job-receipt', deviceId: RECEIPT_PRINTER, role: 'receipt', kind: 'receipt', subjectType: 'sale', subjectId: SALE, ...over });

const saleJob = (over: Partial<ApiSalePrintJob>): ApiSalePrintJob => ({
  id: 'job-kid',
  kind: 'kids_wristband',
  role: 'kids_band',
  status: 'printed',
  stationId: STATION,
  deviceId: BAND_PRINTER,
  deviceLabel: 'ZZ TEST kids band printer',
  subjectType: 'band',
  subjectId: KID_BAND,
  reprintOf: null,
  reprintReason: null,
  requestedByName: null,
  errorCode: null,
  errorMessage: null,
  queuedAt: minutesAgo(20),
  finishedAt: null,
  ...over,
});

const input = (jobs: ApiPanelJob[], printers: ApiPanelPrinter[] = [bandPrinter, receiptPrinter], known: string[] = []) => ({
  saleId: SALE,
  kidBandIds: [KID_BAND],
  adultBandIds: [ADULT_BAND],
  knownJobIds: new Set(known),
  jobs,
  printers,
});

// --- Reading an element tree --------------------------------------------------------

interface El {
  type: unknown;
  props: Record<string, unknown> & { children?: unknown };
}
const isEl = (n: unknown): n is El => !!n && typeof n === 'object' && 'type' in n && 'props' in n;
function* walk(node: unknown): Generator<El> {
  if (Array.isArray(node)) {
    for (const child of node) yield* walk(child);
    return;
  }
  if (!isEl(node)) return;
  yield node;
  for (const value of Object.values(node.props)) {
    if (Array.isArray(value) || isEl(value)) yield* walk(value);
  }
}
const textOf = (node: unknown): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isEl(node)) return ` ${textOf(node.props.children)} `;
  return '';
};
const byTestId = (tree: unknown, id: string): El | null => {
  for (const el of walk(tree)) if (el.props['data-testid'] === id) return el;
  return null;
};
const words = (el: El | null) => (el ? textOf(el.props.children).replace(/\s+/g, ' ').trim() : '');
const buttonSaying = (tree: unknown, text: string): El | null => {
  for (const el of walk(tree)) if (typeof el.props.onClick === 'function' && words(el) === text) return el;
  return null;
};

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// --- 1. The rules -------------------------------------------------------------------

describe('a sale’s paper by kind', () => {
  it('a band on a printer that cannot confirm is Sent, not confirmed; a receipt on one that can is Printed', () => {
    const groups = salePrintGroups(input([job({}), receiptJob()]));
    expect(groups.map((g) => [g.kind, g.view.label])).toEqual([
      ['kids_bands', 'Sent, not confirmed'],
      ['receipt', 'Printed'],
    ]);
    expect(groups[0]!.view.reason).toContain('does not confirm');
    expect(salePrintWaiting(groups)).toBe(false);
  });

  it('a job the box has not taken is Waiting, with the printer’s fault in words', () => {
    const groups = salePrintGroups(
      input([job({ status: 'queued', dispatch: 'not_taken' })], [printer({ lastError: 'PRINTER_COVER_OPEN' })]),
    );
    expect(groups[0]!.view.text).toBe('Waiting — cover open · not sent yet');
    expect(salePrintWaiting(groups)).toBe(true);
  });

  it('a band printed again is judged by its newest copy; another sale’s jobs are not counted', () => {
    const groups = salePrintGroups(
      input([
        job({ status: 'failed', errorCode: 'PRINTER_PAPER_JAM' }),
        job({ id: 'job-kid-2', reprintOf: 'job-kid', status: 'queued', dispatch: 'taken', queuedAt: minutesAgo(1) }),
        job({ id: 'job-other', subjectId: '0190a0a0-0000-7000-8000-0000000bffff' }),
        receiptJob({ id: 'job-other-receipt', subjectId: '0190a0a0-0000-7000-8000-0000000cffff' }),
      ]),
    );
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ kind: 'kids_bands', items: 1, state: 'waiting' });
  });

  it('two bands in different states: the row says the one to act on first, and the counts', () => {
    const groups = salePrintGroups({
      ...input([
        job({ id: 'job-a', subjectType: 'band', subjectId: KID_BAND }),
        job({ id: 'job-b', subjectId: 'kid-2', status: 'failed', errorCode: 'PRINTER_PAPER_OUT' }),
      ]),
      kidBandIds: [KID_BAND, 'kid-2'],
    });
    expect(groups[0]).toMatchObject({ state: 'not_printed', items: 2 });
    expect(salePrintCounts(groups[0]!)).toBe('1 not printed · 1 sent, not confirmed');
  });

  it('the sale’s own jobs count by id where the read has no subject to match', () => {
    const groups = salePrintGroups(
      input([job({ id: 'job-adult', kind: 'adult_wristband', subjectType: null, subjectId: null, role: 'adult_band', deviceId: null })], [], ['job-adult']),
    );
    expect(groups.map((g) => [g.kind, g.state])).toEqual([['adult_bands', 'sent_unconfirmed']]);
  });

  it('History reads again while a copy is Waiting, or was Sent, not confirmed in the last ten minutes', () => {
    const copy = (over: Partial<ApiSalePrintJob>) => saleJob({ reprintOf: 'job-kid', ...over });
    expect(reprintsAwaitingPrinter([copy({ status: 'queued' })], NOW)).toBe(true);
    expect(reprintsAwaitingPrinter([copy({ status: 'printed', queuedAt: minutesAgo(2) })], NOW)).toBe(true);
    expect(reprintsAwaitingPrinter([copy({ status: 'printed', queuedAt: minutesAgo(11) })], NOW)).toBe(false);
    expect(reprintsAwaitingPrinter([copy({ status: 'failed', errorCode: 'PRINTER_PAPER_OUT' })], NOW)).toBe(false);
    expect(reprintsAwaitingPrinter([copy({ kind: 'receipt', role: 'receipt', status: 'printed' })], NOW)).toBe(false);
    // A first print is not the reprint list's.
    expect(reprintsAwaitingPrinter([saleJob({ status: 'queued' })], NOW)).toBe(false);
  });
});

// --- 1. The confirmation screen's rows ----------------------------------------------

function rows(props: Partial<SalePrintStatusProps> = {}) {
  return renderHook((p: SalePrintStatusProps) => SalePrintStatus(p), {
    saleId: SALE,
    stationId: STATION,
    mayReprint: true,
    kidBandIds: [KID_BAND],
    adultBandIds: [],
    saleJobs: [saleJob({}), saleJob({ id: 'job-receipt', kind: 'receipt', role: 'receipt', subjectType: 'sale', subjectId: SALE, deviceId: RECEIPT_PRINTER })],
    ...props,
  });
}

describe('the payment confirmation’s printing rows', () => {
  it('shows each kind’s state from the station’s printing read, and the two buttons', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ printers: [bandPrinter, receiptPrinter], jobs: [job({}), receiptJob()] });
    const r = rows();
    await settle();
    expect(get).toHaveBeenCalledWith(`/stations/${STATION}/printing`);
    expect(words(byTestId(byTestId(r.result.current, 'sale-print-kids_bands'), 'sale-print-state'))).toBe('Sent, not confirmed');
    expect(words(byTestId(byTestId(r.result.current, 'sale-print-receipt'), 'sale-print-state'))).toBe('Printed');
    expect(words(byTestId(r.result.current, 'sale-print-again-kids_bands'))).toBe('Bands did not come out? Print again');
    expect(words(byTestId(r.result.current, 'sale-print-again-receipt'))).toBe('Receipt did not come out? Print again');
    // Nothing is waiting: it does not read again.
    vi.advanceTimersByTime(SALE_PRINT_POLL_MS * 3);
    await settle();
    expect(get).toHaveBeenCalledTimes(1);
    r.unmount();
  });

  it('reads again every few seconds while anything waits, and stops once nothing does', async () => {
    const get = vi
      .spyOn(api, 'get')
      .mockResolvedValueOnce({ printers: [bandPrinter], jobs: [job({ status: 'queued', dispatch: 'taken' })] })
      .mockResolvedValue({ printers: [bandPrinter], jobs: [job({})] });
    const r = rows();
    await settle();
    expect(words(byTestId(byTestId(r.result.current, 'sale-print-kids_bands'), 'sale-print-state'))).toBe('Waiting');
    vi.advanceTimersByTime(SALE_PRINT_POLL_MS);
    await settle();
    expect(get).toHaveBeenCalledTimes(2);
    expect(words(byTestId(byTestId(r.result.current, 'sale-print-kids_bands'), 'sale-print-state'))).toBe('Sent, not confirmed');
    vi.advanceTimersByTime(SALE_PRINT_POLL_MS * 3);
    await settle();
    expect(get).toHaveBeenCalledTimes(2);
    r.unmount();
  });

  it('“Print again” reprints that kind for this sale when nothing needs asking', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ printers: [bandPrinter, receiptPrinter], jobs: [job({}), receiptJob()] });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ jobs: [saleJob({ id: 'job-kid-2', reprintOf: 'job-kid', status: 'queued' })], bands: [], notes: [] });
    const r = rows();
    await settle();
    (byTestId(r.result.current, 'sale-print-again-kids_bands')!.props.onClick as () => void)();
    await settle();
    expect(post).toHaveBeenCalledTimes(1);
    const [path, body, options] = post.mock.calls[0]!;
    expect(path).toBe(`/sales/${SALE}/reprints`);
    expect(body).toMatchObject({ kind: 'kids_bands' });
    expect((options as { idempotencyKey: string }).idempotencyKey).toMatch(new RegExp(`^reprint:${SALE}:kids_bands:`));
    expect(words(byTestId(r.result.current, 'sale-print-note'))).toBe('Sent to the printer again — not confirmed yet.');
    r.unmount();
  });

  it('asks first, as the reprint window does, when the band printer was just sent a band it cannot confirm', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ printers: [bandPrinter], jobs: [job({ queuedAt: minutesAgo(1) })] });
    const post = vi.spyOn(api, 'post').mockResolvedValue({ jobs: [], bands: [], notes: ['Kids bracelet not printed — no kids band printer at this station'] });
    const r = rows({ saleJobs: [saleJob({ queuedAt: minutesAgo(1) })] });
    await settle();
    (byTestId(r.result.current, 'sale-print-again-kids_bands')!.props.onClick as () => void)();
    await settle();
    expect(post).not.toHaveBeenCalled();
    expect(byTestId(r.result.current, 'reprint-check')).not.toBeNull();
    (buttonSaying(r.result.current, 'Reprint anyway')!.props.onClick as () => void)();
    await settle();
    expect(post).toHaveBeenCalledTimes(1);
    // Nothing queued: the platform's sentence says why, never "sent".
    expect(words(byTestId(r.result.current, 'sale-print-note'))).toBe('Kids bracelet not printed — no kids band printer at this station');
    r.unmount();
  });

  it('without a station it shows the sale’s own read; without the permission it shows no button', async () => {
    const get = vi.spyOn(api, 'get');
    const r = rows({ stationId: null, mayReprint: false });
    await settle();
    expect(get).not.toHaveBeenCalled();
    expect(words(byTestId(byTestId(r.result.current, 'sale-print-kids_bands'), 'sale-print-state'))).toBe('Sent, not confirmed');
    expect(byTestId(r.result.current, 'sale-print-again-kids_bands')).toBeNull();
    r.unmount();
  });

  it('shows nothing for a sale that sent nothing to a printer', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ printers: [bandPrinter], jobs: [] });
    const r = rows({ saleJobs: [] });
    await settle();
    expect(r.result.current).toBeNull();
    r.unmount();
  });
});

// --- 2. History's reprint list reads again by itself --------------------------------

const ticketSale = (): HistoryTxn =>
  toTxn(
    {
      id: SALE,
      branchId: 'branch-1',
      stationId: STATION,
      memberId: null,
      visitId: null,
      businessDate: '2026-12-09',
      occurredAt: minutesAgo(30),
      status: 'finalised',
      pricingMode: 'weekday',
      pricingModeReason: 'Weekday',
      customerTier: 'tourist',
      receiptNumber: 'T1-001208',
      receiptSeries: 'T1',
      receiptSeq: 1208,
      finalisedAt: minutesAgo(30),
      note: null,
      totals: {
        subtotalSatang: 42_000,
        manualDiscountSatang: 0,
        promoDiscountSatang: 0,
        discountSatang: 0,
        netSatang: 42_000,
        serviceChargeSatang: 0,
        taxInclusiveSatang: 0,
        taxExclusiveSatang: 0,
        grossSatang: 42_000,
        unappliedDiscountSatang: 0,
        refundedSatang: 0,
      },
      soldBy: { accountId: 'account-1', name: 'ZZ TEST staff' },
      stationName: 'ZZ TEST till',
      member: null,
      lineKinds: ['kids'],
      revenueCategories: ['tickets'],
    },
    {},
  );

const detailWith = (printJobs: ApiSalePrintJob[]): ApiSaleDetail => ({
  sale: ticketSale().ledger,
  lines: [],
  discounts: [],
  taxBreakdown: null,
  attempts: [],
  refunds: [],
  printJobs,
});

describe('History’s reprint list', () => {
  it('reads the sale again while a copy waits, stops when nothing is pending, and when the sale closes', async () => {
    const copy = saleJob({ id: 'job-kid-2', reprintOf: 'job-kid', status: 'queued', queuedAt: minutesAgo(1) });
    const get = vi
      .spyOn(api, 'get')
      .mockResolvedValueOnce(detailWith([saleJob({}), copy]))
      .mockResolvedValueOnce(detailWith([saleJob({}), { ...copy, status: 'failed', errorCode: 'PRINTER_PAPER_OUT' }]));
    vi.spyOn(stationLinkApi, 'read').mockResolvedValue({ stationId: STATION, boxId: null, offline: false });
    const txn = ticketSale();
    const hook = renderHook(() => useSaleDetail({ txn, onBack: vi.fn() }));
    await settle();
    const saleReads = () => get.mock.calls.filter(([path]) => path === `/sales/${SALE}`).length;
    expect(saleReads()).toBe(1);
    vi.advanceTimersByTime(REPRINT_REFRESH_MS);
    await settle();
    expect(saleReads()).toBe(2);
    // The copy has its answer (Not printed): nothing pending, no more reads.
    vi.advanceTimersByTime(REPRINT_REFRESH_MS * 3);
    await settle();
    expect(saleReads()).toBe(2);
    hook.unmount();
  });

  it('a sale closed on screen stops reading', async () => {
    const copy = saleJob({ id: 'job-kid-2', reprintOf: 'job-kid', status: 'queued', queuedAt: minutesAgo(1) });
    const get = vi.spyOn(api, 'get').mockResolvedValue(detailWith([saleJob({}), copy]));
    vi.spyOn(stationLinkApi, 'read').mockResolvedValue({ stationId: STATION, boxId: null, offline: false });
    const txn = ticketSale();
    const hook = renderHook(() => useSaleDetail({ txn, onBack: vi.fn() }));
    await settle();
    hook.unmount();
    const before = get.mock.calls.length;
    vi.advanceTimersByTime(REPRINT_REFRESH_MS * 3);
    await settle();
    expect(get.mock.calls.length).toBe(before);
  });
});
