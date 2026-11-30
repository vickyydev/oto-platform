# SCRUM-1087 result: staff Inbox access and Inbox alerts, proved on staging (30 Nov 2026)

Staging only. No deploy, restart or setting change. No SQL write: every change went through the
platform's audited admin or Inbox routes. Nothing was sent to anyone: no SMS, invitation,
password reset, guest message or Inbox reply. The files hold ids, counts and department labels only.

## 1. What changed on staging today

| When (UTC) | What | Count | Audit action |
|---|---|---|---|
| 08:59:19–08:59:33 | Both reception teams re-pointed from archived departments to the live HR Reception departments | 2 teams | `inbox.team.update` |
| same | `inbox_agent` at each person's own HR department | 42 | `role_assignment.create` |
| same | `inbox_agent` at Birthdays & Events for the hkt-central Event Department | 4 | `role_assignment.create` |
| same | `inbox_manager` at each park a branch manager runs | 20 (11 people) | `role_assignment.create` |
| 09:58:28 → 09:59:17 | Proof only: the demo reception login held `inbox_agent` at the hkt-central Reception department, then it was removed | 1 created, 1 removed | `role_assignment.create` / `.delete` |
| 09:58:35 → 09:59:16 | Proof only: one ZZ TEST conversation on the Demo WhatsApp simulator, the assistant paused on it, then marked handled | 1 | `inbox.conversation.create`, `inbox.ai.pause`, `inbox.conversation.handle` |

The details and the undo recipe for the 66 grants and 2 team moves are in `GRANTS.md`.

## 2. Access, read back from staging

Read-only Render job `job-dc6kf74ipgvc73d8ik00` (09:54Z), repeated after the proof as
`job-dc6ki3e7bikc73eoc29g` (09:59Z) with the same numbers. Both confirmed `transaction_read_only = on`
first. Output: `proof-read-1.txt`, `proof-read-2.txt`.

**51 active staff logins made from HR app users: 50 have the Inbox door (`app:inbox:access`) and the
right to read (`inbox:conversation:read`); 1 has neither.** No login has the door without the read.

| Park | Department | Staff | With the Inbox |
|---|---|---|---|
| hkt-central | Barista | 2 | 2 |
| hkt-central | Childcare | 6 | 6 |
| hkt-central | Event Department | 4 | 4 |
| hkt-central | House Keeper | 5 | 5 |
| hkt-central | Kitchen | 5 | 5 |
| hkt-central | Management | 3 | 3 |
| hkt-central | Promotion | 3 | 3 |
| hkt-central | Reception | 4 | 4 |
| hkt-central | Waiter | 2 | 2 |
| robinson-chalong | Barista | 2 | 2 |
| robinson-chalong | House Keeper | 2 | 2 |
| robinson-chalong | Kitchen | 2 | 2 |
| robinson-chalong | Management | 1 | 1 |
| robinson-chalong | Reception | 2 | 2 |
| robinson-chalong | Waiter | 1 | 1 |
| no park | no department | 7 | 6 |
| **All** | | **51** | **50** |

- The 7 with no department: 4 operator admins and 2 branch managers have the Inbox through those
  roles. The one without is `01a1bf55-41d1-7b1f-87b6-e5815146be71`: it has no employee row and no
  department, so it can only be placed after it is fixed in the HR app.
- Other active OTO logins (17, not HR staff: 14 made on the platform, of which some are ZZ TEST or
  have an archived employee row) were not touched; 7 of them already had the Inbox before today.
- **Erase.** `inbox:contact:erase` is carried only by `operator_admin` and `platform_admin`, as
  before. Holders: 7 operator admins (6 of them HR staff) and 1 platform admin, unchanged. **0
  assignments carrying it were created since 08:50Z.** Nobody got `inbox_admin`.

## 3. Notification proof (the team's unread signal)

The Inbox's per-person signal is the unread count on the Team Inbox. It is the number the till's
Messages button will show once fix C4 is deployed. C4 asks
`GET /inbox/conversations?tab=team&unread=true&replyable=true&limit=100` every 60 s, and this proof
made that exact call.

Steps, run by `proof/notify-proof.mjs`; the record is in `notify-proof.json`:

1. The demo reception login was signed in at the staging launcher (`01a0bbdc-8c87-74ca-81c1-61489e34f834`,
   made on the platform, not a real person). It held `reception` at hkt-central and the OTO App door,
   and no Inbox access. **Picture 1:** the launcher, with the Inbox listed as "not on your access".
2. That login was given the Inbox role the hkt-central reception staff now hold, `inbox_agent` at the
   live Reception department `01a1be9e-afee-72dc-bbda-2feca1541f3a` (grant `01a22be4-421a-76aa-910a-505dc85c6b0f`).
   Its effective permissions then showed the door and read at that department, and no erase.
   **Picture 2:** the launcher now shows the Inbox tile.
3. The till badge's call, as that login: **49** unread team conversations.
4. One ZZ TEST customer line was played into the **Demo WhatsApp · Central Floresta** simulator
   (`01a156bb-6778-72b0-8237-6028f8874503`). The contact was named "ZZ TEST 1087 Inbox alert", the
   number was not a real one, and the topic was general. That gave conversation
   `01a22be4-5928-79fb-9450-0180e23b07c9`. The assistant was paused on it 0.5 s later, which
   cancelled its one scheduled turn (`PAUSED`), so no reply was written.
5. The same call, as the same login: **50**, and the ZZ TEST conversation is in the list with 1 unread
   line, on the team **Reception · Central Floresta** (`01a1562e-64ef-7998-a3de-4b3af63c5fe3`).
   **Picture 3:** the Inbox opened from the launcher as that login, Team Inbox searched to "ZZ TEST
   1087". It shows the row, "Needs reply", "General · Central Floresta" and the red unread 1.
6. Clean-up: the conversation was marked handled. The call then answered **49** again, without the
   ZZ TEST thread. The demo login's grant was removed, and it no longer has the Inbox door. Its live
   grants are back to the two it had before (`app_access_oto_app`, `reception`).

**Who gets this signal for a new hkt-central general conversation** (counts from the read-back):
- the 4 hkt-central reception staff, as members of the Reception · Central Floresta team;
- 11 logins that manage hkt-central (`inbox_manager` at the park);
- 8 operator-wide readers.

robinson-chalong is set up the same way through its own reception team (2 reception staff and 9 park
managers). This proof played a line only at hkt-central.

**Nothing went out** (read-back since 09:58:20Z):
- the conversation has 1 inbound customer line and 0 outbound lines;
- 0 outbound lines on any channel;
- 0 hand-over notices;
- 0 HR app bells;
- 1 assistant turn, cancelled `PAUSED`.

The conversation sits on the reception team (primary slot = the team, no person), and its state is
`handled`.

**Where it shows, honestly:**
- **Inbox:** yes. The count and the unread row show in the Inbox, for each person, with their own account.
- **Launcher:** shows the Inbox tile to everyone who has access (pictures 1 and 2), but no count.
  A count on the tile was not built; that is owner question 8.
- **Till:** **not yet on staging.** The till's Messages button still counts the prototype's
  sample messages. Fix C4, which makes it count the real Inbox, is built and tested but HELD on
  branch `lane/inbox-access-20261130` (tip `658033c75`). Every staging service deploys from main as
  soon as checks pass, and the park is testing on staging today. No picture of the till was taken,
  because it would not show the Inbox.

## 4. Channels connected on staging (OTO), last inbound

| Channel | Kind | Park | Assistant | Last inbound (UTC) |
|---|---|---|---|---|
| Demo WhatsApp · Central Floresta | simulator | hkt-central | live | 30 Nov 09:58 (this proof's ZZ TEST line; before it, 23 Nov 11:24) |
| Demo WhatsApp · Robinson Chalong | simulator | robinson-chalong | live | 21 Oct 06:26 |
| Demo Instagram | simulator | – | live | 21 Nov 10:07 |
| Demo Facebook | simulator | – | live | 21 Nov 10:09 |
| WhatsApp test line | Twilio test line | – | live | 20 Nov 12:36 |
| Check-in notices (WhatsApp) | notice sender, cannot receive | – | off | never (last sent 19 Nov 22:54) |
| Check-in notices (LINE) | notice sender, cannot receive | – | off | never (last sent 11 Nov 21:15) |
| Check-in notices (Telegram) | notice sender, cannot receive | – | off | never (last sent 12 Nov 06:40) |

No real WhatsApp Business, Instagram, Facebook or LINE account is connected to staging (owner question 11).

## 5. Waiting for the owner

1. **Landing C2–C5** (new staff and department moves placed automatically, Console can place a
   person, the till counts the real Inbox, a stale team link is reported). Everything is built and
   tested and pushed as branch `lane/inbox-access-20261130`, not main. A push to main redeploys
   staging while the park is testing on it, so it waits for the owner's word. The recipe is in `CODE.md`.
2. **The one staff login with no department** (`01a1bf55-41d1-7b1f-87b6-e5815146be71`). Fix it in
   the HR app; once C2 is live, it is placed on its own.
3. **The questions in `PLAN.md` §7.** The most urgent:
   - 5: the launcher assistant is now on for 34 more staff, because it comes with the Inbox role;
   - 7: what Messages should do on the full-screen Pi tills;
   - 8: should an assignment ring the HR app bell, and should the launcher and the Inbox tab show a count;
   - 9: hand-over contacts for the GM and for robinson-chalong;
   - 1–3: who else sees the reception queues, and who is in the GM team.

## 6. Files (this folder)

| File | What it holds |
|---|---|
| `RESULT.md` | this page |
| `PLAN.md`, `AUDIT_ACCESS.md`, `AUDIT_NOTIFICATIONS.md`, `AUDIT_STAGING.md` | the plan and the three read-only audits it came from |
| `GRANTS.md` | the data step and its undo recipe |
| `CODE.md` | the held code lane and how to land it |
| `pictures/1087-1-launcher-before-grant.png` | the launcher before the grant (names masked) |
| `pictures/1087-2-launcher-inbox-tile.png` | the launcher after the grant (names masked) |
| `pictures/1087-3-inbox-team-zz-test-unread.png` | the Inbox, Team Inbox, with the ZZ TEST row unread (names masked) |
| `notify-proof.json` | each step of the notification proof, with times, ids and counts |
| `proof-read-1.txt`, `proof-read-2.txt` | the read-only staging reads before and after the proof |
| `a0-read.txt`, `a5-read.txt`, `grants-before.json`, `grants-after.json`, `apply-result.json` | the data step's reads, its undo baseline and its result |
| `tool-run/*.json` | the C1 tool's read and plan on staging (0 to do) |
| `job/audit-out-*.txt` | the outputs of the three read-only audit jobs |

The scripts that produced these are kept outside the repo, in the session's scratch folder. The C1
tool itself is on the lane branch, under `tools/inbox/`.
