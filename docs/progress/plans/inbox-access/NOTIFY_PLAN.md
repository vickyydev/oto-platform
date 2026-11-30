# SCRUM-1089 plan: Inbox alerts. An assigned chat rings the bell, and unread counts show on the launcher tile and the browser tab

Code read on branch `lane/inbox-access-20261130` (tip `658033c75`, cut from origin/main `b5c6af872`).
On 30 Nov origin/main had not moved, so no rebase was needed. This is a plan only: nothing has been
built, run, pushed to main or deployed. The audits and the held SCRUM-1087 lane this plan builds on
are on branch `docs/inbox-access-20261130`, in the same folder: `AUDIT_NOTIFICATIONS.md`, `PLAN.md`,
`CODE.md` and `RESULT.md`.

## 1. The goal, in the owner's words (30 Nov 2026)

> "yes, it should work like a real inbox with real features like a professional organization would have"

This answers question 8 of `PLAN.md` §7 with yes:
1. **A chat assigned to a person rings that person's HR app (OTO App) bell.**
2. **The launcher's Inbox tile shows the person's unread count.**
3. **The Inbox browser tab shows the count in its title.**

All three use the same count as the till's Messages badge (SCRUM-1087 C4, held on this branch).
Nothing is ever sent to a guest. A bell is a row in a staff member's own HR app bell, and nothing else.

## 2. What exists today (from the code)

| Piece | Where | What it does now |
|---|---|---|
| Person seats (assignments) | `apps/api/src/services/inbox/actions.ts` `seatSlots` :274-318, called by `setPrimary` :438, `addSupport` :545 and `divert` :640 | Inserts `inbox.assignment` rows and `assigned` timeline pills. Tells nobody |
| Automatic seats | `apps/api/src/services/inbox/router.ts` `routeConversation` :177 (insert :257). Called by new-chat ingest (`ingest.ts:764`), placement of a held general chat (`placement.ts:140`), a person's Move (`actions.ts:761`), the assistant's hand-over move (`ai-engine.ts:1293`) and an overdue party deposit (`party-deposit.ts:1435`) | Seats the routing rule's team, or the rule's named person (`primaryKind='account'`) and its backup (`autoAddBackup`). Tells nobody |
| Demo seats | `simulator.ts:361` | Demo fixture data only. Out of scope |
| Who assigned | `inbox.assignment.assigned_by_kind` (`account`, `system` or `ai`) and `assigned_by_account_id`; `reason` (`auto`, `manual`, `divert`, `move` or `reopen`) | This data is enough to tell "your own assignment" apart from others |
| HR app bell, platform side | `apps/api/src/services/otoapp-directory.ts` `notify` :617, body type :217. The app exists as `app.otoAppDirectory` (`app.ts:246`) | `POST /api/directory/notifications` with the platform's own id. The **same id again is a replay** (one row) |
| HR app bell, HR app side | `apps/oto-app/server/directory/notificationRoutes.ts`; bell `client/src/components/notification-bell.tsx` (label "Inbox" for `inbox_handover` :49, polled every 30 s :66-72); tap target `client/src/lib/notification-target.ts:14-17` | A `notifications` row of type `inbox_handover`. Tapping it opens the launcher at `#resume=inbox&to=/?c=<conversation>`, and the launcher opens the Inbox at that chat (`apps/launcher/src/pages/Landing.tsx:161-206`, after a sign-in if needed). A pay-only or switched-off login gets 409 |
| Platform account to HR user | `core.app_identity` (`packages/db/src/schema/tenancy.ts:471`), `app='oto_app'`, `external_user_id` | The only way to name a person's HR user from their platform account |
| Existing outbox pattern | `inbox.handover_notification` + `handover-notice.ts` (queued in the hand-over's transaction :211; `deliverHandoverNotices` :346 with claim, lease, 3 tries and replay-safe ids; run after each AI tick `ai-engine.ts:2415` and in the every-minute `job:inbox.handover_escalation`, `services/jobs.ts:1096-1102`) | Birthdays advice hand-overs only, to the park's named contact |
| Till badge (held, C4) | `apps/pos/src/hooks/useInboxAttention.ts`, `apps/pos/src/api/inbox.ts`; used at `StationHeader.tsx:115,287,295` and `MobileShell.tsx:116` | Counts the rows of `GET /inbox/conversations?tab=team&unread=true&replyable=true&limit=100` every 60 s, only while signed in, unlocked, allowed and visible. 401/403/423 stops it. Shows "99+" from 100 |
| The rule behind that call | `apps/api/src/services/inbox/read.ts`: `inTabSql('team')` :75 (not handled), `replyableSql` :217 (the chat's number can take a reply, so till notices are left out), `hasUnreadSql` :206 (a guest line after the viewer's own read marker, or any guest line before a first read); `visibleConversationsSql` (`read-visibility.ts:92`: operator fence, not cleared, the per-person limits, then operator, branch, team-department or own-seat visibility) | One SQL rule. But the list call also reads rows, tab counts, Ready-to-book and topic counts: six reads to get one number |
| Launcher Inbox tile | `apps/launcher/src/suite/apps.ts:146-155`, `components/AppTile.tsx`, drawn at `pages/Landing.tsx:133` | Shows only whether the person has access. No count |
| Inbox tab title | `apps/inbox/index.html:6` reads `OTO Inbox`; nothing in `apps/inbox/src` sets `document.title` | Static. The list refreshes every 30 s only while the tab is visible (`Workspace.tsx:34`, :408-418) |
| A live stream | `apps/api/src/routes/stations.ts:719` (server-sent events) | For a paired station display, keyed to the device. Nothing streams per person |

## 3. Exact behaviour

### 3.1 The bell for an assignment

**Who gets a bell.** A **person** who is newly given a seat on a chat, either as the primary (owner) or as
a support. A seat given to a **team** rings nobody, because the team's members see it in their count
(§3.2). Ringing a whole team would flood the bell.

**The rules**, in the order they are checked:

1. **No bell for your own assignment.** If `assigned_by_kind='account'` and `assigned_by_account_id`
   is the person being seated ("take it", or a manager putting themself on), no bell row is written.
2. **One bell per assignment.** A bell row is keyed to the assignment's id (a unique index), and the
   HR app notification uses the bell row's id. A retried send, a replayed request (the action routes
   already return the stored answer for a repeated `Idempotency-Key`) or a replayed job writes nothing
   twice in either system.
3. **Bells for re-assignment.** Each new person seat is a new assignment, so it rings again: A to B
   rings B, then B to C rings C, and giving it back to A later rings A again.
4. **No bell for keeping a seat.** If the same person held an active seat on the same chat just before
   the same action (released by that action at the same instant, as in a Move that re-routes the
   same named person, or a Divert that moves the old primary into a support place), they get no
   bell. One exception: **going up from support to primary rings**, with the "now yours" words,
   because the chat has become theirs.
5. **No bell to the person taken off.** The chat leaves their My Inbox. That is enough.
6. **Automatic seats ring too.** A routing rule that names a person (and its backup) and the
   assistant's hand-over move that lands on a named person both ring. The words name the routing or
   the assistant, not a colleague.
7. **Checked again at send time.** If the seat was released before the bell went (re-assigned within
   seconds), the bell is recorded `skipped NO_LONGER_ASSIGNED`. If the chat was marked handled, it is
   recorded `skipped HANDLED`. If the same person's HR bell for the same chat was already rung by a
   Birthdays advice hand-over in the same minute (`inbox.handover_notification`, channel `app`, the
   same HR user), it is recorded `skipped COVERED_BY_HANDOVER`, so nobody gets two bells for one event.
   A bell that has already been delivered is never taken back.
8. **People who cannot be rung.** No `core.app_identity` for `oto_app`: `skipped NO_APP_USER`. The HR
   app answers 409 (pay only or switched off): `skipped RECIPIENT_HELD`. The HR app answers 404:
   `failed RECIPIENT_NOT_FOUND`. A 5xx, 429 or no answer is retried 3 times, then `failed`. In every
   case the person still sees the chat in their counts.
9. **Test chats** (the simulator or the Twilio sandbox line, `isTestLine`) ring with " (test chat)"
   added to the title (decision D6).

**The words.** They never include the guest's name, number or words. They name the colleague who did
it, the topic, the channel, the park and the time (park clock, `Asia/Bangkok` when the chat has no
park). The HR app type stays `inbox_handover`, which the bell already labels "Inbox", so the HR app
needs no change.

| What happened | Title | Body |
|---|---|---|
| A person made you primary (`manual`) | Inbox: a conversation was assigned to you | Nok assigned you a General conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox to reply. |
| A person added you as support | Inbox: you were added to a conversation | Nok added you to help on a General conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox. |
| Divert passed it to you (the backup) | Inbox: a conversation was passed to you | Nok passed you a General conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox to reply. |
| You went up from support to primary | Inbox: a conversation is now yours | Nok made you the owner of a General conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox to reply. |
| A routing rule seated you on a new chat (`system`) | Inbox: a new conversation is yours | A new General conversation on WhatsApp (HKT Central) was routed to you at 14:05. Open it in the Inbox to reply. |
| A routing rule added you as backup | Inbox: you are the backup on a new conversation | A new General conversation on WhatsApp (HKT Central) has you as backup, from 14:05. Open it in the Inbox. |
| A person's Move re-routed it to you | Inbox: a conversation was moved to you | Nok moved a General conversation on WhatsApp (HKT Central) and it was routed to you at 14:05. Open it in the Inbox to reply. |
| The assistant's hand-over seated you (`ai`) | Inbox: the assistant handed you a conversation | The assistant handed you a Birthdays & Events conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox to reply. |

- Topic names: Birthdays & Events, General, Marketing, GM. Channel names: WhatsApp, Instagram,
  Facebook, LINE, Telegram, web form.
- The colleague's name comes from their employee record (as the Inbox's chips show it). With no
  name, it says "A manager".
- Limits: a title is at most 200 characters and a body at most 1000 (the HR app's schema).

**Where it opens.** Tapping the bell runs the existing `notificationTarget` and opens the launcher at
`#resume=inbox&to=/?c=<conversation id>`. The launcher signs the person on to the Inbox at that chat
(or asks them to sign in first, then continues). Opening the chat moves their read marker, so the
counts below drop. The HR bell row itself stays until it is read in the HR app (see the proposals
list, item 6).

**How it is delivered (an outbox, the same pattern as the hand-over notices):**
- **Queued in the assignment's own transaction.** One helper,
  `queueAssignmentNotices(tx, { operatorId, conversationId, seats, at })`, is called from `seatSlots`
  and from `routeConversation` after their inserts. It applies rules 1, 4 and 6 and writes `pending`
  rows. Team seats, own seats and kept seats write nothing.
- **Sent after the commit.** `deliverAssignmentNotices(db, deps, now)` claims rows the way
  `deliverHandoverNotices` does (skip-locked, a 2-minute lease, 3 tries, batches of 25). It applies
  rules 7 and 8 at send time, and calls `directory.notify({ id: row.id, recipientUserId,
  title, body, referenceType: 'inbox_conversation', referenceId })`. It runs:
  1. straight after the commit of the four person-action routes in `routes/inbox-actions.ts`
     (primary, support, divert, move), not awaited by the response, with errors logged, so the bell
     arrives in about a second;
  2. at the end of each `job:inbox.ai` tick, beside `deliverHandoverNotices` (`ai-engine.ts:2415`);
  3. inside the existing every-minute `job:inbox.handover_escalation`, whose detail gains the
     assignment counts. This is the safety net for new-chat routing and for anything the first two
     missed.

  No new job and no new environment variable.

### 3.2 The unread count: one rule for the till badge, the launcher tile and the tab title

**The rule.** The count is the number of **conversations** (not messages) that:
- the person can see (`visibleConversationsSql`: their teams, parks, operator-wide reading, or a
  seat they hold, inside their per-person category and channel limits);
- are still active (not handled);
- can take a reply (`replyableSql`, which leaves out till check-in notices);
- have at least one guest line after the person's own read marker (`hasUnreadSql`).

It is counted up to 100. Each surface shows "99+" from 100, and nothing at 0. This is exactly what
the held till badge counts today. It is the Team tab with the Unread filter and "Hide till notices"
on, so the number matches what the person sees there.

**One slim call.** A new `GET /inbox/attention` (in `routes/inbox-read.ts`, service
`inboxAttention(db, viewer)` in `services/inbox/read.ts`) answers `{ unread: number }` (0 to 100)
from **one** query:

```
select count(*) from (select 1 from inbox.conversation where <visible> and status <> 'handled'
  and <replyable> and <has unread> limit 100) t
```

- It uses the same `inboxCaller(req, 'inbox:conversation:read')` door as the list. Without Inbox
  reading anywhere in the operator it answers 403, and every surface then shows nothing.
- It is read-only: no audit, no idempotency.
- It sends `Cache-Control: no-store`.
- It is indexed by `message_thread_idx` (conversation, created_at) and the conversation indexes.
- The till's hook moves to it from the six-read list call. The rule does not change, and a parity
  test pins the two.

**Known consequence (stated, not changed).** Before a person's first read of a chat, every guest line
in it counts. Owners and operator-wide readers can see every park, so they will see large numbers
(staging today: 49 for a reception seat, "99+" for operator-wide) until they read or the chats are
handled. See decision D9, and item 4 of the proposals list.

### 3.3 Where the count shows

| Surface | How | When it reads | Stops |
|---|---|---|---|
| **Till** Messages button (held C4) | Same `UnreadBadge`, same place. `apps/pos/src/api/inbox.ts` calls `/inbox/attention` instead of the list | At once, then every 60 s, while signed in, unlocked, allowed and visible; also on coming back to the front | 401/403/423 until the next unlock or sign-in |
| **Launcher** Inbox tile | A red count bubble on the corner of the tile's icon ("3", or "99+"), and the tile's label reads "Open Inbox, 3 unread" for screen readers. Nothing at 0. The other tiles and the launcher's own title are unchanged | At once, then every 60 s, only while the launcher is signed in, unlocked, visible and the person holds `inbox:conversation:read`; also on coming back to the front (once per 15 s at most) | 401/403/423 until the session changes. Hidden page: no reads |
| **Inbox tab title** | `document.title` = `(3) OTO Inbox`, `(99+) OTO Inbox`, or `OTO Inbox` at 0. It keeps the page's existing name (decision D10) | Visible: with the existing 30 s refresh tick. Hidden: **only** the count, every 60 s, so the title moves while the person works in another tab. Again at once after the person reads a chat (the `markRead` success at `Workspace.tsx:393`) and after any write | 401/403/423: the plain title, no more reads until the session changes |
| **HR app bell** | Unchanged: the bell's own unread count, polled every 30 s by the HR app | as today | as today |

**Live-update method and limits.** This uses a modest poll of the slim call, not a stream.
- The only stream today is the station display stream, which is keyed to a device and not to a
  person. A per-person stream would have to fan every conversation change out through each viewer's
  visibility rule, which is too large for this ticket.
- Limits:
  - no surface reads more often than every 30 s;
  - a back-to-the-front read happens at most once per 15 s;
  - a failed read (network or 5xx) keeps the last count and doubles the wait up to 5 minutes, and
    resets on success;
  - a refusal stops the reads.
- Load, worst case: the 50 staff with the Inbox on staging, each with a till, a launcher and an
  Inbox tab open (about 4 reads a minute each), is about 200 single-count queries a minute, or about
  3 a second. In practice it is far less, because hidden launchers and locked tills do not read.
- The shared constants live in `packages/shared/src/inbox.ts`: `INBOX_ATTENTION_CAP = 100`,
  `INBOX_ATTENTION_POLL_MS = 60_000`, `INBOX_ATTENTION_MIN_MS = 30_000`, `inboxBadgeLabel(n)` and
  `inboxTitle(base, n)`. All three apps use them, so "99+" and the cadence cannot drift apart.

## 4. Decisions for the owner (my recommendation first; nothing is built until he says go)

| # | Decision | Recommended | Alternative |
|---|---|---|---|
| D1 | Who a bell goes to | A person given a seat, primary or support. Never a whole team | Primary only |
| D2 | Your own assignment | No bell (the brief) | — |
| D3 | Re-assignment | Every new person seat rings. Keeping a seat through a Move or Divert does not. Going up from support to primary rings | Ring on every seat, including kept ones |
| D4 | The person taken off | No bell | A "taken off" bell |
| D5 | Automatic seats (a routing rule naming a person, the assistant's hand-over) | Ring, worded as routing or the assistant | Only manual assignments ring |
| D6 | Test chats (simulator, sandbox line) | Ring, with "(test chat)" in the title, the same as the "(simulator test)" deposit bell | Never ring on a test chat (then a staging proof needs a manual test bell) |
| D7 | Words | As in §3.1: no guest name, number or words | Add the guest's first name |
| D8 | How bells are kept | A small outbox table, `inbox.assignment_notice`: a migration, with retries and a record of every bell | No migration: ring once straight after the commit and record an audit row (like `ringBirthdayManager`); a bell is lost if the HR app is down at that moment |
| D9 | One count everywhere, including the large numbers for owners and first-time readers | Yes, as in §3.2 | Owners count only their own seats plus chats with no one on them |
| D10 | Tab title | `(3) OTO Inbox` (keeps the page's name) | `(3) Inbox` |
| D11 | Launcher tile | A red count bubble on the Inbox tile only | Also put the count in the launcher's tab title |
| D12 | When it lands | Together with, or right after, the held SCRUM-1087 lane, on the owner's word, never during a park test session | Separately, later |

**Read-only checks before the staging proof** (counts only, through the existing read-only job
pattern):
- how many of the 50 Inbox staff have a `core.app_identity` for `oto_app` (the ones without it get no bell);
- that the directory key holds `notifications:write`. It failed `OTOAPP_SCOPE_REQUIRED` on 10 Nov, and
  two `inbox_handover` bells were delivered on 23 Nov, which suggests it was fixed;
- how many active routing rules name a person (`primary_kind='account'` or `backup_account_id`).

## 5. Files to change

**Shared and database**
- `packages/shared/src/inbox.ts`: the attention constants and label/title helpers;
  `InboxAttentionSchema` (`{ unread: int 0..100 }`).
- `packages/db/src/schema/inbox.ts`: the `assignmentNotice` table (`inbox.assignment_notice`).
  - Columns: `id` (also the HR notification id), `operator_id`, `conversation_id`, `assignment_id`
    (**unique**), `account_id`, `slot`, `by_kind`, `by_account_id`, `reason`, `promoted`, `target`
    (HR user id or null), `state` (`pending`, `sent`, `failed` or `skipped`), `error_code`,
    `attempts`, `sent_at` and timestamps.
  - Composite foreign keys to conversation and assignment, an index on every foreign key, a partial
    index on pending rows, and CHECKs in the style of `handover_notification`.
- `packages/db/migrations/0142_inbox_assignment_notice.sql` (the next free number after any rebase)
  plus the journal entry. An undo file if `migrations/undo/README.md` asks for one. Forward-only.

**API**
- `apps/api/src/services/inbox/read.ts`: `inboxAttention`.
- `apps/api/src/routes/inbox-read.ts`: `GET /inbox/attention` (zod response, description,
  `dynamicPermission`).
- `apps/api/src/services/inbox/assignment-notice.ts` (new): `queueAssignmentNotices`,
  `deliverAssignmentNotices`, `assignmentNoticeWords`, the skip codes.
- `apps/api/src/services/inbox/actions.ts`: `seatSlots` queues. `setPrimary`, `addSupport` and
  `divert` pass the seats held before the action, for rule 4.
- `apps/api/src/services/inbox/router.ts`: `routeConversation` queues for person seats.
- `apps/api/src/routes/inbox-actions.ts`: the after-commit delivery kick on primary, support, divert
  and move.
- `apps/api/src/services/inbox/ai-engine.ts`: deliver beside `deliverHandoverNotices` (:2415).
- `apps/api/src/services/jobs.ts`: the every-minute hand-over job also delivers assignment notices,
  and its detail counts them.
- `packages/api-types`: regenerated with `pnpm api-types:generate` (a new route).

**Till** (on top of the held C4)
- `apps/pos/src/api/inbox.ts`: `attention()` reads `/inbox/attention`.
- `apps/pos/src/hooks/useInboxAttention.ts`: the shared constants and the backoff.

**Launcher**
- `apps/launcher/src/api/platform.ts`: `inboxApi.attention()`, typed from `@oto/api-types`.
- `apps/launcher/src/suite/useInboxAttention.ts` (new).
- `apps/launcher/src/components/AppTile.tsx`: an optional `badge` prop.
- `apps/launcher/src/pages/Landing.tsx`: passes the count to the `inbox` tile.

**Inbox**
- `apps/inbox/src/api/inbox.ts`: `attention()`.
- `apps/inbox/src/hooks/useAttentionTitle.ts` (new).
- `apps/inbox/src/components/Workspace.tsx`: uses the hook, and re-reads after `markRead` and after
  writes.

**Not changed:** `apps/oto-app` (the HR app's bell, route and type are reused as they are), the till's
look, and the hand-over notices.

## 6. Tests

New:
- `packages/shared`: `inboxBadgeLabel` (0, 1, 99, 100 gives "99+") and `inboxTitle`.
- `apps/api/test/s1089-inbox-attention.test.ts` (embedded Postgres). Cases:
  - parity with `GET /inbox/conversations?tab=team&unread=true&replyable=true&limit=100` for the same viewer;
  - a handled chat is left out, and so is a till-notice chat (`can_reply=false`);
  - the read marker moves the count;
  - team, park and own-seat visibility, and the per-person limits;
  - 403 without Inbox reading;
  - the cap of 100.
- `apps/api/test/s1089-assignment-notice.test.ts` (embedded Postgres, a fake directory). Cases:
  - a manual primary rings once, with these words;
  - your own assignment writes nothing;
  - support uses the support words;
  - replacing the primary rings only the new person;
  - Divert rings the backup and not the old primary;
  - going up from support to primary rings with "now yours";
  - a Move that re-seats the same person writes nothing;
  - a routing rule naming a person rings with the routing words, and its backup too;
  - the assistant's move rings with the assistant words;
  - a team seat writes nothing;
  - a replayed `Idempotency-Key` gives one row, and a second delivery is a replay with the same id;
  - re-assigning the chat back later rings again;
  - released or handled before sending gives a skip;
  - a Birthdays advice notice to the same HR user gives `COVERED_BY_HANDOVER`;
  - no `app_identity` gives `NO_APP_USER`, HR 409 gives `RECIPIENT_HELD`, and 5xx three times gives `failed`;
  - a test chat's title says "(test chat)";
  - no guest name, number or words appear in any title or body;
  - zero outbound guest messages are written by any of it.
- `apps/launcher/test/s1089-inbox-badge-dom.test.tsx`. Cases:
  - the bubble shows "3" and "99+", and nothing at 0;
  - no read without `inbox:conversation:read`;
  - reading stops on 423;
  - a read on coming back to the front;
  - no reads while hidden.
- `apps/inbox/test/title-1089.test.ts`. Cases:
  - the title at 0, 3 and 100;
  - count-only reads every 60 s while hidden;
  - a re-read after `markRead`;
  - a refusal gives the plain title and stops.

Updated: `apps/pos/test/s1087-inbox-attention.test.ts` (the new path, the backoff).

Neighbours to run: `inbox-actions.test.ts`, `inbox-ai-handover-notice.test.ts`, `inbox-read.test.ts`,
`route-write-conformance.test.ts`, the router and placement suites, the job registry tests, and the
`packages/api-types` seam walker.

**Gates** (unpiped or with `pipefail`, in the worktree):
- typecheck of every touched package through its own script: `packages/shared`, `packages/db`,
  `apps/api`, `packages/api-types`, `apps/pos` (app, tests, server), `apps/launcher`, `apps/inbox`;
- eslint on the changed files;
- the tests above;
- `pnpm api-types:check`;
- the `apps/api` text-pin tests (`apps/api/test/*review*`), because the till changes;
- the till e2e smoke spec (`apps/pos` `e2e`), because the till changes;
- migrations applied from empty twice (the embedded Postgres runs).

## 7. How it is proved on staging (only after the owner's go, and outside a park test session)

On a desktop browser, as the demo reception login (platform-made, not a real person) and one
operator admin:
1. Inject one inbound line, "ZZ TEST 1089", on the hkt-central simulator, with no birthday or deposit
   words. The tab title, the launcher tile and the till badge each rise by 1 within 60 s.
2. The admin assigns it to the demo login. Exactly one HR bell appears for the demo login, worded as
   in §3.1. Tapping it opens the Inbox at that chat. Reading the chat brings all three counts back.
3. The demo login assigns it to itself: no bell. The admin re-assigns it to someone else and back:
   one new bell each time.
4. A read-only count before and after: `inbox.assignment_notice` by state, no `inbox_handover` bell to
   anyone else, and 0 outbound guest lines.
5. Clean up: mark the chat handled, and remove any proof grant.

Screenshots show only counts, titles and the ZZ TEST row, with names masked. Jira SCRUM-1089 gets a
plain-language comment at each stage. It moves to Deployed only with a staging picture, and never to
Done.

## 8. What a professional team inbox has that ours lacks (PROPOSAL, not built)

Ranked by what it would change for the park. Each line was checked against the code.

1. **Desktop notification and a sound for a new chat or a reply on your chat**, as an opt-in per
   person. There is no `Notification`, no audio and no service worker anywhere in `apps/inbox` or the
   HR app.
2. **Response-time targets with a warning** (for example "General: reply within 10 min"). The
   `sla_breached` timeline kind exists in the schema, but nothing writes it. Only the Birthdays
   advice 15-minute escalation exists.
3. **Collision warning** ("Nok is viewing or replying to this chat"). There is no staff presence or
   typing signal, so two people can answer the same family.
4. **Mark all read and bulk actions** (assign, move, handle many at once). None exist. This matters
   because a first-time reader starts with every old guest line unread.
5. **Phone push for staff on the floor** (web push or the HR app as an installed app). The HR bell is
   only seen when the HR app is open; it is polled, never pushed.
6. **Bell read-sync**: opening the chat in the Inbox does not clear the HR bell for it.
7. **Snooze or "remind me at 4 pm"** on a chat. None exists.
8. **"Seen by" per colleague.** Per-person read markers exist (`participant.last_read_message_id`),
   but they are never shown to others.
9. **Shift-aware and fair assignment** (round robin, least busy, skip people who are off shift).
   Routing names a team or a fixed person. The HR app's shifts are not consulted.
10. **Mentions and internal notes** ("@Nok, can you check the cake?"). The `inbox.note` table is
    reserved and forbidden by the IT Brief, so this needs the owner's word first.
11. **Personal quick replies.** Shared templates exist (Templates dialog, `inbox:template:manage`).
    Personal snippets do not.
12. **A daily summary for managers** (chats waiting, slowest replies). The dashboard has the numbers,
    but nothing is sent.
13. **Satisfaction rating after a chat is handled.** None exists. It would send to guests, so it is
    for the owner only.
