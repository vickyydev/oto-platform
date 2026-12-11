import React, { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, NetworkError } from '@/api/client';
import { bridgeApi } from '@/api/bridge';
import { LONG_DEADLINE_MS, READ_DEADLINE_MS } from '@/api/deadline';
import { CustomerDisplayNotice } from '@/components/shared/CustomerDisplayNotice';
import { unpaidSaleReasons, type LeftBehindSale } from '@/lib/leftBehindSale';
import { LeftBehindSaleNotice } from '@/components/till/RedeemVoucher';
import { useHeldSales } from '@/lib/heldSales';
import { renderHook } from './support/hooks';

vi.mock('react', async original => ({ ...await original<typeof import('react')>(), ...await import('./support/hooks') }));
const stall = (_url: string, init: RequestInit) => new Promise<Response>((_, reject) => {
  init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
});
const send = vi.fn(stall);
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('React', React);
  vi.stubGlobal('window', Object.assign(new EventTarget(), { setInterval, clearInterval }));
  vi.stubGlobal('fetch', send);
  send.mockReset().mockImplementation(stall);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('SCRUM-1254 till request deadlines', () => {
  it.each([
    () => api.get('/me/station/link'),
    () => api.delete('/me/session/station?stationId=test'),
    () => api.post('/me/station/heartbeat', {}),
    () => bridgeApi.lease('ZZ TEST', 'synthetic'),
    () => bridgeApi.lookup('ZZ TEST', 'ZZ TEST'),
  ])('quick calls settle as the existing network error', async call => {
    const assertion = expect(call()).rejects.toBeInstanceOf(NetworkError);
    await vi.advanceTimersByTimeAsync(READ_DEADLINE_MS);
    await assertion;
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('applies the deadline when headers arrived but the body stalls', async () => {
    send.mockImplementation(async (_url, init) => ({
      status: 200, ok: true, json: () => stall('', init),
    }) as unknown as Response);
    const assertion = expect(api.get('/me')).rejects.toBeInstanceOf(NetworkError);
    await vi.advanceTimersByTimeAsync(READ_DEADLINE_MS);
    await assertion;
  });

  it.each([
    () => api.post('/payments/attempts', { actionId: 'synthetic' }),
    () => api.patch('/stock/adjustments', {}),
    () => api.getFile('/files/preview'),
    () => api.get('/analytics/reports/sales'),
    () => bridgeApi.intent('ZZ TEST', 'payment.start', { actionId: 'synthetic' }),
  ])('allows a long wait and never repeats a write or transfer', async call => {
    const assertion = expect(call()).rejects.toBeInstanceOf(NetworkError);
    await vi.advanceTimersByTimeAsync(LONG_DEADLINE_MS - 1);
    expect(send.mock.calls[0]?.[1].signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('asks for new permissions only after a missing permission response', async () => {
    const refused = vi.fn();
    window.addEventListener('oto:permission-denied', refused);
    for (const message of ['Outside this branch', 'Missing permission pos:sale:void']) {
      send.mockResolvedValueOnce(Response.json({ error: { code: 'FORBIDDEN', message } }, { status: 403 }));
      await expect(api.post('/sales/example/void')).rejects.toBeInstanceOf(ApiError);
    }
    expect(refused).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('the held-sales poll shows a lost read and recovers on its next tick', async () => {
    const hook = renderHook(() => useHeldSales({ branchId: 'ZZ TEST', enabled: true }));
    try {
      await vi.advanceTimersByTimeAsync(READ_DEADLINE_MS);
      expect(hook.result.current.error).toMatch(/No answer/);
      send.mockResolvedValueOnce(Response.json({ sales: [], counts: { held: 0, partPaid: 0 } }));
      await vi.advanceTimersByTimeAsync(20_000 - READ_DEADLINE_MS);
      expect(hook.result.current.error).toBeNull();
      expect(send).toHaveBeenCalledTimes(2);
    } finally { hook.unmount(); }
  });

  it('renders disabled controls beside the specific reason for each unpaid sale', () => {
    const sale: LeftBehindSale = { saleId: 'test-sale', resumable: true, stationName: 'ZZ TEST', occurredAt: null, grossSatang: null };
    const at = { canVoid: true, canCreate: true, resumed: false, chargeOpen: false, chargeRefusal: null as string | null };
    const drop = { ...sale, dropOffCharge: { mayResume: true } };
    const cases: Array<[LeftBehindSale, typeof at, string, string]> = [
      [sale, { ...at, canVoid: false }, 'Void that unpaid sale', 'Ask a manager'],
      [{ ...sale, resumable: false }, at, 'Resume this sale', 'person who opened or resumed'],
      [sale, { ...at, resumed: true }, 'Resume this sale', 'Finish the sale already resumed'],
      [drop, { ...at, canCreate: false }, 'Cancel', 'create sales and void them'],
      [drop, { ...at, canCreate: false }, 'Resume', 'permission to create sales'],
      [drop, { ...at, chargeOpen: true }, 'Resume', 'Finish the open sale or charge'],
      [{ ...drop, dropOffCharge: { mayResume: false } }, at, 'Resume', 'where it was opened'],
      [drop, { ...at, chargeRefusal: 'ZZ TEST charge already paid.' }, 'Resume', 'charge already paid'],
    ];
    for (const [left, counter, label, words] of cases) {
      const reason = unpaidSaleReasons(left, counter);
      const html = renderToStaticMarkup(createElement(LeftBehindSaleNotice, {
        sale: left, onDismiss: vi.fn(), voidReason: reason.void, resumeRefusal: reason.resume,
        ...(!reason.void && { onVoid: vi.fn() }), ...(!reason.resume && { onResume: vi.fn(), onResumeDropOff: vi.fn() }),
      }));
      expect(html).toMatch(new RegExp(`<button[^>]*disabled=""[^>]*>${label}</button>`));
      expect(html).toContain(words);
    }
  });

  it('offers manual number entry for a disconnected display or a lost presence read', () => {
    for (const disconnected of [true, false]) {
      const enter = vi.fn();
      const notice = CustomerDisplayNotice({ disconnected, unavailable: !disconnected, numberStep: true, onEnterNumber: enter });
      const html = renderToStaticMarkup(notice!);
      expect(html).toContain(disconnected ? 'Customer display not connected' : 'has not answered');
      expect(html).toContain('Enter number here');
      notice!.props.children.at(-1).props.onClick();
      expect(enter).toHaveBeenCalledOnce();
    }
    expect(renderToStaticMarkup(createElement(CustomerDisplayNotice, { disconnected: false, unavailable: false }))).toBe('');
  });
});
