# SCRUM-1129: the money read's statements, timed before the release (3 December 2026)

**What ran.** A second read-only one-off job on oto-api-staging (`job-dc8bc1eq1p3s73d6kqp0`, the api
image still at `ac0730934`), the platform's own login, in a `begin read only` transaction rolled back
at the end. It sent the statements the new money read sends (`listEventPackagesForMoney`): the two
grant checks, a savepoint standing in for its own transaction, `set local jit = off`, the view's
shape, and one read naming the fourteen columns for a set of Central Floresta's parties. Counts and
timings only; nothing written.

| Read (49 parties of the December window) | Round 1 | Round 2 | Round 3 |
|---|---|---|---|
| All 49 in one read | 102 ms | 84 ms | 99 ms |
| In reads of 8, as the HR app asks (7 reads) | 219 ms (28 to 37 ms each) | 221 ms (25 to 36) | 208 ms (24 to 35) |
| One party at a time, the first 14 | 310 ms (20 to 29 ms each) | 474 ms (25 to 38) | 344 ms (21 to 32) |

The same 8 parties read today's way, one at a time, with the compiler on: **9.2 s**.

EXPLAIN (ANALYZE, BUFFERS) of a read of 8 with the compiler off: planning 16 ms, execution 6.5 ms,
8 rows, **no JIT**, no `beo_entertainment_items` (the programme), `beo_kitchen_plans` read; its
estimated cost 194,338 is above `jit_above_cost` (100,000), so without `set local jit = off` it
would be compiled.

**Locally** (a seeded test database built by the HR app's own migrations, view 0065, the compiler
absent as on every test database): today's read of one party plans 348 nodes and 87 sub-plans and
reads `beo_entertainment_items` twice and `beo_package_snapshot_items` six times (the named columns
and two whole-row copies); the money read of 8 parties plans 150 nodes and 36 sub-plans, reads
`beo_entertainment_items` never and `beo_package_snapshot_items` twice. Pinned in
`apps/api/test/s1129-events-money-read.test.ts`.

**The rest of a party's price.** Beside the plan, the batch prices each party as the single read does
(its ledgers, the till's products, the sale engine's quote): 13 to 27 statements a party locally, the
16 parties of the test file priced in 134 ms. On staging each statement is a few milliseconds, so a
month of about 14 parties should answer in about a second, and 60 parties in about 3 to 4 s
(estimate, to be measured after the release).

## How the landing agent measures after the release

1. Deploy oto-api-staging only (the HR app is unchanged by the speed work; its change in this lane
   is a check fixture and a removed dead export).
2. Read-only, signed in to the HR app through the launcher as the SCRUM-1100 proof did
   (`docs/qa/proof-2026-12-03/SCRUM-1100/staging/driver.mjs` with its step `04a-batch-timing.js`):
   time `GET /api/till-billing/parties?eventIds=…` for Central Floresta's calendar window (30 Nov to
   3 Jan) alone, then two at once, from a cold start (the page keeps an answer a minute: wait a
   minute or use ids the page has not read); and three single reads for comparison.
3. Compare each party's batch figure with its single read (`GET /api/events/:id/beo/till-billing`)
   and the totals on the Events page, as attempt-06 did (the same figures, satang for satang).
4. Report counts and timings only; nothing is paid, sent, printed or changed.
