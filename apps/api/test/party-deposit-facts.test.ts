import { describe, expect, it } from 'vitest';
import { isPartyDepositFact } from '@oto/shared';
import { depositWithFacts, overlayPartyEdits } from '../src/services/party-tab';
import type { SeamEvent } from '../src/services/otoapp-events';

/**
 * SCRUM-1100 (H1) — the deposit facts the platform took or confirmed (a deposit
 * taken at the POS, a link paid through the gateway), laid over the OTO App's
 * deposit until the app confirms them. Pure: the rule the bill, the settle
 * quote, the settlement and a link paid later all read the deposit through.
 *
 *   - a fact waiting for the app (pending) or refused by it (failed) is never
 *     dropped: the deposit is never less than the fact says, whatever the app
 *     changed since (a BEO saved after the money was taken);
 *   - a fact the app confirmed is the app's figure, which wins (a manager's
 *     deliberate correction stands);
 *   - a fact never lowers a figure the app already holds above it;
 *   - a till's ordinary edit keeps its own rule (shown until the app changed
 *     the party after it).
 */

const now = new Date('2026-12-02T08:00:00.000Z');
const before = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

const event = (o: Partial<SeamEvent> = {}): SeamEvent =>
  ({
    id: '0190a0a0-0000-7000-8000-0000000e0e04',
    branchId: '0190a0a0-0000-7000-8000-00000000b001',
    type: 'party',
    title: 'ZZ TEST Mila turns 6',
    startDate: '2026-12-12',
    depositSatang: 200_000,
    depositDate: '2026-11-20',
    updatedAt: before(60),
    ...o,
  }) as SeamEvent;

type Edit = Parameters<typeof overlayPartyEdits>[1][number];
const edit = (o: { fields: Record<string, unknown>; syncState?: 'pending' | 'synced' | 'failed'; createdAt?: Date }): Edit =>
  ({
    id: `edit-${Math.random()}`,
    fields: o.fields,
    syncState: o.syncState ?? 'pending',
    createdAt: o.createdAt ?? before(5),
  }) as unknown as Edit;

const posFact = (depositSatang: number, syncState: 'pending' | 'synced' | 'failed' = 'pending', createdAt = before(5)) =>
  edit({ fields: { depositSatang, depositDate: '2026-12-02', fact: 'pos_deposit' }, syncState, createdAt });

describe('isPartyDepositFact', () => {
  it('is a fact naming the deposit figure, and nothing else', () => {
    expect(isPartyDepositFact({ depositSatang: 500_000, fact: 'pos_deposit' })).toBe(true);
    expect(isPartyDepositFact({ depositSatang: 500_000, fact: 'gateway_deposit' })).toBe(true);
    expect(isPartyDepositFact({ depositSatang: 500_000 })).toBe(false);
    expect(isPartyDepositFact({ depositSatang: 500_000, fact: 'something_else' })).toBe(false);
    expect(isPartyDepositFact({ fact: 'pos_deposit' })).toBe(false);
    expect(isPartyDepositFact(null)).toBe(false);
  });
});

describe('depositWithFacts — the deposit a settlement and a quote record', () => {
  it('a fact waiting for the app, or refused by it, is in the deposit', () => {
    expect(depositWithFacts(200_000, [posFact(500_000)])).toBe(500_000);
    expect(depositWithFacts(200_000, [posFact(500_000, 'failed')])).toBe(500_000);
  });

  it('a fact the app confirmed is the app’s figure: the app wins', () => {
    expect(depositWithFacts(450_000, [posFact(500_000, 'synced')])).toBe(450_000);
  });

  it('never lowers: the app already holds more (a link paid that counted it)', () => {
    expect(depositWithFacts(800_000, [posFact(500_000)])).toBe(800_000);
  });

  it('two deposits waiting: the newer figure, which counts the older', () => {
    expect(depositWithFacts(200_000, [posFact(300_000, 'pending', before(10)), posFact(500_000)])).toBe(500_000);
  });

  it('a till’s ordinary edit is not a fact here', () => {
    expect(depositWithFacts(200_000, [edit({ fields: { depositSatang: 900_000 } })])).toBe(200_000);
  });
});

describe('overlayPartyEdits — the party as the till shows it', () => {
  it('a waiting deposit fact is shown whatever the app changed since, with its day', () => {
    const changedAfter = event({ updatedAt: before(1) });
    const shown = overlayPartyEdits(changedAfter, [posFact(500_000, 'pending', before(5))]);
    expect(shown.depositSatang).toBe(500_000);
    expect(shown.depositDate).toBe('2026-12-02');
  });

  it('a refused deposit fact is still shown: the money was taken', () => {
    expect(overlayPartyEdits(event(), [posFact(500_000, 'failed')]).depositSatang).toBe(500_000);
  });

  it('a confirmed fact leaves the app’s figure as it is', () => {
    expect(overlayPartyEdits(event({ depositSatang: 450_000 }), [posFact(500_000, 'synced')]).depositSatang).toBe(450_000);
  });

  it('never lowers the app’s figure, nor moves its day', () => {
    const shown = overlayPartyEdits(event({ depositSatang: 800_000 }), [posFact(500_000)]);
    expect(shown.depositSatang).toBe(800_000);
    expect(shown.depositDate).toBe('2026-11-20');
  });

  it('a till’s ordinary edit keeps its rule: hidden once the app changed the party after it', () => {
    const tillEdit = edit({ fields: { decoration: 'ZZ TEST Ocean' }, createdAt: before(5) });
    expect(overlayPartyEdits(event({ updatedAt: before(10) }), [tillEdit]).decoration).toBe('ZZ TEST Ocean');
    expect(overlayPartyEdits(event({ updatedAt: before(1), decoration: null }), [tillEdit]).decoration).toBeNull();
  });
});
