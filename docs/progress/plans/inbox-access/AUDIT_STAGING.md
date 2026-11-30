# SCRUM-1087: staging records audit (read-only), 30 Nov 2026

## How the numbers were taken

- Three Render one-off jobs on `oto-api-staging`:
  - `job-dc6j9ch7lnhs73fbht6g`
  - `job-dc6jail6e07s73e5q2gg`
  - `job-dc6jbup7lnhs73fbpp4g`
- Each job ran with `default_transaction_read_only = on`, and each one confirmed `transaction_read_only = on` before its queries. Nothing was written, restarted or redeployed.
- Scripts and raw output (counts, ids and labels only):
  - `C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/inbox-access/job/audit*.cjs`
  - `C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/inbox-access/job/audit-out-*.txt`
- The queries selected no person's name, no phone number and no message text. Channel labels had digit runs masked.
- **Staff account** means all of the following:
  - the `core.account` status is `active`;
  - the account is linked to an employee row or to an HR app user (`core.app_identity` app `oto_app`);
  - the employee row is not archived;
  - neither the employee nor the HR user name starts with "ZZ TEST".
- **Holds a permission** means a live `role_assignment` (`archived_at is null`) of a role whose `role_permission` rows contain it.
- OTO operator: `01a0bbdc-8c41-7204-bd58-2b92bd7dda75`.
- Live parks:
  - `hkt-central` (`01a0bbdc-8c42-7753-b7e3-5ae19fb66d33`)
  - `robinson-chalong` (`01a0c9ae-52cf-7aa1-baca-fc55e449148e`)

## 1. Staff accounts and Inbox access

- **61 active staff accounts on staging.**
  - OTO, made from HR app users: 51 (47 with an HR employee copy, 4 without an employee row).
  - OTO, made on the platform (seed or Console): 8.
  - Second Operator: 1.
  - Evidence Archive Co, an *archived* operator: 1, which holds `operator_admin`.
- **14 of the 61 hold `app:inbox:access`.** Including archived assignments also gives 14.
  - Of the 51 OTO HR staff, **6 hold it (all through `operator_admin`, operator scope) and 45 do not**.
  - Of the 8 OTO platform-made accounts, 6 hold it.
- Roles that carry `app:inbox:access` on staging:
  - `inbox_agent`, `inbox_manager` and `inbox_admin` (operator roles, one set per operator);
  - `operator_admin` and `platform_admin` (system roles).
  - **`branch_manager`, `reception` and `staff` do not carry it.**
- Roles the 51 OTO HR staff hold today:
  - `app_access_oto_app` at operator scope: 51.
  - `branch_manager` scoped to `hkt-central`: 11.
  - `branch_manager` scoped to `robinson-chalong`: 9.
  - `operator_admin`: 6.
  - 34 people hold only `app_access_oto_app`.
- Inbox roles held by staff, by role:
  - `inbox_agent` (role `01a1562e-64d8-7453-acf6-936fb87e5b52`): 5 accounts, all department scope. 4 are on the Birthdays & Events department (`01a1562e-64e5-7988-ab65-02f337aa53de`) and 1 on the marketing department (`01a1562e-64e8-7e16-b3f4-62222a9c53cb`). **All 5 are platform-made accounts, not HR staff.**
  - `inbox_manager` (`01a1562e-64dc-73ea-8275-641c71a8f5bc`): 1 account at operator scope. It is platform-made.
  - `inbox_admin` (`01a1562e-64e0-7b66-bb0f-0c789ac83197`): 0.
  - No staff account holds an Inbox read at **branch** scope.
- Of the 14 holders:
  - 9 read the whole operator (8 `operator_admin`, 1 `inbox_manager`);
  - 5 read through a team department;
  - 0 have access but see no queue.
- **No department: 11 of the 61.** For the 51 OTO HR staff it is 7: 3 have an employee row without a department and 4 have no employee row. All 7 also have no branch.
- OTO HR staff by park and department (count with Inbox access in brackets):

  | Park | Departments | Total |
  |---|---|---|
  | hkt-central | Barista 2 (0), Childcare 6 (0), Event Department 4 (0), House Keeper 5 (0), Kitchen 5 (0), Management 3 (2), Promotion 3 (0), Reception 4 (0), Waiter 2 (0) | 34 |
  | robinson-chalong | Barista 2, House Keeper 2, Kitchen 2, Management 1, Reception 2, Waiter 1 (all 0) | 10 |
  | No department or branch | | 7 (4) |

- Sign-in readiness: 2 of the 51 HR staff have a platform password (they have signed in once). The other 49 adopt their HR app password at first sign-in.
- HR app users:
  - 69 are active;
  - 54 of those have a platform account;
  - **15 active HR users have no platform account at all.**
- `inbox.account_access` (per-account limits): 1 row. It belongs to a non-staff account and sets no limits.

## 2. Inbox teams (OTO operator: 7 teams)

| Team | id | Department (scope id) | Members by dept scope | Branch-scope readers | Open / all conversations | Last message |
|---|---|---|---|---|---|---|
| Birthdays & Events | 01a1562e-64eb-77d2-9a87-cc57f6806498 | 01a1562e-64e5… (inbox dept, not HR) | 4 (all platform-made) | – | 25 / 155 | 23 Nov |
| Reception · Central Floresta | 01a1562e-64ef-7998-a3de-4b3af63c5fe3 | 01a0bbdc-8c46-7b87-8f65-5d61156ad636 **ARCHIVED** | 0 | 0 | 174 / 231 | 19 Nov |
| Reception · Robinson Chalong | 01a1562e-64f2-7328-ade4-dba4ccd36630 | 01a0c9ae-52dc-7803-8324-a00de6d51f8b **ARCHIVED** | 0 | 0 | 6 / 7 | 10 Nov |
| Marketing | 01a1562e-64f9-779a-9f0c-41662d7cc4bf | 01a1562e-64e8… | 1 (platform-made) | – | 2 / 3 | 20 Oct |
| GM | 01a1824e-b6b9-7fd3-85b6-c10bfaf747be | 01a1824e-b6a4-7065-88ff-1e28a4751b51 | **0** | – | 5 / 13 | 12 Nov |
| Reception · Demo Branch 2 | 01a1562e-64f7-… | seed dept (branch archived) | 0 | 0 | 0 / 0 | – |
| Reception · ZZ TEST Print Bare | 01a1a3f4-7443-… | seed dept (branch archived) | 0 | 0 | 0 / 0 | – |

- **The two real reception teams point at archived departments.** The HR department sync now uses new rows: `01a1be9e-afee-72dc-bbda-2feca1541f3a` (hkt-central, 6 employees) and `01a1be9e-affc-739b-a447-7990cf42863a` (robinson-chalong, 2 employees). Their external ids differ from the archived ones, so nobody can be "in" either reception team. Today only the 7 operator-wide readers in OTO (6 `operator_admin` and 1 `inbox_manager`) see the 180 open reception threads.
- Inbox teams on other operators: Second Operator has 4. Five archived or ZZ operators have 3 each.

## 3. Channels (OTO, 8 live; no message text was read)

| id | Channel / provider | Branch | Status / AI | Last inbound | Last outbound | 7-day in / out | Webhooks |
|---|---|---|---|---|---|---|---|
| 01a156bb-6778-72b0-8237-6028f8874503 | WhatsApp / simulator | hkt-central | active / live | 23 Nov 11:24Z | 23 Nov 11:47Z | 17 / 20 (16 staff, 4 AI; all `sent` to the simulator) | 348 total, 17 in 7 days, 0 bad signature, 0 errors, 0 unprocessed |
| 01a156bb-677c-7671-bb71-b021629d2919 | WhatsApp / simulator | robinson-chalong | active / live | 21 Oct | 21 Oct | 0 / 0 | 5, clean |
| 01a156bb-677e-728c-acc3-35daa8e43d0b | Instagram / simulator | – | active / live | 21 Nov 10:07Z | 21 Nov 10:07Z | 0 / 0 | 58, clean |
| 01a156bb-6782-72d6-9106-b6e4816b6d73 | Facebook / simulator | – | active / live | 21 Nov 10:09Z | 12 Nov | 0 / 0 | 96, clean |
| 01a1cf65-3a81-769f-b624-4b303a84d954 | WhatsApp test line / twilio (has credential ref) | – | active / live | 20 Nov 12:36Z | 20 Nov 12:36Z | 0 / 0 | 49, last 20 Nov 12:49Z, clean |
| 01a1562e-652f-7b25-acd7-c696466193b4 | WhatsApp / console (check-in notices, cannot reply) | – | active / off | – | 19 Nov 22:54Z | 0 / 0 | – |
| 01a1562e-6532-7d1a-82be-482653830db5 | LINE / console | – | active / off | – | 11 Nov | 0 / 0 | – |
| 01a1562e-6535-7afb-b295-6a46e2360eb4 | Telegram / console | – | active / off | – | 12 Nov | 0 / 0 | – |

- Staging has **no real channel account**: no `meta_cloud`, `meta_graph`, `line`, `webform` or `respond_io`. Every channel is the simulator, the console notice sender or the Twilio test line.
- Inbox job health (`core.ops_last`):
  - `job:inbox.ai`, `job:inbox.send`, `job:inbox.transcribe` and `job:inbox.handover_escalation` were ok at 08:34Z today.
  - `webhook:inbox.delivery` was last ok on 23 Nov.
  - `http POST /inbox/conversations/:id/book-date` is `failed`: 3 failures in a row, `EVENTS_CALENDAR_REFUSED`, last on 9 Nov.

## 4. Inbox notifications

- **Last 7 days, `inbox.handover_notification`:** 0 created.
- **All time, `inbox.handover_notification`:** 21 rows (10 to 21 Nov) for 4 distinct targets. **None was ever `sent`.**
  - App channel: 7 `failed` with `OTOAPP_SCOPE_REQUIRED` (10 Nov) and 7 `skipped` with `NO_CONTACT` (up to 21 Nov).
  - WhatsApp and Telegram pings: 7 `skipped` with `PING_NOT_LIVE`.
- **Last 7 days, HR app bell (`otoapp.notifications` type `inbox_handover`, the only Inbox type):** 2 created (both on 23 Nov) for 1 distinct recipient, and both have been read. That recipient is an active HR user with a platform account. Neither one matches a `sent` hand-over row on the platform side.
- No other table holds Inbox notices. The schema has no till/POS notification store.

## 5. Birthday manager and GM contact per branch

| Branch | Birthday manager contact | GM contact |
|---|---|---|
| hkt-central | **Set**: channel `whatsapp`, HR app user named (user is active), **no phone**. The WhatsApp ping has no number to go to. | **Not set** |
| robinson-chalong | **Not set** | **Not set** |
| second-operator-1 | Not set | Not set |
| All archived or ZZ branches | Not set | Not set |

## Usage and side findings

- **No staff account used the Inbox in the last 7 days.**
  - The audit log holds 61 Inbox actions, all by a single account. That account is active and HR-linked, but its **employee row is archived**. The same account has 315 staff sessions in 7 days.
  - There were 10 system actions.
  - Among staff accounts, 1 had a staff session in the last 7 days.
  - The hand-off token table is empty (expired tokens are swept), so it does not show who opened the Inbox from the launcher.
- `resolveEffectivePermissions` (`apps/api/src/services/permissions.ts`) does not filter `role_assignment.archived_at`. Staging has 0 archived Inbox-capable assignments, so this has no effect today.
- An active staff account under the archived operator Evidence Archive Co still holds `operator_admin`.
