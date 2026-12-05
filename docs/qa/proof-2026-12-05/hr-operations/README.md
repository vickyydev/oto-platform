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
