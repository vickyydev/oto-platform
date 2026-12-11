import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bridgeApi, holdBoxSession, setBridgeOrigin } from '@/api/bridge';
import { observeReceipt } from '@/api/boxSales';

/**
 * SCRUM-1208 — THE BOX IS TOLD A RECEIPT NUMBER WITHOUT LOCKING THE TILL.
 *
 * After an online sale the till tells its counter box which receipt number
 * the platform used (`receipt.observed`), best effort. A till signed in by
 * phone and password holds no box session until its first unlock, and the
 * box answers 401 BOX_SESSION_REQUIRED: that answer opened the password
 * screen straight after the sale. The call is background bookkeeping, as the
 * display publish is: it is quietly dropped, and the next sale made with a
 * session tells the box. A real staff intent still opens the password screen.
 */
const station = '018f0000-0000-7000-8000-0000000057a1';
const refuse = () => vi.fn(async () => new Response(JSON.stringify({ error: {
  code: 'BOX_SESSION_REQUIRED', message: 'Unlock this till on its box first',
} }), { status: 401 }));

beforeEach(() => {
  vi.stubEnv('VITE_BOX_BRIDGE_ZONE', 'example.test');
  vi.stubGlobal('window', new EventTarget());
  setBridgeOrigin('https://counter.example.test');
  holdBoxSession(null);
});
afterEach(() => {
  setBridgeOrigin(null);
  vi.unstubAllGlobals(); vi.unstubAllEnvs();
});

describe('receipt.observed after an online sale, with no box session', () => {
  it('sends no receipt note to the platform for a physical box with no trusted bridge', () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    setBridgeOrigin(null, false);
    observeReceipt(station, 'ZZ-000123');
    setBridgeOrigin('https://untrusted.example.invalid', false);
    observeReceipt(station, 'ZZ-000124');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('continues to observe directly on the physical bridge and through the platform for a virtual box', async () => {
    const fetch = vi.fn(async (_url: string) => Response.json({ document: {}, result: {} }));
    vi.stubGlobal('fetch', fetch);
    setBridgeOrigin('https://counter.example.test', false);
    observeReceipt(station, 'ZZ-000123');
    setBridgeOrigin(null, true);
    observeReceipt(station, 'ZZ-000124');
    expect(fetch.mock.calls.map(call => String(call[0]))).toEqual([
      `https://counter.example.test/box/v1/station/${station}/intents`, `/api/box/v1/station/${station}/intents`,
    ]);
  });

  it('never opens the password screen', async () => {
    const locked = vi.fn(); window.addEventListener('oto:session-locked', locked);
    const fetch = refuse();
    vi.stubGlobal('fetch', fetch);
    observeReceipt(station, 'T1-000123');
    await new Promise((r) => setTimeout(r, 20));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(locked).not.toHaveBeenCalled();
  });

  it('a staff intent refused the same way still opens it', async () => {
    const locked = vi.fn(); window.addEventListener('oto:session-locked', locked);
    vi.stubGlobal('fetch', refuse());
    await expect(bridgeApi.intent(station, 'sale.open', {})).rejects.toMatchObject({ code: 'BOX_SESSION_REQUIRED' });
    expect(locked).toHaveBeenCalledTimes(1);
  });
});
