import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InboxAttentionPoll, type InboxAttentionPollOptions } from '../src/inbox-attention';

/**
 * SCRUM-1089 — the one poll the till, the launcher and the Inbox tab share:
 * the minute, the front read, the settled re-read after a click, never two
 * in flight, the backoff and the stop on a refusal. Fake timers and a clock
 * that moves with them.
 */

class Refused extends Error {}
const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

let page: { visible: boolean };
let counts: number[];
let read: ReturnType<typeof vi.fn<() => Promise<number>>>;
const polls: InboxAttentionPoll[] = [];

function poll(timed: InboxAttentionPollOptions['timed']): InboxAttentionPoll {
  const p = new InboxAttentionPoll({
    read,
    refused: (err) => err instanceof Refused,
    visible: () => page.visible,
    onCount: (n) => counts.push(n),
    timed,
  });
  polls.push(p);
  p.start();
  return p;
}

beforeEach(() => {
  vi.useFakeTimers();
  page = { visible: true };
  counts = [];
  read = vi.fn<() => Promise<number>>().mockResolvedValue(3);
});
afterEach(() => {
  for (const p of polls.splice(0)) p.stop();
  vi.useRealTimers();
});

describe('in front (the till, the launcher)', () => {
  it('reads at once, then once a minute, and only while the page is in front', async () => {
    poll('in-front');
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    expect(counts).toEqual([3]);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(2);
    page.visible = false;
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('coming back to the front reads at once, at most once every fifteen seconds', async () => {
    const p = poll('in-front');
    await flush();
    page.visible = false;
    await vi.advanceTimersByTimeAsync(10_000);
    page.visible = true;
    p.visibility();
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
    page.visible = false;
    await vi.advanceTimersByTimeAsync(6_000);
    page.visible = true;
    p.visibility();
    await flush();
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('a page opened in the back reads nothing until it is in front', async () => {
    page.visible = false;
    const p = poll('in-front');
    await vi.advanceTimersByTimeAsync(3 * 60_000);
    expect(read).not.toHaveBeenCalled();
    page.visible = true;
    p.visibility();
    await flush();
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe('hidden (the Inbox tab, whose list carries the count while in view)', () => {
  it('reads nothing while in view; the list’s answer is the count', async () => {
    const p = poll('hidden');
    p.fromList(4);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(read).not.toHaveBeenCalled();
    expect(counts).toEqual([4]);
  });

  it('while hidden, a count-only read every minute', async () => {
    poll('hidden');
    page.visible = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(3);
  });
});

describe('after a click', () => {
  it('five clicks within two seconds make one read, about three seconds after the last', async () => {
    const p = poll('hidden');
    for (let i = 0; i < 5; i += 1) {
      p.settle();
      await vi.advanceTimersByTimeAsync(500);
    }
    // The last click was at 2.0 s; the read is due at 5.0 s.
    await vi.advanceTimersByTimeAsync(2_499);
    expect(read).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a second burst within five seconds of a read makes none', async () => {
    const p = poll('hidden');
    p.settle();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read).toHaveBeenCalledTimes(1);
    p.settle();
    await vi.advanceTimersByTimeAsync(1_000);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('a list answer just before counts as the read', async () => {
    const p = poll('hidden');
    p.settle();
    await vi.advanceTimersByTimeAsync(1_000);
    p.fromList(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(read).not.toHaveBeenCalled();
  });

  it('never two reads in flight', async () => {
    let answer: (n: number) => void = () => undefined;
    read.mockImplementation(() => new Promise<number>((resolve) => { answer = resolve; }));
    const p = poll('hidden');
    page.visible = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(1);
    p.settle();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(read).toHaveBeenCalledTimes(1);
    answer(5);
    await flush();
    expect(counts).toEqual([5]);
  });
});

describe('failures and refusals', () => {
  it('a failure keeps the last count and doubles the wait up to five minutes; an answer brings the minute back', async () => {
    poll('in-front');
    await flush();
    read.mockRejectedValue(new Error('503'));
    const callsAfter = async (ms: number) => {
      await vi.advanceTimersByTimeAsync(ms);
      return read.mock.calls.length;
    };
    expect(await callsAfter(60_000)).toBe(2);
    expect(await callsAfter(119_999)).toBe(2);
    expect(await callsAfter(1)).toBe(3);
    expect(await callsAfter(240_000)).toBe(4);
    expect(await callsAfter(300_000)).toBe(5);
    expect(await callsAfter(300_000)).toBe(6);
    read.mockResolvedValue(8);
    expect(await callsAfter(300_000)).toBe(7);
    expect(await callsAfter(60_000)).toBe(8);
    expect(counts).toEqual([3, 8, 8]);
  });

  it('a refusal shows nought and stops for good', async () => {
    read.mockRejectedValue(new Refused('423'));
    const p = poll('in-front');
    await flush();
    expect(counts).toEqual([0]);
    expect(p.done).toBe(true);
    p.settle();
    p.visibility();
    p.fromList(4);
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(counts).toEqual([0]);
  });

  it('stopped, an answer still on its way changes nothing', async () => {
    let answer: (n: number) => void = () => undefined;
    read.mockImplementation(() => new Promise<number>((resolve) => { answer = resolve; }));
    const p = poll('in-front');
    p.stop();
    answer(9);
    await flush();
    expect(counts).toEqual([]);
  });
});
