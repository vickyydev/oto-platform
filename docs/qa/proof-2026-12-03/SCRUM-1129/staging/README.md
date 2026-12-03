# SCRUM-1129 staging proof, 3 December 2026

The Events page's figures from the POS: one money read for a month of parties instead of the whole
party view read once per party (`listEventPackagesForMoney`, `readPartyPlansForMoney`,
`partyBillingBatchForOtoApp`; contract `PART_ROUTES.md` 24.3). Measured before the change in
`../measure-before.md` and `../money-read.md`.

**What staging ran.** Before: oto-api-staging at `ac0730934` (`dep-dc8a1415efls73dli2h0`), oto-app-staging
at `a23f35ed8`. After: oto-api-staging at `2f03b1856` (`dep-dc8c80fb9u1s7388dev0`, live 01:26 UTC) and
oto-app-staging at `2f03b1856` (`dep-dc8cap7lk1mc73bqula0`, live 01:30 UTC; the app's runtime answered
this commit before the first step). The tills unchanged at `4f6a48f1b`. No migration, neither the
platform's nor the HR app's.

**How. Read only throughout.** Two one-off jobs on the api image (`job/proof-read.ts`, run by
`job/runjob.mjs`), before (`job-dc8bstl9fdbs73b8plmg`, on `ac0730934`) and after
(`job-dc8caquc6qcc739ivk0g`, on `2f03b1856`), with the platform's own login and every transaction read
only (`default_transaction_read_only = on`, checked first: the job stops otherwise). Each read every
party of December 2026 and January 2027 at every park with today's single read (`partyBillingForOtoApp`,
the record's read) and with the batch read, and timed the Events page's window as the HR app asks
for it. The browser harness (`driver.mjs`, the SCRUM-1100 harness with its paths changed; steps in
`steps/`) signed the staging admin into the HR app through the launcher and reception into the till
at the invented till "ZZ TEST SCRUM-718 path". The park's own figures were kept on the proving
computer outside the repository and deleted after the comparison; here are counts and timings only.
Nothing was paid, no link made, nothing sent or printed, Close Day not pressed, no party changed. The
only writes were the sign-ins, the till's station heartbeats and the POS party page's own Settle
preview on load (a read, as every opening of that page makes).

## (a) Every figure compared

74 parties: Central Floresta 72, Robinson Chalong 2. States before and after alike: 34 quote, 3
settled (sale), 35 no package, 2 "extra child not priced".

| Comparison (state, date, deposit, still to pay, total, the refusal's code and words) | Compared | Different |
|---|---|---|
| Before: the single read against the batch read of before | 74 | 0 |
| After: the single read against the new batch read | 74 | 0 |
| The single read before against the single read after | 74 | 0 |
| **The single read before against the new batch read** | **74** | **0** |
| The single read's whole answer (sha256 of every line, payment and bill), before against after | 74 | 0 |
| The Events page's route (Central Floresta's window, 13 parties), each party's answer before against after | 13 | 0 |

Nobody changed a party between the readings (the single read's whole answer is the same for all 74).

## (b) The timings, three runs each

| What | Before | After |
|---|---|---|
| The Events page's route (`GET /api/till-billing/parties`, Central Floresta, 30 Nov to 3 Jan, 13 parties), alone | 14.1 / 18.2 / 14.8 s | **0.47 / 0.37 / 0.42 s** |
| The same, two at once (the later of the two) | 29.7 / 33.2 / 30.2 s | **0.75 / 0.93 / 0.80 s** |
| The same, two at once (the earlier) | 23.5 / 27.2 / 23.5 s | 0.62 / 0.72 / 0.68 s |
| The Events page opened afresh to Central Floresta's figures showing (checked every 100 ms) | 36.6 s (one run, the harness's own waits included) | **2.2 / 1.7 / 1.7 s** (3.3 s with the harness's waits) |
| In the platform: the window in reads of 8, one after another, as the HR app asks (job) | 19.0 / 14.5 / 14.4 s | 0.23 / 0.22 / 0.22 s |
| In the platform: all 74 parties of December and January in one batch (job) | 94.3 s | 1.18 s |
| Today's single read, 74 parties one after another (unchanged) | 92.3 s | 90.9 s |
| Single reads through the HR app, 3 parties | 0.17 / 1.23 / 1.22 s | 0.11 / 1.34 / 1.46 s |

The first "after" run was the first read after both services restarted. **A month of 60 parties**,
by the same measure (the HR app asks the platform in reads of 8, one at a time; a read of 8 answers in
about 0.2 s through the route, 80 to 150 ms in the platform): about 1.5 to 2 s alone and 3 to 4 s for
the later of two pages at once. This is an estimate from the measured read time; no month of 60
parties exists on staging.

**EXPLAIN (ANALYZE, BUFFERS)**, the after job, Central Floresta's window:

| Statement | Planning | Execution | JIT | Tables of the view read |
|---|---|---|---|---|
| The money read as the release runs it (`set local jit = off`, the fourteen money columns) | 16.4 ms | **14.8 ms** | **none** | 12; `beo_kitchen_plans` read, `beo_entertainment_items` (the programme) not |
| The same statement with the compiler at its default | 16.3 ms | 597 ms | 577 ms, 532 functions | the same 12 |
| Today's single read of one party (`getEventPackage`, unchanged: the kitchen's read) | 26.4 ms | 1,150 ms | 1,143 ms, 1,191 functions | 13, the programme among them |

The kitchen plan is still read by the money read, on purpose: its EXTRA lines and the items made for
the party alone are charged (SCRUM-906, SCRUM-828), so leaving it out would change a figure. What
is gone is the compile (the time was Postgres compiling the statement, not working the rows out),
the programme, and the second working-out of every column through `to_jsonb(ep)`. The before job's
third EXPLAIN failed on a cast in the job's own statement (fixed in `job/proof-read.ts` for the after
job); its first two EXPLAINs match the after job's.

## (c) and (d) In the browser

| Point | What was seen | Pictures |
|---|---|---|
| c | Events, calendar, Central Floresta, December 2026: Total Events 14, Total Revenue ฿70,400 (app estimate), Deposits Collected ฿9,501 (app estimate), Confirmed 5, before and after alike, and equal to the totals worked out from each party's single read. Every party's batch figure equals its single read (13 of 13) | `before/before-events-december-totals.png`, `attempt-01/attempt-01-events-december-totals.png` |
| c | The card of "ZZ TEST SCRUM-1100 typed" (฿17,600) beside its POS party page: Total ฿17,600, Deposit paid −฿2,000, Outstanding ฿15,600 | `attempt-01/attempt-01-card-beside-pos.png` |
| d | The POS party page of "ZZ TEST SCRUM-1100 cards" with its Kitchen plan card: the till's read of the party (`GET /api/parties/:id`) has the same sha256 before and after, the Kitchen plan card the same words, and Total ฿17,600, Deposit paid −฿0, Outstanding ฿17,600 alike | `before/before-pos-party-kitchen-card.png`, `attempt-01/attempt-01-pos-party-kitchen-card.png` |

Every staff name met is masked on the pictures; only invented "ZZ TEST" parties are shown.
