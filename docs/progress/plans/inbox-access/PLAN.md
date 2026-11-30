# SCRUM-1087 plan: every staff member in the Inbox, and Inbox alerts on the till (staging only)

Code read at origin/main `b5c6af872` (still the tip on 30 Nov 2026), worktree `C:/oto-lanes/parkday-20261130`.
Inputs: `AUDIT_ACCESS.md`, `AUDIT_NOTIFICATIONS.md`, `AUDIT_STAGING.md` in this folder. Nothing has been
changed, run or deployed for this plan.

## 1. The goal, in the owner's words

> "We need to make sure the Inbox is fully connected and integration of notifications with POS for all
> staffs is there. The purpose is that all staff members get their inbox access as their accounts, so if
> you need to run a workflow for that to fix something then prepare, plan and execute. Currently we are
> working in staging only."

Read as three outcomes:
1. **Access.** Every active staff login on staging opens the Inbox with their own account, and sees what
   their team should see.
2. **Alerts on the till.** Staff signed in at a till see a real Inbox count on the Messages button, and
   pressing it opens the Inbox.
3. **It stays true.** A new hire or a department move is placed automatically. An administrator can place
   or remove a person from the Console.

The network printers in the same message are a separate park-day lane and are not part of this plan.

## 2. Facts found (30 Nov, read-only)

**Access**
- OTO has 51 staff logins made from HR app users. **Only 6 can open the Inbox**, all of them operator
  admins. The other 45 hold either the OTO App tile alone (34) or `branch_manager` (11 people with 20 park
  grants). Neither role carries any Inbox permission.
- None of the three account-making paths ever grants an Inbox role:
  - the SCRUM-795 script (`packages/db/src/otoapp-staff-accounts.ts:178-185`);
  - the HR app's "give a suite sign-in" (`apps/api/src/services/otoapp-provision.ts:229-232`);
  - the Console Login Users screen.
- The 15-minute employee copy fills in each person's department, but nothing turns that department into
  Inbox access.
- Of the 45 without access:
  - 42 have an HR department: hkt-central has 32 (Barista 2, Childcare 6, Event Department 4, House
    Keeper 5, Kitchen 5, Management 1, Promotion 3, Reception 4, Waiter 2) and robinson-chalong has 10;
  - **3 have no department**, so they cannot be placed.
- 15 active HR users have no platform account at all. Earlier, most of them lacked a phone number.

**Teams**
- **The two real reception teams point at ARCHIVED departments.** Central Floresta points at
  `01a0bbdc-8c46…` and Robinson Chalong at `01a0c9ae-52dc…`. The live HR Reception departments are
  `01a1be9e-afee-72dc-bbda-2feca1541f3a` (hkt-central) and `01a1be9e-affc-739b-a447-7990cf42863a`
  (robinson-chalong).
- As a result, nobody can be a member of either reception team. Their 180 open threads are seen only by
  the 7 operator-wide readers.
- Platform-sync never rewrites an existing team's department (`packages/db/src/seed/inbox.ts:503-519`), so
  re-pointing the teams will survive deploys. The audited route for it exists: `PATCH /inbox/teams/:id`,
  which writes `inbox.team.update` (`apps/api/src/services/console-routing.ts:242-253`).
- The other teams:
  - Birthdays & Events: 4 members, all platform-made, and 25 open threads.
  - Marketing: 1 member, and 2 open threads.
  - GM: 0 members, and 5 open threads.
- No other department has a team.

**How access is granted**
- `inbox_agent` at a department makes a person "in" the team that points at that department. At a
  department with no team, it is a personal seat: the person opens the Inbox, sees the threads they are put
  on, and appears in the assign pickers.
- `inbox_manager` at a branch sees every thread at that park and can assign, move and reopen.
- Both roles carry `assistant:ask:use`. `branch_manager`, `reception` and `staff` already carry it, so it
  is new only for the 34 tile-only people.
- `inbox:contact:erase` is in no Inbox role.
- The admin API grants department scope today (`POST /accounts/:id/role-assignments`, audited
  `role_assignment.create`, `apps/api/src/routes/accounts.ts:303-374`). The Console Permissions dialog
  offers no Inbox role and no department scope. The Apps dialog's Inbox entry grants the door permission
  only, so every list then answers 403.
- Granting an Inbox role changes nothing on the till or at sign-in, and sends nothing out.

**Notifications**
- The till has no Inbox alert. Its Messages badge counts the prototype's mock WhatsApp threads: it comes
  from `getTotalUnreadCount()`, used at `apps/pos/src/components/shared/StationHeader.tsx:112` and
  `apps/pos/src/components/mobile/MobileShell.tsx:122`.
- The existing call `GET /inbox/conversations?tab=team&unread=true&replyable=true&limit=100` already
  returns exactly "the threads this person may see, not handled, with a customer line they have not read".
  It answers 403 to anyone without Inbox access. The badge already shows "99+" above 99.
- The only bell is the HR app bell. It rings one named person per park, for five Birthdays events only.
  - On staging it has never delivered from a hand-over: 7 sends failed with `OTOAPP_SCOPE_REQUIRED`,
    7 were skipped with `NO_CONTACT` and 7 pings were skipped with `PING_NOT_LIVE`.
  - hkt-central has a birthday manager named but no GM contact. robinson-chalong has neither contact.
- Nothing tells anyone about a new conversation, an assignment or a customer reply.
- The Inbox tab and the launcher show no count while in the background.

**Channels**
- Staging has no real Meta or LINE channel. Every channel is the simulator, the console notice sender or
  the Twilio test line.
- Simulator pre-booking and party deposits ring the real birthday manager's HR bell. The pre-booking one
  is labelled "(simulator test)", which is by design.

## 3. The changes

### 3A. Data on staging (no deploy needed, all through the admin API)

Every write goes through the platform's own audited routes. They run from a local tool signed in as the
staging admin login, whose credential names are in the local `.env`. Values are never printed.
- Each call carries an `Idempotency-Key` built from (account, role, scope).
- Each call skips grants that already exist.
- The output is counts and ids only.
- The tool runs as a dry run first and applies only with `--apply`.

| Step | What | Route (audit action) | Expected count (re-confirmed by the dry run) |
|---|---|---|---|
| A0 | Read-only one-off job on oto-api-staging. It lists account id, employee department id (HR-mirrored, archived), branch_manager branch ids and existing Inbox grants, with ids only and the session read-only. | none | n/a |
| A1 | Re-point **Reception · Central Floresta** (`01a1562e-64ef…`) to the live HR Reception dept `01a1be9e-afee…`, and **Reception · Robinson Chalong** (`01a1562e-64f2…`) to `01a1be9e-affc…`. Name and colour are sent back unchanged. | `PATCH /inbox/teams/:id` (`inbox.team.update`) | 2 |
| A2 | `inbox_agent`, **department scope = the person's own HR department**, for every active OTO HR-linked staff login that is not an operator admin, not ZZ TEST and has a department | `POST /accounts/:id/role-assignments` (`role_assignment.create`) | 42 |
| A3 | `inbox_agent` at the **Birthdays & Events** department `01a1562e-64e5-7988-ab65-02f337aa53de` for the hkt-central **Event Department** staff | same | 4 |
| A4 | `inbox_manager`, **branch scope**, for every `branch_manager` grant held by HR staff (hkt-central and robinson-chalong) | same | 20 (11 people) |
| A5 | Re-run the dry run, then re-count read-only | none | 0 to do. Staff without Inbox access goes from 45 to 3 (the no-department three, listed by id) |

The result:
- 6 reception staff become members of their park's reception team.
- 4 Event Department staff join Birthdays & Events.
- 11 managers see and run their park's queue.
- Everyone else gets a personal seat.

### 3B. Code fixes (land on main; staging deploy after today's park test session or on the owner's word)

- **C1 – The grant tool used in 3A.**
  - Files: `tools/inbox/staff-access.mjs` (dry run by default, `--apply`, admin API only, Idempotency-Key per grant, counts and ids only) and `tools/inbox/staff-access-read.cjs` (the read-only job body, which checks `transaction_read_only=on` first).
  - The id list lives in the scratchpad, never in the repo.
  - Test: a `node:test` for the pure grant-list builder, covering skip-existing, skip operator admin, skip no department, Event Department plus Birthdays, and managers to branch.
- **C2 – New staff and department moves are placed automatically.**
  - A new `apps/api/src/services/inbox/staff-access.ts` has two event-driven steps:
    1. When the employee copy links an account to an employee who has a department (`linkAccount`, `apps/api/src/services/otoapp-employee-sync.ts:633-671`, after the audited link), it adds `inbox_agent` at that HR department.
    2. When the department copy moves a person (`apps/api/src/services/otoapp-department-sync.ts:239-246`, after `employee.mirror_department`), it adds `inbox_agent` at the new department and removes it at the old department, only if the old one is HR-mirrored.
  - Both are insert-if-absent on `role_assignment_unique`, with audit `role_assignment.create` / `role_assignment.delete` (actor null, `after.source='inbox-staff-access'`).
  - Skips: inactive or restricted leavers, and operator admins.
  - It never touches grants at the Inbox's own departments (Birthdays & Events, Marketing, GM) and never touches `inbox_manager`.
  - It is event-driven, not a periodic sweep. An administrator's removal stays removed until that person's next department change. No migration.
  - Tests: api integration (embedded Postgres) covering link gives a grant, a move swaps the grant, an admin grant at another department is untouched, a grant at Birthdays is untouched, a restricted leaver gets nothing, a replay gives one row, and the audit rows.
- **C3 – Console can place a person.**
  - `packages/admin-screens/src/roles/AccountPermissionsDialog.tsx`: add `inbox_agent`, `inbox_manager` and `inbox_admin` to the role list. Add a "Department – <name> (<park>)" scope option, listing live departments only. The API's dominance check still decides who may grant what.
  - `packages/admin-screens/src/apps/AccountAppsDialog.tsx`: remove the Inbox entry, with a one-line pointer to Permissions, because the door alone gives an empty Inbox.
  - Tests: the existing admin-screens test setup, covering department options shown, archived departments hidden, the body sent and Inbox absent from Apps.
- **C4 – The till's Messages badge shows the real Inbox.**
  - New `apps/pos/src/api/inbox.ts` (one GET) and `apps/pos/src/hooks/useInboxAttention.ts`:
    - polls the existing list call every 60 s, only while the till is unlocked and the page is visible;
    - counts rows, so the badge shows "99+" from 100;
    - on 401, 403 or 423 shows 0 and stops until the next unlock.
  - `StationHeader.tsx:112` and `MobileShell.tsx:122` use it instead of the mock count. Same `UnreadBadge`, same place, no design change.
  - Pressing Messages opens the Inbox through the launcher (`VITE_LAUNCHER_URL` + `#resume=inbox`) in a new tab, so the sale on the till stays put. `launcherOrigin()` moves from `LockScreen.tsx:41-52` to a shared `apps/pos/src/lib/launcher.ts`.
  - The mock `/messages` page stays in the code but is no longer reached from the button.
  - Tests: vitest for the hook (polling stops when locked or hidden, 403 gives 0, the cap, no call without a session) and the header still renders. Run the POS typecheck and the scoped lint.
- **C5 – A stale team link can't hide again.**
  - In `otoapp-department-sync.ts`, when the department copy archives a department that an `inbox.team` points at, it raises a department-sync case naming the team and department ids. It re-points nothing by itself.
  - Test: one api integration case.
  - It is optional. Drop it if the reviewer wants the smallest change.

## 4. Defaults chosen where the request is open (each reversible)

1. **Every active staff login gets `inbox_agent` at its own HR department.**
   - Reception staff are in their park's reception team.
   - Staff in departments that have no team (Kitchen, Barista, Waiter, House Keeper, Childcare, Promotion,
     Management) get a personal seat. They see only threads they are assigned, are assignable, and see no
     park queue.
   - Undo: delete the grant in Console (C3) or through the admin API (audited).
2. **No department joins the reception queue, and no new team is made.** The reception queue holds 180 open
   guest conversations with phone numbers and children's details. Kitchen and housekeeping staff do not see
   it unless the owner says so. Widening is one audited grant per person.
3. **The Event Department joins Birthdays & Events.** That is the one name-for-name team match.
   Undo: delete the 4 grants.
4. **The two reception teams are re-pointed to the live HR Reception departments.** Undo: PATCH them back.
5. **Branch managers get `inbox_manager` at each park they manage.** That is the Inbox's own designed scope.
   Changes for later managers are made by an administrator in Console. The automatic step does not manage
   `inbox_manager`.
6. **Nobody gets `inbox_admin` or `inbox:contact:erase`. The 6 operator admins are unchanged.**
7. **The launcher assistant switches on for the 34 tile-only people** as part of `inbox_agent`, by design
   (SCRUM-591). It is the one default that is not easy to undo: removing it from the role is re-added at
   the next deploy (G6). The owner is asked.
8. **The GM team gets nobody new.** The owner names the GM.
9. **The 3 people with no department and the 15 HR users with no account are not placed.** They are listed
   to the owner by id, to fix in the HR app. Then C2 places them on their own.
10. **Platform-made, Second Operator and archived-operator accounts are untouched**, except the one demo
    reception login used for the proof. Its proof grant is removed afterwards.
11. **The till badge counts conversations, not messages**: only active ones, polled every 60 s, with no
    sound. **Messages opens the Inbox in a new tab.**
12. **Hand-over contacts and the simulator's deposit bells are unchanged.** Changing either rings real
    staff, so it waits for the owner.

## 5. Not done, and why

- **Nothing outward.** No SMS, invitation, password reset, guest or staff message, and no reply from the
  Inbox. Creating grants sends nothing.
- **No production.**
- **No deploy, restart or setting change while the park tests on staging today.** C2–C5 land on main and
  deploy after the session or on the owner's word. 3A needs no deploy.
- **No accounts created** for the 15 HR users, and no departments or teams created.
- **No HR bell on assignment, no sound, no browser push, no launcher badge and no Inbox tab-title count.**
  These are owner decisions (G3–G5 of the notifications audit).
- **No slim count endpoint.** The existing list call is enough at 60 s.
- **No change to the birthday manager or GM contacts, and no silencing of simulator bells.**
- **No real Meta or LINE channel** connected on staging.
- **No fix to the late-grant re-add (G6)** unless the owner turns the assistant off for staff.
- **The network or shared receipt, kitchen and bar printers** are a separate park-day lane.
- **Side findings for the coordinator to ticket, not fixed here:**
  - the archived operator "Evidence Archive Co" still has an active `operator_admin` login;
  - `book-date` fails with `EVENTS_CALENDAR_REFUSED` (3 times, last on 9 Nov);
  - `resolveEffectivePermissions` ignores `role_assignment.archived_at` (0 such rows today);
  - the one account doing all Inbox work has an archived employee row.
- **No ticket is moved to Done.**

## 6. How each change is proved on staging

Screenshots never show a guest's or a staff member's name or number. They are cropped to tabs, counts and
the ZZ TEST row, or blurred.

| Change | Proof |
|---|---|
| A0/A5 | The read-only job output before and after, ids and counts only:<br>- staff without the door: 45 → 3;<br>- door without read: 0;<br>- reception teams on archived departments: 2 → 0;<br>- audit `role_assignment.create` rows equal to the grants made;<br>- a second dry run says 0 to do. |
| A1 | `GET /inbox/teams` (or a Console Teams & Routing screenshot) shows both reception teams on their live departments. There is one `inbox.team.update` audit row each. |
| A2–A4 | The counts by role and scope from the read-only recount match the dry run. Real staff are never signed in as. |
| Demo login (end to end) | The seeded demo reception login gets `inbox_agent` at the hkt-central live Reception department, through C3 once deployed or the C1 tool before that. In a desktop browser, not a park till:<br>- the launcher shows the Inbox tile;<br>- the Inbox opens on the Reception team view;<br>- nothing is sent;<br>- the grant is then removed (audited). |
| C4 till badge | On a desktop browser at the staging till, signed in as the demo login:<br>- the badge equals the Inbox Team tab's unread count;<br>- inject one inbound **"ZZ TEST till badge check"** on the hkt-central WhatsApp simulator, with no birthday or deposit words so no hand-over bell rings;<br>- the badge rises by 1 within 60 s;<br>- Messages opens the Inbox in a new tab, and opening the thread brings the badge back;<br>- lock the till: the network shows no further polls;<br>- a seeded login without Inbox access shows no badge and no error.<br>Before and after, a read-only count shows no new `inbox_handover` bell rows. |
| C2 | Integration tests (local, embedded Postgres). On staging, after the next 15-minute copy, a read-only check shows no unexpected grant changes: no-change runs write no audit rows. |
| C3 | A screenshot of the Permissions dialog with the Inbox roles and the "Department – Reception (HKT Central)" option. The demo grant above was made through it. |
| C5 | An integration test only. |

**Jira (SCRUM-1087).** A plain-language comment goes on each landing and on the data run. The ticket
moves to Testing when the code lands, and to Deployed only with a staging screenshot attached. It is never
moved to Done.

## 7. Questions for the owner

1. **Non-team staff** (kitchen, barista, waiter, housekeeping, childcare, promotion, management) get a
   personal Inbox and see only conversations given to them. Should any of them also see their park's
   reception queue?
2. **Event Department** joins the Birthdays & Events team (the default). Confirm. Should **Promotion** join
   Marketing?
3. **Who is in the GM team?** It has 5 open threads and no members.
4. **Branch managers** see and run their whole park's Inbox (`inbox_manager`). Confirm.
5. **The launcher assistant** switches on for the 34 staff who only had the OTO App. Accept?
6. **The 3 staff with no department and the 15 HR users with no platform account**: give them a department
   or a phone in the HR app, so they are placed automatically?
7. **On the Pi counter tills (full screen)**, should Messages open the Inbox in a new window, or only show
   the count? Staff would then open the Inbox on an iPad or phone.
8. **Should an assignment ring the assignee's HR app bell?** And should the launcher tile and the Inbox
   browser tab show the count?
9. **Name the hkt-central GM contact and both robinson-chalong contacts** so hand-over bells reach someone.
   Today they reach nobody.
10. **Simulator birthday deposits ring the real birthday manager's bell**, labelled "(simulator test)".
    Keep that, or silence simulator bells?
11. **When should a real WhatsApp, Instagram, Facebook or LINE channel** be connected to staging?
