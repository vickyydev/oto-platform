# SCRUM-1137 staging proof, 3 December 2026

A park where the POS does not take deposits yet keeps the typed deposit. Each park has the setting
"The POS takes deposits here" (Event Settings, BEO record tab, the card "Deposits at the POS"),
off for every park until an administrator turns it on. Off: a manager types a party's deposit as
before story H part 2. On: story H as built. Contract: PART_ROUTES 24.2.

**What staging ran.** oto-app-staging `dep-dc8pcnt9fdbs738j0e5g`, live at 16:22 UTC on
`8b133a3c7c04e309c8eebc9ab27d7e26f28932b1` (the HR app answered that commit before the first step).
No other service changed: nothing under `apps/api/src`, the packages or the tills moved. No
migration.

**How.** `driver.mjs` (the SCRUM-1136 harness, with a till reader for the party bill and for past
days) signs the staging administrator into the HR app through the launcher, and into the till on its
own origin at the invented till **"ZZ TEST SCRUM-718 path"**. Credentials come only through
`need()`. The steps in `steps/` ran one at a time, and each result was looked at before the next.
`attempt-01/receipt.json` holds every read and every write, with every name met replaced. The
pictures mask every staff name.

**Who typed.** The administrator. The staging manager sign-in has no HR app user linked (the
SCRUM-1128 proof read 403), and the only HR app manager login there is at a ZZ TEST park that cannot
see Robinson Chalong. In this app an administrator is a manager for the deposit, so the doors
treated the typing as a manager's. A non-manager's refusal is held by the checks
(`deposit-save.check.ts`), not shown here.

## The setting, right after the deploy

| When (UTC) | What | Picture |
|---|---|---|
| 16:22:54 | Read before: no park on (every park starts off) | |
| 16:22:59 | Event Settings → BEO record → "Deposits at the POS": switched **on at Oto Play Park, Central Floresta** (one `PUT /api/beo/pos-deposits`, 200). Robinson Chalong, Head Office and the ZZ TEST park left off. Read back through the route the screens read: Central Floresta on, Robinson Chalong off. The Activity Logbook row: "The POS takes deposits here: turned on at Oto Play Park, Central Floresta" | `attempt-01/p00-event-settings-floresta-on-chalong-off.png` |

## The two parties

Both are invented, dated Tuesday 1 December 2026 (in the past, so no slip job prints them),
14:00 to 17:00, with 10 children and 4 adults.

- **"ZZ TEST SCRUM-1137 on"** at Central Floresta, the park's "Birthday package, Central Floresta",
  new-party steps finished. The POS quoted ฿16,900.
- **"ZZ TEST SCRUM-1137 off"** at Robinson Chalong. That park has no birthday package in the HR app
  on staging, so the party has none, and the platform gives it no quote ("This party has no package
  in the OTO App, so it cannot be settled here"). Robinson Chalong's record switch is off, so its
  party opens in the older side sheet.

## What was seen

| | What was seen | Picture |
|---|---|---|
| **ON** a | The record's Money part has no box or button to type a deposit (`beo-record-money-typed-*` absent). It says "Take it at the POS with “Take a deposit” on the party's page…". The older form over the record (More, "Edit in the older BEO form"): Billing reads "Deposit Paid: ฿0" read-only, with "Cash or bank deposit? Take it at the POS with “Take a deposit”. It shows here after." It has no Deposit Paid box. Edit Event's Payment Details are read-only, with "A party's price and deposit are the POS's…". Each was closed without a Save, and nothing was written | `attempt-01/p01-on-floresta-nothing-to-type.png` |
| **ON** b | Two requests were sent straight to the HR app, each typing ฿2,000 dated 1 Dec. `PUT /api/events/:id/beo/billing` answered 200: "The deposit was not changed (it stays none): a deposit is paid by payment link or taken at the POS with “Take a deposit”, and this BEO only shows it. Your other changes were saved." `PATCH /api/admin/events/:id` answered 200 with the same words for "this page". Read back, every home was as before: the event's prepayment none, Party Details none, the BEO's one deposit 0, the POS's deposit 0 of ฿16,900 | `attempt-01/p02-on-floresta-direct-request-kept.png` |
| **ON** c | The POS party page at the invented till, on 1 Dec, after those requests: Birthday package ฿16900, Total ฿16900, **Deposit paid −฿0**, Outstanding ฿16900. The record read ฿16,900 still to pay | `attempt-01/p06-on-floresta-pos-bill-unchanged.png` |
| **OFF** a | The older form's Billing section at Robinson Chalong has Deposit Paid and Date Paid boxes (`billing-deposit-typed`), with no POS words. ฿2,000 typed, then Date Paid 1 Dec 2026 picked. The section wrote it itself in two writes (201, then 200), each carrying the deposit it had read (`expectedDeposit`). Party Details read back the Deposit box at **2,000** and its date, December 1st, 2026. Every home then held ฿2,000 · 2026-12-01: the event's Prepayment, Party Details, the billing row and the BEO's one deposit. The side sheet was closed with no Save | `attempt-01/p03-off-chalong-typed-2000-older-form.png` |
| **OFF** b | The Events page's Edit Event, opened from Recent Updates: Payment Details typed as before (`event-money-typed`), Prepayment Amount 2000, Prepayment Date December 1st, 2026, Payment Method still to choose. Changed to **2,500**, then Update. The Save sent 2,500 with the deposit it was opened with (2,000 · 2026-12-01) and answered 200, with nothing kept and nothing said. Opened again, it read 2500 | `attempt-01/p04-off-chalong-edit-event-2000-then-2500.png` |
| **OFF** c | Every home after that: the older form's Billing read 2500 and Party Details read 2,500, both dated 1 Dec. The event's Prepayment, the billing row and the BEO's read each held ฿2,500 · 2026-12-01. **The till's own party read** (`GET /api/parties/:id` at Robinson Chalong's park, the read the POS party page takes) gave `depositSatang` 250000 · 2026-12-01 | `attempt-01/p05-off-chalong-every-home-2500.png` |

## What could not be shown here, and what holds it instead

- **The POS party page of the Chalong party.** The invented till is at Central Floresta's park
  (platform branch `01a0bbdc…`, which is Central Floresta's link). Robinson Chalong is linked to
  another park (`01a0c9ae…`), so the till's Parties page does not list the Chalong party. The till's
  own read of the party, which the page renders, gave ฿2,500 (OFF c). The page's "Deposit paid" line
  for a typed deposit is held by `birthday-packages.check.ts` ("OFF: … reaches the till's view").
- **฿500 cash taken at the POS, then typing below it refused.** For the same reason the invented
  till cannot take a deposit on a Robinson Chalong party. The floor is held by `deposit-save.check.ts`
  ("OFF: never below what was taken at the POS and paid by link together, at every door, said in
  words") and `beo-record-panes.check.ts` (`typedDepositProblem`).
- **The record's Money part in the OFF state.** Robinson Chalong's record switch is off, and Central
  Floresta's deposits switch is on, so no staging park shows it. It is held under jsdom by
  `beo-record-panes-ui.check.ts`.

## Money on staging

**No money was taken in this proof: ฿0 at any till.** There was no tender, no payment link, no card
and no QR. Close Day was not pressed, nothing was printed and nothing was sent. Recorded figures,
all on the invented parties:

- **"ZZ TEST SCRUM-1137 off"**: a typed deposit of ฿2,000 dated 1 Dec (older form, Billing), changed
  to ฿2,500 dated 1 Dec (Events page). This is a figure on the party, not money in a drawer.
- **"ZZ TEST SCRUM-1137 on"**: two requests typing ฿2,000 were kept, so nothing was written.

The till's other calls were reads and session upkeep. The three `settle/preview` calls are the
party page's own price read, not a sale. The till locked itself once for inactivity and was
unlocked with the administrator's password.

## Clean-up

Both parties were deleted through the HR app (204 each) and read back 404. No party named "ZZ TEST
SCRUM-1137" is left at either park. All three sessions (HR app, launcher, till) were signed out.
**The setting stays as staging is to keep it: on at Central Floresta, off at Robinson Chalong**
(read back last).
