# Landing the Inbox branch: SCRUM-1087 and SCRUM-1089 (both built, both held)

Branch `lane/inbox-access-20261130`, worktree `C:/oto-lanes/closing-checklist-20261125`, cut from
origin/main `b5c6af872` and rebased on 30 Nov, evening, onto origin/main `749f6fe4c` (main had added
the HR app's staging face clock, SCRUM-1056; no file in common with this branch), and again on 30 Nov,
night, onto origin/main `475c36038` (main had added the customer display's photo for the till,
SCRUM-1088; it shares `apps/api/src/services/jobs.ts` and `packages/shared/src/index.ts` with this
branch, and both merged without a conflict). Nothing lands until the owner says so,
and never during a park test session. Every staging service deploys from main as soon as checks
pass (`autoDeploy=yes, trigger=checksPass, branch=main`), and the park tests on staging.

The SCRUM-1087 evidence (`CODE.md`, `RESULT.md`, `GRANTS.md`, the audits and pictures) is on the
separate docs branch `docs/inbox-access-20261130`, in this same folder. That branch adds no file that
this branch has, so the two land in either order without a conflict. **This file is the landing
recipe for the whole branch** (SCRUM-1087 and SCRUM-1089): its §4 replaces the "To land later" block
of `CODE.md` on the docs branch, whose SHAs are from before the rebase. `CODE.md` is deliberately not
added here, so the two branches still share no file.

**The short recipe** (§4 has every step): on the owner's word, outside a park test session, fast-forward
main to this branch; deploy `oto-api-staging` first (its pre-deploy applies migration
`0142_inbox_assignment_notice`), then `oto-console-staging`, `oto-pos-staging`, `oto-pos-web-staging`,
`oto-launcher-staging` and `oto-inbox-staging`, all at the pushed SHA; then the read-only checks and
the staging proof of SCRUM-1087 (§2) and SCRUM-1089 (§3). `oto-app-staging` needs nothing.

## 1. What is on the branch

| SHA | Ticket | Subject | Staging service it needs |
|---|---|---|---|
| `8dc131fd0` | SCRUM-1087 (C2, C5) | feat(api): keep staff Inbox seats in step with HR departments | `oto-api-staging` |
| `cb801ef35` | SCRUM-1087 (C1) | feat(tools): add the staging tool that seats staff in the Inbox | none (a local tool) |
| `07323985f` | SCRUM-1087 (C3) | feat(console): give Inbox roles at a department from Permissions | `oto-console-staging` |
| `0ff684b70` | SCRUM-1087 (C4) | feat(pos): count the real Inbox on the Messages button | `oto-pos-staging` and `oto-pos-web-staging` (both build `apps/pos`) |
| `7d5e780c0` | SCRUM-1087 (C2) | fix(api): read the My-pay limit through the lifecycle seam | `oto-api-staging` |
| `feb66ee73` | SCRUM-1089 | docs(inbox): plan bells for assigned chats and unread counts | none |
| `b3ba190b3` | SCRUM-1089 | docs(inbox): ring only people who can open the chat | none |
| `253a87789` | SCRUM-1089 | feat(api): count the Inbox conversations waiting for a person | `oto-api-staging` |
| `8283dbbf1` | SCRUM-1089 | feat(api): ring a person's HR app bell when a chat is seated on them (migration 0142) | `oto-api-staging` |
| `a3abdef48` | SCRUM-1089 | feat(shared): one poll for the Inbox unread count | (built into the three web apps) |
| `9d7a31e17` | SCRUM-1089 | feat(pos): read the Messages badge from the one Inbox count | `oto-pos-staging`, `oto-pos-web-staging` |
| `891a24806` | SCRUM-1089 | feat(launcher): show the unread count on the Inbox tile | `oto-launcher-staging` |
| `addd2139f` | SCRUM-1089 | feat(inbox): put the unread count in the browser tab's title | `oto-inbox-staging` |
| `fc31d1f09` | SCRUM-1087, SCRUM-1089 | fix(pos): type the till's Inbox hand-off from the api's description | `oto-pos-staging`, `oto-pos-web-staging` |
| `f4cbc4607` | SCRUM-1089 | fix(inbox): open the tab title's count without a read of its own | `oto-inbox-staging` |
| `e455514c9` | SCRUM-1089 | docs(inbox): record the decisions and the build of the Inbox alerts | none |
| `2a927c8a7` | SCRUM-1089 | docs(inbox): name the lane's commits after the rebase | none |
| `7bf0a1398` | SCRUM-1089 (review) | fix(api): answer the Inbox count only to who can open the Inbox | `oto-api-staging` |
| `f0d005662` | SCRUM-1089 (review) | fix(api): ring once for a new chat the assistant hands over | `oto-api-staging` |
| `7ef9e5320` | SCRUM-1089 (review) | test(api): run the deposit sweep's own birthday-manager lookup | none (a test) |
| `656b9afc2` | SCRUM-1089 (review) | fix(pos): read the Messages count only with the Inbox app door | `oto-pos-staging`, `oto-pos-web-staging` |
| `cedd8e731` | SCRUM-1089 (review) | fix(launcher): read the Inbox count only with the app door | `oto-launcher-staging` |
| `bce176887` | SCRUM-1089 (review) | test(inbox): prove the workspace feeds the tab title its count | none (a test) |
| `71c6c7b9b` | SCRUM-1089, SCRUM-1087 | docs(inbox): record the review round and the branch's landing recipe | none |
| the next commit | SCRUM-1089 | docs(inbox): name the lane's commits after the second rebase | none |

**SCRUM-1089 is built** on the owner's go of 30 Nov ("it should work like a real inbox"); the lead
took the Recommended column for D1 to D14 (`NOTIFY_PLAN.md` §4). It lands together with SCRUM-1087,
on the owner's word (D12), never during a park test session.

## 2. Landing SCRUM-1087 (on the owner's word)

Since 30 Nov evening the branch also holds the built SCRUM-1089 on top of SCRUM-1087, so pushing the
branch lands both: follow §4. This section is what SCRUM-1087 alone needs.

- **Migration:** none.
- **API route or type change:** none, so no `api-types` change.
- **New environment variable:** none.
- **Gates already run on the branch:** listed in `CODE.md` on the docs branch, all green. Run them again
  only if main moved.

```
cd C:/oto-lanes/closing-checklist-20261125
git fetch origin
git rebase origin/main                       # if main moved: re-run the CODE.md gates
git push origin lane/inbox-access-20261130:main   # fast-forward only; never force main
SHA=$(git rev-parse HEAD)
R=C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs
node $R deploy oto-api-staging $SHA
node $R deploy oto-console-staging $SHA
node $R deploy oto-pos-staging $SHA
node $R deploy oto-pos-web-staging $SHA
node $R status                               # all four live at $SHA
```

Deploy by name at the pushed SHA straight after the push (the owner's standing rule). Watch CI for
that exact SHA in parallel; it does not hold the proof.

### Staging proof for SCRUM-1087

Change no staging setting (station, gateway, channel, routing rule, permission), and write nothing to
the staging database directly. If a step needs either, stop and ask the owner.
1. **Till Messages badge (C4).** On a desktop browser, sign in at the staging till with a login that
   already reads the Inbox and holds its app door (`app:inbox:access`, since the SCRUM-1089 review
   round), for example a demo operator admin. The Messages button shows the same
   number as the Inbox's Team tab with Unread and "Hide till notices" on ("99+" from 100). Take a
   picture of both. On the full-screen Pi tills it shows the count, and a tap gives a toast instead of
   a window. Check that only on the owner's word, and only on the real Pi.
2. **Console Permissions (C3).** Open a staff login's Permissions drawer. It offers `inbox_agent`,
   `inbox_manager` and `inbox_admin`, with "Department — name (park)" scopes. Take a picture, then
   cancel without saving.
3. **Department copy (C2, C5), read-only.** Run `node tools/inbox/staff-access.mjs read --out <dir>
   --env <path>`, then `plan --facts <file> --out <dir>`. Expect "0 to do", as on 30 Nov. After the next
   scheduled HR copy, its run summary carries `inboxSeats` and no `OTOAPP_DEPARTMENT_TEAM_ARCHIVED`
   case (both reception teams were re-pointed on 30 Nov).
4. **Jira SCRUM-1087** ("staff Inbox access and Inbox alerts"): a plain comment with the pictures.
   Deployed only with a staging picture, never Done.

## 3. Landing SCRUM-1089 (built; on the owner's word)

- **Migration:** `packages/db/migrations/0142_inbox_assignment_notice.sql` (0142 is still the next
  free number at origin/main `475c36038`; main's last `packages/db` migration is 0141; at `749f6fe4c` the new migration was the HR app's own, not
  `packages/db`'s; after a rebase onto a main that added its own 0142, regenerate it as the next
  number). It is forward-only and expand-only: the new table
  `inbox.assignment_notice`, and the unique key `assignment_tenant_key` on `inbox.assignment`
  (`operator_id`, `id`), which the new table's composite foreign key lands on (the id is already the
  primary key, so every row passes; the build reads the table once under a short lock). The
  `oto-api-staging` pre-deploy step (`pnpm db:migrate && pnpm db:platform-sync`) applies it before the
  new code starts. Check the deploy log for it.
- **API types:** a new route (`GET /inbox/attention`) and a new list field (`attention`), so
  `packages/api-types` is regenerated and `pnpm api-types:check` is a gate.
- **New environment variable:** none. **New job:** none (the existing every-minute
  `job:inbox.handover_escalation` and the AI tick also send these bells).
- **Services, in this order:** first `oto-api-staging`, and wait until it is live, because the clients
  read the new route. Then `oto-pos-staging`, `oto-pos-web-staging`, `oto-launcher-staging` and
  `oto-inbox-staging`. `oto-app-staging` needs nothing: the HR app's bell is reused as it is.
- **Before the proof, read-only:** the checks at the end of `NOTIFY_PLAN.md` §4 (HR user links, the
  directory key's `notifications:write`, routing rules that name a person, per-person limits).
- **Proof:** `NOTIFY_PLAN.md` §7, on the simulator with ZZ TEST lines, outside a park test session. It
  needs one proof grant for the demo login. That grant is a permission change, so ask the owner
  first.
- **To undo:** revert the SCRUM-1089 commits on main and deploy the same five services. The table
  stays, unused, because migrations are forward-only.

### Where the build differs from `NOTIFY_PLAN.md`

- **One shared poll.** Besides the constants, `@oto/shared/inbox-attention` holds `InboxAttentionPoll`,
  the timing all three surfaces use (the minute, the 15 s front read, the 3 s settle and 5 s gap, never
  two in flight, the backoff, the stop on a refusal), tested once in `packages/shared`. The constants
  live there too, outside the Inbox schemas, so the launcher takes them without the rest.
- **The list's `attention` rides on the first page only**, as `readyToBook` and `topicCounts` do; a
  later page (`cursor`) does not carry it.
- **"Kept a seat" (rule 4)** is read from the slots the same action released at the same instant, in
  `queueAssignmentNotices` itself, rather than passed in by each action. Same rule, one place.
- **Words for a backup seated by the assistant or the deposit sweep** were added in the plan's pattern
  ("you are the backup on a handed-over conversation"; the deposit words end "and you were added as
  backup"). The plan's table had one row for each.
- **`setPrimary`** writes the conversation's new team before the seat (the pills keep their order), so
  the new primary's bell asks "can they open it" where the conversation now is.
- **Rule 8 for the deposit** is tested at the router (`source: 'deposit'`, `covered`) and, since the
  review round, through a whole overdue sweep in `party-deposit.test.ts` (a party on a real-number
  chat, the Birthdays rule naming the login linked to the park's birthday manager): `handOverOne`
  passes the park's `birthday_manager_contact.appUserId` as `covered`, and the test fails when it
  passes nothing.
- **Review round (30 Nov, night)**, after the code review's three should-fix items:
  - **The app door.** Rule 6 and `GET /inbox/attention` also need `app:inbox:access` (the door
    `GET /inbox/me` and the hand-off ask for). Without it: no bell (`NOT_VISIBLE`), the count answers
    403, and the till and launcher hooks do not ask. The shipped Inbox roles carry both permissions,
    so no staff login on staging loses anything; only an edited or custom role could hold reading
    without the door.
  - **One bell for a new chat the assistant hands over (D14 extended by the lead).** The senders hold a
    `routing` bell while its conversation has an `ai_turn` in `pending` or `deciding`, at most
    `ROUTING_HOLD_MS` (3 min) after it was written; the advice hand-over covers pending bells of the
    chat written at its instant or earlier. Cost: with the assistant on, a new chat's routing bell
    arrives after the assistant's first turn (about 20 s plus the model call) rather than within 5 s.
    No migration: the hold reads `ai_turn` through its existing (`operator_id`, `conversation_id`)
    index.
  - **Wiring tests:** the Inbox workspace feeding the tab title, the launcher page giving the count to
    the Inbox tile only, the deposit sweep's own lookup. Each was checked to fail when its wiring is
    removed.
- **A fix to the held SCRUM-1087 till code** (`fc31d1f09`): its hand-off call was hand-typed, which the
  seam walker's ratchet refuses; the api-types gate failed on this branch before this lane.

### Gates run on this branch (worktree, embedded Postgres, unpiped or with pipefail)

- Typecheck through each package's own script: `packages/shared`, `packages/db`, `packages/api-types`,
  `apps/api`, `apps/pos` (app, tests, server), `apps/launcher`, `apps/inbox`: all pass.
- ESLint on every file changed by the lane: clean.
- `pnpm api-types:check`: matches; seam walker 10/10.
- `pnpm --filter @oto/db verify-schema`: migrations from empty, run again as a no-op, match
  `0142_snapshot.json`; `packages/db` `inbox-i1` 25/25 (every foreign key indexed).
- New tests: api `s1089-inbox-attention` 5/5, `s1089-assignment-notice` 30/30; shared
  `inbox-attention-1089` 5/5, `inbox-attention-poll-1089` 12/12; till `s1087-inbox-attention` 10/10;
  launcher `s1089-inbox-badge-dom` 7/7; Inbox `title-1089` 10/10.
- Neighbours (api, 15 files, 389/389): `inbox-actions`, `inbox-ai-handover-notice`, `inbox-read`,
  `inbox-list-filters-1016`, `party-deposit`, `route-write-conformance`, `inbox-routing-general`,
  `inbox-ingest`, `inbox-ai-engine`, `ops-jobs`, `inbox-access-993-review`,
  `s908-sandbox-handover-review`, `inbox-twilio-test-line`, `inbox-privacy`, `s1087-inbox-staff-access`.
- Whole unit suites: till 319 files, 4382 passed (14 skipped); launcher 12 files, 109; Inbox 49
  files, 751; shared 87 files, 1355.
- The till's e2e smoke (`apps/pos` `pnpm run e2e`, its own database and servers): 11 passed.
- The api text-pin suites (`apps/api/test/*review*`, 193 files): 191 pass. Two files each had one
  failure in the loaded run: `prebooking-notice-996-review` (a deposit row read right after a
  simulated gateway event; no person action, so no bell send is involved) passes 15/15 when run
  alone, twice; `s217b-r7-payroll-cross-review` "censuses the company payroll module" counts 68
  routes in `apps/oto-app/server/payroll/routes.ts` against 65 pinned. This branch does not touch
  `apps/oto-app`, so it fails the same way on origin/main (main's own payroll commits added the
  routes). Not fixed here.
- After the rebase onto `749f6fe4c`: `pnpm api-types:check` matches; `apps/api` typecheck passes;
  `s1089-assignment-notice`, `s1089-inbox-attention` and main's new `s1056-face-clock-review` pass
  (the last needs the HR app's own `npm ci` in this worktree, for main's new `@aws-sdk/client-sts`).
  Main changed no file this branch touches, so the other results above stand.
- **Review round (30 Nov, night)**, origin/main still `749f6fe4c` (no rebase needed):
  - typecheck through each package's own script: `apps/api`, `apps/pos` (app, tests, server),
    `apps/launcher`, `apps/inbox`, `packages/api-types`: all pass;
  - ESLint on the twelve changed files: clean;
  - `pnpm api-types:generate` (the route's description changed), then `pnpm api-types:check`:
    matches; `packages/api-types` seam walker 10/10;
  - api `s1089-assignment-notice` 34/34, `s1089-inbox-attention` 6/6, `party-deposit` 44/44;
    neighbours `inbox-ai-handover-notice`, `inbox-ai-engine`, `ops-jobs`, `inbox-actions`,
    `inbox-read`, `inbox-routing-general`, `inbox-ingest`, `route-write-conformance`: 273/273;
  - till `s1087-inbox-attention` 11/11; launcher `s1089-inbox-badge-dom` 8/8 and
    `s1089-landing-badge-dom` 2/2; Inbox `title-1089` 10/10 and `workspace-title-1089` 3/3;
  - mutation checks, each failing as it should: the deposit sweep passing no `covered`; the
    workspace without `fromList` or without the settle after `markRead`; the launcher with the
    count on every tile, or on none;
  - the api text-pin suites (`apps/api/test/*review*`, 194 files): 193 pass, 2435 tests; the one
    failure is the known `s217b-r7-payroll-cross-review` census (68 payroll routes in
    `apps/oto-app/server/payroll/routes.ts` against 65 pinned), which this branch does not touch and
    which fails the same way on origin/main;
  - the till's e2e smoke (`apps/pos` `pnpm run e2e`, its own database and servers): 11 passed;
  - whole unit suites: launcher 13 files, 112; Inbox 50 files, 754. The till's whole suite was started
    beside the api run and stopped at its 10-minute limit with three browser tests timed out under
    that load (`display-holder`, `s1060-gate-typed-text-browser`, `s767-consent-line-one-tap`, none
    near this change); run again alone they pass, 22/22.
- **After the second rebase, onto `475c36038`** (SCRUM-1088's display photo; it shares `jobs.ts` and
  `packages/shared/src/index.ts`, both merged cleanly; no `packages/db` migration on main):
  - typecheck through each package's own script: `packages/shared`, `apps/api`, `apps/pos`,
    `apps/launcher`, `apps/inbox`, `packages/api-types`: all pass; `pnpm api-types:check` matches;
  - api `s1089-assignment-notice`, `s1089-inbox-attention`, `party-deposit`,
    `inbox-ai-handover-notice`, `ops-jobs` (the shared `jobs.ts`) and main's `s1088-display-camera`:
    131/131;
  - the 16 api text-pin suites that read a file both sides changed (`jobs.ts`, the shared index,
    the till's header and shell, the Inbox routes, the deposit service, the display photo):
    317/317; the other 178 read no file both sides changed, so the full run above (on the branch
    before this rebase) stands for them;
  - till `s1087-inbox-attention` 11/11 and the till's e2e smoke 11 passed; launcher and Inbox
    SCRUM-1089 tests 23/23; shared `inbox-attention` and main's `s1088-display-photo` 23/23.

## 4. Landing both together: the recipe for the whole branch

**When:** only on the owner's word, and never during a park test session (staging is where the park
tests, and every staging service deploys from main once checks pass).

**What lands:** SCRUM-1087 (staff Inbox access, the till's Messages badge, Inbox roles in the Console,
the stale-team warning) and SCRUM-1089 (the HR app bell for an assigned chat, the one unread count on
the till, the launcher tile and the Inbox tab), together, in one fast-forward.

**Migration:** one, `packages/db/migrations/0142_inbox_assignment_notice.sql` (forward-only,
expand-only: the new table `inbox.assignment_notice` and the unique key `assignment_tenant_key` on
`inbox.assignment`). If main gained its own `packages/db` 0142 before landing, regenerate this one as
the next number before pushing. `oto-api-staging`'s pre-deploy (`pnpm db:migrate && pnpm
db:platform-sync`) applies it; check the deploy log for `0142_inbox_assignment_notice`.

**No new environment variable, no new job, no change to the HR app** (`oto-app-staging` is not
deployed).

**Steps:**

```
cd C:/oto-lanes/closing-checklist-20261125
git fetch origin
git status --short                            # clean
git log --oneline HEAD..origin/main           # empty, or rebase and re-run the gates of §3
git push origin lane/inbox-access-20261130:main   # fast-forward only; never force main
SHA=$(git rev-parse HEAD)
R=C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs
node $R deploy oto-api-staging $SHA           # first: migration 0142 and the new route
node $R status                                # wait until oto-api-staging is live at $SHA
node $R deploy oto-console-staging $SHA       # SCRUM-1087 C3
node $R deploy oto-pos-staging $SHA           # till: badge, door
node $R deploy oto-pos-web-staging $SHA       # same apps/pos build
node $R deploy oto-launcher-staging $SHA      # the Inbox tile's count
node $R deploy oto-inbox-staging $SHA         # the tab title
node $R status                                # all six live at $SHA
```

Deploy by name at the pushed SHA straight after the push (the owner's standing rule); poll every
30 s; watch CI for that exact SHA in parallel, it never holds the proof.

**Before the proof, read-only** (through the existing read-only job pattern, counts only):
- the deploy log shows migration 0142 applied, and `inbox.assignment_notice` exists and is empty;
- how many of the Inbox staff have a `core.app_identity` for `oto_app` (those without get no bell);
- that the OTO App directory key holds `notifications:write`;
- how many active routing rules name a person, and how many of those people lack Inbox reading or
  the app door (their seats are written `NOT_VISIBLE`);
- how many accounts have their own Inbox category or channel limits.

**Staging proof, in this order** (desktop browser, ZZ TEST lines on the hkt-central simulator, names
masked in every picture, outside a park test session; change no staging setting and write nothing to
the staging database directly, except the one proof grant the owner approves first):
1. SCRUM-1087, §2 steps 1 to 3: the till's Messages badge equals the Inbox Team tab with Unread and
   "Hide till notices" on; the Console Permissions drawer offers the three Inbox roles with
   department scopes (cancel without saving); the department copy plans "0 to do".
2. SCRUM-1089 (`NOTIFY_PLAN.md` §7): inject "ZZ TEST 1089" on the simulator; within 60 s the till
   badge, the launcher's Inbox tile and the Inbox tab title each rise by one; the new chat sits on
   the reception team, so no bell is written (a rule naming a person writes `skipped TEST_CHAT`).
3. The admin assigns it to the demo login: exactly one HR bell for the demo login, titled "Inbox: a
   conversation was assigned to you (test chat)"; tapping it opens the Inbox at that chat; reading
   the chat brings all three counts back down.
4. The demo login assigns it to itself: no bell. The admin re-assigns it to someone else and back:
   one new bell each time.
5. Read-only after: `inbox.assignment_notice` by state and skip code; no `inbox_handover` bell to
   anyone else; zero outbound guest lines.
6. Clean up: mark the chat handled and remove the proof grant.

**Jira:** SCRUM-1087 and SCRUM-1089 each get their own plain comment the same turn, with the staging
pictures. Deployed only with a staging picture attached; never Done.

**To undo:** revert the SCRUM-1089 and SCRUM-1087 commits on main and deploy the same six services.
The `inbox.assignment_notice` table stays, unused (migrations are forward-only).

## 5. Landed and proved (30 Nov 2026, on the owner's word "go inbox landing")

- **Landed:** main fast-forwarded `475c36038..379b4ac9f` (no rebase: main had not moved). Deployed by
  name at `379b4ac9f`, all live: `oto-api-staging` 15:00:17Z (pre-deploy `drizzle-kit migrate`
  "applied successfully"; the database has `0142` in `drizzle.__drizzle_migrations`, the table and
  `assignment_tenant_key` exist), then `oto-inbox-staging` 15:02:34Z, `oto-launcher-staging` 15:02:36Z,
  `oto-pos-staging` 15:02:41Z, `oto-console-staging` 15:02:49Z, `oto-pos-web-staging` 15:05:20Z.
- **Read-only before the proof:** 57 accounts read the Inbox with its door, 51 with an HR app link;
  1 active directory key with `notifications:write`; 4 active routing rules name a person (6 people,
  all with Inbox reading and the door, none with an HR app link); 1 `account_access` row, no limits.
  The department copy (`staff-access.mjs read` + `plan`) planned 0 to do (66 already held).
- **The demo reception login has no HR app account** (`core.app_identity` for `oto_app`), so a bell
  to it is written `skipped NO_APP_USER`. The visible bell was proved on the operator admin's own HR
  app account (the owner's `global_admin` persona) instead: the demo login, as the chat's primary,
  passed the ZZ TEST chat to the admin. No second grant or link was made.
- **Proof (15:17:31Z to 15:20:53Z, ZZ TEST 1089 on the hkt-central simulator, assistant paused at
  once):** the till badge, launcher tile and tab title each went 49 → 50 on their own (48 s, 50 s,
  26 s) and back to 49 after the demo login read the chat (20 s, 24 s, under 5 s); the till badge
  equalled the Team tab with Unread and Hide till notices on ("50 of 50"). Seats and their rows:
  admin → demo `skipped NO_APP_USER`; demo → admin `sent` (128 ms after the seat), exactly one HR bell
  "Inbox: a conversation was assigned to you (test chat)", tapped: the launcher opened the Inbox at
  the chat; admin → demo, admin → itself (no row), admin → demo, demo → admin `sent`: one new bell.
  5 rows in all (2 `sent`, 3 `skipped NO_APP_USER`), 2 HR bells, both to the admin, 0 to anyone
  else, 0 outbound lines. The Console Permissions drawer offered the three Inbox roles with 29
  department scopes (Escape, nothing saved).
- **Clean-up read back:** the chat handled; the proof grant (`01a22d08-6ab5-7aa0-90f7-1ce2f59a55d1`)
  removed, the demo login holds no Inbox grant, no reading and no door; every proof session signed
  out. The second bell stays unread in the admin's HR app bell.
- **Pictures:** `docs/qa/proof-2026-11-30/SCRUM-1089/staging/` and `.../SCRUM-1087/staging/`.
