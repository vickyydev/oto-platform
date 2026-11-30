# Inbox notifications audit (SCRUM-1087), read-only

Code read at origin/main `b5c6af872` (clean worktree `C:/oto-lanes/parkday-20261130`). Nothing was run against staging, and nothing was changed. All references are `file:line` on that commit.

## 0. One-paragraph answer

The Inbox has **one** way to notify a person: the **OTO App (HR app) bell**, through the app's directory route `POST /api/directory/notifications`. It is used for five Birthdays & Events events only, and each one goes to **one named person per park**: the park's `birthday_manager_contact`, or for the 15-minute escalation the `gm_contact`. The phone ping beside it is only written to the log and is never delivered. Nothing notifies a **team**, an **assignee**, or anyone about a **customer reply**, a **new conversation**, a **mention** (none exist) or a **general conversation waiting too long**. For everyone else, the only signal is the per-viewer unread count inside the Inbox list. It refreshes every 30 s, and only while the Inbox tab is visible. It makes no sound, uses no browser notification and does not change the tab title. **The till (POS) has no Inbox alert of any kind.** Its "Messages" tab and red badge are prototype mock data. The **launcher** shows no badge either.

## 1. Every Inbox event that notifies staff today

| # | Event | Recipient | Channel | Code |
|---|---|---|---|---|
| 1 | Assistant hands a Birthdays & Events conversation to a person **and the turn holds the advice question** (`birthday_advice`) | The park's `branch.birthday_manager_contact` (an HR app user id plus a phone). Every live park's contact when the thread has no park | HR app bell (`app` row); WhatsApp/Telegram ping **logged only** (`PING_NOT_LIVE`) | queued `apps/api/src/services/inbox/ai-engine.ts:2259` → `handover-notice.ts:211-234`; filters `handover-notice.ts:71,78,212-213`; sent `handover-notice.ts:291-325` (bell `:294-306`, ping `:309-318`); after each AI tick `ai-engine.ts:2414-2418`, then every minute in `jobs.ts:1095-1102` |
| 2 | Same hand-over, **nobody picked it up within 15 min** | The park's `branch.gm_contact`, once | HR app bell; ping logged only | `handover-notice.ts:65-68,465-570`; "picked up" means `pickedUpAt` `:424-447` |
| 3 | **Party deposit paid** (deposit asked from the BEO) | The park's `birthday_manager_contact` only | HR app bell | `party-deposit.ts:1084-1104` → `ringBirthdayManager` `:1114-1169` |
| 4 | **Party deposit overdue** (still unpaid after the reminder; the thread is handed over) | The park's `birthday_manager_contact` | HR app bell | `party-deposit.ts:1301-1338` |
| 5 | **Pre-booking birthday deposit paid** in the chat (date not booked yet) | The park's `birthday_manager_contact` | HR app bell (title says "(simulator test)" for simulator receipts) | `inbox/prebooking.ts:720-732` |

How the bell is delivered and shown:

- The API client is `otoapp-directory.ts:617-626` (`notify`). It is built from the env names `OTOAPP_DIRECTORY_URL` and `OTOAPP_DIRECTORY_KEY` (`jobs.ts:1206-1221`). The key needs the `notifications:write` scope.
- On the HR app side, `apps/oto-app/server/directory/notificationRoutes.ts:31-108` writes a `notifications` row of type `inbox_handover`. The recipient must be a user of the park group (`:55-67`). A pay-only or switched-off login gets `409` (`:94-96`).
- The bell UI is `apps/oto-app/client/src/components/notification-bell.tsx`. It polls `/api/notifications/unread-count` every 30 s (`:66-72`) and labels `inbox_handover` as "Inbox" (`:49`).
- Tapping a notification goes to the launcher with `#resume=inbox&to=/?c=<conversation>` (`client/src/lib/notification-target.ts:14-17`), which opens the conversation in the Inbox (`apps/launcher/src/pages/Landing.tsx:161-206`).
- The bell has **no sound, no browser push and no web-push**: there is no `Notification`, `PushManager` or `serviceWorker` anywhere in apps/oto-app.
- If no contact is named, a `skipped NO_CONTACT` row is written and nobody is told (`handover-notice.ts:186-187`, `party-deposit.ts:1136`).
- If the directory is not configured, the result is `OTOAPP_DIRECTORY_NOT_CONFIGURED` (`handover-notice.ts:296`, `party-deposit.ts:1137`).
- The contact is typed into Console → Branches as a **raw HR app user id** in a text box (`apps/console/src/components/HandoverContactsField.tsx:79`, used at `apps/console/src/pages/Branches.tsx:497`).

### Events that notify nobody (checked)

| Event | What happens instead | Code |
|---|---|---|
| New conversation routed to a team or person | Assignment row plus `routed` and `assigned` pills; no notice | `inbox/router.ts:177`, `:305`; called from `ingest.ts:764` |
| A manager assigns or replaces the primary or support | Audit and pill only | `inbox/actions.ts:430-551` |
| A customer replies on an assigned chat | The message is written (`ingest.ts:674`); it shows only as the row's `unread` count | `read.ts:186-208` |
| Mentions | Not implemented anywhere in the Inbox | — |
| A general or reception conversation waiting too long | No job and no SLA. The 15-minute escalation covers Birthdays advice hand-overs only | `handover-notice.ts:71` |
| Other assistant hand-overs (cake, brochure, camp, event, the opener's normal end) | Queue entry only, by design | `handover-notice.ts:24-31,73-78` |

## 2. Where staff see notifications

| Surface | What exists | Code |
|---|---|---|
| **HR app (OTO App)** | Bell plus sheet in every layout, polled every 30 s. The only place a bell is ever shown | `notification-bell.tsx:66-209`; mounted in `client/src/App.tsx:173,301` and the `components/layout/*-layout.tsx` files |
| **Inbox web app** | Per-row `unread` badge, an Unread filter, tab counts, the "Ready to book" group and the hand-over pills ("manager notified 14:05", `lib/view.ts:486-503`). The list refreshes every 30 s **only while the tab is visible** (`components/Workspace.tsx:34,408-418`; hidden → `return` at `:411`) | No sound, no `Notification`, no `document.title` count, no push |
| **Launcher** | Inbox tile with access check only (`apps/launcher/src/suite/apps.ts:146-152`); no badge, no bell | `components/AppTile.tsx` |
| **Till (apps/pos)** | **No bell and no Inbox alert.** The header's "Messages" button carries a red `UnreadBadge`, but its number comes from the prototype's mock WhatsApp threads: `getTotalUnreadCount()` → `mockApi.getThread` (`components/mobile/messaging/messagingUtils.tsx:152-158`, `mockApi.ts:5580`). It is used at `components/shared/StationHeader.tsx:112,284,293` and `components/mobile/MobileShell.tsx:122,199`. The `/messages` page (`App.tsx:54`, `pages/Messages.tsx`) is mock too | — |

What the till could reuse:

1. **The prototype's own badge.** `UnreadBadge` is already in the header, in both the iPad and mobile shells. Feeding it a real number changes no design.
2. **The Inbox's existing read API**, called with the till operator's own platform session. The POS origin is already an API client, and `/inbox/*` routes accept any session.
   - `GET /inbox/conversations?tab=team&unread=true&replyable=true&limit=100` (`routes/inbox-read.ts:105-138`) already gives exactly "the threads this person can see, not handled, with a customer line they have not read, till notices excluded".
   - It respects team, branch and slot visibility and the per-account category and channel limits (`read-visibility.ts:92-108`, `inboxPolicyAllowsSql`).
   - It answers 403 to a person without `inbox:conversation:read` (`inbox-read.ts:58-61`), so the badge simply hides for them.
3. **The bell's deep link.** It is `launcher + #resume=inbox&to=/?c=<id>` (`notification-target.ts:14-17`). The POS already knows the launcher from `VITE_LAUNCHER_URL` (`components/auth/LockScreen.tsx:41-53`).
4. **Not reusable from the till: the HR app bell itself.** Its rows live in the HR app database and are read only with an HR app session (`apps/oto-app/server/routes.ts:28739,28762`). There is no platform-side notification table or API, and no shared bell package in `packages/`.

## 3. Who is a recipient, by team

- **Bell recipients are never team-based.** Every bell goes to one person named per park (`birthday_manager_contact` or `gm_contact`, `packages/db/src/schema/tenancy.ts:78-86`). An `inbox_agent` in the Birthdays team gets **no bell** unless they are that named person.
- **A team member by department role** holds `inbox_agent` scoped to the team's department (`packages/shared/src/permissions.ts:714-719`).
  - They see every conversation whose `team_id` points at a team with that `department_id` (`read-visibility.ts:99-105`).
  - Their only signal is the per-viewer `unread` count. Unread means customer messages after their own read marker, and **all** of them before their first read (`read.ts:181-208`).
  - Two preconditions are data, not code: the team row must carry a `department_id`, and the account must hold the department-scoped assignment.
  - A general conversation **held** by the assistant has no team (`router.ts:46-55`), so team members do not see it until it is placed.
- **A staff member with Inbox access but in no team:**
  - Their view is `staff` (`read.ts:913-929`) with tabs Mine, Team and Handled (`packages/shared/src/inbox.ts:94-98`).
  - Unless they also hold a branch or operator read grant, they see **only the threads they hold a slot on** (`read-visibility.ts:95`).
  - They get no bell. Their unread count covers only those slot threads.
  - With `app:inbox:access` but no `inbox:conversation:read` (no inbox role), `GET /inbox/me` works but the list answers 403 (`inbox-read.ts:58-61,134`): they see an empty, refused Inbox.
  - Owner and reception views have **no Mine tab** (`inbox.ts:95-96`). Any till badge should therefore count the Team tab (not handled, visible), which works for every view.

## 4. Gaps and the smallest correct fix for each

Ordered from blocking to optional:

| # | Gap | Where | Smallest correct fix |
|---|---|---|---|
| G1 | **The till shows no Inbox signal.** Its Messages badge is mock data | `pos/src/components/shared/StationHeader.tsx:112`, `mobile/MobileShell.tsx:122`, `messagingUtils.tsx:152` | Replace `getTotalUnreadCount()` with a small hook: poll `GET /inbox/conversations?tab=team&unread=true&replyable=true&limit=100` every 30–60 s, only while the till is unlocked and visible. Count the rows (show "99+" at the cap). On 403 or no access, show 0. Pressing Messages opens `VITE_LAUNCHER_URL + #resume=inbox` (or `&to=/?c=<id>` from a row), as the HR bell already does. Same `UnreadBadge`, same layout, no API change. Owner decision: keep the mock `/messages` page behind it or send the tab straight to the Inbox |
| G2 | **No cheap count to poll.** The list does six reads (rows, assignments and signals, access, tabCounts, readyToBook, topicCounts) | `inbox/read.ts:465-506` | Optional, after G1 works: extend `tabCountsOf` (`read.ts:391-407`) with `count(*) filter (where not handled and hasUnread)` as an optional `unread` field, or add one slim `GET /inbox/attention` in `routes/inbox-read.ts` built from the same predicates (`visibleConversationsSql`, `replyableSql`, `hasUnreadSql`, `inTabSql`). Read-only, no audit needed |
| G3 | **Routine events notify nobody:** new conversation, assignment, customer reply. Staff must be looking at the Inbox | `router.ts:177`, `actions.ts:430`, `ingest.ts:674` | Covered by G1/G2: the same unread count includes new team threads, replies and Mine slots. Do **not** add bell rows per message; that would flood the HR bell. If the owner wants assignees told in the HR app as well, reuse `directory.notify` (`otoapp-directory.ts:617`) on a person-assignment, keyed by the account's `core.app_identity` (`tenancy.ts:470-503`). It is the existing door and needs no HR app change. Owner decision |
| G4 | **The Inbox tab is silent when in the background:** polling stops when hidden and there is no title count or sound | `apps/inbox/src/components/Workspace.tsx:408-418` | Keep one count poll while hidden (60 s) and put "(n) Inbox" in `document.title`. Sound or browser notification only on the owner's word (a per-viewer toggle) |
| G5 | **Launcher shows no Inbox badge** | `apps/launcher/src/suite/apps.ts:146-152`, `components/AppTile.tsx` | Same count as G1/G2 on the Inbox tile. Optional |
| G6 | **The bell reaches only one named person per park**, and only if Console names them as a raw HR user id | `handover-notice.ts:170-188`, `party-deposit.ts:1129-1137`, `HandoverContactsField.tsx:79` | Data, not code. Check read-only on staging whether each live park has `birthday_manager_contact.appUserId` and `gm_contact.appUserId` set (counts only), and that the directory env names are set. Fill gaps through Console → Branches (the audited branch PATCH). Picker instead of raw id: backlog |
| G7 | **Test safety: a simulated chat rings the real named manager.** Bell suppression covers only the Twilio sandbox line (`handover-notice.ts:91-96`, `test-line.ts:109-111`). `ringBirthdayManager` suppresses nothing, so a simulator deposit still rings (`prebooking.ts:720-727`, `party-deposit.ts:1095,1330`). A simulated advice hand-over writes a bell to the birthday manager and, 15 min later, to the GM | as listed | For today's staging tests: drive hand-overs and deposits **only through the Twilio sandbox test line**, or confirm with the owner that an in-app bell to the named manager is acceptable. Code fix (small): treat `provider = 'simulator'` channel accounts as test in `testConversation`, and skip `ringBirthdayManager` when the conversation is a test line or the receipt is a simulator one |
| G8 | **Unread semantics on first use:** "every customer line before your first read" means a long-standing viewer who never opened old active threads sees a large count | `read.ts:181-199` | Count conversations rather than messages, and only active ones (`tab=team`), as G1 does. Handled threads drop out. No code change |
| G9 | **Phone ping is never live** | `jobs.ts:1212-1216` | Leave as is. It is the right state under today's "send nothing outward" rule |

## 5. Data checks to run read-only before building (no writes)

These are counts only, with no names or numbers:

- live branches with or without `birthday_manager_contact->>'appUserId'` and `gm_contact->>'appUserId'`
- `inbox.team` rows with a null `department_id`
- accounts with `app:inbox:access` but no `inbox:conversation:read` grant
- accounts with an inbox role but no `core.app_identity` row for `oto_app` (they cannot get a bell)
- `inbox.handover_notification` by `state` and `error_code` over the last 14 days (shows `NO_CONTACT`, `OTOAPP_DIRECTORY_NOT_CONFIGURED` and `PING_NOT_LIVE`)
