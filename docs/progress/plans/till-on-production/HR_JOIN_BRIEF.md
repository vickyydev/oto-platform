# Brief: join the live HR line with main (11 Dec 2026)

Owner's go (11 Dec, 07:12): production gets the code staging runs, "including the updates to the live HR app, so that nothing is broken". This brief is the HR part of that. Relayed questions never narrow it.

## The one job

Produce ONE commit line that holds everything the live HR app has AND everything main has for `apps/oto-app`, proven on staging. Nothing in this brief touches production: no production deploy, setting, job or database connection. The production release is a separate step done by the lead session on the owner's word.

## Facts (read 11 Dec 07:20, check them again before you start)

- Live HR app (`oto-app-production`): commit `1162242e4` (10 Dec). It is NOT an ancestor of `origin/main`.
- Staging HR app (`oto-app-staging`): `8dddcd05a`, on main. Main is `7f08d94bd`.
- Merge base: `6cd1569d7` (26 Nov).
- `git cherry origin/main 1162242e4` lists 18 live-only changes main lacks, among them: 5e607e681, 9a7ee1e03, bee2d39cf, 37f1b2dc7, 800bd4000, 697368c11, 6e2244141, 4cd830f2d, b9c6bae54, a600b4fce, b81deb66b, 7d7c77309, 231ea59a2, e927ce2a1, 8e39391e8, 78b3a2469, ddeaf2ef0, 1162242e4. Twenty more are already on main by content.
- `git merge-tree --write-tree origin/main 1162242e4` reports 24 conflicted files: `.github/workflows/ci.yml`, two api tests, `App.tsx`, `app-sidebar.tsx`, `beo-event-editor.tsx`, `notification-bell.tsx`, `branches-page.tsx`, `payroll-clause-readings-page.tsx`, `studio/events.tsx`, `server/routes.ts`, `server/beo-routes.ts`, `server/pdf.ts`, `server/lib/managerHrAccess.ts`, `server/lib/beoPaidLinesRead.ts`, four checks under `apps/oto-app/tests`, and the app's migration files.

## The dangerous part: the app's migrations

Both lines added app migrations numbered 0069 to 0073 (`apps/oto-app/migrations`, `meta/_journal.json`, snapshots) with DIFFERENT contents. The production database has the live line's set applied; staging has main's set (up to 0078). The joined line must:

1. Leave every migration the production database has already applied exactly as it was applied there (same tag, same content, same order in the journal), so the app's start-up ledger check passes on production.
2. Carry main's changes that production lacks as NEW migrations after them, written so they also pass on staging, where main's versions are already applied (guard each statement: `if not exists`, or check before altering).
3. Be proven on two databases: a copy shaped like production's ledger and a copy shaped like staging's. Say in the report exactly what each run applied.

What production has applied: the app checks at start-up that its ledger equals its journal, and the live app at `1162242e4` started, so the applied set is exactly `git show 1162242e4:apps/oto-app/migrations/meta/_journal.json`. Staging's applied set is main's journal. If anything contradicts this, stop and say so in the report.

## Method

- Work on a new branch cut from `origin/main`, in your own worktree. Never `git stash`. Never force-push. Do not push to `main`; push the branch and report.
- Merge `1162242e4` into it, resolve every conflict by keeping BOTH behaviours. Where the two lines disagree on a rule (manager HR access limits, accountant payroll access, who sees salary), the LIVE line's behaviour wins, because staff use it today; list every such choice in the report.
- Run the HR app's own checks (`apps/oto-app`: typecheck, the `tests/*.check.ts` set, the view checks) and `apps/api`'s text pins that name HR files. Scoped runs only; do not wait on CI.
- Do not deploy anywhere. The lead session deploys the branch to staging, proves it, and releases it to production.
- Write your report to `docs/progress/plans/till-on-production/reports/hr-join.md` on your branch and push after every finished stage (conflicts settled, migrations planned, checks run), so the lead session can follow by fetching the branch. Branch name: `codex/hr-join-20261211`.
- Speed matters: staff use the live app today and the park opens at 10:00. Join first, prove the app builds and its migrations run on both ledger shapes, then the wider checks.

## Held features

Main's HR app carries work the owner had kept off production: the payroll incentive clause (SCRUM-1075), the booth voucher bonus (SCRUM-1076) and face clock-in. Do not remove them and do not switch them on. Report for each one whether a switch already keeps it hidden, and where, so the owner can decide.

## Rules that always apply

- Commits per `CONTRIBUTING.md`: `type(scope): summary`, bullet body, `Refs:` footer, no attribution lines of any kind, write about the system and never about the commercial arrangement.
- No staff names, phone numbers, salaries or children's details in commits, the report or tests.
- The repository is public.

## Working efficiently

- Never wait on CI and do not run the long suites. Typecheck, the HR app's own check files that touch what you merged, and the two migration proof runs are the bar. Deploys go to Render directly by commit, without the CI flow.
- Do not open a pull request. Push the branch and keep the report file current.

## Report (short)

Branch name and head commit; conflicts and how each was settled; the migration plan and both proof runs; checks run with results, and checks NOT run; anything you were unsure of; the three held features and their switches.
