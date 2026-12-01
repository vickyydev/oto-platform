# HR user directory and temporary password handover

The production User Management screen discarded a successful provisioning response when its user list refreshed. The HR app now keeps the one-time receipt in the current administrator's view until dismissal. A linked active account also has an **Issue replacement temporary password** action. The launcher identifies the target from its own account directory, asks the administrator to confirm, and calls the existing platform reset endpoint. That endpoint checks scope and role authority, signs out existing sessions, and forces a password change on the next sign-in. Issuing the password requires no SMS.

The directory searches name, email, role and phone, combines role, status and branch-access filters, and sorts by account creation, name in either direction or most recent login. A branch filter includes users with access to all branches. Pages can show 10, 25 or 50 rows. Searches and filter changes start on page one.

## Verification

- The HR application's 21 directory and administration UI checks passed. They cover a delayed list refresh, late success after authority loss, sorted and filtered pages, formatted phone search, empty results and clearing filters.
- The mainline launcher passed 116 tests. The isolated API review passed 31 tests including the previous password refusal and the scope of an administrator's reset. The launcher and API typechecks passed. The HR typecheck stayed at 410 against a ceiling of 411.
- On staging the signed-in administrator searched for a synthetic manager, combined filters, changed page size and navigated between pages. The first password survived a refresh. The launcher separately confirmed the replacement. The new password signed in to the same account and required a change. The old password was refused. The test logins were deactivated.
- [Directory on staging](../../jira-comments/attachments/SCRUM-1107/filtered-user-directory.png), [first password after refresh](../../jira-comments/attachments/SCRUM-1106/first-password-after-refresh.png), [second page](../../jira-comments/attachments/SCRUM-1107/second-page.png) and [replacement password](../../jira-comments/attachments/SCRUM-1106/replacement-password.png). Passwords are masked in every screenshot.

## Releases

| Service | Source | Render deployment |
| --- | --- | --- |
| HR staging | `f43a97a431f81f0a296a879c0afdb9406ed0a46e` | `dep-dc79l67lk1mc739v8qk0` |
| Launcher staging | `751bb04103236e4f5acde34f13f25dccc0c5e254` | `dep-dc79iinlot8c738vskvg` |
| HR production | `37eb209d3a9ca7b053776f5c3a7e21d651996f67` | `dep-dc79mth5efls73fn3gdg` |
| Launcher production | `56dcca9bbe895950efc38cf62e33a6dcfab416b7` | `dep-dc79kujrjlhs739atpmg` |

Each production change was applied separately to that service's previously live source. The changed HR and launcher files matched the versions tested on staging. The production HR health endpoint returned 200. The official HR and launcher domains served the new controls, and a signed-out request to the account directory returned 401. The authenticated password rotation was verified on staging. QA removed the unlinked staging profile and confirmed both linked test logins were inactive in HR and the suite.

The owner authorized the isolated release checks after two pre-existing Console failures. The [shared workflow for the main change](https://github.com/vickyydev/oto-platform/actions/runs/46621169235) and the [final label revision](https://github.com/vickyydev/oto-platform/actions/runs/46622098333) are tracked independently.
