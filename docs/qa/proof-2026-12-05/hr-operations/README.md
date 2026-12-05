# December HR operations release

Five park use cases were exercised on HR staging before promotion. The combined staging revision was `e3f37b3cfd85cab33cf8994b7a3bc9a990c23d1e`. The production release was built from the running production HR revision `800bd4000e4fadb6e7feb72b215338379ce47012` to keep other staged features out of this incident release.

| Ticket | Staging check |
| --- | --- |
| [SCRUM-1174](../../jira-comments/attachments/SCRUM-1174/) | Search showed one employee. The current profile showed both employment periods, the former signed contract and its historical punches. The former directory entry and an attempted edit returned 404. The current four leave openings were preserved. Preview, apply, repeat, undo and reapply passed on the synthetic pair. |
| [SCRUM-1175](../../jira-comments/attachments/SCRUM-1175/) | A branch manager submitted a sick leave correction. An admin rejected the first request and approved a second from the notification panel. Both decisions reached the manager. The approved change applied once. Annual leave, business leave and change day off also updated only after approval. |
| [SCRUM-1176](../../jira-comments/attachments/SCRUM-1176/) | A manager saved and moved shifts in Month, switched to two different weeks, and saw the same work, leave and off days. The packaged repair was rehearsed in both directions, including undo and a repeat with zero changes. |
| [SCRUM-1177](../../jira-comments/attachments/SCRUM-1177/) | A previous day's automatic closure stayed on that day. A borrowed employee appeared by name at the scheduled branch. An open roster displayed a new clock-out 292 ms after save. |
| [SCRUM-1178](../../jira-comments/attachments/SCRUM-1178/) | A signed-in staff account gained the Waiter Opening Checklist when assigned Service Opening. A separate schedule edit refreshed an open manager roster in 195 ms. |

The production database had continuous recovery available before deployment and a completed export at 15:04 Bangkok on 5 December. Row-level undo was rehearsed on staging for both production data repairs. The production roster repair checks the manifest against each saved assignment before changing its week link. The employment archive preserves original rows and contract contents for recovery.

The production and staging migration journals have different predecessors. Both were exercised on local PostgreSQL. Upgrading the production migration history to the full staging journal applied the intervening migrations and a second run applied zero. Production rollout was limited to the HR service. Release checks were focused on these park use cases under the owner's incident direction.

## Production verification

Production HR went live at 15:34 Bangkok on 5 December at `f1321432891f6aa441cba1d050715617d1a2333f`, deployment `dep-dc9sn7bm8hqs739ivbrg`. Its public status endpoint returned OK. The production migrator applied only the two incident migrations, 0069 and 0070.

- Employment archive verification (`job-dc9spa3rjlhs7383rfb0`) found one directory identity and one login, one locked former period, both signed contracts, four current leave openings, two offboardings and all 255 punches. The preview and commit checked the contract content and current leave inputs independently before and after.
- The [production roster repair receipt](../../jira-comments/attachments/SCRUM-1176/production-repair.json) records all 94 corrected week links. All 115 December Kitchen shifts now point to the week containing their working date. The 56 Housekeeping assignments and the other December groups matched their pre-repair records.
- A read-only job (`job-dc9spdflk1mc738brjsg`) checked the deployed attendance and eligibility code against the production rows. All four reported December 5 punches appeared once at the correct branch, free of missed, late and no-show flags. The past and current opening duties both qualified for the operational checklist. The UI path and live changes were separately verified under staging staff and manager accounts.
- Read-only production checks found active reviewers at both branches. Manager submission, rejection, approval, repeat handling and all four corrected balance types were verified on staging. Every synthetic employee, assignment and leave correction used for staging was removed.
- Production database recovery was available at rollout. The 15:04 Bangkok logical export completed before the data repairs. The release used scoped repair previews, row-level recovery records and independent production readbacks. Physical kiosks and personal employee sessions were outside the production checks.

## Shift cover follow-up

Production HR revision `b9c6bae549cecd02cd22ec31e8247729aa3a9bb5` went live at 16:39 Bangkok. In Central, the Waiter and Reception checklists follow Service and Reception opening or closing shifts. At Robinson, the corresponding teams are Waitress and Reception and the rota labels are Morning and Evening. A staff member opening or returning to Today receives the latest assignments.

All eight cases passed in the staff browser on staging revision `61c590bd81a3dacf22e162fef16f393bb42c4c19`. The test employee had no permanent department or role. Other-team, opposite-duty, other-branch and named-person checklists remained excluded. All temporary staging records were removed. [Central screenshots](../../jira-comments/attachments/SCRUM-1178/central-staff-checklist-coverage.png) · [Robinson screenshots](../../jira-comments/attachments/SCRUM-1178/robinson-staff-checklist-coverage.png).

The [read-only production check](../../jira-comments/attachments/SCRUM-1178/shift-cover-production.json) found all 12 previously missed Central assignments eligible across December. They comprise seven Service closings, three Reception closings and two Reception openings. Existing access held for every other scheduled employee, branch, day and active operational template examined. Robinson had no December Waitress Evening assignment in the live roster, so the staff browser on staging supplied that case. The release changed application logic and required no database repair.
