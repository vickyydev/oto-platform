# The BEO redesign verified on staging, item by item

3 December 2026. Three passes on staging, each one a test only: no code was changed, nothing was
fixed, and only these notes landed. Production was not touched.

- **A**: the HR app as the sales team and a manager use it. 11:47 to 12:27 UTC.
  Notes in `A-sales-and-manager/`.
- **B**: the POS, the money, and what passes between the HR app and the POS. 11:47 to 12:56 UTC.
  Notes in `B-pos-money/`.
- **C**: the independent re-test (this file). 12:59 to 13:25 UTC. Notes in `C-retest/`.

C trusted neither A nor B. It did these things on its own invented parties:

- every step behind a BROKEN answer;
- 32 of the WORKS answers: first the twelve where a wrong answer would cost the most, then the
  others met on the way;
- the five most important checklist items that neither A nor B covered, plus A's set-menu
  observation O1.

Every answer here comes from what one of the three passes saw on staging. None comes from a
document, the name of a check, or an earlier proof.

## The result

| | A | B | C's own items | All |
|---|---|---|---|---|
| WORKS | 74 | 40 | 4 | **118** |
| BROKEN, confirmed by C | 2 (43, 44) | 2 (26, 32) | 2 (C-U3, C-O1) | **6 items, 5 faults** |
| BROKEN, not a fault | 0 | 0 | 0 | 0 |
| BROKEN, could not repeat | 0 | 0 | 0 | 0 |
| NOT BUILT | 5 | 1 | 0 | **6** |
| Could not test (listed apart, not counted) | 5 | 4 | | **9** |

Notes on the table:

- **A's item 44 changed from WORKS to BROKEN.** C found that the Kitchen sheet leaves out the set
  menu's always-included dishes when staff make the choices in the record's window. A made its
  choices that way (A's item 25), so A's own Kitchen sheet had the same gap.
- **Two items count as one fault.** A's 44 and C-U3 are the same fault, F1.
- **The WORKS answers C re-did all stand.** None of the 32 fell. They are marked "C: stands"
  in the table.

### The confirmed faults, most serious first

| # | Fault | Where it comes from (read only) | How serious for the release |
|---|---|---|---|
| **F1** | **The Kitchen sheet and the Staff BEO leave out the set menu's always-included dishes.** This happens when staff make the set-menu choices in the record's Food & Drinks window, and also while no choice is made yet. On the park's birthday set menu, the dishes left out are French fries, Veggie sticks and Fruit skewers. The record's Food & Drinks part leaves them out too. The POS kitchen slip still lists them, with no count. The plan prints them: DESIGN.md 5.2 ("French Fries × 3", "Vegetable Sticks × 2", "Fruit Skewers × 2"), and the Print-KitchenSheet and Print-Staff boards. The family's link and AI Fill store these dishes; the window does not. (A44, C-U3) | `apps/oto-app/client/src/components/beo/record/windows/foodWindowModel.ts:305-308`: `choiceLineOf` writes only the chosen option, although its comment says it writes "as the family's link writes it". It is used at `FoodWindow.tsx:555`. The family's link and AI Fill write every `always_included` item (`apps/oto-app/server/lib/setMenuResolve.ts:29-46`). Both papers print only the stored lines (`apps/oto-app/server/lib/beoKitchenLines.ts`, `beoKitchenBlockOf`; `openChoicesOf` at 437-446 lists the choice groups only). | **Blocks the release.** The paper made for the kitchen ("what to prepare and how many", P5) is missing dishes, which means wrong food for the kitchen. Staff choosing in the window is new with the redesign (story C2). The kitchen slip still lists the dishes, but with no count. |
| **F2** | **A set menu changed after a choice keeps the old set's choice.** On party 2, staff chose "Birthday set menu, Central Floresta" and its Pizza (Margherita), then changed the set menu to "Set Central". The old "Margherita (Pizza) × 1" stays in the kids' list, beside the new set's open choices. The Kitchen sheet prints it, and so does the POS slip ("1 × Margherita · (Pizza) · not on the till menu"). The plan does not say what a set-menu change does to choices already made. (A's O1, C-O1) | `foodWindowModel.ts:446`: a change of set menu sends only `setMenu {enabled, templateId}`, so the old set's lines stay. The older editor does the same (`beo-event-editor.tsx:3188`, `onValueChange={setSetMenuTemplateId}`). | **Blocks by the brief's own measure** (wrong food for the kitchen), but it is **outside the plan's letter and already in the older editor**. It needs a set-menu change after a choice was made. "Reset the family's choices" sits beside the control. The owner decides. |
| **F3** | **A party the POS cannot price reads "Fully paid" on the POS party page.** Party 2 has no package and no money taken. Its POS page reads "Base package ฿0 · Total ฿0 · Deposit paid −฿0 · Outstanding ฿0" in green, with a disabled "Fully paid" button and no reason given. "Take a deposit" shows but is disabled. The record reads "No quote from the POS · This party has no package in the OTO App, so it cannot be settled here". B saw the same on 3 of the park's 6 upcoming Central Floresta parties. (B32) | `apps/pos/src/lib/partySettlementBill.ts:232`: the platform's plan status `no_package` gives no plan, so the quote is `NO_PLANNED_QUOTE`. `partyBillUnpriced` (159-164) answers null for that state, so `partyBillShown` (115) falls back to the tab's ฿0 bill. `apps/pos/src/components/parties/PartyDetail.tsx:640-643` shows it green, and 1099-1103 labels the button "Fully paid". The status `no_package` reaches the till (`apps/api/src/services/party-plan.ts:384`) but is never shown. | **Fix before the release.** Reception would act on the wrong word "Fully paid" for a party that owes. The fault is already on the tills (SCRUM-936, 12 Nov), not made by the redesign; the record itself is right (B28). |
| **F4** | **A settled party's POS page reads Total ฿0 and Deposit paid −฿0.** Party 1 took a ฿500 cash deposit, then was settled in cash (Z718-000012, ฿20,410). Its POS page then read "Party settled · Receipt Z718-000012 · Total ฿0 · Deposit paid −฿0 · Outstanding ฿0". The record read "Deposit ฿500 paid · at the POS · Still to pay Paid", and its POS breakdown showed ฿20,410, the deposit −฿500 and cash −฿19,910. BUILD_PLAN row B says "the two money cells equal the POS party page's figures". (B26) | `partySettlementBill.ts:104-115`: once a settlement is settled, the page reads the tab's own bill, which has been zeroed since SCRUM-804 because the sale carries the package and the deposit (the comment at 22-27). `PartyDetail.tsx:593-594` adds the receipt line and 629-634 prints the zeros. | **Fix before the release.** "Deposit paid −฿0" where ฿500 was paid is a wrong figure a person could act on, for example by asking the family for the deposit again. The fault is already on the tills (SCRUM-916), not made by the redesign; the receipt line and the record are right. |
| **F5** | **The Staff BEO prints the reminders under "Extras on the bill".** Party 1's two reminders, typed under "Reminders (not billed)" ("For the team. Nothing here goes on the POS bill"), print as "Extras on the bill: ZZ TEST give the family the goodie bags at the end (invented) · ZZ TEST ask for a review card (invented) · deposit and bill on the POS…". They are missing from the Notes block, which shows "Special Requests" only. The POS does not charge them: party 1's bill, its settlement and its breakdown have no such line (C-U4). (A43) | `apps/oto-app/server/beo-part-routes.ts:529-537` stores each reminder as an old POS line item of type `"extra"`, price 0. `apps/oto-app/server/pdf.ts:906-913` prints every `"extra"` item under "Extras on the bill:". This is already a known finding: PART_ROUTES 16.15 (LOW, "story F or L"), and `apps/api/test/s1095-beo-windows-review.test.ts:362` (`it.fails`). | **Fix before the release.** The label is wrong on the staff paper, and reception could add a reminder ("goodie bags") to the family's bill. No money moves by itself. |

Fixed since:

- **F1, 4 December 2026:** fixed by SCRUM-1138 (`a223d001b`, `f0b9389f8`; on main `a223d001b` to
  `45966743f`), on oto-app-staging at `45966743f`. Both papers and the record list the set's
  always-included dishes once each before any choice and with choices made in the window. Proof:
  `docs/qa/proof-2026-12-04/SCRUM-1138/staging/` (p02, p05).
- **F2, 4 December 2026:** fixed by SCRUM-1138 (`ed11a915d`, `c65f6558a`), on oto-app-staging at
  `45966743f`. A Save that changes or switches off the set menu takes the old set's choices out, and
  the window says so first. Proof: `docs/qa/proof-2026-12-04/SCRUM-1138/staging/` (p07, p08).
- **F5, 4 December 2026:** fixed by SCRUM-1138 (`d11222ac5`, `8370fa0e8`), on oto-app-staging at
  `45966743f`. Reminders print under "Reminders (not billed)", never "Extras on the bill"; the POS's
  plan and bill are unchanged. Proof: `docs/qa/proof-2026-12-04/SCRUM-1138/staging/` (p10).
- **F3 (B32), 4 December 2026:** fixed by SCRUM-1139 (on main `c07f8321e` to `ceafa46b6`), on
  oto-pos-staging and oto-pos-web-staging at `ceafa46b6`. A party with no package reads "No price
  yet", a grey dash and the record's own reason, and its button "Cannot be settled yet"; never
  "Fully paid", ฿0 owed or green, on the counter and the phone. Proof:
  `docs/qa/proof-2026-12-04/SCRUM-1139/staging/` (p01, p02, p06).
- **F4 (B26), 4 December 2026:** fixed by SCRUM-1139 (on main `c07f8321e` to `ceafa46b6`), on
  oto-pos-staging and oto-pos-web-staging at `ceafa46b6`. A settled party's page shows its receipt,
  total, deposit paid in advance and each tender from the sale, equal to the record's POS breakdown
  (Z718-000009: ฿17,600, −฿3,000, cash −฿14,600); a refunded one names the refund and the deposit
  kept. Proof: `docs/qa/proof-2026-12-04/SCRUM-1139/staging/` (p03, p04, p06).

### Not a fault, or not repeated

- **A's O2, the socks wording.** Not a fault. A records that the print keeps the operations
  lead's words on purpose (PART_ROUTES 15.8, decision 1).
- **A's O3, the Day-of view.** It marks "NOW" on a future party, and mixes "17:15" with
  "2:30 PM". Not re-tested by C; it is cosmetic and can follow.
- **B's concern 1, the cash drawer.** A cash deposit is left out of End of Day's whole-drawer
  "Expected cash". This matches BUILD_PLAN 3.2: the deposit sits on its own "Party prepayments"
  line. C saw the same: +฿500 on prepayments, cash unchanged. A question for the owner, not a
  fault.
- **B's concern 2, the Deposit cell.** Could not repeat. C read the record's Deposit cell after
  the deposit, after settling and after the refund, and each time it read "at the POS".
- **B's concern 3, slow POS pages.** C's POS figures showed in 7.1 s (party 1, first open) and
  13.3 s (party 2, no quote).
- **B's concern 4, "Run of show".** Not re-tested.
- **B's concern 5, the "printing" message.** Not seen. C's harness blocks and logs every print
  request, and none was attempted.
- **B's item 32, a correction to its wording.** "Take a deposit" is visible but disabled on the
  party the POS cannot price, so it is not offered.

## The combined table

Each item has one final answer. "C: stands" means C did it again and saw the same result.

### A: the HR app as the sales team and a manager use it (A's notes: `A-sales-and-manager/README.md`, pictures w01 to w10 and b01)

| # | What the user does | Plan reference | Final answer |
|---|---|---|---|
| 1 | Set-up request for an invented number is refused in words, stays on the phone step (launcher) | SCRUM-1061 | WORKS |
| 2 | Reset request for the same number, same result | SCRUM-1061 | WORKS |
| 3 | Set-up and reset on the till's lock screen, same words | SCRUM-1061 | WORKS |
| 4 | Launcher sign-in; the OTO App tile opens the app signed in | task step 1 | WORKS |
| 5 | New Event asks the start time, no preset counts, no deposit box | P19, P17, D37, 23.2 | WORKS |
| 6 | Create with no start time: "A party needs a start time" | 23.2 | WORKS |
| 7 | Create opens the new party's steps on Event | 23.1–23.3 | WORKS |
| 8 | Event step fields; Next saves Event only | B03–B08, R-04 | WORKS |
| 9 | Allergy and kitchen notes; the summary's Allergy turns red | B40, D8 | WORKS (C: stands. Party 1's typed allergy is red, shown once in the summary; party 2 with none reads amber "Not recorded · Ask the family", never green) |
| 10 | Kids' set menu from the package, its time, a dish from the POS menu | B11, M3b | WORKS |
| 11 | Leaves half way, comes back: resumes at the first step not done | 23.3 | WORKS |
| 12 | Reload with unsaved typing: "Restore your unsaved changes" | P20, 4.4 | WORKS |
| 13 | Adults' Own menu starts empty | P11, B17, D6 | WORKS |
| 14 | Bar time with a drink; own cake; no cake price box | B19, B38, D12 | WORKS |
| 15 | Setup fields; "Setup ready" becomes a programme row | B10, R-23 | WORKS |
| 16 | Outside company's show: "not on the POS bill" | P13, B22, D28 | WORKS |
| 17 | "Birthday cake" at the cake's minute offered as words on "Cake moment" | B35, P12, D23 | WORKS |
| 18 | Notes step: three boxes, each saying who reads it | B26, P18 | WORKS |
| 19 | Review: Change with "Back to Review"; Finish opens the record | 23.3 | WORKS |
| 20 | Record header: green "Upcoming", saved time, Print and More, no Save | 4.2, 18.2 | WORKS |
| 21 | The five facts and their tones; Still to pay from the POS | B28, D31, SCRUM-1116 | WORKS (C: stands for the allergy tones and for money equal on both sides: party 1, ฿20,410 before money and ฿19,910 after the deposit, on the record and the POS alike) |
| 22 | Part list markers | B01, 18.2 | WORKS |
| 23 | Every part reads as planned | B04–B10 and others | WORKS |
| 24 | Event window: start moved asks "Move the whole plan by +60 min?" | D25, 16.4 | WORKS |
| 25 | Food window: a count raised, the set menu's choices made; one Save | B11, 16.7 | WORKS (the choices made here are what F1 is about: see item 44) |
| 26 | Settled party: adding a priced dish asks the bill question first; Cancel sends nothing | 4.4, 16.7 | WORKS (C: stands. On settled party 1, Ice cream × 2 asked "Save the BEO and bill newly added priced items…"; Cancel sent no PUT and the kitchen plan stayed as it was) |
| 27 | A dish not on the POS menu with a typed price is charged at the POS | P14, D10 | WORKS (C: stands. ZZ TEST cupcake ฿50 × 10 was charged ฿500 on the bill and on sale Z718-000012) |
| 28 | A dish's own time and note print under "At 16:15" | B15, B18 | WORKS |
| 29 | "No food for this party" | R-15 | WORKS |
| 30 | A set with kitchen names prints names and portions; the park's set prints its group labels | B12, B16, P1–P4, D13, D14, R6 | WORKS (for the labels it checked; the missing always-included dishes are F1) |
| 31 | An older typed "Drinks" row marked "Looks like a repeat"; Keep both / Remove this one | R-26, D24, 18.4 | WORKS |
| 32 | Same-moment offer in the Programme window | B35, P12 | WORKS |
| 33 | A note holding an amount shows the "waiting for the owner" box | B27, R-10 | WORKS |
| 34 | Two sessions on Notes: the second Save refused "Changed by …" | P20, A3 | WORKS |
| 35 | Steps' More offers "Open as a record" | 4.7 | WORKS |
| 36 | Rename | 16.11 | WORKS |
| 37 | Change park, then Cancel; nothing sent | 16.11, B45 | WORKS |
| 38 | Archive; "Show archived events" lists it again | 16.11 | WORKS |
| 39 | AI Fill (chat C01): times in their fields, "Magician" outside company, allergy | P7, P23, B41, B43, SCRUM-1127, SCRUM-1131 | WORKS |
| 40 | AI Fill (Russian chat C08): "Фокусник" with a capital | SCRUM-1131 | WORKS |
| 41 | Staff BEO: layout, allergy band, programme, no prices, column order | B13, B21, B29, B30, B34–B38, B40, B47 | WORKS (for what it checked; its Kitchen block also lacks the always-included dishes, F1) |
| 42 | The same dish in both sections: two lines everywhere, the POS charges all | SCRUM-1132 | WORKS (C: stands. Pad Thai × 3 for the kids and × 4 for the adults showed as two lines on the Staff BEO, the Kitchen sheet, the POS card and the slip preview; the bill charged Pad Thai × 7 = ฿1,960) |
| 43 | Reminders printed as "Extras on the bill" | D5, B26, 16.15 | **BROKEN, confirmed by C (F5)**, picture `C-retest/attempt-01/c01-…` |
| 44 | Kitchen sheet as planned | P5, V3, 15.7, DESIGN 5.2 | **BROKEN (changed by C, F1)**: with choices made in the window, the set's always-included dishes are missing. Picture `C-retest/attempt-01/c04-…` |
| 45 | The POS breakdown prices the BEO's package, guests, dishes and drinks | B33, P15, H4 | WORKS |
| 46 | "Ask for the deposit by link" opens "Send to the family?"; Cancel | SCRUM-1116 | WORKS (C: stands. On the 28 Nov invented party, ฿1,000: the window showed To, the amount and the message. The click tried no write at all, logged even while blocked. State and part versions were unchanged. Picture `w01-…`) |
| 47 | Menu link for another set menu asks "Send a new menu link?" first | 16.10 | WORKS |
| 48 | Menu link that stands opens the send window; Cancel | SCRUM-1116 | WORKS |
| 49 | The three copy buttons copy, under "Nothing is sent" | SCRUM-1116, B44 | WORKS |
| 50 | An expired link names the record's own button | SCRUM-1127, SCRUM-1129 | WORKS |
| 51 | "Save first?" before the menu link with changes in the window | C4, 16.10, P20 | WORKS |
| 52 | Nothing left the page while the windows were open | SCRUM-1116 | WORKS (C: stands, with 0 writes tried during its own pass) |
| 53 | Day-of view shows the same rows as the record | D5, 21.1, R-07 | WORKS |
| 54 | Day-of Add Step stores once | P12, SCRUM-1092 | WORKS |
| 55 | A Day-of tick stores once | 21.1 | WORKS |
| 56 | Party Details' BEO section, the same rows, read only | B7, 21.2 | WORKS |
| 57 | The calendar preview shows the same rows plus the POS deposit and still to pay | B42, H5 | WORKS |
| 58 | Record at 1024 | 4.9, 16.13 | WORKS |
| 59 | Record at 820 | 16.13 | WORKS |
| 60 | Record at 390 | D3, 14.8 | WORKS |
| 61 | Events page totals show in seconds | SCRUM-1129 | WORKS |
| 62 | Totals marked "app estimate" where the POS cannot price | H5, R5 | WORKS |
| 63 | A party's card shows the same POS figure as the record | H5 | WORKS (C: stands. Party 1's card read ฿20,410 after the refund, the same as the record and the POS) |
| 64 | Robinson Chalong (switch off): New Event as before | 23.2 | WORKS |
| 65 | The party opens in the older side sheet | B7 | WORKS |
| 66 | No typed deposit in the older form | H5, P17, R-20 | WORKS |
| 67 | AI Fill in the older form | story G | WORKS |
| 68 | The older form's programme reads the one list | D5 | WORKS |
| 69 | The older form's send window; Cancel | SCRUM-1116 | WORKS |
| 70 | Manager menu: Daily Operations, My Payslips, Branches | SCRUM-1128, SCRUM-1133 | WORKS |
| 71 | Manager's My Payslips opens | SCRUM-1128 | WORKS (C: stands) |
| 72 | /payroll and /payroll/history: Access Denied | SCRUM-1128 | WORKS (C: stands. Both pages were denied and the payroll route answered 403) |
| 73 | Manager's Branches: own branch's tools only | SCRUM-1133 | WORKS |
| 74 | /contracts: Access Denied | SCRUM-1115 | WORKS (C: stands. The page was denied and the route answered 403) |
| 75 | Events and the BEO at the manager's own branch | SCRUM-1133 | WORKS |
| 76 | A Central Floresta party by its link: "not available to you" | 4.1 | WORKS (C: stands. Party 2 by its link read "This party is not available to you"; its read route and a Notes write both answered 404. Picture `w03-…`) |
| 77 | AI values ticked in their fields | story J, SCRUM-1102 parked | NOT BUILT |
| 78 | The print in the operations lead's reference layout | story L, SCRUM-1104 parked | NOT BUILT |
| 79 | The Inbox reading Russian | story M, SCRUM-1105 parked | NOT BUILT |
| 80 | "Discard this new party" | BUILD_PLAN 4.7 | NOT BUILT |
| 81 | "Who drinks it" on a drink, printed | B20, owner | NOT BUILT |
| 82 | Resend a payment link | SCRUM-1116 | Could not test: it would send a real message |
| 83 | A long order on a second page | B39 | Could not test: the invented party fits one page |
| 84 | "Included: …" under the package | B06 | Could not test: it would change the park's package |
| 85 | A show charged at the POS as "On the POS bill" | M3d | Could not test by A (B's item 34 tested it: WORKS) |
| 86 | The send window at Robinson Chalong | SCRUM-1116 | Could not test: no party there has a chat |

### B: the POS, the money, and what passes between the HR app and the POS (B's notes: `B-pos-money/README.md`, pictures in `attempt-02/`)

| # | What the user does | Plan reference | Final answer |
|---|---|---|---|
| 1 | Party B's bill: package plus add-ons and extras | B33, B04, SCRUM-949 | WORKS |
| 2 | The same dish on both lists, each list's count charged | SCRUM-1132, 25.4, 25.6.2 | WORKS (C: stands. Pad Thai × 7 = ฿1,960; adults' preorder "2 dishes, 6 portions · ฿1,600 (POS prices)") |
| 3 | Kitchen plan card: "kids only", "Pad Thai · adults", the adults' time | 25.4, 22.5, B17 | WORKS (C: stands. "Pad Thai · kids only ×3", "Pad Thai · adults ×4", adults' food 15:30) |
| 4 | The family's set-menu choices show on the POS card | M3b | WORKS |
| 5 | Programme "15:00 · ZZ TEST Magician · Outside company" | B23, 24.1 | WORKS |
| 6 | The allergy on the POS kitchen card or slip | D9/Q13, story L parked | NOT BUILT |
| 7 | "Adults' food not chosen yet" on the card and the slip | B17, 22.5 | WORKS |
| 8 | Edit party has no Activities box | B23, 24 H3 | WORKS |
| 9 | Base price, deposit and date read-only for reception, with the words why | P17, D34, 3.3 | WORKS (C: stands. All three fields were disabled for reception, with "A manager changes the base price and the deposit. Take a deposit on the party page.") |
| 10 | Slip previews: kids-only and adults-only lines, ready-by, bar; nothing printed | 25.4, M3c, R-13 | WORKS (C: stands. "3 × Pad Thai · kids only", "4 × Pad Thai · adults only", READY BY 14:25, bar "6 × Coke") |
| 11 | Take a cash deposit: the page shows it at once | P17, R-20, H1 | WORKS (C: stands. ฿500 showed as "−฿500" and "Outstanding ฿19910" with no reload) |
| 12 | The same deposit request twice: one deposit | H1 | WORKS (C: stands. The second answer was a replay with the same deposit id; End of Day prepayments +฿500 once, +฿0 on the replay) |
| 13 | Record shows the deposit "at the POS", equal to the POS | B28, P22, H1 | WORKS (C: stands. "Deposit ฿500 paid 3 Dec · at the POS", Still to pay ฿19,910 on both sides) |
| 14 | Older form: the deposit read-only | 24.2 | WORKS |
| 15 | Events page: card and month totals after the deposit | H5, 24.3 | WORKS |
| 16 | End of Day: prepayments +deposit, cash unchanged | BUILD_PLAN 3.2 | WORKS (C: stands. +฿500 prepayments, cash +฿0) |
| 17 | No HR screen can type a deposit | 24.2, P22, R-20 | WORKS |
| 18 | The manager's Edit party: base price, deposit and date can be changed | H2, D34 | WORKS (C: stands. All three fields were open for the manager) |
| 19 | The manager lowers the deposit below what was paid: refused in words | H2 | WORKS (C: stands. ฿100 typed against ฿500 paid gave 409 PARTY_DEPOSIT_BELOW_PAID and "Party not saved: ฿500 was paid at the POS…". Picture `w02-…`) |
| 20 | The manager's deposit-date change written back once | H2, 3.3 | WORKS |
| 21 | Food changed after the deposit: card, slips and bill follow | row C, 25.4 | WORKS |
| 22 | Settle in cash: the sale holds the counts, the deposit and the cash | H1, B33 | WORKS (C: stands. Z718-000012, ฿20,410 = deposit ฿500 + cash ฿19,910; End of Day cash +฿19,910, prepayments unchanged) |
| 23 | The record's POS breakdown after settling | B28, H1 | WORKS (C: stands. "Deposit paid in advance · deposit −฿500", "Cash −฿19,910", still to pay ฿0) |
| 24 | End of Day after settling | 3.2 | WORKS (C: stands) |
| 25 | Events card after settling | 24.3 | WORKS |
| 26 | The settled party's POS page reads Total ฿0, Deposit paid −฿0 | row B check, B28 | **BROKEN, confirmed by C (F4)**, picture `C-retest/attempt-01/c02-…` |
| 27 | A dish added after settlement asks the bill question; Cancel saves nothing | SCRUM-1001, row C | WORKS (C: stands) |
| 28 | A paid line cannot be lowered | SCRUM-1002, row C | WORKS (C: stands. The adults' Pad Thai, 4 paid, typed 3, stayed 4 with "Already billed and paid: this item cannot be reduced or removed. Pad Thai: 4 billed and paid at the POS.") |
| 29 | The manager's same-day whole refund; the deposit stays | owner 3 Dec, 3.2 | WORKS (C: stands. Z718-R-000003 −฿19,910 cash, "Deposit stays with the party: THB 500") |
| 30 | After the refund every screen agrees | B28, H1, 24.3 | WORKS (C: stands. POS ฿20,410 / −฿500 / ฿19,910; record ฿500 paid, ฿19,910; Events card ฿20,410; End of Day cash back to +฿0) |
| 31 | A party with no package: the record says "No quote from the POS" with its reason | B28, SCRUM-1116 | WORKS (C: stands) |
| 32 | The same party's POS page: "Outstanding ฿0", "Fully paid" | B28, row B check | **BROKEN, confirmed by C (F3)**, picture `C-retest/attempt-01/c03-…` |
| 33 | That party's Events card shows no money line | 24.3 | WORKS |
| 34 | A paid show charged and shown "On the POS bill"; the outside show "Not on the POS bill" | M3d, D26 B | WORKS |
| 35 | A typed-price dish charged at the POS | P14, R-02, D10 | WORKS (C: stands) |
| 36 | The record's adults' preorder is the POS's figure | E4, D7, 22.5 | WORKS (C: stands. ฿1,600 = 4 × ฿280 + 2 × ฿240) |
| 37 | Expected extra guests and socks are not charged | B07, B08, R-17 | WORKS |
| 38 | Settle form with 12 children at the package's extra-child price | M3a, R-22, B33 | WORKS |
| 39 | The park's upcoming parties: the record's read equals the Events batch read | SCRUM-1129, 24.3 | WORKS |
| 40 | Events page route in seconds | SCRUM-1129 | WORKS |
| 41 | Seconds until the figures show | SCRUM-1130 (open) | WORKS (seconds as measured) |
| 42 | Lock screen reset for an invented number refused in words | SCRUM-1061 | WORKS |
| 43 | Story K dry run | K_RUNBOOK, SCRUM-1103 | WORKS |
| – | A deposit by bank transfer | | Could not test: cash only |
| – | A deposit paid by payment link | | Could not test: real money on the live gateway, and a message in a family's chat |
| – | "Ask for the deposit by link" on a party with no chat | | Could not test by B (A's 46 and C tested it on the 28 Nov invented party: WORKS) |
| – | Slips actually printing at slip time | | Could not test: a party dated today would print at the park |

### C: items neither A nor B covered (C's notes: this file and `C-retest/`)

| # | What the user does | Plan reference | Final answer |
|---|---|---|---|
| C-U1 | "Same as kids" for the adults, then what the kitchen is told. The POS card shows "Mac & cheese ×5" with no "kids only" mark and adults' food at 15:30. The slip reads "5 × Mac & cheese". The Kitchen sheet reads "Adults eat the kids' menu: the quantities above are for 10 kids and 4 adults" | D6, R-14, story E | WORKS |
| C-U2 | "No adults' food". The POS card reads "Adults' food: No adults' food", the slip has nothing for the adults, and the Kitchen sheet reads "No adults' food" | D6, story E | WORKS |
| C-U3 | Set-menu choices made in the record window, then the papers | B11, B12, B13, P5, DESIGN 5.2 | **BROKEN (F1)** |
| C-U4 | Reminders typed in Notes are never charged at the POS: no line on the billing answer, the bill or sale Z718-000012 | B26, D5, SCRUM-822 | WORKS |
| C-U5 | A reception till sends a deposit change through the platform's route, as an older till would. It is refused: 403 PARTY_DEPOSIT_EDIT_FORBIDDEN, "Only a manager changes a party's base price, deposit or deposit date. Nothing was changed." | H2, D34 | WORKS |
| C-O1 | A set menu changed after a choice keeps the old set's choice on both papers and the slip (A's O1) | B11 (the plan does not say) | **BROKEN (F2)**, outside the plan's letter |

## Checklist items nobody could test, and why

| Item | Why it was not tested |
|---|---|
| Resend a payment link; "Cancel the request" (SCRUM-1116) | No live link stands on an invented party. Making one would post a real message. |
| "This changed since you looked. Look again." (SCRUM-1116 fingerprint) | It answers only to Send, and Send is never pressed. |
| A deposit paid by payment link, through to the record, End of Day and settlement (H1) | Real money on the live gateway, and a message in a family's chat. |
| A deposit by bank transfer (H1) | This pass takes cash only. |
| A party booked from the Inbox opens in its steps (SCRUM-1101, I3) | Booking from a chat needs a paid gateway deposit. |
| The send window at Robinson Chalong itself (SCRUM-1116) | No party there has a chat. The same older form was checked at Central Floresta. |
| A long order running onto a second page, with the allergy repeated (B39) | The invented parties fit one page. |
| "Included: …" under the package (B06) | The park's package has no included summary typed, and typing one would change the park's package. |
| The slips printing at slip time (M3c) | A party dated today would print at the park. Only previews were drawn. |
| An extra with no price, "No price yet. The POS does not charge it" (R-27) | The window refuses a typed dish without a price. Only AI Fill makes one, and no chat was run for it. |
| Not reached by any pass, though testable: a row the BEO makes asking before it is hidden (D23); the Day-of view hiding a row and keeping its tick; "Already in the plan" (D22); Settings' "Kitchen names missing" (F4); "Adult Waffles" (B16, R-06); a dish with no count reading 1 (B14, R-05); a repeated line inside one list (SCRUM-1132); "Save first?" before Print (P20, B45); SCRUM-1127's figure column and banner tint | Time. These are lower risk than the items chosen. They are listed so nobody reads them as tested. |
| R-02, the price box on a dish from the POS menu | Built differently, not tested as R-02 words it. The window says "From the POS menu: the POS charges its own price", as story C2 records it (TRACEABILITY P14). Only a dish not on the menu takes a typed price. |

## Every baht recorded on staging by the three passes

All of it is cash, at the invented till "ZZ TEST SCRUM-718 path", Central Floresta, on business
day 3 Dec. No card, QR or payment link was used, no message was sent, and nothing was printed.
End of Day was read only and never closed.

| When (UTC) | Pass | Party | What | Amount |
|---|---|---|---|---|
| none | A | | A recorded no money and never opened the POS | ฿0 |
| 11:56 | B | ZZ TEST VERIFY party B | Take a deposit, by reception (the same request sent twice, recorded once) | +฿2,000 |
| 12:02 | B | ZZ TEST VERIFY party B | Settlement Z718-000011 (sale ฿21,610 = deposit ฿2,000 + cash) | +฿19,610 |
| 12:08 | B | ZZ TEST VERIFY party B | Same-day whole refund Z718-R-000002, by the branch manager; the deposit stays | −฿19,610 |
| 13:12 | C | ZZ TEST VERIFY C party 1 | Take a deposit, by reception (the same request sent twice, recorded once) | +฿500 |
| 13:14 | C | ZZ TEST VERIFY C party 1 | Settlement Z718-000012 (sale ฿20,410 = deposit ฿500 + cash) | +฿19,910 |
| 13:16 | C | ZZ TEST VERIFY C party 1 | Same-day whole refund Z718-R-000003, by the branch manager; the deposit stays | −฿19,910 |

Net: **+฿2,500 on End of Day's party prepayments** (฿2,000 from B and ฿500 from C), and cash nets
to ฿0.

## Everything left on staging

- **"ZZ TEST VERIFY party B" (B), archived, not deleted.** It holds a settled-then-refunded sale
  and the ฿2,000 deposit that stays with the party.
- **"ZZ TEST VERIFY C party 1" (C), archived, not deleted.** It holds sale Z718-000012 (settled,
  then refunded) and the ฿500 deposit that stays with it. Its food, two reminders and a team
  note stay too.
- **Deleted and read back as gone (404):**
  - A's ZZ TEST VERIFY party A, party B, the Chalong party and the manager's party;
  - B's parties C and D;
  - C's "ZZ TEST VERIFY C party 2".
- **End of Day, 3 Dec, Central Floresta:** +฿2,500 party prepayments from these passes, not
  closed.
- **The ZZ TEST SCRUM-1133 manager login:**
  - A switched it on and off from 12:21 to 12:26 UTC.
  - C switched it on at 13:23 UTC, issued a temporary password, chose a random new one held only
    in memory, used it, and switched it off at 13:24. The launcher reads it as "inactive".
  - Its ZZ TEST employee and branch stay as SCRUM-1133 left them.
- **The record switch** stays as found: on at Central Floresta, off at Robinson Chalong. Each pass
  read it back.
- **The HR app's own records:** activity-log rows on these parties, and A's two AI Fill parse
  logs.
- **Read only and unchanged:** "ZZ Test Child's 7th Birthday" (28 Nov; its part versions and
  deposit request were read before and after C's send windows), "ZZ TEST SCRUM-1100 deposit",
  and one park party of 12 Nov (A).
- **Sessions:** every pass signed every session out at its end (C: HR app 200, launcher 200,
  tills 200 × 3).

## The staging commits the passes ran against

| Service | A (11:47 to 12:27) | B start (11:47) | B end (12:55) | C start (12:59) | C end (13:25) |
|---|---|---|---|---|---|
| oto-app-staging (HR app) | `09729957` | `09729957` | `09729957` | `09729957` (its runtime answered `09729957ab4e…`) | `09729957` |
| oto-api-staging (platform) | `09729957` | `09729957` | `a09a7d71` | `a09a7d71` | `29bf0a10` |
| oto-pos-staging, oto-pos-web-staging | `2efde1a4` | `2efde1a4` | `a09a7d71` | `a09a7d71` | `29bf0a10` |
| oto-launcher-staging | `a021fc66` | `a021fc66` | `a09a7d71` | `a09a7d71` | `29bf0a10` |
| oto-console, oto-inbox, oto-booth | `2efde1a4`, `a021fc66` | `2efde1a4`, `a021fc66`, `a021fc66` | `a09a7d71` | `a09a7d71` | `29bf0a10` |
| oto-radar, oto-qa-worker | | `2696de69`, `ada0979f` | unchanged | `2696de69`, `ada0979f` | unchanged |

- **The move to `29bf0a10` during C's pass.** The till team deployed it (pos-web created at
  13:15:57, the API at 13:17:25), after C's deposit and settlement and around its refund.
- **No running code changed between `a09a7d71` and `29bf0a10`.** The diff is one end-to-end
  test and documents (`git diff --stat a09a7d71 29bf0a10`).
- **So C's readings are the same code throughout.** C's readings of F3 and F4 ran on both
  commits.
- **What B's readings ran on.** B's money and its two BROKEN readings ran on `2efde1a4` and
  `09729957`, and B read both again on `a09a7d71`.

## Where everything is

- `A-sales-and-manager/`: A's README, `driver.mjs`, `steps/`, `pictures/` (b01, w01 to w10).
- `B-pos-money/`: B's README, `driver.mjs`, `steps/`, `attempt-01/` to `attempt-03/` (pictures x1,
  x2, k01 to k09 in `attempt-02/`).
- `C-retest/`: C's `driver.mjs` (A's send and print guard on every context, B's till and money
  harness), `steps/` in the order run, and `attempt-01/`.
  - `receipt.json`: End of Day kept as changes only.
  - Pictures, each looked at and masked:
    - `c01-staff-beo-reminders-under-extras-on-the-bill.png` (F5)
    - `c02-settled-pos-total-0-beside-record.png` (F4)
    - `c03-no-package-pos-fully-paid-beside-record.png` (F3)
    - `c04-kitchen-sheet-without-always-included-beside-slip.png` (F1)
    - `c05-set-menu-changed-old-choice-kept.png` (F2)
    - `w01-ask-deposit-send-window-nothing-sent.png`
    - `w02-manager-deposit-below-paid-refused.png`
    - `w03-hr-manager-other-park-party-refused.png`
- The papers (PDF) and slip previews C read stay on the laptop's scratch folder only. They
  are described above.
