# SCRUM-1138 staging proof, 4 December 2026 (park time)

The three faults the BEO verification of 3 December confirmed in the BEO's papers
(`docs/qa/proof-2026-12-03/BEO-verification/README.md`: F1 = A44 and C-U3, F2 = C-O1, F5 = A43),
fixed and proved on staging. Contract: `PART_ROUTES.md` sections 15 and 16 (15.2, 15.6, 16.7, 16.15).

- **Fault 1.** The set menu's always-included dishes (French fries, Veggie sticks, Fruit skewers on
  the park's birthday set) are listed once each, with the set's portions rule, on the Kitchen sheet,
  the Staff BEO, the record's Food & Drinks part, the window and the Day-of view: before any choice,
  and whoever made the choices. Read from the set menu, nothing stored: parties saved through the
  window before this read right without being opened again.
- **Fault 2.** A Save that changes the party's set menu, or switches it off, takes the old set's
  choices and always-included lines out; the window (and the older editor) says so first:
  "Changing the set menu removes the choices made for <old set>".
- **Fault 3.** Reminders print under "Reminders (not billed)" in the Staff BEO's Notes, never under
  "Extras on the bill". Nothing the POS reads or charges changed.

## What runs

Landed on main as `a223d001b` to `45966743f` (9 commits). No migration. Only the HR app changed
(`apps/oto-app`; `apps/api/test` re-pins), so only the HR app was released:

| Service | Deploy | Commit | Live (UTC) |
|---|---|---|---|
| oto-app-staging | `dep-dc8q97rrjlhs73f897r0` | `45966743f` | 3 Dec 17:22 (4 Dec 00:22 park time) |

oto-api-staging was not deployed (no file under `apps/api/src` or a package it uses changed); it
stayed at `8b133a3c`. Before this release oto-app-staging ran `8b133a3c` (the deposits-setting lane,
deployed at 16:59 UTC), whose BEO paper code is the same as `4f5da6eba`'s (the bundles below are
byte for byte the same from either).

## (a) Every party compared, read only

One-off jobs on the api image (`job/read.ts`, run by `job/runjob.mjs`, compared by
`job/compare.mjs`), every transaction read only (`default_transaction_read_only = on`, checked
first). For every party of today or later at every park, archived and cancelled ones included:

- **the POS's side**, as the SCRUM-1132 proof read it: the view's `kitchen_plan` (md5), the plan the
  POS reads (`readPartyPlan`), the kitchen and bar slips the platform composes from it
  (`composePartySlips`), the bill (`partyBillingForOtoApp`) as its figures and a hash of the whole
  answer;
- **the papers' side**: the kitchen block both papers print, by the HR app's own
  `beoKitchenBlockOf`, bundled out of git (`job/bundle.cjs`) from the commit staging ran before the
  release (old) and from the landed commit (new), fed as the papers' one reader (`beoPrintDataOf`)
  feeds it; a hash of its stored inputs; the counts below.

The park's readings (party ids and hashes) were kept on the proving computer outside the
repository and deleted after the comparison; here are counts only.

**Before** (`job-dc8q6v7avr4c73fkkjag`, 17:14 UTC, right before the release and after the other
lane's; a first reading, `job-dc8pg0hksfps739doleg` at 16:25 UTC on `7dd9ae89`, found the same
kinds of party on 3 December's list): 77 parties of today or
later (57 the park's, 20 invented ZZ TEST), 46 with a kitchen plan, 36 with the set menu on (every
one of those sets includes dishes always).

| The count the release may move | Parties |
|---|---|
| Stored lines lack an always-included dish of the party's set menu | **6** (21 dishes): the park's 3 (1 upcoming, 2 archived), ZZ TEST 3 |
| A set-menu line of another set menu than the party's own | **0** |
| A family's link for another set menu than the plan's | **0** |
| Reminders the Staff BEO printed under "Extras on the bill" | **2** (both ZZ TEST) |

**After** (`job-dc8qahrrjlhs73f8dh7g`, 17:22 to 17:26 UTC, right after the release):

| Comparison | Compared | Different |
|---|---|---|
| **The POS: view, plan, kitchen and bar slips, the bill's figures and its whole answer** | **72** | **0** |
| The papers' stored inputs | 74 | 0 |
| **The papers' kitchen block, before (old code) against after (new code)** | **74** | **5**: all 5 counted before as lacking an always-included dish, and each differs only by those dishes appearing (15 lines, 15 portions: French fries, Veggie sticks, Fruit skewers); nothing fell, no other line or word moved |

- **The park's parties:** 57 compared, **54 the same**: the 26 with no set menu and the 28 whose
  set menu's dishes are all stored (the family's link or AI Fill answered them) print exactly what
  they printed. **3 differ**, each only by French fries × 1, Veggie sticks × 1 and Fruit skewers × 1
  (1 upcoming party, 2 archived): the parties saved through the window.
- One of the 5 adds the set's French fries to a stored French fries line of its own (the papers add
  up two lines of one name, as for any line); counted by portions, it is the set's dish.
- 3 invented parties of another proof were deleted between the readings (read once, not compared).

## (b) In the browser

`driver.mjs` (the SCRUM-1132 harness with its paths changed) signed the staging admin into the HR
app through the launcher, and into the till at the invented till **"ZZ TEST SCRUM-718 path"** (read
back by name). Steps in `steps/`, one at a time, each looked at before the next;
`attempt-01/receipt.json` records every read and write. **The papers** are the PDFs the record's own
buttons open, turned into pictures on the laptop with the HR app's own pdf.js. **Slips are
previews**, drawn on the laptop by the platform's own composer from the plan the POS read.

The invented party "ZZ TEST SCRUM-1138 papers": Central Floresta, 13 Dec 2026, 14:00 to 17:00,
10 kids and 4 adults, the park's birthday package (which sets its kids' set menu, "Birthday set
menu, Central Floresta": five choices, and French fries, Veggie sticks and Fruit skewers always
included), invented child and booking names, no phone.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 1 | The Food & Drinks window, before any choice | Always included: French fries × 1, Veggie sticks × 1, Fruit skewers × 1, beside the five choices not made | `p01-window-before-any-choice-always-included.png` |
| 2 | Both papers, before any choice | Staff BEO and Kitchen sheet: the three once each (× 1), the five choices "not chosen yet" | `p02-papers-before-any-choice.png` |
| 3 | The record's Food & Drinks part and the POS's kitchen slip | Record: "Always included" the three once each; the POS's plan lists the same three, and the slip prints them | `p03-record-and-pos-slip-before-any-choice.png` |
| 4 | The five choices picked in the window (Margherita, Chicken schnitzel, Waffles, Veggie, Juice), one Save | The window still lists the three once each; Save stored the five choices only (as before the fix) | `p04-window-choices-picked.png` |
| 5 | Both papers | The five choices, then French fries × 1, Veggie sticks × 1, Fruit skewers × 1, once each (the verification's failing case: they were missing) | `p05-papers-choices-picked-in-the-window.png` |
| 6 | The record and the POS's slip | The record lists the three once each under "Always included"; the slip lists the five choices and the three | `p06-record-and-pos-slip-choices-picked.png` |
| 7 | The set menu changed in the window to the park group's "Set Central" | Before Save, under the picker and in the footer: "Changing the set menu removes the choices made for Birthday set menu, Central Floresta"; the five choices are gone from the list; Save sent and stored an empty kids' list | `p07-window-set-menu-changed-says-the-old-choices-go.png` |
| 8 | Both papers after that Save | No Margherita, Chicken schnitzel, Waffles, Veggie (Fried rice) or Juice on either (0 of each, and 0 on the POS's slip); Set Central's French fries × 3, Fruit skewers × 2, Vegetable sticks × 2 and its nine choices not made | `p08-papers-after-the-set-menu-change.png` |
| 9 | Two invented reminders under "Reminders (not billed)" in the Notes window, one Save | Stored as before (Party Details lines of kind "extra") | `p09-notes-window-two-reminders.png` |
| 10 | The Staff BEO | Both reminders under "Reminders (not billed)" in Notes; no "Extras on the bill" line (the POS bills nothing beyond the package here); the Kitchen sheet prints neither | `p10-staff-beo-reminders-under-their-own-label.png` |
| 11 | The POS's plan and bill before and after the reminders | The plan the POS read (kitchen plan and plan) byte for byte the same; the bill: quote, ฿20,900, the same 10 lines; the whole answer differs only by its `readAt` (read twice with nothing written between, `readAt` is the one key that moves) | |
| 12 | Clean-up | The invented party deleted (204, read back 404); nothing named for this proof left; Central Floresta's record switch as found | |

**Harness notes** (recorded in the receipt). The first window step pressed Escape to close the
options menu, which closes the window itself (twice, nothing saved); it now closes the menu with its
own button. That step's Save then sent nothing: the package had already set the birthday set menu,
so nothing had changed. A first `p08` with the slip beside the papers was cut at its right edge and
remade with the two papers (the slip's counts are in the receipt).

**Money and messages.** No payment of any kind. The till only read the party page (its Settle
preview on load writes nothing). No message was sent, nothing was printed.
