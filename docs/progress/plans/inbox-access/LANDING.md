# Landing the Inbox branch: SCRUM-1087 and SCRUM-1089 (both built, both held)

Branch `lane/inbox-access-20261130`, worktree `C:/oto-lanes/closing-checklist-20261125`, cut from
origin/main `b5c6af872` and rebased on 30 Nov, evening, onto origin/main `749f6fe4c` (main had added
the HR app's staging face clock, SCRUM-1056; no file in common with this branch). Nothing lands until the owner says so,
and never during a park test session. Every staging service deploys from main as soon as checks
pass (`autoDeploy=yes, trigger=checksPass, branch=main`), and the park tests on staging.

The SCRUM-1087 evidence (`CODE.md`, `RESULT.md`, `GRANTS.md`, the audits and pictures) is on the
separate docs branch `docs/inbox-access-20261130`, in this same folder. That branch adds no file that
this branch has, so the two land in either order without a conflict.

## 1. What is on the branch

| SHA | Ticket | Subject | Staging service it needs |
|---|---|---|---|
| `ba49a303d` | SCRUM-1087 (C2, C5) | feat(api): keep staff Inbox seats in step with HR departments | `oto-api-staging` |
| `9c9542db0` | SCRUM-1087 (C1) | feat(tools): add the staging tool that seats staff in the Inbox | none (a local tool) |
| `24150cc46` | SCRUM-1087 (C3) | feat(console): give Inbox roles at a department from Permissions | `oto-console-staging` |
| `f2cefc5b0` | SCRUM-1087 (C4) | feat(pos): count the real Inbox on the Messages button | `oto-pos-staging` and `oto-pos-web-staging` (both build `apps/pos`) |
| `8d35d0687` | SCRUM-1087 (C2) | fix(api): read the My-pay limit through the lifecycle seam | `oto-api-staging` |
| `95c060e0e` | SCRUM-1089 | docs(inbox): plan bells for assigned chats and unread counts | none |
| `93868f239` | SCRUM-1089 | docs(inbox): ring only people who can open the chat | none |
| `19fdc0c8e` | SCRUM-1089 | feat(api): count the Inbox conversations waiting for a person | `oto-api-staging` |
| `7bee705fc` | SCRUM-1089 | feat(api): ring a person's HR app bell when a chat is seated on them (migration 0142) | `oto-api-staging` |
| `a84d1cc9e` | SCRUM-1089 | feat(shared): one poll for the Inbox unread count | (built into the three web apps) |
| `aeece85f9` | SCRUM-1089 | feat(pos): read the Messages badge from the one Inbox count | `oto-pos-staging`, `oto-pos-web-staging` |
| `8f10c63ff` | SCRUM-1089 | feat(launcher): show the unread count on the Inbox tile | `oto-launcher-staging` |
| `ec9136d67` | SCRUM-1089 | feat(inbox): put the unread count in the browser tab's title | `oto-inbox-staging` |
| `512364ec2` | SCRUM-1087, SCRUM-1089 | fix(pos): type the till's Inbox hand-off from the api's description | `oto-pos-staging`, `oto-pos-web-staging` |
| `56675eab2` | SCRUM-1089 | fix(inbox): open the tab title's count without a read of its own | `oto-inbox-staging` |
| `def45657f` | SCRUM-1089 | docs(inbox): record the decisions and the build of the Inbox alerts | none |
| the next commit | SCRUM-1089 | docs(inbox): name the lane's commits after the rebase | none |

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
   already reads the Inbox, for example a demo operator admin. The Messages button shows the same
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
  free number at origin/main `749f6fe4c`, whose new migration is the HR app's own, not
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
- **Rule 8 for the deposit** is tested at the router (`source: 'deposit'`, `covered`), not through a
  whole overdue sweep: that needs an OTO App party on a non-test chat, which the party-deposit suite does
  not have. `handOverOne` passes the park's `birthday_manager_contact.appUserId` as `covered`.
- **A fix to the held SCRUM-1087 till code** (`512364ec2`): its hand-off call was hand-typed, which the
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

## 4. Landing both together

Push once, then deploy `oto-api-staging` first and the five web services after it
(`oto-console-staging`, `oto-pos-staging`, `oto-pos-web-staging`, `oto-launcher-staging`,
`oto-inbox-staging`). Prove SCRUM-1087 (section 2), then SCRUM-1089 (section 3). Each ticket gets its
own Jira comment the same turn.
