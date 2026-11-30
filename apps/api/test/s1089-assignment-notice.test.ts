import { randomBytes } from 'node:crypto';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { schema as s, type InboxCategory } from '@oto/db';
import { newId, type Permission } from '@oto/shared';
import { hashToken, newSessionToken, SESSION_COOKIE } from '../src/plugins/session';
import {
  ASSIGNMENT_NOTICE_MAX_ATTEMPTS,
  ROUTING_HOLD_MS,
  deliverAssignmentNotices,
  queueAssignmentNotices,
  type AssignmentNoticeDeps,
} from '../src/services/inbox/assignment-notice';
import { deliverHandoverNotices, queueHandoverNotices, type HandoverNoticeDeps } from '../src/services/inbox/handover-notice';
import { routeConversation, type RouteInput } from '../src/services/inbox/router';
import type {
  DirectoryNotificationAnswer,
  DirectoryNotificationBody,
  DirectoryOutcome,
  OtoAppDirectory,
} from '../src/services/otoapp-directory';
import { createTestContext, teardownAll, type TestContext } from './helpers';

/**
 * SCRUM-1089 — A CONVERSATION SEATED ON A PERSON RINGS THEIR OTO APP BELL
 * (plan `inbox-access/NOTIFY_PLAN.md` §3.1 and §6). Against a real embedded
 * database, the real routes, router and hand-over notices, with the OTO App's
 * directory captured (nothing is sent anywhere, nothing to a guest).
 *
 * One fresh operator: the park "ZZ TEST Central", its reception desk, the
 * Birthdays & Events and Marketing teams, and these people —
 *   nok      an Inbox manager operator-wide (who presses the buttons)
 *   recA/B   agents at the desk
 *   bdayA/B  the birthdays pair (the rule's primary and backup)
 *   host     the birthday host at Central, who may also assign at Birthdays
 *   limited  a desk agent whose own limits keep only General
 *   leaver   a desk agent whose grant is taken away mid-way
 *   noRead   an active login with no Inbox reading at all
 *   noDoor   reads the Inbox operator-wide, but lacks its app door (app:inbox:access)
 *   noApp    a desk agent with no OTO App user
 * Conversations are on a WhatsApp Cloud number (a real one) unless a test
 * says simulator. ZZ TEST data throughout.
 */

let ctx: TestContext;

type Actor = { accountId: string; cookie: string; appUser: string | null };
const GUEST_NAME = 'ZZ TEST ZQXGUESTNAMEQZX';
const GUEST_PHONE = '+66899990089';
const GUEST_WORDS = 'ZQXGUESTWORDSQZX please call me';

/** The bell, captured: every call the directory took, and what it answers next. */
const bells: DirectoryNotificationBody[] = [];
const ok = (b: DirectoryNotificationBody): DirectoryOutcome<DirectoryNotificationAnswer> => ({
  ok: true,
  status: 201,
  body: { notification: { id: b.id, recipientUserId: b.recipientUserId, type: 'inbox_handover', createdAt: new Date().toISOString() }, replayed: false },
});
let answer: (b: DirectoryNotificationBody) => DirectoryOutcome<DirectoryNotificationAnswer> | Promise<DirectoryOutcome<DirectoryNotificationAnswer>> = ok;
const directory: Pick<OtoAppDirectory, 'configured' | 'notify'> = {
  configured: true,
  notify: async (b) => {
    bells.push(b);
    return answer(b);
  },
};
const deps: AssignmentNoticeDeps = { directory };
const deliver = (now = new Date()) => deliverAssignmentNotices(ctx.db, deps, now);
const later = (ms: number) => new Date(Date.now() + ms);

const f = {} as {
  operatorId: string;
  central: string;
  desk: string;
  bday: string;
  mkt: string;
  ruleMkt: string;
  cloud: string;
  sim: string;
  people: Record<'nok' | 'recA' | 'recB' | 'bdayA' | 'bdayB' | 'host' | 'limited' | 'leaver' | 'noRead' | 'noDoor' | 'noApp', Actor>;
};

const READ: Permission[] = ['inbox:conversation:read', 'app:inbox:access'];
const MANAGE: Permission[] = [...READ, 'inbox:conversation:assign', 'inbox:conversation:move', 'inbox:conversation:handle'];

async function person(
  name: string,
  permissions: readonly Permission[],
  scope: { scopeType: 'operator' | 'department'; scopeId: string } | null,
  appUser: boolean,
  createdBy?: string,
): Promise<Actor> {
  const accountId = newId(), employeeId = newId();
  await ctx.db.insert(s.employee).values({ id: employeeId, operatorId: f.operatorId, name });
  await ctx.db.insert(s.account).values({
    id: accountId, operatorId: f.operatorId, employeeId, phone: `+66${randomBytes(6).readUIntBE(0, 6)}`, status: 'active', phoneVerifiedAt: new Date(),
  });
  if (scope && permissions.length) {
    const roleId = newId();
    await ctx.db.insert(s.role).values({ id: roleId, operatorId: f.operatorId, name: `ZZ TEST ${roleId}` });
    await ctx.db.insert(s.rolePermission).values(permissions.map((permission) => ({ id: newId(), roleId, permission })));
    await ctx.db.insert(s.roleAssignment).values({ id: newId(), roleId, accountId, ...scope });
  }
  let user: string | null = null;
  if (appUser) {
    user = `zz-app-${accountId.slice(-12)}`;
    await ctx.db.insert(s.appIdentity).values({ id: newId(), app: 'oto_app', accountId, externalUserId: user, createdBy: createdBy ?? accountId });
  }
  const token = newSessionToken();
  await ctx.db.insert(s.session).values({ id: newId(), accountId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 3_600_000) });
  return { accountId, cookie: `${SESSION_COOKIE}=${token}`, appUser: user };
}

beforeAll(async () => {
  ctx = await createTestContext();
  f.operatorId = newId();
  f.central = newId();
  await ctx.db.insert(s.operator).values({ id: f.operatorId, name: `ZZ TEST bells ${f.operatorId}` });
  await ctx.db.insert(s.branch).values({ id: f.central, operatorId: f.operatorId, code: `ZZ${randomBytes(2).toString('hex')}`, name: 'ZZ TEST Central', timezone: 'Asia/Bangkok' });
  const deptDesk = newId(), deptBday = newId(), deptMkt = newId();
  await ctx.db.insert(s.department).values([
    { id: deptDesk, operatorId: f.operatorId, branchId: f.central, name: 'ZZ TEST desk' },
    { id: deptBday, operatorId: f.operatorId, name: 'ZZ TEST birthdays' },
    { id: deptMkt, operatorId: f.operatorId, name: 'ZZ TEST marketing' },
  ]);
  f.desk = newId();
  f.bday = newId();
  f.mkt = newId();
  await ctx.db.insert(s.team).values([
    { id: f.desk, operatorId: f.operatorId, key: 'reception', branchId: f.central, departmentId: deptDesk, name: 'ZZ TEST desk', colour: '#000000' },
    { id: f.bday, operatorId: f.operatorId, key: 'birthdays', departmentId: deptBday, name: 'ZZ TEST birthdays', colour: '#000000' },
    { id: f.mkt, operatorId: f.operatorId, key: 'marketing', departmentId: deptMkt, name: 'ZZ TEST marketing', colour: '#000000' },
  ]);

  const nok = await person('ZZ TEST Nok', MANAGE, { scopeType: 'operator', scopeId: f.operatorId }, true);
  const desk = { scopeType: 'department' as const, scopeId: deptDesk };
  const bday = { scopeType: 'department' as const, scopeId: deptBday };
  f.people = {
    nok,
    recA: await person('ZZ TEST Rec A', READ, desk, true, nok.accountId),
    recB: await person('ZZ TEST Rec B', READ, desk, true, nok.accountId),
    bdayA: await person('ZZ TEST Bday A', READ, bday, true, nok.accountId),
    bdayB: await person('ZZ TEST Bday B', READ, bday, true, nok.accountId),
    host: await person('ZZ TEST Host', [...READ, 'inbox:conversation:assign'], bday, true, nok.accountId),
    limited: await person('ZZ TEST Limited', READ, desk, true, nok.accountId),
    leaver: await person('ZZ TEST Leaver', READ, desk, true, nok.accountId),
    noRead: await person('ZZ TEST No Inbox', [], null, true, nok.accountId),
    noDoor: await person('ZZ TEST No Door', ['inbox:conversation:read'], { scopeType: 'operator', scopeId: f.operatorId }, true, nok.accountId),
    noApp: await person('ZZ TEST No App', READ, desk, false),
  };
  // The limited agent's own limits: General only (Birthdays & Events left out).
  await ctx.db.insert(s.accountInboxAccess).values({
    id: newId(), operatorId: f.operatorId, accountId: f.people.limited.accountId, allowedCategories: ['general'], version: 1, updatedByAccountId: nok.accountId,
  });

  // The rules: the birthdays pair, the desk and marketing by their teams, and Central's birthday host.
  f.ruleMkt = newId();
  await ctx.db.insert(s.routingRule).values([
    { id: newId(), operatorId: f.operatorId, teamId: f.bday, category: 'birthdays', primaryKind: 'account', primaryAccountId: f.people.bdayA.accountId, backupAccountId: f.people.bdayB.accountId, autoAddBackup: true, priority: 10 },
    { id: newId(), operatorId: f.operatorId, teamId: f.desk, category: 'general', branchId: f.central, primaryKind: 'team', priority: 0 },
    { id: f.ruleMkt, operatorId: f.operatorId, teamId: f.mkt, category: 'marketing', primaryKind: 'team', priority: 0 },
    { id: newId(), operatorId: f.operatorId, teamId: f.bday, category: 'birthdays', branchId: f.central, primaryKind: 'account', primaryAccountId: f.people.host.accountId, autoAddBackup: false, priority: -10 },
  ]);

  f.cloud = newId();
  f.sim = newId();
  await ctx.db.insert(s.channelAccount).values([
    { id: f.cloud, operatorId: f.operatorId, branchId: f.central, channel: 'whatsapp', provider: 'meta_cloud', externalId: newId(), displayName: 'ZZ TEST WhatsApp Central' },
    { id: f.sim, operatorId: f.operatorId, branchId: f.central, channel: 'whatsapp', provider: 'simulator', externalId: newId(), displayName: 'ZZ TEST simulator Central' },
  ]);
}, 300_000);

afterEach(async () => {
  // Whatever a test left to send goes now, so the next test's directory answers only its own bells.
  answer = ok;
  for (let i = 0; i < 5; i += 1) if ((await deliver(later(30 * 60_000))).claimed === 0) break;
});

afterAll(async () => {
  await ctx?.close();
  await teardownAll();
});

/** A conversation with one guest line, never read; no seat on it. */
async function chat(over: { category?: InboxCategory; teamId?: string | null; channelAccountId?: string; branchId?: string | null } = {}): Promise<string> {
  const id = newId(), contactId = newId(), at = new Date(Date.now() - 60_000);
  const channelAccountId = over.channelAccountId ?? f.cloud;
  await ctx.db.insert(s.contact).values({ id: contactId, operatorId: f.operatorId, channel: 'whatsapp', externalHandle: newId(), displayName: GUEST_NAME, phone: GUEST_PHONE });
  await ctx.db.insert(s.conversation).values({
    id, operatorId: f.operatorId, channelAccountId, contactId, branchId: over.branchId === undefined ? f.central : over.branchId,
    category: over.category ?? 'general', teamId: over.teamId === undefined ? f.desk : over.teamId,
    lastCustomerMessageAt: at, lastMessageAt: at, lastMessagePreview: GUEST_WORDS.slice(0, 40),
  });
  await ctx.db.insert(s.message).values({
    id: newId(), operatorId: f.operatorId, conversationId: id, channelAccountId, authorKind: 'customer', direction: 'inbound', body: GUEST_WORDS, createdAt: at,
  });
  return id;
}

/** A seat put straight in the table, as if a person had made it earlier. */
async function seat(conversationId: string, who: Actor, slot: 'primary' | 'support' = 'primary') {
  const id = newId();
  await ctx.db.insert(s.assignment).values({
    id, operatorId: f.operatorId, conversationId, slot, slotIndex: slot === 'primary' ? 0 : 1, assigneeKind: 'account', accountId: who.accountId,
    assignedByKind: 'account', assignedByAccountId: f.people.nok.accountId, reason: 'manual', assignedAt: new Date(Date.now() - 30_000),
  });
  return id;
}

async function act(who: Actor, method: 'PUT' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) {
  const res = await ctx.app.inject({
    method,
    url,
    headers: { cookie: who.cookie, 'idempotency-key': newId() },
    ...(payload === undefined ? {} : { payload: payload as never }),
  });
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { assignments: Array<{ assignmentId: string; accountId: string | null; slot: string }> };
}
const assign = (id: string, who: Actor, by: Actor = f.people.nok) =>
  act(by, 'PUT', `/inbox/conversations/${id}/primary`, { assignee: { kind: 'account', id: who.accountId } });

/** The router, as a new conversation, a Move or the assistant calls it, in a transaction of its own. */
function route(conversationId: string, input: Partial<RouteInput> & { category: InboxCategory }) {
  return ctx.db.transaction((tx) =>
    routeConversation(tx, {
      operatorId: f.operatorId,
      conversationId,
      language: 'en',
      branchId: f.central,
      at: new Date(),
      ...input,
    }),
  );
}

const noticesOf = (conversationId: string) =>
  ctx.db
    .select()
    .from(s.assignmentNotice)
    .where(eq(s.assignmentNotice.conversationId, conversationId))
    .orderBy(asc(s.assignmentNotice.createdAt), asc(s.assignmentNotice.id));
const bellsOn = (conversationId: string) => bells.filter((b) => b.referenceId === conversationId);
const hhmm = (at: Date) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
/** 07:05 UTC is 14:05 at the park. */
const AT_1405 = () => {
  const d = new Date();
  d.setUTCHours(7, 5, 0, 0);
  return d;
};

describe('who is rung, and the words', () => {
  it('a manual primary rings once, with the person words', async () => {
    const id = await chat();
    await assign(id, f.people.recA);
    const [row] = await noticesOf(id);
    expect(row).toMatchObject({ accountId: f.people.recA.accountId, source: 'person', state: 'pending', target: f.people.recA.appUser, byAccountId: f.people.nok.accountId });
    await deliver();
    expect(bellsOn(id)).toEqual([
      {
        id: row!.id,
        recipientUserId: f.people.recA.appUser,
        title: 'Inbox: a conversation was assigned to you',
        body: `ZZ TEST Nok assigned you a General conversation on WhatsApp (ZZ TEST Central) at ${hhmm(row!.createdAt)}. Open it in the Inbox to reply.`,
        referenceType: 'inbox_conversation',
        referenceId: id,
      },
    ]);
    expect((await noticesOf(id))[0]).toMatchObject({ state: 'sent', attempts: 1 });
    await deliver();
    expect(bellsOn(id)).toHaveLength(1);
  });

  it('your own assignment writes nothing', async () => {
    const id = await chat();
    await assign(id, f.people.nok);
    expect(await noticesOf(id)).toEqual([]);
  });

  it('support uses the support words', async () => {
    const id = await chat();
    await act(f.people.nok, 'POST', `/inbox/conversations/${id}/support`, { accountId: f.people.bdayB.accountId });
    const [row] = await noticesOf(id);
    await deliver();
    expect(bellsOn(id).map((b) => [b.recipientUserId, b.title, b.body])).toEqual([
      [f.people.bdayB.appUser, 'Inbox: you were added to a conversation', `ZZ TEST Nok added you to help on a General conversation on WhatsApp (ZZ TEST Central) at ${hhmm(row!.createdAt)}. Open it in the Inbox.`],
    ]);
  });

  it('replacing the primary rings only the new person', async () => {
    const id = await chat();
    await assign(id, f.people.recA);
    await deliver();
    await assign(id, f.people.recB);
    const rows = await noticesOf(id);
    expect(rows.map((r) => r.accountId)).toEqual([f.people.recA.accountId, f.people.recB.accountId]);
    await deliver();
    expect(bellsOn(id).map((b) => b.recipientUserId)).toEqual([f.people.recA.appUser, f.people.recB.appUser]);
  });

  it('a seat replaced within seconds, before its bell went, is not rung (NO_LONGER_ASSIGNED)', async () => {
    const id = await chat();
    await assign(id, f.people.recA);
    await assign(id, f.people.recB);
    await deliver();
    expect(bellsOn(id).map((b) => b.recipientUserId)).toEqual([f.people.recB.appUser]);
    expect((await noticesOf(id)).map((r) => [r.accountId, r.state, r.errorCode])).toEqual([
      [f.people.recA.accountId, 'skipped', 'NO_LONGER_ASSIGNED'],
      [f.people.recB.accountId, 'sent', null],
    ]);
  });

  it('Divert passes it to a backup who was not on it, and never rings the old primary', async () => {
    const id = await chat({ category: 'birthdays', teamId: f.bday });
    await route(id, { category: 'birthdays' });
    const support = (await ctx.db.select().from(s.assignment).where(and(eq(s.assignment.conversationId, id), eq(s.assignment.slot, 'support'), isNull(s.assignment.releasedAt))))[0]!;
    await act(f.people.nok, 'DELETE', `/inbox/conversations/${id}/support/${support.id}`);
    await act(f.people.nok, 'POST', `/inbox/conversations/${id}/divert`);
    const byPerson = (await noticesOf(id)).filter((r) => r.source === 'person');
    expect(byPerson.map((r) => [r.accountId, r.reason, r.promoted])).toEqual([[f.people.bdayB.accountId, 'divert', false]]);
    await deliver();
    const passed = bellsOn(id).filter((b) => b.id === byPerson[0]!.id);
    expect(passed.map((b) => [b.recipientUserId, b.title, b.body])).toEqual([
      [f.people.bdayB.appUser, 'Inbox: a conversation was passed to you', `ZZ TEST Nok passed you a Birthdays & Events conversation on WhatsApp (ZZ TEST Central) at ${hhmm(byPerson[0]!.createdAt)}. Open it in the Inbox to reply.`],
    ]);
  });

  it('going up from support to primary rings with "now yours"; the old primary keeps a place and is not rung', async () => {
    const id = await chat({ category: 'birthdays', teamId: f.bday });
    await route(id, { category: 'birthdays' });
    await act(f.people.nok, 'POST', `/inbox/conversations/${id}/divert`);
    const byPerson = (await noticesOf(id)).filter((r) => r.source === 'person');
    expect(byPerson.map((r) => [r.accountId, r.slot, r.promoted])).toEqual([[f.people.bdayB.accountId, 'primary', true]]);
    await deliver();
    const mine = bellsOn(id).find((b) => b.id === byPerson[0]!.id)!;
    expect([mine.title, mine.body]).toEqual([
      'Inbox: a conversation is now yours',
      `ZZ TEST Nok made you the owner of a Birthdays & Events conversation on WhatsApp (ZZ TEST Central) at ${hhmm(byPerson[0]!.createdAt)}. Open it in the Inbox to reply.`,
    ]);
  });

  it('a Move that seats the same person again writes nothing for them; the backup it adds gets the move words', async () => {
    const id = await chat();
    await seat(id, f.people.bdayA);
    await act(f.people.nok, 'POST', `/inbox/conversations/${id}/move`, { dest: { kind: 'birthdays' } });
    const rows = await noticesOf(id);
    expect(rows.map((r) => [r.accountId, r.source, r.slot])).toEqual([[f.people.bdayB.accountId, 'move', 'support']]);
    await deliver();
    expect(bellsOn(id).map((b) => [b.title, b.body])).toEqual([
      ['Inbox: you are the backup on a moved conversation', `ZZ TEST Nok moved a Birthdays & Events conversation on WhatsApp (ZZ TEST Central) and you were added as backup at ${hhmm(rows[0]!.createdAt)}. Open it in the Inbox.`],
    ]);
  });

  it('a routing rule naming a person rings with the routing words, and its backup too', async () => {
    const id = await chat({ category: 'birthdays', teamId: null });
    await route(id, { category: 'birthdays', at: AT_1405() });
    await deliver();
    expect(bellsOn(id).map((b) => [b.recipientUserId, b.title, b.body])).toEqual([
      [f.people.bdayA.appUser, 'Inbox: a new conversation is yours', 'A new Birthdays & Events conversation on WhatsApp (ZZ TEST Central) was routed to you at 14:05. Open it in the Inbox to reply.'],
      [f.people.bdayB.appUser, 'Inbox: you are the backup on a new conversation', 'A new Birthdays & Events conversation on WhatsApp (ZZ TEST Central) has you as backup, from 14:05. Open it in the Inbox.'],
    ]);
    expect((await noticesOf(id)).map((r) => [r.source, r.byAccountId])).toEqual([['routing', null], ['routing', null]]);
  });

  it('the assistant’s move rings with the assistant words', async () => {
    const id = await chat();
    await ctx.db.update(s.conversation).set({ category: 'birthdays' }).where(eq(s.conversation.id, id));
    await route(id, { category: 'birthdays', at: AT_1405(), reroute: { teamId: f.bday, reason: 'move', by: 'ai' } });
    await deliver();
    expect(bellsOn(id).map((b) => [b.recipientUserId, b.title, b.body])).toEqual([
      [f.people.bdayA.appUser, 'Inbox: the assistant handed you a conversation', 'The assistant handed you a Birthdays & Events conversation on WhatsApp (ZZ TEST Central) at 14:05. Open it in the Inbox to reply.'],
      [f.people.bdayB.appUser, 'Inbox: you are the backup on a handed-over conversation', 'The assistant handed over a Birthdays & Events conversation on WhatsApp (ZZ TEST Central) and you were added as backup at 14:05. Open it in the Inbox.'],
    ]);
  });

  it('a team seat writes nothing', async () => {
    const id = await chat({ teamId: f.desk });
    await act(f.people.nok, 'PUT', `/inbox/conversations/${id}/primary`, { assignee: { kind: 'team', id: f.desk } });
    expect(await noticesOf(id)).toEqual([]);
  });

  it('giving it back later rings again: A, then B, then A is three bells', async () => {
    const id = await chat();
    for (const who of [f.people.recA, f.people.recB, f.people.recA]) {
      await assign(id, who);
      await deliver();
    }
    expect(bellsOn(id).map((b) => b.recipientUserId)).toEqual([f.people.recA.appUser, f.people.recB.appUser, f.people.recA.appUser]);
    expect(new Set((await noticesOf(id)).map((r) => r.assignmentId)).size).toBe(3);
  });
});

describe('rule 6: only someone who can open the chat is rung', () => {
  it('a routing rule naming an active login with no Inbox reading is recorded NOT_VISIBLE and rings nobody', async () => {
    await ctx.db.update(s.routingRule).set({ primaryKind: 'account', primaryAccountId: f.people.noRead.accountId }).where(eq(s.routingRule.id, f.ruleMkt));
    try {
      const id = await chat({ category: 'marketing', teamId: null });
      await route(id, { category: 'marketing' });
      expect((await noticesOf(id)).map((r) => [r.accountId, r.state, r.errorCode])).toEqual([[f.people.noRead.accountId, 'skipped', 'NOT_VISIBLE']]);
      await deliver();
      expect(bellsOn(id)).toEqual([]);
    } finally {
      await ctx.db.update(s.routingRule).set({ primaryKind: 'team', primaryAccountId: null }).where(eq(s.routingRule.id, f.ruleMkt));
    }
  });

  it('reading the Inbox without its app door is NOT_VISIBLE: no bell whose tap would end on a refused hand-off', async () => {
    // Operator-wide reading sees every chat; only the missing app:inbox:access keeps the bell back.
    await ctx.db.update(s.routingRule).set({ primaryKind: 'account', primaryAccountId: f.people.noDoor.accountId }).where(eq(s.routingRule.id, f.ruleMkt));
    try {
      const id = await chat({ category: 'marketing', teamId: null });
      await route(id, { category: 'marketing' });
      expect((await noticesOf(id)).map((r) => [r.accountId, r.state, r.errorCode])).toEqual([[f.people.noDoor.accountId, 'skipped', 'NOT_VISIBLE']]);
      await deliver();
      expect(bellsOn(id)).toEqual([]);
      // Their count is refused too, so the till, the launcher and the tab all show nothing.
      const count = await ctx.app.inject({ method: 'GET', url: '/inbox/attention', headers: { cookie: f.people.noDoor.cookie } });
      expect(count.statusCode).toBe(403);
    } finally {
      await ctx.db.update(s.routingRule).set({ primaryKind: 'team', primaryAccountId: null }).where(eq(s.routingRule.id, f.ruleMkt));
    }
  });

  it('a person whose limits leave Birthdays out is not rung, and their count leaves the chat out', async () => {
    const count = async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/inbox/attention', headers: { cookie: f.people.limited.cookie } });
      expect(res.statusCode, res.body).toBe(200);
      return (res.json() as { unread: number }).unread;
    };
    const before = await count();
    const id = await chat({ category: 'birthdays', teamId: f.bday });
    await act(f.people.nok, 'POST', `/inbox/conversations/${id}/support`, { accountId: f.people.limited.accountId });
    expect((await noticesOf(id)).map((r) => [r.state, r.errorCode])).toEqual([['skipped', 'NOT_VISIBLE']]);
    await deliver();
    expect(bellsOn(id)).toEqual([]);
    expect(await count()).toBe(before);
  });

  it('a grant taken away between writing and sending: NOT_VISIBLE at send time, no call', async () => {
    const id = await chat();
    await assign(id, f.people.leaver);
    expect((await noticesOf(id))[0]).toMatchObject({ state: 'pending' });
    await ctx.db.delete(s.roleAssignment).where(eq(s.roleAssignment.accountId, f.people.leaver.accountId));
    await deliver();
    expect(bellsOn(id)).toEqual([]);
    expect((await noticesOf(id))[0]).toMatchObject({ state: 'skipped', errorCode: 'NOT_VISIBLE' });
  });
});

describe('rule 8: one event, one bell', () => {
  it('an overdue deposit whose rule seats the park’s birthday manager: covered; the backup gets the deposit words; one call', async () => {
    const id = await chat();
    await ctx.db.update(s.conversation).set({ category: 'birthdays' }).where(eq(s.conversation.id, id));
    await route(id, {
      category: 'birthdays', at: AT_1405(), reroute: { teamId: f.bday, reason: 'move', by: 'ai' }, source: 'deposit', covered: [f.people.bdayA.appUser!],
    });
    expect((await noticesOf(id)).map((r) => [r.accountId, r.source, r.state, r.errorCode])).toEqual([
      [f.people.bdayA.accountId, 'deposit', 'skipped', 'COVERED_BY_DEPOSIT_BELL'],
      [f.people.bdayB.accountId, 'deposit', 'pending', null],
    ]);
    await deliver();
    expect(bellsOn(id).map((b) => [b.recipientUserId, b.title, b.body])).toEqual([
      [f.people.bdayB.appUser, 'Inbox: a party deposit needs a person', 'A party deposit on a Birthdays & Events conversation on WhatsApp (ZZ TEST Central) is still unpaid after the reminder, and you were added as backup at 14:05. Open it in the Inbox.'],
    ]);
  });

  /** The assistant's Birthdays advice hand-over, as its commit writes it: the routing, then the notices, one instant. */
  async function adviceHandover(at: Date) {
    const id = await chat();
    const [trigger] = await ctx.db.select({ id: s.message.id }).from(s.message).where(eq(s.message.conversationId, id)).limit(1);
    const turnId = newId();
    await ctx.db.insert(s.aiTurn).values({ id: turnId, operatorId: f.operatorId, conversationId: id, triggerMessageId: trigger!.id, state: 'handed_over', dueAt: at });
    await ctx.db.transaction(async (tx) => {
      await tx.update(s.conversation).set({ category: 'birthdays' }).where(eq(s.conversation.id, id));
      await routeConversation(tx, { operatorId: f.operatorId, conversationId: id, category: 'birthdays', language: 'en', branchId: f.central, at, reroute: { teamId: f.bday, reason: 'move', by: 'ai' } });
      await queueHandoverNotices(tx, { operatorId: f.operatorId, conversationId: id, turnId, branchId: f.central, destination: 'birthdays', intents: ['birthday_advice'], at });
    });
    return id;
  }

  it('a Birthdays advice hand-over that seats the birthday manager rings them once, even with the seat bells sent first', async () => {
    await ctx.db.update(s.branch).set({ birthdayManagerContact: { name: 'ZZ TEST bm', appUserId: f.people.bdayA.appUser, phone: null, channel: 'whatsapp' } }).where(eq(s.branch.id, f.central));
    try {
      const id = await adviceHandover(new Date());
      expect((await noticesOf(id)).map((r) => [r.accountId, r.state, r.errorCode])).toEqual([
        [f.people.bdayA.accountId, 'skipped', 'COVERED_BY_HANDOVER'],
        [f.people.bdayB.accountId, 'pending', null],
      ]);
      await deliver();
      const handover: HandoverNoticeDeps = { directory, sender: { send: async () => undefined }, pingLive: false };
      await deliverHandoverNotices(ctx.db, handover, new Date());
      expect(bellsOn(id).filter((b) => b.recipientUserId === f.people.bdayA.appUser)).toHaveLength(1);
      expect(bellsOn(id).filter((b) => b.recipientUserId === f.people.bdayB.appUser)).toHaveLength(1);
    } finally {
      await ctx.db.update(s.branch).set({ birthdayManagerContact: null }).where(eq(s.branch.id, f.central));
    }
  });

  /** A new chat as the ingest leaves it with the assistant on: routed at `at` (the birthdays pair), and its first turn open. */
  async function newChatWithOpenTurn(at: Date) {
    const id = await chat({ category: 'birthdays', teamId: null });
    const [trigger] = await ctx.db.select({ id: s.message.id }).from(s.message).where(eq(s.message.conversationId, id)).limit(1);
    const turnId = newId();
    await ctx.db.transaction(async (tx) => {
      await routeConversation(tx, { operatorId: f.operatorId, conversationId: id, category: 'birthdays', language: 'en', branchId: f.central, at });
      await tx.insert(s.aiTurn).values({
        id: turnId, operatorId: f.operatorId, conversationId: id, triggerMessageId: trigger!.id, state: 'pending',
        dueAt: new Date(at.getTime() + 20_000), firstSeenAt: at, createdAt: at, updatedAt: at,
      });
    });
    return { id, turnId };
  }

  it('a new Birthdays chat routed to the birthday manager, then handed over by the assistant’s first turn: one bell to them, not two', async () => {
    await ctx.db.update(s.branch).set({ birthdayManagerContact: { name: 'ZZ TEST bm', appUserId: f.people.bdayA.appUser, phone: null, channel: 'whatsapp' } }).where(eq(s.branch.id, f.central));
    try {
      const t0 = new Date();
      const { id, turnId } = await newChatWithOpenTurn(t0);
      // The assistant's tick sends what is due every few seconds: the routing bells wait while its turn is open, pending or deciding.
      await deliver(new Date(t0.getTime() + 5_000));
      await ctx.db.update(s.aiTurn).set({ state: 'deciding', attempts: 1, leaseUntil: new Date(t0.getTime() + 110_000) }).where(eq(s.aiTurn.id, turnId));
      await deliver(new Date(t0.getTime() + 21_000));
      expect(bellsOn(id)).toEqual([]);
      expect((await noticesOf(id)).map((r) => [r.accountId, r.source, r.state, r.attempts])).toEqual([
        [f.people.bdayA.accountId, 'routing', 'pending', 0],
        [f.people.bdayB.accountId, 'routing', 'pending', 0],
      ]);
      // About twenty seconds later the turn hands over, in one transaction: its advice bell to the manager covers the routing bell.
      const t1 = new Date(t0.getTime() + 25_000);
      await ctx.db.transaction(async (tx) => {
        await tx.update(s.aiTurn).set({ state: 'handed_over', leaseUntil: null, updatedAt: t1 }).where(eq(s.aiTurn.id, turnId));
        await queueHandoverNotices(tx, { operatorId: f.operatorId, conversationId: id, turnId, branchId: f.central, destination: 'birthdays', intents: ['birthday_advice'], at: t1 });
      });
      expect((await noticesOf(id)).map((r) => [r.accountId, r.state, r.errorCode])).toEqual([
        [f.people.bdayA.accountId, 'skipped', 'COVERED_BY_HANDOVER'],
        [f.people.bdayB.accountId, 'pending', null],
      ]);
      const after = new Date(t1.getTime() + 5_000);
      await deliver(after);
      await deliverHandoverNotices(ctx.db, { directory, sender: { send: async () => undefined }, pingLive: false }, after);
      // The manager: the hand-over's bell only. The backup: the routing bell, once the turn closed.
      const routed = new Set((await noticesOf(id)).map((r) => r.id));
      const toManager = bellsOn(id).filter((b) => b.recipientUserId === f.people.bdayA.appUser);
      expect(toManager).toHaveLength(1);
      expect(routed.has(toManager[0]!.id)).toBe(false);
      expect(bellsOn(id).filter((b) => b.recipientUserId === f.people.bdayB.appUser).map((b) => b.title)).toEqual(['Inbox: you are the backup on a new conversation']);
    } finally {
      await ctx.db.update(s.branch).set({ birthdayManagerContact: null }).where(eq(s.branch.id, f.central));
    }
  });

  it('a turn that never closes holds a new chat’s routing bells three minutes at most', async () => {
    expect(ROUTING_HOLD_MS).toBe(3 * 60_000);
    const t0 = new Date();
    const { id } = await newChatWithOpenTurn(t0);
    await deliver(new Date(t0.getTime() + ROUTING_HOLD_MS - 1_000));
    expect(bellsOn(id)).toEqual([]);
    await deliver(new Date(t0.getTime() + ROUTING_HOLD_MS + 1_000));
    expect(bellsOn(id).map((b) => b.recipientUserId)).toEqual([f.people.bdayA.appUser, f.people.bdayB.appUser]);
  });

  it('a person taking the chat ends the assistant’s turn and the hold with it: the new owner and the backup are rung at once', async () => {
    const { id, turnId } = await newChatWithOpenTurn(new Date());
    // A colleague at Birthdays & Events, so the chat stays where it is.
    await assign(id, f.people.host);
    const [turn] = await ctx.db.select({ state: s.aiTurn.state }).from(s.aiTurn).where(eq(s.aiTurn.id, turnId));
    expect(turn!.state).toBe('cancelled');
    await deliver();
    expect(bellsOn(id).map((b) => b.recipientUserId)).toEqual([f.people.bdayB.appUser, f.people.host.appUser]);
    expect((await noticesOf(id)).map((r) => [r.accountId, r.state, r.errorCode])).toEqual([
      [f.people.bdayA.accountId, 'skipped', 'NO_LONGER_ASSIGNED'],
      [f.people.bdayB.accountId, 'sent', null],
      [f.people.host.accountId, 'sent', null],
    ]);
  });

  it('a hand-over bell that fails once and then goes is still one bell in total', async () => {
    await ctx.db.update(s.branch).set({ birthdayManagerContact: { name: 'ZZ TEST bm', appUserId: f.people.bdayA.appUser, phone: null, channel: 'whatsapp' } }).where(eq(s.branch.id, f.central));
    try {
      const id = await adviceHandover(new Date());
      const handover: HandoverNoticeDeps = { directory, sender: { send: async () => undefined }, pingLive: false };
      answer = (b) => (b.recipientUserId === f.people.bdayA.appUser && bells.filter((x) => x.id === b.id).length === 1
        ? { ok: false, status: 503, code: 'OTOAPP_HTTP_503', message: 'later', retryable: true }
        : ok(b));
      await deliverHandoverNotices(ctx.db, handover, new Date());
      await deliver();
      await deliverHandoverNotices(ctx.db, handover, later(5 * 60_000));
      const toManager = bellsOn(id).filter((b) => b.recipientUserId === f.people.bdayA.appUser);
      expect(toManager).toHaveLength(2);
      expect(new Set(toManager.map((b) => b.id)).size).toBe(1);
      expect((await noticesOf(id)).find((r) => r.accountId === f.people.bdayA.accountId)).toMatchObject({ state: 'skipped', errorCode: 'COVERED_BY_HANDOVER' });
    } finally {
      await ctx.db.update(s.branch).set({ birthdayManagerContact: null }).where(eq(s.branch.id, f.central));
    }
  });
});

describe('Set branch: the birthday host', () => {
  it('the host confirming the park themself: no bell', async () => {
    const id = await chat({ category: 'birthdays', teamId: f.bday, branchId: null });
    const res = await ctx.app.inject({
      method: 'PATCH', url: `/inbox/conversations/${id}/branch`,
      headers: { cookie: f.people.host.cookie, 'idempotency-key': newId() }, payload: { branchId: f.central },
    });
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toMatchObject({ hostAdded: true });
    expect(await noticesOf(id)).toEqual([]);
  });

  it('someone else confirms it: one bell with the host words, sent by the branch route straight after its commit', async () => {
    const app = ctx.app as unknown as { otoAppDirectory: OtoAppDirectory };
    const before = app.otoAppDirectory;
    app.otoAppDirectory = directory as OtoAppDirectory;
    try {
      const id = await chat({ category: 'birthdays', teamId: f.bday, branchId: null });
      await act(f.people.nok, 'PATCH', `/inbox/conversations/${id}/branch`, { branchId: f.central });
      let rows = await noticesOf(id);
      for (let i = 0; i < 100 && rows.some((r) => r.state === 'pending'); i += 1) {
        await new Promise((r) => setTimeout(r, 50));
        rows = await noticesOf(id);
      }
      expect(rows.map((r) => [r.accountId, r.source, r.state])).toEqual([[f.people.host.accountId, 'host', 'sent']]);
      expect(bellsOn(id).map((b) => [b.recipientUserId, b.title, b.body])).toEqual([
        [f.people.host.appUser, 'Inbox: you host a birthday conversation', `ZZ TEST Nok confirmed ZZ TEST Central on a Birthdays & Events conversation on WhatsApp at ${hhmm(rows[0]!.createdAt)}, and you were added as its host. Open it in the Inbox.`],
      ]);
    } finally {
      app.otoAppDirectory = before;
    }
  });
});

describe('rule 11: test chats', () => {
  it('on a simulator chat a routing seat is TEST_CHAT and rings nobody', async () => {
    const id = await chat({ category: 'birthdays', teamId: null, channelAccountId: f.sim });
    await route(id, { category: 'birthdays' });
    expect((await noticesOf(id)).map((r) => [r.state, r.errorCode])).toEqual([['skipped', 'TEST_CHAT'], ['skipped', 'TEST_CHAT']]);
    await deliver();
    expect(bellsOn(id)).toEqual([]);
  });

  it('a seat a person made on it rings, and the title says "(test chat)"', async () => {
    const id = await chat({ channelAccountId: f.sim });
    await assign(id, f.people.recA);
    await deliver();
    expect(bellsOn(id).map((b) => b.title)).toEqual(['Inbox: a conversation was assigned to you (test chat)']);
  });
});

describe('rule 2: once only', () => {
  it('queued twice for one assignment: one row', async () => {
    const id = await chat();
    const assignmentId = await seat(id, f.people.recA);
    const input = {
      operatorId: f.operatorId, conversationId: id, source: 'person' as const, actorAccountId: f.people.nok.accountId, at: new Date(),
      seats: [{ id: assignmentId, slot: 'primary' as const, assigneeKind: 'account' as const, accountId: f.people.recA.accountId, reason: 'manual' as const }],
    };
    expect(await ctx.db.transaction((tx) => queueAssignmentNotices(tx, input))).toBe(1);
    expect(await ctx.db.transaction((tx) => queueAssignmentNotices(tx, input))).toBe(0);
    expect(await noticesOf(id)).toHaveLength(1);
  });

  it('two senders at once over one pending bell make one call, carrying the row’s id', async () => {
    const id = await chat();
    await assign(id, f.people.recB);
    const [row] = await noticesOf(id);
    answer = async (b) => {
      await new Promise((r) => setTimeout(r, 100));
      return ok(b);
    };
    const now = new Date();
    const [a, b] = await Promise.all([deliver(now), deliver(now)]);
    expect(bellsOn(id).map((x) => x.id)).toEqual([row!.id]);
    expect(a.sent + b.sent).toBeGreaterThanOrEqual(1);
    expect((await noticesOf(id))[0]).toMatchObject({ state: 'sent', attempts: 1 });
  });
});

describe('what is decided when the bell is sent', () => {
  it('a seat released before sending: NO_LONGER_ASSIGNED; a chat handled before sending: HANDLED', async () => {
    const gone = await chat();
    await assign(gone, f.people.recA);
    await ctx.db.update(s.assignment).set({ releasedAt: new Date() }).where(eq(s.assignment.conversationId, gone));
    const handled = await chat();
    await assign(handled, f.people.recB);
    await ctx.db.update(s.conversation).set({ status: 'handled', handledAt: new Date(), handledByKind: 'ai' }).where(eq(s.conversation.id, handled));
    await deliver();
    expect(bellsOn(gone)).toEqual([]);
    expect(bellsOn(handled)).toEqual([]);
    expect((await noticesOf(gone))[0]).toMatchObject({ state: 'skipped', errorCode: 'NO_LONGER_ASSIGNED' });
    expect((await noticesOf(handled))[0]).toMatchObject({ state: 'skipped', errorCode: 'HANDLED' });
  });

  it('a person with no OTO App user: NO_APP_USER at once, no call', async () => {
    const id = await chat();
    await assign(id, f.people.noApp);
    expect((await noticesOf(id))[0]).toMatchObject({ state: 'skipped', errorCode: 'NO_APP_USER', target: null });
    await deliver();
    expect(bellsOn(id)).toEqual([]);
  });

  it('the OTO App holds the login (409): RECIPIENT_HELD, tried once', async () => {
    const id = await chat();
    await assign(id, f.people.recA);
    answer = () => ({ ok: false, status: 409, code: 'OTOAPP_RECIPIENT_NOT_ADDRESSABLE', message: 'held', retryable: false });
    await deliver();
    await deliver(later(10 * 60_000));
    expect(bellsOn(id)).toHaveLength(1);
    expect((await noticesOf(id))[0]).toMatchObject({ state: 'skipped', errorCode: 'RECIPIENT_HELD' });
  });

  it('the app fails three times (5xx): failed after the third try', async () => {
    const id = await chat();
    await assign(id, f.people.recB);
    answer = () => ({ ok: false, status: 503, code: 'OTOAPP_HTTP_503', message: 'later', retryable: true });
    const t0 = Date.now();
    await deliver(new Date(t0));
    expect((await noticesOf(id))[0]).toMatchObject({ state: 'pending', attempts: 1 });
    await deliver(new Date(t0 + 1_000)); // still leased: not taken again
    expect(bellsOn(id)).toHaveLength(1);
    await deliver(new Date(t0 + 3 * 60_000));
    await deliver(new Date(t0 + 6 * 60_000));
    expect(bellsOn(id)).toHaveLength(ASSIGNMENT_NOTICE_MAX_ATTEMPTS);
    expect((await noticesOf(id))[0]).toMatchObject({ state: 'failed', errorCode: 'OTOAPP_HTTP_503', attempts: 3 });
    await deliver(new Date(t0 + 20 * 60_000));
    expect(bellsOn(id)).toHaveLength(3);
  });
});

describe('privacy and nothing outward', () => {
  it('no bell ever carries the guest’s name, number or words', () => {
    expect(bells.length).toBeGreaterThan(10);
    for (const b of bells) {
      for (const text of [b.title, b.body]) {
        expect(text).not.toContain('ZQXGUEST');
        expect(text).not.toContain(GUEST_PHONE);
        expect(text).not.toContain(GUEST_PHONE.slice(3));
        expect(text.length).toBeLessThanOrEqual(1000);
      }
      expect(b.title.length).toBeLessThanOrEqual(200);
    }
  });

  it('nothing is written to go to a guest: no outbound line on any of these conversations', async () => {
    const outbound = await ctx.db
      .select({ id: s.message.id })
      .from(s.message)
      .where(and(eq(s.message.operatorId, f.operatorId), eq(s.message.direction, 'outbound')));
    expect(outbound).toEqual([]);
  });
});
