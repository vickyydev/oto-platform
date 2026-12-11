# HR join for the till release

**Branch** `codex/hr-join-20261211` · **Verified application commit** [7bc51ca36a55183c5a65d8d3883862f5853585d5](https://github.com/vickyydev/oto-platform/commit/7bc51ca36a55183c5a65d8d3883862f5853585d5) · [Current branch head](https://github.com/vickyydev/oto-platform/commits/codex/hr-join-20261211)

On 11 December, merge `a66a56355` joined live HR `1162242e4` and main `5677791fa`. Both are ancestors. The joined app built and started on both supplied database copies. Hosted staging and the rehearsal on a full copy of production remain with the lead. [Join brief](../HR_JOIN_BRIEF.md) · [Corrected migration instructions](../HR_LEDGER_FACTS.md)

## The 24 conflicts

| Files | Resolution |
| --- | --- |
| App router, sidebar, manager HR middleware, attendance and salary checks | The live rule wins over main's SCRUM-1128 exception. A restricted manager cannot open Payroll, including their own payslip list or files. Staff self-service continues. |
| Branches page, payroll clauses page, accountant API check | Managers retain the full Branches page for assigned branches and the delete-data permission check. Kept main's clause types. The accountant grant, designated setup and draft access, final approval restrictions and salary permissions agree with live. |
| Event editor, Studio events, notification bell, server routes | Kept the shared host controls and leave decisions alongside main's programme notices, POS deposit states, booking routes and approval notifications. Scheduling also retains the live department labels for otherwise identical shifts. |
| BEO routes, paid-line reader and check, PDF, PDF API check | Main's shared PDF builder carries the live host lists. Its deposit reader looks up the party's own park group. Tests cover a missing setting, a foreign setting and all four edit paths. Kept the hash for the matching PDF source. |
| CI workflow and signed-document checks | Kept warning-letter and POS event checks and main's offboarding confirmation inputs. |
| Journal and four snapshots | Main's entire migration tree is byte-identical. All 64 live SQL files match main. The live receipts for 0069, 0070 and 0072 have earlier timestamps. |

## Migration rehearsal

The lead's release order is `node dist/reconcile-hr-join.cjs` from the built app directory, followed by `npm run db:migrate`. The one-off verifies hashes, locks the ledger and runs the eight missed SQL files in order in one transaction. Those files leave intact the earlier live changes for leave requests, former employment, accountant grants and supporting hosts. It also creates the older-party repair job's empty undo table using that job's access controls. Neither copy had rows or non-owner table grants on that table after the rehearsal.

| Local backup copy, Bangkok time | One-off applied | Normal migrator applied | Repeat of both | Original receipts |
| --- | --- | --- | --- | --- |
| Production, 07:45 | 0062, 0063, 0064, 0065, 0066, 0067, 0068, 0071 | 0074, 0075, 0076, 0077, 0078 | 0 | All 64 preserved, 77 final |
| Staging, 07:34 | 0 | 0 | 0 | All 79 preserved, including both historical receipts outside main's 77-entry journal |

Both local PostgreSQL 16.14 copies served the app with HTTP 200 and returned the expected 401 for anonymous `/api/user`. Their `otoapp` structure dumps matched byte-for-byte after excluding ownership, grants and random dump control lines. SHA-256 `19d60629b50e90f97489a91167f6ca56b2af2a94ab6d7ee8c72bdd3ae2e04645`. Two implicit aliases printed differently in the raw `otoapp_v` view SQL. After an identical dump and restore, both schemas together matched byte-for-byte, SHA-256 `69719bd7e399f9301687961ab1fb12382ac35a658ae40f966af2be102b89f3ef`.

An incorrect hash on either lineage was refused. A forced failure in the eighth file rolled back all seven preceding files, the ledger writes and the undo table. Two simultaneous preparations applied eight and zero respectively.

## Scoped checks

- The app built. Its full TypeScript output matched main's 404 diagnostics by file, code and message, within the ratchet limit of 409. The one-off compiled with zero diagnostics. Explicit lint on all 14 changed code files matched main's existing 24 errors and 99 warnings.
- 38 HR check files passed on their intended local fixtures. Eight API test files passed all 179 tests. The scheduling picker retained department and role filtering and labelled only ambiguous choices.
- **Existing database difference.** The document check expects the optional `employee_offboarding_one_open` index. Both backups lack it. Main and the joined app stopped at the same assertion on the staging-shaped copy. The joined app passed all 43 document checks on a freshly migrated database. The join preserves the index state in each backup.
- Full monorepo CI, full-data rehearsal and hosted staging checks were outside this branch run. The copies contained schema and migration receipts only. No service was deployed, and production was never contacted.

<details>
<summary>Check files</summary>

**HR and access**  `admin-managed-ui`, `attendance`, `branches-page-ui`, `checklist-assignees-today`, `contract-pdf-paths`, `db-pool-error`, `documents`, `former-employment` (create, check and cleanup), `former-face`, `leave-balance-reach`, `leave-correction`, `platform-role-mapping`, `platform-salary-permission`, `s673-schedule-view-as`, `signed-documents-routes`, `tenant-ownership`, `timekeeping-review`, `warning-letter`.

**Payroll**  `manager-own-payslips`, `payroll-config`, `payroll-cutover`, `payroll-lifecycle`, `payroll-preparation-access`, `salary-visibility`.

**Events, till and views**  `approval-requests`, `beo-adults-view`, `beo-paid-lines`, `beo-papers-routes`, `beo-record-view`, `beo-record-view-db`, `beo-same-dish`, `calendar-hosts`, `custom-party`, `directory-party-booking`, `kitchen-plan-view`, `party-send-preview`, `s945-kitchen-view`, `tom-beo-review`.

**API**  `s1036-1037-hr-requests-review`, `s1058-activity-log-pay-review`, `s1179-accountant-access-review`, `s217b-r5`, `s217b-r5-review`, `s217b-r6`, `s217b-r6-review`, `s633-missing-route-navigation-review`.

</details>

## Held features

| Feature | Existing control |
| --- | --- |
| Payroll incentive clauses, SCRUM-1075 | Both lines show the Rewards link to authorized users. Salary-view access permits reading, and payroll-management access permits approval. Approval creates a dated rule. There is no separate switch to hide the page. [Rewards](../../../../../apps/oto-app/client/src/pages/payroll-rewards-page.tsx) · [Routes](../../../../../apps/oto-app/server/payroll/routes.ts) |
| Booth voucher bonus, SCRUM-1076 | Rewards and Month End expose the controls. Calculations stay inactive until the park group has an effective booth rule. There is no separate switch to hide the controls. [Rewards](../../../../../apps/oto-app/client/src/pages/payroll-rewards-page.tsx) · [Month End](../../../../../apps/oto-app/client/src/pages/payroll-month-end-page.tsx) · [Calculation](../../../../../apps/oto-app/server/payroll/booth-bonus.ts) |
| Face clock-in | Production startup rejects `USE_AWS_REKOGNITION=true`. The pilot requires the staging service, its configured tenant and kiosk, and AWS identity configuration. [Startup guard](../../../../../apps/oto-app/server/config/env.ts) · [Pilot check](../../../../../apps/oto-app/server/lib/faceClockPilot.ts) |
