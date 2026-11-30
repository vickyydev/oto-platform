import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/api/client';
import { INBOX_PAGE_TITLE, createAttentionTitle, type AttentionTitle } from '@/lib/attention-title';

/**
 * SCRUM-1089 — the Inbox tab's title carries the person's unread count:
 * "(3) OTO Inbox". In view it follows the list's own answer and asks nothing
 * of its own; hidden, it reads the count once a minute; after a read or a
 * write, one re-read about three seconds after the last click, never two at
 * once and none within five seconds of a read; a refusal leaves the plain
 * title and stops. Fake timers; the count read is a fake.
 */

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

let page: { visible: boolean };
let titles: string[];
let read: ReturnType<typeof vi.fn<() => Promise<number>>>;
let title: AttentionTitle;
const current = () => titles.at(-1) ?? INBOX_PAGE_TITLE;

beforeEach(() => {
  vi.useFakeTimers();
  page = { visible: true };
  titles = [];
  read = vi.fn<() => Promise<number>>().mockResolvedValue(3);
  title = createAttentionTitle({ read, visible: () => page.visible, setTitle: (t) => titles.push(t) });
});
afterEach(() => {
  title.stop();
  vi.useRealTimers();
});

describe('the words', () => {
  it('nought is the plain name, 3 leads with (3), a hundred with (99+)', () => {
    expect(INBOX_PAGE_TITLE).toBe('OTO Inbox');
    title.fromList(3);
    expect(current()).toBe('(3) OTO Inbox');
    title.fromList(100);
    expect(current()).toBe('(99+) OTO Inbox');
    title.fromList(0);
    expect(current()).toBe('OTO Inbox');
  });
});

describe('in view', () => {
  it('follows the list’s answer and makes no call of its own', async () => {
    title.fromList(2);
    await vi.advanceTimersByTimeAsync(30_000);
    title.fromList(5);
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(read).not.toHaveBeenCalled();
    expect(current()).toBe('(5) OTO Inbox');
  });

  it('an older api’s list with no count leaves the title as it is', () => {
    title.fromList(4);
    title.fromList(undefined);
    expect(current()).toBe('(4) OTO Inbox');
  });
});

describe('hidden', () => {
  it('reads only the count, once a minute, and the title moves', async () => {
    page.visible = false;
    title.visibility();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(1);
    expect(current()).toBe('(3) OTO Inbox');
    read.mockResolvedValue(7);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(2);
    expect(current()).toBe('(7) OTO Inbox');
  });
});

describe('after a read or a write', () => {
  it('five reads within two seconds make one re-read, about three seconds after the last', async () => {
    for (let i = 0; i < 5; i += 1) {
      title.settle();
      await vi.advanceTimersByTimeAsync(500);
    }
    await vi.advanceTimersByTimeAsync(2_000);
    expect(read).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(read).toHaveBeenCalledTimes(1);
    await flush();
    expect(current()).toBe('(3) OTO Inbox');
  });

  it('a second burst within five seconds of a read makes none', async () => {
    title.settle();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read).toHaveBeenCalledTimes(1);
    title.settle();
    title.settle();
    await vi.advanceTimersByTimeAsync(4_000);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('never two reads in flight', async () => {
    let answer: (n: number) => void = () => undefined;
    read.mockImplementation(() => new Promise<number>((resolve) => { answer = resolve; }));
    page.visible = false;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(1);
    title.settle();
    await vi.advanceTimersByTimeAsync(3_000);
    title.settle();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(read).toHaveBeenCalledTimes(1);
    answer(6);
    await flush();
    expect(current()).toBe('(6) OTO Inbox');
  });
});

describe('a refusal', () => {
  it('leaves the plain title and stops reading', async () => {
    title.fromList(4);
    read.mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'not on your access'));
    page.visible = false;
    await vi.advanceTimersByTimeAsync(60_000);
    await flush();
    expect(current()).toBe('OTO Inbox');
    title.settle();
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(read).toHaveBeenCalledTimes(1);
    title.fromList(9);
    expect(current()).toBe('OTO Inbox');
  });

  it('a read that only fails keeps the count', async () => {
    title.fromList(4);
    read.mockRejectedValue(new ApiError(503, 'UNAVAILABLE', 'later'));
    page.visible = false;
    await vi.advanceTimersByTimeAsync(60_000);
    await flush();
    expect(current()).toBe('(4) OTO Inbox');
  });

  it('closing the workspace leaves the plain title', () => {
    title.fromList(4);
    title.stop();
    expect(current()).toBe('OTO Inbox');
  });
});
