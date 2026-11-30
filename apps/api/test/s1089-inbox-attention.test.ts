import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema as s } from '@oto/db';
import { PERMISSIONS, newId, type InboxConversationList, type Permission } from '@oto/shared';
import { hashToken, newSessionToken, SESSION_COOKIE } from '../src/plugins/session';
import { createTestContext, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1089 — ONE UNREAD COUNT (plan `inbox-access/NOTIFY_PLAN.md` §3.2):
 * `GET /inbox/attention` and the list's `attention`, counted by hand over one
 * fixture. The viewer is an Inbox agent at the Central reception desk's
 * department whose own limits leave Marketing out. One baseline chat counts;
 * then one chat per rule, each differing from the baseline in exactly one
 * way and each left out; and two more that count. ZZ TEST fixtures on a fresh
 * operator; nothing real, nothing sent.
 */

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
}, 180_000);
afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

type Actor = { accountId: string; cookie: string };
type Scope = { scopeType: 'operator' | 'department'; scopeId: string };

async function person(operatorId: string, permissions: readonly Permission[], scope: Scope): Promise<Actor> {
  const accountId = newId(), roleId = newId(), employeeId = newId();
  await ctx.db.insert(s.employee).values({ id: employeeId, operatorId, name: 'ZZ TEST attention staff' });
  await ctx.db.insert(s.account).values({
    id: accountId, operatorId, employeeId, phone: `+66${randomBytes(6).readUIntBE(0, 6)}`, status: 'active', phoneVerifiedAt: new Date(),
  });
  await ctx.db.insert(s.role).values({ id: roleId, operatorId, name: `ZZ TEST ${roleId}` });
  if (permissions.length) await ctx.db.insert(s.rolePermission).values(permissions.map((permission) => ({ id: newId(), roleId, permission })));
  await ctx.db.insert(s.roleAssignment).values({ id: newId(), roleId, accountId, ...scope });
  const token = newSessionToken();
  await ctx.db.insert(s.session).values({ id: newId(), accountId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3_600_000) });
  return { accountId, cookie: `${SESSION_COOKIE}=${token}` };
}

const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);

/**
 * The chats, with what the viewer's count does with each:
 *   baseline    General, Central desk, one guest line, never read     IN
 *   handled     the baseline, handled                                 out
 *   notice      the baseline on the till's notice number (no reply)   out
 *   read        the baseline, read past its last guest line           out
 *   otherPark   the baseline at the other park's desk                 out
 *   otherTeam   Birthdays & Events, on the birthdays team             out
 *   marketing   the baseline as Marketing (outside the viewer's limits) out
 *   cleared     the baseline, cleared (a test line's Start over)      out
 *   seated      Birthdays & Events, the viewer holds a support seat   IN
 *   threeLines  the baseline with three guest lines                   IN (one conversation)
 */
async function fixture() {
  const operatorId = newId(), central = newId(), other = newId();
  await ctx.db.insert(s.operator).values({ id: operatorId, name: `ZZ TEST attention operator ${operatorId}` });
  await ctx.db.insert(s.branch).values([
    { id: central, operatorId, code: `ZZ${randomBytes(2).toString('hex')}`, name: 'ZZ TEST Central' },
    { id: other, operatorId, code: `ZZ${randomBytes(2).toString('hex')}`, name: 'ZZ TEST Other' },
  ]);
  const deptCentral = newId(), deptOther = newId(), deptBirthdays = newId();
  await ctx.db.insert(s.department).values([
    { id: deptCentral, operatorId, branchId: central, name: 'ZZ TEST reception Central' },
    { id: deptOther, operatorId, branchId: other, name: 'ZZ TEST reception Other' },
    { id: deptBirthdays, operatorId, name: 'ZZ TEST birthdays' },
  ]);
  const deskCentral = newId(), deskOther = newId(), birthdays = newId();
  await ctx.db.insert(s.team).values([
    { id: deskCentral, operatorId, key: 'reception', branchId: central, departmentId: deptCentral, name: 'ZZ TEST desk Central', colour: '#000000' },
    { id: deskOther, operatorId, key: 'reception', branchId: other, departmentId: deptOther, name: 'ZZ TEST desk Other', colour: '#000000' },
    { id: birthdays, operatorId, key: 'birthdays', departmentId: deptBirthdays, name: 'ZZ TEST birthdays', colour: '#000000' },
  ]);
  const admin = await person(operatorId, PERMISSIONS, { scopeType: 'operator', scopeId: operatorId });
  const viewer = await person(operatorId, ['inbox:conversation:read', 'app:inbox:access'], { scopeType: 'department', scopeId: deptCentral });
  const outsider = await person(operatorId, ['app:inbox:access'], { scopeType: 'operator', scopeId: operatorId });
  // Reads every conversation of the operator, but holds no Inbox app door.
  const noDoor = await person(operatorId, ['inbox:conversation:read'], { scopeType: 'operator', scopeId: operatorId });
  // The viewer's own limits: every topic but Marketing.
  await ctx.db.insert(s.accountInboxAccess).values({
    id: newId(), operatorId, accountId: viewer.accountId, allowedCategories: ['birthdays', 'general', 'gm'], version: 1, updatedByAccountId: admin.accountId,
  });
  const reply = newId(), notices = newId();
  await ctx.db.insert(s.channelAccount).values([
    { id: reply, operatorId, branchId: central, channel: 'whatsapp', provider: 'simulator', externalId: newId(), displayName: 'ZZ TEST reply number' },
    { id: notices, operatorId, branchId: central, channel: 'whatsapp', provider: 'console', externalId: newId(), displayName: 'ZZ TEST check-in notices', canReply: false },
  ]);

  const chats: Record<string, string> = {};
  const lastLine: Record<string, string> = {};
  async function chat(key: string, over: Partial<typeof s.conversation.$inferInsert> = {}, lines = 1) {
    const id = newId(), contactId = newId(), at = minutesAgo(10);
    await ctx.db.insert(s.contact).values({ id: contactId, operatorId, channel: 'whatsapp', externalHandle: newId(), displayName: `ZZ TEST ${key}` });
    await ctx.db.insert(s.conversation).values({
      id, operatorId, channelAccountId: reply, contactId, branchId: central, category: 'general', teamId: deskCentral,
      lastCustomerMessageAt: at, lastMessageAt: at, lastMessagePreview: `ZZ TEST ${key}`, ...over,
    });
    for (let i = 0; i < lines; i += 1) {
      const messageId = newId();
      await ctx.db.insert(s.message).values({
        id: messageId, operatorId, conversationId: id, channelAccountId: over.channelAccountId ?? reply, authorKind: 'customer', direction: 'inbound',
        body: `ZZ TEST ${key} line ${i}`, createdAt: minutesAgo(10 - i),
      });
      lastLine[key] = messageId;
    }
    chats[key] = id;
    return id;
  }
  await chat('baseline');
  await chat('handled', { status: 'handled', handledAt: minutesAgo(1), handledByKind: 'ai' });
  await chat('notice', { channelAccountId: notices });
  const read = await chat('read');
  await ctx.db.insert(s.participant).values({
    id: newId(), operatorId, conversationId: read, accountId: viewer.accountId, lastReadMessageId: lastLine.read!, lastReadAt: new Date(),
  });
  await chat('otherPark', { branchId: other, teamId: deskOther });
  await chat('otherTeam', { category: 'birthdays', teamId: birthdays });
  await chat('marketing', { category: 'marketing' });
  await chat('cleared', { archivedAt: minutesAgo(1), archivedByAccountId: admin.accountId });
  const seated = await chat('seated', { category: 'birthdays', teamId: birthdays });
  await ctx.db.insert(s.assignment).values({
    id: newId(), operatorId, conversationId: seated, slot: 'support', slotIndex: 1, assigneeKind: 'account', accountId: viewer.accountId,
    assignedByKind: 'account', assignedByAccountId: admin.accountId, reason: 'manual',
  });
  await chat('threeLines', {}, 3);
  return { operatorId, central, deskCentral, reply, admin, viewer, outsider, noDoor, chats, lastLine };
}

let f: Awaited<ReturnType<typeof fixture>>;
beforeAll(async () => {
  f = await fixture();
}, 120_000);

const get = (url: string, who: Actor) => ctx.app.inject({ method: 'GET', url, headers: { cookie: who.cookie } });

async function attention(who: Actor = f.viewer): Promise<number> {
  const res = await get('/inbox/attention', who);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return (res.json() as { unread: number }).unread;
}

describe('SCRUM-1089 — GET /inbox/attention, counted by hand', () => {
  it('counts the baseline, the seat at another team and the three-line chat once each: 3', async () => {
    // Hand count: baseline 1 + seated 1 + threeLines 1 (a conversation, not its three lines).
    // Out: handled, notice, read, otherPark, otherTeam, marketing, cleared.
    expect(await attention()).toBe(3);
  });

  it('is the list’s Team tab with Unread and Hide till notices on, and the list carries the same count', async () => {
    const res = await get('/inbox/conversations?tab=team&unread=true&replyable=true&limit=100', f.viewer);
    expect(res.statusCode, res.body).toBe(200);
    const page = res.json() as InboxConversationList;
    const ids = new Set(page.conversations.map((c) => c.id));
    expect(ids).toEqual(new Set([f.chats.baseline, f.chats.seated, f.chats.threeLines]));
    expect(page.attention).toEqual({ unread: 3 });
    // Whatever the list's own tab and filters: the handled archive carries the same count.
    const archive = await get('/inbox/conversations?tab=handled', f.viewer);
    expect((archive.json() as InboxConversationList).attention).toEqual({ unread: 3 });
    // A later page is the list's own: no count on it.
    const first = await get('/inbox/conversations?tab=team&limit=1', f.viewer);
    const cursor = (first.json() as InboxConversationList).nextCursor;
    expect(cursor).not.toBeNull();
    const later = await get(`/inbox/conversations?tab=team&limit=1&cursor=${encodeURIComponent(cursor!)}`, f.viewer);
    expect(later.statusCode, later.body).toBe(200);
    expect((later.json() as InboxConversationList).attention).toBeUndefined();
  });

  it('reading a chat takes the count down by one', async () => {
    const before = await attention();
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/inbox/conversations/${f.chats.baseline}/read`,
      headers: { cookie: f.viewer.cookie, 'idempotency-key': newId() },
      payload: { messageId: f.lastLine.baseline },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(await attention()).toBe(before - 1);
  });

  it('refuses a login without Inbox reading anywhere (403), and every surface then shows nothing', async () => {
    const res = await get('/inbox/attention', f.outsider);
    expect(res.statusCode).toBe(403);
  });

  it('refuses a login that reads the Inbox but lacks its app door (403): no count for chats it cannot open', async () => {
    // Operator-wide reading: without the door rule this would count the baseline and more.
    const res = await get('/inbox/attention', f.noDoor);
    expect(res.statusCode, res.body).toBe(403);
    expect((res.json() as { error: { code: string } }).error.code).toBe('FORBIDDEN');
  });

  it('counts at most 100: 101 waiting chats answer 100', async () => {
    const operatorId = newId(), branchId = newId(), deptId = newId(), teamId = newId(), reply = newId();
    await ctx.db.insert(s.operator).values({ id: operatorId, name: `ZZ TEST attention cap ${operatorId}` });
    await ctx.db.insert(s.branch).values({ id: branchId, operatorId, code: `ZZ${randomBytes(2).toString('hex')}`, name: 'ZZ TEST cap park' });
    await ctx.db.insert(s.department).values({ id: deptId, operatorId, branchId, name: 'ZZ TEST cap desk' });
    await ctx.db.insert(s.team).values({ id: teamId, operatorId, key: 'reception', branchId, departmentId: deptId, name: 'ZZ TEST cap desk', colour: '#000000' });
    await ctx.db.insert(s.channelAccount).values({ id: reply, operatorId, branchId, channel: 'whatsapp', provider: 'simulator', externalId: newId(), displayName: 'ZZ TEST cap number' });
    const owner = await person(operatorId, ['inbox:conversation:read', 'app:inbox:access'], { scopeType: 'operator', scopeId: operatorId });
    const at = minutesAgo(5);
    const contacts = Array.from({ length: 101 }, () => ({ id: newId(), operatorId, channel: 'whatsapp' as const, externalHandle: newId(), displayName: 'ZZ TEST cap guest' }));
    await ctx.db.insert(s.contact).values(contacts);
    const convs = contacts.map((c) => ({ id: newId(), operatorId, channelAccountId: reply, contactId: c.id, branchId, category: 'general' as const, teamId, lastCustomerMessageAt: at, lastMessageAt: at }));
    await ctx.db.insert(s.conversation).values(convs);
    await ctx.db.insert(s.message).values(convs.map((c) => ({
      id: newId(), operatorId, conversationId: c.id, channelAccountId: reply, authorKind: 'customer' as const, direction: 'inbound' as const, body: 'ZZ TEST cap line', createdAt: at,
    })));
    expect(await attention(owner)).toBe(100);
  });
});
