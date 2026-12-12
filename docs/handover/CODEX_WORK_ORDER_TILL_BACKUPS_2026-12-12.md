# Work order for Agent C: two backup ticket stations (SCRUM-1290)

12 December 2026, 12:42. Owner's request. A separate new chat, **Agent C**,
does this and nothing else. Agents A and B keep their own work.

## Start here if you are new

- Read `AGENTS.md`, sections 0, 0c and 0d of `CODEX_RELEASE_PLAN_2026-12-12.md`, the claims table in
  `CODEX_PARALLEL_RULES_2026-12-11.md`, then this file. Nothing else is needed.
- The park is open and selling on production. Two other agents are working. Never touch their
  folders, branches or tickets, and never deploy anything.
- The owner's main project folder is old and has local files. Use it only to run the helper scripts
  (they find their sign-in settings there). Never reset, pull, switch or clean it.
- Work in your own worktree, made at `09576cd73`, with the packages installed there.
- Never print a setting, password, connection string, address or a person's details.
- Repository commits: `CONTRIBUTING.md`, with no attribution lines. Never force-push.

## What the owner wants

Two extra stations that reception can open on a spare iPad at any time when it is busy, to sell
tickets. Each one works like its till, shares that till's printers, and does **not** touch the
customer displays of Till 1 and Till 2.

| New station | Copy of | Receipt prefix | Prints on | Customer display |
|---|---|---|---|---|
| Till 1 backup | `Till 1 (Pi)`, prefix `PI1` | `PB1` | Till 1's printers | None paired |
| Till 2 backup | `Till 2 (Pi)`, prefix `PI2` | `PB2` | Till 2's printers | None paired |

Guest steps (details, agreement, photo, QR code) happen on the same iPad: **Show customer display**
on a tablet, the hand-over screens on a phone. This is how the live till already works when no
display is paired to its station.

## This is a setting, not new software

No code change, release, migration, box install or restart. A station is a row, its device jobs and
its staff list. The same was done for the two backup food stations on 11 December while the park was
open: the box took the new settings on its next heartbeat and nothing restarted.

Checked in the live code (`09576cd73`):

- Displays are paired to one station (`device_credential.station_id`). A new station starts with
  none, so it cannot show anything on Till 1's or Till 2's display.
- One person holds one station at a time (SCRUM-1253). On a backup, the second person does not take
  over Till 1 or Till 2.
- Each station numbers its own receipts, so prefixes must be new. The server refuses one already used.
- Cash opens the drawer on the station's receipt printer. Cash on "Till 1 backup" therefore opens
  **Till 1's drawer** and belongs there. Keep the payment settings as they are on the till.

## Steps

1. **Tool.** Copy `fnb-backup-stations.mts` (private go-live scripts folder, named in the private
   companion) to `till-backup-stations.mts` and change the plan to the table above. Use request id
   `tool:till-backup`. Keep the rehearsal default, the "already there, left as it is" rule and the
   server's own `createStation`.
   - Run it with code at `09576cd73`, the commit production runs. The folder the old tool points to
     is older and `fleet.ts` has changed since. Use your own worktree; leave that folder as it is.
   - The live names are `Till 1 (Pi)` and `Till 2 (Pi)`. Match each source till by its exact name
     **and** its receipt prefix, and fail if there is not exactly one.
   - Copy kind, box, capabilities, access scope, named staff, device jobs, payment settings and the
     offline credit limit. Copy **no** display pairing and create none.
2. **Walk on staging, no deploy.** At the till station "ZZ TEST SCRUM-718 path", confirm first that no
   display is connected. At iPad mini size, sell one ticket with a new ZZ TEST child, **cash only**:
   the guest steps open on the same screen, the sale finishes, and no other station changes. Staging
   runs Agent A's build today: leave it as it is, and add a claims row with your time first. No F&B or Shop charge, no reprint.
3. **Rehearse on production (nothing is written).** Run the tool without `--apply`. Open the database
   access just before and remove it straight after, also when the script fails. Run the removal by
   its full path and read back **0 entries**.
4. **Report and stop.** Wait for the owner's "go" for production.
5. **Apply on the go.** First check that no production deploy is running and that the api is still at
   the commit you rehearsed with. If Agent A's release is in progress, wait until it is finished.
   Run with `--apply`, then remove the access and read back 0 entries.
6. **Check, read only.** Both stations exist and are ready; Till 1 and Till 2 have the same settings
   version, device jobs and paired displays as before; both boxes took the new settings without a
   restart.

This work order is the only exception to "no data tool on production today" in the release plan,
and only for these two stations.

## Never

- Change Till 1, Till 2, the food stations, a device, a display pairing or a box.
- Send a command or a test print to a box or printer, or restart anything.
- Write printer addresses, staff names or the database address into the repository, Jira or a report.

## Report

Short and plain: each station with its source till, prefix, device jobs, staff access and "ready: yes
or no"; before and after for Till 1 and Till 2 (must be identical); the staging picture; database
access closed (0 entries); the undo. **Undo:** archive the two stations in Admin, Devices. Their sales
and receipt numbers stay.

Put the result and the staging picture on SCRUM-1290. Production pictures stay out of the repository.
