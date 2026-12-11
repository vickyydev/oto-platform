# HR join for the till release

11 December 2026 ? SCRUM-1242 ? `codex/hr-join-20261211` ? [Branch head](https://github.com/vickyydev/oto-platform/commits/codex/hr-join-20261211)

The merge joins live HR `1162242e4a99621d5557325b1435e4d01c3037c8` to main `5677791fa1debf181c76aac0deeedb3ced7e19ff`. The merge base is `6cd1569d7`. Git found 18 live-only patches and 20 equivalents on main. The source and database checks below use local copies. [Brief](../HR_JOIN_BRIEF.md) ? [Corrected ledger facts](../HR_LEDGER_FACTS.md)

## Conflict decisions

| Paths out of the 24 conflicts | Resolution |
| --- | --- |
| App router, sidebar, manager HR middleware, attendance and salary checks | The live rule wins over main's SCRUM-1128 exception. An ordinary manager subject to the daily-work restriction has no Payroll menu or payslip list or file access, including their own. Staff self-service and the separate accountant grant continue. |
| Branches page, payroll clause page, accountant API check | Kept main's full Branches table for assigned branches and its delete-data check, clause revenue types and designated preparation-grant check. The two revisions agree on accountant profile edits, the designated accountant's setup and draft access, final approval restrictions and salary visibility. |
| Event editor, Studio events, notification bell, server routes | Kept the shared host controls and leave decisions alongside main's programme notices, POS deposit states, booking routes and approval notifications. The merged scheduling picker also retains the live department label for otherwise identical shifts. |
| BEO routes, paid-line reader and check, PDF, PDF API check | Main's shared PDF builder already carries the live host lists. Its park-group-owned deposit setting implements the live missing-row and foreign-park behavior. The paid-line check exercises both cases and all four edit paths. Kept the hash for the matching PDF source. |
| CI workflow and signed-document checks | Kept both warning-letter and POS event checks and main's offboarding confirmation inputs. |
| Journal and four snapshots | Kept main's complete migration tree byte-for-byte. All 64 live SQL files match main; three shared tags have earlier timestamps on live. |

## Migration rehearsal

The 07:45 production backup contains 64 receipts. The 07:34 staging copy contains all 77 main entries and two earlier receipts outside today's journal. The live server also booted locally with a missing receipt and a mismatched hash. The backups establish the actual histories.

We chose the one-off preparation before the normal app migrator. It applies main's original SQL for 0062?0068 and 0071 in order and records each original hash and timestamp. The ordinary migrator then applies 0074?0078. Staging already has all thirteen. The four earlier live migrations added leave requests, employment history, accountant grants and supporting hosts. The eight prerequisites touch other tables, triggers and views.

First rehearsal on the supplied structures applied eight plus five on the production copy and zero on the staging copy. All prior receipts survived, and both retries applied zero. The structure comparison found the staging-only undo table created by the existing older-party repair job. The next checkpoint incorporates its empty, owner-only structure and records the final comparison, app starts and scoped checks.

## Held features on main

| Feature | Visibility and activation in source |
| --- | --- |
| Payroll incentive clauses, SCRUM-1075 | Both lines expose the Rewards link to authorized payroll users. The API requires salary-view access to read clauses and payroll-management access to approve them. Approval creates a dated rule. There is no separate visibility switch. [Rewards page](../../../../../apps/oto-app/client/src/pages/payroll-rewards-page.tsx) · [Payroll routes](../../../../../apps/oto-app/server/payroll/routes.ts) |
| Booth voucher bonus, SCRUM-1076 | Payroll Rewards exposes the settings and Month End exposes the report. An effective booth rule for the park group activates the calculation. Without that rule the report returns inactive. There is no separate switch hiding the controls. [Rewards page](../../../../../apps/oto-app/client/src/pages/payroll-rewards-page.tsx) · [Month End](../../../../../apps/oto-app/client/src/pages/payroll-month-end-page.tsx) · [Bonus calculation](../../../../../apps/oto-app/server/payroll/booth-bonus.ts) |
| Face clock-in | The production startup guard rejects `USE_AWS_REKOGNITION=true`. The separate pilot requires service `oto-app-staging`, the configured tenant and kiosk, and AWS identity configuration. [Startup guard](../../../../../apps/oto-app/server/config/env.ts) · [Pilot device check](../../../../../apps/oto-app/server/lib/faceClockPilot.ts) |
