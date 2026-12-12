# Codex work order, 12 December 2026: one fix set everywhere, then the owner's review tickets

> **Superseded on 12 Dec 08:35 by [CODEX_RELEASE_PLAN_2026-12-12.md](CODEX_RELEASE_PLAN_2026-12-12.md).** Never handed over; kept for the record only.

**Authorisation.** The owner gave his explicit go on 12 December 2026 (07:55 Bangkok) for both
parts below: build, deploy to staging and test there **without waiting for CI**, then deploy to
production **only with his approval**. Relayed questions never narrow this go. Read
[CODEX_PARALLEL_RULES_2026-12-11.md](CODEX_PARALLEL_RULES_2026-12-11.md) first; it still applies
(claims table, hot files, landing by fetch + rebase, one staging deploy per service at a time,
no `git stash`, worktrees under `C:/oto-lanes`, commits per CONTRIBUTING.md with no attribution).

Two agents work in parallel:

| Agent | Owns | Services it deploys |
|---|---|---|
| **A, tills** | Part 2: SCRUM-1279, 1271, 1274, 1262, 1272, 1273, 1280, 1277, 1278, 1276, 1275 | staging api, pos, pos-web (and radar if touched) |
| **B, alignment** | Part 1: HR line into main, staging OTO App, the alignment report | staging oto-app only |

## Part 1 (Agent B): bring the production HR line into main without losing anything

The owner's words: *make sure no fix that is on main gets overwritten by the merge; we must not
lose any fix or progress from staging or production; both must have the same fixes deployed.*

### What is known (checked 12 Dec 07:52)

- Production OTO App runs `5ac0def61` = tip of `origin/codex/hr-join-20261211`. That branch is
  **not on main**. Staging OTO App runs `0522a6531` (main line), so staging lacks the HR line.
- The HR branch already merged main on 11 Dec 07:56 (merge base `5677791fa`). Since then: 42
  commits on the HR branch, 140 on main.
- Net change the HR branch adds over the base: 16 files, no migrations: `apps/oto-app/client/src/App.tsx`,
  `components/app-sidebar.tsx`, `lib/payroll/nav.ts`, `pages/scheduling-page.tsx`,
  `apps/oto-app/server/lib/managerHrAccess.ts`, `apps/oto-app/script/build.ts`,
  `script/reconcile-hr-join.ts`, six `apps/oto-app/tests/*.check.ts`,
  `apps/api/test/s633-missing-route-navigation-review.test.ts`, two docs files.
- The only file changed on both sides since the base is `docs/progress/STATUS.md`.

### Steps

1. Lane branch from `origin/main`. **True merge** of `origin/codex/hr-join-20261211`
   (`git merge --no-ff`), never rebase or cherry-pick, so both histories stay whole.
2. Conflicts: keep both sides' behaviour in every hunk. Write each conflict and how it was
   resolved into the report (step 6).
3. **Nothing-lost check, both directions, written as a table in the report:**
   - every non-docs commit in `origin/main..5ac0def61` → its change is present in the merge
     result (`git diff <merge> -- <its files>` shows none of its lines reverted);
   - every main commit since `5677791fa` that touches `apps/oto-app`, `apps/api/test`,
     `packages/db` or `packages/shared` → still present after the merge;
   - `git diff origin/main <merge> --stat` lists **only** the 16 files above (plus STATUS.md).
     Anything else means the merge changed main: stop and report.
   - `git diff 5ac0def61 <merge> -- apps/oto-app` contains no line that removes an HR-line fix.
4. Checks: the OTO App view checks and `apps/api` text pins (route lists), the six HR `.check.ts`
   files, OTO App typecheck and build. Focused runs only; do not wait for CI.
5. Land on main (fetch + rebase only your own lane commits on top if main moved; the merge
   commit itself is re-made on the new main, never force-pushed). Deploy **staging oto-app** at
   that main commit. Walk on staging and attach pictures: managers see the whole Branches page,
   warning letter answers, event hosts and staff assignment (SCRUM-1202), accountant payroll
   (SCRUM-1198, SCRUM-1179), birthday hosts kept (SCRUM-1181), same-time shifts told apart by
   department. Staging data only; never press Approve or Refuse on the waiting approval.
6. Report in `docs/progress/plans/till-on-production/reports/hr-into-main-2026-12-12.md` with
   the nothing-lost table, and a CODEX_HANDOVER entry.
7. **Alignment report for the owner** (same file): every service on staging and production with
   its live commit, and what production lacks. Known now: production Console and Launcher run
   `2d1b30a67`, staging runs `82452275f`; production Console lacks `e956cbfba` (branch legal
   company details on receipts), `7d49f2bd9` (park access checked before Admin and Inbox) and the
   staff check printer setting of `c4c8598a7`.

## Part 2 (Agent A): the owner's review tickets

Plans and decisions: [owner-review-20261212/PLAN.md](../progress/plans/owner-review-20261212/PLAN.md)
and each Jira ticket. Pictures are on the tickets. Order (production layout bug first):

| Order | Ticket | Build now | Wait for the owner's answer (build the rest meanwhile) |
|---|---|---|---|
| 1 | SCRUM-1279 credit button breaks payment row | all | — |
| 2 | SCRUM-1271 tap the words to tick | all | — |
| 3 | SCRUM-1274 F&B tabs beside Waiting for pickup | all | — |
| 4 | SCRUM-1262 Add time note contradicts Pay later | all (wording) | — |
| 5 | SCRUM-1272 move on after the last Confirm | scroll-to-missing and outline | pause length |
| 6 | SCRUM-1273 guest sees saved photo, form finishes itself | guest choice on display, auto-finish, wording | can staff still change it; pause |
| 6b | SCRUM-1280 guest corrects own name and phone (owner changes the 19 Nov "only staff" rule) | editable fields on the display, saved to the member with who/when, staff see "changed by the guest" | phone replaces profile number or only this visit; number owned by another member |
| 7 | SCRUM-1277 confirmations translated | built-in translations of the three standard lines, Admin per-language fields, English fall-back | who checks the wording before production |
| 8 | SCRUM-1278 Add nanny on every order | visible on every order with reason + next step; age checked before the form | no-child-ticket offer; manager age override |
| 9 | SCRUM-1276 refund parts of a ticket | paid parts refundable alone, child ticket takes its add-ons, VAT per part | drop-off refund after check-in; socks back to stock |
| 10 | SCRUM-1275 family orders in History | all; **owner answered D1–D5** (Jira comment 12 Dec 07:48): family = till-linked orders + any sale to the same member phone that day | — |

The owner's answers to the open questions will be added to each Jira ticket and to PLAN.md;
read them before building the waiting parts. Never fill a decision with a default.

For every ticket: build, focused tests, land on main, deploy staging, walk it on staging, attach
the picture, Jira Deployed with the picture, one plain comment. Do not wait for CI.

## Part 3 (added 12 Dec 08:20): the owner's second list

Same go, same rules. Plans and decisions in [PLAN.md](../progress/plans/owner-review-20261212/PLAN.md) rows 11–20 and on each ticket.

| Agent | Tickets, in order | Notes |
|---|---|---|
| **A, tills** | SCRUM-1281 Add time in the wristband scan window; SCRUM-1283 form scrolls to the next required field; SCRUM-1278 nanny at any age (after the owner confirms the reading on the ticket); SCRUM-1282 nanny name on the band (after his D1/D2; needs a box release, Till 2 first, after closing, on his go); SCRUM-1285 customer display only **after the owner approves the design** Claude is preparing | 1283 goes with 1272/1273 |
| **B, after Part 1** | SCRUM-1284 iPad keyboard and windows; SCRUM-1286 vouchers on production; SCRUM-1288 one voucher per child; SCRUM-1287 pizza held on the order | 1286: install the 11 flyer types with `tools/data/old-voucher-types.mjs` from `origin/codex/old-vouchers-20261211` on staging first, real flyers scanned there; production only on the owner's approval. Old web-link QR codes are read for their code, never opened |

SCRUM-1289 (station names) is done by Claude on the owner's yes; not a Codex task.

## Staging and production safety (both agents)

- Staging takes real money (live 2C2P): cash only, only at the till station "ZZ TEST SCRUM-718
  path"; never a payment link, QR or card. **Never press Charge on F&B or Shop on staging**: it
  prints on the park's kitchen and bar printers. Check payment screens up to the method choice.
  Never Close Day on staging. Invented "ZZ TEST" names and 0800000xxx numbers only.
- Pictures: no phone numbers, staff names, children's real names or wristband codes in Jira or
  the repo; black them out.
- Production: **nothing** without the owner's named approval. The release is one main commit for
  every service (api, pos, pos-web, radar, console, launcher, oto-app), the same commit staging
  runs, after closing unless he says otherwise. Never an api older than `c4c8598a7`. A box
  release only if a ticket needs it: Till 2 first, failover timer stays off, never the
  installer from `/opt/oto-box/current/pi/install.sh`. Tills stay untouched during opening hours.
- At the end, staging and production report the same commit on every service; the alignment
  report shows it.
