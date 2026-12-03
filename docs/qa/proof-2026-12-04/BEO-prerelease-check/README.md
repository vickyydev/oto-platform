# The BEO checked at Robinson Chalong the way the live app will run it

3 to 4 December 2026, 16:42 to 17:21 UTC (23:42 to 00:21 Bangkok). A test on staging only. No code
was changed and only these notes landed. Production was not touched.

After the release, both parks on the live app will have the **BEO record ON** (the new record page
and the new-party steps) and **"The POS takes deposits here" OFF** (a manager types the deposit, as
before). There is **no till** there. Before this check, no staging park had shown that combination on
a real screen: Central Floresta had both settings on, and Robinson Chalong had both off. This check
turned the record on at Robinson Chalong, left its deposits setting off, and went through the BEO
the way a birthday manager does. No till was opened at any point.

## The result

| | Count |
|---|---|
| WORKS | **28** |
| BROKEN | **1** (B1) |
| Could not test (listed apart, not counted) | 5 |
| Words for the owner (not judged, item d) | 12 |

**B1, in one line:** at a party the platform cannot price (no quote), a deposit the manager types is
saved and shown everywhere else, but the record page itself never shows it. Its Deposit and Still to
pay facts and its Money part read "No quote from the POS".

## What staging ran

| Service | At the start | At the end |
|---|---|---|
| oto-app-staging (HR app) | `8b133a3c7` (the app answered `8b133a3c7c04e309c8eebc9ab27d7e26f28932b1` at 16:42 UTC) | `8b133a3c7` (it answered the same at 17:21 UTC) |
| oto-api-staging, oto-pos-web-staging, oto-launcher-staging | `7dd9ae89` (Render, 16:39 UTC) | `8b133a3c` (Render, 17:21 UTC) |

- **The platform services changed commit during the check, but not their code.** Between `7dd9ae89`
  and `8b133a3c`, `apps/api`, `apps/pos`, `packages` and the launcher differ in two test files only.
- **A newer HR app was building as the check ended.** At 17:21 UTC oto-app-staging was building
  `45966743f`, the papers lane's work. Everything here ran on `8b133a3c7` before that build went
  live.
- **What main changed after the tested commit.** Main after `8b133a3c7` changes the set menu's
  always-included dishes, a set menu changed after a choice, and the reminders on the Staff BEO (the
  verification pass's F1, F2 and F5).
- **B1 still stands on main.** `recordModel.ts` and `panes/MoneyPane.tsx` are unchanged on main
  `45966743f`. The `paneModel.ts` change there touches only the Food & Drinks part.

## The settings, as read back

| | Before | After this check (as left) |
|---|---|---|
| BEO record, Oto Play Park, Robinson Chalong | off | **ON**: switched in Event Settings at 16:43:25 UTC (one `PUT /api/beo/record-view`, 200), read back on screen and by route |
| The POS takes deposits here, Robinson Chalong | off | **off** (not touched) |
| BEO record, Central Floresta | on | on (not touched) |
| The POS takes deposits here, Central Floresta | on | on (not touched) |

**Robinson Chalong's record is left ON on purpose**, because that is how the live app will run.
Picture: `pictures/p01-settings-chalong-record-on-deposits-off.png`.

## How

**The harness.**
- `driver.mjs` is the BEO verification pass's harness. It runs one headless browser (Playwright's
  own Chromium).
- It signs the staging administrator into the HR app through the launcher. Credentials come only
  through `need()`.
- The steps in `steps/` ran one at a time, and each answer was read before the next step.
- **Two safety nets ran on every browser context:**
  - every send or print path was aborted before it left the browser;
  - during the read-only steps, every write was aborted.
- **Nothing was aborted** (`receipt.json`, `blocked: 0`): no screen tried a write it should not have
  made.
- Three harness errors of my own (a missing name, a script quoting error, a Python path) stopped
  their steps before any write. Each step was then run again.

**The papers.** They were read as PDF files with the same session (GET only) and turned into
pictures on this laptop (`pdf-pictures.py`). Nothing went to a printer.

**Who typed.** The staging administrator throughout. In this app an administrator counts as a
manager for the deposit.

**Masking.**
- The pictures mask every staff, account or guest name the harness met, and anything shaped like a
  phone number or an email. The account corner and the events list behind the record are hidden.
- Every picture was looked at before it was kept.
- One name met is a weekday's three letters, so the two retaken record pictures do not mask a
  weekday.
- The papers had 0 name hits.

**The invented records.**

| Record | What it was |
|---|---|
| "ZZ TEST PRERELEASE party 1" | New Event, Robinson Chalong, Wed 23 Dec 2026. No package, so the platform gives no quote ("This party has no package in the OTO App, so it cannot be settled here") |
| "ZZ TEST PRERELEASE party 2" | New Event, Sun 27 Dec 2026, with the invented package (item 4). Quoted ฿14,000 |
| "ZZ TEST PRERELEASE party 3 (route)" | Made through New Event's route with the four money fields (item c) |
| "ZZ TEST PRERELEASE package" | Robinson Chalong only, made through the app's own package route. No park package was touched |

## The table

The plan's references are PART_ROUTES sections. Pictures are in `pictures/`.

### a. A new party's steps

| # | What the manager does | Plan | Answer | Picture |
|---|---|---|---|---|
| a1 | New Event at Robinson Chalong asks the start time; it is empty, there are no preset kids or adults and no money field; Create without a start says "A party needs a start time" and sends nothing | 23.2 | WORKS | p02 |
| a2 | Create opens the new party's steps on Event ("Step 1 of 4") | 23.1, 23.3 | WORKS | p02 |
| a3 | Every step saves its own part on Next, one PUT each: Event; Food & Drinks' five parts (allergy, kids' menu with Pad Thai from the park's POS menu, adults "Same as kids", bar and own cake, setup); the Programme (an outside company's show at 15:00); Notes | 23.3 | WORKS | |
| a4 | Leaving for the events list half way, then coming back by the party's link: the steps came back at the first step not done (Adults' food) | 23.3 | WORKS | |
| a5 | Review lists the four parts with Change. Notes' Change opened with "Back to Review", which made one Save of Notes | 23.3 | WORKS | p03 |
| a6 | Finish: one `POST …/steps/finish`, then the record opens ("Finished. The party's record is open."); the party's link opens the record from then on | 23.3 | WORKS | p03 |

### b. The record and its windows

| # | What the manager does | Plan | Answer | Picture |
|---|---|---|---|---|
| b1 | The header: title, when, a green "Upcoming" chip, "Added 3 Dec · Saved 23:46", Print and More | 14.1, 18.2 | WORKS | p03 |
| b2 | The five facts and their tones. When and Guests are neutral. Allergy is red with the typed words. Deposit and Still to pay are grey ("No quote from the POS") with no quote, and green and amber with a quote | 14.5.7, 18.2 | WORKS (for party 1 they are grey even with a typed deposit: B1) | p03, p06 |
| b3 | Each part reads as stored: Event, Food & Drinks, Programme, Notes, Money, Family links | 14.6 | WORKS | |
| b4 | Event window: start 14:00 to 15:00 asks "Move the whole plan by +60 min?". Move all moved the end to 18:00 and every time in the plan (setup 14:30, food 15:30, cake 17:00, show 16:00). One Save: `PUT …/parts/event` | 16.3, 16.4 | WORKS | p04 |
| b5 | Food & Drinks window: set menu "Set at Robinson" (Chalong's) chosen in ⋯, its open choice (Drinks: Homemade Lemonade) chosen. The kids' served time picked in the new time picker (15, then 30). One Save: `PUT …/parts/food`; toast "Saved. The POS uses this plan now." | 16.7, 16.17 | WORKS | p04 |
| b6 | Programme window: "ZZ TEST Bubble show" added at a time picked in the picker (16:30). One Save: `PUT …/programme` | 20.2, 16.17 | WORKS | |
| b7 | Notes window: the requests box changed. One Save: `PUT …/parts/notes` | 16.9 | WORKS | |
| b8 | Upright tablet at 820: the facts are not cut, there is no sideways scroll, and the Food & Drinks window opens with Save in view | 14.8, 16.13 | WORKS | p08 |
| b9 | Phone at 390: the overview, the allergy editor opens, and the Money page says "A deposit paid in cash or by bank transfer is recorded on a tablet or computer."; there is no sideways scroll | 14.8, 24.2 | WORKS | p08 |

### c. Money with deposits OFF

| # | What the manager does | Plan | Answer | Picture |
|---|---|---|---|---|
| c1 | The record's Money part shows the manager's typed-deposit block. Heading "Deposit in cash or by bank transfer", the words, and "Record a deposit paid"; no "Take a deposit" words | 24.2 (OFF) | WORKS | p03 |
| c2 | ฿2,000 paid on 2 Dec typed in the record (one `PUT …/beo/billing`, 200, carrying the deposit it read). Then the older form (More, "Edit in the older BEO form"): Billing's Deposit Paid 2000 · 2 Dec 2026 and Party Details' Deposit 2,000 · 2 Dec. Edit Event: Prepayment Amount 2000 · 2 Dec, typed as before. Calendar preview: "Deposit: ฿2,000 · Dec 2, 2026 · app estimate". Routes: the event, Party Details, the billing row and the BEO's one deposit each hold ฿2,000 · 2026-12-02 | 24.2 | WORKS for these homes | p05 |
| c3 | **The same party's Deposit and Still to pay facts and Money part, with that typed deposit and no quote** | 24.2 ("the record's Deposit cell names it"), 14.5.7 | **BROKEN (B1)** | p05 |
| c4 | Changed to ฿2,500 on the Events page's Edit Event. Update sent 2,500 with the deposit it opened with, and answered 200 with nothing kept. Every home then read ฿2,500 · 2 Dec, except the record (B1) | 24.2 | WORKS (record: B1) | p05 |
| c5 | Lowered to ฿1,500 in the record's dialog, which says "It is ฿2,500 now.". Saved, nothing refused (the floor is 0: no till, no link). Every home ฿1,500 · 2 Dec, except the record (B1) | 24.2, 14.7.4 | WORKS (record: B1) | |
| c6 | Cleared on the Events page (Prepayment Amount emptied, Update 200). Every home then reads no deposit: Billing 0, Party Details 0, the one deposit 0 with no day, the preview "No quote from the POS" | 24.2 | WORKS (see O2) | |
| c7 | A new party with the four money fields from New Event | 24.2 (OFF: "made with the four it carries") | **Not offered by the form, as before** (the money fields show only when editing). **The server's door, through New Event's own route: WORKS.** Party 3 was made with ฿9,000 total and ฿1,000 prepaid on 1 Dec in cash, all four written, nothing kept, and every home read ฿1,000 · 2026-12-01 | |
| c8 | The Events list card shows what the party comes to; with no quote and no typed total it shows no money line, never ฿0 | 24.3 | WORKS | p05 |

### Item 4. The money again, with a quote

| # | What the manager does | Plan | Answer | Picture |
|---|---|---|---|---|
| 4a | Invented package at Robinson Chalong. Offered in the Event step's picker; chosen; "Open as a record"; the POS quotes ฿14,000 (weekend) | 4, 24.3 | WORKS | p06 |
| 4b | ฿2,000 in the record, then ฿2,500 on the Events page, then ฿1,500 in the record, then cleared. **Each time one figure in every home.** The record's facts read "฿2,500 paid · 2 Dec · recorded in the BEO" (green) and Still to pay ฿11,500 (amber, from the POS). The Money part, Billing, Party Details, Edit Event and the preview hold the same, and the platform's quote counts it (deposit 250000 satang, still 1150000). The card reads ฿14,000. After clearing: "No deposit · None taken yet", Still to pay ฿14,000 | 24.2, 14.5.7 | WORKS | p06 |

### d to g, and the papers

| # | What the manager does | Plan | Answer | Picture |
|---|---|---|---|---|
| e1 | Each send button at Robinson Chalong (no party there has an inbox chat), pressed with every write aborted: | 17, 16.10 | WORKS | p09 |
| | Family links' "Send the menu link" and Money's "Ask for the deposit by link" are off, with "This party is not linked to an inbox chat, so the assistant has nowhere to post…" beside them | | | |
| | The Food & Drinks window's "Send the menu link" says those words at once | | | |
| | The older form's "Request deposit" is off | | | |
| | Nothing was sent or tried; the deposit request, the menu link and the part versions read the same before and after | | | |
| f1 | Staff BEO (header Print, read as PDF): the programme in time order with the moved times and the outside show, the allergy band, the kitchen block (Pad Thai × 12, Homemade Lemonade (Drinks) × 1, "Adults eat the kids' menu…"), setup, cake, notes. No prices. The reminders print under "Extras on the bill" (the verification pass's F5, fixed on main after the tested commit) | 15.6 | WORKS | p07 |
| f2 | Kitchen sheet (More, read as PDF): allergy, kitchen notes, kids' menu 15:30 with its counts, cake 17:00, the adults line | 15.7 | WORKS | p07 |
| g | Central Floresta (record ON, deposits ON), read only, on "ZZ TEST 1028 Staff BEO". Nothing was written and the routes read the same before and after: | 24.2 (ON) | WORKS | p10 |
| | The Money part has no box and no button, only "Take it at the POS with "Take a deposit" on the party's page…" | | | |
| | The older form's Billing is read-only ("Deposit Paid: ฿0 Cash or bank deposit? Take it at the POS with "Take a deposit". It shows here after.") and Party Details has no Deposit box | | | |
| | Edit Event's Payment Details are read-only with "A party's price and deposit are the POS's…" | | | |

Item d is under "Words for the owner" below.

## BROKEN, in detail

### B1. With no quote, the record hides a typed deposit

**The steps.**
1. Party 1 at Robinson Chalong has no package, so the platform answers `no_quote` (`PARTY_NO_PACKAGE`).
2. Record, then Money, then "Record a deposit paid": ฿2,000, 2 Dec, Save (`PUT /api/events/:id/beo/billing`, 200).
3. Then ฿2,500 on the Events page, and ฿1,500 back in the record.

**Expected.**
- PART_ROUTES 24.2: "A deposit typed before stays the party's one deposit in every place the app
  keeps it: the view reads it, the POS counts it in Still to pay, the record's Deposit cell names it
  ("23 Nov · recorded in the BEO")".
- The check's own rule: one figure in every home.

**Seen.**
- **The five facts.** Deposit reads "No quote from the POS · Why: see Money" (grey). Still to pay
  reads the same. At 820 and 390 both read "No POS quote".
- **The Money part.** Its Deposit and Still to pay rows read "No quote from the POS".
- **The only traces of the deposit on the record:**
  - the typed-deposit button changes from "Record a deposit paid" to "Change the deposit paid";
  - the dialog behind it says "It is ฿2,500 now.".
- **Everywhere else the typed figure shows.** The older form, Edit Event, the calendar preview
  (marked "app estimate") and every route held it.
- **With a quote it works** (party 2, item 4b).

**Where it comes from (read only, unchanged on main `45966743f`).** When the platform gives no
figures, both models return the no-figure words without reading the BEO's own `oneDeposit`:

- `apps/oto-app/client/src/components/beo/record/recordModel.ts:396-419`: `moneyCellsOf`,
  `if (!figures)`;
- `apps/oto-app/client/src/components/beo/record/paneModel.ts:719-727` (725 on main): `moneyPaneOf`,
  `if (!figures)`.

**Should it hold the live release?**
- **No wrong money moves.** The figure is stored, and the POS would count it.
- **But the record becomes the default page at both parks.** On it, a manager who types a deposit on
  an unpriced party sees "No quote from the POS" where the deposit should be. They could type it
  again, or ask the family again.
- **How often depends on production's data.** PRODUCTION_RELEASE says "whether a party quotes:
  read at release time". Parties with no package, an extra with no price, or children with no adult
  do not quote.
- **Recommendation:**
  - Hold the release, or ship a small fix first: in the no-quote branch of both models, show the
    BEO's own deposit when it is above 0 ("฿2,500 paid · 2 Dec · recorded in the BEO"). Still to pay
    stays "No quote".
  - Otherwise, read production's upcoming parties for quotes at release time. If any does not
    quote, tell the birthday team that the deposit of such a party is read in the older form or on
    the Events page.

**Fixed, 4 December 2026:** by SCRUM-1167 (on main `b5bcc1fad` to `846c027e9`), on oto-app-staging
at `846c027e9`. With no quote, the record's Deposit fact and Money row show the deposit the party
holds in a quote's words and green ("฿2,500 paid · 3 Dec · recorded in the BEO", at 1440, 820 and
390); Still to pay keeps "No quote from the POS" and its reason. Proof:
`docs/qa/proof-2026-12-04/SCRUM-1167/staging/` (p02 to p05).

## Words for the owner (item d)

Every sentence met in the OFF state that names the POS or a till, on the record, its windows, the
steps, the older form, the Events page and the two papers. PART_ROUTES 24.2 sets what the OFF state
shows, so none is judged BROKEN here.

**At Robinson Chalong (deposits OFF) none of these appears anywhere:** "Take a deposit", "Take it at
the POS", "The POS takes the deposit" or "Only a manager…". The deposit can be typed on the record,
the older form and Edit Event.

**The most likely to mislead a team with no till: W1 and W11.**

| # | Where | Exact words | Could a team with no till be misled? | Recommendation |
|---|---|---|---|---|
| W1 | The record's Money part (also at 820). Heading aside, intro | "from the POS · read-only" / "The POS holds the bill. These are its figures: nothing here is typed in or added up in the BEO." | **Yes, the most likely.** The words sit directly above the "Record a deposit paid" button and say that nothing is typed here. With no till, no POS holds a bill | OFF state: "The bill is priced from this BEO. A deposit paid in cash or by transfer is recorded below." |
| W2 | The record's Money part, the typed-deposit block | "Until the POS takes a party's deposit, a manager records a deposit paid in cash or by bank transfer here. It is the party's one deposit: the POS reads it as paid in advance." | Low. It says to record it here | Keep |
| W3 | The record's five facts and Money part; the steps' summary; the phone | "No quote from the POS" · "Why: see Money" · "No POS quote" · "This party has no package in the OTO App, so it cannot be settled here" | Some. "settled here" and "from the POS" read as a till. With a typed deposit the words stand in its place (B1) | Fix B1. Consider "No price yet (no package)" for no quote |
| W4 | The steps' summary | "Money · from the POS" | Low | Keep, or "Money" |
| W5 | The Event step and window, Review, the record's Event part | "On arrival at the POS" / "Printed, not sent to the POS" | Low. It says nothing is sent | "On arrival" where there is no till |
| W6 | Food & Drinks: steps, window and toast | "Extra · ฿280 each on the POS" · "Saving updates the kitchen plan the POS uses." · "Saved. The POS uses this plan now." · "Its own menu. Nothing is copied from the kids' menu. Priced at the POS." | Low. They suggest a till prices and receives the plan, but ask no action | Later wording; not a blocker |
| W7 | Programme and Notes: steps, windows, parts, Staff BEO | "Outside company · not on the POS bill" · "Not on the POS bill" · "For the team. Nothing here goes on the POS bill" | No | Keep |
| W8 | The older form (whole side sheet), older words kept until K4 | "Expected extra (add to POS on arrival)" · "How socks will be charged (not linked to POS)" · "POS" · "POS Name" · "e.g., Platinum POS" · "What the POS team should know is included or extra. The prices are the till's." · "POS Entry Checklist" · "Add line items to generate POS checklist" | Some. "add to POS on arrival" tells staff to act at a till | Production runs the older form today; leave as is or hide in OFF parks |
| W9 | The older form, Billing section | "Total · from the till" · "No quote from the till" · "From the till" · "Refresh from the till" · "Kept for the staff who use them. What the party pays is the till's, above; the deposit paid here is the party's one deposit and the till reads it." | Low to some. The deposit box is right below, typed. "the till's" with no till | OFF state: "the platform's price" |
| W10 | Events calendar preview | "Deposit: ฿2,500 · Dec 2, 2026 · app estimate" · "Still to pay: No quote from the POS" | Some. A typed deposit is called an estimate | Show a typed deposit without "app estimate" |
| W11 | Staff BEO (PDF), Party block | "Extras on the bill: … · deposit and bill on the POS, no money on this sheet" (on main `45966743f` the line still prints whenever a show is on the POS bill, `server/pdf.ts:930`) | **Yes.** It tells the team the deposit is on the POS. With no till that is untrue, and it may send a host to look for a till | OFF parks: "no money on this sheet" only |
| W12 | Events page, month totals (Robinson Chalong, December) | "Deposits Collected: POS not reachable" (with "Total Revenue ฿14,000 app estimate") | Some. It reads as an outage. The platform answered: "no quote" and "no deposit" | "No deposits recorded" where the platform answered |

Fixed since (SCRUM-1167, on oto-app-staging at `846c027e9`, proof
`docs/qa/proof-2026-12-04/SCRUM-1167/staging/`):

- **W1, 4 December 2026:** fixed by `e7f193f4a` and `61c100f29`. Where deposits are typed the Money
  part reads "price from the POS" and "The price is the POS's quote of the party's package and
  extras." / "A manager records the deposit in the BEO." ("Price from the POS" on a phone); where
  the POS takes deposits, as before (p01, p02, p04, p08).
- **W11, 4 December 2026:** fixed by `e7f193f4a`. Where deposits are typed the Staff BEO's extras
  line ends "· no money on this sheet"; where the POS takes them it prints "· deposit and bill on
  the POS, no money on this sheet", as before (p07).
- **W12, 4 December 2026:** fixed by `7265cf3d2`. A month whose parties have no figure reads "No
  quote from the POS" (as their cards do), a typed deposit counts as "฿2,500 app estimate", and
  "POS not reachable" is only for a platform not reached (p01, p06). The wording differs from the
  recommendation ("No deposits recorded") so that an unknown never reads as nothing.

## Observations (not counted as BROKEN)

- **O1, the older form's Financial Summary.** It reads "Total (Inc VAT) ฿0 … Outstanding ฿0" in green
  with "DEPOSIT HELD", even when the POS quotes ฿14,000 in its "From the till" block above.
  - It is the app's own invoice. The party has no invoice lines, only reminders kept as ฿0 "extra"
    lines.
  - Existing older-form behaviour (SCRUM-839, `beo-billing-module.tsx`). Pictures p05 and p06.
- **O2, a date left behind after clearing.** Clearing the Prepayment Amount on Edit Event leaves its
  Prepayment Date (2 Dec) on the event, and Edit Event reopens with an empty amount and that date.
  Every BEO home reads no deposit and no day. LOW.
- **O3, the steps' summary right after choosing a package (seen once, not repeated).** With the
  invented package chosen in the Event step and Next pressed, the summary read 1.5 s later still
  said "No quote … no package". The record opened a few seconds later quoted ฿14,000.
- **O4, Edit Event's Total Value.** It stays empty while the POS quotes ฿14,000, which the card
  shows. Total Value is a typed field, as designed.

## Could not test

| What | Why |
|---|---|
| The "Send to the family?" window at Robinson Chalong | No party there has an inbox chat, and linking one would reach a real family. The window was checked at Central Floresta in the BEO verification pass (A46, A48) |
| New Event's four money fields from the screen | The form has none, as before; the money fields show only when editing. The server's door was checked through the same route (c7) |
| The POS party page, a deposit taken at the POS, and a typed figure refused below what was paid at the POS or by link | This check opens no till, and the live app has none. At Robinson Chalong the floor read 0 and nothing was refused. `deposit-save.check.ts` holds the floor |
| A non-manager's view ("Only a manager can type or change the deposit.") | Only the administrator was signed in. No staff login at Robinson Chalong was used. `deposit-save.check.ts` and `beo-record-panes-ui` hold it |
| Resend and Cancel of a payment link | No link stands on an invented Chalong party, and making one would post to a chat |

## What is left on staging

- **The record switch at Robinson Chalong is ON, on purpose**, as the live app will run.
  - Its "The POS takes deposits here" is off.
  - Central Floresta's two settings are as found: both on.
  - The switch made one Activity Logbook row.
  - The park's two upcoming real birthdays now open in the record for staging users; they were not
    opened or changed.
- **"ZZ TEST PRERELEASE package" is archived** (inactive, read back 200 with `isActive: false`). The
  app's delete only archives a package, so its row stays. No other package changed.
- **The three invented parties were deleted** (204 each) and read back 404. No "ZZ TEST PRERELEASE"
  party is left. Their Activity Logbook rows stay.
- **The session was signed out**: HR app 200, launcher 200.
- **No money was taken and nothing was sent or printed.** There was no payment of any kind, no
  payment link, no till, no Close Day. The typed figures (฿2,000, ฿2,500, ฿1,500, ฿9,000/฿1,000)
  were figures on invented parties that are now deleted.

## Files

- `README.md`: this file.
- `pictures/`: ten pictures, p01 to p10, each looked at and masked.
- `driver.mjs`, `pdf-pictures.py`, `steps/`: the harness and the steps, in the order run
  (`x-needles.js` was a masking probe that returns no name).
- `receipt.json`: every read and write as the harness saw it, with every name met replaced.
