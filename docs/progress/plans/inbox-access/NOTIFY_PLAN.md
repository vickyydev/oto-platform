# SCRUM-1089 plan: Inbox alerts. An assigned chat rings the bell, and unread counts show on the launcher tile and the browser tab

Code read on branch `lane/inbox-access-20261130` (code tip `658033c75`, cut from origin/main `b5c6af872`).
On 30 Nov origin/main had not moved, so no rebase was needed. This is a plan only: nothing has been
built, run, pushed to main or deployed. The audits and the held SCRUM-1087 lane this plan builds on
are on branch `docs/inbox-access-20261130`, in the same folder: `AUDIT_NOTIFICATIONS.md`, `PLAN.md`,
`CODE.md` and `RESULT.md`. How the whole branch lands (SCRUM-1087 now, SCRUM-1089 once built) is in
`LANDING.md`, next to this file.

**Built (30 Nov, evening), on the owner's go.** The decisions are recorded in §4; the commits, the gates
and where the build differs from this text are in `LANDING.md` §3. Nothing is on main or deployed.

**Review round (30 Nov, night).** Three changes after the code review, each with tests (`LANDING.md` §3):
- **Rule 6 and the count now need the Inbox app door too** (`app:inbox:access`), as `GET /inbox/me`
  and the hand-off into the Inbox do. A login that reads the Inbox but cannot open it gets no bell,
  `GET /inbox/attention` answers it 403, and the till and the launcher do not ask.
- **Rule 8 now spans the assistant's first turn** (D14, extended by the lead): a new chat's routing
  bell waits while the assistant's turn on that chat is open, at most three minutes, and the
  Birthdays advice hand-over covers any earlier pending bell to the same person on that chat, not
  only one written in its own transaction. A new Birthdays & Events chat routed to the birthday
  manager and then handed over by the assistant is one bell to them, not two.
- **Three pieces of wiring are now tested directly:** the Inbox workspace feeding the tab title, the
  launcher page giving the count to the Inbox tile only, and the overdue-deposit sweep's own lookup
  of the birthday manager.

**Second version (30 Nov, evening).** Every rule below was checked again against the code it names.
What changed from the first version:
- A bell goes only to someone who can open the chat. It is checked when the bell is written and
  again when it is sent (§3.1 rule 6).
- One event never rings the same person twice. The overdue-deposit bell and the Birthdays advice
  hand-over bell each cover the assignment bell to the same person. This is decided when the rows
  are written, never by which bell happens to be sent first (rule 8).
- Set branch's birthday host is a fifth way a person is seated. It has its own words, and nobody
  is rung for their own action (§2, rules 1 and 7).
- On a test chat, only a seat made by a person rings (rule 11; decision D6 changed).
- The tests now prove each of these rules (§6).
- The Inbox tab takes its count from its own list answer while it is visible, and the extra reads
  after a click are limited (§3.3).
- Two new questions for the owner: D13 and D14 (§4).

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
| Person seats (assignments) | `apps/api/src/services/inbox/actions.ts` `seatSlots` :274-318. Called by `setPrimary` (:490), `addSupport` (:567), `divert` (:679) and **`setBranch` (:893)** | Inserts `inbox.assignment` rows and `assigned` timeline pills. Tells nobody. `setBranch` seats the park's birthday host as support with `assigned_by_kind='system'` and no `assigned_by_account_id`, although a person pressed the button |
| Automatic seats | `apps/api/src/services/inbox/router.ts` `routeConversation` :177 (insert :257). Called by new-chat ingest (`ingest.ts:764`), placement of a held general chat (`placement.ts:140`), a person's Move (`actions.ts:761`), the assistant's hand-over move (`ai-engine.ts` `aiMove` :1231, from `executeRouting` :1498) and an overdue party deposit (`party-deposit.ts` `handOverOne` :1387, routing at :1435 `by: 'ai'`) | Seats the routing rule's team, or the rule's named person (`primaryKind='account'`) and its backup (`autoAddBackup`). Tells nobody. A named person is checked only for `account.status='active'` (:212-237), not for Inbox reading |
| Who may be seated | `actions.ts` `inboxPerson` :342-368; `access.ts` `assertInboxPolicy` :41, called at `actions.ts:467` | `inboxPerson` checks that the person reads the Inbox somewhere in the operator. `assertInboxPolicy` checks the person **acting**, not the person being seated, and `addSupport` has no policy check. A person's own category and channel limits (`inboxPolicyAllowsSql`) sit inside the visibility fence (`read-visibility.ts:93`), so a seat does not make the chat visible to them. Today a seat can be held by someone who gets 404 when they open the chat |
| Demo seats | `simulator.ts:361` | Demo fixture data only. Out of scope |
| Who assigned | `inbox.assignment.assigned_by_kind` (`account`, `system` or `ai`) and `assigned_by_account_id`; `reason` (`auto`, `manual`, `divert`, `move` or `reopen`) | Enough to tell "your own assignment" apart, except for the Set branch host seat (see above) |
| HR app bell, platform side | `apps/api/src/services/otoapp-directory.ts` `notify` :617, body type :217. The app exists as `app.otoAppDirectory` (`app.ts:246`) | `POST /api/directory/notifications` with the platform's own id. The **same id again is a replay** (one row) |
| HR app bell, HR app side | `apps/oto-app/server/directory/notificationRoutes.ts`; bell `client/src/components/notification-bell.tsx` (label "Inbox" for `inbox_handover` :49, polled every 30 s :66-72); tap target `client/src/lib/notification-target.ts:14-17` | A `notifications` row of type `inbox_handover`. Tapping it opens the launcher at `#resume=inbox&to=/?c=<conversation>`, and the launcher opens the Inbox at that chat (`apps/launcher/src/pages/Landing.tsx:161-206`, after a sign-in if needed). A pay-only or switched-off login gets 409 |
| Platform account to HR user | `core.app_identity` (`packages/db/src/schema/tenancy.ts:471`), `app='oto_app'`, `external_user_id` | The only way to name a person's HR user from their platform account |
| Existing outbox pattern | `inbox.handover_notification` + `handover-notice.ts` (queued in the hand-over's transaction :211; `deliverHandoverNotices` :346 with claim, lease, 3 tries and replay-safe ids; run after each AI tick `ai-engine.ts:2415` and in the every-minute `job:inbox.handover_escalation`, `services/jobs.ts:1096-1102`) | Birthdays advice hand-overs only, to the park's named contact. `queueHandoverNotices` runs in the same transaction as the assistant's routing, after it (`executeRouting` :2175, then :2259, the same `at`). It skips only the Twilio test line (`handover-notice.ts:91-96`, :215) |
| Overdue deposit bell | `party-deposit.ts` `ringBirthdayManager` :1114, called at :1330 after `handOverOne` commits | Rings the park's `birthday_manager_contact.appUserId` straight away, with an id derived from the request. Writes an audit row only, no outbox row. It also rings on simulator chats (`AUDIT_NOTIFICATIONS.md` G7) |
| Till badge (held, C4) | `apps/pos/src/hooks/useInboxAttention.ts`, `apps/pos/src/api/inbox.ts`; used at `StationHeader.tsx:115,287,295` and `MobileShell.tsx:116` | Counts the rows of `GET /inbox/conversations?tab=team&unread=true&replyable=true&limit=100` every 60 s, only while signed in, unlocked, allowed and visible. 401/403/423 stops it. Shows "99+" from 100 |
| The rule behind that call | `apps/api/src/services/inbox/read.ts`: `inTabSql('team')` :75 (not handled), `replyableSql` :217 (the chat's number can take a reply, so till notices are left out), `hasUnreadSql` :206 (a guest line after the viewer's own read marker, or any guest line before a first read); `visibleConversationsSql` (`read-visibility.ts:92`: operator fence, not cleared, the per-person limits, then operator, branch, team-department or own-seat visibility) | One SQL rule. But the list call also reads rows, tab counts (`tabCountsOf` :388), Ready-to-book and topic counts: six reads to get one number |
| Launcher Inbox tile | `apps/launcher/src/suite/apps.ts:146-155`, `components/AppTile.tsx`, drawn at `pages/Landing.tsx:133` | Shows only whether the person has access. No count |
| Inbox tab title | `apps/inbox/index.html:6` reads `OTO Inbox`; nothing in `apps/inbox/src` sets `document.title` | Static. The list refreshes every 30 s only while the tab is visible (`Workspace.tsx:34`, :408-418); `markRead` at :393 |
| A live stream | `apps/api/src/routes/stations.ts:719` (server-sent events) | For a paired station display, keyed to the device. Nothing streams per person |

## 3. Exact behaviour

### 3.1 The bell for an assignment

**Who gets a bell.** A **person** who is newly given a seat on a chat, either as the primary (owner) or as
a support, and who can open that chat. A seat given to a **team** rings nobody, because the team's
members see it in their count (§3.2). Ringing a whole team would flood the bell.

**Where a seat comes from (`source`).** Every seat is written with one of these sources, and the
source picks the words:

| Source | Path | Acting person |
|---|---|---|
| `person` | Assign (`setPrimary`), Add support (`addSupport`), Divert (`divert`) | the person who pressed the button |
| `host` | Set branch on a Birthdays & Events chat seats the park's birthday host (`setBranch`) | the person who set the park |
| `move` | A person's Move re-routes the chat and the rule seats a named person (`moveTeam` → `routeConversation`) | the person who moved it |
| `routing` | A new chat, or a held general chat placed at a park (`ingest`, `placement`) | nobody |
| `assistant` | The assistant's hand-over move (`aiMove`) | nobody |
| `deposit` | An overdue party deposit re-routes the chat to Birthdays (`handOverOne`) | nobody |

**The rules**, in the order they are checked:

1. **No bell for your own action.** If the acting person (table above) is the person being seated,
   no bell row is written. This covers "take it", a manager putting themself on, and a birthday host
   who confirms the park on a chat they were not yet on. `setBranch` passes the acting account
   explicitly (`ctx.viewer.accountId`), because its seat is stored as `system`.
2. **One bell per assignment.** A bell row is keyed to the assignment's id (a unique index, written
   with on-conflict-do-nothing), and the HR app notification uses the bell row's id. A retried send,
   a replayed request or a replayed job writes nothing twice in either system.
3. **Bells for re-assignment.** Each new person seat is a new assignment, so it rings again: A to B
   rings B, then B to C rings C, and giving it back to A later rings A again.
4. **No bell for keeping a seat.** If the same person held an active seat on the same chat just before
   the same action (released by that action at the same instant, as in a Move that re-routes the
   same named person, or a Divert that moves the old primary into a support place), they get no
   bell. One exception: **going up from support to primary rings**, with the "now yours" words,
   because the chat has become theirs.
5. **No bell to the person taken off.** The chat leaves their My Inbox. That is enough.
6. **Only someone who can open the chat is rung.** When the bell is written and again when it is
   sent, the person must:
   - be an active account of the chat's operator;
   - hold `inbox:conversation:read` somewhere in that operator (as `inboxPerson` asks);
   - hold the Inbox app door `app:inbox:access` somewhere in that operator (review round: `GET
     /inbox/me` and the hand-off ask for it, so without it the bell's tap ends on a refusal);
   - see the chat under `visibleConversationsSql`, for a viewer built from **their own** effective
     grants (`resolveEffectivePermissions` → `viewerScopeOf`). This includes their category and
     channel limits (`inboxPolicyAllowsSql`) and the cleared-chat fence.

   Otherwise the row is `skipped NOT_VISIBLE` and the HR app is not called. Two cases this stops:
   - a routing rule still names someone whose Inbox grant was removed when they moved department
     (the held SCRUM-1087 department copy does this). The router seats them, because it only checks
     that the account is active;
   - a manager seats someone whose topic limits leave out Birthdays.

   In both cases a bell would name the topic, the channel and the park of a chat that answers 403 or
   404 when tapped. Whether such seats should be refused where they are made is question D13.
7. **Automatic seats ring too**, worded by their source: a routing rule that names a person (and its
   backup), a person's Move that the rule lands on a named person, the assistant's hand-over move,
   an overdue deposit, and Set branch's birthday host. The words never blame a colleague for a
   rule's choice.
8. **One event, one bell.** Decided once, inside the transaction that writes both rows, never by
   which runner sends first or by the clock:
   - **Birthdays advice hand-over.** The assistant's routing and `queueHandoverNotices` run in one
     transaction with the same `at`, routing first. Right after it writes its own rows,
     `queueHandoverNotices` marks every `pending` assignment bell of the same conversation, written
     at that `at` **or earlier** (review round), whose HR user is the target of one of its `pending`
     `app` rows, as `skipped COVERED_BY_HANDOVER`. The three runners (the route kick, the AI tick,
     the every-minute job) and a hand-over bell that is retried after a 5xx make no difference.
   - **A new chat and the assistant's first turn** (review round; D14 extended). The ingest routes a
     new chat (a `routing` bell) and opens the assistant's first turn about 20 s ahead (the
     debounce). The AI tick sends due bells every 5 s, so without a hold the routing bell went
     before the turn could hand over, and a Birthdays advice hand-over then rang the birthday
     manager again. Now the senders hold back a `routing` bell while that conversation has an
     `ai_turn` in `pending` or `deciding`, for at most three minutes after the bell was written (above
     the debounce's 60 s ceiling plus one 90 s lease), so a stuck turn never swallows a bell. When
     the turn hands over, the cover above takes the held bell; when it answers, the bell goes on the
     next sweep, a few seconds late; a person acting on the chat cancels the turn and the hold ends
     with it. With the assistant off there is no turn and the bell goes at once.
   - **Overdue deposit.** `handOverOne` reads the park's `birthday_manager_contact.appUserId` inside
     its transaction and passes it to `routeConversation` as `covered` (the HR users this event
     already rings). A seat for that HR user is written `skipped COVERED_BY_DEPOSIT_BELL`. Anyone
     else the rule seats gets the deposit words.
   - **The cost.** If the covering bell later fails for good, the assignment bell is not brought
     back. Both rows stay on record, and the chat is still in the person's counts.

   For this, the HR user is looked up from `core.app_identity` when the bell is written and stored
   on the row. With no HR user, the row is written `skipped NO_APP_USER` at once.
9. **Checked again at send time.**
   - The seat was released before the bell went (re-assigned within seconds): `skipped NO_LONGER_ASSIGNED`.
   - The chat was marked handled: `skipped HANDLED`.
   - The person can no longer open it (rule 6): `skipped NOT_VISIBLE`.
   - Their HR user link is gone: `skipped NO_APP_USER`.

   A bell that has already been delivered is never taken back.
10. **People the HR app will not ring.** The HR app answers 409 (pay only or switched off):
    `skipped RECIPIENT_HELD`. It answers 404: `failed RECIPIENT_NOT_FOUND`. A 5xx, a 429 or no answer
    is retried 3 times, then `failed`. These people passed rule 6, so the chat is in their counts.
11. **Test chats** are chats on a simulator channel (`provider='simulator'`) or on the Twilio test
    line (`isTestLine`). On a test chat only a seat made by a person (`person` source) rings, with
    " (test chat)" added to the title. A seat made by routing, a Move's rule, the assistant, the
    deposit sweep or the host step is written `skipped TEST_CHAT`. The staging proof (§7 step 2)
    still works, and simulated chats never ring real staff (decision D6).

**The words.** They never include the guest's name, number or words. They name the colleague who did
it, the topic, the channel, the park and the time (park clock, `Asia/Bangkok` when the chat has no
park). The HR app type stays `inbox_handover`, which the bell already labels "Inbox", so the HR app
needs no change.

| What happened | Title | Body |
|---|---|---|
| A person made you primary (`person`, manual) | Inbox: a conversation was assigned to you | Nok assigned you a General conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox to reply. |
| A person added you as support (`person`) | Inbox: you were added to a conversation | Nok added you to help on a General conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox. |
| Divert passed it to you, the backup (`person`) | Inbox: a conversation was passed to you | Nok passed you a General conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox to reply. |
| You went up from support to primary (`person`) | Inbox: a conversation is now yours | Nok made you the owner of a General conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox to reply. |
| Set branch added you as the birthday host (`host`) | Inbox: you host a birthday conversation | Nok confirmed HKT Central on a Birthdays & Events conversation on WhatsApp at 14:05, and you were added as its host. Open it in the Inbox. |
| A routing rule seated you on a new chat (`routing`) | Inbox: a new conversation is yours | A new General conversation on WhatsApp (HKT Central) was routed to you at 14:05. Open it in the Inbox to reply. |
| A routing rule added you as backup on a new chat (`routing`) | Inbox: you are the backup on a new conversation | A new General conversation on WhatsApp (HKT Central) has you as backup, from 14:05. Open it in the Inbox. |
| A person's Move was routed to you (`move`) | Inbox: a conversation was moved to you | Nok moved a General conversation on WhatsApp (HKT Central) and it was routed to you at 14:05. Open it in the Inbox to reply. |
| A person's Move added you as backup (`move`) | Inbox: you are the backup on a moved conversation | Nok moved a General conversation on WhatsApp (HKT Central) and you were added as backup at 14:05. Open it in the Inbox. |
| The assistant's hand-over seated you (`assistant`) | Inbox: the assistant handed you a conversation | The assistant handed you a Birthdays & Events conversation on WhatsApp (HKT Central) at 14:05. Open it in the Inbox to reply. |
| An overdue deposit re-routed it to you (`deposit`) | Inbox: a party deposit needs a person | A party deposit on a Birthdays & Events conversation on WhatsApp (HKT Central) is still unpaid after the reminder, and it was routed to you at 14:05. Open it in the Inbox to reply. |

- Topic names: Birthdays & Events, General, Marketing, GM. Channel names: WhatsApp, Instagram,
  Facebook, LINE, Telegram, web form.
- The colleague's name comes from their employee record (as the Inbox's chips show it). With no
  name, it says "A manager".
- " (test chat)" is added to the title only for a `person` seat on a test chat (rule 11).
- Limits: a title is at most 200 characters and a body at most 1000 (the HR app's schema).

**Where it opens.** Tapping the bell runs the existing `notificationTarget` and opens the launcher at
`#resume=inbox&to=/?c=<conversation id>`. The launcher signs the person on to the Inbox at that chat
(or asks them to sign in first, then continues). Opening the chat moves their read marker, so the
counts below drop. The HR bell row itself stays until it is read in the HR app (see the proposals
list, item 6).

**How it is delivered (an outbox, the same pattern as the hand-over notices):**
- **Queued in the seat's own transaction.** One helper,
  `queueAssignmentNotices(tx, { operatorId, conversationId, seats, before, source, actorAccountId, covered, at })`,
  is called from `seatSlots` and from `routeConversation` after their inserts. It applies rules 1,
  4, 6, 8 (deposit), 11 and the HR user lookup, and writes `pending` or `skipped` rows. Team seats,
  own seats and kept seats write nothing.
- **Sent after the commit.** `deliverAssignmentNotices(db, deps, now)` claims rows the way
  `deliverHandoverNotices` does: `for update skip locked`, a 2-minute lease, 3 tries, batches of 25.
  Two runners over one pending row make one HR call, and because the HR id is the row's id, a send
  repeated after a lease ran out is a replay in the HR app. It applies rules 9 and 10 at send time,
  and calls `directory.notify({ id: row.id, recipientUserId, title, body, referenceType:
  'inbox_conversation', referenceId })`. It runs:
  1. straight after the commit of the five person-action routes in `routes/inbox-actions.ts`
     (primary, support, divert, move and **branch**), not awaited by the response, with errors
     logged, so the bell arrives in about a second;
  2. at the end of each `job:inbox.ai` tick, beside `deliverHandoverNotices` (`ai-engine.ts:2415`);
  3. inside the existing every-minute `job:inbox.handover_escalation`, whose detail gains the
     assignment counts. This is the safety net for new-chat routing, the deposit sweep and anything
     the first two missed.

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
on, so the number matches what the person sees there. Because the same visibility rule decides
whether a chat can be opened, a count can never include a chat the person cannot open.

**One slim call.** A new `GET /inbox/attention` (in `routes/inbox-read.ts`, service
`inboxAttention(db, viewer)` in `services/inbox/read.ts`) answers `{ unread: number }` (0 to 100)
from **one** query:

```
select count(*) from (select 1 from inbox.conversation where <visible> and status <> 'handled'
  and <replyable> and <has unread> limit 100) t
```

- It uses the same `inboxCaller(req, 'inbox:conversation:read')` door as the list. Without Inbox
  reading anywhere in the operator it answers 403, and every surface then shows nothing.
  (Review round: it also needs the Inbox app door `app:inbox:access`, as rule 6 does, so no count
  names chats its person cannot open; the till and launcher hooks ask only with both.)
- It is read-only: no audit, no idempotency.
- It sends `Cache-Control: no-store`.
- It is indexed by `message_thread_idx` (conversation, created_at) and the conversation indexes.
- The till's hook moves to it from the six-read list call. The rule does not change.
- **The list answer carries it too.** `GET /inbox/conversations` gains `attention: { unread }`, from
  the same `inboxAttention` query, whatever the list's own tab and filters. A visible Inbox tab then
  needs no second call.

**Known consequence (stated, not changed).** Before a person's first read of a chat, every guest line
in it counts. Owners and operator-wide readers can see every park, so they will see large numbers
(staging today: 49 for a reception seat, "99+" for operator-wide) until they read or the chats are
handled. See decision D9, and item 4 of the proposals list.

### 3.3 Where the count shows

| Surface | How | When it reads | Stops |
|---|---|---|---|
| **Till** Messages button (held C4) | Same `UnreadBadge`, same place. `apps/pos/src/api/inbox.ts` calls `/inbox/attention` instead of the list | At once, then every 60 s, while signed in, unlocked, allowed and visible; also on coming back to the front (once per 15 s at most) | 401/403/423 until the next unlock or sign-in |
| **Launcher** Inbox tile | A red count bubble on the corner of the tile's icon ("3", or "99+"), and the tile's label reads "Open Inbox, 3 unread" for screen readers. Nothing at 0. The other tiles and the launcher's own title are unchanged | At once, then every 60 s, only while the launcher is signed in, unlocked, visible and the person holds `inbox:conversation:read`; also on coming back to the front (once per 15 s at most) | 401/403/423 until the session changes. Hidden page: no reads |
| **Inbox tab title** | `document.title` = `(3) OTO Inbox`, `(99+) OTO Inbox`, or `OTO Inbox` at 0. It keeps the page's existing name (decision D10) | **Visible:** from `attention.unread` in the list answer, on the existing 30 s refresh. No extra call. **Hidden:** only `/inbox/attention`, every 60 s, so the title moves while the person works in another tab. **After a read or a write** (the `markRead` success at `Workspace.tsx:393`, or any action): one `/inbox/attention` re-read about 3 s after the last click, never two in flight, and none when the last read was under 5 s ago | 401/403/423: the plain title, no more reads until the session changes |
| **HR app bell** | Unchanged: the bell's own unread count, polled every 30 s by the HR app | as today | as today |

**Live-update method and limits.** This uses a modest poll of the slim call, not a stream.
- The only stream today is the station display stream, which is keyed to a device and not to a
  person. A per-person stream would have to fan every conversation change out through each viewer's
  visibility rule, which is too large for this ticket.
- Limits:
  - a timed read happens at most every 30 s per surface (the Inbox list) or every 60 s (the count);
  - a back-to-the-front read happens at most once per 15 s;
  - a re-read after the person's own click waits about 3 s after the last click, runs one at a time,
    and is dropped when the last read was under 5 s ago, so it adds at most 12 reads a minute, and
    only while that person is clicking;
  - a failed read (network or 5xx) keeps the last count and doubles the wait up to 5 minutes, and
    resets on success;
  - a refusal stops the reads.
- Load, worst case: the 50 staff with the Inbox on staging, each with a till, a launcher and a hidden
  Inbox tab open, is 3 single-count reads a minute each, about 150 a minute or 2.5 a second. A
  visible Inbox tab adds one count query inside the list call it already makes every 30 s. A person
  clicking through chats adds at most 12 a minute while clicking. In practice it is far less,
  because hidden launchers and locked tills do not read.
- The shared constants live in `packages/shared/src/inbox.ts`: `INBOX_ATTENTION_CAP = 100`,
  `INBOX_ATTENTION_POLL_MS = 60_000`, `INBOX_ATTENTION_MIN_MS = 30_000`,
  `INBOX_ATTENTION_SETTLE_MS = 3_000`, `INBOX_ATTENTION_GAP_MS = 5_000`, `inboxBadgeLabel(n)` and
  `inboxTitle(base, n)`. All three apps use them, so "99+" and the cadence cannot drift apart.

## 4. Decisions for the owner (my recommendation first; nothing is built until he says go)

**Decided by the lead on the owner's go, 30 Nov 2026** ("yes, it should work like a real inbox with
real features like a professional organization would have"): D1 to D14 all take the **Recommended**
column, as revised in this second version. D6 is the changed version (on a test chat only a seat made
by a person rings). D8 is the outbox table `inbox.assignment_notice` with its forward-only migration
(`0142_inbox_assignment_notice`). D13 in this ticket is "no bell to people who cannot open the chat";
refusing such seats where they are made is a separate ticket and is not built here. D12: landing waits
for the owner's word, together with the held SCRUM-1087 work. Built on this branch the same day; the
commits and gates are in `LANDING.md` §1 and §3. The PROPOSAL list in §8 is not built.

| # | Decision | Recommended | Alternative |
|---|---|---|---|
| D1 | Who a bell goes to | A person given a seat, primary or support. Never a whole team | Primary only |
| D2 | Your own assignment | No bell (the brief), including the birthday host who confirms the park herself | — |
| D3 | Re-assignment | Every new person seat rings. Keeping a seat through a Move or Divert does not. Going up from support to primary rings | Ring on every seat, including kept ones |
| D4 | The person taken off | No bell | A "taken off" bell |
| D5 | Automatic seats (a routing rule naming a person, a Move landing on a named person, the assistant's hand-over, an overdue deposit, Set branch's birthday host) | Ring, each with its own words | Only manual assignments ring |
| D6 | Test chats (simulator, Twilio test line) | **Changed:** only a seat made by a person rings, with "(test chat)" in the title. Seats made by routing, the assistant, the deposit sweep or the host step ring nobody, so simulated chats never ring real staff during the park's test sessions | Never ring on a test chat (then the staging proof needs a real channel) |
| D7 | Words | As in §3.1: no guest name, number or words | Add the guest's first name |
| D8 | How bells are kept | A small outbox table, `inbox.assignment_notice`: a migration, with retries and a record of every bell | No migration: ring once straight after the commit and record an audit row (like `ringBirthdayManager`); a bell is lost if the HR app is down at that moment, and rules 8 and 9 become much weaker |
| D9 | One count everywhere, including the large numbers for owners and first-time readers | Yes, as in §3.2 | Owners count only their own seats plus chats with no one on them |
| D10 | Tab title | `(3) OTO Inbox` (keeps the page's name) | `(3) Inbox` |
| D11 | Launcher tile | A red count bubble on the Inbox tile only | Also put the count in the launcher's tab title |
| D12 | When it lands | Together with, or right after, the held SCRUM-1087 lane, on the owner's word, never during a park test session | Separately, later |
| D13 | **New.** Seats held by someone who cannot open the chat (a routing rule naming a person without Inbox reading, or a manager seating a person whose topic or channel limits leave the chat out) | In this ticket: no bell to them (rule 6). As a separate ticket: refuse such seats where they are made. The router would fall back to the team, as it already does for an inactive person, and Assign or Add support would answer with a clear message | Leave seating as it is today |
| D14 | **New.** One event, one bell: the overdue-deposit bell and the Birthdays advice bell stand in for the assignment bell to the same person | Yes (rule 8). **Extended by the lead in the review round:** a new chat's routing bell waits (at most three minutes) while the assistant's first turn is open, so the advice hand-over covers it too | Both bells |

**Read-only checks before the staging proof** (counts only, through the existing read-only job
pattern):
- how many of the 50 Inbox staff have a `core.app_identity` for `oto_app` (the ones without it get no bell);
- that the directory key holds `notifications:write`. It failed `OTOAPP_SCOPE_REQUIRED` on 10 Nov, and
  two `inbox_handover` bells were delivered on 23 Nov, which suggests it was fixed;
- how many active routing rules name a person (`primary_kind='account'` or `backup_account_id`), and
  how many of those people hold no Inbox reading (the D13 case);
- how many accounts have their own category or channel limits (`inbox.account_access`).

## 5. Files to change

**Shared and database**
- `packages/shared/src/inbox.ts`: the attention constants and label/title helpers;
  `InboxAttentionSchema` (`{ unread: int 0..100 }`); the list answer's `attention` field.
- `packages/db/src/schema/inbox.ts`: the `assignmentNotice` table (`inbox.assignment_notice`).
  - Columns: `id` (also the HR notification id), `operator_id`, `conversation_id`, `assignment_id`
    (**unique**), `account_id`, `slot`, `source` (`person`, `host`, `move`, `routing`, `assistant`
    or `deposit`), `by_account_id`, `reason`, `promoted`, `target` (HR user id or null), `state`
    (`pending`, `sent`, `failed` or `skipped`), `error_code`, `attempts`, `lease_until`, `sent_at`
    and timestamps.
  - Composite foreign keys to conversation and assignment, an index on every foreign key, a partial
    index on pending rows, an index on (`conversation_id`, `created_at`) for rule 8, and CHECKs in
    the style of `handover_notification`.
- `packages/db/migrations/0142_inbox_assignment_notice.sql` (the next free number after any rebase)
  plus the journal entry. An undo file if `migrations/undo/README.md` asks for one. Forward-only.

**API**
- `apps/api/src/services/inbox/assignment-notice.ts` (new): `queueAssignmentNotices`,
  `deliverAssignmentNotices`, `assignmentNoticeWords`, `canOpenConversation` (rule 6, built from
  `resolveEffectivePermissions`, `holdsAnywhere`, `viewerScopeOf` and `visibleConversationsSql`), the
  test-chat check (rule 11) and the skip codes.
- `apps/api/src/services/permissions.ts`: `resolveEffectivePermissions` accepts a transaction as well
  as the pool, if it does not already.
- `apps/api/src/services/inbox/actions.ts`: `seatSlots` takes the source and the acting account and
  queues. `setPrimary`, `addSupport` and `divert` pass the seats held before the action (rule 4).
  `setBranch` passes `source: 'host'` and `ctx.viewer.accountId`.
- `apps/api/src/services/inbox/router.ts`: `RouteInput` gains `source` and `covered`;
  `routeConversation` queues for person seats.
- `apps/api/src/services/inbox/handover-notice.ts`: `queueHandoverNotices` marks covered pending
  assignment bells (rule 8, advice hand-over).
- `apps/api/src/services/party-deposit.ts`: `handOverOne` reads the park's birthday contact inside its
  transaction and routes with `source: 'deposit'` and `covered`. `ringBirthdayManager` is unchanged.
- `apps/api/src/services/inbox/ai-engine.ts`: `aiMove` routes with `source: 'assistant'`; deliver
  beside `deliverHandoverNotices` (:2415).
- `apps/api/src/services/inbox/ingest.ts`, `placement.ts`: `source: 'routing'`.
- `apps/api/src/services/inbox/read.ts`: `inboxAttention`, and the list answer's `attention`.
- `apps/api/src/routes/inbox-read.ts`: `GET /inbox/attention` (zod response, description,
  `dynamicPermission`).
- `apps/api/src/routes/inbox-actions.ts`: the after-commit delivery kick on primary, support, divert,
  move and branch.
- `apps/api/src/services/jobs.ts`: the every-minute hand-over job also delivers assignment notices,
  and its detail counts them.
- `packages/api-types`: regenerated with `pnpm api-types:generate` (a new route and a list field).

**Till** (on top of the held C4)
- `apps/pos/src/api/inbox.ts`: `attention()` reads `/inbox/attention`.
- `apps/pos/src/hooks/useInboxAttention.ts`: the shared constants and the backoff.

**Launcher**
- `apps/launcher/src/api/platform.ts`: `inboxApi.attention()`, typed from `@oto/api-types`.
- `apps/launcher/src/suite/useInboxAttention.ts` (new).
- `apps/launcher/src/components/AppTile.tsx`: an optional `badge` prop.
- `apps/launcher/src/pages/Landing.tsx`: passes the count to the `inbox` tile.

**Inbox**
- `apps/inbox/src/api/inbox.ts`: `attention()`, and the list answer's `attention`.
- `apps/inbox/src/hooks/useAttentionTitle.ts` (new): visible from the list answer, hidden by
  `/inbox/attention`, the settled single-flight re-read.
- `apps/inbox/src/components/Workspace.tsx`: uses the hook, and asks for a re-read after `markRead`
  and after writes.

**Not changed:** `apps/oto-app` (the HR app's bell, route and type are reused as they are), the till's
look, the hand-over notices' own rows and words, and `ringBirthdayManager`.

## 6. Tests

Each test below changes one thing and checks a number or a state worked out by hand. A test passes
only when the behaviour is there.

New:
- `packages/shared`: `inboxBadgeLabel` (0, 1, 99, 100 gives "99+") and `inboxTitle`.
- `apps/api/test/s1089-inbox-attention.test.ts` (embedded Postgres).
  - **One fixture, hand-counted.** One viewer (`inbox_agent` at the Reception department, with a
    category limit that leaves out Marketing) and one baseline chat that counts. Then one chat per
    predicate, each differing from the baseline in exactly one way, each expected **out**:
    - handled;
    - `can_reply=false` (a till notice);
    - read past its last guest line;
    - at another park;
    - on another team's department;
    - Marketing (outside the viewer's limits);
    - cleared (`archived_at`).
  - Two more, each expected **in**: a chat at another team where the viewer holds only a seat, and a
    chat never read with three guest lines (counts as 1). The expected answer is written in the test
    as a number (2), not read from the list call.
  - The same fixture through `GET /inbox/conversations?tab=team&unread=true&replyable=true` and its
    new `attention.unread`, both equal to the hand count.
  - Moving the read marker takes the count down by one.
  - 403 without Inbox reading.
  - 101 qualifying chats answer 100.
- `apps/api/test/s1089-assignment-notice.test.ts` (embedded Postgres, a fake directory that records
  each `notify` call).
  - Who is rung, and the words:
    - a manual primary rings once, with the person words;
    - your own assignment writes nothing;
    - support uses the support words;
    - replacing the primary rings only the new person;
    - Divert rings the backup and not the old primary;
    - going up from support to primary rings with "now yours";
    - a Move that re-seats the same person writes nothing;
    - a routing rule naming a person rings with the routing words, and its backup too;
    - the assistant's move rings with the assistant words;
    - a team seat writes nothing;
    - re-assigning the chat back later rings again.
  - **Rule 6, who can open it:**
    - a routing rule naming an active account with no Inbox reading writes `skipped NOT_VISIBLE`
      and makes no `notify` call;
    - a person seated by a manager whose category limits leave out Birthdays gets no `notify` call,
      and `/inbox/attention` for that person leaves the chat out;
    - a person whose Inbox grant is removed between writing and sending is `skipped NOT_VISIBLE` at
      send time.
  - **Rule 8, one event, one bell:**
    - an overdue-deposit sweep where the Birthdays rule names the park's birthday manager makes
      exactly one `notify` call (the deposit bell). The seat is `COVERED_BY_DEPOSIT_BELL`;
    - a backup who is someone else gets the deposit words;
    - a Birthdays advice hand-over that seats the birthday manager, with the assignment bells
      delivered **before** the hand-over bells, still gives one bell;
    - a hand-over bell that gets a 5xx and then succeeds still gives one bell in total;
    - (review round) a new Birthdays chat routed to the birthday manager while the assistant's turn
      is open: no call while it is pending or deciding; the hand-over about 25 s later covers the
      routing bell; exactly one call to the manager (the hand-over's), and the backup's routing bell
      once the turn closed;
    - (review round) a turn that never closes holds the routing bells three minutes at most;
    - (review round) a person taking the chat cancels the turn, and the bells go at once;
    - (review round, `party-deposit.test.ts`) a whole overdue sweep on a real-number chat whose
      Birthdays rule names the login linked to the park's `birthday_manager_contact`: that seat is
      `COVERED_BY_DEPOSIT_BELL` and the manager gets exactly one call, the deposit's.
  - (review round) **Rule 6, the app door:** a login that reads the Inbox operator-wide but lacks
    `app:inbox:access` is `skipped NOT_VISIBLE`, gets no call, and its `/inbox/attention` is 403.
  - **Set branch:**
    - the host equals the person setting the park: no row;
    - the host is someone else: one bell with the host words, delivered by the branch route's kick.
  - **Rule 11, test chats:**
    - on a simulator chat a routing seat is `skipped TEST_CHAT` with no `notify` call;
    - a manual seat rings with "(test chat)" in the title.
  - **Rule 2, once only:**
    - `queueAssignmentNotices` called twice for one assignment leaves one row;
    - two deliveries started at once over one pending row make one `notify` call, carrying the row's
      id.
  - Send-time outcomes:
    - released or handled before sending gives a skip;
    - no `app_identity` gives `NO_APP_USER`;
    - HR 409 gives `RECIPIENT_HELD`;
    - 5xx three times gives `failed`.
  - Privacy: no guest name, number or words appear in any title or body.
  - Nothing outward: zero outbound guest messages are written by any of it.
- `apps/launcher/test/s1089-inbox-badge-dom.test.tsx`. Cases:
  - the bubble shows "3" and "99+", and nothing at 0;
  - no read without `inbox:conversation:read`;
  - reading stops on 423;
  - a read on coming back to the front, at most once per 15 s;
  - no reads while hidden.
- `apps/inbox/test/title-1089.test.ts` (fake timers). Cases:
  - the title at 0, 3 and 100;
  - while visible the title follows the list answer and no `/inbox/attention` call is made;
  - while hidden, count-only reads every 60 s;
  - five `markRead`s within 2 s make one re-read, about 3 s after the last;
  - a second burst within 5 s of a read makes none;
  - never two reads in flight;
  - a refusal gives the plain title and stops.
- (review round) `apps/inbox/test/workspace-title-1089.test.ts`: the real workspace puts the list's
  `attention` in the title with no call of its own, and reading the open chat makes exactly one
  count re-read once the clicking settles.
- (review round) `apps/launcher/test/s1089-landing-badge-dom.test.tsx`: the launcher page gives the
  count to the Inbox tile only (the till and the console tiles show none), and nothing without the
  app door.
- (review round) `s1089-inbox-attention`: 403 for a login that reads the Inbox but lacks
  `app:inbox:access`; the till and launcher hooks ask nothing without it.

Updated: `apps/pos/test/s1087-inbox-attention.test.ts` (the new path, the backoff, the app door).

Neighbours to run: `inbox-actions.test.ts`, `inbox-ai-handover-notice.test.ts`, `inbox-read.test.ts`,
the party-deposit suites, `route-write-conformance.test.ts`, the router and placement suites, the job
registry tests, and the `packages/api-types` seam walker.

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
operator admin. Change no staging setting (station, gateway, channel, routing rule, permission)
beyond the one proof grant below, and write nothing to the staging database directly. If a step
needs either, stop and report.
1. Inject one inbound line, "ZZ TEST 1089", on the hkt-central simulator, with no birthday or deposit
   words. The tab title, the launcher tile and the till badge each rise by 1 within 60 s. The new
   chat sits on the reception team, so no bell is written. If a routing rule names a person, their
   row reads `skipped TEST_CHAT`.
2. The admin assigns it to the demo login. Exactly one HR bell appears for the demo login, worded as
   in §3.1 with "(test chat)" in the title. Tapping it opens the Inbox at that chat. Reading the chat
   brings all three counts back.
3. The demo login assigns it to itself: no bell. The admin re-assigns it to someone else and back:
   one new bell each time.
4. A read-only count before and after: `inbox.assignment_notice` by state and skip code, no
   `inbox_handover` bell to anyone else, and 0 outbound guest lines.
5. Clean up: mark the chat handled, and remove the proof grant.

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
