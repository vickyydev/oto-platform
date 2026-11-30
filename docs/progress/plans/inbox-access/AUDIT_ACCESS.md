# Inbox access audit (SCRUM-1087), code only, read-only

Source read: `origin/main` at `b5c6af872` (clean worktree `C:/oto-lanes/parkday-20261130`, HEAD == origin/main).
Nothing was changed, deployed or run on staging. Staging numbers quoted below are from the
recorded SCRUM-795 run of 9 Nov 2026 (docs/progress/STATUS.md:2296) and must be re-counted
with the read-only queries in section 6 before any backfill.

---

## 1. How an account gets into the Inbox

### 1.1 The permission and the roles

- `app:inbox:access` is the door permission: `packages/shared/src/permissions.ts:427`.
- No system bundle carries any `inbox:*` permission or `app:inbox:access` except through `ALL`:
  - `operator_admin` = `ALL` (`permissions.ts:450-452`, `:530`) and `platform_admin` = every permission (`:529`).
  - `branch_manager` (`:531-629`), `reception` (`:630-674`), `staff` (`:680-686`), `support` (`:695-704`): none.
- The three Inbox roles are OPERATOR roles (not system roles) laid by platform-sync, insert-if-absent:
  `INBOX_ROLES` `permissions.ts:723`, bundles `:726-758`:
  - `inbox_agent`: `app:inbox:access`, `inbox:conversation:read|reply|handle`, `inbox:dashboard:read`, `assistant:ask:use`.
  - `inbox_manager`: agent + `assign`, `move`, `reopen`, `inbox:template:manage`.
  - `inbox_admin`: manager + `inbox:channel:manage`, `inbox:routing:manage`, `inbox:kb:manage`, `inbox:ai:manage`.
  - `inbox:contact:erase` is in none (only `operator_admin`/`platform_admin`).
- Intended scopes (comment `permissions.ts:714-719`, plan `docs/progress/plans/inbox-build/PLAN.md:238-259`):
  - `inbox_agent` at a team's DEPARTMENT = "in the team".
  - `inbox_manager` operator-wide (owner, GM) or at a BRANCH (branch manager).
  - `inbox_admin` operator-wide.
  - "Manual-only" people (GM, coordinator): see only threads they hold a slot on.
- Record scope cannot be granted at all (`apps/api/src/services/access-control.ts:193-212`), so a
  department is the narrowest grantable scope.

### 1.2 Roles, teams and departments laid by platform-sync

`packages/db/src/seed/inbox.ts` `syncInboxSetup` (`:738-827`), run on every staging deploy:
- Roles: `syncRoles` `:467-500`. Permissions are laid ONLY when the role row is created.
- `INBOX_ROLE_LATE_GRANTS` `:424-428`: `inbox_agent` and `inbox_manager` get `assistant:ask:use`,
  `inbox_admin` gets `inbox:kb:manage`, `inbox:ai:manage`, `assistant:ask:use`; added to an existing
  role insert-if-absent on EVERY sync run (`:488-496`).
- Departments: three branchless ones, `birthdays & events`, `marketing`, `gm` (`:75-80`, `:745-748`),
  plus `reception` at every live branch (`:82-83`, `:771`). `department()` (`:431-464`) first keeps a
  team's existing HR-mirrored department (`external_id` not null), then finds by name, else creates.
- Teams: `birthdays` (branchless), `reception` per live branch, `marketing`, `gm` (`:750-818`).
  Four team kinds only. Every other department (restaurant/kitchen, floor, nanny, HR's own) has no team.
- Console Teams page: `apps/console/src/pages/TeamsRouting.tsx:133`, `:268` says "People join through
  Inbox role assignments for this department" (team -> department link is editable there).

### 1.3 What each door checks

| Step | Check | Where |
|---|---|---|
| Launcher tile | `app:inbox:access` held at ANY scope in `/me/permissions` | `apps/launcher/src/suite/apps.ts:145-155`, `:175-177`; `apps/launcher/src/auth/SessionContext.tsx:120-126`; registry state can hide it (`apps.ts:204-221`, table `core.app_registry`) |
| Hand-off mint | department-held app permission counts (SCRUM-592), else `requirePermission` at the session branch | `apps/api/src/routes/auth.ts:293-301`; `access-control.ts:534-554` |
| Sign-in seat | a department grant seats at its branch, a branchless one operator-wide | `access-control.ts:464-517` |
| `GET /inbox/me` | `app:inbox:access` somewhere in the operator | `apps/api/src/routes/inbox-read.ts:58-68`, `:91` |
| Lists, threads, dashboard | `inbox:conversation:read` somewhere in the operator | `inbox-read.ts:134` and the other read routes |
| Which conversations | operator-wide read sees all; branch read that branch; department read that team's; anyone their slots | `apps/api/src/services/inbox/read-visibility.ts:49-66`, `:92-111` |
| View / tabs | operator-wide = owner; team department = that team's view; any other reader = `staff` (Mine/Team/Handled) | `apps/api/src/services/inbox/read.ts:916-930`; `packages/shared/src/inbox.ts:94-111` |
| Assignable people | every ACTIVE account holding `inbox:conversation:read` anywhere | `read.ts:965-994` |
| Per-account narrowing (SCRUM-993) | optional category/channel limits; never adds access; operator admins exempt | `apps/api/src/services/inbox/access.ts:9-61`; `apps/api/src/services/account-inbox-access.ts` |

Consequence: `inbox_agent` at a department that has NO team is a working "manual-only" seat: the person
opens the Inbox, sees only threads they are put on, and appears in the assign pickers.

---

## 2. How the staging staff logins were made, and what Inbox access they got

Three paths create staff logins; none grants any Inbox role.

1. SCRUM-795 one-off script (the staging staff logins): `packages/db/scripts/otoapp-staff-accounts.ts`,
   logic `packages/db/src/otoapp-staff-accounts.ts`. Mapping `OTO_APP_ROLE_TO_PLATFORM` `:178-185`:
   - HR `staff`, `advisor` -> the OTO App tile alone (`app_access_oto_app` at operator scope).
   - HR `manager` -> `branch_manager` at each of their parks.
   - HR `admin`, `operator_admin` -> `operator_admin` operator-wide.
   - `global_admin` -> skipped.
   Recorded run on staging, 9 Nov (STATUS.md:2296): 51 accounts = 6 `operator_admin`, 11 `branch_manager`
   (20 park assignments), 33 staff + 1 advisor tile-only; 14 HR users got no account (13 no phone,
   1 phone already taken); 13 inactive skipped. Inbox result: only the 6 admins can open the Inbox
   (through `ALL`); the 11 managers and 34 tile-only people cannot.
2. HR app "give a suite sign-in" (SCRUM-539) and the HR app's employee onboarding:
   `apps/oto-app/server/lib/employeeSuiteProvision.ts` -> `apps/oto-app/server/lib/suiteSignIn.ts:81-88`
   -> `POST /admin/apps/oto_app/suite-sign-ins` -> `provisionExistingOtoAppUser`
   (`apps/api/src/services/otoapp-provision.ts:90-264`). It "cannot grant anything but
   `app:oto_app:access`" (`:38-48`, grant at `:229-232`). A NEW staff login made today gets no Inbox.
3. Console Login Users create / Permissions dialog: only `reception`, `staff`, `branch_manager`,
   `operator_admin`, at a branch or operator-wide (`packages/admin-screens/src/accounts/LoginUsersPanel.tsx:57`,
   `packages/admin-screens/src/roles/AccountPermissionsDialog.tsx:19`, `:71-75`, `:107-110`). No Inbox role,
   no department scope.

The 15-minute employee copy (`apps/api/src/services/otoapp-employee-sync.ts`) links accounts to their
employee copy (`linkAccount` `:633-670`, audited `account.employee_link`) and the department copy sets
`employee.department_id` from the HR primary department (`apps/api/src/services/otoapp-department-sync.ts:194-248`,
audited `employee.mirror_department`). Nothing reads `employee.department_id` to grant anything: a
person's HR department never becomes a team membership. The only Inbox grants in code are the demo seed's
(`packages/db/src/seed/inbox-demo.ts:174-193`).

A person whose department has no Inbox team: today, no access at all (they hold no Inbox role). If given
`inbox_agent` at their own department they become manual-only (section 1.3). A person with no employee
link or no department cannot be placed by department, and there is no API to create a department
(`apps/api/src/routes/departments.ts` is read-only) and record scope is refused.

---

## 3. Which roles already carry Inbox permissions

| Role | Inbox? |
|---|---|
| `platform_admin` | yes, everything |
| `operator_admin` | yes, everything incl. `inbox:contact:erase` (via `ALL`) |
| `inbox_admin` / `inbox_manager` / `inbox_agent` | yes (section 1.1) |
| `branch_manager`, `reception`, `staff`, `support` | NO |
| `app_access_inbox` (made by Console Apps > Inbox link, `apps/api/src/services/app-identity.ts:24-62`) | `app:inbox:access` ONLY: opens `/inbox/me`, every list answers 403, no tabs |
| `app_access_oto_app` (all tile-only staff) | NO |
| "restaurant" | no such role exists; it is a department |

---

## 4. Gaps that stop "every staff member has Inbox access with their own account"

G1. No staff login carries an Inbox role. 34 tile-only people and 11 managers on staging (9 Nov count)
cannot see the Inbox tile. Cause: `packages/db/src/otoapp-staff-accounts.ts:178-185`;
`apps/api/src/services/otoapp-provision.ts:229-232`; bundles `packages/shared/src/permissions.ts:531-686`.
Smallest fix: an audited, idempotent backfill (section 5, step 2) giving `inbox_agent` at each person's
employee department and `inbox_manager` at each `branch_manager` branch. Adding inbox permissions to the
`staff`/`reception` bundles would NOT work: the tile-only staff hold neither, and a branch-scoped read
shows every conversation of the park instead of the team's.

G2. New staff never get it. Nothing turns an HR department into an `inbox_agent` grant, on creation or
on a department change. Hook points: `otoapp-employee-sync.ts` after `linkAccount` (`:510`, `:566`, `:604`)
and after `employee.mirror_department` (`otoapp-department-sync.ts:239-246`). Smallest fix: one
reconcile call in the employee copy's per-operator transaction (runs every 15 minutes and covers all three
creation paths). Needs provenance so a department move removes only the grant the sync laid, never one an
administrator made: either a nullable `source` column on `core.role_assignment` (migration) or the rule
"the sync owns `inbox_agent` at an HR-mirrored department (`department.external_id` not null)".

G3. No screen can make someone a team member. `AccountPermissionsDialog.tsx:19` offers 4 system roles,
`:71-75`/`:107-110` only branch/operator scope, while `TeamsRouting.tsx:268` tells admins people join
"through Inbox role assignments for this department". The API already accepts it
(`apps/api/src/routes/accounts.ts:37-41`, `:304-381`, audited `role_assignment.create`, client id replay,
unique index `packages/db/src/schema/tenancy.ts:305`; department scope check `access-control.ts:179-191`).
Smallest fix: add the three inbox roles and a "Department — <name>" scope option (departments from the
directory) to the dialog. UI only.

G4. Apps > Inbox gives a door to an empty room. `app_access_inbox` carries only `app:inbox:access`
(`app-identity.ts:24-62`; `packages/admin-screens/src/apps/AccountAppsDialog.tsx:57-82`).
Smallest fix: leave Inbox out of the Apps dialog (or point it at the Permissions dialog).

G5. People who cannot be placed: the 14 HR users with no account, and any account with no employee link
or no department. Department scope is the narrowest grantable scope and departments cannot be created
through the API. Owner decision: give them a department in the HR app (the copy then places them),
or name a team.

G6. Late grants are re-added on every deploy. `packages/db/src/seed/inbox.ts:488-496` inserts
`INBOX_ROLE_LATE_GRANTS` whenever the role exists, so taking `assistant:ask:use` out of `inbox_agent` is
undone at the next platform-sync, contrary to the comment at `:410-414`. Matters if the owner does not
want the assistant switched on for all staff (D3). Smallest fix: lay a late grant once (record it, e.g.
an audit row per role and permission, and skip when present).

G7. A grant at an archived HR department stays. `assertScopeOwned` reads only the department's branch
(`access-control.ts:146-147`, `:179-191`), but mirrored departments now carry `archived_at`
(`otoapp-department-sync.ts:152-188`). Covered by G2's reconcile; note only.

Not gaps: sign-in and POS behaviour do not change when a department grant is added (`seatReachOf`
returns operator reach first; `anyBranchReach` ignores department grants), the HR app's role mapping
ignores non-system roles (`apps/api/src/services/oto-app-users.ts:459-468`), a leaver restriction already
withdraws every role but the OTO App tile (`apps/api/src/services/otoapp-lifecycle-restriction.ts:110`,
`:128`, `:207`), and deactivation drops the person from the assignable list (`read.ts:982`). Granting a
role sends nothing out (hand-over notices are queued only by the assistant's birthday hand-over,
`apps/api/src/services/inbox/handover-notice.ts`).

Side effects the owner should know before G1/G2:
- `inbox_agent` and `inbox_manager` include `assistant:ask:use`: the launcher's AI assistant switches on
  for every person given Inbox access (model calls; tool calls run as the person).
- Every Inbox reader appears in the assign and slot pickers (about 50 names on staging).
- Non-team staff see an empty "staff" view until somebody assigns them a thread.

---

## 5. Proposed plan (owner decisions first)

Decisions:
- D1. Every active staff login gets Inbox access (team queue for team departments, manual-only for
  everyone else), or only the team departments? Recommended: everyone, as asked.
- D2. Branch managers get `inbox_manager` at their park (plan default). Recommended: yes.
- D3. Accept the launcher assistant switching on for all staff, or keep it off (then G6 first).
- D4. People with no department or no account: fix in the HR app (recommended), or name a team.

Steps:
1. Read-only staging recount (section 6).
2. Backfill (data, staging): new service `apps/api/src/services/inbox/staff-access.ts`
   (`reconcileInboxStaffAccess(db, ctx, { operatorId, actorAccountId, apply })`) plus script
   `apps/api/scripts/inbox-staff-access.ts`, dry run by default, `--apply --actor <owner account id>`,
   one transaction per person, `role_assignment` insert ON CONFLICT DO NOTHING on
   `role_assignment_unique`, `audit.record` `role_assignment.create` with request id
   `script:inbox-staff-access`, counts and ids only (precedent: SCRUM-795's script). Run as a one-off job
   on oto-api-staging (no restart). Skips operator admins, inactive accounts, accounts already holding
   `inbox:conversation:read`, and people with no department (listed by id).
3. Automatic (code): call the same per-account reconcile from the employee copy (G2).
4. Console (code): Permissions dialog inbox roles + department scope (G3); drop Inbox from Apps (G4).
5. Optional: G6 one-time late grants.
6. Proof with a ZZ TEST login only: tile shows, Inbox opens, team view correct, manual-only view empty,
   no message sent.

---

## 6. Read-only queries for the staging reader (counts and department names only)

Run through `node scripts/agent/render.mjs job "cd apps/api && node -e \"...\""` as earlier read-only jobs.

```sql
-- Q1 inbox role permissions as laid (late grants applied?)
select r.name, count(*) as perms, bool_or(rp.permission='assistant:ask:use') as ask,
       bool_or(rp.permission='app:inbox:access') as door
from core.role r join core.role_permission rp on rp.role_id=r.id
where r.name in ('inbox_agent','inbox_manager','inbox_admin','app_access_inbox') group by r.name;

-- Q2 teams and their departments
select t.key, (t.branch_id is not null) as at_branch, d.name as department,
       (d.external_id is not null) as hr_mirrored, (d.archived_at is not null) as archived
from inbox.team t left join core.department d on d.id=t.department_id order by t.sort_order;

-- Q3 active accounts with / without the Inbox door
with door as (select distinct ra.account_id from core.role_assignment ra
  join core.role_permission rp on rp.role_id=ra.role_id
  where rp.permission='app:inbox:access' and ra.archived_at is null)
select count(*) filter (where d.account_id is not null) as with_inbox,
       count(*) filter (where d.account_id is null) as without_inbox
from core.account a left join door d on d.account_id=a.id where a.status='active';

-- Q4 accounts without the door, by employee department and whether it has a team
with door as (same as Q3)
select coalesce(dep.name,'(no department)') as department, (t.id is not null) as has_team,
       (a.employee_id is null) as no_employee_link, count(*)
from core.account a left join door d on d.account_id=a.id
left join core.employee e on e.id=a.employee_id
left join core.department dep on dep.id=e.department_id
left join inbox.team t on t.department_id=dep.id
where a.status='active' and d.account_id is null group by 1,2,3 order by 4 desc;

-- Q5 branch managers without inbox_manager, and the Inbox tile state
select count(distinct ra.account_id) from core.role_assignment ra join core.role r on r.id=ra.role_id
where r.name='branch_manager' and ra.archived_at is null;
select key, tile_state from core.app_registry where key='inbox';
```
