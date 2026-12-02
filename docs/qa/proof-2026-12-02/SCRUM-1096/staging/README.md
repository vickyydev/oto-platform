# SCRUM-1096 staging proof, 2 December 2026

Story D of the BEO redesign, its server part (D1 to D3): the party's programme is one list, in
time order, with one row per moment, and the Programme window's one Save adds activities, words
and hidden rows without storing anything twice. Proved on oto-app-staging running
`f64f345a287322c9bac0899be8bea1a97f00fd6d` (the app's own runtime answer, read before any step;
it is the head of the story's ten commits).

**The release.** Deploy `dep-dc7pjlrm8hqs73d7k560`, live at 04:11:14 UTC (11:11 at the park).
The story has no migration: the pre-deploy's migrator said `otoapp is up to date — 63
migration(s) already applied` (`release-log.txt`).

**How.** `driver.mjs` signed in through the launcher as the staging admin (credentials only
through `need()`; the staging manager login is refused inside the HR app) and opened the HR app
in Chrome (Playwright). The Programme part has no screen yet (D4 and D5 draw it, in the client
lane), so the new routes were called with `fetch` from the signed-in page, with the cookies the
app itself uses; the harness drew the request and the answer in a panel over the page, on an
opaque backdrop, and took the picture. The panel is the harness's, not the app's. Steps are in
`steps/`, taken one at a time, each picture looked at before the next step;
`attempt-01/receipt.json` holds what each step read and every write the page made (method and
status). The account's name is masked in every picture and replaced by a label in the receipt.

**The party.** "ZZ TEST Mila turns 6" (Saturday 12 December 2026, 14:00 to 17:00, Central
Floresta), invented data only. It held only "Guests arrive" and "Party ends", so step 1b put the
moments the proof needs on it first, with invented values and no dish, no price and no money:
the kids' food and the bar at 14:45 and the family's own cake at 16:00, through story A's
Food & Drinks part route. Step 10b put them back.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 1 | `GET …/beo/programme` | 14:00 Guests arrive, 17:00 Party ends; nothing hidden; the version is the Programme part's | `p1-programme-before.png` |
| 1b | Food & Drinks part: kids' food and bar at 14:45, own cake at 16:00 | the list: 14:45 "Food and drinks: kids' menu, bar" as one row standing for two stored rows, 16:00 Cake moment | `p1b-setup-food-and-cake.png` |
| 2 | `PUT …/beo/programme`: new activity "ZZ TEST Magician" at 15:00, outside company, 2 × Party Host, a note; its id minted on the device | 200, `changed: ["activities"]`; the row reads "15:00 ZZ TEST Magician · Outside company · 2 × Party Host · ZZ TEST photo after the show" | `p2-magician-added.png` |
| 3 | The same body sent again (same device id, same version) | 200, `changed: []`; one stored activity under that id, one row | `p3-resend-stored-once.png` |
| 4 | New activity "Birthday cake" at 16:00 | **409 `BEO_PROGRAMME_SAME_MOMENT`**, "This is already "Cake moment" at 16:00.", `key: "cake"`; the version unchanged, nothing added | `p4-cake-guard-409.png` |
| 5 | Words "ZZ TEST photo zone, free play" on Guests arrive | 200, `changed: ["stepWords"]`; "Guests arrive · ZZ TEST photo zone, free play" | `p5-words-on-guests-arrive.png` |
| 6 | The list beside today's timeline (`GET …/timeline/built`) | one row per moment: no words twice at one minute, the kids' food and the bar one row at 14:45 (two stored rows, each with its own tick); today's timeline still lists them as two steps, unchanged | `p6-one-row-per-moment.png` |
| 6b | Hide "Drinks" (one key of the joined row), read its record, show it again | hidden: the 14:45 row reads "Kids' menu served", "Drinks" listed apart with its stored row kept; the record says `"Drinks" hidden from the timeline`; shown again: the joined row as before, two stored rows | `p6b-hide-show-one-key.png` |
| 7 | A Save with the version read at step 1b | **409 `BEO_PART_CHANGED`**, part `programme`, "Changed by [name] at 11:14"; the version unchanged, the cake row without the words | `p7-old-version-refused-409.png` |
| 8 | Today's side-sheet editor opened on the party, no Save | its Entertainment Acts list "ZZ TEST Magician" at 15:00 with "2 × Party Host" and the note; "The timeline as saved" lists 14:00, 14:45 (two), 15:00, 16:00 as before | `p8a-old-editor-acts.png`, `p8b-old-editor-sheet.png` |
| 9 | The party's page with today's Day-of view, no tick | its Timeline has the five steps, "ZZ TEST Magician · 2 × Party Host" at 3:00 PM among them; the words on Guests arrive are not shown there yet (D5 switches the Day-of view to the one list) | `p9a-day-of-timeline.png`, `p9b-day-of-page.png` |
| 10 | `PUT …/beo/programme`: the activity removed, the words cleared | 200; the list reads as at step 1b; the Programme version as at step 1b | `p10-programme-put-back.png` |
| 10b | Food & Drinks put back as read before step 1b | the list reads as at step 1; all four part versions (Event, Food & Drinks, Notes, Programme) equal step 1's; the stored timeline holds only Guests arrive (`steps/10c-stored-rows.js`) | `p10b-left-as-found.png` |
| 11 | The Activity Logbook, searched "ZZ TEST Mila" | three "BEO Programme Changed" rows (add, words, clean-up): the second send of step 3 and the two refused Saves wrote none; the hide and the show have their own rows | `p11-logbook.png` |

**Left as found.** Every part version of the party equals the one read at step 1, and no test
activity, word or stored row is left. The Activity Logbook keeps the records of this proof.

**One retry.** Step 8's first run looked for the activity's name in the editor's input boxes
and stopped (the name shows as text until clicked); nothing was written by it. The step was
corrected to read the act's text and time box and run again; `receipt.json` keeps the first
failure.
