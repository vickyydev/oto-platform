import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { chargeOrderToParty } from '@/api/partyGuestOrders';

/**
 * SCRUM-1200 (wave 2) — a guest's order the host pays, charged to the party
 * bill at the food station, carries what the kitchen needs for each item: its
 * preparation station and its own note, and the order's note. The platform
 * prints the kitchen and bar tickets from them (`party-order-tickets.ts`).
 */

const BRANCH = '0190a0a0-0000-7000-8000-00000000b001';
const PARTY = '0190a0a0-0000-7000-8000-0000000e1200';
const BAND = '0190a0a0-0000-7000-8000-0000000ba001';
const TILL = '0190a0a0-0000-7000-8000-00000000c001';

vi.mock('@/api/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/api/client')>();
  return { ...original, api: { ...original.api, get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn() } };
});

const postMock = vi.mocked(api.post);

beforeEach(() => {
  postMock.mockReset();
});

describe('the host pays at the food station: the order carries its kitchen details', () => {
  const ids = { id: '0190a0a0-0000-7000-8000-0000000a1200', actionId: '0190a0a0-0000-7000-8000-0000000a1201' };

  it("carries the platform's note when a ticket did not go to a printer, so the toast says so", async () => {
    const note = 'Bar ticket not printed — no bar printer at this station';
    postMock.mockResolvedValueOnce({ replayed: false, receiptNotes: [note] });
    const out = await chargeOrderToParty({
      branchId: BRANCH,
      eventId: PARTY,
      bandId: BAND,
      items: [{ name: 'ZZ TEST Juice', qty: 1, lineTotal: 60, prepStation: 'bar' }],
      total: 60,
      stationId: TILL,
      ids,
    });
    expect(out).toEqual({ ok: true, notes: [note] });
  });

  it('sends each item with its preparation station and note, and the order note, beside the band', async () => {
    postMock.mockResolvedValueOnce({});
    const out = await chargeOrderToParty({
      branchId: BRANCH,
      eventId: PARTY,
      bandId: BAND,
      items: [
        { name: 'ZZ TEST Burger (No onion)', qty: 1, lineTotal: 180, prepStation: 'kitchen', note: ' well done ' },
        { name: 'ZZ TEST Juice', qty: 2, lineTotal: 120, prepStation: 'bar' },
        { name: 'ZZ TEST Water', qty: 1, lineTotal: 20, prepStation: 'none', note: '  ' },
      ],
      total: 320,
      orderNote: ' table 4 ',
      stationId: TILL,
      ids,
    });
    expect(out.ok).toBe(true);
    expect(postMock).toHaveBeenCalledWith(
      `/parties/${PARTY}/charges`,
      {
        branchId: BRANCH,
        chargeId: ids.id,
        actionId: ids.actionId,
        kind: 'fnb',
        items: [
          { name: 'ZZ TEST Burger (No onion)', qty: 1, lineTotalSatang: 18_000, prepStation: 'kitchen', note: 'well done' },
          { name: 'ZZ TEST Juice', qty: 2, lineTotalSatang: 12_000, prepStation: 'bar' },
          { name: 'ZZ TEST Water', qty: 1, lineTotalSatang: 2_000, prepStation: 'none' },
        ],
        totalSatang: 32_000,
        bandId: BAND,
        orderNote: 'table 4',
        stationId: TILL,
      },
      { idempotencyKey: `party-charge:${ids.id}`, headers: { 'x-oto-action-id': ids.actionId } },
    );
  });

  it('an order with no kitchen details sends the charge as before', async () => {
    postMock.mockResolvedValueOnce({});
    await chargeOrderToParty({
      branchId: BRANCH,
      eventId: PARTY,
      bandId: BAND,
      items: [{ name: 'ZZ TEST Fries', qty: 2, lineTotal: 180 }],
      total: 180,
      ids,
    });
    expect(postMock.mock.calls[0]![1]).toEqual({
      branchId: BRANCH,
      chargeId: ids.id,
      actionId: ids.actionId,
      kind: 'fnb',
      items: [{ name: 'ZZ TEST Fries', qty: 2, lineTotalSatang: 18_000 }],
      totalSatang: 18_000,
      bandId: BAND,
    });
  });

  it('the food station sends each line\'s station as its food sale line resolves it, its note and the order note', () => {
    const source = readFileSync(fileURLToPath(new URL('../src/pages/OrderStation.tsx', import.meta.url)), 'utf8');
    const charge = source.slice(source.indexOf('const chargeToParty'), source.indexOf('const resetOrder'));
    expect(charge).toMatch(/prepStation: effectivePrepStation\(l\.menuItem\)/);
    expect(charge).toMatch(/note: l\.note\.trim\(\)/);
    expect(charge).toMatch(/orderNote: orderNote\.trim\(\)/);
    expect(charge).not.toMatch(/No kitchen ticket prints/);
  });
});
