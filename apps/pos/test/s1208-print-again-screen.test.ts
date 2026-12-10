import * as React from 'react';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ApiSaleBand, ApiSalePrintJob } from '@/api/history';
import { ReprintHistory } from '@/components/history/SaleDetail';
import { StepConfirmation, type SaleIssue } from '@/components/till/StepConfirmation';
import { LanguageProvider } from '@/i18n/LanguageContext';
import { buildSale } from '@/lib/sale';
import type { CartLine, Sale, TicketType } from '@/types';

/**
 * SCRUM-1208 — THE PAID SCREEN AND HISTORY, AS DRAWN.
 *
 * The payment confirmation carries the sale's printing rows only where the
 * till gives it its station (`printing`): SCRUM-1231 — a band the box
 * reported printed reads "Printed", with "Bands did not come out? Print
 * again" and the receipt's. Left out — every screen that drew
 * it before — nothing changes. History's reprint list has a Refresh button.
 */

vi.mock('@/components/till/AddOnsGrid', () => ({ AddOnsGrid: () => null }));
vi.mock('@/station/StationContext', () => ({ useStation: () => ({ station: null }) }));
vi.mock('wouter', () => ({ useLocation: () => ['/', vi.fn()] }));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ operator: { id: 'acc-zz', name: 'ZZ TEST staff' }, can: () => true, offlineUnlock: null }),
}));

beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => vi.unstubAllGlobals());

const markup = (element: ReactElement): string => {
  vi.stubGlobal('window', {
    localStorage: { getItem: () => 'en', setItem: () => undefined },
    location: { search: '' },
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
  return renderToStaticMarkup(createElement(LanguageProvider, null, element)).replace(/&#x27;/g, "'");
};

const SALE_ID = '0190a0a0-0000-7000-8000-0000000c1209';
const STATION = '0190a0a0-0000-7000-8000-00000000c209';
const KID_BAND = '0190a0a0-0000-7000-8000-0000000b1209';

const play = {
  id: '0190a0a0-0000-7000-8000-000000001209',
  name: '1 Hour Play',
  durationLabel: '1 Hour',
  hours: 1,
  prices: { tourist: { weekday: 420, weekend: 420 } },
  adultRules: { tourist: { kind: 'set_price', price: { weekday: 350, weekend: 350 } } },
  creditRule: { appliesTo: 'adults', basis: 'full_price' },
  gateAccess: true,
} as TicketType;
const line: CartLine = { id: 'line-zz', ticketType: play, tier: 'tourist', kids: 1, adults: 0, socks: 0, addOns: [], lineTotal: 420 };
const sale: Sale = buildSale({ id: SALE_ID, operatorId: 'op', operatorName: 'OTO', tier: 'tourist', lines: [line], paymentMethod: 'cash' });

const job = (over: Partial<ApiSalePrintJob>): ApiSalePrintJob => ({
  id: 'job-kid',
  kind: 'kids_wristband',
  role: 'kids_band',
  status: 'printed',
  stationId: STATION,
  deviceId: null,
  deviceLabel: 'ZZ TEST kids band printer',
  subjectType: 'band',
  subjectId: KID_BAND,
  reprintOf: null,
  reprintReason: null,
  requestedByName: null,
  errorCode: null,
  errorMessage: null,
  queuedAt: '2026-12-09T12:00:00.000Z',
  finishedAt: null,
  ...over,
});
const band: ApiSaleBand = {
  id: KID_BAND,
  kind: 'kid',
  status: 'active',
  shortCode: 'T1-ZZ1208',
  saleLineId: null,
  childId: null,
  childName: 'ZZ TEST child',
  printedJobId: 'job-kid',
  createdAt: '2026-12-09T12:00:00.000Z',
};
const issue: SaleIssue = {
  number: { kind: 'receipt', number: 'T1-001209' },
  bands: [band],
  lines: [],
  printJobs: [job({}), job({ id: 'job-receipt', kind: 'receipt', role: 'receipt', subjectType: 'sale', subjectId: SALE_ID })],
  grants: [],
  issuedVouchers: [],
};

describe('the payment confirmation’s printing rows', () => {
  it('SCRUM-1231: a band the box reported printed reads Printed, with a Print again for bands and for the receipt', () => {
    const html = markup(
      createElement(StepConfirmation, { sale, onNewSale: () => undefined, issue, printing: { stationId: null, mayReprint: true } }),
    );
    expect(html).toContain('data-testid="sale-print-status"');
    const kids = html.slice(html.indexOf('data-testid="sale-print-kids_bands"'), html.indexOf('data-testid="sale-print-receipt"'));
    expect(kids).toContain('>Printed<');
    expect(kids).not.toContain('Sent, not confirmed');
    expect(kids).not.toContain('check it came out');
    expect(kids).toContain('Bands did not come out? Print again');
    expect(html).toContain('Receipt did not come out? Print again');
    // The layout above it is as before.
    expect(html).toContain('Bracelets to Print');
  });

  it('without the till’s station given, the screen is drawn as before', () => {
    const html = markup(createElement(StepConfirmation, { sale, onNewSale: () => undefined, issue }));
    expect(html).not.toContain('sale-print-status');
    expect(html).not.toContain('Print again');
  });

  it('a sale the box lane closed offline has no platform read, so no rows', () => {
    const html = markup(
      createElement(StepConfirmation, {
        sale,
        onNewSale: () => undefined,
        boxIssue: { receiptNumber: 'T1-001209', bands: [band], lines: [] } as never,
        printing: { stationId: STATION, mayReprint: true },
      }),
    );
    expect(html).not.toContain('sale-print-status');
  });
});

describe('History’s reprint list', () => {
  const copy = job({ id: 'job-kid-2', reprintOf: 'job-kid', status: 'queued' });
  it('has a Refresh button where the sale can be read again', () => {
    const onRefresh = vi.fn();
    const html = markup(createElement(ReprintHistory, { jobs: [job({}), copy], bands: [band], madeBy: {}, fmt: () => '12:00', onRefresh }));
    expect(html).toContain('data-testid="reprint-history-refresh"');
    expect(html).toContain('Waiting');
    expect(markup(createElement(ReprintHistory, { jobs: [job({}), copy], bands: [band], madeBy: {}, fmt: () => '12:00' }))).not.toContain(
      'reprint-history-refresh',
    );
  });

  it('SCRUM-1231: a band copy the box called printed reads Printed; one the printer went silent after does not', () => {
    const html = markup(
      createElement(ReprintHistory, { jobs: [job({}), { ...copy, status: 'printed' }], bands: [band], madeBy: {}, fmt: () => '12:00' }),
    );
    expect(html).toContain('Printed · ZZ TEST kids band printer');
    expect(html).not.toContain('Sent, not confirmed');
    const silent = markup(
      createElement(ReprintHistory, {
        jobs: [job({}), { ...copy, status: 'failed', errorCode: 'PRINTER_SILENT_AFTER_JOB' }],
        bands: [band],
        madeBy: {},
        fmt: () => '12:00',
      }),
    );
    expect(silent).toContain('Sent, not confirmed');
  });
});
