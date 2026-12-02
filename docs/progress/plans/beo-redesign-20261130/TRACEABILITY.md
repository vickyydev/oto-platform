# BEO redesign: every earlier request traced into the approved design

1 December 2026, updated the same day after the approved set was redrawn and its review
fixes applied. A check on paper only: nothing was built, changed, deployed or driven, and no
board was rendered. The owner asked for it with his approval of the same day:
"Make sure earlier Maria's requests are carefully considered and compared in this new
flow, verifying they are resolved or handled."

**What was approved (1 Dec).** Direction **C "Record"** for daily use: the key facts fixed
on top (when, guests, allergy, money), a left list of parts with a dot for what needs
attention, the chosen part read-only on the right, and Edit opening one focused window
with one Save. Direction **B "Steps"** only when a new party is created (Event, Food &
Drinks, Programme, Notes, Review, ending in the C record). Every decision D1 to D39 as
recommended in `DECISIONS.md`. Visual: V1 the POS's coral for the main action, V2 Prompt +
Inter, V3 a separate large-type Kitchen sheet as well as the Staff BEO.

**Sources.** The operations lead's 12 November "Simplified BEO Editor" brief as recorded in
`../dropoff-beo-20261119/BEO_COMPARISON.md` (the mock-up, the developer brief and the
points E1 to E18); the owner's answers of 19 November in
`../dropoff-beo-20261119/ANSWERS.md` (sections 5, 6 and 8); her open points of 9 November
in `../birthday/PLAN.md` section 7; the operations lead's and the sales team's messages of
30 November in `FEEDBACK_READING.md` (P1 to P27); `DESIGN.md` (the plan, with Q1 to Q18 in
section 10); `DECISIONS.md` (D1 to D39); `CURRENT_FORM.md` (the code as it is);
`BUILD_PLAN.md` (the stories that build it).

**Boards.** The approved set, on the canvas page "Approved: C record + B new party":

| Board | What it shows |
|---|---|
| `C-Overview` | The record, Event chosen; summary bar (When, Guests, Allergy, Deposit, Still to pay); the Event and Notes edit windows |
| `C-Food` | The record, editing Food & Drinks (allergy, kitchen notes, kids, adults, bar, setup and table, cake) |
| `C-Programme` | The record, editing the programme (one list, Who and a note per row, refusal, hide, move the whole plan) |
| `C-Money` | The record, Money part from the POS |
| `C-AIFill` | The record, AI Fill review: times and the outside show in their own fields |
| `B-NewParty` | B Steps for a new party from the calendar's New event, ending in the C record |
| `C-Tablet`, `C-TabletUpright` | The same record on a landscape and an upright iPad |
| `C-Phone` | The record on a phone: notes, kitchen notes and allergy only (D3) |
| `Print-Staff` | The Staff BEO, A4, coloured blocks with placeholder colours |
| `Print-KitchenSheet` | The large-type Kitchen sheet, A4 (V3) |

The earlier boards (`Main`, `Programme`, `AIFill`, `Print-StaffBEO`, `Print-Kitchen`,
`UIKit`, `MinA-*`, `MinB-*`, `MinC-*`) stay on their own canvas pages as history; nothing
below relies on them.

**Built and live.** The BEO editor, its print, AI Fill and the timeline are the same
program on the live HR app (6cd1569d7), staging and main (`CURRENT_FORM.md`, top). So a
ticket marked "built" below is on live. Jira was not re-read for this check.

**Status letters.**

- **a** built and live (ticket named)
- **b** handled by the approved C + B design (part and board named)
- **c** handled by an approved decision (Dx), or by an owner ruling that still stands
- **d** still a question (Qx, and who answers); "owner" where only the owner can answer
- **e** NOT handled: no board, no plan line and no decision answers it

A row can carry two letters; the first is where the request ends up. Staff are named by
role: OL is the operations lead, ST the sales team.

**Counts (80 requests in sections 1 to 4, by first letter):** a 14 · b 29 · c 31 · d 6 ·
e 0. Nineteen rows carry a d somewhere (open questions, listed in section 6); two of them,
B20 and B27, wait on the owner alone and are drawn as waiting on the boards.

---

## 1. The operations lead's brief of 12 November

| Id | Who | The request (short) | Status | Where it is handled | Note |
|---|---|---|---|---|---|
| B01 | OL | "Four sections": Event Info, Food & Drinks, Entertainment & Program, Notes, with ticks (E1) | b, a | C's left list: Event, Food & Drinks, Programme, Notes, then Money and Family links, one dot per part (`C-Overview`). B's stepper, the same four plus Review (`B-NewParty`). Four sections built by SCRUM-1029 | Ticks become one marker per part. Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the record's part list reads Event, Food & Drinks, Programme, Notes, then Money and Family links, one marker per part ("1 open" or a tick); editing in one window per part is story C. Story C, its first lane (SCRUM-1095), built on the lane branch on 2 Dec (not yet on main or staging; behind the same switch; not on the live HR app until gate G3): Event's Edit opens the Event window with one Save (only the Event part, its version, what changed); Food & Drinks, Notes and the Programme follow on the same frame |
| B02 | OL | Simpler form: no doubled time inputs, no status row, no "Mark … Done" buttons (E1) | b | One typed time box per time in C's edit windows (`C-Overview` Event window, `C-Food`, `C-Programme`); one marker per part only | |
| B03 | OL | Time as one range ("11:00 to 14:00"); guests as one field ("11 kids · 10 adults") | b | C's summary bar reads When and Guests in one line each (`C-Overview`, `C-Tablet`); the print header reads "14:00–17:00" and "12 kids · 10 adults" (`Print-Staff`) | Read as one line; typed as Start and End, Kids and Adults in the Event window. Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the summary bar reads When ("Sat 12 Dec, 14:00–17:00") and Guests ("12 kids · 10 adults") on one line each, at every width (two short lines on an upright tablet) |
| B04 | OL | Party Host, Birthday Package and POS information together in Event Info (E2) | b, a, c | C's Event part: party host, second host, package, add-ons, on arrival (`C-Overview`). Built by SCRUM-1029. Money moves to the summary bar and the Money part (D31, `C-Money`) | Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the Event part holds the party host, the second host, the package, add-ons and extras and "On arrival at the POS"; the money sits in the summary bar's two cells and the Money part |
| B05 | OL | The package named with its allowance, "Weekend Birthday (10 kids, 4 adults)" | b | C's Event part "ZZ TEST Gold Birthday · 12 kids + 4 adults included" (`C-Overview`); the print's Party block (`Print-Staff`) | Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the Event part reads the package with its allowance ("Birthday package, Central Floresta · 10 kids + 4 adults included") and the guests beyond it ("2 adults beyond the package"), seen on staging |
| B06 | OL | "Included: play, basic program, cake" beside the package, and in the print's package box | a, b | Built (SCRUM-1029). Drawn: "Included: play, programme, cake" under the package in C's Event part and window (`C-Overview`, every C board) and in the print's Party block (`Print-Staff`) | Fixed in the redraw (list item 3). Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: "Included: …" under the package reads the package's own included summary, as today's editor and print do; the staging Floresta package has none typed, so no line shows there while the POS party page lists the package's included lines (noted for the owner) |
| B07 | OL | "Expected extra (add to POS on arrival) +1 child · +6 adults" (E3) | a, b | SCRUM-1031. C's Event part "On arrival at the POS" with extra kids and adults, "not sent to the POS" (`C-Overview`); B's Event step (`B-NewParty`); the print's Party block (`Print-Staff`) | Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the Event part's "On arrival at the POS" reads the expected extra kids and adults and the socks arrangement, "Printed, not sent to the POS" |
| B08 | OL | "Socks (payment)": how socks are charged, not linked to the POS (E4) | a, b | SCRUM-1031. C's Event window: Parent pays · Guests pay at reception · Other with a note (`C-Overview`); B's Event step (`B-NewParty`); printed in the Party block (`Print-Staff`) | |
| B09 | OL | Food & Drinks as Setup / Table, Kids Menu, Adults Menu, Bar (E5) | b, a | C's Food & Drinks part and window: allergy, kitchen notes, kids, adults, bar, setup and table, cake, all on one screen (`C-Food`). The four parts built by SCRUM-1029 | Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the Food & Drinks part shows the allergy line, kitchen notes, the kids' set menu, adults' food, bar, setup & table and cake together, nothing to unfold; two columns at 1440 and 1180, one column upright and on a phone (kitchen notes first there) |
| B10 | OL | Setup / Table: ready by, setup and table service, decoration in one place; the ready time always on the timeline (E6) | b, a | C's Setup & table: ready by, who sets up, decoration, tasks, setup notes (`C-Food`); the programme row "Setup ready" (`C-Programme`, `Print-Staff`). Built: SCRUM-1029, SCRUM-1027 (R12) | Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: Setup & table reads who sets up (marked when not set, as R8 asks), decoration and tasks, in the Food & Drinks part |
| B11 | OL | Kids Menu: set-menu picker, the parent's choices, AI Fill, + and −, add an item, service time (E7) | b, a | C's Food & Drinks window: "Served" time, typed counts with − and +, "+ Add a dish", "Not on the menu? Add it with its price", the window's ⋯ "Set menu: from the package" and "Reset the family's choices" (`C-Food`, `C-Tablet`); Family links "Send the menu link" (`C-Overview`) | |
| B12 | OL | The kitchen PDF shows the chosen pizza names "without numbering" (E7) | c, b, d | D13 (dish × count, no slot labels, the same dish added up), D14 (a kitchen name per set-menu choice, print only, nothing renamed). "Margherita × 2" with no "(Pizza 1)" on `Print-Staff` and `Print-KitchenSheet` | Today the labels are back (R13, SCRUM-1050); D13 reverses that. Clean names need Q18 (OL). Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: once every choice of a set menu has a kitchen name in Settings, both papers print "Margherita × 2" with no "(Pizza 1)"; until then that set menu prints as today, labels and all, and Settings marks it "Kitchen names missing". Proved on a ZZ TEST copy of "Set Central" with names typed for the test; the real names wait for Q18 (OL) |
| B13 | OL | Counts on every set-menu line of the print (E7) | b, c | "× n" on every line of both prints (`Print-Staff`, `Print-KitchenSheet`); D19 (count on the right, in a column) | Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: "× n" in its own column on the right of every line of both papers, the same dish added up |
| B14 | OL | A dish with no count flagged, never read as 1 (E7) | c | Owner ruling of 19 Nov, which stands: "if there is no quantity, default it as 1" (`ANSWERS.md` section 5) | Her ask was declined then; not reopened. A rule only: no board shows it. Say it at the glance |
| B15 | OL | A comment on a set-menu line (E7) | b | Every dish row, set rows included, opens "Serve at", "Note for the kitchen" and "In the set · Extra" (`C-Food`, `C-Tablet`, `B-NewParty`); the print puts a note after the count (`DESIGN.md` 5.3) | Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: a dish's own note prints indented under its line on both papers ("3 of them: no chilli"); held by the print checks, the staging party had no dish note |
| B16 | OL | Use "Adult Waffles" | a, c, d | SCRUM-1042 (on the BEO and its print only); D20 keeps it | Where they are served: Q15 (OL). Whether the POS slips say it too: D15, after Q13 (OL). Not on the boards: the invented party has no waffles |
| B17 | OL | The adults' menu its own preorder list, never merged with the kids' (E8) | c, b | D6: Own menu · Same as kids · No adults' food, "Nothing is copied" (`C-Food`, `C-Tablet`, `B-NewParty`); the adults' own list on both prints (`Print-Staff`, `Print-KitchenSheet`) | Print wording for "Same as kids": Q14 (OL). Story A (SCRUM-1093), server side, on staging and main since 2 Dec (ce2dd1366, migration 0064 applied in the staging release), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1093/`), Jira Deployed; not on the live HR app until gate G3: the choice is stored (adultsMode: Own, Same as kids, None, not chosen) beside the switch the POS reads; the copy points go in story E |
| B18 | OL | The adults' own service time; a time per dish or group (E8) | a, b | SCRUM-1033 (and the POS slips, SCRUM-1051). "Served" per menu and "Serve at" per dish (`C-Food`); "served 15:30" in the adults' heading on both prints | |
| B19 | OL | The bar holds many drinks, like the kitchen, with its service time (E9) | a, b | Bar rows with counts and a time per drink (SCRUM-1033). C's Bar: "Served", drinks with counts, "+ Add a drink" (`C-Food`, `B-NewParty`); the print's Bar block "served 14:30" (`Print-Staff`) | |
| B20 | OL | Kids' or adults' drinks marked on bar lines (E9; proposed as step 8 of the 19 Nov plan) | **d** (owner) | Drawn as waiting for the owner: each drink's details hold "Who drinks it: Everyone · Kids · Adults" with "If the owner agrees, this prints on the bar line. Waiting for the owner's decision." (`C-Food`, `C-Tablet`, `C-TabletUpright`, `B-NewParty`); the invented party marks Lemonade for the kids and Orange Juice for the adults, as in the chat line on `C-AIFill`. `Print-Staff`'s Bar block prints no audience until he rules | The 19 Nov answer (SCRUM-1033) covered the time per drink only; the audience was never ruled. `BUILD_PLAN.md` 10.2 proposes one question before story C2 |
| B21 | OL | No prices on extra drinks on the print (E9, E12) | c, b | D16; the Bar block carries none (`Print-Staff`); no money on `Print-KitchenSheet` | Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: the Bar block prints drinks and counts only ("Lemonade × 6"), no price |
| B22 | OL | Entertainment & Program: one row per activity with its time and person ("1 host"), edit, delete, "+ Add Activity" (E10) | c, b, a | D22 (one programme list, each row with who runs it and a note). C's Programme window: Time, Moment, "Who runs it", a note, "Hide on the print", "Remove…", "Add to the programme" (`C-Programme`); the same in B's Programme step (`B-NewParty`) and on the tablets. Built: SCRUM-1032 (staff by name or a role with a number, a note per activity) | Fixed in the redraw (list item 1). Story A (SCRUM-1093), server side, on staging and main since 2 Dec (ce2dd1366, migration 0064 applied in the staging release), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1093/`), Jira Deployed; not on the live HR app until gate G3: an activity's "Outside company" mark has its column (M1), for story D. Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: the one list (`GET …/beo/programme`) holds each activity with its time, who runs it (staff, or a role with a number), its note and the "Outside company" mark, and the Programme window's one Save (`PUT …/beo/programme`) adds, changes and removes activities by an id made on the device |
| B23 | OL | Remove the free-text "Activities" box and the doubled act time (E10) | c, b | D36 (Activities removed; older text shown read-only and printed). One time box per row (`C-Programme`, `B-NewParty`); no Activities box on any board | Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the Programme part has no Activities box: one list in time order, rows the BEO makes in grey naming their source; an older Activities text shows read-only under "From older boxes" only where present |
| B24 | OL | The Entertainment Host folded into the activities (E10) | b, a | "Second host" in C's Event part (`C-Overview`) and the print's Party block (`Print-Staff`); the people on each activity (SCRUM-1032, `C-Programme` "Who runs it") | Kept as a second host, not removed |
| B25 | OL | Drag handles to order the activities (mock-up) | b | The programme is ordered by time, rows the BEO makes and activities together (`C-Programme`, "Programme, in time order"; `DESIGN.md` 4.2) | Time order replaces dragging. Say so at the glance |
| B26 | OL | One Internal Notes section; notes beside the team they concern; no repeat of other fields (E11) | b, c, a | C's Notes window: Notes for the team (printed on the Staff BEO), Reminders (not billed), Final message to the family (not printed) (`C-Overview`, B's step 4 on `B-NewParty`); Kitchen notes and Setup notes sit in Food & Drinks (`C-Food`). D5 (who reads each box; POS Notes merged). Notes section built by SCRUM-1029 | Story A (SCRUM-1093), server side, on staging and main since 2 Dec (ce2dd1366, migration 0064 applied in the staging release), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1093/`), Jira Deployed; not on the live HR app until gate G3: the Notes window's Save writes these three boxes and nothing else (PART_ROUTES.md 6). Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the Notes part reads the three boxes with who reads each ("Printed on the Staff BEO", "Nothing here goes on the POS bill", "Not printed"); kitchen and setup notes sit in Food & Drinks |
| B27 | OL | A notes line carrying an agreed amount, "Preordered food (฿7,290)" (mock-up) | **d** (owner) | Drawn as waiting for the owner: when a note for the team holds an amount, a status box under it says "Whether an amount in a note prints on the Staff BEO is waiting for the owner's decision" (`C-Overview` Notes window; also `C-Tablet`, `C-TabletUpright`, `C-Phone` and B's step 4 on `B-NewParty`) | The owner allowed it on 19 Nov ("a note may carry an amount the family agreed", SCRUM-1028); D16 now says "no money on the Staff BEO". Which wins is his call. The adults' preorder total itself comes from the POS (D7, `C-Overview`, `C-Food`) |
| B28 | OL | Deposit and outstanding from the till, read-only, on the BEO (E12) | c, b | D31. C's summary bar: Deposit and Still to pay as two separate cells (`C-Overview`, every C board); the Money part: the deposit "paid 23 Nov by payment link", still to pay from the POS, Refresh and the POS breakdown (`C-Money`) | Fixed in the redraw: two cells, as D31 says. Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: Deposit and Still to pay are two separate cells of the summary bar and two rows of the Money part, the POS's own figures (staging: ฿21,900 still to pay on the record and Outstanding ฿21,900 on the POS party page), never below ฿0, and "No quote from the POS" with its reason instead of ฿0 where the POS cannot price the party |
| B29 | OL | Deposit and outstanding in the Staff BEO print header (her written brief; her picture showed none) (E12, E13) | c | D16: no money on the Staff BEO; the Party block says "deposit and bill on the POS, no money on this sheet" (`Print-Staff`) | **Her written ask is reversed.** D16's reason cites only her picture. Tell her at the glance |
| B30 | OL | No detailed prices in Kitchen, Bar, Setup or Entertainment on the print (E12) | c, b | D16. `Print-Staff` and `Print-KitchenSheet` carry no prices, badges or "*" | Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: no price, badge or "*" on either paper; the Staff BEO reads no money at all |
| B31 | OL | An "Open in POS" button (E12; the mock-up's footer) | c | D35: not now; the POS breakdown shows inside the BEO's Money part (`C-Money`). Later, with the POS work, a read-only party view on the POS | Fixed in the redraw: "Open in POS" is on no board (list item 2). Q16 (owner) matters only for the later step |
| B32 | OL | One money source: the app's own invoice rows and Package Total gone; no "Awaiting POS confirmation" (E12) | c | D31: older invoice rows read-only, only on parties that have them, labelled "not the bill"; the money is the POS's (`C-Money`). D16 removes money from the print | The invented party has no older invoice rows, so no board shows them. Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: the Money part says "The POS holds the bill"; older invoice rows show read-only, only where a party has them, marked "not the bill"; nothing is added up in the BEO |
| B33 | OL | The BEO linked with the till for the package, extras and the guests counted on arrival | a | SCRUM-804 (party settled as one sale with the real counts), SCRUM-906 (the whole kitchen plan reaches the POS), SCRUM-949 (extras at the BEO's price) | |
| B34 | OL | Print header: event, date, time, park, child and age, planned guests, host, package and allowance, expected extra, socks (E13) | b, a | The Party block (`Print-Staff`). Built: SCRUM-1028, SCRUM-1031 | |
| B35 | OL | One timeline, made from the activities and service times, sorted, no duplicates (E13) | c, b, a | D22, D23, D24, D29. The print's Programme table with Time, Moment and Who (`Print-Staff`); "Already in the plan" refusal (`C-Programme`, `B-NewParty`, the tablets). Built: SCRUM-1027 | Story 0 (SCRUM-1092, the stopgap in the side-sheet editor) stops the two kinds the editor itself made (`CURRENT_FORM.md` 4b, causes 1 and 2): on staging and main since 2 Dec (e1b8434e5), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1092/`), Jira Deployed; not on the live HR app until gate G3, so live still makes them (P12). The same moment in other words (causes 3 and 4) waits for stories D and G. Story A (SCRUM-1093), server side, on staging and main since 2 Dec (ce2dd1366, migration 0064 applied in the staging release), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1093/`), Jira Deployed; not on the live HR app until gate G3: a row typed through the old routes can no longer pose as a row the BEO makes (A6, checked bodies); words on a BEO row have their table (M3) for story D. Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: one list in time order, each moment once (food and drinks at one minute one row, each stored row keeping its tick; Party ends from the end time); a new activity that repeats a moment at its minute is refused naming the moment (D3, English, Thai and Russian words) and one already in the plan is refused; a Save sent twice is stored once. Causes 3 and 4 are now refused for new activities on the server; AI Fill's part is story G; the screens are D4 and D5 |
| B36 | OL | Kitchen on the left: kids and adults apart, real names, counts, service times, notes (E13) | b, c | Two columns, Kitchen on the left, kids and adults apart (`Print-Staff`); D6, D13 | Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: Kitchen on the left, the kids' and the adults' lists apart, kitchen names and counts, "served 14:45" in each heading (Q10), the kitchen notes at the top |
| B37 | OL | The print's right column: Setup, Bar, Entertainment, Cake, Notes (E13) | a, b | Built (SCRUM-1028). `Print-Staff`'s right column reads Setup, Bar, Entertainment, Cake, Notes, in that order | Fixed in the redraw (list item 4) |
| B38 | OL | The cake in its own box: arrangement, flavour, how many, time (E13) | b, a, c | The Cake block (`Print-Staff`); C's Cake: no / our / own cake, how many, time, note (`C-Food`). D12: no cake price box | |
| B39 | OL | Long orders continue cleanly onto more pages (E13) | a, b | Built (SCRUM-1028). Plan: the menu heading and the allergy repeat at the top of page 2 (`DESIGN.md` 5.2; `BUILD_PLAN.md` story F1) | Both prints show "Page 1 of 1" only: the invented party fits one page. Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: on staging the Kitchen sheet ran onto a second page (before the kitchen names merged its lines) and that page opened again with the allergy and the adults' menu heading |
| B40 | OL | Kitchen Notes: a field, filled by AI Fill, printed at the top of Kitchen (E14) | a, b | SCRUM-1030. C's Kitchen notes, "Printed at the top of the kitchen block" (`C-Food`, `C-Phone`); AI Fill fills it (`C-AIFill`); top of the Kitchen block under the allergy (`Print-Staff`) and at the top of `Print-KitchenSheet` | Fixed in the redraw (list item 5). Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: the kitchen notes print under the allergy at the top of the Staff BEO's Kitchen and at the top of the Kitchen sheet |
| B41 | OL | Keep AI auto-fill; never invent; a question nobody answered is not an agreement (E15) | a, c, b | SCRUM-1035, SCRUM-988. D27 (each value ticked where it sits), D29 keeps the rule. "Fill from the chat (AI Fill)" in C's ⋯ menu (`C-Overview`); the review (`C-AIFill`); AI values to confirm in B's steps (`B-NewParty`) | |
| B42 | OL | Keep the calendar preview (E16) | a, c | The preview exists today. D36: it shows the programme rows instead of the Activities text; plan step 1g adds "Still to pay" (`DESIGN.md` 6; `BUILD_PLAN.md` story D5) | B opens over the calendar (`B-NewParty`); no board draws the preview itself |
| B43 | OL | AI Fill reads the whole chat and matches the park's packages, menus and shows (E18) | a | SCRUM-815, SCRUM-826, SCRUM-903, SCRUM-944 | |
| B44 | OL | Parent Experience kept as its own section | b, a | C's "Family links" part: menu choices, message language, RSVP, the links, "Send the menu link" (`C-Overview`) | Renamed. Story B (SCRUM-1094), the record read-only, on staging and main since 2 Dec (438fcb7a2, no migration), behind the per-park switch `beo_record_view` (on for Central Floresta on staging), proved on the ZZ TEST Mila party and an invented package party (`docs/qa/proof-2026-12-02/SCRUM-1094/`), Jira Deployed; not on the live HR app until gate G3: Family links is its own part of the record (menu choices, message language, RSVP, Copy the WhatsApp message, the menu, portal and RSVP links), as today's Parent Experience; Party Details leaves it out |
| B45 | OL | "AI Filled" mark, park picker, Print BEO (PDF), Cancel, Save (mock-up) | b | Status line "AI checked"; ⋯ "Change park"; Print in the header; Cancel and Save in each edit window (`C-Overview`) | |
| B46 | OL | Her section colours (pink, blue, purple, amber) as coloured header bands (mock-up) | b, c | C keeps her four colours as 8 px dots beside each part (every C board, `B-NewParty`); the print keeps them as coloured blocks (D21, `Print-Staff`), marked as placeholders | The editor's coloured bands go. Say so at the glance |
| B47 | OL | Adults' dishes printed count first ("2 × Smoked Salmon Pizza") (mock-up) | c | D19: the name on the left, "× 2" on the right, as in her own 30 Nov example (`Print-Staff`, `Print-KitchenSheet`) | Q5 asks her to confirm only. Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: the name on the left, "× 2" on the right (D19), as drawn; Q5 still asks her to confirm |

## 2. Her other points that touch parties (9 to 19 November)

| Id | Who | The request (short) | Status | Where it is handled | Note |
|---|---|---|---|---|---|
| M3a | OL | Extra kids and adults priced at the regular rate for their guest type | c | Owner ruling, which stands: the package's own extra price (`ANSWERS.md` section 6; `../birthday/PLAN.md` section 6) | |
| M3b | OL | The set menu chosen by a tick at the till | c, b | Answered 9 Nov: chosen in the BEO's kitchen plan, no tick at the till (`../birthday/PLAN.md` section 7). C's Kids' set menu (`C-Food`) | |
| M3c | OL | When the order goes to the kitchen | a, b, d | SCRUM-805 (the slips print at the package's time, default 11:00, with the ready-by). "Kitchen slips print at 11:00 · from the package" (`C-Food`, every C board) | Which paper the kitchen cooks from: Q13 (OL), which decides D15 and D9. No POS slip is drawn |
| M3d | OL | Entertainment upgrades and photo-zone options in their own list | c | D26 B: a park show picked by hand is not charged yet; shows AI Fill wrote and the POS charges show as rows "On the POS bill" (`C-Programme`, `Print-Staff`). D10: any other extra typed with its price, charged at the POS ("+ Add an extra with its price", `C-Overview` Event window, `B-NewParty`) | Narrower than the 9 Nov answer (upgrades chosen in the BEO's entertainment section and charged). Tell the owner. Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: D26 B server side: a show on the POS bill marks the activity of its name (`billedShow`) or is listed with no time; an activity added by hand is never charged |
| A1 | OL | A layout example before the build (promised her in the 19 Nov plan) | b | The owner said "not needed" on 19 Nov; the 1 Dec plan shows her the redrawn C + B set once before the build | |

## 3. The operations lead's messages of 30 November

| Id | Who | The request (her words, short) | Status | Where it is handled | Note |
|---|---|---|---|---|---|
| P1 | OL | "The PDF still shows set and item numbers." | c, b | D13. No slot labels, SET badges, set-menu box or "Received" date on either print (`Print-Staff`, `Print-KitchenSheet`; `DESIGN.md` 5.3 rule 1) | Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: no slot labels, SET or EXTRA badges, set-menu box or "Received" date on either paper once the set menu has its kitchen names |
| P2 | OL | "Only dish names and quantities, without brackets or additional labels." | c, b | D13, D16 (no badges, prices or "*") on both prints | Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: dish names and counts only, no brackets, badges or prices, with the kitchen names |
| P3 | OL | "Chicken Fried Rice × 3 · Margherita × 2 · Hawaiian × 1" | c, d | D19 (count after the name), D13 (the same dish added up), D17 (a set dish and an extra of it on one line), D14 ("Chicken" prints "Chicken Fried Rice" from its kitchen name). Drawn on `Print-Staff` and `Print-KitchenSheet` | Kitchen names, portions ("Sweets x2") and spellings ("Margharita", "Hawaii"): Q18 (OL). Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: printed from the kitchen names on staging: "Margherita × 2 · Hawaiian × 1 · Chicken Fried Rice × 1", "Mini Pancakes × 2" from portions; the real names and portions ("Sweets x2", "Margharita", "Hawaii") wait for Q18 |
| P4 | OL | "No Pizza 1, Pizza 2, etc." | c, b | D13; both prints | The group stays in the editor only, as "In the set · Pizza" (`C-Food`). Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: no "Pizza 1", "Pizza 2" on either paper once the set menu has its kitchen names; the group stays in the editor and on the POS |
| P5 | OL | "The kitchen only needs to know what to prepare and how many." | c, b | D13, D16; the large-type Kitchen sheet (V3, `Print-KitchenSheet`) | Story F (SCRUM-1098), the Staff BEO and the Kitchen sheet, on staging and main since 2 Dec (d521a6427, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1098/`), Jira Deployed; not on the live HR app until gate G3: the large-type Kitchen sheet (A4): allergy, kitchen notes, serving times, dishes and counts, no money; in the party's More menu "Print the kitchen sheet" |
| P6 | OL | "Replicate [my reference] ... colour scheme, visual organisation and separate blocks" | c, d | D21: each part a coloured block (`Print-Staff`); colours are placeholders | Her reference file, full size: Q1 (OL; the 12 Nov picture is also with the owner) |
| P7 | ST via OL | "The timings from AI Fill are still not assigned to the correct fields ... bar and entertainment timings [typed] manually." | c, b, d | D29 (times go into their own fields), D28 (an outside company's show becomes an activity marked "Outside company"). `C-AIFill` puts the bar time 14:30 into the bar's own field ("No second 'Drinks' row on the timeline") and the magician in as "Outside company" | The party it happened on: Q4 (ST), to confirm the cause. Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: the "Outside company" mark is saved and read on the one list (the storage D28 needs); AI Fill putting times and outside shows in their place is story G |
| P8 | OL | "Bring the BEO form closer to my previous design reference ... the inputs are essentially the same" | b, d | C + B keep her four parts in her order, one line per part in B's stepper and Review (`B-NewParty`), every part readable in C (`C-Overview`, `C-Food`, `C-Programme`) | C is not her card layout: her colours become dots (B46). She sees it at the glance. The original drawing: Q2 (OL), no longer blocking |
| P8b | OL | One "Service Time" beside the Kids Menu in her drawing | d | C keeps a time per menu (`C-Food`) | One time or two: Q12 (OL) |
| P9 | OL | "The Sales Department gave negative feedback on the current layout" | b | C + B (all eleven boards); clicks counted before and after (`DESIGN.md` 4.5) | See P25 |
| P22 | OL | "'From the till' and 'Deposit from the family chat' [are confusing]. Shouldn't this information come from the Inbox?" | c, b | D31: both panels go; Deposit and Still to pay as two cells in the summary bar, and one read-only Money part (`C-Overview`, `C-Money`). D32: a cash or bank deposit is taken at the POS (`C-Money`, "Deposit in cash or by bank transfer: take it at the POS as a party payment") | The deposit already comes from the Inbox payment link; the Money part says so |
| P23 | OL | "AI Fill still misses details." | d, b | Examples: Q4 (OL, ST). Plan: a manual check on about ten ZZ TEST chats before each AI Fill release (`DESIGN.md` 4.3; `BUILD_PLAN.md` G5). `C-AIFill` shows each found value in its own field | The ten-chat check is a process step: no board |
| P24 | OL | "Overwhelming, with too much manual input and unclear fields." | b, c | C: one coral action, one marker per part, a read pane, one edit window (`C-Overview`). D5 (who reads each note box), D36 (repeat boxes removed), D25 (move the whole plan, `C-Programme`) | |
| P25 | OL | "I'd like the sales team to test it further" | b, d | Plan: "the demo needs the sales team's approval as well" (`DESIGN.md` 1, P25); `BUILD_PLAN.md` section 8 step 4: the sales team glances at the staging set before live | A process step: no board. Whether the sales team tries the redrawn set before the build: the owner. Their device: Q11 (ST) |
| P26 | OL | "The printable BEO in live is much closer to what I had in mind than the staging version." | d | Same print program on both since 21 Nov | The two prints and when: Q3 (OL) |
| P27 | OL | A red stroke over the kids' service time (picture 48) | d, c | D18 keeps the time in the menu heading until she answers ("served 14:45" on both prints) | What the stroke means: Q10 (OL) |

## 4. The sales team's points of 30 November (confirmed by the operations lead)

| Id | Who | The request (their words, short) | Status | Where it is handled | Note |
|---|---|---|---|---|---|
| P10 | ST | "When expanding Food & Drinks, all menu sections should open automatically" | b | C's read pane shows all of Food & Drinks on one screen, and its edit window holds every part with nothing to open (`C-Food`); B's Review lists each part (`B-NewParty`) | |
| P11 | ST | "Kids Menu should not automatically duplicate into Adults Menu." | c, b | D6; "Own menu · Same as kids · No adults' food", "Nothing is copied into a second list" (`C-Food`, `B-NewParty`) | Ships with a POS check: the POS reads the new choice (`DESIGN.md` 4.1; `BUILD_PLAN.md` story E). Story A (SCRUM-1093), server side, on staging and main since 2 Dec (ce2dd1366, migration 0064 applied in the staging release), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1093/`), Jira Deployed; not on the live HR app until gate G3: see B17 |
| P12 | ST | "Duplicate items appear when manually adding or editing timeline entries." | c, b, d | D22, D23, D24; "Already in the plan" refusal (`C-Programme`, `B-NewParty`, the tablets); the two bugs fixed (`DESIGN.md` 4.2) | One real example: Q6 (ST). The two causes are fixed in today's editor by story 0 (SCRUM-1092): an added step is stored once and a change to it changes that row; Load into Editor posts no step the party already holds, nothing on a second Load, each step once on a double press. On staging and main since 2 Dec (e1b8434e5), proved on staging (`docs/qa/proof-2026-12-02/SCRUM-1092/`); not on the live HR app until gate G3. Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: a moment entered again in other words is refused by the same-moment guard and a Save sent twice is stored once (server side; the window is D4) |
| P13 | ST | "Timeline automatically populated ... managers able to add, edit or remove items, such as entertainment provided by an external company." | c, b | D22, D23 (anyone who may edit the BEO; each change recorded; a row the BEO makes asks before it is hidden or its time removed), D28. C's Programme window: re-time a row, Who and a note, "Hide or remove…", add or remove a show, "Outside company" (`C-Programme`); the same in B's Programme step (`B-NewParty`) and on the tablets | Story A (SCRUM-1093), server side, on staging and main since 2 Dec (ce2dd1366, migration 0064 applied in the staging release), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1093/`), Jira Deployed; not on the live HR app until gate G3: each Save, a row hidden and rows shown again are recorded in the Activity Logbook with who and when (A4); the outside-company mark has its column (M1). Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: managers add, re-time, remove and mark activities "Outside company", put words on rows the BEO makes, re-time those rows through their own field, hide and show a row (its stored row and tick kept), each recorded in the Activity Logbook; anyone who may see the party reads the list (the window is D4) |
| P14 | ST | "When adding an Extra, we need to be able to enter its price manually." | c, b, d | D10, D11: "+ Add an extra with its price", charged at the POS (`C-Overview` Event window, `B-NewParty`); package add-ons "changed here and charged at the POS" (same places); a price on a dish or drink not on the POS menu ("Not on the menu? Add it with its price", `C-Food`) | Which extras: Q8 (ST). Story C, its first lane (SCRUM-1095), built on the lane branch on 2 Dec (not yet on main or staging; behind the same switch; not on the live HR app until gate G3): the Event window takes an add-on's count, price and billing (D11) and "+ Add an extra with its price" fills the package's "Other extra" line with a typed name and price (D10), charged at the POS; no package has that line until K3 (Q8) |
| P15 | ST | "This process might work differently once the HR App is integrated with the POS" | b | `DESIGN.md` 1 (P15) and 6: the POS already reads the BEO, and the BEO shows the POS bill | Nothing to build and no board; say so at the glance |
| P16 | ST | "AI doesn't recognise messages and instructions in Russian." | c, d | D39: a small Inbox fix, the language read per message (`BUILD_PLAN.md` story M) | One de-identified Russian chat: Q7 (ST); live or shadow: the owner. Outside the BEO: no board |
| P17 | ST | "Enter the deposit amount and deposit date when creating a new booking." | c, d | D32: a cash or bank deposit is taken at the POS as a party payment; the BEO shows it. B's summary while creating a party: "Deposit: none yet. Paid by the link in the chat once the party exists, or at the POS as a party payment", and "no deposit box on the BEO" (`B-NewParty`). D38: one review of both booking paths later (step 3). The Inbox path already records the paid deposit and its date | No deposit box at creation. Tell them. How often cash or bank: Q9 (ST) |
| P18 | ST | "Add a Notes field" when creating a booking | b, c, d | A party created in the HR app goes through B's steps, step 4 Notes (`B-NewParty`). The Inbox's "Book the date": D38 | What goes in it: Q17 (ST) |
| P19 | ST | "Information entered only once and automatically passed to the relevant sections" | c, b | D36 (repeat boxes removed), D37 (New Event asks the start time and opens the BEO), D38; B's steps for a new party, each time typed once makes its programme row (`B-NewParty`) | |
| P20 | ST | "Minimise clicks, repeated data entry and manual actions while keeping all the necessary functionality" | b, c | C + B; `DESIGN.md` 4.4 and 4.5; D25 ("Move the whole plan…", "Move all" on `C-Programme`, `B-NewParty` and the tablets), D2 | Story A (SCRUM-1093), server side, on staging and main since 2 Dec (ce2dd1366, migration 0064 applied in the staging release), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1093/`), Jira Deployed; not on the live HR app until gate G3: one Save per window; a window whose part someone changed meanwhile is refused "Changed by <name> at <time>" and nothing is overwritten (A3, A4). Story C, its first lane (SCRUM-1095), built on the lane branch on 2 Dec (not yet on main or staging; behind the same switch; not on the live HR app until gate G3): the Event window asks once when the start moves, "Move the whole plan by +60 min?", and Move all moves every time of the plan and programme in the same Save (D25); the typing is kept on the device until Save and offered back after a reload; a refused Save keeps it and Load the newest lists it |
| P21 | ST | "Let me know what ... we could simplify or automate through the POS integration" | b | `DESIGN.md` 6: built now, what the POS already gives, what waits for the POS work | A document answer: no board |

## 5. The owner's BEO rulings of 19 November (`ANSWERS.md`)

| Id | Ruling | Still stands? | Where it is now |
|---|---|---|---|
| R-01 | Money: the Billing section stays as it is (section 5) | No: replaced by D31 (1 Dec) | Two summary-bar cells and one read-only Money part (`C-Overview`, `C-Money`) |
| R-02 | The price box stays in the editor for extra dishes and drinks (section 5) | Yes | Every extra's details hold "Price ฿", from the POS menu and changeable: "Each, from the POS menu. Change it here and the POS charges this price"; the row reads "Extra · ฿x each on the POS" (`C-Food`); with a pencil on the tablets (`C-Tablet`). Fixed in the redraw (list item 7) |
| R-03 | Prices stay on the print (section 5) | No: replaced by D16 | No money on either print |
| R-04 | Booking name, WhatsApp number, room, final message kept (section 5) | Yes (D4) | Room, "Booking name" and "WhatsApp number" as two fields in C's Event window; Final message in Notes, "not printed" (`C-Overview`). Fixed in the redraw (list item 8). Story A (SCRUM-1093), server side, on staging and main since 2 Dec (ce2dd1366, migration 0064 applied in the staging release), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1093/`), Jira Deployed; not on the live HR app until gate G3: the Event window writes the WhatsApp number with the form the POS reads. Story C, its first lane (SCRUM-1095), built on the lane branch on 2 Dec (not yet on main or staging; behind the same switch; not on the live HR app until gate G3): the Event window holds Room (the park's rooms or typed), "Booking name" and "WhatsApp number" as two fields, "From the chat contact" |
| R-05 | A dish with no quantity counts as 1 (section 5) | Yes | Built; a rule only, no board |
| R-06 | "Adult Waffles" on the BEO and its print only; the set menu, POS and slips keep "Mini Waffles" (SCRUM-1042) | Yes (D20) | Built. Changes only if D15 A follows Q13. Not on the boards (no waffles in the invented party) |
| R-07 | SCRUM-1027: one timeline made by the system | Yes | Built; D22 (`C-Programme`). Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: D22 server side on staging: the one list |
| R-07b | SCRUM-1027: "Other timed step" as its own short list | No: replaced by D22 (one list) | `C-Programme`; B's Programme step (`B-NewParty`). Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: replaced server side by the one list; no new typed rows are made |
| R-08 | SCRUM-1028: the print's layout (header, one timeline, Kitchen left; Setup, Bar, Entertainment, Cake, Notes right; long orders flow on) | Yes, as the base (`DESIGN.md` 5.1), in coloured blocks (D21) | `Print-Staff`, Entertainment block included. Fixed in the redraw (list item 4) |
| R-09 | SCRUM-1028: adults who differ print as their own list; "Same as kids" folds them into the kids' rows | Own list: yes. Folding: no, replaced by D6 | "Same as kids" prints one line, "Adults eat the kids' menu" (`DESIGN.md` 5.3 rule 4; the line in `C-Food`); wording Q14 (OL) |
| R-10 | SCRUM-1028: a note may carry an amount the family agreed | **Unsettled** against D16: drawn as waiting for the owner | See B27 |
| R-11 | SCRUM-1029: four sections; Event Info shows the package name, its allowance and a summary | Yes | `C-Overview`, the summary "Included: play, programme, cake" drawn (B06) |
| R-12 | SCRUM-1029: add-ons handled at the till | No: replaced by D11 and D10 | Package add-ons edited on the BEO ("When a package has add-ons, their number and price are changed here and charged at the POS", `C-Overview` Event window, `B-NewParty` step 1, the tablets); "+ Add an extra with its price" (same places). Story C, its first lane (SCRUM-1095), built on the lane branch on 2 Dec (not yet on main or staging; behind the same switch; not on the live HR app until gate G3): built in the Event window: the add-ons' count, price and billing, and the Other extra's typed name and price |
| R-13 | SCRUM-1029: the slips time moves to Food & Drinks | Yes | "Kitchen slips print at 11:00 · from the package" (`C-Food`) |
| R-14 | SCRUM-1029: the "Same as kids" switch stays | In substance: "Same as kids" stays as one of three choices (D6) | `C-Food` |
| R-15 | SCRUM-1029: a "No food for this party" tick in Food & Drinks | Yes | The Food & Drinks window's ⋯ (`C-Food`) |
| R-16 | SCRUM-1030: Kitchen Notes in the editor, the print and AI Fill | Yes | Built; `C-Food`, `C-AIFill`, `Print-Staff`, `Print-KitchenSheet` |
| R-17 | SCRUM-1031: expected extra guests and Socks on the BEO and print only, not the POS | Yes | Built; "not sent to the POS" (`C-Overview`) |
| R-18 | SCRUM-1032: staff by name, one or several, or a role with a number; notes per activity | Yes (D22) | Built; "Who runs it" and a note per row (`C-Programme`, `B-NewParty`, the tablets) |
| R-19 | SCRUM-1033: a time per dish or group on the BEO, its print and the POS slips | Yes | Built; "Serve at" (`C-Food`) |
| R-20 | SCRUM-1034: the deposit typed by hand, managers only, for cash | No: replaced by D32 (taken at the POS) and D34 (the POS's Edit party checked at the server) | "Deposit in cash or by bank transfer: take it at the POS as a party payment" (`C-Money`); "Cash or bank deposit? Take it at the POS" (`B-NewParty`, the tablets, `C-Phone`) |
| R-21 | SCRUM-1035: a question the family never answered is never written as agreed | Yes (D29 keeps it) | Built; `DESIGN.md` 4.3 |
| R-22 | An extra party guest at the package's own extra price (section 6) | Yes | Built (SCRUM-804) |
| R-23 | R12: older events' setup tasks give one "Setup ready" step | Yes | Built; programme row "Setup ready" (`C-Programme`) |
| R-24 | R13: the set menu's group label comes back, "Margherita (Pizza 2)" | No: replaced by D13 | Both prints |
| R-25 | R14: food steps on the timeline stay short; the dishes in Kitchen only | Yes | Built; same-minute food and drink rows join (`DESIGN.md` 4.2) |
| R-26 | R23: rows stored earlier on older parties both show; nothing hidden | Yes, with D24 | Both print until a person removes one; the owner gets a one-time list of upcoming parties with likely repeats (`BUILD_PLAN.md` K2). Story D's server part (SCRUM-1096), on staging and main since 2 Dec (f64f345a2, no migration), proved on the ZZ TEST Mila party (`docs/qa/proof-2026-12-02/SCRUM-1096/`), Jira Testing until its screens (D4, D5) follow; not on the live HR app until gate G3: D24 server side: an older typed row that reads like a row the BEO makes at its minute is marked `repeatOf`, never hidden; "Remove this one" is `removeRows`; K2's list still to come |
| R-27 | R24: "Price unresolved - not charged" as a small mark and words once under the list | On the print: no, replaced by D16. In the editor: yes | An extra with no price reads "Extra · no price yet · not charged" with a dot, and once under the list "n extras have no price yet. The POS does not charge them until a price is set." (`C-Food`, `C-Overview`, the tablets, `B-NewParty`). Fixed in the redraw (list item 9) |
| R-28 | A layout example for the operations lead first: not needed (section 1) | Overtaken | The 1 Dec plan shows her the redrawn set once |

Rulings: 18 still stand, 3 stand in part or in substance, 6 replaced by a 1 Dec decision, 1
unsettled (R-10, waiting for the owner), 1 overtaken.

---

## 6. The lists

### (e) NOT handled

None after the redraw. The two rows listed here before (B20, B27) are now drawn as waiting
for the owner and move to the (d) list below.

### (d) Still a question

| Row | Question | Who answers |
|---|---|---|
| B20 | A drink marked for the kids or the adults on the bar line (12 Nov brief, E9): add it, or drop it with her told. Drawn as waiting ("Who drinks it", `C-Food`, `C-Tablet`, `C-TabletUpright`, `B-NewParty`) | Owner (then tell the OL) |
| B27, R-10 | An agreed amount typed into a note ("Preordered food ฿7,290"): the 19 Nov ruling allows it, D16 says no money on the Staff BEO. Drawn as waiting (the status box in the Notes window, `C-Overview` and the other Notes windows) | Owner |
| B12, P3 | Q18: the kitchen's own name and portions for each set-menu choice ("Sweets x2", "Margharita", "Hawaii") | OL |
| B16 | Q15: where "Adult Waffles" are served | OL |
| B16, M3c | Q13: which paper the kitchen cooks from (decides D15 slips and D9) | OL |
| B17 | Q14: with "Same as kids", do the kids' counts feed the adults too | OL |
| B47 | Q5: count after the name (D19), to confirm only | OL |
| P6 | Q1: her Staff BEO reference, full size (colours for D21) | OL (the owner also holds the 12 Nov picture) |
| P7, P23 | Q4: the party where the bar and show times were typed by hand; other misses | ST, OL |
| P8 | Q2: the original of her editor drawing (no longer blocking) | OL |
| P8b | Q12: one serving time for kids and adults, or one each | OL |
| P12 | Q6: one timeline duplicate, with a screenshot | ST |
| P14 | Q8: which extras need a typed price, and how often | ST |
| P16 | Q7: one de-identified Russian chat; whether that number runs the assistant live or in shadow | ST; owner |
| P17 | Q9: where bookings start, and how often a deposit is paid in cash or by transfer | ST |
| P18 | Q17: what goes in the notes at booking, and where they show later | ST |
| P25 | Does the sales team try the redrawn set before the build, beside the owner and the OL? Q11: their device and screen | Owner; ST |
| P26 | Q3: the two prints she compared, and when | OL |
| P27 | Q10: what the red stroke over the kids' service time means | OL |

### Handled, but on no board (say it at the glance or in writing)

- **B14 / R-05**, a dish with no count reads 1 (owner, 19 Nov): a rule only.
- **B16 / R-06**, "Adult Waffles" on the BEO and its print only (D20): the invented party has
  no waffles.
- **B39**, long orders on a second page with the menu heading and allergy repeated: both prints
  show "Page 1 of 1"; the plan is `DESIGN.md` 5.2 and story F1.
- **B42**, the calendar preview showing the programme rows instead of the Activities text (D36)
  and "Still to pay": no board draws the preview; story D5.
- **P15**, "this may work differently once the POS is linked": `DESIGN.md` sections 1 and 6.
- **P16**, Russian in the Inbox (D39): outside the BEO; story M.
- **P21**, what the POS link could simplify or automate: `DESIGN.md` section 6.
- **P23**, the manual check on about ten ZZ TEST chats before each AI Fill release: a process
  step (story G5).
- **P25**, the sales team approving the demo: a process step (`BUILD_PLAN.md` section 8).

### Drawn differently from the plan or the approval: fixed in the redraw

All eleven items found on the earlier boards are fixed on the approved set:

1. **Fixed.** C's Programme window has "Who runs it", a note, the "Already in the plan"
   refusal, "Hide on the print" (a row the BEO makes asks first: "Hide or remove…", then
   "Hide on the print only", "Remove the time" or Cancel) and "Move the whole plan…" with
   "Move all" (D22, D23, D25): `C-Programme`; the same on `B-NewParty` and the tablets.
2. **Fixed.** "Open in POS" is on no board (D35); the POS breakdown shows in the Money part
   (`C-Money`).
3. **Fixed.** The package's "Included: play, programme, cake" summary (B06) is under the
   package in C's Event part and window (`C-Overview`) and in the print's Party block
   (`Print-Staff`).
4. **Fixed.** `Print-Staff`'s right column reads Setup, Bar, Entertainment, Cake, Notes, with
   its own Entertainment block (SCRUM-1028, `DESIGN.md` 5.1).
5. **Fixed.** Kitchen notes print at the top: under the allergy at the top of the Kitchen
   block (`Print-Staff`) and at the top of `Print-KitchenSheet` (E14, `DESIGN.md` 5.3).
6. **Fixed.** D7's adults' preorder total from the POS ("Adults' preorder · 3 dishes,
   7 portions · ฿… (POS prices)") is on C's adults line (`C-Overview`, `C-Food`).
7. **Fixed.** Every extra shows its price from the POS menu and can be changed, "each on the
   POS" (R-02): `C-Food`, with a pencil on `C-Tablet`; a dish not on the POS menu is added
   with its price.
8. **Fixed.** "Booking name" and "WhatsApp number" are two fields (D4): `C-Overview` Event
   window, `Print-Staff` Party block.
9. **Fixed.** An extra with no price carries the editor mark and the words once under the
   list (R24, R-27): `C-Food`, `C-Overview`, the tablets, `B-NewParty`.
10. **Fixed.** Every approved board loads Prompt for titles and Inter for text (V2).
11. **Fixed.** B is drawn for a new party only: started from the calendar's "New event",
    with "Deposit: none yet" in its summary, ending in the C record after Create
    (`B-NewParty`); an existing party opens in C.

The review of the approved set (1 Dec) also made these consistent across boards: one "Who
drinks it" control and its waiting note (B20); the waiting note for an amount in a note on
every Notes window (B27); the same drinks data everywhere (Lemonade for the kids, Orange
Juice for the adults, as in the chat line); the Bubble Show's "Who" left unset on every
board and the print; "Hide on the print" and "Hidden from the print" everywhere (no
"timeline"); "Move the whole plan…" on C and B; one dark toast; one coral action per state
(the calendar's "New event" behind B is an outline button); the add-ons line naming D11.

### To say to the operations lead at the glance (her asks answered differently)

- No deposit or outstanding on the Staff BEO (D16), though her written 12 Nov brief asked
  for them (B29).
- No "Open in POS" for now; the POS bill shows inside the BEO (D35).
- Her colours: small dots in the editor, coloured blocks on the print (B46, D21); the print
  colours are placeholders until her 12 Nov reference arrives (Q1).
- A dish with no count reads 1 (owner, 19 Nov).
- Activities follow the clock, with no dragging (B25); times typed as Start and End (B03).
- A cash or bank deposit is taken at the POS, not typed in the BEO or at booking (D32).
- A park show picked by hand is not charged yet; an outside show or other extra is typed
  with its price (D26 B, D10).
- Two points wait for the owner and are drawn that way: a kids-or-adults mark on drinks
  (B20) and an agreed amount in a note (B27).

---

## 7. Her other requests of 12 to 19 November (not part of the BEO flow)

Recorded in `BEO_COMPARISON.md` part 2 and answered in `ANSWERS.md` section 6. Listed so
nothing is lost; ticket states were not re-read in Jira for this check.

- M1 Mystery Box stock: SCRUM-1040 (a stock item; the voucher scan takes one off; at zero
  the till warns and never blocks).
- M2 Ticket definitions: works (SCRUM-796 to SCRUM-799).
- M4 Option editor: SCRUM-1039 (a wider name and one price).
- M5 Service charge inside food and drink prices: "Not now" (owner); VAT on the service
  charge on hold.
- M6 Schedule order: SCRUM-1036 (the drag saves the order shown).
- M7 More than one customer display on a till: SCRUM-1041.
- M8 Rehire: works (SCRUM-794).
