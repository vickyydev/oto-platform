import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { FastifyBaseLogger } from 'fastify';
import {
  account,
  aiTurn,
  appIdentity,
  assignment,
  assignmentNotice,
  branch,
  channelAccount,
  conversation,
  employee,
  type AssignmentNoticeSource,
  type AssignmentReason,
  type Db,
  type InboxCategory,
} from '@oto/db';
import { newId } from '@oto/shared';
import { TWILIO_SANDBOX_NUMBER } from '@oto/messaging';
import type { OtoAppDirectory } from '../otoapp-directory';
import { resolveEffectivePermissions } from '../permissions';
import type { Exec } from '../tx';
import { INBOX_APP_ACCESS, INBOX_READ, holdsAnywhere, viewerScopeOf, visibleConversationsSql } from './read-visibility';

/**
 * A CONVERSATION SEATED ON A PERSON RINGS THEIR BELL (SCRUM-1089; owner, 30
 * Nov 2026: "it should work like a real inbox with real features like a
 * professional organization would have"; plan
 * `docs/progress/plans/inbox-access/NOTIFY_PLAN.md` §3.1).
 *
 * The bell is the OTO App's, through its directory door (`POST
 * /api/directory/notifications`), the same door and type (`inbox_handover`,
 * labelled "Inbox") the Birthdays & Events hand-over notices use, so the HR
 * app changes nothing. Tapping it opens the Inbox at the conversation.
 *
 *   1. QUEUED IN THE SEAT'S OWN TRANSACTION (`queueAssignmentNotices`, called
 *      by the actions' `seatSlots` and by `routeConversation`): one
 *      `inbox.assignment_notice` row per person seat that owes a bell, or that
 *      was decided not to (`skipped` with the reason). A seat given to a team
 *      rings nobody (its people see it in their count); a seat a person gave
 *      themself, and a seat a person kept through the same Move or Divert,
 *      write nothing. Going up from support to primary rings ("now yours").
 *   2. SENT AFTER THE COMMIT (`deliverAssignmentNotices`): straight after the
 *      five person-action routes (primary, support, divert, move, branch), at
 *      the end of each `job:inbox.ai` tick, and in the every-minute
 *      `job:inbox.handover_escalation` — claim, lease, three tries, the row's
 *      id as the notification's (a retry is a replay in the app), as the
 *      hand-over notices are sent.
 *
 * WHO IS RUNG: only someone who can open the chat (rule 6) — an active
 * account of the operator that reads the Inbox and holds its app door
 * somewhere and sees this conversation under `visibleConversationsSql`, their
 * own category and channel limits and the cleared-chat fence included. Asked
 * when the row is written and again when it is sent. ONE EVENT, ONE BELL
 * (rule 8): the overdue deposit's bell and the Birthdays advice hand-over's
 * bell stand in for this one to the same person, decided when the rows are
 * written; a new chat's routing bell waits while the assistant's first turn
 * is open, so the hand-over that turn may make covers it too. A TEST
 * CHAT (the simulator, the Twilio test line) rings only for a seat a person
 * made, and says so in the title (rule 11).
 *
 * THE WORDS name the colleague who did it, the topic, the channel, the park
 * and the time; never the guest's name, number or words. Nothing here is
 * ever sent to a guest.
 */

export type { AssignmentNoticeSource } from '@oto/db';

/** Why a bell was not written as `pending`, or was not sent. One upper-case word each. */
export const ASSIGNMENT_NOTICE_SKIPS = {
  /** The person has no OTO App user linked to their login. */
  noAppUser: 'NO_APP_USER',
  /** The person cannot open the conversation (no Inbox reading, or outside their limits). */
  notVisible: 'NOT_VISIBLE',
  /** A test chat, and the seat was not made by a person. */
  testChat: 'TEST_CHAT',
  /** The overdue deposit's own bell already rings this person. */
  coveredByDeposit: 'COVERED_BY_DEPOSIT_BELL',
  /** The Birthdays advice hand-over's bell already rings this person. */
  coveredByHandover: 'COVERED_BY_HANDOVER',
  /** The seat was released before the bell went. */
  noLongerAssigned: 'NO_LONGER_ASSIGNED',
  /** The conversation was marked handled before the bell went. */
  handled: 'HANDLED',
  /** The OTO App holds this login (pay only, or switched off). */
  recipientHeld: 'RECIPIENT_HELD',
} as const;

/** A bell that fails for good after this many tries. */
export const ASSIGNMENT_NOTICE_MAX_ATTEMPTS = 3;
/** A claimed bell whose sender died is taken again after this long. */
const LEASE_MS = 2 * 60_000;
/**
 * The longest a new chat's routing bell waits for the assistant's open turn
 * (`claimDue`): above the debounce's ceiling (`INBOX_AI_DEBOUNCE_MAX_S`, 60 s
 * by default) plus one turn's lease (90 s), so a turn that never closes never
 * swallows a bell.
 */
export const ROUTING_HOLD_MS = 3 * 60_000;
const BATCH = 25;
const TITLE_MAX = 200;
const BODY_MAX = 1000;

// --- Who can open it (rule 6) --------------------------------------------------------------

/**
 * Can this account open this conversation right now? An active account of the
 * operator, holding `inbox:conversation:read` and the Inbox app's own door
 * (`app:inbox:access`) somewhere in it (as `GET /inbox/me` and the hand-off
 * ask), that sees the conversation under the same rule every Inbox read uses,
 * built from ITS OWN grants (its category and channel limits and the
 * cleared-chat fence included). A seat it holds counts, as it does for the
 * Inbox. `GET /inbox/attention` asks the same two permissions, so no bell and
 * no count names a chat its person cannot reach.
 */
export async function canOpenConversation(
  exec: Exec,
  operatorId: string,
  accountId: string,
  conversationId: string,
): Promise<boolean> {
  const [person] = await exec
    .select({ id: account.id })
    .from(account)
    .where(and(eq(account.id, accountId), eq(account.operatorId, operatorId), eq(account.status, 'active')))
    .limit(1);
  if (!person) return false;
  const effective = await resolveEffectivePermissions(exec, accountId);
  if (!holdsAnywhere(effective, INBOX_READ, operatorId)) return false;
  if (!holdsAnywhere(effective, INBOX_APP_ACCESS, operatorId)) return false;
  const viewer = { accountId, operatorId, scope: viewerScopeOf(effective, accountId, operatorId) };
  const [row] = await exec
    .select({ id: conversation.id })
    .from(conversation)
    .where(and(eq(conversation.id, conversationId), visibleConversationsSql(viewer)))
    .limit(1);
  return row !== undefined;
}

/** Each account's OTO App user id, where its login is linked there. */
async function appUsersOf(exec: Exec, accountIds: readonly string[]): Promise<Map<string, string>> {
  if (accountIds.length === 0) return new Map();
  const rows = await exec
    .select({ accountId: appIdentity.accountId, userId: appIdentity.externalUserId })
    .from(appIdentity)
    .where(and(eq(appIdentity.app, 'oto_app'), inArray(appIdentity.accountId, [...new Set(accountIds)])));
  return new Map(rows.map((r) => [r.accountId, r.userId]));
}

/** The conversation's number is a test one: the simulator, or a Twilio test line (`isTestLine`). */
export function isTestProvider(provider: string | undefined, externalId: string | undefined, branchId: string | null | undefined): boolean {
  return provider === 'simulator' || (provider === 'twilio' && (branchId === null || externalId === TWILIO_SANDBOX_NUMBER));
}

// --- Queuing --------------------------------------------------------------------------------

/** A seat as the actions and the router insert it. */
export interface NoticeSeat {
  id: string;
  slot: 'primary' | 'support';
  assigneeKind: 'account' | 'team' | 'ai';
  accountId: string | null;
  reason: AssignmentReason;
}

export interface QueueAssignmentInput {
  operatorId: string;
  conversationId: string;
  /** The seats this action just inserted. */
  seats: readonly NoticeSeat[];
  source: AssignmentNoticeSource;
  /** The person who acted (Assign, Move, Set branch); null for routing, the assistant or the deposit sweep. */
  actorAccountId: string | null;
  /** OTO App users this same event already rings (the overdue deposit's bell): their seat is covered (rule 8). */
  covered?: readonly string[];
  /** The action's instant: the seats' `assigned_at`, and the slots it released. */
  at: Date;
}

/** The sources whose seats a person made: the only ones that ring on a test chat, and that name who did it. */
const BY_A_PERSON: ReadonlySet<AssignmentNoticeSource> = new Set<AssignmentNoticeSource>(['person', 'host', 'move']);

/**
 * Inside the seat's own transaction: the bells these seats owe, written
 * `pending` for the senders, or `skipped` with the reason. One row per
 * assignment (a replay writes nothing twice). Answers how many it wrote.
 */
export async function queueAssignmentNotices(exec: Exec, input: QueueAssignmentInput): Promise<number> {
  const { operatorId, conversationId, at } = input;
  // Rule 1 (a person's own action rings nobody) and teams (their people see the count).
  const persons = input.seats.filter(
    (seat): seat is NoticeSeat & { accountId: string } =>
      seat.assigneeKind === 'account' && seat.accountId !== null && seat.accountId !== input.actorAccountId,
  );
  if (persons.length === 0) return 0;

  // Rule 4: a person who held a seat just before this action — released by it,
  // at this same instant — kept it, and is not rung; unless they went up from
  // support to primary, which rings ("now yours").
  const released = await exec
    .select({ accountId: assignment.accountId, slot: assignment.slot })
    .from(assignment)
    .where(
      and(
        eq(assignment.operatorId, operatorId),
        eq(assignment.conversationId, conversationId),
        eq(assignment.assigneeKind, 'account'),
        eq(assignment.releasedAt, at),
      ),
    );
  const heldBefore = new Map(released.flatMap((r) => (r.accountId ? [[r.accountId, r.slot] as const] : [])));
  const owed = persons.flatMap((seat) => {
    const before = heldBefore.get(seat.accountId);
    if (before === undefined) return [{ seat, promoted: false }];
    if (before === 'support' && seat.slot === 'primary') return [{ seat, promoted: true }];
    return [];
  });
  if (owed.length === 0) return 0;

  const [chat] = await exec
    .select({ provider: channelAccount.provider, externalId: channelAccount.externalId, branchId: channelAccount.branchId })
    .from(conversation)
    .innerJoin(
      channelAccount,
      and(eq(channelAccount.operatorId, conversation.operatorId), eq(channelAccount.id, conversation.channelAccountId)),
    )
    .where(and(eq(conversation.operatorId, operatorId), eq(conversation.id, conversationId)))
    .limit(1);
  const testChat = isTestProvider(chat?.provider, chat?.externalId, chat?.branchId);
  const targets = await appUsersOf(exec, owed.map((o) => o.seat.accountId));
  const covered = new Set(input.covered ?? []);
  const byPerson = BY_A_PERSON.has(input.source);

  const rows: Array<typeof assignmentNotice.$inferInsert> = [];
  for (const { seat, promoted } of owed) {
    const target = targets.get(seat.accountId) ?? null;
    let skip: string | null = null;
    if (testChat && input.source !== 'person') skip = ASSIGNMENT_NOTICE_SKIPS.testChat;
    else if (!target) skip = ASSIGNMENT_NOTICE_SKIPS.noAppUser;
    else if (!(await canOpenConversation(exec, operatorId, seat.accountId, conversationId))) skip = ASSIGNMENT_NOTICE_SKIPS.notVisible;
    else if (covered.has(target)) skip = ASSIGNMENT_NOTICE_SKIPS.coveredByDeposit;
    rows.push({
      id: newId(),
      operatorId,
      conversationId,
      assignmentId: seat.id,
      accountId: seat.accountId,
      slot: seat.slot,
      source: input.source,
      byAccountId: byPerson ? input.actorAccountId : null,
      reason: seat.reason,
      promoted,
      target,
      state: skip ? 'skipped' : 'pending',
      errorCode: skip,
      createdAt: at,
      updatedAt: at,
    });
  }
  const written = await exec.insert(assignmentNotice).values(rows).onConflictDoNothing().returning({ id: assignmentNotice.id });
  return written.length;
}

/**
 * Rule 8, the Birthdays advice hand-over: inside the hand-over's own
 * transaction, right after its notices are written, every bell of this
 * conversation still to send — written by the same routing at this instant,
 * or earlier (the new chat's own routing, held back while the assistant's
 * first turn was open, see `claimDue`) — whose OTO App user the hand-over's
 * own bell already rings is recorded covered. Decided here, never by which
 * sender runs first: a new Birthdays & Events chat seated on the birthday
 * manager and then handed over by the assistant is one bell to them, not two.
 */
export async function coverAssignmentNotices(
  exec: Exec,
  input: { operatorId: string; conversationId: string; at: Date; targets: readonly string[] },
): Promise<number> {
  const targets = [...new Set(input.targets)];
  if (targets.length === 0) return 0;
  const covered = await exec
    .update(assignmentNotice)
    .set({ state: 'skipped', errorCode: ASSIGNMENT_NOTICE_SKIPS.coveredByHandover, updatedAt: input.at })
    .where(
      and(
        eq(assignmentNotice.operatorId, input.operatorId),
        eq(assignmentNotice.conversationId, input.conversationId),
        lte(assignmentNotice.createdAt, input.at),
        eq(assignmentNotice.state, 'pending'),
        inArray(assignmentNotice.target, targets),
      ),
    )
    .returning({ id: assignmentNotice.id });
  return covered.length;
}

// --- The words ------------------------------------------------------------------------------

const TOPIC: Record<InboxCategory, string> = {
  birthdays: 'Birthdays & Events',
  general: 'General',
  marketing: 'Marketing',
  gm: 'GM',
};

const CHANNEL: Record<string, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook: 'Facebook',
  line: 'LINE',
  telegram: 'Telegram',
  webform: 'web form',
};

const clock = (at: Date, timezone: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: timezone || 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);

export interface NoticeFacts {
  source: AssignmentNoticeSource;
  slot: 'primary' | 'support';
  reason: AssignmentReason;
  promoted: boolean;
  category: InboxCategory;
  channel: string;
  /** The conversation's park; null when it has none (the time is then the parks' zone). */
  park: { name: string; timezone: string } | null;
  /** The colleague who did it, as the Inbox's chips name them; null with no name. */
  actorName: string | null;
  /** When the seat was made. */
  at: Date;
  testChat: boolean;
}

/**
 * The bell's title and body (plan §3.1, "The words"). They name the colleague
 * (or "A manager" with no name), the topic, the channel, the park and the
 * park's clock; never a guest's name, number or words. They never blame a
 * colleague for a rule's choice.
 */
export function assignmentNoticeWords(f: NoticeFacts): { title: string; body: string } {
  const topic = TOPIC[f.category] ?? 'Inbox';
  const channel = CHANNEL[f.channel] ?? f.channel;
  const conv = `a ${topic} conversation on ${channel}`;
  const where = f.park ? ` (${f.park.name})` : '';
  const when = clock(f.at, f.park?.timezone ?? 'Asia/Bangkok');
  const who = f.actorName?.trim() || 'A manager';
  const reply = 'Open it in the Inbox to reply.';
  const open = 'Open it in the Inbox.';
  const backup = f.slot === 'support';

  let title: string;
  let body: string;
  if (f.promoted) {
    title = 'Inbox: a conversation is now yours';
    body =
      f.source === 'assistant'
        ? `The assistant made you the owner of ${conv}${where} at ${when}. ${reply}`
        : BY_A_PERSON.has(f.source)
          ? `${who} made you the owner of ${conv}${where} at ${when}. ${reply}`
          : `You are now the owner of ${conv}${where}, from ${when}. ${reply}`;
  } else if (f.source === 'person') {
    if (backup) {
      title = 'Inbox: you were added to a conversation';
      body = `${who} added you to help on ${conv}${where} at ${when}. ${open}`;
    } else if (f.reason === 'divert') {
      title = 'Inbox: a conversation was passed to you';
      body = `${who} passed you ${conv}${where} at ${when}. ${reply}`;
    } else {
      title = 'Inbox: a conversation was assigned to you';
      body = `${who} assigned you ${conv}${where} at ${when}. ${reply}`;
    }
  } else if (f.source === 'host') {
    title = 'Inbox: you host a birthday conversation';
    body = `${who} confirmed ${f.park?.name ?? 'the park'} on ${conv} at ${when}, and you were added as its host. ${open}`;
  } else if (f.source === 'routing') {
    title = backup ? 'Inbox: you are the backup on a new conversation' : 'Inbox: a new conversation is yours';
    body = backup
      ? `A new ${topic} conversation on ${channel}${where} has you as backup, from ${when}. ${open}`
      : `A new ${topic} conversation on ${channel}${where} was routed to you at ${when}. ${reply}`;
  } else if (f.source === 'move') {
    title = backup ? 'Inbox: you are the backup on a moved conversation' : 'Inbox: a conversation was moved to you';
    body = backup
      ? `${who} moved ${conv}${where} and you were added as backup at ${when}. ${open}`
      : `${who} moved ${conv}${where} and it was routed to you at ${when}. ${reply}`;
  } else if (f.source === 'assistant') {
    title = backup ? 'Inbox: you are the backup on a handed-over conversation' : 'Inbox: the assistant handed you a conversation';
    body = backup
      ? `The assistant handed over ${conv}${where} and you were added as backup at ${when}. ${open}`
      : `The assistant handed you ${conv}${where} at ${when}. ${reply}`;
  } else {
    title = 'Inbox: a party deposit needs a person';
    body = backup
      ? `A party deposit on ${conv}${where} is still unpaid after the reminder, and you were added as backup at ${when}. ${open}`
      : `A party deposit on ${conv}${where} is still unpaid after the reminder, and it was routed to you at ${when}. ${reply}`;
  }
  // Rule 11: a seat a person made on a test chat still rings, and says so.
  if (f.testChat) title = `${title} (test chat)`;
  return { title: title.slice(0, TITLE_MAX), body: body.slice(0, BODY_MAX) };
}

// --- Sending --------------------------------------------------------------------------------

export interface AssignmentNoticeDeps {
  /** The OTO App's directory: the bell. One without `notify` (or unconfigured) records the bell failed. */
  directory: Pick<OtoAppDirectory, 'configured' | 'notify'>;
  log?: FastifyBaseLogger;
}

type NoticeRow = typeof assignmentNotice.$inferSelect;

/**
 * Claims what is due: `pending`, never claimed or its lease run out, oldest
 * first, skipping what another sender holds. Each claim counts a try, so a
 * sender that dies mid-call leaves a row the next sweep takes again.
 *
 * ONE NEW CHAT, ONE BELL (rule 8, past one transaction): a new chat's routing
 * bell (`source = 'routing'`) waits while the assistant's turn on that chat
 * is still open (`pending` or `deciding`). If the turn hands the chat over,
 * the hand-over covers the bell to whoever its own bell rings
 * (`coverAssignmentNotices`), and a re-route releases the routed seat; if it
 * answers, the bell goes on the next sweep, a few seconds late. With the
 * assistant off there is no turn and the bell goes at once. Held for at most
 * `ROUTING_HOLD_MS` after it was written, so a stuck turn never swallows it.
 */
async function claimDue(db: Db, now: Date): Promise<NoticeRow[]> {
  const leaseEnd = new Date(now.getTime() + LEASE_MS);
  const holdFrom = new Date(now.getTime() - ROUTING_HOLD_MS);
  const claimed = await db.execute<{ id: string }>(sql`
    update ${assignmentNotice} set attempts = attempts + 1, lease_until = ${leaseEnd}, updated_at = ${now}
     where id in (
       select id from ${assignmentNotice}
        where state = 'pending' and (lease_until is null or lease_until <= ${now})
          and not (
            source = 'routing' and created_at > ${holdFrom}
            and exists (
              select 1 from ${aiTurn}
               where ${aiTurn.operatorId} = ${assignmentNotice.operatorId}
                 and ${aiTurn.conversationId} = ${assignmentNotice.conversationId}
                 and ${aiTurn.state} in ('pending', 'deciding')))
        order by created_at, id
        limit ${BATCH}
        for update skip locked)
    returning id`);
  const ids = claimed.rows.map((r) => r.id);
  if (ids.length === 0) return [];
  return db
    .select()
    .from(assignmentNotice)
    .where(inArray(assignmentNotice.id, ids))
    .orderBy(asc(assignmentNotice.createdAt), asc(assignmentNotice.id));
}

type SendResult =
  | { state: 'sent'; target: string }
  | { state: 'skipped' | 'failed'; code: string; target?: string | null }
  | { state: 'retry'; code: string; target?: string | null };

/** One bell, checked again first (rule 9), then sent; the outcome, never thrown for a recipient's reasons. */
async function sendOne(db: Db, deps: AssignmentNoticeDeps, row: NoticeRow): Promise<SendResult> {
  const [seat] = await db
    .select({ releasedAt: assignment.releasedAt })
    .from(assignment)
    .where(and(eq(assignment.operatorId, row.operatorId), eq(assignment.id, row.assignmentId)))
    .limit(1);
  if (!seat || seat.releasedAt !== null) return { state: 'skipped', code: ASSIGNMENT_NOTICE_SKIPS.noLongerAssigned };
  const [chat] = await db
    .select({
      status: conversation.status,
      category: conversation.category,
      channel: channelAccount.channel,
      provider: channelAccount.provider,
      externalId: channelAccount.externalId,
      channelBranchId: channelAccount.branchId,
      parkName: branch.name,
      parkTimezone: branch.timezone,
    })
    .from(conversation)
    .innerJoin(
      channelAccount,
      and(eq(channelAccount.operatorId, conversation.operatorId), eq(channelAccount.id, conversation.channelAccountId)),
    )
    .leftJoin(branch, and(eq(branch.operatorId, conversation.operatorId), eq(branch.id, conversation.branchId)))
    .where(and(eq(conversation.operatorId, row.operatorId), eq(conversation.id, row.conversationId)))
    .limit(1);
  if (!chat) return { state: 'skipped', code: ASSIGNMENT_NOTICE_SKIPS.noLongerAssigned };
  if (chat.status === 'handled') return { state: 'skipped', code: ASSIGNMENT_NOTICE_SKIPS.handled };
  if (!(await canOpenConversation(db, row.operatorId, row.accountId, row.conversationId))) {
    return { state: 'skipped', code: ASSIGNMENT_NOTICE_SKIPS.notVisible };
  }
  const target = (await appUsersOf(db, [row.accountId])).get(row.accountId) ?? null;
  if (!target) return { state: 'skipped', code: ASSIGNMENT_NOTICE_SKIPS.noAppUser, target: null };
  if (!deps.directory.configured || !deps.directory.notify) return { state: 'failed', code: 'OTOAPP_DIRECTORY_NOT_CONFIGURED', target };

  let actorName: string | null = null;
  if (row.byAccountId) {
    const [actor] = await db
      .select({ name: employee.name })
      .from(account)
      .leftJoin(employee, eq(employee.id, account.employeeId))
      .where(and(eq(account.operatorId, row.operatorId), eq(account.id, row.byAccountId)))
      .limit(1);
    actorName = actor?.name ?? null;
  }
  const words = assignmentNoticeWords({
    source: row.source,
    slot: row.slot,
    reason: row.reason,
    promoted: row.promoted,
    category: chat.category,
    channel: chat.channel,
    park: chat.parkName ? { name: chat.parkName, timezone: chat.parkTimezone ?? 'Asia/Bangkok' } : null,
    actorName,
    at: row.createdAt,
    testChat: isTestProvider(chat.provider, chat.externalId, chat.channelBranchId),
  });
  const answer = await deps.directory.notify({
    id: row.id,
    recipientUserId: target,
    title: words.title,
    body: words.body,
    referenceType: 'inbox_conversation',
    referenceId: row.conversationId,
  });
  if (answer.ok) return { state: 'sent', target };
  // Rule 10: the app holds this login (pay only, switched off), or knows no such user.
  if (answer.status === 409 && answer.code === 'OTOAPP_RECIPIENT_NOT_ADDRESSABLE') {
    return { state: 'skipped', code: ASSIGNMENT_NOTICE_SKIPS.recipientHeld, target };
  }
  if (answer.status === 404 && answer.code === 'OTOAPP_RECIPIENT_NOT_FOUND') return { state: 'failed', code: 'RECIPIENT_NOT_FOUND', target };
  return answer.retryable ? { state: 'retry', code: answer.code, target } : { state: 'failed', code: answer.code, target };
}

/** One word for the row: the app's own code, cut to the CHECK's shape. */
const codeWord = (code: string) => {
  const word = code.toUpperCase().replace(/[^A-Z0-9_]+/g, '_').replace(/^[^A-Z]+/, '');
  return (word || 'FAILED').slice(0, 48);
};

export interface AssignmentDeliverySummary extends Record<string, number> {
  claimed: number;
  sent: number;
  skipped: number;
  failed: number;
  retrying: number;
}

/**
 * Sends every bell that is due and records each outcome. Never throws for a
 * recipient's or the app's reasons: the row says what happened. Counts only.
 */
export async function deliverAssignmentNotices(db: Db, deps: AssignmentNoticeDeps, now: Date): Promise<AssignmentDeliverySummary> {
  const summary: AssignmentDeliverySummary = { claimed: 0, sent: 0, skipped: 0, failed: 0, retrying: 0 };
  const rows = await claimDue(db, now);
  summary.claimed = rows.length;
  for (const row of rows) {
    let result: SendResult;
    try {
      result = await sendOne(db, deps, row);
    } catch {
      result = { state: 'retry', code: 'SEND_FAILED' };
    }
    const at = new Date();
    const target = result.target === undefined ? row.target : result.target;
    if (result.state === 'sent') {
      summary.sent += 1;
      await db
        .update(assignmentNotice)
        .set({ state: 'sent', sentAt: at, errorCode: null, target, leaseUntil: null, updatedAt: at })
        .where(and(eq(assignmentNotice.id, row.id), eq(assignmentNotice.state, 'pending')));
      continue;
    }
    const giveUp = result.state !== 'retry' || row.attempts >= ASSIGNMENT_NOTICE_MAX_ATTEMPTS;
    const state = result.state === 'skipped' ? 'skipped' : giveUp ? 'failed' : 'pending';
    if (state === 'skipped') summary.skipped += 1;
    else if (state === 'failed') summary.failed += 1;
    else summary.retrying += 1;
    await db
      .update(assignmentNotice)
      .set({
        state,
        errorCode: codeWord(result.code),
        // A bell still to send keeps a target (the CHECK); a retry keeps the one it had.
        target: state === 'pending' ? (target ?? row.target) : target,
        // A retry waits for its lease; anything settled lets it go.
        ...(state === 'pending' ? {} : { leaseUntil: null }),
        updatedAt: at,
      })
      .where(and(eq(assignmentNotice.id, row.id), eq(assignmentNotice.state, 'pending')));
    if (state === 'failed') {
      deps.log?.warn({ noticeId: row.id, code: codeWord(result.code) }, 'an inbox assignment bell could not be sent');
    }
  }
  return summary;
}
