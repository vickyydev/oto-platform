# SCRUM-1087 code lane: what was built, and why it is HELD off main

Worktree `C:/oto-lanes/closing-checklist-20261125`, branch `lane/inbox-access-20261130`, cut from
origin/main `b5c6af872` (still the tip at 16:30 on 30 Nov). No migration in any commit.

## Commits (on the branch, pushed to origin as the branch only)

| SHA | Fix | Subject |
|---|---|---|
| `1b42b4629` | C2 + C5 | feat(api): keep staff Inbox seats in step with HR departments |
| `58ade8536` | C1 | feat(tools): add the staging tool that seats staff in the Inbox |
| `ba2092c6e` | C3 | feat(console): give Inbox roles at a department from Permissions |
| `b2c2eb13f` | C4 | feat(pos): count the real Inbox on the Messages button |
| `658033c75` | C2 | fix(api): read the My-pay limit through the lifecycle seam |

All with `Refs: SCRUM-1087`, bullet bodies, explicit file lists, no attribution lines.
Branch tip `658033c75`, pushed to `origin/lane/inbox-access-20261130` (not main). The fifth commit
exists because the H19 seam guard (`apps/api/test/s217b-r1.test.ts`) refuses `otoapp.users` named
outside a declared seam; the My-pay read now lives in `otoapp-lifecycle-restriction.ts`, the declared
reader, as `accountLimitedToMyPay`.

## Why nothing went to main and nothing was deployed

Every staging service on Render (api, pos-web, pos, console, launcher, inbox, booth, radar, oto-app,
qa-worker) has `autoDeploy=yes, trigger=checksPass, branch=main` (read-only Render API read, 16:28).
So a push to main IS a staging deploy as soon as CI passes. The plan says C2 to C5 reach staging only
after today's park test session or on the owner's word, and real tills are on staging today. So the
lane is held: the branch is pushed, main is untouched, no deploy was triggered.

To land later (one step; deploys follow by checksPass, or force them per the owner's standing rule):

```
cd C:/oto-lanes/closing-checklist-20261125
git fetch origin && git rebase origin/main      # re-run the gates below if main moved
git push origin lane/inbox-access-20261130:main
node C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs deploy oto-api-staging <sha>
node C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs deploy oto-pos-web-staging <sha>
node C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/scripts/agent/render.mjs deploy oto-console-staging <sha>
```

Services whose code changed: oto-api-staging (C2, C5), oto-pos-web-staging (C4), oto-console-staging (C3).
C1 is a local tool and needs no deploy.

## What each fix does

- **C2** `apps/api/src/services/inbox/staff-access.ts` (new), hooked into `otoapp-employee-sync.ts`
  `linkAccount` and `otoapp-department-sync.ts` `syncDepartmentMembers`. A link seats the login with
  `inbox_agent` at its HR department; a department move adds the new seat and removes the old one.
  Owns only `inbox_agent` at HR-mirrored departments. Skips inactive, leaver (archived copy), My-pay
  (`otoapp.users.access_mode = 'pay_only'`, read guarded so a missing table never breaks the copy) and
  operator-wide Inbox readers. Insert-if-absent; audit `role_assignment.create/delete`, actor null,
  `after.source = 'inbox-staff-access'`. Never creates the role. Run summary gains `inboxSeats`.
- **C5** same department copy: case `OTOAPP_DEPARTMENT_TEAM_ARCHIVED` raised on every run that finds an
  Inbox team on a retired copied department (team and department ids); never re-points.
- **C1** `tools/inbox/staff-access.mjs` (+ `staff-access-read.cjs` job body, `staff-access.test.mjs`).
  Commands: `read`, `plan`, `apply [--apply]`, `grant-one`, `remove-one`. Admin API only, Idempotency-Key
  per grant from (account, role, scope), staging host only, ids and counts only, `--env <path>` for the
  settings file (the worktree has no .env).
- **C3** Permissions drawer offers `inbox_agent`, `inbox_manager`, `inbox_admin` and a
  "Department — name (park)" scope (live departments only, from `GET /departments`); department scopes
  are named in the list and the preview. The Apps dialog draws the Inbox row only for an account already
  linked there, with a pointer to Permissions.
- **C4** `useInboxAttention` polls `GET /inbox/conversations?tab=team&unread=true&replyable=true&limit=100`
  every 60 s, only while signed in, unlocked, `can('inbox:conversation:read')` and visible; 401/403/423
  shows 0 and stops until the next unlock. Same `UnreadBadge` (99+ from 100) in `StationHeader` and
  `MobileShell`.

### Two deliberate departures from the plan's C4 wording

1. **Messages opens the Inbox through a hand-off minted from the till's own session**
   (`POST /auth/handoff {app:'inbox'}`, the pattern the till's Console entry already uses), not through
   `VITE_LAUNCHER_URL#resume=inbox`. The launcher has its own origin and session, so the launcher route
   would mostly show staff a second sign-in; the hand-off opens the Inbox as the person at the till, and
   the shared session means locking or signing out at the till reaches the Inbox tab too. Because of
   this, `launcherOrigin()` was not moved out of `LockScreen.tsx` (nothing else needs it).
2. **A full-screen till (`display-mode: fullscreen`, e.g. the Pi counters in Chromium `--kiosk`) only
   shows the count** and a toast saying to open the Inbox on a phone, iPad or computer, because a new
   window there has no way back on a touch screen. This is the conservative answer to owner question 7
   until he answers it.

## Gates run (all unpiped or with pipefail; worktree, embedded Postgres)

- Typecheck: `apps/api` (tsc), `packages/admin-screens`, `apps/console`, `apps/pos` (app, tests, server): all pass.
- ESLint on every changed file: clean.
- New tests: api `s1087-inbox-staff-access` 7/7, `s1087-team-department-archived` 1/1; admin-screens
  `s1087-inbox-permissions` 5/5; pos `s1087-inbox-attention` 8/8; tools `node --test` 13/13.
- Neighbours: api s631 x4, s217b-r2 x2, s629-employee-role, s769-lifecycle-restriction: 138/138;
  s221-r4-closing-audit, s221-r4-acceptance, route-write-conformance: 81 pass + 3 todo; api source-scan
  suites (14 files incl. s217b-r1 seam guard, g17 reviews, sales, assistant: green after the seam fix;
  re-run with s769/s778/s633 lifecycle reviews and the copy suites: 14/14 files green); admin-screens whole suite 226/226; console tests using admin-screens 10/10;
  pos whole unit suite 4380 pass / 14 skipped, one afterAll close-timeout in s1059-staff-copy-food-line
  (all 9 of its tests passed; re-run alone 9/9 green); pos build passes.
- No api route or schema changed, so no api-types seam change.

## Staging read (read-only, through the C1 tool)

`staff-access.mjs read` ran job `job-dc6jv80u01pc73ckrj40` on oto-api-staging (session confirmed
read-only) and `plan` on its facts: **0 to do**. 66 grants already held (the 42 + 4 + 20 of A2-A4),
both reception teams already on live departments, 3 staff with no department
(`01a1bf55-41d1-7b1f-87b6-e5815146be71`, `01a1bf55-41dc-7476-8c99-9919317fb311`,
`01a1bf55-43bf-760a-aa42-efbd1772c2de`), 7 operator-wide readers, 2 ZZ TEST logins skipped.
Files: `tool-run/staff-access-facts-*.json`, `tool-run/staff-access-plan-*.json` in this folder.
Nothing was applied.

## Not done here

No Jira change, no deploy, no push to main, no write to staging, nothing sent to anyone.
