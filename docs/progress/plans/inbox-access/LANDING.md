# Landing the Inbox branch: SCRUM-1087 (built, held) and SCRUM-1089 (planned, not built)

Branch `lane/inbox-access-20261130`, worktree `C:/oto-lanes/closing-checklist-20261125`, cut from
origin/main `b5c6af872` (still the tip on 30 Nov, evening). Nothing lands until the owner says so,
and never during a park test session. Every staging service deploys from main as soon as checks
pass (`autoDeploy=yes, trigger=checksPass, branch=main`), and the park tests on staging.

The SCRUM-1087 evidence (`CODE.md`, `RESULT.md`, `GRANTS.md`, the audits and pictures) is on the
separate docs branch `docs/inbox-access-20261130`, in this same folder. That branch adds no file that
this branch has, so the two land in either order without a conflict.

## 1. What is on the branch

| SHA | Ticket | Subject | Staging service it needs |
|---|---|---|---|
| `1b42b4629` | SCRUM-1087 (C2, C5) | feat(api): keep staff Inbox seats in step with HR departments | `oto-api-staging` |
| `58ade8536` | SCRUM-1087 (C1) | feat(tools): add the staging tool that seats staff in the Inbox | none (a local tool) |
| `ba2092c6e` | SCRUM-1087 (C3) | feat(console): give Inbox roles at a department from Permissions | `oto-console-staging` |
| `b2c2eb13f` | SCRUM-1087 (C4) | feat(pos): count the real Inbox on the Messages button | `oto-pos-staging` and `oto-pos-web-staging` (both build `apps/pos`) |
| `658033c75` | SCRUM-1087 (C2) | fix(api): read the My-pay limit through the lifecycle seam | `oto-api-staging` |
| `0b1201d75` | SCRUM-1089 | docs(inbox): plan bells for assigned chats and unread counts | none |
| the next commit | SCRUM-1089 | docs(inbox): ring only people who can open the chat | none |

**SCRUM-1089 has no code yet.** `NOTIFY_PLAN.md` is its plan (second version). It is built only after
the owner answers decisions D1 to D14 in its §4 and says go. Until then, landing this branch lands
SCRUM-1087 and two documents.

## 2. Landing SCRUM-1087 (on the owner's word)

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

## 3. Landing SCRUM-1089 (once built, after the owner's answers)

- **Migration:** `packages/db/migrations/0142_inbox_assignment_notice.sql` (the next free number
  after a rebase). It is forward-only and adds the table `inbox.assignment_notice`. The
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

## 4. Landing both together

Push once, then deploy `oto-api-staging` first and the five web services after it
(`oto-console-staging`, `oto-pos-staging`, `oto-pos-web-staging`, `oto-launcher-staging`,
`oto-inbox-staging`). Prove SCRUM-1087 (section 2), then SCRUM-1089 (section 3). Each ticket gets its
own Jira comment the same turn.
