import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, api } from '@/api/client';
import {
  KIND_LABEL,
  guestLastRefusal,
  guestsOf,
  lastTillRefusal,
  posMessagesApi,
  recipientChanged,
  sendFailure,
  stateLabel,
  type PosMessage,
} from '@/api/posMessages';

/**
 * SCRUM-733 — the till's Messages tab: the till's own messages, their honest
 * state, search, the check-and-send window as the only way to send, and the
 * Inbox one press away with its unread count.
 */

const src = (rel: string) => readFileSync(path.resolve(import.meta.dirname, '..', 'src', rel), 'utf8');

const msg = (over: Partial<PosMessage>): PosMessage => ({
  id: '0192f000-0000-7000-8000-000000000001',
  contactId: '0192f000-0000-7000-8000-0000000000c1',
  memberId: '0192f000-0000-7000-8000-0000000000d1',
  guestName: 'ZZ TEST Mali',
  phone: '+66810733001',
  kind: 'till',
  body: 'ZZ TEST hello',
  createdAt: '2026-12-09T10:00:00.000Z',
  state: 'sent',
  reason: null,
  staffName: 'ZZ TEST Staff',
  stationName: 'Till 1',
  pickupNotice: null,
  ...over,
});

afterEach(() => vi.restoreAllMocks());

describe('SCRUM-733 — states are told honestly', () => {
  it('never says Sent for a refusal', () => {
    expect(stateLabel({ state: 'sent' })).toBe('Sent');
    expect(stateLabel({ state: 'delivered' })).toBe('Delivered');
    expect(stateLabel({ state: 'not_sent' })).toBe('Not sent');
    expect(stateLabel({ state: 'no_report' })).toBe('No delivery report');
    expect(KIND_LABEL).toEqual({ dropoff: 'Drop-Off', booking: 'Booking confirmation', till: 'Message' });
  });

  it('shows the newest refusal of a text from this tab above the composer, and nothing once one went out', () => {
    const refused = msg({ id: 'a', state: 'not_sent', reason: 'The sender name is not registered for Thailand yet.' });
    expect(lastTillRefusal([refused, msg({ id: 'b' })])).toBe(refused);
    expect(lastTillRefusal([msg({ id: 'c' }), refused])).toBeNull();
    expect(lastTillRefusal([msg({ id: 'd', kind: 'dropoff', state: 'not_sent' })])).toBeNull();
  });

  it("speaks above the composer only of the open guest's own last text", () => {
    const mine = (over: Partial<PosMessage>) => msg({ contactId: '0192f000-0000-7000-8000-0000000000c1', ...over });
    // The thread arrives oldest first; another guest's refusal is never in it.
    expect(guestLastRefusal([mine({ id: '1' }), mine({ id: '2' })])).toBeNull();
    const refused = mine({ id: '3', state: 'not_sent', reason: 'This number cannot receive text messages.' });
    expect(guestLastRefusal([mine({ id: '1' }), refused])).toBe(refused);
    expect(guestLastRefusal([refused, mine({ id: '4' })])).toBeNull();
    expect(guestLastRefusal([refused, mine({ id: '5', kind: 'dropoff', state: 'no_report' })])).toBe(refused);
    expect(guestLastRefusal([])).toBeNull();
    const page = src('pages/Messages.tsx');
    expect(page).toContain('guestLastRefusal(thread)');
    expect(page).not.toContain('lastTillRefusal(list)');
    expect(page).toContain('The last text to this guest was not sent:');
    expect(page).not.toContain('The last text from this till was not sent');
  });

  it('a send refused because the number is no member says so', () => {
    expect(sendFailure({ status: 404 })).toMatch(/registered member/);
  });
});

describe('SCRUM-733 — the list and search', () => {
  it('groups the newest-first list into one row per guest', () => {
    const guests = guestsOf([
      msg({ id: '1', body: 'newest' }),
      msg({ id: '2', contactId: '0192f000-0000-7000-8000-0000000000c2', guestName: 'ZZ TEST Nok' }),
      msg({ id: '3', body: 'older' }),
    ]);
    expect(guests).toHaveLength(2);
    expect(guests[0]).toMatchObject({ name: 'ZZ TEST Mali', count: 2 });
    expect(guests[0]!.last.body).toBe('newest');
  });

  it('asks the api with the search, the guest and the page', async () => {
    const get = vi.spyOn(api, 'get').mockResolvedValue({ messages: [], nextCursor: null });
    await posMessagesApi.list({ q: ' 0810733001 ' });
    await posMessagesApi.list({ contactId: 'c1', cursor: '2026-12-09T10:00:00.000Z', limit: 100 });
    await posMessagesApi.list();
    expect(get.mock.calls.map((c) => c[0])).toEqual([
      '/pos-messages?q=0810733001',
      '/pos-messages?contactId=c1&cursor=2026-12-09T10%3A00%3A00.000Z&limit=100',
      '/pos-messages',
    ]);
  });

  it('sends a member id, the words and the number the window showed, with an idempotency key', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({ message: msg({}) });
    await posMessagesApi.send('0192f000-0000-7000-8000-0000000000d1', 'ZZ TEST hello', '+66800000731', 'key-1');
    expect(post).toHaveBeenCalledWith(
      '/pos-messages',
      { memberId: '0192f000-0000-7000-8000-0000000000d1', body: 'ZZ TEST hello', expectedPhone: '+66800000731' },
      { idempotencyKey: 'key-1' },
    );
  });

  it('a refused send because the number changed is told apart, so the window re-reads the member', () => {
    expect(recipientChanged(new ApiError(409, 'RECIPIENT_CHANGED', 'changed'))).toBe(true);
    expect(recipientChanged(new ApiError(409, 'MESSAGE_NOT_FILED', 'x'))).toBe(false);
    expect(recipientChanged(new Error('x'))).toBe(false);
  });
});

describe('SCRUM-733 — the screen', () => {
  const page = src('pages/Messages.tsx');

  it('sends only from the check-and-send window: who and what, then Send; Copy copies', () => {
    expect(page.match(/posMessagesApi\.send\(/g)).toHaveLength(1);
    const window = page.slice(page.indexOf('function CheckAndSend'), page.indexOf('function FindGuest'));
    expect(window).toContain('posMessagesApi.send(');
    expect(window).toContain('Nothing goes out until you press Send.');
    expect(window).toContain("{copied ? 'Copied' : 'Copy'}");
    expect(window).toContain('recipient.name');
    expect(window).toContain('formatDisplayPhone(recipient.phone)');
    // The send carries the number shown; a changed number re-reads the member and shows them again.
    expect(window).toContain('posMessagesApi.send(recipient.memberId, text, recipient.phone, key.current)');
    expect(window).toContain('membersApi.get(recipient.memberId)');
    expect(window).toContain('onRecipientChanged(');
    // The composer opens the window; it never sends by itself.
    const composer = page.slice(page.indexOf('<Textarea'), page.indexOf('<CheckAndSend'));
    expect(composer).toContain('setChecking(true)');
    expect(composer).not.toContain('posMessagesApi');
  });

  it('starts a new text only from a registered member found by phone', () => {
    const find = page.slice(page.indexOf('function FindGuest'), page.indexOf('export function PosMessagesView'));
    expect(find).toContain('membersApi.lookup(phone)');
    expect(find).toContain('No registered member has this number.');
    expect(page).not.toMatch(/WhatsApp/);
  });

  it('keeps the Inbox one press away with its unread count', () => {
    const inbox = page.slice(page.indexOf('function InboxButton'), page.indexOf('function GuestRow'));
    expect(inbox).toContain('openInbox()');
    expect(inbox).toContain('<UnreadBadge count={unread} />');
    expect(page).toContain('const unread = useInboxAttention();');
  });

  it('the header and the phone tabs open the page and still carry the badge', () => {
    const header = src('components/shared/StationHeader.tsx');
    // SCRUM-1236 — the top row's tabs are one list (a narrow row moves the last
    // into "More"): the Inbox tab opens the page, its count after the word.
    expect(header).toContain("{ key: 'messages', label: 'Inbox', href: '/messages', extra: <UnreadBadge count={unread} inline /> },");
    const from = header.indexOf('{drawn.map((tab) =>');
    const band = header.slice(from, header.indexOf('</nav>', from));
    expect(band).toContain('<Link key={tab.key} href={tab.href} data-tab={tab.key}>');
    expect(band.match(/\{tab\.extra\}/g)).toHaveLength(2);
    // In "More", each tab keeps its count too.
    expect(header).toMatch(/<Link href=\{tab\.href\}[^>]*>\s*\{tab\.label\}\s*\{tab\.extra\}/);
    const shell = src('components/mobile/MobileShell.tsx');
    expect(shell).toContain("{href === '/messages' && <UnreadBadge count={unreadMessages} />}");
    expect(shell).toContain('return <Link key={href} href={href}>{tab}</Link>;');
    expect(shell).toContain('<Route path="/messages" component={MessagesEntry} />');
  });

  it('the list, the guest and the composer scroll inside their own areas, with a list or a detail on a phone', () => {
    expect(page).toContain("detailOpen ? 'hidden md:flex' : 'flex'");
    expect(page).toContain("detailOpen ? 'flex' : 'hidden md:flex'");
    expect(page.match(/flex-1 min-h-0 overflow-y-auto/g)!.length).toBeGreaterThanOrEqual(2);
    expect(page).toContain('aria-label="Back to the list"');
  });
});
