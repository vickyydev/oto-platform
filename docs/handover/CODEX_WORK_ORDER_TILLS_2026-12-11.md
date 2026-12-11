# Work order for Codex — the tills and the box after launch day, 11 December 2026

The park opened on this system on 11 December 2026 and is trading on production. During the first
day the owner found that tills drop sales, freeze on a network stall, hide buttons without saying
why, and that kitchen and bar slips sometimes reach the paper late. He gave his go for three fixes
and asked for them to be handed to Codex with a complete plan. This is that plan. Read it whole
before you start. The paste-in prompt is `docs/handover/CODEX_PROMPT_TILLS_2026-12-11.md`.

Three tickets, one stream each:

| Stream | Ticket | What |
|---|---|---|
| A | SCRUM-1253 | One screen per till: a till in use is locked, a manager can take it over, the sale is never dropped |
| B | SCRUM-1254 | Till never freezes on a network stall: time limits, customer display state, Void and Resume say why |
| C | SCRUM-1255 | Box prints with one line per printer, so wristbands never hold a kitchen slip |
| D | SCRUM-1243, 1244, 1258, 1259 | Added 15:55: the launch-day defects nobody had yet (section 5a) |
| E | SCRUM-1234, 1235, 1261, 1245, 1211, 1212, 1229, 1240, 1246 | Added 15:55: after A to D, in order (section 5a) |

Background tickets: SCRUM-1247 (Till 2 under a staff sign-in, the findings), SCRUM-1249 (slow slips,
four causes), SCRUM-1246 (the staff check printer, live since 14:20).

---

## 1. State on arrival (read 11 December 2026, 15:00; check again before you rely on it)

**Production** (`node scripts/agent/render.mjs` covers staging only; production is read through the
owner's private go-live scripts, see the private companion note named in the prompt):

| Service | Commit |
|---|---|
| api | `c4c8598a7` (live 14:18; carries migration 0159, the `order_check` printer job) |
| pos and pos-web (the till) | `875fc0d1b` |
| console and launcher | `2d1b30a67` |
| HR app | `5ac0def61` |

- **Never release a production api older than `c4c8598a7`.** Four tills carry the `order_check`
  job; an older api cannot read a station that carries it. If that change ever has to be undone,
  the job is taken off the tills FIRST (private tool `check-printer-on.mts --off --apply`).
- Stations at the park: Till 1, Till 2, F&B 1, F&B 2, and since 15:00 two backups, **F&B 3 backup**
  and **F&B 4 backup** (copies of F&B 1 and F&B 2: same box, same printers, same payment settings,
  receipt prefixes FB3 and FB4). Gates: entrance and exit, each with a stand-by copy on Till 2's box.
- Two counter boxes (Raspberry Pi 5): Till 1's box serves Till 1 and the gates; Till 2's box serves
  Till 2, all four F&B stations and the stand-by gates.
- Every printer of both boxes now goes by cable (the owner's go, routes added 14:42); the boxes'
  own internet is still the park Wi-Fi.

**Main** is `480118703` (docs) on top of `c4c8598a7`. Two unfinished draft commits exist on lane
branches and are **not** to be trusted or landed as they are:
- `lane/station-hold-20261211` @ `3c68d86a5`: a draft `core.station_seat` table and migration 0160,
  keyed on the ACCOUNT. The rule changed after it was written (section 3, A1): the holder is one
  screen. Read it if useful; start stream A from `origin/main`.
- `lane/till-resilience-20261211` @ `2ed62bc1f`: a half-written deadline in
  `apps/pos/src/api/client.ts`, stopped mid-edit, may not compile. Start stream B from `origin/main`.

**What the live record showed** (counts only):
- 14:29: three different sign-ins standing at F&B 1, two of them working it in the same five minutes
  from two screens; two at F&B 2; three at Till 2.
- 14:59: one person working each F&B station plus one older idle sign-in at each. **Every F&B
  sign-in is a manager login**, and one manager login was active on Till 1 and F&B 2 at the same
  time (one login, two iPads). This is why stream A locks per SCREEN, not per account.
- A reception-only sign-in finalised a sale at Till 2 at 13:36: the staff role does not block selling.

**What the box logs showed** (Till 2's box, SCRUM-1249):
- Normal: paid to paper in 3 to 7 s.
- 13:03: an F&B 2 kitchen slip waited 23 s behind three wristbands of a Till 2 ticket sale (each
  band 5 to 20 s).
- 12:22: an F&B receipt took 184 s (printer did not answer, retry every 30 s plus a long connect
  wait). The kitchen and bar slips retry every 3 s.
- The box's own link to the platform stalled in about 30 separate minutes, with two bursts of about
  45 s at 11:40 and 12:47. The Wi-Fi stayed associated (no disconnect); the access point stopped
  passing traffic. Those two bursts are the two moments Till 2 froze.

---

## 2. The owner's words and decisions (11 December 2026; do not ask again)

Verbatim, about 14:05:

> picking the station again throws away the sale, this is a serious issue and is causing alot of
> bugs in the printing flow during the f&b orders. what we need to do here is that we need to lock
> the station from picking up again if another staff is using the station already. Dont log out the
> staff from station until they do it by themself or another admin/manager account overtakes it
> forcefully. The staff accounts can not pick the station forcefully.

> this is a serious issue we need to fix it professionally so logic does not break.
> [about Void and Resume vanishing] fix this too.

About 14:38: "you have my go, prepare a plan complete guide and handover for codex and delegate
these tasks to codex with proper details and guide. Add 2 backup f&b stations for extra people who
want to test and check things. keep the ones who have connected people locked."

About 15:10, his ruling on the lock (it wins over anything less specific below): "no need to limit the
tills, just make it occupied if someone is connected to it, when any staff logs out, free the
station." So no named-staff lists on F&B 1 or F&B 2: every till stays open to all staff, is OCCUPIED
while a signed-in screen stands at it, and is FREE the moment that person signs out (also when they
change station or their sign-in ends). A lock screen is not a sign-out: the till stays occupied.

Decisions that follow (the planner's reading, said back to the owner):
1. A till in use cannot be picked by anyone else. The holder keeps it through a lock screen, a
   sleeping iPad, a reload and a network stall.
2. It is freed only when the holder leaves it (Change station, sign out), when their sign-in ends
   (12 hours, a password reset, a deactivation), or when an admin or manager takes it over.
3. Taking over needs the existing permission `pos:station:takeover` (branch managers and admins hold
   it; reception does not). It asks to confirm, names the person displaced, and is recorded with
   both names.
4. The extra people go to F&B 3 backup and F&B 4 backup; F&B 1 and F&B 2 stay with the people on
   them.
5. Plan first, then build once; no waiting on CI or long suites.

Planner's defaults, built unless the owner says otherwise (state them in your first report):
- **D-A1. Same iPad, different person.** Someone signing in at the lock screen of a till another
  person left on THAT SAME iPad carries on as today (the unfinished sale is kept and offered,
  SCRUM-878), with no manager. It is the same counter screen, not a second screen picking the
  station. Otherwise a lock screen left by someone who went home blocks the counter until a manager
  comes.
- **D-A2. No idle timeout.** A held till is not freed by time alone (his words: only by themselves
  or a manager). The picker shows how long ago the holder's screen was last seen, so a manager can
  judge.
- **D-A3. Shared manager logins.** All F&B sign-ins today are manager logins, which hold the
  take-over right. "Staff cannot take over" only bites when staff use their own staff logins. Tell
  the owner this in plain words; do not change who holds what.

---

## 3. Stream A — SCRUM-1253: one screen per till

### A1. The rule, on the platform (`apps/api`, `packages/db`)
- One holder per station: **one signed-in screen (a session)**, not an account. A second session,
  of any account including the same login on another iPad, is refused while the first holds it.
- Store the holder in its own table, for example `core.station_seat` (station_id primary key,
  session_id, account_id, since, plus what a take-over records). **Never** keep it on the
  `core.station` row: any update of a station row bumps its settings version and makes every box
  re-read its settings. New forward-only migration (next free number after 0159 on main; follow how
  `0159_order_check_printer_role.sql` added its journal and snapshot entries); an index on every
  foreign key.
- The seat is free when there is no row, or its session is revoked, expired, or no longer standing
  at that station (`session.station_id` changed or null). Then sign-out, session end and picking
  another station free it with no clean-up job.
- `PUT /me/session/station` (route `apps/api/src/routes/fleet.ts` about line 413; service
  `pickStation` in `apps/api/src/services/fleet.ts` about line 728): keep every existing check and
  its order, then, inside the transaction, lock the seat row (two picks must not both win). Free or
  this same session: take it. Held by another live session: `409 STATION_IN_USE`, a sentence naming
  the station, the holder's staff display name (the name the till already shows for staff) and since
  when, ending "A manager can take it over."; details `{ heldBy: { name }, since, lastSeenAt }`.
- The same-iPad case (D-A1): read how a sign-in at a locked till hands the screen to the new session
  (`tillSeat` and `reseat` in `apps/pos/src/auth/OperatorContext.tsx`,
  `apps/pos/src/components/auth/KeptSaleOffer.tsx`, and the api side of that sign-in). Let the seat
  pass to the new session of the same browser without a manager. Find a fact the server can trust
  (do not trust a value the browser simply sends); describe what you chose in the report.
- Take-over: the same route accepts `takeover: true`. Needs `pos:station:takeover` at the station's
  branch (the same call as `apps/api/src/routes/stations.ts` about line 417). One transaction: the
  previous session stops standing at the station (`station_id` to null; it stays signed in), the
  seat moves, audit row `station.takeover` with station, previous account and new account. Without
  the permission: 403 with "Only a manager or admin can take over a till that is in use."
- A route for "this screen leaves its station" (for example `DELETE /me/session/station`), audited,
  harmless when repeated (check one does not exist already).
- `GET /me/stations` (`apps/api/src/routes/fleet.ts` about line 375): each station also carries
  `inUse: { name, since, lastSeenAt, mine } | null`.
- The displaced screen must learn it quickly: add fields to the answers the till already polls
  (`GET /me/station/link`, `POST /me/station/heartbeat`, both in `apps/api/src/routes/stations.ts`)
  saying this session no longer holds its station, who does, since when. Only add fields.
- **Compatibility.** The api goes live before the till. The till build live today must keep
  working: the only person at a station picks it exactly as today; a refused pick comes back as an
  error with a readable message (the live till shows the message of an error it does not know and
  returns to the picker).
- **The moment of release** (say it in the report): when the new api goes live, several screens
  may already be standing at one station. Decide who gets the seat (recommendation: the session
  seen most recently; the others are refused at their next re-pick and see who holds it).

### A2. The till never drops its station and sale (`apps/pos/src/station/StationContext.tsx`)
- The effect that resolves the station (deps `[seat, mustChangePassword, branch.id, adopt,
  switching, offlinePreparation, resumeAfterUnlock]`, about lines 294 to 410) begins with
  `setActive(null); setPicked(null); setStations(null); setResolved(false)` every time it runs.
  `adopt` is a `useCallback` on `[branch.id, branch.apiId]`; `branch.apiId` is refilled by the
  operator hydrate, so the effect re-runs for the same person at the same station, the till
  unmounts, the box lease is released and the sale is gone. This is the launch-day bug.
- Fix: tear down only when the seat (person and screen) or the branch really changes, on a password
  that must be changed, or on a definite refusal. When the effect re-runs for the same seat and
  branch with a station already held, re-ask for the same station in place, the way the `reseat`
  effect (about lines 430 to 474) already does: success adopts quietly, no answer keeps the station,
  a definite refusal lets it go with its reason. Make `adopt` stable so a refilled branch object
  alone triggers nothing.
- Keep the generation guards and the lock handling (SCRUM-744, SCRUM-878, SCRUM-964; their comments
  explain them) and their tests.

### A3. The picker (`apps/pos/src/components/station/StationPicker.tsx`)
- A till in use shows "In use by NAME since TIME, last seen N min ago" before any tap.
- A staff login that taps it reads the refusal sentence.
- A login holding `pos:station:takeover` gets "Take over this till", then a confirm step naming who
  will be displaced, then the pick with `takeover: true`.
- The box still holds the previous screen's lease for up to 60 s (sooner once that screen learns it
  was displaced; `packages/box-agent/src/station-session.ts` about lines 395 to 460 refuses a live
  lease of another account unless `takeover`). The manager's till must say it is taking over and
  keep trying, never a dead end. The till's lease calls (`apps/pos/src/api/bridge.ts` `lease`,
  about lines 253 to 259) send only `{ holder }`; after a platform take-over the till's next box
  claim must carry `takeover: true` and the box must accept it (its permission is checked on the
  api's claim route).

### A4. The displaced screen
- When the till learns its station was taken over: one sentence, "This till was taken over by NAME
  at TIME. Pick another station or ask them.", it releases its box lease at once and returns to the
  picker. Any unfinished sale stays held as a held sale where the current code already allows that;
  never silently discarded.

### A5. Change station
- "Change station" (the callers of `clearStation`) calls the leave route, best effort, so the seat
  is freed at once.

### A6. Tests (scoped)
- API, one new file (set-up pattern of `apps/api/test/s1246-order-check-copy.test.ts`): sole person
  picks as before; second screen refused 409 with name and since, also for the same login on a
  second session; take-over refused for reception and allowed for a branch manager, previous screen
  no longer standing there, audit row; leave frees; sign-out, revoke and expiry free; `GET
  /me/stations` shows in use; the displaced screen's link or heartbeat answer says so; the same-iPad
  sign-in still carries on; two picks at once, one wins.
- POS: StationContext keeps `station` and `active` across a re-run for the same seat (branch object
  refilled, `offlinePreparation` with a new identity); lets go on a definite refusal; keeps the
  station on no answer; the picker shows in use, offers take-over only with the permission and sends
  `takeover: true` after the confirm; the displaced sentence.

---

## 4. Stream B — SCRUM-1254: the till never freezes

### B1. Time limits that do not break logic
- `apps/pos/src/api/bridge.ts` `request()` (about lines 124 to 179) and the platform client
  (`apps/pos/src/api/client.ts`) have no time limit. A request that never answers never settles, and
  every loop that awaits a tick before scheduling the next stops for good.
- Give both a deadline through `AbortController`. A request past its deadline must fail **exactly
  like a dropped network does today** (the existing `NetworkError`, or whatever the callers already
  treat as "no answer"), so every existing offline and retry path takes over unchanged. No new
  failure kind.
- First list every caller class and choose per class; put the table in the report. Short for
  quick reads and for lease, renew, publish and link. Long and explicit, or none, for calls that
  legitimately wait: card terminal sale and settle, QR waits, event streams and long polls, uploads,
  print submissions that wait for the printer. When unsure, the long class.
- **No new automatic retries on anything that changes money or stock.** A deadline only ends the
  wait. A call abandoned by its deadline may still have reached the server: check each write path
  you give a deadline already copes (idempotency key, or a re-read). If one does not, leave it on
  the long class and name it.

### B2. Self-healing loops
- Every polling loop must survive a tick that fails or times out: the held-sales reader
  (`apps/pos/src/lib/heldSales.ts` about lines 50 to 85, used by `useHeldSaleDesk` in
  `apps/pos/src/pages/Till.tsx` about lines 4278 to 4288; it should read every 20 s and on launch
  day read three times in seven minutes), the display publisher (`apps/pos/src/lib/displaySession.ts`
  about lines 808 to 1181), the link banner, and anything using the same pattern.

### B3. The customer display's state on the till
- Today, when the box says no display is connected, the publisher returns quietly
  (`displaySession.ts` about lines 973 to 979). Show a small clear state where the till already
  shows station or link status, in that element's style: the customer display is not connected,
  type the customer's number on the till.
- The customer-number step (`identifyPhone`, `Till.tsx` about lines 1417 to 1498) never waits
  forever on the display: after the deadline staff carry on by hand.
- Do not change what the display itself shows.

### B4. Void and Resume never vanish
- They are rendered only when a condition holds (`Till.tsx` about lines 5102 to 5110 and 5565).
  Where hidden today, show them disabled with one true line saying why and what to do (for example
  which permission, in plain words, or which state of the sale). Read the conditions; never guess a
  reason. The same for any sibling control hidden by the same conditions. House rule: never grey a
  control silently.

### B5. Permissions refresh without a reload
- Permissions are read only in the hydrate of `apps/pos/src/auth/OperatorContext.tsx` (about lines
  588 to 611; `readAgainAtUnlock` about lines 603 to 609 and 807). Read them again at every unlock
  and, at most once a minute, after the api refuses an action for a missing permission. Changing the
  list must not unmount the till or drop its sale (check what depends on the operator object's
  identity; coordinate with stream A, which also touches what re-runs on operator changes).

### B6. Anything else in these files that lets a stall freeze the till for good: fix it if small and
local, otherwise list it.

### B7. Tests (scoped)
Deadlines map to the existing no-answer failure; long-class calls are not cut short; no retry added
to a write; a loop survives a request that never answers (fake timers); the display-not-connected
state renders and the number step goes on by hand; Void and Resume render disabled with their reason
for each condition; permissions re-read at unlock and after a refusal, throttled.

---

## 5. Stream C — SCRUM-1255: one print line per printer in the box

### C1. What is wrong
- `packages/box-agent/src/agent.ts` `runPendingCommandsOnce` (about line 3818) asks
  `/box/v1/commands/poll` for up to five commands every 5 s (`pollIntervalMs`, about line 1069;
  guarded by `commandTick`, about line 3762), then runs them **one after another**
  (`await executeCommand(command)`, then posts the result). `test_print` (about line 3931) awaits
  `printing.submit(...)`, i.e. the first print attempt. So every print of the box, for every till
  and printer, stands in one line: three wristbands of a ticket sale (5 to 20 s each) hold an F&B
  kitchen slip; a printer that does not answer holds everything behind it.
- The print queue already keeps one chain per printer (`packages/box-agent/src/printing/queue.ts`,
  `serialise(deviceId, ...)` about line 914): the single line is the command loop, not the queue.
- Receipts retry every 30 s (`RETRY_DELAY_MS`, about line 503) with a long connect wait; kitchen,
  bar and band lanes retry every 3 s (`PREP_CONNECTION_RETRY_MS`).

### C2. What to build
1. **Print commands stop blocking the loop.** Run each `test_print` on its printer's own line and
   report its result when it finishes, while the loop goes on with the next commands. Same printer:
   same order as today. Different printers: independent. Card terminal commands (`terminal_sale`,
   `terminal_settle`, about lines 4094 and 4122) and every other kind keep today's one-at-a-time
   behaviour and their recovery (`drainPendingSettlements`, the persisted settlements). Keep the
   late-first-print refusal (`saleQueue().recorded`, about lines 3960 to 3975) exactly.
2. **Receipts retry like slips.** The first retries of a receipt come as fast as the kitchen and
   bar lanes; keep the overall cap (`MAX_ATTEMPTS`) and the existing "waiting for the printer"
   reporting.
3. **Ask again at once.** When a poll returned a full batch, or commands are still waiting on the
   platform, poll again straight away instead of after 5 s; otherwise the 5 s rhythm stays.
4. Nothing prints twice: a command's result is posted once; a box restart in the middle behaves as
   today (read how handouts are persisted and recovered before changing the loop).
5. Box software only. No platform or till change.

### C3. Tests (scoped, `packages/box-agent/test`)
Extend the neighbours (`print-queue.test.ts`, `print-now.test.ts`,
`s1208-printer-link-retry.test.ts`, `s1208-shared-band-printer.test.ts`) and add one head-of-line
test: a slow band printer (fake timers) does not delay a kitchen slip to another printer queued
after it; same-printer order kept; one result per command; terminal commands still one at a time;
receipt retry timing.

### C4. Release (gate G3)
Build the Pi package (`pnpm --filter ./packages/box-agent pack:pi`) and prove it on a bench or on a
staging box if one is reachable. Installing on the park's boxes is the owner's word only, after
closing, **Till 2's box first** (it serves Till 2 and all four F&B stations), Till 1's box after a
clean day. The install recipe and the box access are in the private companion note. Keep the
previous release on the box for going back.

---

## 5a. Added 11 December, 15:55: streams D and E

Owner, about 15:50: "yes add it in codex work order. make sure we dont miss any issue that we found
during the live session so far without getting it fixed or without making a fix plan for it". The
full register of launch-day issues, with what is fixed and what waits for him, is
`docs/progress/plans/till-on-production/LAUNCH_ISSUES_2026-12-11.md`. Streams D and E are the code
items of that register that were not yet anyone's. **D comes now, beside A; E after A to D**, in the
order listed. Each item: read the ticket first (it has the findings), build, scoped tests, staging,
picture, Deployed. Same gates as above: production and the park's boxes only on his go.

### Stream D (now)
- **D1. SCRUM-1243**, the box-lane note after every online sale is refused (86 times on 11 December,
  `POST /box/v1/station/:stationId/intents` answering 503 `BOX_LANE_PAYMENT_UNAVAILABLE`, sent by
  `apps/pos/src/api/boxSales.ts` `observeReceipt`). Read why the server's box route refuses it for a
  real Pi box. Either deliver the note the way the box can take it (so the box's offline receipt
  series never re-issues an online number) or stop sending it where it cannot work, and say which in
  the report. No staff-visible change; the log line goes.
- **D2. SCRUM-1244**, a customer display that cannot work says so. Three causes on 11 December, none
  explained on the screen: the touch panel dropped off USB; no till page answered behind the display
  (the iPad slept); the display was out of step for a minute after a server restart. Stream B shows
  the till's side; D2 is the display's side (`apps/pos/src/pages/Display.tsx`): when no till has
  answered the guest within a short time, the display tells the guest to ask at the counter and
  keeps what they typed; after a refused `STATION_STALE` it re-reads and carries on without a
  frozen look. Touch hardware itself is the counter's (register line 43).
- **D3. SCRUM-1258**, reprinting an F&B receipt also sent the kitchen a second ticket (12:24 on
  11 December, F&B 2). Read what the till sends on a receipt reprint and what
  `apps/api/src/services/sale-printing.ts` writes for it. A receipt reprint prints the receipt only;
  a kitchen or bar ticket prints again only when staff ask for that ticket (the existing re-send).
  The staff check copy follows the same rule. Prove it with api tests; on staging do NOT press F&B
  Charge (section 7).
- **D4. SCRUM-1259**, staff are shown Admin and Inbox doors they cannot open, and the refusal is
  silent (`POST /auth/handoff` 403 three times, `POST /inbox/pos-context` 403 four times at Till 2
  on 11 December). Find what on the till and the launcher makes those calls. A door the person
  cannot open is not offered, or says plainly why and who can open it; an automatic call the person
  has no right to is not made.

### Stream E (after A to D, in this order)
- **E1. SCRUM-1234**, a receipt printer goes silent after a receipt is cut off mid-way: the box
  clears it by itself (read the ticket's finding and plan). Box software; goes into the same Pi
  package as C, gate G3.
- **E2. SCRUM-1235**, printers on the cable fall back to Wi-Fi by themselves if the cable to the
  park switch is pulled. Now NINE printers ride the cable on each box (Till 2's box: three more
  since 14:42). The ticket's plan: a small watcher on the box checks the wired path every few
  seconds; after three misses it takes the wired printer routes away so printing goes on over
  Wi-Fi; when the wire answers for a minute it puts them back; never while a print is being sent
  (`ss -Htn state established '( dport = :9100 )'` empty). It reads the routes from the box's own
  `printer-link` profile; it must never rewrite that profile. Box installer; gate G3; the lead
  session reviews it before any install, because it changes the Pis' routes.
- **E3. SCRUM-1261**, the company's legal name, branch number and tax ID get their own fields in
  the top tax block of every receipt (`packages/shared/src/sale-print.ts`, the operator and branch
  lines), editable in Admin.
- **E4. SCRUM-1245 follow-ups** (HR app): the Events page says when its list could not be read
  instead of drawing an empty board; the HR release steps compare the database step list with the
  journal before a release is called done. A lane that touches `apps/oto-app` runs apps/api's text
  pins and the app's own view checks.
- **E5. SCRUM-1211**, after a refunded settled party, a late guest already paid blocks Settle party.
- **E6. SCRUM-1212**, a cancelled party still offers Edit party.
- **E7. SCRUM-1229**, an adult's wristband gives the wrong reason for the locked Add Drop-Off. Use
  the wording the owner gave on his questions page if he answered; otherwise: "Drop-Off is for a
  child's wristband. Scan the child's wristband."
- **E8. SCRUM-1240**, the drop-off photo on the staff iPad opens the back camera first.
- **E9. SCRUM-1246 follow-ups**: the staff copy says "CHECK COPY" at the top (the slip templates
  live in the box: Pi package, gate G3), and a sale a box makes offline also gets its staff copy.

---

## 6. How to work

- Fresh worktrees under `C:/oto-lanes/` from `origin/main`, one per stream (for example
  `C:/oto-lanes/codex-station-hold-20261211`). Do **not** use `C:/oto-lanes/birthday-pos-20261209`
  (the owner's go-live tools run from it) or `C:/oto-lanes/docs-checkpoint-20261211`. Install with
  the repository's own command in each worktree.
- **Never `git stash`** (the stash list is shared by every worktree). Never force-push, reset or
  clean a shared folder. Remove worktrees with `git worktree remove`, never a mirror copy or
  `rm -rf` (a clean-up once followed links into the main checkout).
- Streams A and B both touch the till; A owns `StationContext.tsx`, the picker and the station
  routes, B owns `bridge.ts`, `client.ts`, `displaySession.ts`, `heldSales.ts` and the Void and
  Resume controls; `OperatorContext.tsx` is B's, with A's same-iPad change agreed between them.
  Land A and B on main one after the other, rebasing the second.
- Commits per `CONTRIBUTING.md`: `type(scope): summary`, bullet body, `Refs: SCRUM-125x` footer,
  **no attribution lines of any kind**. Write about the system, never about a commercial
  arrangement. Never commit `imports/`, `.env` or `services/`.
- The repository is public: no staff names, phone numbers, LAN or Tailscale addresses, device
  serials or codes in code, tests, commits, documents or Jira.
- Tests: the files you add or change and their direct neighbours, by path; `typecheck` of each
  package you touched; eslint on changed files. API tests need no Docker (embedded Postgres when
  `TEST_DATABASE_URL` is unset). Run gate commands unpiped. Do not wait for CI and do not run whole
  suites; report CI's result when you see it, red before the owner does.
- Staging: after landing on main, deploy the changed staging services by name at the pushed commit
  (`node scripts/agent/render.mjs deploy <name> <sha>`), then walk the change on staging and attach
  a picture to the ticket before moving it to Deployed. Never Done.
- POS design is approved: no restyling or moving; new elements use their neighbours' components and
  wording style; plain staff-facing English.

## 7. Staging rules (staging takes real money)
Cash only, only at the till station "ZZ TEST SCRUM-718 path". Never a QR, card or payment link.
Never Close Day. Never void or refund a sale older than today's own test sales. Never send from the
staging inbox or press Send in a confirmation window. Only invented "ZZ TEST" data and invented
0800000xxx numbers. Never press F&B or Shop Charge on staging (it prints on the park's kitchen and
bar printers). In the HR app on staging an "Approval needed" window is waiting: only "Later".

## 8. Gates: stop for the owner's yes, one short plain message each
- **G1** a production api or till release (A and B). Only after closing, both together when A's api
  and till change depend on each other. Read the live revision first; never older than `c4c8598a7`.
- **G2** any production database write.
- **G3** installing a box release on a park box (C, E1, E2, E9).
- **G4** anything this work order does not cover.

Not yours: the gates' readers and screens, the Pis' network set-up by hand (routes, `printer-link`
profile, keepalived, USB bridges; E2 is box software, reviewed before install), the router, the staff check printer's settings, deleting or
archiving stations. While the park trades, the owner's standing order holds: hands off the tills
and the boxes.

## 9. Reporting
- The same turn as every push: a dated block at the top of `docs/progress/STATUS.md`, the resume
  note in `docs/handover/CODEX_HANDOVER.md`, and a plain-words comment on the ticket (one, short,
  for a non-engineer). Name every ticket with its title.
- When a stream is done or stopped: what is done and proven, what is not and why, the decisions you
  made, numbered questions with your recommendation first.
