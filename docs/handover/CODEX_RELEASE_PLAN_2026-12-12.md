# Release plan, 12 December 2026: the owner's review tickets, one fix set everywhere

**Authorisation.** The owner gave his explicit go on 12 December 2026 (07:55 and 08:29 Bangkok):
two Codex agents build the tickets below, deploy them to **staging** and test them there
**without waiting for CI**, then release to **production only with his approval**, named for that
release. Relayed questions never narrow this go.

This file is the **only work order for today**. It replaces
`CODEX_WORK_ORDER_ALIGN_AND_REVIEW_2026-12-12.md`, which was never handed over.
[CODEX_PARALLEL_RULES_2026-12-11.md](CODEX_PARALLEL_RULES_2026-12-11.md) sections 1–9 still
apply. Where the two differ, this file wins.

Decisions and pictures: [owner-review-20261212/PLAN.md](../progress/plans/owner-review-20261212/PLAN.md)
and each Jira ticket. Read the ticket's comments before building: the owner's answers are there.

## 0a. Morning release before opening (owner's go, 12 Dec 08:45)

The owner wants the screen-only fixes live **before the park opens at 10:00**. This is his go for
one production release of **pos and pos-web only**, under these conditions. Agent A runs it.

| Ticket | What |
|---|---|
| SCRUM-1279 | F&B payment: "Add wristband credit" on its own row; Cash, Card, PromptPay in one row |
| SCRUM-1274 | F&B tabs button beside "Waiting for pickup" on History |
| SCRUM-1271 | Tap the words to tick, on the till and the customer display |
| SCRUM-1283 | Drop-off form scrolls to the next empty required field and highlights it |
| SCRUM-1272 | After the last Confirm the form moves on by itself (1 second at most) |
| SCRUM-1262 | Add time note wording |
| SCRUM-1285 | Customer display: waiting screen instead of the lock screen (English only); language choice keeps its old layout with an English heading |
| SCRUM-1284 | iPad keyboard opens on the discount field; windows sit above the keyboard (moved from Agent B to Agent A for this morning) |

**Rules for the morning release:**

1. **Screens only.** No api change, no migration and no `packages/box-agent` change. If a ticket
   turns out to need the server, it moves to tonight. The production api stays on `09576cd73`.
2. **09:15: last landing.** Land whatever is finished and checked by then. Anything not ready
   waits for tonight. Never rush a half-built change in.
3. **09:15 to 09:25:** deploy staging pos and pos-web at the main tip **X**, then walk every
   morning ticket there. Take pictures, and follow the staging rules in section 0 (no Charge, no
   prints).
4. **By 09:30:** deploy **production pos and pos-web only**, at X. Do not deploy anything else:
   no api, console, launcher, oto-app or radar. **Nothing goes to production after 09:40.** If X
   is not out by then, the morning release is cancelled and everything goes out tonight.
5. **Check:** the production till page loads in a browser (not on a till) and serves X. Then
   write the time it went out on each ticket. The tills, F&B iPads and displays take the new
   version through the till's own updater: a till offers "A new version of the till is ready",
   never reloads during a sale, and displays update when idle. Nobody restarts a box or a kiosk.
6. **Rollback is approved in advance.** If a till or display misbehaves after the release,
   redeploy production pos and pos-web at `09576cd73` straight away, then tell the owner.
7. Agent B does not deploy staging pos or api before 09:40. It works on Part 1 (staging oto-app
   only).

Everything else in this plan stays as written for tonight, except SCRUM-1273 and SCRUM-1280 (section 0b). That includes SCRUM-1275 (finding a family's orders by phone needs the server),
SCRUM-1281 and SCRUM-1277.

## 0b. Second small release: SCRUM-1273 and SCRUM-1280 (owner, 12 Dec 08:48)

The owner wants the guest's photo choice (SCRUM-1273) and the guest's own name and phone
(SCRUM-1280) live **during the day**, in a second small release **after his approval**. They need
the server, so this release is api + pos + pos-web. The answers are in row A6 of section 6.

**Owner, 08:53: aim for his go at 10:30.** To make that possible, **Agent B builds it, starting
now**, in parallel with Agent A's morning release. Agent B does Part 1 after it.

- Agent A owns the drop-off form files until its morning release is out. Agent B builds in its
  own lane and rebases onto Agent A's landed changes (SCRUM-1271, 1283 and 1272 touch the same
  files). Keep both sides' changes; these are files Agent B changed itself.
- Agent B lands and deploys staging only after 09:40.

1. **No migration.** If either ticket truly needs one, it waits for tonight. All api changes are
   additive (section 3): the tills still on older screens must keep working against the new api.
2. Land it, deploy staging **api first, then pos and pos-web**, and walk both tickets on staging.
   Take pictures and run the focused tests. Do not wait for CI.
3. **Stop and ask the owner** with:
   - the commit Y
   - what changes for staff and guests
   - that no migration is in it
   - that the old till screens were checked against the new api.

   Deploy production only on his go **named for this release**, at a quiet moment he chooses.
4. Order on production: **api at Y**, check `/health` and `/ready`, then **pos and pos-web at Y**.
   Nothing else. No box or kiosk restart: the tills update themselves.
5. **Rollback is approved in advance.** If anything misbehaves, put pos and pos-web back to the
   morning commit X first, then the api back to its previous deploy. Then tell the owner.
6. Aim: the staging walk done by about 10:15 and the owner's go at 10:30. If it is not right
   by then, it waits; it is never rushed.

## 0c. The daytime release: ten fixes in one build (12 Dec 11:36)

> **On hold, 12 Dec 13:58.** The owner rejected the drop-off form in this build. `e0a56f3fb` and the
> later commits of that branch are not released while that form is in them. See 0e.

This **replaces the production steps of 0a and 0b**. The morning window passed with no production
release. Both sets of fixes now go out together, as one build with one person responsible.

- **Responsible:** Agent A, from staging to the final report. Agent B deploys nothing, on staging
  or production, until Agent A reports the release finished or rolled back.
- **Build:** `e0a56f3fb` on `lane/daytime-tills-20261212`. Never `127f5a3a7` (no F&B tabs button on
  phone History, "?" instead of the baht sign in the fixed discount).
- **In it:** SCRUM-1262, 1271, 1272, 1273, 1274, 1279, 1280, 1283, 1284, 1285. No migration, no
  box or print change.
- **Services:** production api, then pos and pos-web. Nothing else.

**Before asking the owner**, Agent A reports: the three staging services at the exact build; each
ticket as passed, not provable on staging (and why) or failed; the old till screens (`09576cd73`)
tested against the new api; the current production deploy ids for rollback; and the automated test
result with every failure explained.

**Known about the tests at `127f5a3a7`:** nine till failures come from today being Saturday (weekend
prices). The others mostly pin wording or code these tickets replaced, and the new display and
station routes are missing from the route lists. Agent A confirms this for the release build. Test
corrections land on main afterwards, not in the release build.

**One behaviour to state plainly:** on a till that works through its counter box, staff take a
first-time child's photo. Today the guest can finish before that photo. In this build the form
finishes only once the photo is in. Agent A shows what the guest sees meanwhile.

**Release, only on the owner's named go:** production still at `09576cd73` on all three services;
api at the build; `/health` and `/ready`; pos; pos-web; the till page opens in a browser and serves
the build. No box, kiosk, printer, setting or data change.

**Rollback, approved in advance:** pos and pos-web to `09576cd73` first, then the api to
`09576cd73`. Tell the owner at once.

**Tonight:** before the evening release, Agent A shows that every change in this build is also on
main, so the evening build removes nothing.

## 0d. Two backup ticket stations (owner, 12 Dec 12:38)

SCRUM-1290, **Agent C, a separate chat**: "Till 1 backup" and "Till 2 backup" for a spare iPad when reception is busy.
Settings only, no release. Work order: `CODEX_WORK_ORDER_TILL_BACKUPS_2026-12-12.md`. Agent C rehearses
and reports; production only on the owner's go, and never while Agent A's release is running.

## 0e. The drop-off form is rebuilt to the owner's own design (owner, 12 Dec 13:50)

SCRUM-1292 (the form) and SCRUM-1293 (staff open the customer's screen in a window), **Agent C**, both.
Design, pictures and instructions: `docs/progress/plans/dropoff-form-redesign/`. This replaces the form
layout and checks of SCRUM-1272, 1273, 1280 and 1283.

- **Stage 1:** Agent C proposes every screen as a clickable page. No product code. The owner approves.
- **Stage 2:** Agent C builds it, staging first. Production only on the owner's go after Close Day.
- From 14:33 Agent A does not change the form, the customer display page or the Customer screen button.
  Files: `PublicConsentCapture.tsx`, `ConsentCapture.tsx`, `SupervisionGate.tsx`, `GuestPhotoChoice.tsx`,
  `FormPhotoControls.tsx`, `consentForm.ts`, `consentFinish.ts`, `display-consent.ts`, `Display.tsx`,
  `StationHeader.tsx`, and the form's part of `Till.tsx`.
- Agent A still brings the daytime corrections `e640b70c3`, `b9e447f91` and `ca3c23271` to main where main
  needs them, and tells Agent C when that is done. They were not on main at 13:57.
- Until the new form is approved, a release carries the form that is live now, never the rejected one.

## 0. The park is live and busy today

The park opens at 10:00 on the production POS, Saturday, a busy day. Stability comes first.

| Area | Rule for today |
|---|---|
| Production | **Nothing** until the owner's go after Close Day tonight. That means no deploy, no Render setting or environment change, no migration, no data tool, no database write and no production database read. Also no command to a box, Pi, printer, station or display. The facts you need are in this file. |
| Something wrong on production | Write it in your report to the owner. Never fix production by hand. |
| Staging prints on the park's real printers | Never press Charge on F&B or Shop. Never press Send to kitchen or Send pizza to kitchen. Never reprint a receipt, slip or band, and never a test print. Check print layouts with `packages/print` render tests and images. |
| Staging takes real money (live 2C2P) | Ticket-side sales only at the till station "ZZ TEST SCRUM-718 path", **cash only**. Never a payment link, QR or card. |
| Staging data | Use invented "ZZ TEST" names and 0800000xxx numbers only. Never Close Day. Never void or refund a sale you did not make today. Never press Send in a message window. In the OTO App approval window, press only Later. |
| Pictures | Black out phone numbers, staff names, children's real names and wristband codes. Never show production screens. |

## 1. Two agents

| Agent | Work, in order | Staging services it deploys |
|---|---|---|
| **A, tills** | SCRUM-1279, 1271, 1274, 1262, 1281, the drop-off form group (1283, 1272, 1273, 1280), 1277, 1285, 1278, 1282, 1276, 1275 | api, pos, pos-web (radar if touched) |
| **B, alignment and vouchers** | SCRUM-1273 and 1280 first (section 0b), then Part 1 (HR line into main), then SCRUM-1286, 1288, 1287 (SCRUM-1284 moved to Agent A, section 0a) | oto-app; api, pos, pos-web for its tickets |

Both agents deploy staging api and pos. Do it **one deploy per service at a time**, and only the
fetched `origin/main` tip. Before deploying, check that staging's live commit is an ancestor of
yours. Put "staging walk from HH:MM" in your claims row while you walk, and keep the walk under
20 minutes.

## 2. Who changes which files

| Area | Owner today |
|---|---|
| `apps/pos/src/components/till/**`, `apps/pos/src/lib/consentFinish.ts` and the customer display screens | A |
| `apps/pos/src/pages/History.tsx`, `apps/pos/src/components/history/**` | A (see SaleDetail below) |
| `apps/pos/src/components/fnb/FnbPayment.tsx` | A, for SCRUM-1279 only, then released |
| `apps/api/src/services/sale-supervision-additions.ts`, refund services (`refund-slices.ts`, `refund-receipt*.ts`), `packages/shared/src/supervision*.ts` | A |
| `packages/print/src/templates/band.ts`, `packages/box-agent/**` | A (SCRUM-1282) |
| `apps/oto-app/**` | B |
| `apps/api/src/services/vouchers.ts`, `voucher-promotions.ts`, `packages/shared/src/voucher-promo.ts`, `discount.ts`, `cart-totals.ts` | B |
| `apps/pos/src/lib/pageScan.ts`, `tillVoucher.ts`, `apps/pos/src/components/shared/ManualDiscountModal.tsx`, `apps/booth/**`, `tools/data/old-voucher-types.mjs` | B |

**Shared files: claim, change, land and release within 60 minutes.** Add a row to the Claims
table in the parallel rules file before you edit any of these:

- `apps/pos/src/pages/Till.tsx`: A (SCRUM-1278 age check) and B (SCRUM-1284 keyboard, SCRUM-1286 scan).
- `apps/pos/src/components/history/SaleDetail.tsx`: A owns it. B builds the SCRUM-1287 pizza
  control as **its own component file**. The one mount line in SaleDetail goes in as one small
  commit under a short claim.
- `apps/api/src/services/sale.ts`, `prep-slips.ts` and the other section-2 files of the rules.
- `packages/db/migrations/**` and the schema. The newest migration is `0163_fnb_tab_prep_slips`,
  so the next is **0164**. Only one unlanded migration at a time: claim the number first.
- `packages/api-types` generated files. Regenerate them after a rebase; never merge them by hand.
- `apps/pos/src/i18n/dictionary.ts`: append only. On a conflict, keep both sides.
- `docs/progress/STATUS.md`: your own top block. On a conflict, keep both blocks.

Land by `git fetch` and rebase, then `git push origin HEAD:refs/heads/main`. **Never force-push.**
A rebase conflict in a file you did not change for your ticket: stop and report it.

## 3. Compatibility: production must never break

Tonight the api goes first. The tills keep their current page until they reload, and the boxes
stay on `0.1.0-20261211-09576cd73` unless gate G3 runs. So:

1. **Every API change is additive.** You may add an optional request field, a response field or
   a new route. You may not rename or remove a route or field, add a new required request field,
   or change what an existing value means. The `09576cd73` till page and box agent must keep
   working against the new api. Run the box-agent tests and the pos api-client tests to show it.
2. **Box sync contracts do not change.** This covers sale finalised, payment recorded, wallet
   spent and the trading-day stop.
3. **Migrations are additive only.** Allowed: a new table, or a new column that is nullable or
   has a constant default. Not allowed: drop, rename, a type change, or updating existing rows
   inside a migration. Old code must run on the new schema, so a rollback stays possible. Name
   any index on a large table in your report.
4. **Totals of existing sales never change.** SCRUM-1275 only groups. SCRUM-1276 changes only new
   refunds. SCRUM-1288 changes only new vouchers. Pricing tests must show that a single-voucher
   order totals exactly as before.
5. **No new production setting.** If a ticket needs one, stop and report.
6. **No half-built work on main.** Main is tonight's release. Unfinished work stays on its lane
   branch, and never lands behind a switch.

## 4. For every ticket

Do these in order:

1. Build it and run the focused tests.
2. Land it on main, deploy staging and walk it there.
3. Take a picture with personal details blacked out.
4. Move Jira to **Deployed** with the picture, plus one plain comment for a non-engineer.

Never Done. Do not wait for CI.

## 5. Agent B, Part 1: the production HR line into main (do this first)

The owner's words: *no fix on main may be overwritten by the merge; we must not lose any fix or
progress from staging or production; both must have the same fixes deployed.*

**Known (checked 12 Dec, 07:52 and 08:31):**

- Production OTO App runs `5ac0def61`, the tip of `origin/codex/hr-join-20261211`, which is
  **not on main**.
- Staging OTO App runs `0522a6531` (the main line).
- Merge base `5677791fa`. Since then the HR branch has 42 commits and main 140.
- The HR branch adds 16 files and no migrations: the OTO App sidebar, navigation and scheduling
  page, `managerHrAccess.ts`, the build and reconcile scripts, six `tests/*.check.ts`, one api
  route-navigation test and two docs. Both sides changed only `docs/progress/STATUS.md`.
- Since the base, main changed `apps/oto-app` in two commits: `b9760ef16` (events lists, migrate
  script and HR release ledger) and `bfac00086` (two historical HR staging migrations verified).
  **Production's OTO App has never run that migrate script.**

**Steps:**

1. Make a lane branch from `origin/main`. Do a true merge (`git merge --no-ff`) of the HR
   branch. Never rebase or cherry-pick it.
2. Where both sides changed a hunk, keep both sides' behaviour. Write down every conflict.
3. **Nothing-lost table, both directions:**
   - Every HR commit's change is present in the merge.
   - Every main commit since the base that touches `apps/oto-app`, `apps/api/test`,
     `packages/db` or `packages/shared` is still present.
   - `git diff origin/main <merge> --stat` lists only the 16 files plus STATUS.md. Anything else
     means the merge changed main: stop.
   - `git diff 5ac0def61 <merge> -- apps/oto-app` removes no HR fix.
4. Run the OTO App view checks, the `apps/api` text pins and route lists, the six HR checks, and
   the OTO App typecheck and build. Use focused runs only.
5. Land it and deploy **staging oto-app**.
6. Walk it on staging and take pictures of:
   - managers' Branches page
   - warning letter answers
   - SCRUM-1202 event hosts and staff assignment
   - SCRUM-1198 and SCRUM-1179 accountant payroll
   - SCRUM-1181 birthday hosts
   - same-time shifts told apart by department.
7. **Migrate script check.** Run the migration ledger check on staging. Then write exactly what
   it will read and require on production's OTO App schema. It runs read-only at gate G0 tonight.
   If it could refuse production, say so now.
8. Write the report to `docs/progress/plans/till-on-production/reports/hr-into-main-2026-12-12.md`.
   It holds the nothing-lost table and the **alignment table**: every service on staging and
   production with its live commit, and what each lacks.
   - Production Console and Launcher run `2d1b30a67`. They lack `e956cbfba` (legal company
     details on receipts), `7d49f2bd9` (park access check before Admin and Inbox; the production
     till already has it) and `c4c8598a7` (staff check printer setting).

## 6. The tickets, with the owner's answers

### Agent A

| # | Ticket | Build | Owner's answers |
|---|---|---|---|
| A1 | SCRUM-1279 "Add wristband credit" breaks the F&B payment row | Give the credit button its own full-width row above the methods, so Cash, Card and PromptPay sit in one row again. Check iPad and phone widths. Proof stops at the method choice: no Charge. | none needed |
| A2 | SCRUM-1271 tap the words to tick | The whole tick row toggles on the till and on the customer display. The browser test taps the words. | none needed |
| A3 | SCRUM-1274 F&B tabs button | Move it beside "Waiting for pickup" on History, for iPad and phone. | none needed |
| A4 | SCRUM-1262 Add time note contradicts Pay later | Wording fix, as on the ticket. | none needed |
| A5 | SCRUM-1281 Add time in the wristband scan window | Add an Add time button in the scan window, using History's Add time flow. | none needed |
| A6 | Drop-off form, one lane: SCRUM-1283, 1272, 1273, 1280 | **1283:** after each answer the form scrolls to the next empty required field and highlights it. **1272:** after the last Confirm the form moves on by itself. If something is missing, it scrolls there, outlines it and says what to fix in the guest's language. **1273:** the guest sees the saved photo and picks "Same photo" or "Take a new photo". The form finishes by itself once consent, ticks and photos are done; correct the photo wording. **1280:** the guest can edit their own name and phone on the display. Save who changed it and when; staff see "changed by the guest". This deliberately reverses the 19 Nov "only staff change the number" rule (SCRUM-1018). | Pause after the last Confirm or after completion: **1 second at most**, shorter is fine. Staff **can still change** the photo choice on the till. A changed phone **replaces** the number on the member's profile. A number that already belongs to **another** member (answered 08:41): it is used for this visit's messages only, the profile keeps its old number, and staff see "this number belongs to another member" on the till. No profile changes in that case, and the guest never sees an error. |
| A7 | SCRUM-1277 confirmations untranslated | Add built-in Thai, Chinese and Russian for the three standard "Please confirm" lines, with an English fall-back. Add optional per-language text in Admin only with no migration, or one additive migration. | Release your wording **as written**; no separate check. |
| A8 | SCRUM-1285 customer display | Only the lock screen changes. It becomes a waiting screen, "Welcome to OTO, waiting for staff", **in English only**, with no language cycling. The language choice keeps its **old layout**, with an English heading. Add the thank-you screen as in the approved picture on the ticket. | Approved with these changes; d2 is not needed. |
| A9 | SCRUM-1278 Add nanny on every order | Show Add nanny on every ticket order. Nanny is the family's choice **at any age**. The age bands still set the minimum care: a child whose band requires drop-off may take nanny, never the reverse. This removes the "do not qualify for nanny care" block for older children. When Add nanny is not possible, it is greyed with the reason and the next step. The age is checked before the form opens. | No child ticket on the order: show "**Add a child ticket first**" and open Add to this order. It does not sell both in one step. |
| A10 | SCRUM-1282 nanny on the band | Print "Nanny: <nickname>" on the kids band, inside the band's existing print window; cut long nicknames with an ellipsis. When a nanny is assigned or reassigned, the till offers "Reprint band". On staging the offer is shown, never pressed. Proof is the template's rendered image. **Needs a box release (G3).** | Use the nickname. Offer a reprint on reassignment. |
| A11 | SCRUM-1276 refund parts of a ticket | Each paid part of a ticket can be refunded alone: socks, the drop-off service, extra adults. Refunding the child ticket takes its add-ons with it. Included adults are not refundable. VAT is worked out per part. Proof is a refund of your own ZZ TEST cash sale from today. | Refunding the drop-off service after check-in: **managers only**. Refunded socks go **back to stock automatically**. |
| A12 | SCRUM-1275 family orders in History | One family row, with later orders folded under it. The family page groups tickets and care, F&B and Shop, with today's actions. This is grouping only: money and receipts do not change. Mock-up on the ticket. | A family is the orders linked at the till **plus any sale with the same member phone that park day**. D2–D5: yes. |

### Agent B (after Part 1)

| # | Ticket | Build | Owner's answers |
|---|---|---|---|
| B1 | SCRUM-1284 iPad keyboard | Every typed field opens the iPad keyboard, starting with the discount field. Windows such as the discount voucher window sit above the keyboard. | The owner checks this on the park iPad after the release. |
| B2 | SCRUM-1286 vouchers on production | See the B2 steps below this table. | Free items: Free Kids Pizza, OTO CS bracelet, Mystery Box; create any that is missing. Restaurant use answered 08:41: see step 6 below. |
| B3 | SCRUM-1288 one voucher per child | One voucher per child ticket. Several children of the same family or guardian stack on the same order, and each voucher applies to its own child's line. The second-voucher refusal (`vouchers.ts` ~1943) and the combination check (~2355) change accordingly. | A percentage voucher applies to **the item the voucher offers**, not the whole bill. |
| B4 | SCRUM-1287 free pizza held on the order | Scanning the pizza voucher adds a ฿0 "held" line. "Send pizza to kitchen" on the order in History sends it when the child asks. Held lines never block Close Day and never change totals. **Never press Send on staging**: proof is the tests plus the window before pressing. | A held pizza not sent by the end of the park day **counts as used**. |

**B2 steps (SCRUM-1286).** Production holds 9 voucher types today and none of the 11 old flyer
types. Its free-item types are not linked to products.

1. Land `tools/data/old-voucher-types.mjs` from `origin/codex/old-vouchers-20261211` on main.
2. On staging: dry-run, then apply.
3. Link the free-item types to products: kids pizza → Free Kids Pizza, bracelet workshop → OTO CS
   bracelet, mystery box → Mystery Box. Create any missing product on staging. Write the mapping
   in your report.
4. Old QR codes that hold a web link: the scanner reads the code inside the link (`pageScan.ts`,
   `tillVoucher.ts`) and never opens it. Test it on one code of every type.
5. Find what still prints web-link QR codes today. If it is our booth, print the plain code. If
   it is the old hosted app, report it only.
6. The Airport, School and Google review flyers say "off admission or restaurant". The owner
   answered (08:41): the voucher works **once, at reception or the restaurant, whichever comes
   first**, and is then spent everywhere. Admission stays as rehearsed; the restaurant till accepts
   the same voucher. The F&B screens are section-2 files of the parallel rules: claim them, and
   leave `FnbPayment.tsx` until Agent A has landed SCRUM-1279.
7. Production gets these at gate G4 tonight.

## 7. Release cut and tonight's production release

**18:00 Bangkok: release cut.** After it, nothing lands except fixes for faults the release walk
finds. A ticket that is not finished waits for the next release night.

**18:00–19:30: release walk on staging (Agent A, B helps).**

- Every staging service runs one commit **X**: api, pos, pos-web, radar, console, launcher, inbox,
  booth, oto-app and qa-worker.
- Walk every ticket in X once more.
- Report CI for X: read and judge it. A red check is explained, not ignored.
- Agent A writes `docs/progress/plans/release-2026-12-12/RELEASE.md`. It lists:
  - commit X
  - tickets in, and tickets held
  - migrations
  - box release yes or no
  - data steps
  - each production service's current deploy id, for rollback.

**After Close Day of 12 Dec is finished on both tills, and only on the owner's go** (Agent A runs
the gates; Agent B is on hand):

| Gate | What | Check before moving on |
|---|---|---|
| G0, read-only | Production live commits and deploy ids recorded. Both boxes' outbox empty and no quarantine. OTO App migration ledger check, read-only. List of migrations to apply. | Anything unexpected: stop and report. |
| G1 | Production api at X (its pre-deploy runs the migrations). | `/health` and `/ready`; sign in on a browser (not a till); History opens read-only. |
| G2 | pos, pos-web, radar, console, launcher and oto-app at X. | Each one opens. OTO App: managers' Branches page; no approval pressed. |
| G3, only if SCRUM-1282 is in X and the owner says yes | Box release with the agreed update recipe, **Till 2 first**, then Till 1. | The failover timer stays off. Never the installer from `/opt/oto-box/current/pi/install.sh`. Display rotation is kept. Print a band only if the owner asks. |
| G4, production data | SCRUM-1286: the flyer tool dry-run, then the owner sees the counts, then apply. Free-item products: a dry-run lists what exists, then the missing ones are created with audit rows. | Nothing else is written. |
| G5 | Station names, SCRUM-1289 (done by Claude). | Receipt prefixes unchanged. |
| G6 | Alignment: every service on staging and production reports X. | Report to the owner. |

**Rollback.** If any gate fails, stop and roll that service back to its recorded deploy. An api
rollback means pos and pos-web roll back too, to `09576cd73`. Migrations stay; they are
additive. A box goes back to its previous release folder. Tell the owner at once.

**Tills.** Nobody restarts a till for the release. Each till takes the new page at its next
reload, at the latest at the morning start.

## 8. Waiting on the owner

Both questions asked this morning are answered (08:41): SCRUM-1280 in row A6, SCRUM-1286 in the B2
steps. SCRUM-1263 (weekend price days: four questions) and SCRUM-1270 (start float: three
decisions) are **not** in today's work.

## 9. Reports

- Keep your own block at the top of `docs/progress/STATUS.md`.
- Comment on Jira at each stage.
- At the cut, send the owner a short report: what landed, what is held, what staging runs, and
  what is open.
