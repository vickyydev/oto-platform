import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { archivedAt, idPk, inbox, timestamps } from './helpers';
import { account, branch, operator } from './tenancy';
import { fileObject } from './platform';

// --- The Unified Inbox (schema `inbox`) --------------------------------------
//
// S2-19 I1 (SCRUM-578; plan docs/progress/plans/inbox-build/PLAN.md §1, the
// design docs/features/inbox.md "Core tables"). One inbox for every customer
// message the park receives: the channel accounts it arrives on, the person
// behind it, the thread, its owners, its timeline, and the raw webhook that
// brought it.
//
// THE RULES EVERY TABLE HERE KEEPS.
//   - `operator_id` on every row, a real foreign key to `core.operator`.
//   - Enumerations are text with a CHECK, never a pg enum, so a new channel
//     is a constraint swap and not a type lock (as `crm.member`'s channels).
//   - THE TENANT FENCE. Every reference from one inbox row to another is a
//     COMPOSITE foreign key `(operator_id, x_id) → x(operator_id, id)`, so a
//     message, an assignment or a timeline event can never point into another
//     operator's thread — not by a bug in a service, not from psql. Each
//     referenced table carries a `<table>_tenant_key` unique constraint on
//     `(operator_id, id)` for the key to land on. A table-level constraint
//     rather than an index because Drizzle emits foreign keys before indexes.
//   - Cross-schema links to `crm` and to the OTO App (`member_id`,
//     `department_id`, `booking_ref`, `event_order_ref`) are SOFT: a plain
//     column, no foreign key across a schema boundary. `core` accounts,
//     branches and files are hard keys, as every other app schema has them.
//   - PDPA from day one. Message bodies, previews, transcripts and webhook
//     payloads are personal data: erasure columns (`erased_at`,
//     `redacted_at`, `payload_purged_at`) and the retention date
//     (`retain_until`) exist before any of it is written, so switching a
//     purge on later is configuration (owner Q19), not a migration.

/** Every channel a contact can be on. `telegram` is a contact value with no adapter (owner Q22). */
export const INBOX_CHANNELS = ['whatsapp', 'instagram', 'facebook', 'line', 'telegram', 'webform'] as const;
export type InboxChannel = (typeof INBOX_CHANNELS)[number];

/** SCRUM-993: empty policy tables preserve every account's existing grants. */
export const accountInboxAccess = inbox.table('account_access', {
  id: idPk(),
  operatorId: uuid('operator_id').notNull().references(() => operator.id),
  accountId: uuid('account_id').notNull(),
  allowedCategories: text('allowed_categories').array().$type<InboxCategory[]>(),
  restrictChannels: boolean('restrict_channels').notNull().default(false),
  version: integer('version').notNull(),
  updatedByAccountId: uuid('updated_by_account_id').notNull().references(() => account.id),
  ...timestamps,
}, t => [
  unique('account_access_tenant_account_key').on(t.operatorId, t.accountId),
  index('account_access_updated_by_idx').on(t.updatedByAccountId),
  foreignKey({ columns: [t.operatorId, t.accountId], foreignColumns: [account.operatorId, account.id], name: 'account_access_account_fk' }).onDelete('restrict'),
  check('account_access_categories_check', sql`${t.allowedCategories} is null or ${t.allowedCategories} <@ array['birthdays','general','marketing','gm']::text[]`),
  check('account_access_version_check', sql`${t.version} > 0`),
]);

/** A channel allowlist has composite tenant keys; [] is represented by no children. */
export const accountInboxChannelAccess = inbox.table('account_channel_access', {
  id: idPk(),
  operatorId: uuid('operator_id').notNull().references(() => operator.id),
  accountId: uuid('account_id').notNull(),
  channelAccountId: uuid('channel_account_id').notNull(),
  ...timestamps,
}, t => [
  unique('account_channel_access_key').on(t.operatorId, t.accountId, t.channelAccountId),
  index('account_channel_access_channel_idx').on(t.operatorId, t.channelAccountId),
  foreignKey({ columns: [t.operatorId, t.accountId], foreignColumns: [accountInboxAccess.operatorId, accountInboxAccess.accountId], name: 'account_channel_access_policy_fk' }).onDelete('restrict'),
  foreignKey({ columns: [t.operatorId, t.channelAccountId], foreignColumns: [channelAccount.operatorId, channelAccount.id], name: 'account_channel_access_channel_fk' }).onDelete('restrict'),
]);

/**
 * Who carries a channel account's traffic. `console` is the SMS console sender
 * the check-in confirmation already goes through (`can_reply = false`);
 * `simulator` is the twin of a Meta account that local, CI and staging play
 * conversations through; `twilio` (SCRUM-908, `0121_inbox_twilio_test_line`)
 * is the WhatsApp TEST LINE on Twilio's sandbox — one allowed customer number,
 * its own inbox, and a Start over on its conversations.
 */
export const INBOX_PROVIDERS = [
  'meta_cloud',
  'meta_graph',
  'line',
  'respond_io',
  'webform',
  'simulator',
  'console',
  'twilio',
] as const;
export type InboxProvider = (typeof INBOX_PROVIDERS)[number];

export const CHANNEL_ACCOUNT_STATUSES = ['active', 'paused', 'error'] as const;
export type ChannelAccountStatus = (typeof CHANNEL_ACCOUNT_STATUSES)[number];

/**
 * The categories, each owned by a team: the IT Brief's three, and `gm`
 * (SCRUM-220 playbook, `0094_inbox_playbook`) — the general manager's queue
 * for complaints, influencers, jobs, photography and refunds.
 */
export const INBOX_CATEGORIES = ['birthdays', 'general', 'marketing', 'gm'] as const;
export type InboxCategory = (typeof INBOX_CATEGORIES)[number];

/** A team's kind. `reception` is per branch; the others are operator-wide. `gm` joined with `0094_inbox_playbook`. */
export const INBOX_TEAM_KEYS = ['birthdays', 'reception', 'marketing', 'gm'] as const;
export type InboxTeamKey = (typeof INBOX_TEAM_KEYS)[number];

/** IT Brief: two statuses, and no conversation is ever without an owner. */
export const CONVERSATION_STATUSES = ['active', 'handled'] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const MESSAGE_DIRECTIONS = ['inbound', 'outbound'] as const;
export type MessageDirection = (typeof MESSAGE_DIRECTIONS)[number];

/** `system` is a notice the platform sent (the check-in confirmation), never a person. */
export const MESSAGE_AUTHOR_KINDS = ['customer', 'staff', 'ai', 'system'] as const;
export type MessageAuthorKind = (typeof MESSAGE_AUTHOR_KINDS)[number];

export const MESSAGE_PROVIDER_STATUSES = ['queued', 'sent', 'delivered', 'read', 'failed'] as const;
export type MessageProviderStatus = (typeof MESSAGE_PROVIDER_STATUSES)[number];

/**
 * What `message.provider_status` may hold: the delivery states, and
 * `withdrawn` (SCRUM-590, `0080_inbox_ai`) — a queued AI line a person
 * overtook before it left, never sent, kept so staff see what was held back.
 *
 * The CHECK takes this list from 0080 on, and the column is typed with it
 * since the send path that writes `withdrawn` landed (plan round A2, lane b),
 * together with every api reader of the status: the status callback never
 * moves a withdrawn row, the send claim never takes one, and the thread read
 * shows it to staff as withdrawn. `withdrawn` is final.
 *
 */
export const MESSAGE_STORED_STATUSES = [...MESSAGE_PROVIDER_STATUSES, 'withdrawn'] as const;
export type MessageStoredStatus = (typeof MESSAGE_STORED_STATUSES)[number];

/**
 * The CHECK's list: the stored statuses and `shadow` (SCRUM-590 test night
 * 2026-10-21, `0084_inbox_ai_shadow`) — what the assistant WOULD have said on
 * a number in shadow mode, kept as one `author_kind 'ai'` row for staff and
 * never sent: the send claim takes `queued` rows only, and the row carries no
 * `next_attempt_at` and no external id, so no receipt ever matches it. It is
 * message text, so the erasure and the retention sweep redact it like any
 * line. `shadow` is final. The column stays typed with `MessageStoredStatus`
 * — the statuses the rails' readers rank and move — and only the assistant's
 * engine writes `shadow`, as SQL; the thread read passes it through.
 */
export const MESSAGE_CHECK_STATUSES = [...MESSAGE_STORED_STATUSES, 'shadow'] as const;
export type MessageCheckStatus = (typeof MESSAGE_CHECK_STATUSES)[number];

/** Where a message came from: a channel, or a platform notice mirrored into the thread (plan §2.4). */
export const MESSAGE_SOURCES = ['channel', 'checkin.contact', 'booking.confirmation'] as const;
export type MessageSource = (typeof MESSAGE_SOURCES)[number];

/**
 * A customer's voice note, transcribed (SCRUM-824, `0113_inbox_voice_transcript`):
 *   - `pending`  the note arrived and `job:inbox.transcribe` has it to do;
 *   - `done`     `transcript` holds its words and `transcript_language` its language;
 *   - `failed`   it could not be read (the provider refused it twice over, a
 *                format no provider takes, nothing heard, the audio never stored);
 *   - `too_long` over the size or the length limit, so never sent;
 *   - `off`      no transcription provider is configured here.
 * Null on every message that carries no voice note, and on the voice notes
 * that arrived before this release.
 */
export const MESSAGE_TRANSCRIPT_STATUSES = ['pending', 'done', 'failed', 'too_long', 'off'] as const;
export type MessageTranscriptStatus = (typeof MESSAGE_TRANSCRIPT_STATUSES)[number];

export const ASSIGNMENT_SLOTS = ['primary', 'support'] as const;
export type AssignmentSlot = (typeof ASSIGNMENT_SLOTS)[number];
export const ASSIGNEE_KINDS = ['account', 'team', 'ai'] as const;
export type AssigneeKind = (typeof ASSIGNEE_KINDS)[number];
export const ASSIGNED_BY_KINDS = ['account', 'ai', 'system'] as const;
export type AssignedByKind = (typeof ASSIGNED_BY_KINDS)[number];
export const ASSIGNMENT_REASONS = ['auto', 'manual', 'divert', 'move', 'reopen'] as const;
export type AssignmentReason = (typeof ASSIGNMENT_REASONS)[number];

/** `team` is the reception phone of a branch, or a rule whose person nobody has named yet. */
export const ROUTING_PRIMARY_KINDS = ['account', 'team'] as const;
export type RoutingPrimaryKind = (typeof ROUTING_PRIMARY_KINDS)[number];

/**
 * The template keys the briefs define (`inbox.md` "Templates").
 * `handover_general` (SCRUM-590, `0080_inbox_ai`) is the assistant's holding
 * line for the handover categories with no key of their own: discounts,
 * custom requests, nanny booking, unclear or emotional messages, a request
 * for a person. `follow_up` (SCRUM-220 test night, `0083_inbox_test_night`)
 * is the one line that is not a holding line: a person's follow-up outside
 * WhatsApp's 24-hour window, when only a template may be sent. The
 * `closing_*` keys (SCRUM-220 playbook, `0094_inbox_playbook`) are the
 * playbook's closing lines: three keyed by destination (the birthday
 * manager, the general manager, or a branch will be with the customer
 * shortly), and `closing_unclear`, the unclear line, which an unclear or
 * emotional hand-over sends whichever queue it goes to. `closing_booking`
 * (SCRUM-677, `0095_inbox_booking_closing`) is a PLAN's own line, not a
 * destination's: after a nanny answer it says why Central Floresta will
 * write — to confirm the booking — where the branch line only said "shortly".
 * `opener_birthday_advice` (SCRUM-823, `0114_inbox_advice_opener`) is the
 * birthday advice hand-over's ONE message when the family asked for a party
 * and nobody has asked the basics yet: the playbook's opener question (the
 * date, roughly how many people, which park), then the birthday manager's
 * warm line; `opener_birthday_advice_park_known` (the same migration) is that
 * message where the park is already known, so it asks the date and roughly
 * how many people only.
 */
/**
 * SCRUM-825 (`0115_party_deposit_request`): the party messages the assistant
 * posts from the BEO — the deposit request with its payment link, the one
 * reminder, the confirmation once the gateway settled it; the parent's
 * set-menu link and the confirmation of their choices. Each carries the
 * placeholders the party-messages service fills (`{{amount}}`, `{{date}}`,
 * `{{link}}`, `{{validUntil}}`), never a customer's name.
 *
 * A line of one of these keys stands for a press or a fact, not for a turn
 * of the conversation: the send path never withdraws it when a person writes
 * in the thread after it (`inbox/send.ts`, the overtaken rule).
 */
export const PARTY_LINE_TEMPLATE_KEYS = [
  'party_deposit_request',
  'party_deposit_reminder',
  'party_deposit_received',
  'party_menu_link',
  'party_menu_received',
  'prebooking_deposit_request',
  'prebooking_deposit_received',
  'prebooking_date_booked',
] as const;
export type PartyLineTemplateKey = (typeof PARTY_LINE_TEMPLATE_KEYS)[number];

export const INBOX_TEMPLATE_KEYS = [
  'welcome',
  'handover_birthday',
  'handover_events',
  'handover_complaint_online',
  'handover_complaint_onsite',
  'handover_lost_found',
  'handover_marketing',
  'out_of_hours',
  'handover_general',
  'follow_up',
  'closing_birthday',
  'closing_gm',
  'closing_branch',
  'closing_unclear',
  'closing_booking',
  'opener_birthday_advice',
  'opener_birthday_advice_park_known',
  ...PARTY_LINE_TEMPLATE_KEYS,
] as const;
export type InboxTemplateKey = (typeof INBOX_TEMPLATE_KEYS)[number];

export const TEMPLATE_APPROVAL_STATUSES = ['not_required', 'pending', 'approved', 'rejected'] as const;
export type TemplateApprovalStatus = (typeof TEMPLATE_APPROVAL_STATUSES)[number];

/**
 * The timeline's grey pills and the Console feed. `notice_mirrored` is the
 * check-in feed (plan §2.4); `send_failed` is a reply the channel refused for
 * good, named by its refusal word (I2f, `0079_inbox_send`). The three `ai_*`
 * kinds after it are the assistant's (SCRUM-590, `0080_inbox_ai`): it handed
 * the thread to a person, it left a turn to a person, a person overtook one
 * of its queued lines. `ai_paused` and `ai_resumed` (SCRUM-220 test night,
 * `0083_inbox_test_night`) are a person's: they stood the assistant down on
 * the thread, or let it back. `ai_shadow` (SCRUM-590 test night,
 * `0084_inbox_ai_shadow`) names, by `messageId`, the `shadow` message row
 * holding what the assistant would have said on a number in shadow mode;
 * the payload carries ids and words (the turn, the intents), never the text.
 */
export const INBOX_EVENT_KINDS = [
  'received',
  'ai_replied',
  'classified',
  'routed',
  'assigned',
  'released',
  'diverted',
  'moved_team',
  'branch_set',
  'handled',
  'reopened',
  'date_booked',
  'beo_saved',
  'translated',
  'pos_update',
  'sla_breached',
  'notice_mirrored',
  'send_failed',
  'ai_handover',
  'ai_silent',
  'ai_withdrawn',
  'ai_paused',
  'ai_resumed',
  'ai_shadow',
  /**
   * SCRUM-825 (`0115_party_deposit_request`): a party's deposit asked from the
   * BEO and watched by the platform — requested (the link posted), reminded,
   * paid (the gateway settled it), expired (the link ran out unpaid),
   * cancelled (staff withdrew it), overdue (handed to a person); and the
   * parent's set-menu link posted and their choices received. Payloads carry
   * the request id, the amount in satang and the link's expiry — never the
   * link itself and never a message body.
   */
  'deposit_requested',
  'deposit_reminded',
  'deposit_paid',
  'deposit_expired',
  'deposit_cancelled',
  'deposit_overdue',
  'menu_link_sent',
  'menu_received',
] as const;
export type InboxEventKind = (typeof INBOX_EVENT_KINDS)[number];

export const INBOX_ACTOR_KINDS = ['customer', 'account', 'ai', 'system'] as const;
export type InboxActorKind = (typeof INBOX_ACTOR_KINDS)[number];

// --- The customer assistant's vocabulary (SCRUM-590, `0080_inbox_ai`) --------
//
// Plan: docs/progress/plans/inbox-ai-build/PLAN.md, "What Phase 2 changes in
// the rails" R1, and §A, §C.1, §D, §E.

/** A channel account's assistant switch. `off` for every account until a person turns it on (§D.4). */
export const AI_MODES = ['off', 'shadow', 'live'] as const;
export type AiMode = (typeof AI_MODES)[number];

/**
 * Where a turn is (§A.1–A.2, §B.5). `pending` waits for its `due_at`
 * (debounced); `deciding` is claimed under a lease while the model is asked;
 * the rest are final. `shadowed` is a shadow-mode decision that wrote nothing
 * to the thread.
 */
export const AI_TURN_STATES = [
  'pending',
  'deciding',
  'answered',
  'handed_over',
  'silent',
  'cancelled',
  'superseded',
  'shadowed',
] as const;
export type AiTurnState = (typeof AI_TURN_STATES)[number];

/** The decision's action (§B.1). */
export const AI_TURN_ACTIONS = ['answer', 'handover', 'silent'] as const;
export type AiTurnAction = (typeof AI_TURN_ACTIONS)[number];

/** Certainty is a label, never a score (§B.3). */
export const AI_CERTAINTIES = ['sure', 'unsure'] as const;
export type AiCertainty = (typeof AI_CERTAINTIES)[number];

/** The language the model read the burst in (§B.1); `other` is always silence (G8). */
export const AI_TURN_LANGUAGES = ['th', 'en', 'ru', 'other'] as const;
export type AiTurnLanguage = (typeof AI_TURN_LANGUAGES)[number];

/** The languages park content is written in: knowledge-base entries and examples. */
export const AI_CONTENT_LANGUAGES = ['th', 'en', 'ru'] as const;
export type AiContentLanguage = (typeof AI_CONTENT_LANGUAGES)[number];

/**
 * What a knowledge-base entry is about (§C.1). Live facts — hours, addresses,
 * standard prices — are read from the platform; these are the notes beside
 * them and the facts nothing else owns.
 */
export const KB_TOPICS = [
  'about_oto',
  'hours_note',
  'address_note',
  'directions',
  'parking',
  'age_rules',
  'socks',
  'prices_note',
  'faq',
] as const;
export type KbTopic = (typeof KB_TOPICS)[number];

/** Only `approved` entries reach the model. */
export const KB_ENTRY_STATUSES = ['draft', 'approved', 'archived'] as const;
export type KbEntryStatus = (typeof KB_ENTRY_STATUSES)[number];

/** What the assistant should have done, as the person correcting it says (§E). */
export const AI_EXAMPLE_VERDICTS = ['should_answer', 'should_handover', 'should_stay_silent'] as const;
export type AiExampleVerdict = (typeof AI_EXAMPLE_VERDICTS)[number];

export const AI_EXAMPLE_STATUSES = ['proposed', 'approved', 'rejected'] as const;
export type AiExampleStatus = (typeof AI_EXAMPLE_STATUSES)[number];

/**
 * A channel account's silence policy (`channel_account.silence_policy`,
 * SCRUM-220 playbook): the assistant intent ids (`@oto/assistant` AI_INTENTS)
 * on which it says nothing to the customer and hands the thread to the team.
 */
export interface ChannelSilencePolicy {
  silentIntents: string[];
}

/** `'a','b'` for a CHECK, from one of the lists above, so the list is said once. */
const inList = (values: readonly string[]) => sql.raw(values.map((v) => `'${v}'`).join(','));

/** The null branch's stand-in inside a COALESCE, so a null and a null collide in a unique index. */
const NO_BRANCH = sql.raw(`'00000000-0000-0000-0000-000000000000'::uuid`);

/**
 * The only free-standing words a turn row may hold (§D.1, §D.5): a reason
 * code (`GUARD_NUMBER`, `PROVIDER_TIMEOUT`, `CAP_EPISODE`), an intent
 * (`ticket_prices`), a model or version tag (`claude-opus-5-5`). Each is one
 * word by CHECK, so no sentence, and so no customer text, can be stored.
 */
const REASON_WORD = sql.raw(`'^[A-Z][A-Z0-9_]{0,47}$'`);
const INTENT_WORD = sql.raw(`'^[a-z][a-z0-9_]{0,47}$'`);
const VERSION_WORD = sql.raw(`'^[A-Za-z0-9][A-Za-z0-9._:-]{0,79}$'`);

/** A knowledge-base key: a stable dotted slug the model cites, e.g. `faq.food-outside`. */
const KB_KEY = sql.raw(`'^[a-z0-9]+([._-][a-z0-9]+)*$'`);

/** The E.164 shape every phone column in the platform is held to (SCRUM-292). */
const E164 = sql.raw(`'^\\+[1-9][0-9]{6,14}$'`);

const tenantFk = () => ({ onDelete: 'restrict' as const });

// --- channel_account ---------------------------------------------------------

/**
 * A number, page or account the park receives messages on.
 *
 * `credential_ref` is the NAME of a secret in the hosting dashboard, never its
 * value. `branch_id` null means operator-wide. `default_category` is the
 * classification a conversation gets when nothing classifies it (no AI yet,
 * owner Q24). `can_reply` is false on a `console` account: the check-in
 * notices are read-only threads until a real channel exists.
 */
export const channelAccount = inbox.table(
  'channel_account',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    branchId: uuid('branch_id').references(() => branch.id, { onDelete: 'restrict' }),
    channel: text('channel').$type<InboxChannel>().notNull(),
    provider: text('provider').$type<InboxProvider>().notNull(),
    /** The provider's id for it: a phone-number id, a page id, a LINE channel id; `console:<channel>` for the console sender. */
    externalId: text('external_id').notNull(),
    displayName: text('display_name').notNull(),
    credentialRef: text('credential_ref'),
    /** `{ mon: { open: "10:00", close: "20:00" }, … }` in the branch timezone; null = always open. */
    openingHours: jsonb('opening_hours'),
    outOfHoursTemplateKey: text('out_of_hours_template_key').$type<InboxTemplateKey>(),
    defaultCategory: text('default_category').$type<InboxCategory>().notNull().default('general'),
    canReply: boolean('can_reply').notNull().default(true),
    status: text('status').$type<ChannelAccountStatus>().notNull().default('active'),
    /**
     * The assistant on this account (SCRUM-590, `0080_inbox_ai`): `off` writes
     * no turn, `shadow` decides and writes nothing to the thread, `live`
     * answers. Every account starts `off`; switching one on is a person's
     * decision (`inbox:ai:manage`), never a deploy's.
     */
    aiMode: text('ai_mode').$type<AiMode>().notNull().default('off'),
    /**
     * The number's silence policy (SCRUM-220 playbook, `0094_inbox_playbook`):
     * the intents on which the assistant stays silent to the customer and
     * leaves the thread to the team — a branch's drop-off and nanny desk.
     * Null means no policy: every intent behaves as the intent table says.
     */
    silencePolicy: jsonb('silence_policy').$type<ChannelSilencePolicy>(),
    ...timestamps,
    ...archivedAt,
  },
  (t) => [
    unique('channel_account_tenant_key').on(t.operatorId, t.id),
    uniqueIndex('channel_account_external_unique')
      .on(t.operatorId, t.provider, t.externalId)
      .where(sql`archived_at is null`),
    index('channel_account_operator_idx').on(t.operatorId),
    index('channel_account_branch_idx').on(t.branchId),
    check('channel_account_channel_check', sql`${t.channel} in (${inList(INBOX_CHANNELS)})`),
    check('channel_account_provider_check', sql`${t.provider} in (${inList(INBOX_PROVIDERS)})`),
    check('channel_account_status_check', sql`${t.status} in (${inList(CHANNEL_ACCOUNT_STATUSES)})`),
    check('channel_account_ai_mode_check', sql`${t.aiMode} in (${inList(AI_MODES)})`),
    check(
      'channel_account_default_category_check',
      sql`${t.defaultCategory} in (${inList(INBOX_CATEGORIES)})`,
    ),
    check(
      'channel_account_out_of_hours_key_check',
      sql`${t.outOfHoursTemplateKey} is null or ${t.outOfHoursTemplateKey} in (${inList(INBOX_TEMPLATE_KEYS)})`,
    ),
    /** A console account only sends notices; it can never carry a reply. */
    check('channel_account_console_reply_check', sql`${t.provider} <> 'console' or not ${t.canReply}`),
    /** A silence policy, when set, is an object whose `silentIntents` is a list. */
    check(
      'channel_account_silence_policy_check',
      sql`${t.silencePolicy} is null or (jsonb_typeof(${t.silencePolicy}) = 'object' and coalesce(jsonb_typeof(${t.silencePolicy} -> 'silentIntents'), '') = 'array')`,
    ),
  ],
);

// --- contact -----------------------------------------------------------------

/**
 * The per-channel identity of a customer: a WhatsApp phone, an
 * Instagram-scoped id, a Messenger PSID, a LINE user id.
 *
 * `member_id` is a soft link to `crm.member` (joined by E.164 within the
 * operator for WhatsApp). PDPA erasure anonymises in place: the name becomes
 * "Erased contact", the handle a hash, phone and member link null, and
 * `erased_at` is set — the row stays so the counts still add up.
 *
 * THE NAME (SCRUM-860, `0117_inbox_contact_name`). `display_name` is the name
 * the inbox SHOWS, everywhere, and the only name any reader looks at: the
 * channel's profile name as it first arrived, or the name staff set over it.
 * `profile_name` is the channel's own profile name as last seen, kept in its
 * own column so a staff correction loses nothing; `name_set_by_account_id`
 * and `name_set_at` say that staff set the shown name (both set or both
 * null). The ingest fills `display_name` only while it is null, so a name
 * staff set is never overwritten by a later message; clearing the staff name
 * puts `profile_name` back. An erased contact carries none of the three.
 */
export const contact = inbox.table(
  'contact',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    channel: text('channel').$type<InboxChannel>().notNull(),
    externalHandle: text('external_handle').notNull(),
    displayName: text('display_name'),
    /** The channel's own profile name, as last seen (SCRUM-860). */
    profileName: text('profile_name'),
    /** Who set `display_name` by hand; null when it is the channel's (SCRUM-860). */
    nameSetByAccountId: uuid('name_set_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    nameSetAt: timestamp('name_set_at', { withTimezone: true, mode: 'date' }),
    avatarFileId: uuid('avatar_file_id').references(() => fileObject.id, { onDelete: 'restrict' }),
    /** E.164 when known. */
    phone: text('phone'),
    /** Soft link to `crm.member` — no foreign key across schemas. */
    memberId: uuid('member_id'),
    language: text('language'),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true, mode: 'date' }),
    optedOutAt: timestamp('opted_out_at', { withTimezone: true, mode: 'date' }),
    erasedAt: timestamp('erased_at', { withTimezone: true, mode: 'date' }),
    erasedByAccountId: uuid('erased_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    ...timestamps,
  },
  (t) => [
    unique('contact_tenant_key').on(t.operatorId, t.id),
    uniqueIndex('contact_handle_unique').on(t.operatorId, t.channel, t.externalHandle),
    index('contact_phone_idx').on(t.operatorId, t.phone),
    index('contact_member_idx').on(t.memberId),
    index('contact_avatar_file_idx').on(t.avatarFileId),
    index('contact_erased_by_idx').on(t.erasedByAccountId),
    index('contact_name_set_by_idx').on(t.nameSetByAccountId),
    check('contact_channel_check', sql`${t.channel} in (${inList(INBOX_CHANNELS)})`),
    check('contact_phone_check', sql`${t.phone} is null or ${t.phone} ~ ${E164}`),
    /** A staff-set name names who set it and when, together or not at all (SCRUM-860). */
    check(
      'contact_name_set_check',
      sql`(${t.nameSetAt} is null) = (${t.nameSetByAccountId} is null)`,
    ),
    /** An erased contact carries no phone, no member link and no name of its own (PDPA). */
    check(
      'contact_erased_check',
      sql`${t.erasedAt} is null or (${t.phone} is null and ${t.memberId} is null and ${t.profileName} is null and ${t.nameSetByAccountId} is null)`,
    ),
  ],
);

// --- team --------------------------------------------------------------------

/**
 * A queue: Birthdays & Events, Reception per branch, Marketing.
 *
 * Membership is not stored here. `department_id` points (softly) at a
 * `core.department`, and a person is "in the team" by holding the
 * `inbox_agent` role scoped to that department — so a change of staff is a
 * Console edit, never code. Reception reuses each branch's own `reception`
 * department; the other two get operator-wide departments of their own.
 */
export const team = inbox.table(
  'team',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    key: text('key').$type<InboxTeamKey>().notNull(),
    /** Set only for `reception`. */
    branchId: uuid('branch_id').references(() => branch.id, { onDelete: 'restrict' }),
    /** Soft link to `core.department`. */
    departmentId: uuid('department_id'),
    name: text('name').notNull(),
    colour: text('colour').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    unique('team_tenant_key').on(t.operatorId, t.id),
    uniqueIndex('team_key_unique').on(t.operatorId, t.key, sql`coalesce(${t.branchId}, ${NO_BRANCH})`),
    index('team_branch_idx').on(t.branchId),
    index('team_department_idx').on(t.departmentId),
    check('team_key_check', sql`${t.key} in (${inList(INBOX_TEAM_KEYS)})`),
    /** Reception is a branch's desk; the other teams serve every branch. */
    check('team_branch_check', sql`(${t.key} = 'reception') = (${t.branchId} is not null)`),
  ],
);

// --- routing_rule ------------------------------------------------------------

/**
 * The IT Brief's fixed pairs: for a category, language and branch, who is the
 * default primary and which backup is added as support from the first message.
 *
 * Null `language` / `branch_id` mean "any". `primary_kind = 'team'` is the
 * reception phone, and also every rule whose person nobody has named yet —
 * the seed lays the people BLANK (owner Q20) and naming them is an edit, not
 * code. One catch-all per team (`primary_kind = 'team'`, no language, no
 * branch) guarantees routing can never leave a conversation unowned.
 */
export const routingRule = inbox.table(
  'routing_rule',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    teamId: uuid('team_id').notNull(),
    category: text('category').$type<InboxCategory>().notNull(),
    language: text('language'),
    branchId: uuid('branch_id').references(() => branch.id, { onDelete: 'restrict' }),
    primaryKind: text('primary_kind').$type<RoutingPrimaryKind>().notNull(),
    primaryAccountId: uuid('primary_account_id').references(() => account.id, { onDelete: 'restrict' }),
    backupAccountId: uuid('backup_account_id').references(() => account.id, { onDelete: 'restrict' }),
    autoAddBackup: boolean('auto_add_backup').notNull().default(true),
    /** Highest wins among the active rules that match. */
    priority: integer('priority').notNull().default(0),
    active: boolean('active').notNull().default(true),
    ...timestamps,
    ...archivedAt,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.teamId],
      foreignColumns: [team.operatorId, team.id],
      name: 'routing_rule_team_fk',
    }).onDelete('restrict'),
    index('routing_rule_team_idx').on(t.operatorId, t.teamId),
    index('routing_rule_lookup_idx').on(t.operatorId, t.category, t.active),
    index('routing_rule_branch_idx').on(t.branchId),
    index('routing_rule_primary_account_idx').on(t.primaryAccountId),
    index('routing_rule_backup_account_idx').on(t.backupAccountId),
    check('routing_rule_category_check', sql`${t.category} in (${inList(INBOX_CATEGORIES)})`),
    check('routing_rule_primary_kind_check', sql`${t.primaryKind} in (${inList(ROUTING_PRIMARY_KINDS)})`),
    /** A person-primary names the person; a team-primary names nobody. */
    check(
      'routing_rule_primary_account_check',
      sql`(${t.primaryKind} = 'account') = (${t.primaryAccountId} is not null)`,
    ),
    check(
      'routing_rule_backup_distinct_check',
      sql`${t.backupAccountId} is null or ${t.primaryAccountId} is null or ${t.backupAccountId} <> ${t.primaryAccountId}`,
    ),
  ],
);

// --- template ----------------------------------------------------------------

/**
 * The welcome line, the handover lines per category and the out-of-hours
 * reply, per language (and optionally per channel or branch — the birthday
 * brochure is per branch). `approval_status` is Meta's; `not_required` until
 * a Meta account exists. `needs_translation` marks a RU or TH row whose body
 * is still the English source.
 */
export const template = inbox.table(
  'template',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    key: text('key').$type<InboxTemplateKey>().notNull(),
    language: text('language').notNull(),
    /** Null = any channel. */
    channel: text('channel').$type<InboxChannel>(),
    /** Null = any branch. */
    branchId: uuid('branch_id').references(() => branch.id, { onDelete: 'restrict' }),
    body: text('body').notNull(),
    attachmentFileIds: uuid('attachment_file_ids').array().notNull().default(sql`'{}'::uuid[]`),
    providerTemplateName: text('provider_template_name'),
    approvalStatus: text('approval_status').$type<TemplateApprovalStatus>().notNull().default('not_required'),
    needsTranslation: boolean('needs_translation').notNull().default(false),
    active: boolean('active').notNull().default(true),
    updatedByAccountId: uuid('updated_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    ...timestamps,
    ...archivedAt,
  },
  (t) => [
    unique('template_tenant_key').on(t.operatorId, t.id),
    uniqueIndex('template_key_unique')
      .on(
        t.operatorId,
        t.key,
        t.language,
        sql`coalesce(${t.channel}, '')`,
        sql`coalesce(${t.branchId}, ${NO_BRANCH})`,
      )
      .where(sql`archived_at is null`),
    index('template_branch_idx').on(t.branchId),
    index('template_updated_by_idx').on(t.updatedByAccountId),
    check('template_key_check', sql`${t.key} in (${inList(INBOX_TEMPLATE_KEYS)})`),
    check('template_channel_check', sql`${t.channel} is null or ${t.channel} in (${inList(INBOX_CHANNELS)})`),
    check(
      'template_approval_status_check',
      sql`${t.approvalStatus} in (${inList(TEMPLATE_APPROVAL_STATUSES)})`,
    ),
  ],
);

// --- conversation ------------------------------------------------------------

/**
 * One continuous thread per contact per channel account
 * (`conversation_thread_unique`): that is what makes "the customer writes
 * again" reopen the SAME thread rather than start another.
 *
 * `last_message_preview` is at most 140 characters and is cleared on
 * erasure. `retain_until` null means no purge (owner Q19's default).
 */
export const conversation = inbox.table(
  'conversation',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    contactId: uuid('contact_id').notNull(),
    channelAccountId: uuid('channel_account_id').notNull(),
    teamId: uuid('team_id'),
    branchId: uuid('branch_id').references(() => branch.id, { onDelete: 'restrict' }),
    category: text('category').$type<InboxCategory>().notNull().default('general'),
    intent: text('intent'),
    language: text('language'),
    status: text('status').$type<ConversationStatus>().notNull().default('active'),
    handledAt: timestamp('handled_at', { withTimezone: true, mode: 'date' }),
    handledByKind: text('handled_by_kind').$type<'account' | 'ai'>(),
    handledByAccountId: uuid('handled_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    reopenedAt: timestamp('reopened_at', { withTimezone: true, mode: 'date' }),
    firstResponseAt: timestamp('first_response_at', { withTimezone: true, mode: 'date' }),
    lastCustomerMessageAt: timestamp('last_customer_message_at', { withTimezone: true, mode: 'date' }),
    lastStaffMessageAt: timestamp('last_staff_message_at', { withTimezone: true, mode: 'date' }),
    lastRoutedAt: timestamp('last_routed_at', { withTimezone: true, mode: 'date' }),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true, mode: 'date' }),
    lastMessagePreview: text('last_message_preview'),
    /** Soft link to `crm.member`, denormalised from the contact. */
    memberId: uuid('member_id'),
    /** Soft keys: a POS booking, an OTO App event order (owner Q23 — unused). */
    bookingRef: text('booking_ref'),
    eventOrderRef: text('event_order_ref'),
    /** Unused until the AI (owner Q24). */
    aiSummary: text('ai_summary'),
    retainUntil: timestamp('retain_until', { withTimezone: true, mode: 'date' }),
    /**
     * The per-thread kill switch (SCRUM-590, `0080_inbox_ai`, §D.4): set, the
     * assistant writes no turn on this thread until a person clears it.
     */
    aiPausedAt: timestamp('ai_paused_at', { withTimezone: true, mode: 'date' }),
    aiPausedByAccountId: uuid('ai_paused_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    /**
     * START OVER (SCRUM-908, `0121_inbox_twilio_test_line`): a test line's
     * conversation a person cleared so the tester can write again as a new
     * customer. Set, the thread has left the inbox (every read goes through
     * `visibleConversationsSql`, which skips it) and the thread key
     * (`conversation_thread_unique` holds only the live ones), so the number's
     * next message opens a new conversation. Its words were erased in the
     * same transaction; the row stays, as every business record does.
     */
    archivedAt: timestamp('archived_at', { withTimezone: true, mode: 'date' }),
    archivedByAccountId: uuid('archived_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    ...timestamps,
  },
  (t) => [
    unique('conversation_tenant_key').on(t.operatorId, t.id),
    foreignKey({
      columns: [t.operatorId, t.contactId],
      foreignColumns: [contact.operatorId, contact.id],
      name: 'conversation_contact_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.channelAccountId],
      foreignColumns: [channelAccount.operatorId, channelAccount.id],
      name: 'conversation_channel_account_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.teamId],
      foreignColumns: [team.operatorId, team.id],
      name: 'conversation_team_fk',
    }).onDelete('restrict'),
    /** One LIVE thread per contact per channel account; a cleared one (SCRUM-908) stands aside. */
    uniqueIndex('conversation_thread_unique')
      .on(t.operatorId, t.contactId, t.channelAccountId)
      .where(sql`archived_at is null`),
    index('conversation_queue_idx').on(t.operatorId, t.status, t.teamId),
    index('conversation_recent_idx').on(t.operatorId, t.lastMessageAt.desc()),
    index('conversation_contact_idx').on(t.contactId),
    index('conversation_channel_account_idx').on(t.operatorId, t.channelAccountId),
    index('conversation_team_idx').on(t.operatorId, t.teamId),
    index('conversation_branch_idx').on(t.branchId),
    index('conversation_handled_at_idx').on(t.operatorId, t.handledAt),
    index('conversation_handled_by_idx').on(t.handledByAccountId),
    index('conversation_member_idx').on(t.memberId),
    index('conversation_retain_until_idx').on(t.retainUntil),
    index('conversation_ai_paused_by_idx').on(t.aiPausedByAccountId),
    index('conversation_archived_by_idx').on(t.archivedByAccountId),
    check('conversation_category_check', sql`${t.category} in (${inList(INBOX_CATEGORIES)})`),
    check('conversation_status_check', sql`${t.status} in (${inList(CONVERSATION_STATUSES)})`),
    check(
      'conversation_handled_by_kind_check',
      sql`${t.handledByKind} is null or ${t.handledByKind} in ('account','ai')`,
    ),
    /** Handled always says when; handled by a person always says who. */
    check('conversation_handled_check', sql`${t.status} <> 'handled' or ${t.handledAt} is not null`),
    check(
      'conversation_handled_by_check',
      sql`${t.handledByKind} is distinct from 'account' or ${t.handledByAccountId} is not null`,
    ),
    check(
      'conversation_preview_length_check',
      sql`${t.lastMessagePreview} is null or char_length(${t.lastMessagePreview}) <= 140`,
    ),
    /** Who paused the assistant is only ever said of a paused thread. */
    check('conversation_ai_paused_check', sql`${t.aiPausedByAccountId} is null or ${t.aiPausedAt} is not null`),
    /** A cleared thread names who cleared it, and a live one names nobody (SCRUM-908). */
    check('conversation_archived_check', sql`(${t.archivedAt} is null) = (${t.archivedByAccountId} is null)`),
  ],
);

// --- message -----------------------------------------------------------------

/**
 * One message in a thread, either way.
 *
 * `channel_account_id` is carried beside `conversation_id` (it is the
 * conversation's) because a provider's message id is unique only within one
 * provider account: `message_external_unique` is what makes a replayed
 * webhook one message. A mirrored notice gets a synthetic external id
 * (`checkin.contact:<regId>:<sentAt>`, plan §2.4) and its `source`.
 *
 * PDPA: erasure nulls `body`, `transcript` and `translated_body` and sets
 * `redacted_at`; the row, its direction and its times stay.
 */
export const message = inbox.table(
  'message',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    channelAccountId: uuid('channel_account_id').notNull(),
    direction: text('direction').$type<MessageDirection>().notNull(),
    authorKind: text('author_kind').$type<MessageAuthorKind>().notNull(),
    authorAccountId: uuid('author_account_id').references(() => account.id, { onDelete: 'restrict' }),
    body: text('body'),
    bodyLanguage: text('body_language'),
    translatedBody: text('translated_body'),
    translatedTo: text('translated_to'),
    mediaFileIds: uuid('media_file_ids').array().notNull().default(sql`'{}'::uuid[]`),
    audioFileId: uuid('audio_file_id').references(() => fileObject.id, { onDelete: 'restrict' }),
    transcript: text('transcript'),
    /**
     * SCRUM-824: where a voice note's transcription stands (`MESSAGE_TRANSCRIPT_STATUSES`),
     * the language it was heard in (an ISO 639-1 code), and the transcription
     * job's ledger — how many times the provider has been asked, and when the
     * job may ask again (a claim sets it a lease ahead, as the send job's).
     */
    transcriptStatus: text('transcript_status').$type<MessageTranscriptStatus>(),
    transcriptLanguage: text('transcript_language'),
    transcriptAttempts: integer('transcript_attempts').notNull().default(0),
    transcriptNextAttemptAt: timestamp('transcript_next_attempt_at', { withTimezone: true, mode: 'date' }),
    templateId: uuid('template_id'),
    externalMessageId: text('external_message_id'),
    /** Delivery state of an outbound message; null on an inbound one. */
    providerStatus: text('provider_status').$type<MessageStoredStatus>(),
    error: text('error'),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true, mode: 'date' }),
    readAt: timestamp('read_at', { withTimezone: true, mode: 'date' }),
    source: text('source').$type<MessageSource>().notNull().default('channel'),
    /** The id of what a mirrored notice stands for (a registration, a booking). */
    sourceId: text('source_id'),
    redactedAt: timestamp('redacted_at', { withTimezone: true, mode: 'date' }),
    /**
     * The send job's ledger for an outbound message (I2f, `0079_inbox_send`):
     * how many times the channel has been asked, and when the job may ask
     * again. A claim sets `next_attempt_at` a lease ahead before the provider
     * is called, so two senders never ask for the same row at once, and a
     * sender that died mid-call leaves a row the sweeper retries once the
     * lease has run out. Only a `queued` row is ever claimed: a `sent` one is
     * never resent (Meta's callback field is not an idempotency key).
     */
    sendAttempts: integer('send_attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (t) => [
    unique('message_tenant_key').on(t.operatorId, t.id),
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'message_conversation_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.channelAccountId],
      foreignColumns: [channelAccount.operatorId, channelAccount.id],
      name: 'message_channel_account_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.templateId],
      foreignColumns: [template.operatorId, template.id],
      name: 'message_template_fk',
    }).onDelete('restrict'),
    uniqueIndex('message_external_unique')
      .on(t.channelAccountId, t.externalMessageId)
      .where(sql`external_message_id is not null`),
    /** The thread, oldest to newest, and its `before` cursor. */
    index('message_thread_idx').on(t.conversationId, t.createdAt),
    index('message_conversation_fk_idx').on(t.operatorId, t.conversationId),
    index('message_channel_account_idx').on(t.operatorId, t.channelAccountId),
    index('message_template_idx').on(t.operatorId, t.templateId),
    index('message_author_account_idx').on(t.authorAccountId),
    index('message_audio_file_idx').on(t.audioFileId),
    /** The send job's sweep: queued rows, by when they are next due. */
    index('message_send_queue_idx')
      .on(t.nextAttemptAt)
      .where(sql`provider_status = 'queued'`),
    /** The transcription job's sweep (SCRUM-824): pending voice notes, by when they are next due. */
    index('message_transcript_queue_idx')
      .on(t.transcriptNextAttemptAt)
      .where(sql`transcript_status = 'pending'`),
    /** What a mirror looks for before it writes the same notice twice. */
    index('message_source_idx')
      .on(t.operatorId, t.source, t.sourceId)
      .where(sql`source <> 'channel'`),
    check('message_direction_check', sql`${t.direction} in (${inList(MESSAGE_DIRECTIONS)})`),
    check('message_author_kind_check', sql`${t.authorKind} in (${inList(MESSAGE_AUTHOR_KINDS)})`),
    check(
      'message_provider_status_check',
      sql`${t.providerStatus} is null or ${t.providerStatus} in (${inList(MESSAGE_CHECK_STATUSES)})`,
    ),
    check('message_source_check', sql`${t.source} in (${inList(MESSAGE_SOURCES)})`),
    check(
      'message_transcript_status_check',
      sql`${t.transcriptStatus} is null or ${t.transcriptStatus} in (${inList(MESSAGE_TRANSCRIPT_STATUSES)})`,
    ),
    /** A language code, never prose. */
    check(
      'message_transcript_language_check',
      sql`${t.transcriptLanguage} is null or ${t.transcriptLanguage} ~ '^[a-z]{2,3}$'`,
    ),
    check('message_transcript_attempts_check', sql`${t.transcriptAttempts} >= 0`),
    /** The customer is the only one who writes in; everyone else writes out. */
    check('message_direction_author_check', sql`(${t.direction} = 'inbound') = (${t.authorKind} = 'customer')`),
    /** A staff message names its author. */
    check('message_staff_author_check', sql`${t.authorKind} <> 'staff' or ${t.authorAccountId} is not null`),
    /** A mirrored notice is the platform's, never a person's or a channel's. */
    check(
      'message_notice_check',
      sql`${t.source} = 'channel' or (${t.authorKind} = 'system' and ${t.sourceId} is not null)`,
    ),
  ],
);

// --- participant -------------------------------------------------------------

/** Per-viewer read state: the basis of unread counts. */
export const participant = inbox.table(
  'participant',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'restrict' }),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    lastReadMessageId: uuid('last_read_message_id'),
    lastReadAt: timestamp('last_read_at', { withTimezone: true, mode: 'date' }),
    mutedAt: timestamp('muted_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'participant_conversation_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.lastReadMessageId],
      foreignColumns: [message.operatorId, message.id],
      name: 'participant_last_read_message_fk',
    }).onDelete('restrict'),
    uniqueIndex('participant_unique').on(t.conversationId, t.accountId),
    index('participant_conversation_fk_idx').on(t.operatorId, t.conversationId),
    index('participant_account_idx').on(t.accountId),
    index('participant_last_read_message_idx').on(t.operatorId, t.lastReadMessageId),
  ],
);

// --- assignment --------------------------------------------------------------

/**
 * Who owns a conversation: one primary, up to two support, from any team.
 *
 * A row is never deleted; it is released (`released_at`), so "who held it,
 * when" is the assignment history. Among the ACTIVE rows (released_at null):
 *   - `assignment_active_slot_unique` on (conversation, slot_index): index 0
 *     is the primary, 1 and 2 the two support places — the prototype's
 *     `primary` / `support1` / `support2` (`WhatsAppDemo.tsx` `Slot`). One
 *     primary and at most two support is therefore a property of the table,
 *     not of a count a service has to get right under concurrency.
 *   - one row per person (`assignment_active_account_unique`) and one per
 *     team (`assignment_active_team_unique`): a person holds one slot only.
 */
export const assignment = inbox.table(
  'assignment',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    slot: text('slot').$type<AssignmentSlot>().notNull(),
    /** 0 = primary; 1 and 2 = the two support places. */
    slotIndex: smallint('slot_index').notNull(),
    assigneeKind: text('assignee_kind').$type<AssigneeKind>().notNull(),
    accountId: uuid('account_id').references(() => account.id, { onDelete: 'restrict' }),
    teamId: uuid('team_id'),
    assignedByKind: text('assigned_by_kind').$type<AssignedByKind>().notNull(),
    assignedByAccountId: uuid('assigned_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    reason: text('reason').$type<AssignmentReason>().notNull(),
    assignedAt: timestamp('assigned_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    releasedAt: timestamp('released_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'assignment_conversation_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.teamId],
      foreignColumns: [team.operatorId, team.id],
      name: 'assignment_team_fk',
    }).onDelete('restrict'),
    /** SCRUM-1089: the key an assignment's bell (`assignment_notice`) lands its composite foreign key on. */
    unique('assignment_tenant_key').on(t.operatorId, t.id),
    uniqueIndex('assignment_active_slot_unique')
      .on(t.conversationId, t.slotIndex)
      .where(sql`released_at is null`),
    uniqueIndex('assignment_active_account_unique')
      .on(t.conversationId, t.accountId)
      .where(sql`released_at is null and account_id is not null`),
    uniqueIndex('assignment_active_team_unique')
      .on(t.conversationId, t.teamId)
      .where(sql`released_at is null and team_id is not null`),
    index('assignment_conversation_fk_idx').on(t.operatorId, t.conversationId),
    index('assignment_team_idx').on(t.operatorId, t.teamId),
    /** "My Inbox": the conversations I am on. */
    index('assignment_account_idx').on(t.accountId, t.releasedAt),
    index('assignment_assigned_by_idx').on(t.assignedByAccountId),
    check('assignment_slot_check', sql`${t.slot} in (${inList(ASSIGNMENT_SLOTS)})`),
    check(
      'assignment_slot_index_check',
      sql`(${t.slot} = 'primary' and ${t.slotIndex} = 0) or (${t.slot} = 'support' and ${t.slotIndex} in (1,2))`,
    ),
    check('assignment_assignee_kind_check', sql`${t.assigneeKind} in (${inList(ASSIGNEE_KINDS)})`),
    check('assignment_assigned_by_kind_check', sql`${t.assignedByKind} in (${inList(ASSIGNED_BY_KINDS)})`),
    check('assignment_reason_check', sql`${t.reason} in (${inList(ASSIGNMENT_REASONS)})`),
    /** The assignee is exactly what its kind says: a person, a team, or the AI. */
    check(
      'assignment_assignee_check',
      sql`(${t.assigneeKind} = 'account' and ${t.accountId} is not null and ${t.teamId} is null)
          or (${t.assigneeKind} = 'team' and ${t.teamId} is not null and ${t.accountId} is null)
          or (${t.assigneeKind} = 'ai' and ${t.accountId} is null and ${t.teamId} is null)`,
    ),
    check(
      'assignment_assigned_by_check',
      sql`${t.assignedByKind} <> 'account' or ${t.assignedByAccountId} is not null`,
    ),
  ],
);

// --- tag / conversation_tag (created, unused) --------------------------------

/** Free tags. Unused: the briefs use the structured category and intent. */
export const tag = inbox.table(
  'tag',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    name: text('name').notNull(),
    colour: text('colour'),
    ...timestamps,
  },
  (t) => [unique('tag_tenant_key').on(t.operatorId, t.id), uniqueIndex('tag_name_unique').on(t.operatorId, t.name)],
);

export const conversationTag = inbox.table(
  'conversation_tag',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    tagId: uuid('tag_id').notNull(),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'conversation_tag_conversation_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.tagId],
      foreignColumns: [tag.operatorId, tag.id],
      name: 'conversation_tag_tag_fk',
    }).onDelete('restrict'),
    uniqueIndex('conversation_tag_unique').on(t.conversationId, t.tagId),
    index('conversation_tag_conversation_fk_idx').on(t.operatorId, t.conversationId),
    index('conversation_tag_tag_idx').on(t.operatorId, t.tagId),
  ],
);

// --- sla_policy (created, unused — owner Q25) --------------------------------

export const slaPolicy = inbox.table(
  'sla_policy',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    teamId: uuid('team_id').notNull(),
    firstResponseTargetS: integer('first_response_target_s'),
    followUpTargetS: integer('follow_up_target_s'),
    businessHours: jsonb('business_hours'),
    alertChannel: text('alert_channel'),
    active: boolean('active').notNull().default(false),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.teamId],
      foreignColumns: [team.operatorId, team.id],
      name: 'sla_policy_team_fk',
    }).onDelete('restrict'),
    index('sla_policy_team_idx').on(t.operatorId, t.teamId),
    check(
      'sla_policy_targets_check',
      sql`(${t.firstResponseTargetS} is null or ${t.firstResponseTargetS} > 0) and (${t.followUpTargetS} is null or ${t.followUpTargetS} > 0)`,
    ),
  ],
);

// --- event -------------------------------------------------------------------

/**
 * The timeline's system pills and the Console feed: routed, assigned,
 * handled, reopened, a notice mirrored.
 *
 * `payload` NEVER holds a message body — ids, slots, statuses, the team, the
 * branch, template keys. Append-only by trigger (migration 0078): an UPDATE
 * is refused except inside the PDPA erasure (`oto.inbox_erasure = on`, and
 * then only `payload` may change), a DELETE except inside a retention purge
 * (`oto.inbox_purge = on`).
 */
export const inboxEvent = inbox.table(
  'event',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    kind: text('kind').$type<InboxEventKind>().notNull(),
    actorKind: text('actor_kind').$type<InboxActorKind>().notNull(),
    actorAccountId: uuid('actor_account_id').references(() => account.id, { onDelete: 'restrict' }),
    payload: jsonb('payload').notNull().default(sql`'{}'::jsonb`),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'event_conversation_fk',
    }).onDelete('restrict'),
    index('event_timeline_idx').on(t.conversationId, t.createdAt),
    index('event_conversation_fk_idx').on(t.operatorId, t.conversationId),
    index('event_actor_account_idx').on(t.actorAccountId),
    check('event_kind_check', sql`${t.kind} in (${inList(INBOX_EVENT_KINDS)})`),
    check('event_actor_kind_check', sql`${t.actorKind} in (${inList(INBOX_ACTOR_KINDS)})`),
    check('event_actor_account_check', sql`${t.actorKind} <> 'account' or ${t.actorAccountId} is not null`),
    check('event_payload_object_check', sql`jsonb_typeof(${t.payload}) = 'object'`),
  ],
);

// --- note (reserved, unused) -------------------------------------------------

/** Reserved: the IT Brief forbids staff-only notes inside a thread. */
export const inboxNote = inbox.table(
  'note',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    authorAccountId: uuid('author_account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'restrict' }),
    body: text('body'),
    redactedAt: timestamp('redacted_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'note_conversation_fk',
    }).onDelete('restrict'),
    index('note_conversation_fk_idx').on(t.operatorId, t.conversationId),
    index('note_author_account_idx').on(t.authorAccountId),
  ],
);

// --- webhook_receipt ---------------------------------------------------------

/**
 * Every webhook delivery, written FIRST, before anything is parsed: the
 * provider's event id is its own idempotency key, unique per channel account
 * (a provider's ids are only unique within one of its accounts). A replay
 * conflicts here and ends. `payload` is a raw duplicate of personal data, so
 * it has the shortest retention once a period is set (`payload_purged_at`).
 */
export const webhookReceipt = inbox.table(
  'webhook_receipt',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    channelAccountId: uuid('channel_account_id').notNull(),
    providerEventId: text('provider_event_id').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    signatureOk: boolean('signature_ok').notNull(),
    payload: jsonb('payload'),
    processedAt: timestamp('processed_at', { withTimezone: true, mode: 'date' }),
    error: text('error'),
    payloadPurgedAt: timestamp('payload_purged_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.channelAccountId],
      foreignColumns: [channelAccount.operatorId, channelAccount.id],
      name: 'webhook_receipt_channel_account_fk',
    }).onDelete('restrict'),
    uniqueIndex('webhook_receipt_event_unique').on(t.channelAccountId, t.providerEventId),
    index('webhook_receipt_channel_account_fk_idx').on(t.operatorId, t.channelAccountId),
    index('webhook_receipt_received_idx').on(t.receivedAt),
    /** A purged payload is gone. */
    check('webhook_receipt_purged_check', sql`${t.payloadPurgedAt} is null or ${t.payload} is null`),
  ],
);

// --- ai_turn -----------------------------------------------------------------

/**
 * One turn of the customer assistant (SCRUM-590, `0080_inbox_ai`; plan
 * docs/progress/plans/inbox-ai-build/PLAN.md §A, R1): a durable record that an
 * answer may be owed on a thread, written by the ingest in the delivery's own
 * transaction and run by `job:inbox.ai`.
 *
 * DEBOUNCE. `ai_turn_pending_unique` allows ONE `pending` turn per thread: a
 * second customer bubble moves the pending turn's `trigger_message_id` to the
 * newest message and its `due_at` later, it never adds a turn.
 *
 * THE LEASE, as the send path's (`message.next_attempt_at`): a claim is one
 * UPDATE that moves `pending` (due) or an expired `deciding` to `deciding`,
 * adds one to `attempts` and sets `lease_until` ahead; the model call runs
 * with no transaction open; a process that dies mid-call leaves a lease the
 * next tick retries.
 *
 * NO TEXT (§D.1, §D.5). A turn holds ids, enums, counts and single words —
 * never a prompt, a response, a bubble or a customer line. `reason`,
 * `intent`, `model`, `persona_version` and `kb_version` are each held to one
 * word by CHECK. The assistant's words exist only as `inbox.message` rows
 * (`message_ids`), which the PDPA erasure already reaches; a turn needs no
 * erasure, and stays so the counts add up.
 */
export const aiTurn = inbox.table(
  'ai_turn',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    /** The newest inbound message of the burst this turn answers. */
    triggerMessageId: uuid('trigger_message_id').notNull(),
    state: text('state').$type<AiTurnState>().notNull().default('pending'),
    /** When the turn may be claimed: the debounce's end. */
    dueAt: timestamp('due_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** The burst's first bubble: the debounce never moves `due_at` past this plus its maximum. */
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
    /** Set by a claim; a `deciding` turn past it may be claimed again. */
    leaseUntil: timestamp('lease_until', { withTimezone: true, mode: 'date' }),
    attempts: integer('attempts').notNull().default(0),
    intent: text('intent'),
    action: text('action').$type<AiTurnAction>(),
    certainty: text('certainty').$type<AiCertainty>(),
    language: text('language').$type<AiTurnLanguage>(),
    /** One reason word: `UNSURE`, `GUARD_NUMBER`, `PROVIDER_TIMEOUT`, `STAFF_REPLY`, … */
    reason: text('reason'),
    model: text('model'),
    personaVersion: text('persona_version'),
    kbVersion: text('kb_version'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    cacheReadTokens: integer('cache_read_tokens'),
    latencyMs: integer('latency_ms'),
    /** The `inbox.message` rows the decision wrote, in order. Empty for silence and shadow. */
    messageIds: uuid('message_ids').array().notNull().default(sql`'{}'::uuid[]`),
    ...timestamps,
  },
  (t) => [
    unique('ai_turn_tenant_key').on(t.operatorId, t.id),
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'ai_turn_conversation_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.triggerMessageId],
      foreignColumns: [message.operatorId, message.id],
      name: 'ai_turn_trigger_message_fk',
    }).onDelete('restrict'),
    /** The debounce: one pending turn per thread. */
    uniqueIndex('ai_turn_pending_unique')
      .on(t.conversationId)
      .where(sql`state = 'pending'`),
    /** The job's sweep: what is due, and what holds an expired lease. */
    index('ai_turn_due_idx').on(t.state, t.dueAt),
    /** The daily caps: today's turns of an operator. */
    index('ai_turn_operator_created_idx').on(t.operatorId, t.createdAt),
    index('ai_turn_conversation_fk_idx').on(t.operatorId, t.conversationId),
    index('ai_turn_trigger_message_idx').on(t.operatorId, t.triggerMessageId),
    check('ai_turn_state_check', sql`${t.state} in (${inList(AI_TURN_STATES)})`),
    check('ai_turn_action_check', sql`${t.action} is null or ${t.action} in (${inList(AI_TURN_ACTIONS)})`),
    check(
      'ai_turn_certainty_check',
      sql`${t.certainty} is null or ${t.certainty} in (${inList(AI_CERTAINTIES)})`,
    ),
    check(
      'ai_turn_language_check',
      sql`${t.language} is null or ${t.language} in (${inList(AI_TURN_LANGUAGES)})`,
    ),
    /** A reason is a word, never prose (§D.1). */
    check('ai_turn_reason_check', sql`${t.reason} is null or ${t.reason} ~ ${REASON_WORD}`),
    check('ai_turn_intent_check', sql`${t.intent} is null or ${t.intent} ~ ${INTENT_WORD}`),
    check(
      'ai_turn_version_words_check',
      sql`(${t.model} is null or ${t.model} ~ ${VERSION_WORD})
          and (${t.personaVersion} is null or ${t.personaVersion} ~ ${VERSION_WORD})
          and (${t.kbVersion} is null or ${t.kbVersion} ~ ${VERSION_WORD})`,
    ),
    check(
      'ai_turn_counts_check',
      sql`${t.attempts} >= 0
          and (${t.inputTokens} is null or ${t.inputTokens} >= 0)
          and (${t.outputTokens} is null or ${t.outputTokens} >= 0)
          and (${t.cacheReadTokens} is null or ${t.cacheReadTokens} >= 0)
          and (${t.latencyMs} is null or ${t.latencyMs} >= 0)`,
    ),
    /** A claimed turn always says until when it is held. */
    check('ai_turn_lease_check', sql`${t.state} <> 'deciding' or ${t.leaseUntil} is not null`),
  ],
);

// --- kb_entry ----------------------------------------------------------------

/**
 * The assistant's knowledge base (SCRUM-590, `0080_inbox_ai`; plan §C): the
 * facts the persona speaks FROM, as marketing approves them, per language.
 * Not the template book: a template is a fixed line sent verbatim.
 *
 * `key` is the grounding id the model cites (`faq.food-outside`); one live
 * row per (operator, key, language, branch). `branch_id` null = both parks.
 * Only `approved` rows reach the model; a RU or TH row still marked
 * `needs_translation` is not sent, its English row is. `archived` is a
 * status here, not an `archived_at`, because it is one of the editor's three
 * states; an archived row frees its key.
 *
 * `source_example_id` is a SOFT link to the `ai_example` it was promoted from
 * (§E): an example is curated content that may be rejected or edited later,
 * and the entry stands on its own once approved.
 */
export const kbEntry = inbox.table(
  'kb_entry',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    /** Null = both parks. */
    branchId: uuid('branch_id').references(() => branch.id, { onDelete: 'restrict' }),
    topic: text('topic').$type<KbTopic>().notNull(),
    key: text('key').notNull(),
    language: text('language').$type<AiContentLanguage>().notNull(),
    /** The question it answers, as a customer would ask it. */
    question: text('question').notNull(),
    /** The approved fact. */
    body: text('body').notNull(),
    status: text('status').$type<KbEntryStatus>().notNull().default('draft'),
    /** Soft link to `inbox.ai_example` — see the table note. */
    sourceExampleId: uuid('source_example_id'),
    updatedByAccountId: uuid('updated_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    approvedByAccountId: uuid('approved_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    needsTranslation: boolean('needs_translation').notNull().default(false),
    ...timestamps,
  },
  (t) => [
    unique('kb_entry_tenant_key').on(t.operatorId, t.id),
    uniqueIndex('kb_entry_key_unique')
      .on(t.operatorId, t.key, t.language, sql`coalesce(${t.branchId}, ${NO_BRANCH})`)
      .where(sql`status <> 'archived'`),
    /** The prompt build: an operator's approved entries. */
    index('kb_entry_lookup_idx').on(t.operatorId, t.status, t.topic),
    index('kb_entry_branch_idx').on(t.branchId),
    index('kb_entry_source_example_idx').on(t.sourceExampleId),
    index('kb_entry_updated_by_idx').on(t.updatedByAccountId),
    index('kb_entry_approved_by_idx').on(t.approvedByAccountId),
    check('kb_entry_topic_check', sql`${t.topic} in (${inList(KB_TOPICS)})`),
    check('kb_entry_language_check', sql`${t.language} in (${inList(AI_CONTENT_LANGUAGES)})`),
    check('kb_entry_status_check', sql`${t.status} in (${inList(KB_ENTRY_STATUSES)})`),
    check('kb_entry_key_check', sql`char_length(${t.key}) <= 80 and ${t.key} ~ ${KB_KEY}`),
    check(
      'kb_entry_length_check',
      sql`char_length(${t.question}) between 1 and 200 and char_length(${t.body}) between 1 and 1200`,
    ),
    /** Approved always says by whom and when. */
    check(
      'kb_entry_approved_check',
      sql`${t.status} <> 'approved' or (${t.approvedByAccountId} is not null and ${t.approvedAt} is not null)`,
    ),
  ],
);

// --- ai_example --------------------------------------------------------------

/**
 * The curated learning loop (SCRUM-590, `0080_inbox_ai`; plan §E, §D.5): a
 * corrected answer a person proposes and marketing approves. Approved
 * examples are written into the prompt; the model's weights never learn.
 *
 * THE DE-IDENTIFICATION RULE, held by `ai_example_approved_check`: an example
 * can only be `approved` with the approver's "contains no personal data"
 * confirmation (`deidentified_confirmed`), and with BOTH source links nulled
 * — an approved example points at no thread and no message. While proposed
 * or rejected it may keep its source links (soft: no foreign key, so the
 * retention purge of a thread is never blocked by an example); the erasure of
 * a contact deletes the unapproved examples sourced from their threads.
 */
export const aiExample = inbox.table(
  'ai_example',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    intent: text('intent').notNull(),
    language: text('language').$type<AiContentLanguage>().notNull(),
    /** The customer's question, edited by staff to remove personal data. */
    customerText: text('customer_text').notNull(),
    /** The reply as it should have been written; may be absent when the verdict is to hand over or stay silent. */
    goodReply: text('good_reply'),
    verdict: text('verdict').$type<AiExampleVerdict>().notNull(),
    /** Soft links to `inbox.message` / `inbox.conversation`; null on an approved example. */
    sourceMessageId: uuid('source_message_id'),
    sourceConversationId: uuid('source_conversation_id'),
    status: text('status').$type<AiExampleStatus>().notNull().default('proposed'),
    proposedByAccountId: uuid('proposed_by_account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'restrict' }),
    approvedByAccountId: uuid('approved_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    deidentifiedConfirmed: boolean('deidentified_confirmed').notNull().default(false),
    ...timestamps,
  },
  (t) => [
    unique('ai_example_tenant_key').on(t.operatorId, t.id),
    /** The prompt build: approved examples, newest first per intent and language. */
    index('ai_example_lookup_idx').on(t.operatorId, t.status, t.intent, t.language),
    /** The erasure: the examples sourced from a subject's threads. */
    index('ai_example_source_conversation_idx').on(t.sourceConversationId),
    index('ai_example_source_message_idx').on(t.sourceMessageId),
    index('ai_example_proposed_by_idx').on(t.proposedByAccountId),
    index('ai_example_approved_by_idx').on(t.approvedByAccountId),
    check('ai_example_intent_check', sql`${t.intent} ~ ${INTENT_WORD}`),
    check('ai_example_language_check', sql`${t.language} in (${inList(AI_CONTENT_LANGUAGES)})`),
    check('ai_example_verdict_check', sql`${t.verdict} in (${inList(AI_EXAMPLE_VERDICTS)})`),
    check('ai_example_status_check', sql`${t.status} in (${inList(AI_EXAMPLE_STATUSES)})`),
    check(
      'ai_example_length_check',
      sql`char_length(${t.customerText}) between 1 and 500
          and (${t.goodReply} is null or char_length(${t.goodReply}) between 1 and 800)`,
    ),
    /** An answer worth learning from says what the answer was. */
    check('ai_example_reply_check', sql`${t.verdict} <> 'should_answer' or ${t.goodReply} is not null`),
    /** The de-identification rule: see the table note. */
    check(
      'ai_example_approved_check',
      sql`${t.status} <> 'approved' or (
            ${t.deidentifiedConfirmed}
            and ${t.approvedByAccountId} is not null
            and ${t.approvedAt} is not null
            and ${t.sourceMessageId} is null
            and ${t.sourceConversationId} is null)`,
    ),
  ],
);

// --- ai_rule -----------------------------------------------------------------

export const AI_RULE_STATUSES = ['draft', 'approved', 'archived'] as const;
export type AiRuleStatus = (typeof AI_RULE_STATUSES)[number];
export const AI_RULE_SOURCES = ['teach', 'manual'] as const;
export type AiRuleSource = (typeof AI_RULE_SOURCES)[number];
export const AI_RULE_CONDITIONS = ['always', 'branch_unknown'] as const;
export type AiRuleCondition = (typeof AI_RULE_CONDITIONS)[number];
export interface AiRuleAskFirst {
  condition: AiRuleCondition;
  question: { en: string; th?: string; ru?: string };
}

/**
 * An operator's behaviour rule for the customer assistant (SCRUM-696,
 * `0096_inbox_ai_rule`): a plain instruction for one intent (or `any`), and
 * optionally a question the assistant asks first. Only `approved` rows reach
 * the prompt; a rule only ADDS a question or an instruction, never a price, a
 * promise or a date (the service refuses those before it writes).
 *
 * `taught_from` keeps the sentence a person typed in the teach chat; `source`
 * says whether the rule came from that chat or the Rules editor. An approved
 * rule edited later is archived with its words kept and replaced by a new row.
 */
export const aiRule = inbox.table(
  'ai_rule',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    /** Null = both parks. */
    branchId: uuid('branch_id').references(() => branch.id, { onDelete: 'restrict' }),
    /** One of the assistant's intents, or 'any'. */
    intent: text('intent').notNull(),
    instruction: text('instruction').notNull(),
    askFirst: jsonb('ask_first').$type<AiRuleAskFirst>(),
    status: text('status').$type<AiRuleStatus>().notNull().default('draft'),
    /** The sentence the person typed in the teach chat. */
    taughtFrom: text('taught_from'),
    source: text('source').$type<AiRuleSource>().notNull().default('manual'),
    updatedByAccountId: uuid('updated_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    approvedByAccountId: uuid('approved_by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    approvedAt: timestamp('approved_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (t) => [
    unique('ai_rule_tenant_key').on(t.operatorId, t.id),
    /** The prompt build: an operator's approved rules. */
    index('ai_rule_lookup_idx').on(t.operatorId, t.status),
    index('ai_rule_branch_idx').on(t.branchId),
    index('ai_rule_updated_by_idx').on(t.updatedByAccountId),
    index('ai_rule_approved_by_idx').on(t.approvedByAccountId),
    check('ai_rule_intent_check', sql`${t.intent} ~ ${INTENT_WORD}`),
    check('ai_rule_status_check', sql`${t.status} in (${inList(AI_RULE_STATUSES)})`),
    check('ai_rule_source_check', sql`${t.source} in (${inList(AI_RULE_SOURCES)})`),
    check(
      'ai_rule_length_check',
      sql`char_length(${t.instruction}) between 1 and 600
          and (${t.taughtFrom} is null or char_length(${t.taughtFrom}) between 1 and 2000)`,
    ),
    check(
      'ai_rule_ask_first_check',
      sql`${t.askFirst} is null or (
            jsonb_typeof(${t.askFirst}) = 'object'
            and ${t.askFirst}->>'condition' in (${inList(AI_RULE_CONDITIONS)})
            and jsonb_typeof(${t.askFirst}->'question') = 'object'
            and char_length(coalesce(${t.askFirst}->'question'->>'en', '')) between 1 and 200)`,
    ),
    /** Approved always says by whom and when (as kb_entry_approved_check). */
    check(
      'ai_rule_approved_check',
      sql`${t.status} <> 'approved' or (${t.approvedByAccountId} is not null and ${t.approvedAt} is not null)`,
    ),
  ],
);

// --- handover_notification (SCRUM-823, `0111_inbox_handover_notification`) ---

/** Where a hand-over notice goes: the OTO App's notifications, or a ping to a phone. */
export const HANDOVER_NOTICE_CHANNELS = ['app', 'whatsapp', 'telegram'] as const;
export type HandoverNoticeChannel = (typeof HANDOVER_NOTICE_CHANNELS)[number];
/** The first notice to the birthday manager on duty, or the one escalation to the GM. */
export const HANDOVER_NOTICE_KINDS = ['notice', 'escalation'] as const;
export type HandoverNoticeKind = (typeof HANDOVER_NOTICE_KINDS)[number];
/**
 * `pending` until a sender takes it; `sent` once the app or the notice sender
 * took it; `failed` when it refused for good; `skipped` when there was nobody
 * to tell (no contact set for the park) — kept so the escalation still runs.
 */
export const HANDOVER_NOTICE_STATES = ['pending', 'sent', 'failed', 'skipped'] as const;
export type HandoverNoticeState = (typeof HANDOVER_NOTICE_STATES)[number];

/**
 * SCRUM-823 (owner, 10 Nov 2026): a hand-over to Birthdays & Events tells a
 * person. One row per notice: the birthday manager on duty at the thread's
 * park (or at every park when the thread has none), through the OTO App and
 * through a WhatsApp or Telegram ping to the manager's phone; and, when nobody
 * has picked the thread up within fifteen minutes, ONE escalation to the GM's
 * contact (`job:inbox.handover_escalation`). The assistant turn that handed
 * the thread over keys the set, so a replayed commit writes nothing twice.
 *
 * No customer text and no full phone number: `target` is the OTO App user id
 * or the number masked to its last four digits; the sender reads the number
 * from the park's setting when it sends.
 */
export const handoverNotification = inbox.table(
  'handover_notification',
  {
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    /** The assistant turn whose hand-over this notice is for. */
    turnId: uuid('turn_id').notNull(),
    /** The park whose contact is told; null when nobody could be named (no contact anywhere). */
    branchId: uuid('branch_id').references(() => branch.id, { onDelete: 'restrict' }),
    /** The category the thread was handed to. */
    destination: text('destination').$type<InboxCategory>().notNull(),
    /** The intent that owned the hand-over (`birthday_advice`, `birthday_details`…). */
    intent: text('intent'),
    kind: text('kind').$type<HandoverNoticeKind>().notNull(),
    channel: text('channel').$type<HandoverNoticeChannel>().notNull(),
    /** An OTO App user id, or a phone masked to its last four digits; null with nobody to tell. */
    target: text('target'),
    state: text('state').$type<HandoverNoticeState>().notNull().default('pending'),
    /** Why a notice was skipped or failed: one upper-case word. */
    errorCode: text('error_code'),
    attempts: integer('attempts').notNull().default(0),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }),
    /** On a notice: when the hand-over was escalated to the GM. */
    escalatedAt: timestamp('escalated_at', { withTimezone: true, mode: 'date' }),
    /** On a notice: when the sweep saw a person take the thread (a staff reply, a person's assignment, handled). */
    pickedUpAt: timestamp('picked_up_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'handover_notification_conversation_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.turnId],
      foreignColumns: [aiTurn.operatorId, aiTurn.id],
      name: 'handover_notification_turn_fk',
    }).onDelete('restrict'),
    /** One notice per hand-over, kind, channel and park: a replayed commit or sweep writes nothing twice. */
    uniqueIndex('handover_notification_once')
      .on(t.operatorId, t.turnId, t.kind, t.channel, sql`coalesce(${t.branchId}, ${NO_BRANCH})`),
    index('handover_notification_conversation_idx').on(t.operatorId, t.conversationId),
    index('handover_notification_turn_idx').on(t.operatorId, t.turnId),
    index('handover_notification_branch_idx').on(t.branchId),
    /** The senders' sweep: what is still to send. */
    index('handover_notification_pending_idx')
      .on(t.createdAt)
      .where(sql`state = 'pending'`),
    /** The escalation sweep: notices nobody has picked up or escalated yet. */
    index('handover_notification_open_idx')
      .on(t.createdAt)
      .where(sql`kind = 'notice' and escalated_at is null and picked_up_at is null`),
    check('handover_notification_kind_check', sql`${t.kind} in (${inList(HANDOVER_NOTICE_KINDS)})`),
    check('handover_notification_channel_check', sql`${t.channel} in (${inList(HANDOVER_NOTICE_CHANNELS)})`),
    check('handover_notification_state_check', sql`${t.state} in (${inList(HANDOVER_NOTICE_STATES)})`),
    check('handover_notification_destination_check', sql`${t.destination} in (${inList(INBOX_CATEGORIES)})`),
    check('handover_notification_intent_check', sql`${t.intent} is null or ${t.intent} ~ ${INTENT_WORD}`),
    check('handover_notification_error_check', sql`${t.errorCode} is null or ${t.errorCode} ~ ${REASON_WORD}`),
    check('handover_notification_target_check', sql`${t.target} is null or char_length(${t.target}) <= 80`),
    /** Sent always says when. */
    check('handover_notification_sent_check', sql`${t.state} <> 'sent' or ${t.sentAt} is not null`),
    check('handover_notification_attempts_check', sql`${t.attempts} >= 0`),
  ],
);

// --- assignment_notice (SCRUM-1089, `0142_inbox_assignment_notice`) ---------

/**
 * Where a seat on a conversation came from, which picks the bell's words:
 * a person's Assign, Add support or Divert (`person`); Set branch seating the
 * park's birthday host (`host`); a person's Move landing on the rule's named
 * person (`move`); a new or placed conversation routed by a rule (`routing`);
 * the assistant's hand-over move (`assistant`); an overdue party deposit
 * re-routed to Birthdays & Events (`deposit`).
 */
export const ASSIGNMENT_NOTICE_SOURCES = ['person', 'host', 'move', 'routing', 'assistant', 'deposit'] as const;
export type AssignmentNoticeSource = (typeof ASSIGNMENT_NOTICE_SOURCES)[number];
/** As the hand-over notices: `pending` until sent, then `sent`, `failed` or `skipped` (with the reason). */
export const ASSIGNMENT_NOTICE_STATES = ['pending', 'sent', 'failed', 'skipped'] as const;
export type AssignmentNoticeState = (typeof ASSIGNMENT_NOTICE_STATES)[number];

/**
 * SCRUM-1089 (owner, 30 Nov 2026: "it should work like a real inbox"): a
 * conversation seated on a PERSON rings that person's OTO App bell. One row
 * per person seat that owes a bell (or was decided not to: `skipped` with the
 * reason), queued in the seat's own transaction and sent after the commit
 * (`services/inbox/assignment-notice.ts`), the hand-over notices' outbox
 * pattern. The row's id is the OTO App notification's id, so a retried send
 * is a replay there; the assignment keys the row, so a replayed request or
 * job writes nothing twice. A team seat, a seat a person gave themself and a
 * seat kept through a Move or Divert write no row.
 *
 * No guest text, name or number: `target` is the OTO App user id; the words
 * are composed when the bell is sent, from the topic, the channel, the park,
 * the time and the colleague who did it.
 */
export const assignmentNotice = inbox.table(
  'assignment_notice',
  {
    /** Also the OTO App notification's id. */
    id: idPk(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operator.id, tenantFk()),
    conversationId: uuid('conversation_id').notNull(),
    /** The seat this bell is for: one bell per assignment. */
    assignmentId: uuid('assignment_id').notNull(),
    /** The person seated (the assignment's account). */
    accountId: uuid('account_id')
      .notNull()
      .references(() => account.id, { onDelete: 'restrict' }),
    slot: text('slot').$type<AssignmentSlot>().notNull(),
    source: text('source').$type<AssignmentNoticeSource>().notNull(),
    /** The person who did it (an Assign, a Move, Set branch); null for routing, the assistant or the deposit sweep. */
    byAccountId: uuid('by_account_id').references(() => account.id, { onDelete: 'restrict' }),
    /** The assignment's own reason (`manual`, `divert`, `auto`, `move`, `reopen`). */
    reason: text('reason').$type<AssignmentReason>().notNull(),
    /** The person went up from a support place to the primary in this same action. */
    promoted: boolean('promoted').notNull().default(false),
    /** The OTO App user id the bell goes to; null when the person has none (`NO_APP_USER`). */
    target: text('target'),
    state: text('state').$type<AssignmentNoticeState>().notNull().default('pending'),
    /** Why a bell was skipped or failed: one upper-case word. */
    errorCode: text('error_code'),
    attempts: integer('attempts').notNull().default(0),
    /** A claimed bell is taken again after this, if its sender died. */
    leaseUntil: timestamp('lease_until', { withTimezone: true, mode: 'date' }),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'date' }),
    ...timestamps,
  },
  (t) => [
    foreignKey({
      columns: [t.operatorId, t.conversationId],
      foreignColumns: [conversation.operatorId, conversation.id],
      name: 'assignment_notice_conversation_fk',
    }).onDelete('restrict'),
    foreignKey({
      columns: [t.operatorId, t.assignmentId],
      foreignColumns: [assignment.operatorId, assignment.id],
      name: 'assignment_notice_assignment_fk',
    }).onDelete('restrict'),
    /** One bell per assignment: a replayed request, retry or job writes nothing twice. */
    uniqueIndex('assignment_notice_once').on(t.operatorId, t.assignmentId),
    /** The conversation's bells, by when they were written (one event, one bell: the hand-over's cover). */
    index('assignment_notice_conversation_idx').on(t.operatorId, t.conversationId, t.createdAt),
    index('assignment_notice_account_idx').on(t.accountId),
    index('assignment_notice_by_account_idx').on(t.byAccountId),
    /** The senders' sweep: what is still to send. */
    index('assignment_notice_pending_idx')
      .on(t.createdAt)
      .where(sql`state = 'pending'`),
    check('assignment_notice_slot_check', sql`${t.slot} in (${inList(ASSIGNMENT_SLOTS)})`),
    check('assignment_notice_source_check', sql`${t.source} in (${inList(ASSIGNMENT_NOTICE_SOURCES)})`),
    check('assignment_notice_reason_check', sql`${t.reason} in (${inList(ASSIGNMENT_REASONS)})`),
    check('assignment_notice_state_check', sql`${t.state} in (${inList(ASSIGNMENT_NOTICE_STATES)})`),
    check('assignment_notice_error_check', sql`${t.errorCode} is null or ${t.errorCode} ~ ${REASON_WORD}`),
    check('assignment_notice_target_check', sql`${t.target} is null or char_length(${t.target}) <= 80`),
    /** A bell still to send always names who it goes to. */
    check('assignment_notice_pending_target_check', sql`${t.state} <> 'pending' or ${t.target} is not null`),
    /** Sent always says when. */
    check('assignment_notice_sent_check', sql`${t.state} <> 'sent' or ${t.sentAt} is not null`),
    check('assignment_notice_attempts_check', sql`${t.attempts} >= 0`),
  ],
);
