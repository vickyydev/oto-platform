import { z } from 'zod';
import { ImpersonationBannerSchema } from './impersonation';
import { InboxOpenQuestionSchema } from './inbox-open-question';

/**
 * THE UNIFIED INBOX'S RULES AND READ SHAPES (S2-19 I2b, SCRUM-581).
 *
 * Plan: docs/progress/plans/inbox-build/PLAN.md §3.1 (the shared rules), §3.2
 * (visibility), §3.3 (the read routes). Feature: docs/features/inbox.md
 * "Status, tabs and visibility" and "Conversation record, filters, dashboard".
 *
 * The rules are ported from the park's prototype,
 * `imports/oto-asset-manager/artifacts/oto-org-chart/src/WhatsAppDemo.tsx`,
 * and kept PURE so the api's lists and counts and the shell's tabs are the
 * same code, tested once. The api states each rule a second time as SQL (a
 * list is paged in the database); `apps/api/test/inbox-read.test.ts` pins the
 * two to each other over the demo conversations.
 *
 * THE OWNER-NOTE (plan "What reading the repo changed", "Open matters" 3).
 * The IT Brief says three tabs, the same for everyone, and that Team Inbox is
 * "everything Active for my team that isn't already mine". The prototype's
 * CODE differs on both counts: it hides My Inbox for the owner and both
 * reception views (`tabsForRole`, :705-710), and its Team tab includes the
 * viewer's own conversations (`inTab`, :716-717). Under the standing ruling
 * that prototype code is ported as is, these rules are the CODE's. The
 * difference is with the owner as a note on SCRUM-220; it does not block.
 */

// --- Vocabulary ----------------------------------------------------------------

/**
 * The categories (the same list as `@oto/db` INBOX_CATEGORIES, pinned by a
 * test): the IT Brief's three, and `gm` — the playbook's general-manager queue
 * (SCRUM-220, `0094_inbox_playbook`): complaints, influencers, jobs,
 * photography, refunds.
 */
export const INBOX_CATEGORY_KEYS = ['birthdays', 'general', 'marketing', 'gm'] as const;
export type InboxCategoryKey = (typeof INBOX_CATEGORY_KEYS)[number];

/** IT Brief: Active and Handled only. The prototype stores Active as "new" (:63, :181). */
export const INBOX_STATUS_KEYS = ['active', 'handled'] as const;
export type InboxStatusKey = (typeof INBOX_STATUS_KEYS)[number];

/** A team's kind (`@oto/db` INBOX_TEAM_KEYS). `gm` is the playbook's GM team, operator-wide (SCRUM-220). */
export const INBOX_TEAM_KINDS = ['birthdays', 'reception', 'marketing', 'gm'] as const;
export type InboxTeamKind = (typeof INBOX_TEAM_KINDS)[number];

/** Every channel a contact can be on (`@oto/db` INBOX_CHANNELS). */
export const INBOX_CHANNEL_KEYS = ['whatsapp', 'instagram', 'facebook', 'line', 'telegram', 'webform'] as const;
export type InboxChannelKey = (typeof INBOX_CHANNEL_KEYS)[number];

/** The tabs, in the prototype's order (`TAB_DEFS`, :699-703). */
export const INBOX_TABS = ['mine', 'team', 'handled'] as const;
export type InboxTab = (typeof INBOX_TABS)[number];

export const INBOX_TAB_LABELS: Record<InboxTab, string> = {
  mine: 'My Inbox',
  team: 'Team Inbox',
  handled: 'Handled',
};

/**
 * The views the prototype switches between (`Role`, :52-57), with its two
 * reception views folded into one: on the platform a reception desk is a
 * team per branch, and both of the prototype's reception views get the same
 * tabs. `staff` is the platform's name for the manual-only people (the
 * entertainment coordinator; `Staff.manualOnly`, :74) — the prototype gives
 * them no view of their own, so `tabsForRole` treats them as its default arm
 * does every non-owner, non-reception view. `gm` is a person in the
 * playbook's GM team (SCRUM-220): no prototype view either, so the default
 * arm too.
 */
export const INBOX_VIEW_ROLES = ['owner', 'events', 'reception', 'marketing', 'staff', 'gm'] as const;
export type InboxViewRole = (typeof INBOX_VIEW_ROLES)[number];

/**
 * The day the dashboard's "today" and the sampled read audit count in (plan
 * §3.6, "per Bangkok day"). The Inbox is operator-wide, not a branch's, so it
 * takes the parks' zone rather than one branch's row.
 */
export const INBOX_DAY_TIMEZONE = 'Asia/Bangkok';

/** At most this many conversations, or messages, in one page. */
export const INBOX_PAGE_DEFAULT = 50;
export const INBOX_PAGE_MAX = 100;

// --- The person's unread count (SCRUM-1089) -------------------------------------------

/**
 * SCRUM-1089 — ONE COUNT FOR THE TILL'S MESSAGES BADGE, THE LAUNCHER'S INBOX
 * TILE AND THE INBOX TAB'S TITLE: the conversations the person can see,
 * still active, able to take a reply, with a guest line after their own read
 * marker (`GET /inbox/attention`; the Team tab with Unread and "Hide till
 * notices" on). Counted up to the cap; each surface shows "99+" from there
 * and nothing at nought. The cadence below is shared, so the three apps
 * cannot drift apart (plan `inbox-access/NOTIFY_PLAN.md` §3.2-§3.3).
 */
export const INBOX_ATTENTION_CAP = 100;
/** A count read at most this often by a timer (the till, the launcher, a hidden Inbox tab). */
export const INBOX_ATTENTION_POLL_MS = 60_000;
/** The Inbox list's own refresh, which carries the count while its tab is in view. */
export const INBOX_ATTENTION_MIN_MS = 30_000;
/** A re-read after the person's own click waits this long after the last click. */
export const INBOX_ATTENTION_SETTLE_MS = 3_000;
/** ...and is dropped when the last read was this recent. */
export const INBOX_ATTENTION_GAP_MS = 5_000;
/** Coming back to the front reads at once, at most this often. */
export const INBOX_ATTENTION_FRONT_MS = 15_000;
/** A read that fails doubles the wait, up to this. */
export const INBOX_ATTENTION_BACKOFF_MAX_MS = 5 * 60_000;

/** The wait before the next timed read after `failures` failed reads in a row (0: the plain cadence). */
export function inboxAttentionDelay(failures: number): number {
  const steps = Math.max(0, Math.min(failures, 16));
  return Math.min(INBOX_ATTENTION_POLL_MS * 2 ** steps, INBOX_ATTENTION_BACKOFF_MAX_MS);
}

/** The badge's words: nothing at nought, the number, or "99+" from the cap. */
export function inboxBadgeLabel(n: number): string | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  return n >= INBOX_ATTENTION_CAP ? '99+' : String(Math.floor(n));
}

/** A page title carrying the count: `(3) OTO Inbox`, `(99+) OTO Inbox`, or the plain name at nought. */
export function inboxTitle(base: string, n: number): string {
  const label = inboxBadgeLabel(n);
  return label === null ? base : `(${label}) ${base}`;
}

// --- The rules (ported) ---------------------------------------------------------

/**
 * `tabsForRole` (:705-710), as coded: the owner and reception see Team and
 * Handled; every other view sees all three. NOT the IT Brief's "same shape
 * for everyone" — see the owner-note at the top of this file.
 */
export function tabsForRole(role: InboxViewRole): InboxTab[] {
  if (role === 'owner') return ['team', 'handled'];
  if (role === 'reception') return ['team', 'handled'];
  return ['mine', 'team', 'handled'];
}

/**
 * A platform viewer can stand in more than one of the prototype's views at
 * once (a person in Birthdays & Events who also covers a reception desk).
 * Their tabs are the union, in the prototype's order. Operator-wide reading
 * is the owner's view and wins outright: the prototype's owner is exactly
 * "sees everything" (`inScope`, :663).
 */
export function tabsForRoles(roles: readonly InboxViewRole[]): InboxTab[] {
  if (roles.includes('owner')) return tabsForRole('owner');
  const held = new Set(roles.flatMap((r) => tabsForRole(r)));
  return INBOX_TABS.filter((t) => held.has(t));
}

/** What tab membership reads off a conversation the viewer can already see. */
export interface InboxTabFacts {
  status: InboxStatusKey;
  /** The viewer holds an active primary or support slot on it (`isAssigned`, :658-660). */
  assignedToViewer: boolean;
}

/**
 * `inTab` (:712-721), as coded. Applied AFTER visibility (the prototype
 * filters `inScope` first, :1063-1064), so "team" is every active
 * conversation the viewer can see — their own included, which is the code's
 * behaviour and not the Brief's (the owner-note above).
 */
export function inTab(c: InboxTabFacts, tab: InboxTab): boolean {
  switch (tab) {
    case 'mine':
      return c.assignedToViewer && c.status !== 'handled';
    case 'team':
      return c.status !== 'handled';
    case 'handled':
      return c.status === 'handled';
  }
}

/** The columns `isUnanswered` reads (plan §3.1). */
export interface InboxUnansweredFacts {
  status: InboxStatusKey;
  lastCustomerMessageAt: Date | string | null;
  /** A STAFF message only: AI lines do not count as an answer (:651). */
  lastStaffMessageAt: Date | string | null;
  /** The router's hand-off — the prototype's "Routed to …" pill (:653). */
  lastRoutedAt: Date | string | null;
}

const instant = (v: Date | string | null): number | null => (v === null ? null : new Date(v).getTime());

/**
 * `isUnanswered` (:644-656), restated over the conversation's columns.
 *
 * The prototype walks the thread back from the end: a staff reply first means
 * answered; a customer message, or a "Routed to" hand-off, first means a
 * person still owes an answer; reaching the start means answered. Over the
 * columns that is: active, and a customer message or a routing later than the
 * last staff message (or with no staff message at all). A thread with neither
 * a customer message nor a routing is answered, as the walk that finds
 * nothing returns false. AI messages are not staff messages, so they never
 * answer anything.
 */
export function isUnanswered(c: InboxUnansweredFacts): boolean {
  if (c.status === 'handled') return false;
  const staff = instant(c.lastStaffMessageAt);
  const customer = instant(c.lastCustomerMessageAt);
  const routed = instant(c.lastRoutedAt);
  const after = (t: number | null) => t !== null && (staff === null || t > staff);
  return after(customer) || after(routed);
}

/**
 * Where a conversation sits, as a move destination: `teamDestOf` (:965-969).
 *
 * The prototype has two parks and one rule — a general conversation goes to
 * Chalong's reception if its branch is Chalong, and to Central's otherwise
 * (including "all"). On the platform a park is a branch id, so "otherwise" is
 * the operator's FIRST reception branch (`defaultReceptionBranchId`, the
 * teams' sort order), which is Central for OTO. A `gm` conversation goes to
 * the operator's one GM team, whatever its branch (SCRUM-220).
 */
export type InboxTeamDest =
  | { kind: 'birthdays' }
  | { kind: 'marketing' }
  | { kind: 'gm' }
  | { kind: 'reception'; branchId: string | null };

export function teamDestOf(
  c: { category: InboxCategoryKey; branchId: string | null },
  defaultReceptionBranchId: string | null,
): InboxTeamDest {
  if (c.category === 'birthdays') return { kind: 'birthdays' };
  if (c.category === 'marketing') return { kind: 'marketing' };
  if (c.category === 'gm') return { kind: 'gm' };
  return { kind: 'reception', branchId: c.branchId ?? defaultReceptionBranchId };
}

/** The viewer, as visibility needs them (plan §3.2). */
export interface InboxViewerScope {
  accountId: string;
  /** (a) `inbox:conversation:read` at operator scope. */
  operatorWide: boolean;
  /** (b) the branches they hold it at. */
  branchIds: readonly string[];
  /** (c) the team departments they hold it at — "in the team". */
  departmentIds: readonly string[];
}

/** A conversation, as visibility needs it. */
export interface InboxVisibilityFacts {
  branchId: string | null;
  /** The department of the conversation's team (`inbox.team.department_id`). */
  teamDepartmentId: string | null;
  /** The accounts holding an active slot on it. */
  assignedAccountIds: readonly string[];
}

/**
 * The scope rule (`inScope`, :662-674), on the platform's grants (plan §3.2):
 * (a) operator-wide reading is the owner's "everything"; (b) a branch grant
 * sees that branch's conversations; (c) a team member — a department-scoped
 * grant on the team's department — sees the team's; (d) anyone sees a
 * conversation they hold a slot on, which is all the GM's and the
 * coordinator's view is when they are in no team (the prototype's
 * `isAssigned` arm).
 */
export function isVisibleTo(c: InboxVisibilityFacts, viewer: InboxViewerScope): boolean {
  if (viewer.operatorWide) return true;
  if (c.branchId !== null && viewer.branchIds.includes(c.branchId)) return true;
  if (c.teamDepartmentId !== null && viewer.departmentIds.includes(c.teamDepartmentId)) return true;
  return c.assignedAccountIds.includes(viewer.accountId);
}

/**
 * Held in the General inbox (SCRUM-789): a `general` conversation that was
 * routed and seated on no team — a general question the assistant is
 * answering. Its park may be known (prices differ by park); that seats it
 * nowhere. It is seated at its park when it becomes the local team's work.
 */
export function isHeldInGeneral(c: { category: string; teamId: string | null; lastRoutedAt: Date | string | null }): boolean {
  return c.category === 'general' && c.teamId === null && c.lastRoutedAt !== null;
}

/**
 * The branch filter (:1066): a conversation matches its own branch, and one
 * with no branch (operator-wide — the prototype's "all") matches every branch.
 * SCRUM-789: a park's inbox holds only what its local team must handle, so a
 * conversation held in the General inbox (`held`) matches no branch.
 */
export function matchesBranchFilter(
  c: { branchId: string | null; held?: boolean },
  branchId: string | null | undefined,
): boolean {
  if (!branchId) return true;
  if (c.held) return false;
  return c.branchId === null || c.branchId === branchId;
}

/** The search (:1079-1085): customer, intent and last message, case-insensitive. */
export function matchesSearch(
  c: { contactName: string | null; intent: string | null; preview: string | null },
  q: string | null | undefined,
): boolean {
  const needle = (q ?? '').trim().toLowerCase();
  if (needle === '') return true;
  return `${c.contactName ?? ''} ${c.intent ?? ''} ${c.preview ?? ''}`.toLowerCase().includes(needle);
}

// --- The read routes' shapes (plan §3.3) -----------------------------------------

const Iso = z.string();
const Uuid = z.string().uuid();
const TrueFalse = z.enum(['true', 'false']);

export const InboxTabSchema = z.enum(INBOX_TABS);
export const InboxCategorySchema = z.enum(INBOX_CATEGORY_KEYS);
export const InboxStatusSchema = z.enum(INBOX_STATUS_KEYS);
export const InboxChannelSchema = z.enum(INBOX_CHANNEL_KEYS);
export const InboxViewRoleSchema = z.enum(INBOX_VIEW_ROLES);

/** `GET /inbox/conversations` query. */
export const InboxConversationListQuerySchema = z.object({
  tab: InboxTabSchema.optional(),
  category: InboxCategorySchema.optional(),
  /**
   * The branch filter: that branch's conversations and the operator-wide ones
   * (:1066) — a park's inbox. SCRUM-789: never one held in the General inbox.
   */
  branchId: Uuid.optional(),
  /**
   * SCRUM-789: `general` is the General inbox — only the general
   * conversations held out of the park inboxes (routed, on no team: a
   * general question the assistant is answering). Visibility is unchanged.
   */
  inbox: z.enum(['general']).optional(),
  status: InboxStatusSchema.optional(),
  language: z.string().min(1).max(16).optional(),
  /** Search across customer, intent and last message. */
  q: z.string().max(200).optional(),
  /**
   * The number a conversation came in on (SCRUM-220 playbook, the named
   * inboxes): only that channel account's conversations. Visibility is
   * unchanged.
   */
  channelAccountId: Uuid.optional(),
  /** Only the conversations a person still owes an answer (`isUnanswered`). */
  unanswered: TrueFalse.optional(),
  /**
   * SCRUM-1016: only the conversations that can take a reply — the till's
   * check-in notice threads (a number that cannot carry a reply) are left
   * out. Applied in the database, so the paging, `tabCounts`, `topicCounts`
   * and `readyToBook` leave them out too. Visibility is unchanged.
   */
  replyable: TrueFalse.optional(),
  /**
   * SCRUM-1016: only the conversations with a customer message after the
   * caller's own read marker — the row's `unread` count above nought, by
   * the same rule. Per caller; visibility is unchanged.
   */
  unread: TrueFalse.optional(),
  /**
   * SCRUM-648: only the conversations whose contact has this phone, in any
   * format (normalised as every phone is). Visibility is unchanged; an
   * unreadable number matches nothing rather than reading as no filter.
   */
  phone: z.string().trim().min(1).max(40).optional(),
  /** The archive's date range, on `handled_at`, inclusive (ISO instants). */
  handledFrom: z.string().datetime({ offset: true }).optional(),
  handledTo: z.string().datetime({ offset: true }).optional(),
  /** The archive's "resolved by AI or human" (:1071-1078), on `handled_by_kind`. */
  resolvedBy: z.enum(['ai', 'human']).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(INBOX_PAGE_MAX).default(INBOX_PAGE_DEFAULT),
});
export type InboxConversationListQuery = z.infer<typeof InboxConversationListQuerySchema>;

export const InboxAssigneeSchema = z.object({
  assignmentId: Uuid,
  slot: z.enum(['primary', 'support']),
  /** 0 = primary; 1 and 2 = the two support places. */
  slotIndex: z.number().int().min(0).max(2),
  assigneeKind: z.enum(['account', 'team', 'ai']),
  accountId: Uuid.nullable(),
  teamId: Uuid.nullable(),
  /** The person's name, or the team's ("Reception · Central"); null for the AI. */
  name: z.string().nullable(),
  reason: z.enum(['auto', 'manual', 'divert', 'move', 'reopen']),
  assignedAt: Iso,
});
export type InboxAssignee = z.infer<typeof InboxAssigneeSchema>;

export const InboxContactSchema = z.object({
  id: Uuid,
  channel: InboxChannelSchema,
  handle: z.string(),
  displayName: z.string().nullable(),
  phone: z.string().nullable(),
  language: z.string().nullable(),
  erased: z.boolean(),
});

export const INBOX_NEXT_ACTIONS = ['staff_reply_needed', 'ai_replying', 'ai_previewing', 'ai_sent', 'waiting_customer', 'shadow_preview', 'handled', 'staff_action_needed'] as const;
export type InboxNextAction = (typeof INBOX_NEXT_ACTIONS)[number];

/**
 * SCRUM-996: where a pre-booking birthday deposit stands, as the list says it
 * on the row. `paid` and `paid_date_passed` are the paid deposit of the one
 * rule that decides it (`inbox/prebooking.ts`); `needs_checking` is money that
 * arrived and does not count (part-paid, wrong amount, paid after the link ran
 * out). Never an amount: the amount stays with the people who may book.
 */
export const INBOX_DEPOSIT_SIGNALS = ['paid', 'paid_date_passed', 'needs_checking'] as const;
export type InboxDepositSignal = (typeof INBOX_DEPOSIT_SIGNALS)[number];

/** SCRUM-992: delivery truth is separate from both a person's unread count and AI eligibility. */
export function inboxNextAction(facts: {
  status: InboxStatusKey;
  aiMode: 'off' | 'shadow' | 'live';
  pendingAi: boolean;
  aiHeld: boolean;
  /** Latest outbound after the latest customer message or routing; never its body. */
  outbound: { authorKind: string; providerStatus: string | null } | null;
  /** SCRUM-996: the row's deposit signal; a deposit to book or to check waits on a person. */
  deposit?: InboxDepositSignal | null;
}): InboxNextAction {
  if (facts.status === 'handled') return 'handled';
  const action = deliveryAction(facts);
  // The family's "deposit received" line is a sent assistant line: by delivery
  // alone it would read "waiting for customer" exactly when staff must act.
  return facts.deposit && action !== 'staff_reply_needed' ? 'staff_action_needed' : action;
}

function deliveryAction(facts: Parameters<typeof inboxNextAction>[0]): InboxNextAction {
  const message = facts.outbound;
  const sent = ['sent', 'delivered', 'read'].includes(message?.providerStatus ?? '');
  // A person's newer action outranks a turn that has not yet been cancelled.
  if (message?.authorKind === 'staff') return sent ? 'waiting_customer' : 'staff_reply_needed';
  if (facts.pendingAi && !facts.aiHeld && facts.aiMode === 'live') return 'ai_replying';
  if (facts.pendingAi && !facts.aiHeld && facts.aiMode === 'shadow') return 'ai_previewing';
  if (!message) return 'staff_reply_needed';
  if (message.authorKind === 'ai' && message.providerStatus === 'shadow') return 'shadow_preview';
  if (message.authorKind === 'ai' && message.providerStatus === 'queued') return facts.aiHeld ? 'staff_reply_needed' : 'ai_replying';
  if (!sent) return 'staff_reply_needed';
  return message.authorKind === 'ai' ? 'ai_sent' : 'waiting_customer';
}

export const InboxConversationRowSchema = z.object({
  id: Uuid,
  channel: InboxChannelSchema,
  channelAccountId: Uuid,
  /**
   * The number's display name — "Reception · Central Floresta", "Counter
   * WhatsApp" — as `inbox.channel_account.display_name` holds it (SCRUM-220
   * playbook: every conversation labelled with its source). Null only when
   * the row cannot be read.
   */
  channelAccountName: z.string().nullable(),
  /** False on a check-in notice thread (the console sender): it cannot carry a reply. */
  canReply: z.boolean(),
  contact: InboxContactSchema,
  category: InboxCategorySchema,
  intent: z.string().nullable(),
  language: z.string().nullable(),
  branchId: Uuid.nullable(),
  teamId: Uuid.nullable(),
  status: InboxStatusSchema,
  handledAt: Iso.nullable(),
  handledByKind: z.enum(['account', 'ai']).nullable(),
  lastMessageAt: Iso.nullable(),
  lastMessagePreview: z.string().nullable(),
  unanswered: z.boolean(),
  /** The next action, confirmed from current delivery/turn facts; independent of unread. */
  nextAction: z.enum(INBOX_NEXT_ACTIONS).optional(),
  /**
   * SCRUM-996: the pre-booking deposit's signal for whoever sees the row —
   * paid and waiting for Book Date, paid for a date that has passed, or money
   * that needs checking; null when there is none. The words only: no amount,
   * no time, no payment detail. Optional: an api from before it sends none.
   */
  depositSignal: z.enum(INBOX_DEPOSIT_SIGNALS).nullable().optional(),
  /** Customer messages after the viewer's last read one (`participant`). */
  unread: z.number().int().min(0),
  /** The viewer holds a slot on it — My Inbox. */
  mine: z.boolean(),
  assignments: z.array(InboxAssigneeSchema),
  createdAt: Iso,
});
export type InboxConversationRow = z.infer<typeof InboxConversationRowSchema>;

export const InboxTabCountsSchema = z.object({
  mine: z.number().int().min(0).optional(),
  team: z.number().int().min(0).optional(),
  handled: z.number().int().min(0).optional(),
});

/**
 * SCRUM-1016: how many conversations each topic holds for this list — the
 * tab and every filter except the topic itself, within what the caller can
 * see — so the desktop's views column can say what a topic would show.
 * `heldInGeneral` counts the general questions held out of the park inboxes
 * (SCRUM-789, `inbox=general`), which are also counted under `general`.
 */
export const InboxTopicCountsSchema = z.object({
  birthdays: z.number().int().min(0),
  general: z.number().int().min(0),
  marketing: z.number().int().min(0),
  gm: z.number().int().min(0),
  heldInGeneral: z.number().int().min(0),
});
export type InboxTopicCounts = z.infer<typeof InboxTopicCountsSchema>;

export const InboxVisibilityLimitsSchema = z.object({
  categories: z.array(InboxCategorySchema).nullable(),
  channelAccountIds: z.array(Uuid).nullable(),
  version: z.number().int().min(0),
});

/**
 * SCRUM-1089: `GET /inbox/attention` — how many conversations wait for the
 * caller (see `INBOX_ATTENTION_CAP`): 0 to 100, never more.
 */
export const InboxAttentionSchema = z.object({
  unread: z.number().int().min(0).max(INBOX_ATTENTION_CAP),
});
export type InboxAttention = z.infer<typeof InboxAttentionSchema>;

export const InboxConversationListSchema = z.object({
  conversations: z.array(InboxConversationRowSchema),
  access: InboxVisibilityLimitsSchema.optional(),
  /** Pass back as `cursor` for the next page; null on the last one. */
  nextCursor: z.string().nullable(),
  /**
   * SCRUM-996: the "Ready to book" group pinned above the list — this tab's
   * conversations (with the same filters) whose deposit is paid and not yet
   * booked, newest activity first. Sent with the first page only; the same
   * rows may also come in `conversations`, where they keep their place.
   */
  readyToBook: z.array(InboxConversationRowSchema).optional(),
  /**
   * The viewer's tabs, counted over everything they can see, before filters
   * (:1088-1097) — except `replyable`: while the till's notices are left out
   * of the list they are left out of these counts too (SCRUM-1016).
   */
  tabCounts: InboxTabCountsSchema,
  /** SCRUM-1016: the topics' counts for this list; sent with the first page only. */
  topicCounts: InboxTopicCountsSchema.optional(),
  /**
   * SCRUM-1089: the caller's own unread count, exactly as `GET /inbox/attention`
   * answers it, whatever this list's tab and filters; sent with the first
   * page only, so an Inbox tab in view needs no second call for its title.
   */
  attention: InboxAttentionSchema.optional(),
});
export type InboxConversationList = z.infer<typeof InboxConversationListSchema>;

/**
 * The assistant's standing on a thread (SCRUM-590 test night, W4b), computed
 * by the api from the number's mode and the thread's holds; the inbox shell
 * shows these exact words. Order of precedence: `off`, then a hold a person
 * can clear with Resume (`paused`, `person_replied`, `left_for_team`), then
 * `shadow`, then `ready`.
 */
export const INBOX_AI_STATES = ['off', 'shadow', 'ready', 'paused', 'left_for_team', 'person_replied'] as const;
export type InboxAiState = (typeof INBOX_AI_STATES)[number];

export const InboxEventSchema = z.object({
  id: Uuid,
  kind: z.string(),
  actorKind: z.enum(['customer', 'account', 'ai', 'system']),
  actorAccountId: Uuid.nullable(),
  actorName: z.string().nullable(),
  /** Ids, slots, statuses, the team, the branch — never a message body. */
  payload: z.record(z.string(), z.unknown()),
  createdAt: Iso,
});

/** A conversation's event in the Events module, as the inbox shows it ("Event: <date> at <branch>"). */
export const InboxConversationEventSchema = z.object({
  /** The event's id in the Events module (`conversation.event_order_ref`). */
  id: Uuid,
  title: z.string(),
  date: z.string(),
  startTime: z.string(),
  branchId: Uuid,
  branchName: z.string().nullable(),
  /** The event's status in the Events module (`tentative` until a person confirms it there). */
  status: z.string(),
  statusName: z.string(),
  /**
   * The event was archived in the Events module (a customer who dropped out).
   * False when the inbox cannot read the app's view.
   */
  archived: z.boolean(),
  /**
   * SCRUM-820: the party is no longer in the Events module — deleted there, or
   * archived. The thread says "Party removed in the Events module", Create BEO
   * opens nothing (`EVENT_REMOVED`) and Book Date is offered again. True only
   * on a definite answer from the Events module; false when the inbox cannot
   * read it. Optional: an api from before SCRUM-820 sends none.
   */
  removed: z.boolean().optional(),
  kids: z.number().int().nullable(),
  adults: z.number().int().nullable(),
  bookedAt: Iso,
  bookedByAccountId: Uuid.nullable(),
  /** Where the OTO App opens this event's BEO form: the target for the suite hand-off. */
  beoPath: z.string(),
  /**
   * SCRUM-825: the party's newest deposit request, as the platform holds it —
   * `requested` while the family can pay the link, then `paid`, `expired` or
   * `cancelled`; `overdue` is a `requested` one the thread was handed to a
   * person for. The chip says it beside the date. Null when none was asked.
   * Optional: an api from before SCRUM-825 sends none.
   */
  deposit: z
    .object({
      requestId: Uuid,
      state: z.enum(['requested', 'paid', 'expired', 'cancelled']),
      amountSatang: z.number().int(),
      simulator: z.boolean().optional(),
      overdue: z.boolean(),
    })
    .nullable()
    .optional(),
});
export type InboxConversationEvent = z.infer<typeof InboxConversationEventSchema>;

/**
 * The OTO App path that opens an event's BEO form (its Events page reads
 * `?beo=`). With `aiFill` (SCRUM-660, the inbox's Create BEO) it also asks the
 * form to run its AI Fill on the conversation's confirmation message
 * (`&fill=inbox`); the message is fetched by the app, never carried here.
 */
export const beoPathOf = (eventId: string, opts: { aiFill?: boolean } = {}): string =>
  `/studio/events/kanban?beo=${eventId}${opts.aiFill ? '&fill=inbox' : ''}`;

/**
 * SCRUM-823 — why a hand-over's notices told nobody: no contact named for the
 * park, the phone ping only written to the log (the WhatsApp or Telegram
 * sender is not live yet), or the sending failed.
 */
export const InboxHandoverNoticeMissSchema = z.enum(['no_contact', 'ping_logged_only', 'failed']);
export type InboxHandoverNoticeMiss = z.infer<typeof InboxHandoverNoticeMissSchema>;

/** SCRUM-823 — one assistant hand-over's notices, as the thread's pill reads them. */
export const InboxHandoverNoticeSchema = z.object({
  /** The assistant turn that handed the thread over (the `ai_handover` pill's `turnId`). */
  turnId: Uuid,
  destination: InboxCategorySchema,
  /** When the birthday manager on duty was first told by a notice that reached a person; null when none did. */
  notifiedAt: Iso.nullable(),
  /** Every notice to the manager ended without reaching a person; `notNotifiedWhy` says why. */
  notNotified: z.boolean(),
  notNotifiedWhy: InboxHandoverNoticeMissSchema.nullable(),
  /** When the GM was told, by an escalation that reached a person, because nobody had picked the thread up within fifteen minutes. */
  escalatedAt: Iso.nullable(),
  /** The hand-over was escalated and the GM was not reached; `gmNotNotifiedWhy` says why. */
  gmNotNotified: z.boolean(),
  gmNotNotifiedWhy: InboxHandoverNoticeMissSchema.nullable(),
  /** When a person first acted on the thread after the hand-over, as the sweep saw it. */
  pickedUpAt: Iso.nullable(),
});
export type InboxHandoverNotice = z.infer<typeof InboxHandoverNoticeSchema>;

export const InboxConversationDetailSchema = InboxConversationRowSchema.extend({
  teamName: z.string().nullable(),
  firstResponseAt: Iso.nullable(),
  reopenedAt: Iso.nullable(),
  /** The linked member's name and child count — no allergy text; the POS owns that. */
  member: z.object({ id: Uuid, name: z.string(), childCount: z.number().int().min(0) }).nullable(),
  /** The timeline's grey pills, oldest first. */
  events: z.array(InboxEventSchema),
  /**
   * Who "Divert" would make primary (I3b, SCRUM-588): the routing rule's fixed
   * pair at this conversation, read exactly as `POST …/divert` reads it — so
   * the shell shows Divert only when the press would work. Null when the rule
   * has no backup (reception) or the backup is not an active account: the
   * press would answer `DIVERT_NO_BACKUP`.
   */
  divertTo: z.object({ accountId: Uuid, name: z.string().nullable() }).nullable(),
  /** The thread's number's assistant switch (SCRUM-590): `off`, `shadow` or `live`. */
  aiMode: z.enum(['off', 'shadow', 'live']),
  /**
   * The assistant's standing on this thread (SCRUM-590 test night, W4b), in
   * the words the chip shows: the number's switch is off; it is in shadow
   * (it decides, nobody gets a line); it is `ready` for the next customer
   * message; or a person's act holds it — `paused` (the chip's Pause),
   * `person_replied` (a reply or any action of a person this episode),
   * `left_for_team` (its own hand-over). Resume clears every hold.
   */
  aiState: z.enum(INBOX_AI_STATES),
  /** A person paused the assistant on this thread (`POST …/ai-pause`); `…/ai-resume` clears it. */
  aiPaused: z.boolean(),
  aiPausedAt: Iso.nullable(),
  aiPausedByAccountId: Uuid.nullable(),
  /**
   * The birthday's event in the Events module (SCRUM-775): what Book Date
   * made, as the Events module now holds it where the inbox can read it, else
   * as it was booked. Null until a date is booked.
   */
  event: InboxConversationEventSchema.nullable(),
  /**
   * SCRUM-823: who each of the assistant's hand-overs on this thread told, one
   * entry per hand-over, oldest first: when the birthday manager on duty was
   * notified (null with nobody to tell, `notNotified`), when the GM was told
   * because nobody picked it up in fifteen minutes, and when a person took it.
   * Empty for a thread with no advice hand-over in Birthdays & Events (the only one that tells a person).
   * Optional: an api from before SCRUM-823 sends none, and the pill then says
   * nothing of it.
   */
  handoverNotices: z.array(InboxHandoverNoticeSchema).optional(),
  /**
   * SCRUM-831: what the assistant asked the customer this thread, oldest
   * first, and what it read each reply as — shown under the line that asked
   * it ("asked: the child's age · answered 8"), so staff see what the
   * assistant believes. Always sent; optional so a reader built before it
   * (and every fixture of the detail) still holds.
   */
  openQuestions: z.array(InboxOpenQuestionSchema).optional(),
});
export type InboxConversationDetail = z.infer<typeof InboxConversationDetailSchema>;

export const InboxMessagesQuerySchema = z.object({
  /** A message id: the page before it (older). Omitted: the newest page. */
  before: Uuid.optional(),
  limit: z.coerce.number().int().min(1).max(INBOX_PAGE_MAX).default(INBOX_PAGE_DEFAULT),
});

/**
 * Where a customer's voice note's transcription stands (SCRUM-824): `pending`
 * while it is being transcribed (the assistant waits for it), `done` when
 * `transcript` holds its words, `failed` when it could not be read (a person
 * takes it), `too_long` when it was over the limits and never sent, `off`
 * when no transcription provider is configured. Null on every message that
 * carries no voice note, and on the voice notes from before SCRUM-824.
 */
export const INBOX_TRANSCRIPT_STATUSES = ['pending', 'done', 'failed', 'too_long', 'off'] as const;
export type InboxTranscriptStatus = (typeof INBOX_TRANSCRIPT_STATUSES)[number];

export const InboxMessageSchema = z.object({
  id: Uuid,
  direction: z.enum(['inbound', 'outbound']),
  authorKind: z.enum(['customer', 'staff', 'ai', 'system']),
  authorAccountId: Uuid.nullable(),
  authorName: z.string().nullable(),
  /** Null once redacted (PDPA erasure). */
  body: z.string().nullable(),
  bodyLanguage: z.string().nullable(),
  translatedBody: z.string().nullable(),
  translatedTo: z.string().nullable(),
  /** File ids; a signed URL comes from the files api after the conversation check. */
  mediaFileIds: z.array(Uuid),
  audioFileId: Uuid.nullable(),
  /** A voice note's words (SCRUM-824); null until it is transcribed, and once redacted. */
  transcript: z.string().nullable(),
  /** Where the voice note's transcription stands (`INBOX_TRANSCRIPT_STATUSES`); null without a voice note. */
  transcriptStatus: z.enum(INBOX_TRANSCRIPT_STATUSES).nullable(),
  /** The language it was heard in, an ISO 639-1 code (`th`, `ru`, `en`); null until it is transcribed. */
  transcriptLanguage: z.string().nullable(),
  templateId: Uuid.nullable(),
  /**
   * The delivery state of an outbound message; null on an inbound one.
   * `withdrawn` (SCRUM-590): an AI line a person overtook before it left —
   * never sent, so the customer never saw it; staff see it as held back.
   * `shadow` (SCRUM-590 test night, W5): what the assistant WOULD have said
   * on a number in shadow mode — kept for staff, never sent; its `ai_shadow`
   * pill names it by `messageId` and carries the turn id.
   */
  providerStatus: z.enum(['queued', 'sent', 'delivered', 'read', 'failed', 'withdrawn', 'shadow']).nullable(),
  source: z.enum(['channel', 'checkin.contact', 'booking.confirmation']),
  sentAt: Iso.nullable(),
  deliveredAt: Iso.nullable(),
  readAt: Iso.nullable(),
  redacted: z.boolean(),
  createdAt: Iso,
});
export type InboxMessage = z.infer<typeof InboxMessageSchema>;

export const InboxMessagePageSchema = z.object({
  /** Oldest first within the page. */
  messages: z.array(InboxMessageSchema),
  /** Pass as `before` for the older page; null when this page reaches the start. */
  olderCursor: Uuid.nullable(),
});

export const InboxMarkReadBodySchema = z.object({
  /** Read up to this message; omitted, up to the newest. */
  messageId: Uuid.optional(),
});

export const InboxMarkReadSchema = z.object({
  conversationId: Uuid,
  lastReadMessageId: Uuid.nullable(),
  lastReadAt: Iso.nullable(),
  /** Whether this read wrote the day's audit row (one per account, conversation and Bangkok day). */
  audited: z.boolean(),
});

/**
 * Whose conversations the dashboard's numbers are over (SCRUM-220 test
 * night, R9): the operator's whole inbox, the viewer's teams and parks, or
 * only the threads the viewer holds. Every number on the card, the average
 * response time included, is over this population — two viewers see two
 * averages, and the card can say whose.
 */
export const INBOX_DASHBOARD_SCOPES = ['mine', 'team', 'all'] as const;
export type InboxDashboardScope = (typeof INBOX_DASHBOARD_SCOPES)[number];

/** Which conversations By category counts: the active ones (the Active card's population), or every status. */
export const INBOX_DASHBOARD_POPULATIONS = ['active', 'all'] as const;

/**
 * `GET /inbox/dashboard` query (SCRUM-1016): `replyable=true` counts only the
 * conversations that can take a reply, as the list does while its "Hide till
 * notices" switch is on, so "Needs reply" never counts a till notice.
 */
export const InboxDashboardQuerySchema = z.object({
  replyable: TrueFalse.optional(),
});
export type InboxDashboardQuery = z.infer<typeof InboxDashboardQuerySchema>;

export const InboxDashboardSchema = z.object({
  /** Whose conversations every number below is over. */
  scope: z.enum(INBOX_DASHBOARD_SCOPES),
  /** Conversations started today (Bangkok day), within what the viewer can see. */
  newToday: z.number().int().min(0),
  /** Active conversations a person still owes an answer. */
  unanswered: z.number().int().min(0),
  handledToday: z.number().int().min(0),
  active: z.number().int().min(0),
  /** Mean of first staff response less the conversation's start, in seconds; null when nothing was answered. Opening hours are ignored (owner Q25). */
  averageFirstResponseSeconds: z.number().min(0).nullable(),
  /**
   * The population By category counts: `active`, the Active card's (SCRUM-220
   * test night, R3). The prototype counted every scoped conversation whatever
   * its status (:1121-1125), which read as 15 under the categories beside an
   * Active of 12.
   */
  population: z.enum(INBOX_DASHBOARD_POPULATIONS),
  /** Active visible conversations by category; the four add up to `active`. */
  byCategory: z.object({
    birthdays: z.number().int(),
    general: z.number().int(),
    marketing: z.number().int(),
    /** The GM queue (SCRUM-220 playbook). */
    gm: z.number().int(),
  }),
  /** The Bangkok day "today" means, `YYYY-MM-DD`. */
  day: z.string(),
  /**
   * The BEO card (SCRUM-775): birthday conversations whose event Book Date
   * made in the Events module this Bangkok week, Monday to Sunday, within what
   * the viewer can see — the prototype's "BEOs created" card (:1377), by the
   * week.
   */
  beosThisWeek: z.number().int().min(0),
  /** The Monday that week starts on, `YYYY-MM-DD`. */
  weekStart: z.string(),
});
export type InboxDashboard = z.infer<typeof InboxDashboardSchema>;

export const InboxTeamSchema = z.object({
  id: Uuid,
  kind: z.enum(INBOX_TEAM_KINDS),
  name: z.string(),
  colour: z.string(),
  branchId: Uuid.nullable(),
  /** The viewer is in it (a department-scoped grant on its department). */
  member: z.boolean(),
});

export const InboxPersonSchema = z.object({
  accountId: Uuid,
  name: z.string().nullable(),
  /** The teams they are in. Empty for a manager or a manual-only person. */
  teamIds: z.array(Uuid),
  /** Reads every conversation of the operator (the owner, the GM). */
  operatorWide: z.boolean(),
});

// --- The WhatsApp test line (SCRUM-908) -----------------------------------------------
//
// A Twilio sandbox number in front of the Unified Inbox for one allowed
// tester (the owner, 12 November 2026: "Create a separate inbox of Tom's
// Number for Testing and show all his messages there. Keep it general however
// give an option to delete the chat so he can try again with a new message
// acting as a new customer").
//
//   POST /inbox/test-lines                        set up the line (find or create)
//   POST /inbox/conversations/{id}/start-over     clear one of its conversations

/** A test line as `GET /inbox/me` lists it. */
export const InboxTestLineSchema = z.object({
  id: Uuid,
  channel: InboxChannelSchema,
  displayName: z.string(),
  branchId: Uuid.nullable(),
  /** The viewer may press Start over on this line's conversations. */
  startOver: z.boolean(),
});
export type InboxTestLine = z.infer<typeof InboxTestLineSchema>;

export const InboxTestLineCreateBodySchema = z.object({
  /** The name the inbox shows for the line; `WhatsApp test line` when left out. */
  displayName: z.string().trim().min(1).max(60).optional(),
  /**
   * The NAME suffix of the line's settings (`INBOX_TWILIO_ACCOUNT_SID_<ref>`
   * and its two siblings): upper-case letters, digits and underscores;
   * `SANDBOX` when left out.
   */
  credentialRef: z.string().regex(/^[A-Z0-9_]{1,64}$/).optional(),
});

export const InboxTestLineCreatedSchema = z.object({
  channelAccountId: Uuid,
  displayName: z.string(),
  /** The WhatsApp number the line receives on (Twilio's sandbox number). */
  externalId: z.string(),
  credentialRef: z.string(),
  /** False when the line already existed: nothing was written. */
  created: z.boolean(),
  /** Its settings' names — names only, never a value. */
  settings: z.object({ accountSid: z.string(), authToken: z.string(), allowedNumbers: z.string() }),
  /**
   * The address to paste into Twilio's Sandbox configuration, both for "When
   * a message comes in" and for "Status callback URL": the public origin
   * (`INBOX_TWILIO_PUBLIC_URL`) plus `webhookPath`; null while no origin is set.
   */
  webhookUrl: z.string().nullable(),
  webhookPath: z.string(),
  /** Whether the line's adapter can be built on this deployment now, and why not. */
  connected: z.boolean(),
  reason: z.string().nullable(),
  /** The assistant on the line (`off` until a person switches it, as on every number). */
  aiMode: z.enum(['off', 'shadow', 'live']),
});
export type InboxTestLineCreated = z.infer<typeof InboxTestLineCreatedSchema>;

/** What a Start over cleared. Ids and counts only. */
export const InboxStartOverSchema = z.object({
  conversationId: Uuid,
  contactId: Uuid,
  channelAccountId: Uuid,
  /** True when the conversation had already been cleared: nothing changed. */
  alreadyCleared: z.boolean(),
  clearedAt: Iso,
  messages: z.number().int(),
  filesDeleted: z.number().int(),
  turnsCancelled: z.number().int(),
  linesWithdrawn: z.number().int(),
  openQuestionAnswers: z.number().int(),
  examplesDeleted: z.number().int(),
  eventsRedacted: z.number().int(),
  webhookPayloadsPurged: z.number().int(),
  /** The contact's remembered facts (its names and language) were reset. */
  contactReset: z.boolean(),
});
export type InboxStartOver = z.infer<typeof InboxStartOverSchema>;

export const InboxMeSchema = z.object({
  accountId: Uuid,
  access: InboxVisibilityLimitsSchema.optional(),
  name: z.string().nullable(),
  /** The prototype views the viewer stands in. */
  roles: z.array(InboxViewRoleSchema),
  /** `tabsForRoles(roles)`: the ported code's tabs. */
  tabs: z.array(InboxTabSchema),
  /** Every team of the operator, the viewer's marked; the move picker's list. */
  teams: z.array(InboxTeamSchema),
  /** Who can hold a slot: the teams' people and the operator-wide readers. */
  people: z.array(InboxPersonSchema),
  /** The reception team of the operator's first park: where `teamDestOf` sends a general conversation with no branch. */
  defaultReceptionBranchId: Uuid.nullable(),
  capabilities: z.object({
    /**
     * The write switch (plan "Write switch"): the write actions are live. On
     * since I2f (reply, templates, sending); a check-in notice thread still
     * cannot carry a reply, which its row's `canReply` says.
     */
    writes: z.boolean(),
    dashboard: z.boolean(),
    assign: z.boolean(),
    move: z.boolean(),
    reopen: z.boolean(),
    /** Holds `inbox:template:manage` somewhere: the template settings page (I3b). */
    templates: z.boolean(),
    /** Holds `inbox:kb:manage` somewhere: the Assistant page's knowledge base and examples queue (SCRUM-590). */
    kb: z.boolean(),
    /** Holds `inbox:ai:manage` somewhere: the per-number assistant switch (SCRUM-590). */
    ai: z.boolean(),
  }),
  /**
   * Dictation (SCRUM-834): whether the composer's microphone is offered —
   * this deployment has a transcription provider on — and the ceiling, in
   * seconds, a clip stops at (`TRANSCRIPTION_MAX_SECONDS`). Absent from an
   * api that predates it: the composer then falls back to its own default.
   */
  dictation: z
    .object({
      available: z.boolean(),
      maxSeconds: z.number().int().positive(),
    })
    .optional(),
  /**
   * The simulator panel (I3b): non-null only when this deployment runs the
   * inbox simulator (`INBOX_SIMULATOR=on`, never production) AND the viewer
   * holds `inbox:channel:manage` somewhere — the two things the
   * `/inbox/simulator/*` routes check. Its simulator channel accounts are the
   * ones a pretend customer can write to; none until the demo is played.
   */
  /**
   * SCRUM-648 — set when this session is a support administrator's audited
   * view-as window: the Inbox shell shows a fixed banner naming both people
   * until it ends. Null on every ordinary session; absent from an api that
   * predates it.
   */
  impersonation: ImpersonationBannerSchema.nullable().optional(),
  simulator: z
    .object({
      channelAccounts: z.array(
        z.object({
          id: Uuid,
          channel: InboxChannelSchema,
          displayName: z.string(),
          branchId: Uuid.nullable(),
        }),
      ),
    })
    .nullable(),
  /**
   * SCRUM-860 — the numbers and accounts a staff-made contact can be put on:
   * every live channel account of the operator that can carry a reply (never
   * the console sender of the check-in notices). Empty for a viewer who
   * holds `inbox:conversation:reply` nowhere, so the shell shows "New
   * contact" only to someone the api would let create one. Absent from an
   * api that predates it.
   */
  contactChannels: z
    .array(
      z.object({
        id: Uuid,
        channel: InboxChannelSchema,
        displayName: z.string(),
        branchId: Uuid.nullable(),
      }),
    )
    .optional(),
  /**
   * SCRUM-908 — the WhatsApp TEST LINES (a Twilio sandbox number with one
   * allowed tester): each is an inbox of its own in the rail. `startOver` is
   * whether this viewer may clear a conversation of the line
   * (`inbox:channel:manage` at the line). Absent from an api that predates it.
   */
  testLines: z.array(InboxTestLineSchema).optional(),
});
export type InboxMe = z.infer<typeof InboxMeSchema>;

export const InboxTemplatesQuerySchema = z.object({
  language: z.string().min(1).max(16).optional(),
});

export const InboxTemplateSchema = z.object({
  id: Uuid,
  key: z.string(),
  language: z.string(),
  channel: InboxChannelSchema.nullable(),
  branchId: Uuid.nullable(),
  body: z.string(),
  attachmentFileIds: z.array(Uuid),
  approvalStatus: z.enum(['not_required', 'pending', 'approved', 'rejected']),
  /** A RU or TH row still carrying the English source. */
  needsTranslation: z.boolean(),
});

export const InboxTemplateListSchema = z.object({ templates: z.array(InboxTemplateSchema) });

// --- PDPA: the erasure (S2-19 I2g, SCRUM-586; plan §3.6) ---------------------------

/** What an erased contact is called everywhere it is read. */
export const INBOX_ERASED_CONTACT_NAME = 'Erased contact';

/**
 * The word the erasure's second confirmation types. The first is the contact
 * id repeated in the body; both must be present, or the api answers
 * `409 ERASURE_UNCONFIRMED` with what WOULD be erased, and erases nothing.
 */
export const INBOX_ERASE_CONFIRM_WORD = 'ERASE';

export const InboxEraseContactBodySchema = z.object({
  /** Confirmation one: the contact id of the path, repeated. */
  confirmContactId: Uuid.optional(),
  /** Confirmation two: the word `ERASE`. */
  confirm: z.string().max(16).optional(),
});

/** Counts and ids only: the erasure answers nothing it has just removed. */
export const InboxErasureCountsSchema = z.object({
  /** The named contact and every other live contact of the operator with the same phone. */
  contactIds: z.array(Uuid),
  conversations: z.number().int(),
  messages: z.number().int(),
  /** Mirrored check-in and booking notices among the messages. */
  noticeMessages: z.number().int(),
  filesDeleted: z.number().int(),
  filesUnlinked: z.number().int(),
  eventsRedacted: z.number().int(),
  webhookPayloadsPurged: z.number().int(),
  /**
   * The assistant's curated examples (SCRUM-590, plan §D.5): the UNAPPROVED
   * ones (proposed or rejected) whose source links point at the subject's
   * threads, deleted. An approved one already points at nothing.
   */
  examplesDeleted: z.number().int(),
});

export const InboxEraseContactSchema = InboxErasureCountsSchema.extend({
  contactId: Uuid,
  /** True when every contact named was already erased: nothing of theirs was left to remove. */
  alreadyErased: z.boolean(),
  erasedAt: Iso,
});
export type InboxEraseContact = z.infer<typeof InboxEraseContactSchema>;
export type InboxErasureCounts = z.infer<typeof InboxErasureCountsSchema>;

// --- Contacts: a contact made by staff, a name set by staff (SCRUM-860) ----------
//
// Until now a contact came to exist only from an incoming message, a till
// notice or the simulator, and its name was the channel's profile name,
// filled once and never changed. The owner (8 and 12 November 2026): "Allow
// users to create contacts and edit contact names from the unified inbox."
//
//   PATCH /inbox/conversations/{id}/contact   the shown name, set or cleared
//   GET   /inbox/conversations/{id}/contact   the contact with its profile name
//   POST  /inbox/contacts                     a new contact and its thread
//
// `displayName` stays THE name every reader looks at — the thread list, the
// header, the search, the simulator, the assistant's bookings — so a name
// staff set reaches all of them without a reader changing. The channel's own
// profile name is kept beside it (`profileName`) and never overwrites it.

/** The longest name staff can set; the channels' own names are shorter. */
export const INBOX_CONTACT_NAME_MAX = 120;
/** The longest phone number or channel handle a staff-made contact can carry. */
export const INBOX_CONTACT_IDENTITY_MAX = 190;

export const InboxContactViewSchema = InboxContactSchema.extend({
  /** The channel's own profile name as last seen; null until the channel said one. */
  profileName: z.string().nullable(),
  /** True when `displayName` is a name staff set; false when it is the channel's. */
  nameSetByStaff: z.boolean(),
  nameSetAt: Iso.nullable(),
});
export type InboxContactView = z.infer<typeof InboxContactViewSchema>;

export const InboxContactNameBodySchema = z.object({
  /**
   * The name to show, or null to clear the staff-set name and show the
   * channel's profile name again. Trimmed; blank counts as null.
   */
  displayName: z.string().max(INBOX_CONTACT_NAME_MAX).nullable(),
});
export type InboxContactNameBody = z.infer<typeof InboxContactNameBodySchema>;

export const InboxContactCreateBodySchema = z.object({
  /** One of `GET /inbox/me`'s `contactChannels`: the number or account the contact is on. */
  channelAccountId: Uuid,
  displayName: z.string().trim().min(1).max(INBOX_CONTACT_NAME_MAX),
  /**
   * On WhatsApp the phone number, in any shape the phone helper reads
   * (`081 234 5678`, `+66…`); on every other channel the channel's own
   * handle for the person, as the channel would deliver it.
   */
  identity: z.string().trim().min(1).max(INBOX_CONTACT_IDENTITY_MAX),
});
export type InboxContactCreateBody = z.infer<typeof InboxContactCreateBodySchema>;

export const InboxContactCreatedSchema = z.object({
  contact: InboxContactViewSchema,
  /** The contact's new thread on that channel account. */
  conversationId: Uuid,
  /** Whether the caller can see that thread (its park's desk may be outside their scope). */
  visible: z.boolean(),
  /** The team the thread starts with, by name, for the shell's line when it is not visible. */
  teamName: z.string().nullable(),
});
export type InboxContactCreated = z.infer<typeof InboxContactCreatedSchema>;
