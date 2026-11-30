# SCRUM-1087 3A: Inbox access grants on staging, 30 Nov 2026

The data step ran on staging only, OTO operator `01a0bbdc-8c41-7204-bd58-2b92bd7dda75`. It used no deploy, restart or setting change, and sent nothing outward.

Every write went through the platform's audited admin API, signed in as the staging admin (actor account `01a0bbdc-8c64-7283-aa3b-2af7e79c525d`). The writes ran between 08:59:19Z and 08:59:33Z.

## What changed

| Step | Route (audit action) | Count |
|---|---|---|
| A1 | `PATCH /inbox/teams/:id` (`inbox.team.update`) | 2 teams |
| A2 | `POST /accounts/:id/role-assignments` (`role_assignment.create`): `inbox_agent` at the person's own HR department | 42 (32 hkt-central, 10 robinson-chalong) |
| A3 | same route: `inbox_agent` at Birthdays & Events (`01a1562e-64e5-7988-ab65-02f337aa53de`) for the hkt-central Event Department staff | 4 |
| A4 | same route: `inbox_manager` at branch scope for each `branch_manager` park grant | 20 for 11 people (11 at hkt-central, 9 at robinson-chalong) |

The two A1 team moves:
- Reception · Central Floresta `01a1562e-64ef-7998-a3de-4b3af63c5fe3` moved from `01a0bbdc-8c46-7b87-8f65-5d61156ad636` (archived) to `01a1be9e-afee-72dc-bbda-2feca1541f3a`.
- Reception · Robinson Chalong `01a1562e-64f2-7328-ade4-dba4ccd36630` moved from `01a0c9ae-52dc-7803-8324-a00de6d51f8b` (archived) to `01a1be9e-affc-739b-a447-7990cf42863a`.
- Only `departmentId` was sent. Name and colour were not part of the request and are unchanged.

The read-back is from read-only job `job-dc6jlvqjnfac73ah5log`. The before read was `job-dc6jk349v7es73e43mj0`.

| Measure | Before | After |
|---|---|---|
| OTO HR staff logins | 51 | 51 |
| Staff with the Inbox door | 6 | 50 |
| Staff without the door | 45 | **1** |
| Door without read | 0 | 0 |
| Reception teams on archived departments | 2 | 0 |
| Audit rows since 08:59Z | – | 66 `role_assignment.create` and 2 `inbox.team.update`, from 1 actor |
| HR app Inbox bells since 08:59Z | – | 0 |

- **Why the "without the door" count is 1 and not the planned 3.** Two of the three staff with no department hold `branch_manager` at both parks, so A4 gave them `inbox_manager` there. Those two accounts are `01a1bf55-41dc-7476-8c99-9919317fb311` and `01a1bf55-43bf-760a-aa42-efbd1772c2de`.
  - They still have no department, so they belong to no team.
  - As park managers they see both parks' queues.
- **The one account still without the door** is `01a1bf55-41d1-7b1f-87b6-e5815146be71`. It has no employee row and no department, and must be fixed in the HR app.
- **A second dry run on the after read** reported 0 team edits and 0 grants to do, with all 66 grants already held.
- **Snapshot check.** `grants-before.json` lists 109 assignments and `grants-after.json` lists 175. The difference is 66 added and 0 removed, and every added id is one this run created.

Untouched:
- the 6 operator admins;
- the 14 platform-made accounts, including the seeded demo logins;
- the ZZ TEST logins;
- the account with an archived employee row;
- Second Operator and the archived operators;
- the GM and Marketing teams.

Nobody received `inbox_admin` or `inbox:contact:erase`.

## Files (ids only, no names or phone numbers)

The files are in `C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/inbox-access/`:

- `grants-before.json`: every role assignment of every OTO account (130 accounts), plus where each of the 7 OTO teams pointed before the run.
- `grants-after.json`: the same after the run, plus:
  - `created`: the 66 new assignment ids, with account, role, scope and step;
  - `teamEdits`: the two team moves;
  - `diff`.
- `apply-result.json`: the raw output of the apply run.
- `a0-read.txt` and `a5-read.txt`: the read-only job output before and after.
- `tool/`: the scripts.
  - `staff-access-read.cjs` is the read-only job body. It checks `transaction_read_only=on` first.
  - `run-read.mjs` runs that job on Render.
  - `staff-access-lib.mjs` is the pure plan builder, with 8 passing `node:test` cases in `staff-access.test.mjs`.
  - `staff-access.mjs` is the dry-run/apply tool.
  - `staff-access-undo.mjs` reverses the run.

## Undo recipe

All undo writes are audited and use the same admin routes. Run from the `tool/` folder.

1. **Check first (dry run, writes nothing):**
   `node staff-access-undo.mjs ../grants-after.json`
   The last dry run (30 Nov) found all 66 grants and both teams ready to revert.
2. **Undo everything:**
   `node staff-access-undo.mjs ../grants-after.json --apply`
   - It deletes each of the 66 assignments with `DELETE /accounts/:id/role-assignments/:assignmentId` (`role_assignment.delete`). It acts only while the assignment still holds the same role and scope.
   - It moves both reception teams back to their old archived departments with `PATCH /inbox/teams/:id`.
3. **Undo one part only:**
   - by step: add `--only A2`, `A3`, `A4` or `A1` (A1 is the teams);
   - for one person: add `--account <accountId>`.
4. **By hand, for a single grant:**
   `DELETE /accounts/<accountId>/role-assignments/<assignmentId>`, taking the ids from `grants-after.json` → `created`. Once the Console Permissions dialog lists Inbox roles (C3), the same removal can be made there.
5. **Re-check after any undo** with a fresh read-only recount:
   `node run-read.mjs ../undo-read.txt <sinceIso>`

**Caution on reverting the teams (A1).** Moving the reception teams back to the archived departments leaves them with no possible members again. Re-pointing them is worth keeping even if the grants are undone.

## Re-running

`node run-read.mjs ../read.txt` and then `node staff-access.mjs ../read.txt` produce a dry run. That dry run lists only what is missing, for example a new HR login before C2 is deployed. Adding `--apply ../apply-result-2.json` places them.

Each grant uses the Idempotency-Key `scrum1087:<role>:<scopeType>:<scopeId>:<accountId>`. The tool also re-reads the account's live assignments before each write, and the database's unique key prevents a second row.
