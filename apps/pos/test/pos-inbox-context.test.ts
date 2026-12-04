import { afterEach, expect, it, vi } from 'vitest';
import { api } from '@/api/client';
import { inboxApi, inboxLaunchUrl } from '@/api/inbox';

afterEach(() => vi.restoreAllMocks());

it('keeps contact data off the handoff and requires a real conversation ID', async () => {
  const context = { kind: 'party' as const, recordId: crypto.randomUUID(), branchId: crypto.randomUUID() };
  const conversationId = crypto.randomUUID();
  const post = vi.spyOn(api, 'post').mockResolvedValueOnce({ conversationId });
  expect(await inboxApi.resolve(context)).toBe(conversationId);
  expect(post).toHaveBeenCalledWith('/inbox/pos-context', context, expect.anything());
  const issued = { launchUrl: 'https://inbox.example.invalid/#handoff=example' };
  const url = new URL(inboxLaunchUrl(issued, conversationId));
  expect(url.search).toBe('');
  expect(new URLSearchParams(url.hash.slice(1)).get('to')).toBe('/?c=' + conversationId);
  expect(() => inboxLaunchUrl(issued, 'somebody-else')).toThrow();
  post.mockResolvedValueOnce({});
  await expect(inboxApi.resolve(context)).rejects.toThrow();
});

it('offers managed inbound images only, ignoring redacted messages, staff media and provider URLs', async () => {
  const customer = crypto.randomUUID(), pdf = crypto.randomUUID(), outgoing = crypto.randomUUID(), redacted = crypto.randomUUID();
  const id = crypto.randomUUID(), before = crypto.randomUUID();
  const msg = (direction: string, authorKind: string, mediaFileIds: string[], erased = false) =>
    ({ direction, authorKind, mediaFileIds, redacted: erased, media: [{ url: 'https://external.invalid/raw' }] });
  const get = vi.spyOn(api, 'get').mockImplementation(async path => {
    if (path.endsWith('messages?before=' + before)) return {
      messages: [msg('inbound', 'customer', [customer, pdf, customer]), msg('outbound', 'staff', [outgoing]),
        msg('inbound', 'customer', [redacted], true)], olderCursor: null,
    };
    if (path === '/files/' + customer + '/url') return { url: 'https://managed.example.invalid/image', contentType: 'image/jpeg' };
    if (path === '/files/' + pdf + '/url') return { url: 'https://managed.example.invalid/document', contentType: 'application/pdf' };
    throw Error('An unauthorized attachment was requested');
  });
  expect(await inboxApi.photos(id, before)).toEqual({
    photos: [{ id: customer, url: 'https://managed.example.invalid/image' }], olderCursor: null,
  });
  expect(get).toHaveBeenCalledTimes(3);
});
