# DIAGNOSIS A (the code): AI Fill against the BEO's own fields

4 December 2026. Read only: no code changed, nothing committed, no party made on staging, nothing sent, paid, printed or approved. Staging was read through GET requests only (signed in and out as the staging administrator).

**Not done in this lane:** the three messages were NOT run through the model, and the live app's saved settings were NOT read (no production sign-in; I ran no production job). Both are named again where they matter.

Children's names: none appear below. Where one is needed: m1 = "ZZ TEST Misha", m2 = "ZZ TEST Leon", m3 = "ZZ TEST Sasha".

## 0. Counts first

| What | Count |
|---|---|
| Fields a manager can fill on a party in the new record | **70** (Event 24, Food & Drinks 34, Programme 7, Notes 3, Money 2, Family links 0: actions only) |
| Fields AI Fill can fill (review, then "Approve and create") | **58**, of which 12 only under a condition (a tick, an exact name, the park's list holding the item, the inbox path only) |
| Fields AI Fill can never fill | **12** |
| Things AI Fill writes that the new record has no field for | **5** (POS name, POS notes, the Activities text, a cake price, a show on the POS bill) |
| Places a value can be lost without the reviewer seeing it was in the message | **14** (section 4) |
| Kinds of line in the three real messages | 28, of which **9 have no home at all** and 7 land somewhere that is not billed or not shown (section 6) |
| Model calls per fill | **2 in parallel**, up to 3 (one is asked again once) |

## 1. What explains the complaint, from code and staging's lists (verified unless marked)

1. **"The package was not filled in."** At Robinson Chalong the park's list has no birthday package. Staging holds 3 active packages: "Birthday package, Central Floresta" (sold at Central Floresta only; 16,900 weekday, 20,900 weekend) and two "After School Birthday Package, Central (10 kids / 20 kids)" sold at every park. A party at Robinson Chalong is handed only the two After School packages. A message saying "Birthday Package 20,900" cannot match there: it becomes a "Not in the catalogue" line (kept as Special requests text, or left out) or a wrong match. Two of the three real messages (m1, m3) have no package at all: they are tickets, a table deposit, a food credit and dishes priced one by one.
2. **Two buttons, two different fills.** The review offers "Approve and create" and "Load into Editor instead". Load into Editor uses the other read (free text): the package becomes only a typed "POS name", which the new record shows under "From older boxes", not as the Package.
3. **A silent downgrade.** When the matching read fails or cannot be read twice, no review opens: the older free-text preview opens with no word on screen (a server log line only). Same result as point 2.
4. **The money lines of a real confirmation have no field** (entry tickets, the after-17:00 promotion, the table reservation credited to food, the cake service fee, the food credit and its arithmetic). The only place the fill has for them is the old "POS items" box, which the new record shows as "Reminders (not billed)" with the price hidden.
5. **Staging does not run the built-in instructions.** All five AI settings are saved rows from 30 April and 1 May 2026; the saved BEO advice (1,009 characters) replaces the built-in one (4,506). Section 7.3.
6. **"Adults' food pre-order missing": not proven from code.** Candidates: the two reads are never reconciled (dishes only the free-text read caught never reach the review); two dishes given one POS code in one list become one; drinks always go to the bar list with no mark of whose table; m2's "no pre-order, they choose on the day" has no value among Own / Same as kids / None. Needs the runs.

## 2. TABLE 1: the BEO's field map (what a manager can fill by hand today)

Saved by: Event `PUT /api/events/:id/beo/parts/event`, Food & Drinks `…/parts/food`, Notes `…/parts/notes` (`apps/oto-app/server/beo-part-routes.ts`, bodies in `server/lib/beoPartBodies.ts`), Programme `PUT …/beo/programme` (`server/lib/beoProgrammeBody.ts`), Money `PUT …/beo/billing`. Every body is strict (an unknown key is refused) and carries the part's version.

| # | Field | Stored key | Type, allowed values | From a list or typed | Validated where |
|---|---|---|---|---|---|
| **EVENT** | | | | | |
| 1 | Party name (More, Rename) | `core_events.title` | text 1 to 500 | typed | `eventPartBodySchema` |
| 2 | Birthday child | `child_name` | text to 500 | typed | same |
| 3 | Age the child turns | `kid_turning_age` | whole number 0 to 120 | typed | same |
| 4 | Date | `event_date` | a real day YYYY-MM-DD | date picker | same |
| 5 | Start | `start_time` | clock time | typed or picked | `refuseStartTime` (`shared/eventStartTime.ts`) |
| 6 | End | `end_time` | clock time, after the start | typed or picked | body schema, then `saveEventPart` |
| 7 | Room | `location_text` | text to 500 | typed, with the park's rooms offered (`/api/beo/locations`) | body schema |
| 8 | Kids | `num_children` | 0 to 9,999 | typed | body schema |
| 9 | Adults | `num_adults` | 0 to 9,999 | typed | body schema |
| 10 | Extra kids expected | `expected_extra_kids` | 0 to 999 | typed | `guestsSocksRefusal` (`shared/beoGuestsSocks.ts`) |
| 11 | Extra adults expected | `expected_extra_adults` | 0 to 999 | typed | same |
| 12 | Socks: who pays | `socks_arrangement` | birthday_parent, guests, other | picked | same |
| 13 | Socks note | `socks_note` | text to 200, with "other" | typed | same |
| 14 | Booking name | `booking_name` | text to 500 | typed | body schema |
| 15 | WhatsApp number | `whatsapp_phone_raw` (+ E.164, parse flag) | text to 64 | typed | phone rule `whatsappColumnsOf` (stores whether it parsed; does not refuse) |
| 16 | Calendar colour | `color` | text to 50 | picked | body schema |
| 17 | Party host | `beo_party_host_assignments.assigned_*` | a member of staff, a login or a role | **the park's staff and roles** (`/api/beo/party-hosts`, `/api/beo/roles`) | `checkHost`: on the park group's staff list |
| 18 | Second host | `…backup_employee_id / backup_user_id` | staff or login | **staff list** | `checkHost` |
| 19 | Package | `beo_package_snapshots.template_id` | one of the park's packages, or none | **packages** (`/api/beo/birthday-packages`), applied at Save with its weekday and weekend prices and lines | the package is one of the park group's |
| 20 | Add-on: count | `beo_package_snapshot_items.qty` | 0 to 9,999 | **the chosen package's add-on lines** | the line is on the party's package |
| 21 | Add-on: price each | `…unit_price` (satang) | amount | typed over the package's price | body schema |
| 22 | Add-on: billed or not | `…billable` | on, off | switch | body schema |
| 23 | "Other extra": name and price typed on the party | `…label`, `unit_price` | text to 200, amount | typed, only on a package line marked "name typed per party" (no package on staging has one) | refused on any other line |
| 24 | Park (More, Change park) | `core_events.branch_id` | one of the parks | picked | its own route |
| **FOOD & DRINKS** | | | | | |
| 25 | Allergies | `core_events.allergies_notes` | text to 8,000 | typed | `foodPartBodySchema` |
| 26 | Kitchen notes | `beo_kitchen_plans.kitchen_notes` | text to 8,000 | typed | same |
| 27 | No food for this party | `…food_required` | on, off | switch | same |
| 28 | Set menu: on, and which | `…set_menu_enabled`, `set_menu_template_id` | one of the set menus | **set menus** (`/api/beo/set-menu-templates`, the park group's, not per park) | the set menu is the park group's |
| 29 | Kids' set-menu choices, one per choice group | `…menus.kids[]` lines with `source: set_menu`, `groupId` | one option of the group | **the set menu's own options** | line schema `server/lib/kitchenPlanBody.ts` |
| 30 | Kids' extra dish: the dish | `menus.kids[].itemName`, `productCode` | a POS item, or a typed name | **POS menu** (`/api/beo/till-menu`), or typed | line schema |
| 31 | Kids' extra dish: count | `…quantity` | 0 to 999,999 | typed | line schema |
| 32 | Kids' extra dish: price each | `…price` (baht) | amount; the POS's when picked, typed only for a dish the POS menu lacks | list or typed | line schema |
| 33 | Kids' extra dish: note | `…notes` | text | typed | line schema |
| 34 | Kids' food time | `menus.kidsFoodTime` | clock time or empty | typed or picked | body schema |
| 35 | Adults' food | `menus.adultsMode` (+ `adultsDiffer`) | own, same, none, unset | picked | body schema; dishes only with "own" |
| 36 to 39 | Adults' own dish: the dish, count, price each, note | `menus.adults[]` (same keys as 30 to 33) | as 30 to 33 | **POS menu** or typed | line schema |
| 40 | Adults' food time | `menus.adultsFoodTime` | clock time or empty | typed or picked | body schema |
| 41 to 44 | Bar drink: the drink, count, price each, note | `beo_bar_plans.items[]` | as 30 to 33 | **POS menu** or typed | line schema |
| 45 | Bar drink: who it is for | `items[].audience` | kids, adults, everyone | picked | line schema |
| 46 | Bar time | `beo_bar_plans.service_time` | clock time or empty | typed or picked | body schema |
| 47 | A dish's or drink's own serving time and group | `line.serviceTime`, `serviceGroup` | clock time; group name to 60 | typed | `servingRefusal` (`shared/beoServingTimes.ts`) |
| 48 | Setup: ready by | `beo_setup_plans.setup_tasks.readyBy` | clock time | typed or picked | body schema |
| 49 | Setup: who sets up | `…responsible`, `responsibleId`, `responsibleType` | words, or a person or department | **staff and departments**, or typed | body schema |
| 50 | Setup tasks | `…simplifiedTasks[] {itemLabel, notes}` | up to 100 | typed | body schema |
| 51 | Setup notes | `beo_setup_plans.setup_notes` | text to 8,000 | typed | body schema |
| 52 | Decoration | `core_events.decoration` | text to 8,000 | typed | body schema |
| 53 | Cake: type | `beo_kitchen_plans.cake_mode` | NONE, INTERNAL (ours), EXTERNAL (the family's) | picked | body schema |
| 54 | Cake: how many | `…cake_quantity` | 1 to 99 | typed | body schema |
| 55 | Cake: time | `…cake_time` | clock time | typed or picked | body schema |
| 56 | Cake: notes | `…cake_notes` | text to 8,000 | typed | body schema |
| 57 | Cake: in the package | `menus.cakeIncluded` | on, off | switch | body schema |
| 58 | Slips time (a party with a package) | `beo_package_snapshots.slips_time` | clock time | typed | refused with no package |
| **PROGRAMME** | | | | | |
| 59 | Activity: name | `beo_entertainment_items.custom_name` | text 1 to 200 | typed | programme body; same-moment guard |
| 60 | Activity: time | `…start_time` | clock time or empty | typed or picked | programme body |
| 61 | Activity: note | `…notes` | text to 500 | typed | programme body |
| 62 | Activity: outside company | `…outside_company` | on, off | switch | programme body |
| 63 | Activity: people | assignment targets | staff, or a role with a count | **staff and roles** | on the park's staff list |
| 64 | Words on a moment the BEO makes (setup ready, guests arrive, drinks, kids' food, adults' food, cake, party ends) | `beo_timeline_step_words` | text to 500 per moment | typed | key must be a row the BEO makes |
| 65 | Hide or show a row | hidden keys | by key | switch | programme body |
| **NOTES** | | | | | |
| 66 | Requests and notes for the team (printed on the Staff BEO) | `core_events.special_requests` | text to 8,000 | typed | `notesPartBodySchema` |
| 67 | Reminders (not billed), one a line | `beo_event_billing.add_ons.partyDetails.items[]` (the old "POS line items") | up to 100, 500 characters each; an old price stays stored, is never shown and never billed | typed | same |
| 68 | Final message to the family (not printed) | `core_events.internal_staff_notes` | text to 8,000 | typed | same |
| **MONEY** (the rest is read from the POS) | | | | | |
| 69 | Deposit paid in cash or by transfer: amount and day (managers; only at a park where the POS does not take deposits) | `beo_event_billing.deposit_paid_amount`, `deposit_paid_at` | whole baht, a day | typed | never below what was paid by link and at the POS (`typedDepositProblem`, the server's save guard) |
| 70 | Payment by link: the amount asked | the deposit request; `beo_event_billing.deposit_amount` pre-fills it | whole baht | typed, then the send window | `depositRequestProblem` |
| **FAMILY LINKS** | no stored field: copy the WhatsApp message (a language chosen at copy time), copy the portal link, copy the RSVP link, send the menu link, reset the family's choices | | | | |

Not addable in the record's own windows, though the record shows it: **a show on the POS bill** from the park's entertainment list (`beo_entertainment_selections`). The Programme window adds only activities, which are never charged; a billed show comes from the older form, or from AI Fill.

## 3. TABLE 2: what AI Fill can reach, field by field

Two reads run for one fill. **Form read**: free text, the keys of `BeoFillSchema` (60 keys, `server/lib/aiFill.ts`); it feeds "Load into Editor" and back-fills a few fields of the review. **Matching read**: the `catalogue` section (167 key paths; every value wrapped as value, said, line, source), checked by `resolveCatalogueAnswer` (`server/lib/beoCatalogueFill.ts`); it feeds the review. "Approve" = `server/lib/beoAiApprove.ts`.

| # | Field | Key in the form read | Key in the matching read | What the code does with the value | Approve writes it? | Verdict |
|---|---|---|---|---|---|---|
| 1 | Party name | `event.title` (not used by the review) | none | Made by the app's own rule from the child's name and age, birthdays only; marked "the park's default" | yes, when it differs | fills, by rule, not read |
| 2 | Birthday child | `event.childName` | `event.childName` | The review takes the matching read's only | yes | fills |
| 3 | Age | none | `event.childAge` | whole number to 120 | yes | fills |
| 4 | Date | `event.eventDate`, `eventDateText` | `event.eventDate` | Must be a real day, else dropped. A date with no year is resolved by the model against today (a September confirmation read in December becomes next September). Shown beside the booked date | only when ticked | fills on a tick |
| 5 | Start | `event.startTime` | `event.startTime` | Form read is strict: "5:00 PM" kept as written fails the WHOLE form read, and the fill answers "could not be read" | yes | fills |
| 6 | End | `event.endTime` | `event.endTime` | End not after start refuses the approval | yes | fills |
| 7 | Room | `event.locationText` | `event.locationText` | Kept as typed words. Never matched to the park's rooms. The park's name in a message may land here | yes | fills (typed) |
| 8, 9 | Kids, adults | `event.numChildren`, `numAdults` | same | whole numbers | yes | fills |
| 10, 11 | Extra kids, extra adults expected | none | `event.expectedExtraKids`, `expectedExtraAdults` | Kept only when the family's own line (or a pasted text) writes the number; party types the POS settles only | yes | fills, under that rule |
| 12, 13 | Socks, socks note | none | `event.socks {value, note}` | one of three; note only with "other" | yes | fills |
| 14 | Booking name | `event.bookingName` | `event.bookingName` | matching read first, the form read where it is empty | yes | fills |
| 15 | WhatsApp | none | `event.whatsapp` | Kept only when every digit is in the line it names; offered beside the form's number | yes, when taken | fills |
| 16 | Calendar colour | none | none | | no | **never** |
| 17 | Party host | `team.partyHost` | `team.partyHost` | Matched in code to the park's employees: the same letters after case, spacing and a role word are set aside. A name in another script, or one that fits two people, is no match and is said so. Never a role or a login | when ticked | fills, exact name only |
| 18 | Second host | `team.entertainmentHost` | `team.entertainmentHost` | as 17, written as the backup employee | when ticked | fills, exact name only |
| 19 | Package | `partyDetails.packageName`, `packageBasePrice` (these go to the old POS name box only) | `package.templateId`, `said`, `chatPrice` | The model picks an id; the code only checks that id is in the list handed over (the park's active packages and those sold at every park). No name, alias or price match in code. No id: a "Not in the catalogue" line the reviewer keeps as Special requests text or leaves out. Price: the list's weekday or weekend price; the chat's is shown beside it | yes, at the list's price | fills **only when the park's list has it** |
| 20 | Add-on count | none | `addOns[].lineId`, `quantity` | exact id among the chosen package's add-ons, else "Not in the catalogue" | yes | fills |
| 21 | Add-on price | none | `addOns[].chatPrice` | shown beside the list's; "the catalogue's is kept" | no | **never** |
| 22 | Add-on billed or not | none | none | | no | **never** |
| 23 | "Other extra" name and price | none | none | | no | **never** |
| 24 | Park | none | none | The park a message names is not compared with the party's park | no | **never** |
| 25 | Allergies | `event.allergies` | `requests[]` of kind allergy | Added under what the box holds, each line once | yes, merged | fills |
| 26 | Kitchen notes | none | `kitchenNotes` | offered beside held text | yes | fills |
| 27 | No food for this party | none | none | | no | **never** |
| 28 | Set menu | none | `setMenu.templateId` | exact id; with none named, the matched package's own set menu | yes | fills |
| 29 | Kids' set-menu choices | none | `setMenu.choices[] {itemId, option}` | The option must equal a listed option (case and spacing aside), else it becomes a free kids' line "not in the menu". A choice said "for the adults" (word lists in English, Thai, Russian) becomes the adults' set line | yes, recorded as received | fills |
| 30 to 33 | Kids' extra dishes | `kitchenPlan.kidsMenu[] {itemName, quantity, notes, included, price}`: free text, not used by the review | `menuLines[] {productCode, itemName, menu, quantity, notInMenu, chatPrice, notes, option}` | The model picks a code by meaning; the code is accepted when a set menu or the park's POS menu holds it (exact, case aside). Otherwise a free line the reviewer must "Keep as a free line" or "Leave out"; approval waits for each. Price each: the chat's; else the POS's weekday price; a total for several is told apart by word lists and never written as a price each. Same code twice in one list becomes one line. A line the set menu already gives is removed | yes: an EXTRA at the price shown, approved for billing | fills |
| 34 | Kids' food time | `event.kidsFoodTime` | `event.kidsFoodTime`, or a timed step naming the food | | yes | fills |
| 35 | Adults' food | `kitchenPlan.adultsMode` | `event.adultsMode` | own, same, none. "none" beside an adults' dish is dropped. Offered, not applied, when the BEO holds another | yes | fills |
| 36 to 39 | Adults' own dishes | `kitchenPlan.adultsMenu[]` (not used by the review) | `menuLines[]` with `menu: adults` | as 30 to 33; lines that only repeat the kids' set menu are folded and said | yes | fills |
| 40 | Adults' food time | `event.adultsFoodTime` | `event.adultsFoodTime` | | yes | fills |
| 41 to 44 | Bar drinks | (in `kidsMenu` at best) | `menuLines[]` with `menu: bar` | A POS item made at the bar is always a bar line, whatever the model said | yes | fills |
| 45 | Bar drink: who it is for | none | none | The kids' table's juice and the adults' lemonade land in one bar list, "for everyone" | no | **never** |
| 46 | Bar time | `event.barServiceTime` | `event.barServiceTime` | | yes | fills |
| 47 | A dish's own serving time and group | none | none | | no | **never** |
| 48 | Setup ready by | `setupPlan.readyBy` | `setup.readyBy` | | yes | fills |
| 49 | Who sets up | `setupPlan.responsible` | `setup.responsible` | exact name to a person or a department, else the words as typed | yes | fills |
| 50 | Setup tasks | `setupPlan.simplifiedTasks[]` | `setup.tasks[]` | added to those held; the same words once | yes | fills |
| 51 | Setup notes | none | `setup.notes` | | yes | fills |
| 52 | Decoration | `event.decoration` | `requests[]` of kind decoration | one text | yes | fills |
| 53 to 56 | Cake type, count, time, notes | `kitchenPlan.cakeMode`, `cakeQuantity`, `cakeTime`, `cakeNotes` | `cake {mode, quantity, time, notes}` | "Not said" leaves the BEO's type | yes | fills |
| 57 | Cake in the package | `kitchenPlan.cakeIncluded` | `cake.included` | True only when words for "included" stand within 40 characters of "cake" in one sentence, or the matched package has a cake line; otherwise written as not included | yes | fills, guarded |
| 58 | Slips time | none | none | | no | **never** |
| 59 to 62 | Activity name, time, note, outside company | `shows[]`, `timeline[]` | `entertainment[] {templateId, name, time, note, outsideCompany, quantity, chatPrice}`, `timeline[]` | A show on the park's list becomes a show on the POS bill at the list's price plus an activity. **Every show not on the list is marked "Outside company"**, said or not. A timed step is put on a moment or made an activity (`placeStep`, word lists in three languages) | yes | fills |
| 63 | Activity: people | none | none | | no | **never** |
| 64 | Words on a moment | from `timeline[]` | from `timeline[]` | only where the moment has no words | yes | fills |
| 65 | Hide or show a row | none | none | | no | **never** |
| 66 | Requests and notes for the team | `event.specialRequests` | `requests[]` of kind special_request, plus kept "Not in the catalogue" lines | one text | yes | fills |
| 67 | Reminders (not billed) | `partyDetails.items[]` | `pos.items[] {description, included or extra, price}` | added to those held. **The price is stored, not shown in the record, never billed** | yes | fills (words only) |
| 68 | Final message to the family | `event.internalStaffNotes` | none | Inbox path: the team's confirmation word for word while the box is empty. **Pasted path: not written by Approve** | inbox only | fills on the inbox path only |
| 69 | Deposit paid | `partyDetails.prepaymentReceived`, `depositReceived`, `depositWords`, `depositDate` | `deposit {amount, paid, date}` | A paid claim is shown ("Payment claimed in chat") and by rule never written | no | **never**, by rule |
| 70 | Amount asked | `partyDetails.depositRequested` | `deposit.amount` with `paid: false` | | yes (`deposit_amount`) | fills |

**Written by AI Fill with no field in the new record** (shown, if at all, under "From older boxes"): POS name (`pos.name`), POS notes (`pos.notes`), the Activities text (`requests[]` of kind activity), a cake price (`cake.price` to `menus.cakePrice`; the POS never charges it), a show on the POS bill.

**How a value is matched to each list**

| List | Who matches | How | Languages | When nothing fits |
|---|---|---|---|---|
| Packages (with day prices) | the model, by meaning | the code checks the id exists; never by name, alias or price | names in English only | "Not in the catalogue": keep as Special requests text, or leave out |
| Package add-ons | the model | exact id among the chosen package's add-ons | English names | "Not in the catalogue" |
| Set menus and options | the model | exact id; option by normalised equality | options with one shared POS code are told apart by words (Latin script); a Thai or Russian chat is asked "Which option?" | a free kids' line |
| POS menu (134 items at Robinson Chalong, 142 at Central Floresta) | the model | handed code, name, category, station. **No prices, no Thai or Russian names.** The code accepts any code a set menu or the POS menu holds | English names | free line "not in the menu": keep or leave out |
| Entertainment (19) | the model | exact id; "outside company" overrides a match | English names | an activity marked Outside company |
| Staff, departments | the code, after the read | exact name after normalisation | another script is no match | said in the review, nothing assigned |
| Rooms | nobody | | | typed words |

Three verified weaknesses of that matching:
- **Price is never used, yet it is the best clue.** In m1, 11 of 17 dish and drink lines are on Robinson Chalong's POS menu at exactly the message's price (400, 180, 175, 220, 515, 560, 175, 425, 425, 580, 155). The model sees no price, so it cannot tell "Waffle" (180) from "Waffles" (255), or the smoked salmon pizza (560) from the smoked salmon side (115).
- **Set menus, their POS codes and the entertainment list are handed over for the whole park group, not the party's park.** At Robinson Chalong the `food` list is 10 codes, all Central Floresta's (CF-…), and the rule names `food` first. A Robinson dish can be coded CF-24 instead of RC-23, and Approve accepts it (a `food` code is not checked against the park's POS menu).
- **Test leftovers are in the list.** Central Floresta's POS menu holds a "Party menu" group: four ZZ TEST items and "7 balloons" at ฿350. A message's seven balloons that come with the package could be matched to it as a charged kids' extra.

## 4. The 14 places a value is lost without the reviewer seeing it was in the message

| # | Where | What happens |
|---|---|---|
| 1 | No coverage check anywhere | The review shows only what was placed. Nothing lists the message's lines that were not |
| 2 | `ai-routes.ts` 492 to 495, editor 2154 to 2160 | The matching read fails or is unreadable twice: no review; the old free-text preview opens with no word on screen |
| 3 | `beoCatalogueFill.ts` 915 to 930 (`readOne`, `readMany`) | An entry off its shape is dropped whole: `"line": 0` (the format's own placeholder; the reader wants 1 or more), a count of 0, a fraction or "2 decanters", a price written "400 baht" (the cleaner knows THB, บาท, руб, бат, not "baht"), a list other than kids, adults, bar, a request kind outside the four |
| 4 | `ai-routes.ts` 273 to 277, 456 | An answer in the wrong place is ignored: the matching read takes only the `catalogue` key. Staging's saved output format still describes the old top-level shape |
| 5 | `beoCatalogueFill.ts` 1151 to 1157 | Two dishes given the same POS code in the same list become one line, the later one |
| 6 | 1332 to 1354 | A kids' line the set menu already gives is removed with no notice (the adults' folds are said; the kids' are not) |
| 7 | 2821 to 2952 | A value in a sentence that asks a question is removed; "the review has no place for them"; a count in the activity log only |
| 8 | 1457, 1919 to 1922, 3136 to 3143 | Repeats removed: an Activities wish naming only shows; a free-text request "covered" by any other request by substring |
| 9 | `placeStep` 1768, 1819 to 1826 | A timed step naming a moment or a show that already has a time adds nothing; a second time for the same moment vanishes |
| 10 | 1447 to 1450 | A deposit with no amount is dropped ("received on 5 September" alone); there is one deposit only, so a second amount is lost |
| 11 | review and `approveBodyOf` | A price the chat names is not carried: for a show the list lacks (never shown, never sent), for a "Not in the catalogue" line (text only), for a reminder (stored, hidden). A show's count becomes the note "Quantity 14" at the list's price for one |
| 12 | `detailsFromFill` 3083 to 3214 | What only the form read caught (dishes, cake, deposit, counts, the child) never reaches the review: only names, setup, the POS box, requests and times are back-filled |
| 13 | `readMany` caps | Beyond 100 dishes, 60 requests or steps, 50 tasks or POS items, 30 shows: dropped |
| 14 | `beoFillWording.ts` | Note parts and words on a moment "that say nothing new" are left out with their entry |

Not silent, but total: the form read is all-or-nothing (one value off its format answers "The AI's answer could not be read, so nothing was filled in", even when the matching read succeeded); a cut-off or refused answer reads the same way.

## 5. What the review asks of the reviewer for a message like m1

Approval is blocked until every free line is decided. For m1 at Robinson Chalong, at best 11 lines match the POS menu and 6 do not (fruit skewers twice, three juice decanters, the lemonade decanter): six "keep or leave out" presses, plus the entry tickets, table deposit, cake fee and workshop as POS items to check.

## 6. TABLE 3: what a confirmation holds, and where it goes today

| # | Kind of line (which message) | Where it goes today | Home? |
|---|---|---|---|
| 1 | Child's name, age, the date with no year (all) | fields 2, 3, 4. The date needs a tick; an old confirmation tested now resolves to next year | yes |
| 2 | The park named (m1, m3) | nothing compares it with the party's park; may be typed into Room | **nothing fits** |
| 3 | Guest counts (all) | 8, 9 | yes |
| 4 | Start time, also as "5:00 PM", "11:00 AM" (all) | 5. Kept as written by the model, it fails the whole form read | yes, fragile |
| 5 | Schedule lines: food and drinks, the show, the workshop, the cake (m1, m2) | food and bar times 34, 46; the show's time 60; cake time 55 | yes |
| 6 | Kids' table, dishes priced "2 × 400 = 800" (m1) | kids' lines 30 to 33 with a POS code and the unit price | yes for the dish, count and unit price |
| 7 | Adults' table, priced the same way (m1) | adults' lines 36 to 39; Adults' food = Own menu | yes |
| 8 | The line's own total and each table's subtotal (m1) | no key; never checked against the lines | **nothing fits** |
| 9 | Dishes the POS menu lacks: fruit skewers, chicken satay, fruit plate (m1, m3) | a free line "Not in the menu", kept only on a press; with no price in the message it is "no price yet, not charged" | partly |
| 10 | Drinks by the decanter, with the size (m1, m3) | a bar line. Robinson Chalong's POS menu has kids' juice at ฿50 and no lemonade: a mismatch with the chat's price typed over, or a free line. The unit (decanter, 1 litre, 750 ml) has no key | partly |
| 11 | Which table a drink is for (m1) | field 45, which AI Fill cannot fill | **not filled** |
| 12 | A dishes list with no prices, paid from a credit (m3) | kids' lines at the POS's own prices | yes |
| 13 | Menu total, the food credit and its arithmetic, the grand total (m1, m3) | no key. At best POS notes (an older box) | **nothing fits** |
| 14 | Entry tickets per adult and per child (m1) | no ticket line in the BEO. With a package the POS bills guests from the counts and the package's own prices; with no package there is no party bill. Lands as a reminder, not billed | **nothing fits** |
| 15 | The after-17:00 ticket promotion credited to food, plus one more child (m3) | no promotion, no ticket, no credit field | **nothing fits** |
| 16 | Table reservation or table deposit credited to food (m1, m3) | The system's only home is a package add-on that carries food credit ("Reserved table for adults" 5,000 on the Central Floresta package; "Private Zone" 3,000 on After School). With no package there is none. It may also be read as THE deposit | **nothing fits at Robinson Chalong** |
| 17 | A second "deposit": the food deposit (m1) | one deposit only | **nothing fits** |
| 18 | Cake service fee for the family's own cake (m1, m3) | Cake type "the family's own" fits. The fee goes to a cake price the record does not show and the POS never charges, or to a reminder | type yes; **fee: nothing billed** |
| 19 | A paid workshop priced per child (m1) | the entertainment list has "Make & Take Workshop" from ฿100 a piece: written as one show at ฿100 with "Quantity 14" as a note. On a package party the nearer home is an add-on with a count | **the count times the price has no home** |
| 20 | A paid game at a flat price (m3) | "Zombie game" ฿4,000 a session on the list: a show on the POS bill and an activity with no time | yes |
| 21 | The package and its price (m2) | field 19, when the party's park sells it. Robinson Chalong: no | yes at Central Floresta, **no at Robinson Chalong** |
| 22 | "The package includes" list (m2) | comes with a matched package; otherwise reminders | with the package only |
| 23 | A character show that comes with the package (m2) | No key says "our own show, in the package". Matched to a list line it is billed at the list's price; unmatched it is marked "Outside company" | **wrong either way** |
| 24 | "The children's menu has been chosen and pre-ordered", no dishes (m2) | the set menu comes with the package, choices unchosen | partly |
| 25 | "No pre-order for the adults, they order on the day" (m2) | Adults' food has Own, Same as kids, None: none says this. The words go to requests | **nothing fits** |
| 26 | "Tea is ordered on the day", "drinking water is free" (m1) | free text: Requests, Kitchen notes or POS notes, as the model chooses | a note only |
| 27 | Balloons, their number and colour (m2) | Decoration text | a note only |
| 28 | Cake brand and flavour (m2) | cake type and cake notes. The park keeps cake flavours as two set menus ("Cake under 10 kids", "Cake over 10 kids"), and a party holds one set menu | notes only |
| 29 | Deposit received on a date, no amount (m2); with an amount (m1) | no amount: dropped. With one: shown as a claim, never written; a manager records it in Money or at the POS | by rule, not filled |

## 7. Plain answers

### 7.1 How the model is called
- **Model:** `claude-opus-5`. The code default (`server/lib/anthropic.ts`); `ANTHROPIC_MODEL` is not set on oto-app-staging or oto-app-production. The park group's saved model setting holds an OpenAI name, which the code discards. It is not the current Opus: Anthropic's reference lists `claude-opus-5-5` as the current one, at a lower price.
- **Settings sent:** `messages.create`, not streamed; one system text and one user message; `max_tokens: 16000`. No temperature (this model refuses it). No `thinking` setting, and on this model thinking is then on by default. No effort setting. No tools, no prompt caching. SDK `@anthropic-ai/sdk` ^0.129.0. The answer's stop reason is never read.
- **Output:** free-form JSON in prose. The prompt ends "Return ONLY a valid JSON object"; code strips fences, tries the text from the first `{` to the last `}`, then checks it with zod. **No schema is enforced by the API**, though the API offers one.
- **Reads per fill:** two calls in parallel for a party at a park. Form read: 60 keys, strict, all-or-nothing, not asked again. Matching read: 167 key paths, lenient entry by entry, asked once more when unreadable. So 2 calls, at most 3. The two answers are not reconciled.
- **Prompt length, measured with the app's own builders on staging's lists:** form read about 10,600 characters of system text (about 3,000 tokens); with the built-in texts 15,200. Matching read about 57,600 characters at Robinson Chalong and 59,700 at Central Floresta (about 16,000 tokens): the lists 21,000 to 23,000 (the POS menu table 6,600 to 7,200), the matching rules and formats 17,400, the generated "fields the app requires" block 14,400. Then the message (at most 20,000 characters pasted, 40,000 of a conversation).

### 7.2 Is the park's catalogue given to the model?
Yes, to the matching read only, as one JSON block in the system text:
- packages: id, name, kids and adults included, hours, weekday and weekend price, set menu id, each line with its id and, for an add-on, its price. Active packages of the party's park and those sold at every park;
- set menus: id, name, items with ids, options, POS codes. **All the park group's active set menus (10), not the park's;**
- entertainment: id, name, category, minutes, price, unit. All 19;
- food: the POS codes the set menus name (10, all Central Floresta's);
- the POS menu as a table: code, name, category, station. **No prices.**

Not given: staff and roles, rooms, and the BEO as it stands (only the form read gets the existing form).

### 7.3 What the per-park-group settings can override
Five keys: `ai_event_extraction_model`, `ai_event_extraction_advice`, `ai_event_extraction_output_format`, `ai_beo_parsing_advice`, `ai_beo_parsing_output_format`. A saved advice or format **replaces the built-in text whole**. They cannot change: the generated key list, the deposit rule, the question rule, the catalogue rules and format, the "today" line, the answer cap.

**Staging (names and state only, no content):**

| Setting | Saved? | Last saved | Against the built-in |
|---|---|---|---|
| `ai_event_extraction_model` | yes | 30 Apr 2026 | an OpenAI model name; discarded, the default model runs |
| `ai_event_extraction_advice` | yes | 1 May 2026 | differs (1,257 against 1,280 characters) |
| `ai_event_extraction_output_format` | yes | 1 May 2026 | differs (2,006 against 1,897) |
| `ai_beo_parsing_advice` | yes | 1 May 2026 | **differs: 1,009 against 4,506 characters.** It names none of: shows, adultsMode, kidsFoodTime, allergies, catalogue |
| `ai_beo_parsing_output_format` | yes | 1 May 2026 | **differs: 1,846 against 2,948.** It names none of: shows, adultsMode, kidsFoodTime, allergies, eventDateText, depositWords |

So on staging the built-in BEO advice never reaches the model: the adults' food rule, the shows rule, the timeline rule, the allergies rule and the 24-hour rule are absent from both reads. Only the generated key list and the appended blocks carry them in part. The ten invented chats of the earlier proofs were run on staging under these saved texts.

**The live app:** not read. The rows' dates are before this project began, so they came with the live app's data and the live app very likely holds the same rows: an inference to confirm. Also verified: oto-app-production runs commit 5a19e0803, whose four AI Fill server files differ from main by 1,032 added and 172 removed lines (an older AI Fill). Staging runs 3836b159b, whose AI Fill files are identical to main.

### 7.4 What limits the answer's length; can a long message be cut off?
- The cap is `max_tokens: 16000` per call, and on this model **thinking and the answer share it**.
- For m1 (17 dishes) the matching read's JSON is about 6,000 characters, roughly 2,500 to 3,500 tokens (my estimate): it fits. Thirty dishes roughly doubles the dish part: still under the cap alone, but a long think can cut it off.
- A cut-off is not recognised: the stop reason is not read, the JSON does not parse, the fill says "could not be read". The matching read is asked once more with the same prompt and cap, then gives up silently (section 4, place 2). The form read is not asked again: the whole fill fails.
- Other limits: pasted text 20,000 characters (refused above); a conversation 40,000 (oldest lines left out, and said); the entry caps of place 13; a text field over its length drops its entry (matching read) or fails the read (form read).

## 8. Why it is lacking like this (causes, in order of weight)

1. **Built and proved on invented chats about package parties.** The proofs used ten invented short chats and judged where times and shows land. No real confirmation with prices was ever in the test set. Robinson Chalong's real confirmations are priced quotes for parties with no package, a shape neither the BEO nor the fill's format has keys for.
2. **No single definition of what can be filled.** The field list lives in four places that drifted: the older form, the new record's windows (70 fields), the two prompt formats (60 and 167 keys), the approval body. The fill still writes five old boxes the record dropped and cannot reach 12 of its fields.
3. **The model call is unconstrained and unobserved.** Free JSON, no enforced schema, two reads never reconciled, a lenient reader that drops silently beside a strict one that fails totally, no stop-reason check, thinking sharing the cap, and old saved instructions replacing the built-in ones.
4. **Matching is left to the model with thin list data.** No prices and no other-language names on the POS menu; lists not narrowed to the park; no deterministic match by normalised name, alias or price; the code only checks that an id exists.
5. **No account of what was not placed.**
6. **The park's own lists are incomplete at Robinson Chalong**: no birthday package, no add-on for a table reservation with food credit, an extra child or a cake fee; no POS item for a decanter of juice, fruit skewers, chicken satay or a fruit plate.

## 9. Files

- Worktree (unchanged, branch `qa/ai-fill-diagnosis-a-20261204` at origin/main 06ddc1879): `C:/oto-lanes/ai-fill-diagnosis-a-20261204`
- Code read: `C:/oto-lanes/ai-fill-diagnosis-a-20261204/apps/oto-app/server/lib/aiFill.ts`, `…/server/ai-routes.ts`, `…/server/lib/beoCatalogueFill.ts`, `…/server/lib/beoAiApprove.ts`, `…/server/lib/anthropic.ts`, `…/server/lib/beoFillTillMenu.ts`, `…/server/lib/beoPartBodies.ts`, `…/server/beo-part-routes.ts`, `…/shared/beoAiFill.ts`, `…/client/src/components/beo/beo-ai-review.tsx`, `…/client/src/lib/beo-ai-review.ts`, `…/client/src/components/beo/record/` (windows and panes), `C:/oto-lanes/ai-fill-diagnosis-a-20261204/packages/shared/src/party-settlement.ts`, `C:/oto-lanes/ai-fill-diagnosis-a-20261204/docs/progress/plans/beo-redesign-20261130/PART_ROUTES.md`
- Staging read (lists and setting states; no customer data, no setting content): `C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/diag-a/out/staging-read.json`
- Prompt sizes and the two key lists: `C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/diag-a/out/prompt-sizes.json`
- Read-only scripts: `C:/Users/waqar/AppData/Local/Temp/claude/9d4c56906b777e8e/317fcfce-2754-44c9-bec5-9a762ab18d03/scratchpad/diag-a/scripts/read-staging.mjs`, `…/scripts/read-model-env.mjs`, `…/scripts/measure-prompt.mts` (run with the installed lane `C:/oto-lanes/codex-deposit-910-20261114`, same commit; nothing written there)
- The three messages were read in place and not copied.

## 10. For the lanes that run the messages

- Run m2 on a party at Central Floresta as well as at Robinson Chalong: the package can only match at Central Floresta.
- A September date with no year resolves to September 2027 today; the deposit's date to 2026. Expect the "not the same day" notice.
- Watch for: Central Floresta POS codes (CF-…) on a Robinson Chalong party; "7 balloons" matched as a charged dish; the character show marked "Outside company"; the workshop written at ฿100 with "Quantity 14"; juice decanters matched to the ฿50 glass; the review not opening at all (place 2); the "could not be read" answer when a time is kept as "5:00 PM".
- Staging's saved advice and format are in force for every run there; a run under the built-in texts needs those two rows cleared, which this lane did not do (never change the park's settings).
