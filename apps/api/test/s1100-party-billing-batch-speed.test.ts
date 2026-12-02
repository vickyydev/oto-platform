/**
 * SCRUM-1100 (H5, R5) — the Events page's batch read answers in time.
 *
 * Found on staging, 3 December: `GET /otoapp/parties/billing` priced its
 * parties one after another, about a second each (the quote is the till's
 * Settle preview), so 12 December parties at Central Floresta took 13 s, and
 * the page's two reads at once (the person's first park, then the park they
 * chose) each passed the OTO App's 30 s wait: every card and the month's total
 * said "POS not reachable". The batch now reads its parties a few at a time
 * (`PARTY_BILLING_BATCH_CONCURRENCY`, three: two batches at once hold six of
 * the pool's ten connections), answering in the order asked.
 *
 * The figures and their order are tests/s1100-party-money-controls.test.ts's
 * (H4, through the real route); this pins the reading itself.
 */
import { describe, expect, it } from 'vitest';
import { PARTY_BILLING_BATCH_CONCURRENCY, readInOrder } from '../src/services/party-billing';

const tick = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('the batch reads a few parties at a time, in the order asked', () => {
  it('reads more than one party at once, never more than the limit, well under the pool', async () => {
    expect(PARTY_BILLING_BATCH_CONCURRENCY).toBeGreaterThan(1);
    expect(PARTY_BILLING_BATCH_CONCURRENCY).toBeLessThanOrEqual(4);
    let inFlight = 0;
    let most = 0;
    const answers = await readInOrder(Array.from({ length: 12 }, (_, i) => i), PARTY_BILLING_BATCH_CONCURRENCY, async (n) => {
      inFlight += 1;
      most = Math.max(most, inFlight);
      await tick(5 + ((n * 7) % 11));
      inFlight -= 1;
      return n * 10;
    });
    expect(most).toBe(PARTY_BILLING_BATCH_CONCURRENCY);
    expect(answers).toEqual(Array.from({ length: 12 }, (_, i) => i * 10));
  });

  it('12 parties take about a third of the time they took one after another', async () => {
    const started = Date.now();
    await readInOrder(Array.from({ length: 12 }, (_, i) => i), PARTY_BILLING_BATCH_CONCURRENCY, async () => tick(40));
    expect(Date.now() - started).toBeLessThan(12 * 40 * 0.6);
  });

  it('answers in the order asked whatever finishes first; none and one read as before', async () => {
    expect(await readInOrder([], 3, async (n: number) => n)).toEqual([]);
    expect(await readInOrder([7], 3, async (n) => n + 1)).toEqual([8]);
    const slowFirst = await readInOrder([30, 1, 20, 2], 3, async (ms) => {
      await tick(ms);
      return ms;
    });
    expect(slowFirst).toEqual([30, 1, 20, 2]);
  });

  it('a party whose read fails fails the batch, as one after another did', async () => {
    await expect(
      readInOrder([1, 2, 3, 4], 2, async (n) => {
        await tick(1);
        if (n === 3) throw new Error('the seam is not granted');
        return n;
      }),
    ).rejects.toThrow('the seam is not granted');
  });
});
