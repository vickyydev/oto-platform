# Two Codex agents at once: rules so neither breaks the other

Written 11 December 2026, 17:40, launch day, on the owner's word: "Since there
are 2 codex agents working parallel, it needs clear instructions on not to
conflict or break anything. also inform the current working codex agents to
be careful about it". Relayed questions never narrow it.

Both agents commit under the same name, so this file names them by their work:

- **Agent A, the tills agent**: holds `CODEX_WORK_ORDER_TILLS_2026-12-11.md`
  (SCRUM-1253, 1254, 1255, streams D and E) and **also SCRUM-1265** (Takeaway
  and No Serve, `CODEX_WORK_ORDER_PICKUP_OPTIONS_2026-12-11.md`), because 1265
  changes the same slip and print files.
- **Agent B, the other agent**: whatever else the owner gave it (on main today:
  party settlement, events and HR ledger checks, the SCRUM-1201 CI lanes).

Read this whole file before your next push. It outranks anything in your own
work order that says otherwise.

## 1. Claim before you edit

The **Claims** table at the end of this file is the lock. Before you change a
file listed in section 2, add a row (agent, ticket, files or folders, time),
commit it alone (`docs(handover): claim ... for SCRUM-xxxx`) and push it.
Remove your row when your work has landed.

A file in section 2 that the other agent has claimed: **do not edit it.**
Finish your other parts first; if you are blocked, say so in your report to
the owner and stop that part. Never "just a small change" in a claimed file.

## 2. Files only one agent may change at a time

- `apps/api/src/services/sale.ts`, `sale-printing.ts`, `prep-slips.ts`,
  `party-slips.ts`, `party-billing.ts`, `party-settlement.ts`
- `packages/print/src/**` (receipt and slip templates)
- `packages/box-agent/**` (the box)
- `packages/db/migrations/**`, `packages/db/src/schema/**`
- `packages/api-types/openapi.json`, `packages/api-types/src/openapi.ts`
  (generated: regenerate after a rebase, never merge them by hand)
- `apps/pos/src/station/**`, `apps/pos/src/api/client.ts`,
  `apps/pos/src/auth/**`
- `packages/shared/src/**` files used by both the till and the box
- `apps/api/src/services/wallet.ts`, `apps/pos/src/lib/usePaymentStage.ts`,
  `apps/pos/src/pages/OrderStation.tsx`, `apps/pos/src/pages/MerchStation.tsx`,
  `apps/pos/src/api/sales.ts`, `apps/pos/src/components/fnb/**`
  (added 18:00: stacked wristband credits, `docs/progress/plans/stacked-band-credits/PLAN.md`,
  goes to Agent B after the owner's go, in the order that plan gives)

## 3. Database changes (migrations)

- The newest on main is `0161_branch_receipt_company`. The next is `0162`.
- Only **one** agent may hold an unlanded migration at a time: claim the
  number in the table first.
- Before pushing, fetch and check the number is still free. If it is taken,
  regenerate yours with drizzle-kit on top of the new main. Never edit the
  other agent's migration, snapshot or `_journal.json` entry, and never edit a
  migration already on main.
- **SCRUM-1265 adds no migration**: keep Takeaway and No Serve on the sale
  line's payload, as the pick-up code is kept.

## 4. Landing on main

1. `git fetch`, then rebase your lane branch on `origin/main`.
2. A rebase conflict in a file you did not change for your ticket: **stop**,
   do not choose "ours" or "theirs", and report it. In your own files, keep
   both changes.
3. Run the scoped checks for what you touched, **plus** the checks for any file
   in section 2 that the other agent changed since your branch point
   (`git diff --name-only <branch point>..origin/main`).
4. Push with `git push origin HEAD:refs/heads/main`. Rejected: fetch, rebase
   and check again. **Never force-push main**, never push a merge that drops
   the other agent's commits.
5. `docs/progress/STATUS.md`: add your own top block; on a conflict keep both
   blocks.

## 5. Main is tonight's release

Whatever is on main at closing goes to production on the owner's go (gate G1)
and into the box package (gate G3). So **land only finished, checked work**.
Unfinished work stays on its lane branch. A feature that is half built never
lands, not even behind a switch.

## 6. Staging

- Deploy only the `origin/main` tip, fetched just before. Before deploying,
  check staging's live commit is an ancestor of yours; never deploy an older
  one.
- While you walk staging for proof, put "staging walk from HH:MM" in your
  Claims row. The other agent does not deploy staging during your walk, and
  you keep the walk under 20 minutes.
- Staging takes real money and prints on the park's real kitchen and bar
  printers: never press Charge on an F&B or Shop order, cash only at the ZZ
  TEST till, the rest of the tills work order's section 7.

## 7. Production, the park, the boxes

- Neither agent touches production (deploys, database, settings, boxes, Pis,
  printers, stations) without the owner's go **named to that agent**.
- Tonight there is **one** production release, by Agent A, of the main commit
  the owner approves. Agent B writes in its STATUS block what of its work is on
  main and ready, so Agent A's release notes name it.

## 8. This computer

- Each agent works only in its own worktrees under `C:/oto-lanes/`. Never
  touch the other agent's worktrees, the Desktop checkout,
  `C:/oto-lanes/docs-checkpoint-20261211` or
  `C:/oto-lanes/birthday-pos-20261209`.
- Never `git stash` (the stash list is shared by every worktree), never
  `git clean` outside your worktree, never `git worktree remove` or
  `prune` for a worktree that is not yours, never robocopy or `rm -rf`.
- Stop only processes you started, by their own id. A port in use (test
  database, dev server) probably belongs to the other agent: pick another
  port, never kill it.

## 9. Jira

Move and comment only on your own tickets. Deployed needs a staging picture
attached. Never Done.

## Claims

| Agent | Ticket | Files or folders | Since |
| --- | --- | --- | --- |
| A | SCRUM-1253, 1254, 1255, streams D, E | as in the tills work order | 15:10 |
| A | SCRUM-1265 | `apps/pos/src/pages/OrderStation.tsx`, `apps/pos/src/api/sales.ts`, `apps/pos/src/components/fnb/**` for pick-up options, mobile order station, History, F&B routing and their tests; API sales route, `sale.ts`, `sale-printing.ts`, `prep-slips.ts`, `payments/offline.ts`; `packages/print/src` templates and data; `packages/box-agent` offline sale/print path; `packages/shared/src/{sale-print,station-bridge,display-fnb,print,prep-slips}.ts`; `packages/shared/test/{sale-print,prep-slips,s1208-prep-slip}.test.ts`, related `packages/print/test` renderer cases; generated API contract (coordinated with 1267) | 17:50 |
| A | SCRUM-1267 | `apps/api/src/routes/analytics.ts`, analytics summary/rollup services and tests; `packages/shared/src/analytics.ts`; `apps/radar` OTO POS source, dashboard, routes and tests; `packages/api-types/{openapi.json,src/openapi.ts}` (regenerate one ticket at a time) | 17:50 |
| A | SCRUM-1253 release CI | `apps/pos/e2e/dropoff-paid-online.spec.ts` only. Fixed and locally verified 4/4. Agent B: include `81f83f5fe` from `origin/lane/aa-paid-booking-ci-20261211` in the next combined SCRUM-1201 CI run with your band check; A is monitoring. Agent B owns its other SCRUM-1201 work. | 18:08 |
| B | SCRUM-1266 | Guest tab API, tab order, settlement and prep services, dedicated POS tab components and tests, tab schemas, migrations 0162 and 0163. The existing till, slip and API contract integration waits for A to release the overlapping SCRUM-1265 and SCRUM-1267 paths. | 17:57 |
| B | SCRUM-1201 | CI repair through `ff6687422` and `apps/pos/e2e/band-field-scan.spec.ts`. A holds the paid-online file. On the same revision B reproduced its second visit failing to reach Membership Check. Releasing the disposable till after each test made all six online booking and wristband cases pass locally. | 18:11 |
