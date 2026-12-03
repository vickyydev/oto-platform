# BEO verification, part B: the POS, the money and what crosses between the HR app and the POS

3 December 2026, 11:47 to 12:56 UTC (18:47 to 19:56 park time). A test only: no code was changed,
nothing was fixed, nothing landed but these notes. Every answer below is from what this pass did and
saw on staging, never from a document, a check's name or an earlier proof.

**Answers: 43 items. WORKS 40 · BROKEN 2 · NOT BUILT 1 · could not test 4 (listed apart, not counted).**

## Staging commits

| Service | At the start (11:47 UTC) | At the end (12:55 UTC) |
|---|---|---|
| oto-api-staging (platform) | `09729957` | `a09a7d71` (deploy created 12:34:58) |
| oto-pos-staging, oto-pos-web-staging (the tills) | `2efde1a4` | `a09a7d71` (pos-web deploy created 12:33:40) |
| oto-launcher-staging | `a021fc66` | `a09a7d71` (created 12:30:18) |
| oto-app-staging (HR app) | `09729957` (its runtime answered `09729957ab4e…`) | `09729957`, unchanged |
| oto-console, oto-inbox, oto-booth | `2efde1a4`, `a021fc66`, `a021fc66` | `a09a7d71` |
| oto-radar, oto-qa-worker | `2696de69`, `ada0979f` | unchanged |

The tills, the platform and the launcher moved to `a09a7d71` (SCRUM-513, "validate a day close
before asking tills") during the pass. Every money move (11:56 to 12:08) and both BROKEN readings
(12:02, 12:25) ran on the start commits; both BROKEN readings were read again on the end commit
(step 28, 12:45 to 12:54) and are the same there. Items 39 to 43 and the clean-up ran around or after
the move.

## How

`driver.mjs` (the SCRUM-1100 part 1 and SCRUM-1132 harnesses joined; Playwright and the slip composer
loaded from the same-dish lane at main `1698c9722`) signs the staging administrator into the HR app
through the launcher, and the staging reception, branch-manager and administrator logins into the till
on its own website, each in its own browser context, every one at **"ZZ TEST SCRUM-718 path"** (a
virtual box with no devices; the session's till checked by name through the administrator's read, and
reception's by that same id). Steps in `steps/`, sent one at a time and looked at before the next;
`attempt-01/receipt.json`, `attempt-02/receipt.json`, `attempt-03/receipt.json` hold every read, every
write the pages made, the End of Day reads and the money, with every name met replaced. Slips are
previews drawn on the laptop by the platform's own composer (composer 7) from the plan the POS read;
nothing was sent to a printer. One browser at a time.

**Harness changes during the run.** (1) The first station check read reception's till name from a
route reception may not read (403) and stopped before any write; it now names the till from the
administrator's read and holds reception to that id (`steps/00-station-check.js`, then `driver.mjs`).
(2) attempt-01's step 19 waited on an Events card with no money line (Playwright's 30 s wait inside
each poll); the harness was stopped through its `/STOP` (every session signed out, nothing pressed) and
started again as attempt-02, which read attempt-01's state back (`steps/00-resume.js`); the readers
now answer a missing element at once. (3) attempt-03 only re-read the two BROKEN items on the end commit
and checked party D. The harness's name rule also masked two package words it met under a `name` key
("Bracelet Making", "Bubble show"): over-masking, kept.

**The parties** (all at Central Floresta, the park whose `beo_record_view` is ON; dated 2 December, so
no slip job prints them):

- **"ZZ TEST VERIFY party B"**: the park's "Birthday package, Central Floresta" (10 kids, 4 adults
  included, ฿16,900 on a weekday), its kids' set menu with the family's choices made on the family's
  own menu page (the link only made, never sent; the party has no chat), the allergy "ZZ TEST peanuts
  (one child)", a kids' extra Pad Thai × 3 from the POS menu, the adults' **own** menu with Pad Thai × 4
  (the same dish, another count) and Fried rice × 2, served 15:30, Coke × 6 at the bar, the package's
  paid "Bracelet Making" × 10 (฿100 each), and the programme's "ZZ TEST Magician" at 15:00, outside
  company. Later: the park's paid "Bubble show" (฿5,500) and a typed-price "ZZ TEST cupcake".
- **"ZZ TEST VERIFY party C"**: no package; Mac & cheese × 5 for the kids; the adults' food never chosen.
- **"ZZ TEST VERIFY party D"** (attempt-03): the package, +2 expected extra kids, +1 adult, socks paid
  by the guests; settle form read and closed, never confirmed; deleted.

No HR app manager login was made: the POS side of the manager (H2) used the till's staging
branch-manager login, and "nothing in the HR app types a deposit" was checked as the administrator, the
strongest role (PART_ROUTES 24.4.6 removes the door for everyone).

## The checklist

Where: **POS** = the till website at "ZZ TEST SCRUM-718 path", Central Floresta, 1440 wide; **HR** = the
HR app at Central Floresta, administrator, 1440 wide.

| # | What the user does | Where | Plan reference | Answer |
|---|---|---|---|---|
| 1 | Opens party B's page: the Party bill lists the package (฿16,900) and "Add-ons and extras" ฿4,010 (Bracelet Making × 10 ฿1,000, Pad Thai × 7 ฿1,960, Fried rice × 2 ฿480, Coke × 6 ฿570), total ฿20,910 | POS, reception | B33, B04, SCRUM-949 | WORKS |
| 2 | The same dish on both lists is charged for each list's own count: Pad Thai 3 (kids) + 4 (adults) = × 7 in one charge; the adults' preorder ฿1,600 = 4 × ฿280 + 2 × ฿240 | POS, reception; HR billing read | SCRUM-1132, PART_ROUTES 25.4, 25.6.2 | WORKS |
| 3 | Reads the Kitchen plan card: every kids' line "kids only", "Pad Thai · kids only × 3", "Pad Thai · adults × 4", "Fried rice · adults × 2", Kids' food 14:45, Adults' food 15:30 | POS, reception | 25.4, 22.5, B17 | WORKS |
| 4 | Reads the kids' set menu the family chose in the BEO ("Pizza · Margherita · kids only" …), nothing to tick at the till | POS, reception | M3b | WORKS |
| 5 | Reads the programme in Event info: "15:00 · ZZ TEST Magician · Outside company" | POS, reception | B23, PART_ROUTES 24.1 | WORKS |
| 6 | Looks for the party's allergy on the Kitchen plan card and the kitchen slip: not there | POS, reception; slip preview | D9 and Q13 wait on the operations lead (story L, parked: BUILD_PLAN 3.6 and row L; DESIGN 5 "the slips carry no allergies"); no plan line puts it on the POS page | NOT BUILT |
| 7 | Party C: "Adults' food not chosen yet: ask the birthday manager" on the Kitchen plan card and under the kitchen slip's details | POS, reception; slip preview | B17, 22.5 | WORKS |
| 8 | Opens Edit party: no Activities box | POS, reception | B23, 24 (H3) | WORKS |
| 9 | Edit party: Base price, Deposit paid and Deposit date read-only, "A manager changes the base price and the deposit. Take a deposit on the party page." | POS, reception | P17, D34, BUILD_PLAN 3.3 | WORKS |
| 10 | Slip previews from the plan the POS read: "3× Pad Thai · kids only" and "4× Pad Thai · adults only" on two lines, "2× Fried rice · adults only", READY BY 14:25, slip time 11:00; bar "6× Coke", READY BY 14:30; nothing printed | laptop preview | 25.4, M3c, R-13 | WORKS |
| 11 | Takes a deposit: Take a deposit, ฿2,000, Cash, Deposit received; the page shows "Deposit paid −฿2000, Outstanding ฿18910, Take balance ฿18910" at once, no reload | POS, reception | P17, R-20, H1 (BUILD_PLAN 3.2) | WORKS |
| 12 | The same deposit request sent again exactly (same body, key, action id): answered from the first (`x-oto-replay: true`, the same deposit id), one deposit of ฿2,000; End of Day moved ฿0 on the replay | POS, reception session | H1 | WORKS |
| 13 | Opens the record: Deposit "฿2,000 paid · 3 Dec · at the POS", Still to pay ฿18,910, equal to the POS's ฿2,000 and ฿18,910 | HR record, Money | B28, P22, H1 | WORKS |
| 14 | Opens the older BEO form: Party Details "Cash or bank deposit? Take it at the POS with “Take a deposit”…", Billing "Deposit Paid: ฿2,000 · 3 Dec 2026", read-only; closed with Escape, nothing written | HR older form | PART_ROUTES 24.2 | WORKS |
| 15 | Events page after the deposit: party B's card ฿20,910 (the POS total), Deposits Collected ฿9,501 → ฿11,501, Confirmed Events 5 → 6 | HR Events, list and calendar | H5, 24.3 | WORKS |
| 16 | End of Day (read only): Party prepayments ฿0 → ฿2,000; the cash line unchanged (฿1,140) | POS End of Day, administrator | BUILD_PLAN 3.2 ("counted once, on its day, on the party prepayments line") | WORKS (see the concern below) |
| 17 | Looks for any place in the HR app to type a deposit: the record's Money part has none (the words name “Take a deposit”), the older form's Party Details and Billing are read-only (its only deposit box is the payment-link amount, disabled), Edit Event's Payment Details read-only with "A party's price and deposit are the POS's…" | HR record, older form, Events Edit Event | 24.2, P22, R-20, P17 | WORKS |
| 18 | The manager opens Edit party: Base price, Deposit paid, Deposit date open | POS, branch manager | H2, D34 | WORKS |
| 19 | The manager types a deposit of ฿1,000 (below the ฿2,000 paid) and saves: "Party not saved: ฿2,000 was paid at the POS, so the deposit cannot be lower than that. Nothing was changed." (409 PARTY_DEPOSIT_BELOW_PAID); the page and the HR app unchanged | POS, branch manager | H2 | WORKS |
| 20 | The manager changes the deposit date to 1 Dec: written back (`synced`), the HR app's prepayment date 2026-12-01, the record "paid 1 Dec · at the POS"; the same request again answered from the first, nothing written twice | POS, branch manager; HR | H2, BUILD_PLAN 3.3 | WORKS |
| 21 | Changes the food in the HR app after the deposit (adults' Pad Thai 4 → 5, Hotdog × 2 added): the POS card (× 5, "Hotdog · kids only × 2"), the slip preview and the bill (฿21,610, +฿700) follow; the record's Still to pay ฿19,610 = the POS | HR Food & Drinks window; POS, reception | BUILD_PLAN row C check, 25.4 | WORKS |
| 22 | Settles party B in cash (socks handed out 0: the staging shelf is empty): "Confirm · ฿19,610 to pay", "Recorded payments: Party deposit ฿2000.00", Cash, Confirm Payment Received: "Settled, receipt Z718-000011"; the sale: package, 10 children and 4 adults, each extra at its POS price, party deposit ฿2,000 + cash ฿19,610 | POS, reception; History | H1, B33 | WORKS |
| 23 | The record's "See the POS breakdown": "Settled at the POS · receipt Z718-000011 · ZZ TEST SCRUM-718 path", every line, "On the POS bill ฿21,610", "Deposit paid in advance · deposit −฿2,000", "Cash −฿19,610", Still to pay ฿0 / "Paid" | HR record, Money | B28, H1 | WORKS |
| 24 | End of Day after the settlement: cash ฿1,140 → ฿20,750 (+฿19,610), Party prepayments ฿2,000 unchanged | POS End of Day | BUILD_PLAN 3.2 and the risk row "counted twice" | WORKS |
| 25 | Events page after the settlement: party B's card ฿21,610 | HR Events | 24.3 | WORKS |
| 26 | Reads the settled party's page: Party bill "Party settled · Receipt Z718-000011 · Total ฿0 · Deposit paid −฿0 · Outstanding ฿0", while the record says "Deposit ฿2,000 paid" and the POS breakdown ฿21,610 | POS, reception, beside HR record | BUILD_PLAN row B check ("the two money cells equal the POS party page's figures"), B28 | **BROKEN** `attempt-02/x2-settled-pos-deposit-zero-beside-record.png` |
| 27 | Adds Ice cream × 2 to the settled party and saves: the window asks "Save the BEO and bill newly added priced items to this same party if its main receipt is already paid? …"; Cancel: nothing sent, nothing billed | HR Food & Drinks window | SCRUM-1001, BUILD_PLAN row C check | WORKS |
| 28 | Lowers the paid adults' Pad Thai from 5 to 3: the count goes back to 5, "Already billed and paid: this item cannot be reduced or removed. Pad Thai: 5 billed and paid at the POS."; nothing sent | HR Food & Drinks window | SCRUM-1002, BUILD_PLAN row C check | WORKS |
| 29 | The manager refunds the settlement the same day, whole (History, the sale, Refund, Whole sale, reason Other): "Refund recorded · Z718-R-000002 · −฿19610", "Cash — hand it back in cash", "Deposit stays with the party: THB 2000" | POS History, branch manager | the owner's ruling of 3 Dec (a deposit is not handed back), BUILD_PLAN 3.2 refund path | WORKS |
| 30 | After the refund: the POS page (Total ฿21,610, Deposit paid −฿2,000, Outstanding ฿19,610, Settle party offered again), the record (฿2,000 · at the POS, ฿19,610), the Events card ฿21,610 and Deposits Collected unchanged, End of Day cash −฿19,610 and Party prepayments ฿2,000 kept: all agree | POS, HR, End of Day | B28, H1, 24.3 | WORKS |
| 31 | Party C's record: both cells "No quote from the POS · Why: see Money", the Money part's note "This party has no package in the OTO App, so it cannot be settled here"; no ฿ figure, no "paid" | HR record, Money | B28, SCRUM-1116, DESIGN 2.6 | WORKS |
| 32 | Party C's POS page: Party bill "Base package ฿0 · Total ฿0 · Deposit paid −฿0 · Outstanding ฿0" in green and a "Fully paid" button; no reason. On the end commit, the park's own upcoming parties with no package: of 6, 4 showed their bill, 3 of them "Outstanding ฿0" with "Fully paid" and 1 a "Take balance ฿n"; all 6 records say No quote | POS, reception | B28 ("never ฿0 for an unknown"), BUILD_PLAN row B check | **BROKEN** `attempt-02/x1-party-c-pos-fully-paid-beside-record.png` |
| 33 | Party C's Events card: no money line (neither a POS figure nor an app estimate) | HR Events | 24.3 ("with neither, nothing") | WORKS |
| 34 | The park's paid "Bubble show" (฿5,500) put on party B: charged on the POS bill (Add-ons and extras ฿10,210, total ฿27,110) and shown in the record's Programme as a row "On the POS bill ฿5,500" with no time; the hand-added outside show reads "Not on the POS bill · Outside company" | HR selection route, record Programme; POS, reception | M3d, D26 B, PART_ROUTES 13.2 | WORKS |
| 35 | Adds a dish not on the POS menu with its price ("Not on the menu? Add it with its price": ZZ TEST cupcake, ฿50, × 10): the POS charges ฿500 at that price, the card says "not on the till menu" | HR Food & Drinks window; POS, reception | P14, R-02, D10 | WORKS |
| 36 | The record's Food & Drinks part: "Adults' preorder · 2 dishes, 7 portions · ฿1,880 (POS prices)", the POS's figure (188,000 satang) | HR record, Food & Drinks | E4, D7, 22.5 | WORKS |
| 37 | Party D with +2 expected kids, +1 adult and socks paid by the guests: the POS charges the package only (฿16,900) | HR Event part; POS, reception | B07, B08, R-17 | WORKS |
| 38 | Party D's Settle party form with 12 children: "Confirm · ฿19,500 to pay" = ฿16,900 + 2 × ฿1,300 (the package's own extra child price); closed, never confirmed | POS, reception | M3a, R-22, B33 | WORKS |
| 39 | The park's own upcoming parties (today or later, not archived; Central Floresta 6, Robinson Chalong 2): the record's Money read equals the Events page's batch read for 8 of 8 (all "no quote": none has a package) | HR routes, read only, counts only | SCRUM-1129, 24.3 | WORKS |
| 40 | The Events page's route for Central Floresta's calendar window (15 parties): 0.38 s, 0.52 s, 0.42 s | HR route, read only | SCRUM-1129 (under 3 s) | WORKS |
| 41 | Opens party B (a priced party) afresh five times on each page, timing until the figures show: the POS party page 5.4, 4.6, 5.2, 4.9, 4.8 s; the record's Money cells 2.7, 4.4, 3.2, 2.9, 3.0 s | POS, reception; HR record | SCRUM-1130 (the known slow spot, open) | WORKS (seconds as measured) |
| 42 | The till's lock screen, Forgot password?, an invented number with no account (+1 202 555 0170): 404 AUTH_NO_ACCOUNT, "We can't find an account for this number. Check the number, or ask your manager to add you.", still on the phone step, no code box, no "Code sent" | POS lock screen, no sign-in, 1280 | SCRUM-1061 | WORKS |
| 43 | Story K's one-time move, dry run on staging (job `job-dc8lsffavr4c73c4ehf0`): looked 75, archived 62, partiesWithLine 0, partiesWithOldKeys 0, questionsLeft 1, **partiesMoved 0** | one-off job, read only | K_RUNBOOK section 2, SCRUM-1103 | WORKS |

Key WORKS pictures (`attempt-02/`): `k01-pos-party-b-and-slips.png` (items 1 to 5, 10),
`k02-deposit-pos-beside-record.png` (11, 13), `k03-edit-party-reception-read-only.png` (8, 9),
`k04-edit-party-manager-below-paid-refused.png` (18, 19), `k05-end-of-day.png` (16, 24),
`k06-settlement-receipt-and-refund.png` (22, 29), `k07-older-form-billing-read-only.png` (14),
`k08-after-settlement-bill-question.png` (27), `k09-lock-screen-reset-refused.png` (42).

## BROKEN, in detail

**26. A settled party's POS page says Total ฿0 and Deposit paid −฿0.**
- Steps: take a deposit at the POS on a party with a package (party B: ฿2,000 cash), settle the rest
  (Z718-000011, ฿19,610 cash), open the party's page on the POS again.
- Expected (BUILD_PLAN row B: "the two money cells equal the POS party page's figures"; B28): the page
  reads the party's money as the record does: the bill ฿21,610 and the deposit ฿2,000 paid.
- Seen: the Party bill reads "Party settled · Receipt Z718-000011 · Total ฿0 · Deposit paid −฿0 ·
  Outstanding ฿0" and "Fully paid", while the record reads "Deposit ฿2,000 paid · 1 Dec · at the POS",
  "Still to pay · Paid" and its POS breakdown "On the POS bill ฿21,610 · Deposit paid in advance −฿2,000 ·
  Cash −฿19,610". Outstanding agrees (฿0); the total and the deposit do not. Seen again on the end
  commit on the earlier invented party "ZZ TEST SCRUM-1100 deposit" (settled 2 Dec with ฿3,000 at the
  POS): POS "Total ฿0 · Deposit paid −฿0", record "Deposit ฿3,000 paid · at the POS".
- Picture: `attempt-02/x2-settled-pos-deposit-zero-beside-record.png`.

**32. A party the POS cannot price reads "Outstanding ฿0" and "Fully paid" on the POS page.**
- Steps: make a birthday with no package (party C), give it food, open its page on the POS.
- Expected (B28, DESIGN 2.6: "No quote from the POS" with its reason, never ฿0 for an unknown; BUILD_PLAN
  row B: the record's cells equal the POS party page's figures): the POS page says it cannot price the
  party and why, as the record does.
- Seen: "Base package ฿0 · Total ฿0 · Deposit paid −฿0 · Outstanding ฿0" in green, the balance button
  disabled as "Fully paid", no reason anywhere on the page; "Take a deposit" offered. The record says "No
  quote from the POS · This party has no package in the OTO App, so it cannot be settled here". On the
  end commit, of the park's own 6 upcoming parties at Central Floresta (none has a package): 4 showed
  their bill within 120 s, 3 of them "Outstanding ฿0" with "Fully paid" and 1 an amount with "Take
  balance ฿n"; the 2 others showed no bill rows within 120 s. All 6 records: "No quote from the POS".
  No picture of a park's own party was taken.
- Picture: `attempt-02/x1-party-c-pos-fully-paid-beside-record.png`.

## Could not test (not counted)

1. **A deposit by bank transfer** ("Take a deposit", the park's bank-transfer tender): the pass takes cash only.
2. **A deposit paid by payment link** reaching the record, End of Day and the settlement: it takes real
   money through the live gateway and posts in a family's chat.
3. **"Ask for the deposit by link" and its "Send to the family?" window** from the record's Money part:
   the invented parties have no chat, so the button is inert ("nowhere to post"); a party with a chat is
   a real family's. (SCRUM-1116's windows are part A's.)
4. **The slips printing at their slip time**: a party dated today prints at the park's real printers;
   only previews were drawn (item 10).

## Concerns seen on the way (not items)

- **The drawer and a cash deposit.** A deposit taken in cash goes into the cash drawer, but End of Day's
  "Cash count · whole branch drawer · Expected cash" excludes it (฿1,140 with the ฿2,000 deposit in the
  drawer); it is counted on its own "Party prepayments" line with its own count box. This is what
  BUILD_PLAN 3.2 says ("on the party prepayments line"), so item 16 is WORKS; but a manager counting the
  whole drawer will be ฿2,000 over unless the prepayment's cash is counted apart. The task text expected
  "cash up by it". For the owner.
- **The record's Deposit cell for a moment.** Once, about 15 s after the settlement, the record's Deposit
  cell read "฿2,000 paid · 1 Dec · recorded in the BEO" while its Money part read "Paid 1 Dec at the POS";
  three fresh opens a minute later, and the picture taken seconds later, all read "at the POS". The cell
  falls back to "recorded in the BEO" while its second read (the deposit read) has not answered. Not
  reproduced; not counted.
- **Two of the park's upcoming parties showed no bill rows on the POS page within 120 s** (both passes);
  not pictured (park data).
- **"Run of show"** on the POS's Edit party (and an empty "Run of show" card on a party page) is the
  prototype's own field: a change there is not saved ("not saved from the till"). Not a plan item.
- After a settlement at a till with no devices the POS says "The receipt, a band for every child and
  adult are printing."; nothing printed (the box has no devices).

## Money recorded on staging (all CASH, all at "ZZ TEST SCRUM-718 path", Central Floresta, business day 3 Dec)

| UTC | Party | What | Amount | By |
|---|---|---|---|---|
| 11:56 | ZZ TEST VERIFY party B | Take a deposit (the same request sent twice, recorded once) | ฿2,000 | reception |
| 12:02 | ZZ TEST VERIFY party B | Settlement Z718-000011, the rest (sale ฿21,610 = deposit ฿2,000 + cash ฿19,610) | ฿19,610 | reception |
| 12:08 | ZZ TEST VERIFY party B | Same-day whole refund Z718-R-000002, cash handed back; the deposit stays with the party | −฿19,610 | branch manager |

Net ฿2,000 recorded, on End of Day's Party prepayments line (cash net ฿0). End of Day of 3 Dec at
Central Floresta was read only and **never closed**. No card, QR or payment link; no message sent; nothing
printed; no party, employee, branch or device of the park's changed.

## What is left on staging

- **"ZZ TEST VERIFY party B" (2 Dec) archived, not deleted**: it holds a POS sale (Z718-000011, refunded
  Z718-R-000002) and the ฿2,000 cash deposit that stays with the party. On it: the package, the family's
  menu link (made, never sent) and their choices, Bracelet Making × 10, the Bubble show selection, the
  ZZ TEST Magician activity, the food lines (with ZZ TEST cupcake) and the manager's deposit date (1 Dec).
- "ZZ TEST VERIFY party C" and "ZZ TEST VERIFY party D" deleted (204, read back 404).
- End of Day 3 Dec, Central Floresta: +฿2,000 party prepayments from this pass, not closed.
- The record switch as found (on at Central Floresta, off at Robinson Chalong). No HR app login made.
- Every session signed out at the end of each attempt (`signout` in each receipt). The story K dry run
  is read only. The park's own figures read for items 32, 39 and 41 were kept only in the scratch folder
  and deleted after the comparison.
