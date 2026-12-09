// @vitest-environment jsdom
//
// SCRUM-1208 — a network band printer that does not answer the box's question
// (`PRINTER_NOT_ANSWERING`): the till's alert names it with the band checks,
// a held band reads "Waiting", a band the printer went silent after reads
// "Sent, not confirmed", and the reprint window asks first.
import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { jobStateOf, printerFaultOf, reprintCautions, type PrintJobLike, type PrinterLike } from '@/lib/printingState';

const stationPrinters = vi.hoisted(() => vi.fn());
vi.mock('@/api/platform', () => ({
  printApi: {
    stationPrinters: (...args: unknown[]) => stationPrinters(...args),
    stationPrinting: vi.fn(),
    clearWaiting: vi.fn(),
    reprintJob: vi.fn(),
  },
}));
vi.mock('@/station/StationContext', () => ({
  useStation: () => ({ station: { stationId: 'st-1', stationName: 'ZZ TEST Till' } }),
}));
vi.mock('@/auth/OperatorContext', () => ({
  useOperator: () => ({ can: () => true, operator: { name: 'ZZ TEST Staff' } }),
}));

const { PrinterAlertBanner } = await import('@/components/printing/PrinterAlertBanner');

const band = (over: Partial<PrinterLike> = {}): PrinterLike => ({
  deviceId: 'dev-band',
  label: 'ZZ TEST Kids band printer',
  role: 'kids_band',
  reachability: 'reachable',
  paperStatus: 'unknown',
  lastError: 'PRINTER_NOT_ANSWERING',
  queued: 1,
  family: 'band',
  confirms: false,
  ...over,
});

const NOW = new Date('2026-12-10T02:00:00.000Z');

const job = (over: Partial<PrintJobLike> = {}): PrintJobLike => ({
  id: 'job-1',
  deviceId: 'dev-band',
  role: 'kids_band',
  kind: 'kids_wristband',
  status: 'queued',
  errorCode: 'PRINTER_NOT_ANSWERING',
  errorMessage: null,
  queuedAt: new Date(NOW.getTime() - 60_000).toISOString(),
  dispatch: 'taken',
  ...over,
});

describe('SCRUM-1208 — the rules for a band printer not answering', () => {
  it('is a fault, with the band checks, and not "not reachable"', () => {
    const fault = printerFaultOf(band());
    expect(fault?.problem).toBe('Not answering');
    expect(fault?.check).toContain('black mark');
    expect(fault?.check).toContain('cover is closed');
    expect(fault?.check).toContain('light is green');
  });

  it('a band the box holds reads Waiting, with the reason', () => {
    expect(jobStateOf(job(), band()).text).toBe('Waiting — printer not answering · the box holds it');
  });

  it('a band the printer went silent after reads Sent, not confirmed', () => {
    const v = jobStateOf(job({ status: 'failed' }), band());
    expect(v.state).toBe('sent_unconfirmed');
    expect(v.reason).toContain('check whether it came out');
  });

  it('a reprint asks first', () => {
    const cautions = reprintCautions([band()], [job({ status: 'failed' })], ['kids_band'], NOW);
    expect(cautions).toHaveLength(1);
    expect(cautions[0]?.fault?.problem).toBe('Not answering');
    expect(cautions[0]?.unconfirmed).toBe(1);
  });
});

let root: Root;
let host: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('React', React);
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  stationPrinters.mockReset();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('SCRUM-1208 — the alert strip', () => {
  it('names the printer, says it is not answering and what to check', async () => {
    stationPrinters.mockResolvedValueOnce({
      printers: [{ ...band(), kind: 'band_printer', lastSeenAt: null }],
    });
    await act(async () => root.render(React.createElement(PrinterAlertBanner)));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const alert = document.querySelector('[data-testid="printer-alert"]');
    expect(alert?.textContent).toContain('ZZ TEST Kids band printer: Not answering · 1 waiting');
    expect(alert?.textContent).toContain('sit on the black mark');
  });
});
