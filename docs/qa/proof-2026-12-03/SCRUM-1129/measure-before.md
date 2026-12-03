# SCRUM-1129: where the Events page's time goes, measured before any change (3 December 2026)

**What ran.** One read-only one-off job on oto-api-staging (`job-dc8b0suc6qcc739fcnsg`, the api
image at `ac0730934`; the HR app at `a23f35ed8`), with the platform's own database login, inside a
`begin read only` transaction rolled back at the end, a statement timeout of 120 s. It read
`otoapp_v.event_packages` only: no payment, no link, no message, no write. Postgres 16.15 with
`jit = on`, `jit_above_cost` 100,000, `jit_optimize_above_cost` and `jit_inline_above_cost` 500,000.
Counts and timings only; no party is named here.

**The window.** Central Floresta, 30 November 2026 to 3 January 2027 (the calendar's December grid,
the window the Events page asks for): **49 rows** of the view (every party of those days with a
package, a kitchen plan or a bar plan); the whole view holds 219 rows. Each read below was made for
each of the 49 parties, one after another, as the batch read does today.

## One party at a time (the batch read's way today)

| What was read | 49 parties, total | One party |
|---|---|---|
| Today's read (`getEventPackage`: the named columns plus `to_jsonb(ep)` for the kitchen plan and the programme) | **64.6 s** | 1.10 to 2.79 s |
| Every column named, no `to_jsonb(ep)` | 33.7 s | 0.56 to 1.40 s |
| The columns a price needs, the kitchen plan among them (no programme, no set menu, no bar items) | 20.6 s | 0.34 to 2.13 s |
| The same without the kitchen plan | 0.7 s | 12 to 32 ms |
| The kitchen plan alone | 21.0 s | 0.29 to 1.12 s |
| The set menu alone / the programme alone / the bar items alone / package, add-ons and shows | 0.8 / 0.6 / 0.6 / 0.6 s | 10 to 24 ms |
| **Today's read with `jit = off`** | **2.0 s** | **32 to 60 ms** |

## One read for the whole window

| What was read | 49 rows |
|---|---|
| Today's columns | 1.56 s |
| The columns a price needs, the kitchen plan among them | 0.43 s |
| The same without the kitchen plan | 16 ms |
| The columns a price needs, the kitchen plan among them, `jit = off` | **58 ms** |

## Where the time goes (EXPLAIN (ANALYZE, BUFFERS) of one party's read)

| Read | Planning | Execution | of which JIT | JIT: functions, generation, optimisation, emission | Estimated cost |
|---|---|---|---|---|---|
| Today's read | 31 ms | 1,114 ms | **1,108 ms** | 1,178 functions; 102 + 48 + 958 ms | 422,953 |
| The columns a price needs | 17 ms | 388 ms | **386 ms** | 355 functions; 46 + 19 + 320 ms | 160,348 |
| The same without the kitchen plan | 12 ms | 0.8 ms | none | no JIT | 87 |
| The whole window, the columns a price needs | 14 ms | 448 ms | **402 ms** | 369 functions | 160,207 |

The plan's own nodes take a millisecond or two: the row is found by a sequential scan of 204
events (0.3 ms) and every BEO table is reached by its index; the largest node in the month's read
is the kitchen plan's aggregate at 6 ms over 49 loops. **The time is Postgres's JIT compiler**,
compiling the read's expressions before it runs: the planner prices every JSON list of the kitchen
plan (`jsonb_array_elements`) at a hundred rows, so a read with the kitchen plan in it is estimated
above `jit_above_cost` (160,348 against 100,000; 422,953 for today's whole row) and compiled, about
1,200 functions for today's read. `to_jsonb(ep)` takes the whole row, so the kitchen plan, the
programme and every other column are worked out a second time beside the named ones (today's read
is twice the named read). A read without the kitchen plan is estimated at 87 and is never compiled.

**What a price reads of the view.** The platform prices a party as the till's Settle preview from
`partyPlanOfRow`: the package, the counts, the add-ons, the shows, the food times, the deposit, and
the kitchen plan's lines and bar lines, because the BEO's EXTRA lines and the items made for the
party alone are charged (SCRUM-906, SCRUM-828). So the kitchen plan cannot leave the money read
without changing a figure; the programme can (only the party page reads it).

**The page before (from the SCRUM-1100 proof, the same day):** 12 December parties in about 13 s
alone; the page's two reads at once 23 and 28 s; every party about a second, which is this read.
