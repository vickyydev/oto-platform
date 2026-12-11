import { afterEach, expect, it, vi } from 'vitest';
import { clearTicketGateDraft, keepDisplacedTicketGateDraft, readTicketGateDraft, writeTicketGateDraft, type TicketGateDraft } from '@/lib/ticketGateDraft';

afterEach(() => vi.unstubAllGlobals());

it('only restores the current station, branch and cashier in the same tab for a short reload', () => {
  const store = new Map<string, string>();
  vi.stubGlobal('sessionStorage', { setItem: (k: string, v: string) => store.set(k, v),
    getItem: (k: string) => store.get(k), removeItem: (k: string) => store.delete(k) });
  let navigation = 'reload';
  vi.stubGlobal('performance', { getEntriesByType: () => [{ type: navigation }] });
  const scope = JSON.stringify(['cashier-a', 'till-a', 'park-a']);
  const draft = { scope, visitorId: 'visit', saleKey: 'sale', tier: 'tourist', slots: [{}], lines: [{}],
    displaySlots: [], places: [], writeKeys: [], stayIds: [], waiverIds: [], childIds: [], matched: [],
    discounts: [], manualDiscounts: [], confirmed: [], confirmations: [] } as unknown as TicketGateDraft;
  writeTicketGateDraft(draft, 1_000_000);
  expect(readTicketGateDraft(scope, 1_000_010)?.visitorId).toBe('visit');
  expect(readTicketGateDraft(JSON.stringify(['cashier-b', 'till-a', 'park-a']), 1_000_010)).toBeNull();
  expect(readTicketGateDraft(JSON.stringify(['cashier-a', 'till-b', 'park-a']), 1_000_010)).toBeNull();
  expect(readTicketGateDraft(JSON.stringify(['cashier-a', 'till-a', 'park-b']), 1_000_010)).toBeNull();
  expect(readTicketGateDraft(scope, 1_300_000)).toBeNull();
  navigation = 'navigate';
  expect(readTicketGateDraft(scope, 1_000_010)).toBeNull();
  writeTicketGateDraft(draft);
  expect(keepDisplacedTicketGateDraft(scope)).toBe(true);
  expect(readTicketGateDraft(scope)?.visitorId).toBe('visit');
  clearTicketGateDraft();
  navigation = 'reload';
  expect(readTicketGateDraft(scope, 1_000_010)).toBeNull();
});
