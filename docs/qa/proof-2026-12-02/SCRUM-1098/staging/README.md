# SCRUM-1098 staging proof, 2 December 2026

Story F of the BEO redesign: the Staff BEO and the new Kitchen sheet printed from one kitchen
builder, and each set-menu choice given a kitchen name and portions in Settings. Proved on
oto-app-staging running `d521a6427929a9ab179101f49dc27f0a5ea1e5f6` (the app's own runtime
answer, read before any step; the head of the story's twenty commits on main). Release: deploy
`dep-dc7tj13m8hqs73dj6ku0`, live at 08:43 UTC (15:43 at the park); no migration in this story
(the kitchen names are keys on a set menu's items).

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only
through `need()`; the staging manager login is refused inside the HR app) and drove the HR app in
Chrome (Playwright). Steps are in `steps/`, sent one at a time and looked at before the next;
`attempt-01/receipt.json` holds what each step read and every write. The two papers were opened
with the app's own buttons (the record's **Print**, and **Print the kitchen sheet** in its More
menu); the harness read the route each button's new tab opened, with the same session, saved the
PDF on the laptop (outside the repository) and turned every page into a colour and a black-and-white
picture (`steps/06b-paper-fix.js` records the one change made to the harness during the run).
**Nothing was sent to a printer.** The till was signed in on its own origin with the same admin at
the existing invented till "ZZ TEST SCRUM-718 path"; its party page was only read. Every account
name is masked in the pictures and replaced in the receipt; the papers hold only invented ZZ TEST
data and the park's own name and address (their text was searched for every account name met: none).

**The set menu.** F5 (the kitchen names and portions) waits for the operations lead (Q18). For
this proof only, the park group's own "Set Central" (the set menu with her examples: "Margharita",
"Hawaii", "Sweets x2", "French fries x3") was copied as **"ZZ TEST Set Central (kitchen names)"**
through the set-menu route the Settings screen saves with, and the kitchen names and portions were
typed on the copy in Settings. "Set Central" itself and every other set menu of the park group
were not changed. The ZZ TEST copy keeps its names, so the owner and the operations lead can open
it in Settings > Event settings > Set menus.

| Step | What was done | What was seen | Pictures |
|---|---|---|---|
| 1 | Read the party, its BEO, its programme and the set menus | Nothing for the kitchen on the party; no set menu; all nine set menus of the park group without kitchen names | |
| 2, 3 | The ZZ TEST copy made; Settings > Set menus | Every set menu, the copy included, marked **Kitchen names missing** | `p01-settings-set-menus-before.png` |
| 4 | Food & Drinks: the ZZ TEST set menu on, kids' food 14:45 (part route, story A); the menu link made; the family's page opened with no sign-in, nine choices made, Confirm | "Selections Received!"; the kids' list holds the twelve set-menu lines the family's page made | `p03-family-menu-page-chosen.png`, `p03b-family-menu-page-received.png` |
| 5 | Allergies "ZZ TEST peanuts", kitchen notes, the adults' own menu at 15:30 (Pad Thai 4, Spring Rolls 2, Fruit Platter 1), the bar at 14:30 (Lemonade 6, Orange Juice 4), the family's own cake at 16:00 with candles (part route); "ZZ TEST Magician" at 15:00 by an outside company (programme route, story D) | Allergy "recorded"; the programme reads Guests arrive, Drinks, Kids' menu served, ZZ TEST Magician, Adults' menu served, Cake moment, Party ends | |
| 6 | Both papers, the set menu **without** kitchen names | The set menu prints as today, with its slot labels: "Margharita (Pizza 1) × 1", "Margharita (Pizza 2) × 1", "Hawaii (Pizza 3) × 1"; a count in its words read once: "Mini Pancakes (Sweets) × 2", "French fries × 3". No price anywhere. The Kitchen sheet ran onto a second page, which opens again with the allergy and the adults' menu heading | `p04-staff-beo-no-kitchen-names-page1.png`, `p04-kitchen-sheet-no-kitchen-names-page1.png`, `p04-kitchen-sheet-no-kitchen-names-page2.png` |
| 7 | Settings: the ZZ TEST copy opened, its warning read, a kitchen name typed under each of its 31 choices and items and portions where its words carry a count (Sweets x2: 2; French fries x3: 3; Fruit skewers x2 and Vegetable sticks x2: 2), Update | Before: "Kitchen names missing: 31 of 31 choices have no kitchen name yet. Until each has one, the kitchen print shows this set menu as before, with its slot labels." Gone once all were typed; Update 200; the list marks every set menu but the copy | `p02-set-menu-form-names-missing.png`, `p05-set-menu-form-names-typed-1.png` to `-6.png`, `p06-settings-set-menus-after.png` |
| 7b | The record of the party, More menu | "Print the kitchen sheet" beside "Download PDF" and "Day-of view"; Print in the header | `p06b-record-more-print-kitchen-sheet.png` |
| 8 | Both papers again, with the kitchen names, in colour and once in black and white | "Margherita × 2" (two pizzas added up), "Hawaiian × 1", "Chicken Fried Rice × 1", "Mini Pancakes × 2", "French Fries × 3", no slot labels; allergy at the top of the Kitchen; the adults' own list; Bar, Entertainment ("Outside company") and Cake blocks; the Kitchen sheet now fits one page. Both read in black and white | `p07-staff-beo-kitchen-names-page1.png`, `p07-kitchen-sheet-kitchen-names-page1.png`, `p07-staff-beo-kitchen-names-page1-black-white.png`, `p07-kitchen-sheet-kitchen-names-page1-black-white.png` |
| 9 | The POS party page for the same party (Events, 12 Dec), and the plan it read | Its Kitchen plan card lists the fifteen lines the kitchen slip prints, with their counts and marks, the adults' three and the cake; the bar plan ×6, ×4 | `p08-pos-party-page-named.png`, `p08b-pos-party-page-named-scrolled.png` |
| 10 | The sheet's counts beside the POS's lines, dish by dish; the party's slips drawn on the laptop with the platform's own composer and the printers' own renderer from the plan the POS read (sent to no printer) | Seven kids' dishes and the adults' three the same count (the sheet adds Pizza 1 and Pizza 2's Margharita into "Margherita × 2", the POS lists them as two lines of ×1); four differ only where the set menu's own words carry the count ("Sweets x2", "French fries x3", "Fruit skewers x2", "Vegetable sticks x2"): the sheet prints the portions, the slip prints its line ×1 with those words. The slips follow the kitchen names only after the operations lead answers Q13 (D15). No other difference | `p09-compare-kitchen-sheet-and-pos.png`, `p09b-kitchen-slip-preview.png`, `p09c-bar-slip-preview.png` |
| 11 | Clean-up | The family's choices reset through the editor's Reset Selections route; Food & Drinks put back; the magician removed. All four part versions read exactly as at step 1 (Event, Food & Drinks, Notes, Programme); no allergy recorded; no set menu | `p10-record-after-cleanup.png` |

**Left behind, on purpose or by the app.** The ZZ TEST set menu with its kitchen names (see
above). The party keeps an unsubmitted menu-link record naming the ZZ TEST set menu: the app has no
route that removes one, and every party that once had a link keeps it; the record reads "no set
menu". The Activity Logbook holds the rows of these Saves, as for every Save.

**Noted, not changed.** The POS party page's Run of show stays empty for this party while the
papers list the magician: the POS reading the programme rows is story H3 (D36). The adults' dishes
were typed without a till code or price, so the record and the POS mark them "no price yet" and
"not on the till menu"; the set menu copied from "Set Central" has no till codes either, as the
original has none.
