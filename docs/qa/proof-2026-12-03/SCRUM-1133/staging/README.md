# SCRUM-1133 staging proof, 3 December 2026

A manager's Branches page has its kiosk link and check-in tools again (the owner, 3 December, after
the operations lead's review of SCRUM-1115: "give them access for this tab"). A manager sees the
full Branches table for the branches they are assigned to, with the Kiosk URL and its copy button
and the Check-in Tools (the guest check-in QR with its link, Download and Copy, and Staff Kiosk Setup
with its code, countdown and link). What the server keeps for administrators is not shown to a
manager and stays refused: Add Branch, edit, delete, logo, "Set up time clock" and the time clock
tablet routes. Everything else SCRUM-1115 closed stays closed.

**Release.** oto-app-staging at `4198f73abbcfd927d6ea54a58fa1d1ccb6edb5b2` (deploy
`dep-dc8j2ja9lscs738dv460`, live 09:10 UTC, 16:10 at the park; no migration). The HR app's own
runtime answer read `4198f73ab…` before any step (`attempt-01/receipt.json`,
`runtimeContainsSha: true`).

**How.** `driver.mjs` (one Chrome through Playwright from `apps/pos`) signed in through the launcher
with the staging administrator (credentials only through `need()`); steps in `steps/`, each picture
looked at before the next. The page safety net aborted every page write but one: the ZZ TEST
branch's own kiosk set-up code (`allowedWrites`, one entry). The harness's own writes were only the
proof's ZZ TEST records (`harnessWrites`). Nothing was sent to anyone.

**The manager.** No HR manager sign-in exists on staging for a proof (SCRUM-1115's two were
deactivated after its proof; the till's staging manager has no HR user). So the administrator made,
in the HR app: a branch "ZZ TEST SCRUM-1133" (address "ZZ TEST address, not a real place"), an
employee "ZZ TEST SCRUM-1133 Manager" in it, and that employee's login with Enable login, access
level MANAGER, selected branch: the ZZ TEST branch only. The launcher asked for a new password at
the first sign-in; the chosen one lived in memory only. The manager's branch list held one branch,
their own.

**Kiosk codes and paired tablets.** Making a set-up code only inserts one single-use, expiring code
row (`createKioskCode`, `apps/oto-app/server/kiosk-auth.ts`, called by
`POST /api/branches/:branchId/kiosk-code`); it never ends or replaces a paired device. The proof made
one, on its own ZZ TEST branch only, at 09:11:46 UTC; it was never copied, opened or scanned and
expired unused ten minutes later. No real branch's code was made, no tablet was registered, renamed
or revoked, no real branch was changed.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 03 | The manager opens Branches and copies the Kiosk URL | the table with Logo, Name, Address, Kiosk URL, Check-in Tools, one row (their ZZ TEST branch); no Add Branch, no Created or Actions column, no "Set up time clock", no edit, logo or delete button; Copy URL turns to "Copied!" and the clipboard holds that branch's kiosk address | `attempt-01/p01-manager-branches-tools.png` |
| 04 | The manager opens the Guest Check-in QR, then closes it | the read answers 200; the dialog with its QR, the check-in link, Download and Copy URL (QR and link masked) | `attempt-01/p02-manager-checkin-qr.png` |
| 05 | The manager opens Staff Kiosk Setup on their branch, then closes it | the code answers 200; "Reception Kiosk Setup", the 9:59 countdown, the set-up QR (masked) and Copy URL | `attempt-01/p03-manager-kiosk-setup.png` |
| 06 | The manager's direct requests, shown on a labelled card (every id as `:id`) | their own branch's QR 200; the QR of two of the park's three real branches 403 and of an id no branch has 403; the tablet list of their own branch, all tablets, registering a tablet, editing and deleting the branch 403; contracts, payroll history and settings 403, each with the fence's "Manager access is limited to Daily Operations and assigned branches in HR." | `attempt-01/p04-manager-requests-card.png` |
| 07 | The manager opens `/contracts` by its address | Access Denied, as SCRUM-1115 left it | `attempt-01/p05-manager-contracts-refused.png` |
| 08 | The administrator opens Branches | unchanged: Add Branch, Logo, Name, Address, Kiosk URL with "Set up time clock", Check-in Tools, Created, Actions (logo, edit, delete) on every row; every real branch's logo, name and address masked | `attempt-01/p06-admin-branches-unchanged.png` |

**Another park group's branch** was not tried on staging: the administrator reads only their own
park group's branches, so no such id was at hand. It is proved by the checks:
`apps/oto-app/tests/attendance.check.ts` ("a manager's check-in QR and kiosk set-up code: allowed
on an assigned branch, refused on another branch of the park group and on another park group's",
38 of 38 on the landed tree).

**Clean-up (step 09, read back in step 10).** The manager signed out; the administrator deactivated
the ZZ TEST launcher account (`inactive`; that also ended its sessions and turned the HR app user
off: `isActive false`); a sign-in with it afterwards is refused (401). The HR app then refused to
delete the employee ("Deactivate this account to preserve its HR record": an employee whose login
the platform linked is kept by design, `server/lib/userDeletion.ts`) and so the branch too ("it
still has 1 employee"). **Left on staging, all ZZ TEST and switched off:** the branch "ZZ TEST
SCRUM-1133", the employee "ZZ TEST SCRUM-1133 Manager" (status pending, in that branch only), its
HR user (inactive), its launcher account (inactive) and one expired, unused kiosk set-up code of
that branch. As SCRUM-1115's proof left its two logins.
