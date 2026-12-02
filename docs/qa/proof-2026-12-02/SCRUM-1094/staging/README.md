# SCRUM-1094 staging proof, 2 December 2026

Story B of the BEO redesign: a party's BEO opens as the read-only record (direction C) where its
park has the `beo_record_view` switch on. Proved on oto-app-staging running
`438fcb7a2151cb82886b11485aa023d253afe7be` (the app's own runtime answer, read before any step;
it is the head of the story's 25 commits on main). Release: deploy `dep-dc7rku6q1p3s73eg2im0`,
live at 06:31 UTC (13:31 at the park); no migration in this story.

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only
through `need()`; the staging manager login is refused inside the HR app) and drove the HR app
in Chrome (Playwright). The till was signed in on its own origin with the same admin at an
existing invented till, "ZZ TEST SCRUM-718 path". Steps are in `steps/`, sent one at a time and
looked at before the next; `attempt-01/receipt.json` holds what each step read and every write
the pages made. The events list behind the record and the account corner are hidden by a style;
the till's account name is masked. No real person's name, phone number or email is in a picture
or in the receipt.

**The switch is left ON for Central Floresta only** (the work order asks for it, so the owner
and the operations lead can open the record on staging). Head Office and Robinson Chalong stay
off. To switch it off: the HR app, Events, Event Settings, tab **BEO record**, the switch beside
"Oto Play Park, Central Floresta" (administrators only); or `PUT /api/beo/record-view` with
`{ "branchId": "<Central Floresta's id>", "on": false }`.

| Step | What was done | What was seen | Pictures |
|---|---|---|---|
| 1 | Read the ZZ TEST Mila party, its BEO, the POS's money and the switch | switch off everywhere (`parks: []`); the party has no package, so the POS answers `no_quote` "This party has no package in the OTO App, so it cannot be settled here" | |
| 2 | Event Settings, tab BEO record, Central Floresta switched on through the screen | `PUT /api/beo/record-view` 200; the read names Central Floresta only | `p01-settings-before.png`, `p02-settings-floresta-on.png` |
| 3 | The party opened from the Events list (`?beo=<id>`) at 1440 | the record, not the side sheet: header "ZZ TEST Mila turns 6", "Sat 12 Dec 2026, 14:00–17:00", "Birthday party · Upcoming · Added 2 Dec · Saved 11:15"; the five key facts; Event "1 open" (party host), Food & Drinks "1 open" (allergy not asked), Programme and Notes ✓; each part once | `p03-record-1440.png`, `p04-part-event-1440.png`, `p04-part-food-1440.png`, `p04-part-programme-1440.png`, `p04-part-notes-1440.png`, `p04-part-money-1440.png`, `p04-part-family-1440.png` |
| 4 | The same at 1180, 820 and 390 | 1180 the tablet frame; 820 the strip of parts and two-line key facts; 390 the phone's own overview with the phone rule, and its Food & Drinks page | `p05-record-1180.png`, `p05-record-820.png`, `p05-record-390.png`, `p05-record-390-food.png` |
| 5 | Money, the Mila party: the record's cells beside the POS party page (Events, 12 Dec) | record: Deposit and Still to pay "No quote from the POS" with the POS's reason; POS page: Total ฿0, Deposit paid −฿0, Outstanding ฿0, "Fully paid". Nothing is owed or paid on either; the record names why the POS has no figure instead of showing ฿0 (BUILD_PLAN 4.2, PART_ROUTES 14.5 point 7) | `p06-record-money-mila.png`, `p07-pos-party-page-mila.png` |
| 5b | For figures to compare: an invented party "ZZ TEST SCRUM-1094 money check" made at Central Floresta on 12 Dec with the park's "Birthday package, Central Floresta" applied; no payment | record: Still to pay **฿21,900** "From the POS at 13:35", Deposit "No deposit · None taken yet"; POS page: Total ฿21,900, Deposit paid −฿0, **Outstanding ฿21,900**. The two cells equal the POS's figures. A deposit figure can only come from a payment, so it is shown unpaid | `p06-record-money-package.png`, `p07-pos-party-page-package.png`, `p06b-package-party-event-1440.png`, `p06b-package-party-food-1440.png` |
| 6 | Event's Edit opens today's side-sheet editor over the record (R9); "ZZ typed, not saved" put into its title; the window made to come back twice (the browser's `visibilitychange` and `focus` events); closed with Escape, no Save | the typed title stays; no write was sent; the stored title is unchanged; the record reads the party afresh on close and again when the window comes back after | `p08-older-form-typing-kept.png`, `p09-record-after-close.png` |
| 7 | Party Details (`/core/events/:id`) | Edit BEO at the top for an administrator; the accordion item **BEO** with Event, Food & Drinks, Programme, Notes and Money read-only; no Family links | `p10-party-details-beo.png` |
| 8 | A second park with the switch off: an invented party "ZZ TEST SCRUM-1094 Chalong side sheet" at Robinson Chalong opened with `?beo=<id>` | today's side sheet opens, as before; no record | `p11-other-park-side-sheet.png` |
| 9 | Clean-up | both invented parties deleted (204, read back 404); the Mila party's four part versions, its steps stamp and its allergy read exactly as in step 1; the switch names Central Floresta only | |

**Reads while today's editor is open (step 6, timed again in `06b-reads-timed.js`).** While the
side sheet is open, each "come back" brings one `GET /api/events/:id/beo`: it is today's editor's
own deposit check (`readDepositAgain`, SCRUM-840), a plain fetch that reads only the deposit and
never refills the form, the same with the switch off. The record's own read of the BEO is held
while the sheet is open and resumes when it closes (the review's finding 1). With the party
unchanged on staging, the case where another person saves the party meanwhile is held by the
screen check `tests/beo-record-ui.check.ts`, not by this run.

**"Saved" time.** "Saved 11:15" on the Mila party and "Saved 13:35" on the package party are the
park's clock (the package party was made at 06:35 UTC); the "18:59" of the local run was the
laptop's database, not the app.

**Writes made by this proof.** The switch (step 2); the two invented parties, the package applied
to one, and their deletion (steps 5b, 8, 9, through the HR app's own routes); on the till, the
station chosen for the session, heartbeats, the inactivity lock, and one `settle/preview` (the
quote the party page reads; it writes nothing). No payment, no message, no Close Day.
