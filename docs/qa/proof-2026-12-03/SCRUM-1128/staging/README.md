# SCRUM-1128 staging proof, 3 December 2026

A manager keeps their own payslips (the owner's ruling of 3 December: "should a manager still open
their own payslips? Yes"). SCRUM-1115 had closed the whole payroll family to a manager, their own
payslips too; now the menu shows a manager "My Payslips" and no other payroll item, the page
`/payroll/me/payslips` opens for them, and the server lets them read their own payslips (the list
and each file) and nothing else of payroll.

**Release.** oto-app-staging at `ada0979fca739133fa90519972c82c74bfa052af` (deploy
`dep-dc8hoi6q1p3s73863sog`, live 07:41 UTC, 14:41 at the park; no migration). The HR app's own
runtime answer read `ada0979fc…` before any step (`../../SCRUM-1131/staging/attempt-01/receipt.json`,
`runtimeContainsSha: true`).

**How.** The harness `../../SCRUM-1131/staging/driver.mjs` (one Chrome through Playwright) signed in
through the launcher with the staging administrator (credentials only through `need()`), steps in
`steps/`, each picture looked at before the next. Read only: the harness aborts every page write,
and every request for a payslip file (none was made). No payslip was opened, no name, figure, phone
or email is in a picture or in the receipt.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 01 | The administrator's payroll: the menu and the payroll hub | the Payroll section lists Payroll, Run Payroll, Payroll Profiles, History & Payslips, Statutory Documents, Payroll Setup and My Payslips, as before; the hub's six cards; the administrator's own payslips read 200 (no employee linked, so none), History 200 | `attempt-01/p01-admin-payroll-hub-and-menu.png` (the month cards and every figure masked) |
| 02 | A manager through the launcher: the staging manager sign-in (`STAGING_MANAGER_*`, the till's branch manager) | the launcher signs in (200) and hands off (200); **the HR app refuses it (403): "You are not set up in the OTO App yet … nobody has said which OTO App user you are"**. That platform account has no HR app user linked | `attempt-01/p02-manager-hr-app-not-linked.png` |

**No manager can sign in to the HR app on staging today.** The only staging manager sign-in is the
till's, which has no HR app user; the two synthetic manager logins of SCRUM-1115's proof were
deactivated after that proof. So the manager's own view (the menu with My Payslips alone, the page,
another payroll address refused) was **not seen on staging**. It is proved by the checks, run on the
landed tree under UTC on an embedded Postgres migrated twice:

- `apps/oto-app/tests/manager-own-payslips.check.ts`, 6 of 6: a manager lists their own locked
  payslip and opens it; another person's payslip is 404, another park group's manager is 404 on it,
  the payroll file door is the fence's 403; every payroll route the server registers (112) answers
  a manager the fence's 403 but the two own-payslip reads; a manager who has left (pay only) keeps
  their own and nothing else.
- `apps/oto-app/tests/payroll-lifecycle.check.ts`, 27 of 27, line 314 unchanged (a manager reads
  their own payslips, 200): green again.
- `apps/oto-app/tests/salary-visibility.check.ts` 70 of 70 (a manager with a salary claim stays
  refused History, Profiles and the month's status, and reads their own payslips);
  `payroll-cutover.check.ts` 10 of 10 (the menu: My Payslips alone for a manager, whatever claim);
  `attendance.check.ts` 36 of 36; `apps/api/test/s633-missing-route-navigation-review.test.ts`
  8 of 8 (the page guard: a manager opens `/payroll/me/payslips`, every other payroll page is Access
  Denied, staff and administrators as before).

To see it on staging, an administrator links a ZZ TEST manager login to an HR app user (Login
Users, Apps), or a ZZ TEST manager is provisioned as SCRUM-1115's proof did; then the menu, the page
and a refused payroll address can be pictured with the same harness.
