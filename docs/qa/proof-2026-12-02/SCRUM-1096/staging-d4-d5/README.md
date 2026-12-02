# SCRUM-1096 staging proof of the screens (D4 and D5), 2 December 2026

Story D of the BEO redesign, its client part: the record's Programme part and its window (D4), and
the Day-of view, the Staff BEO print and the calendar preview reading the one list (D5). Proved on
oto-app-staging running `acbce796bd017b5dfbc9996eeea64239054779d6` (the app's own runtime answer,
read before every step after the deploy; it is the head of the story's 23 commits on main).

**The release.** Deploy `dep-dc83lmu7bikc73ffksl0`, live at 15:39:07 UTC (22:39 at the park). The
story has no migration. Before the deploy the staging calendar of the day was read (step 00, at 22:14
at the park): one event today, an invented workshop at Central Floresta, 17:00 to 18:00, over; no
party running and none later. The plan's risk row asks for a deploy outside party hours: it was.

**How.** `driver.mjs` signed in through the launcher as the staging admin (credentials only through
`need()`) and drove the HR app in Chrome (Playwright), as a sales host would: the record's own Edit,
the window's own boxes and Save, the record's More > Day-of view, the record's own Print button, the
Events calendar's own preview. Steps are in `steps/`, run one at a time, each picture looked at before
the next step. `attempt-01/receipt.json` holds what each step read and every write (method, path with
ids replaced, status). Every staff or account name met is masked in the pictures and replaced in the
receipt; the role "Party Host" and every "ZZ TEST" value are invented or generic. The print is the PDF
the Print button opens, turned into a picture on this laptop; nothing went to a printer.

**The parties.** "ZZ TEST Mila turns 6" (Saturday 12 December 2026, 14:00 to 17:00, Central Floresta,
where the record is switched on), invented data only. It held only Guests arrive and Party ends, so
step 02 put the moments the proof needs on it through the Food & Drinks part route (no dish, no price,
no money): the kids' food and the bar at 14:45 and the family's own cake at 16:00. And an older party
made for this proof at Robinson Chalong, where the switch is off: "ZZ TEST SCRUM-1096 Chalong older
party" (13 December, 10:00 to 12:00), set up **before the deploy** with a step typed by hand, "Drinks",
at the bar's own minute (10:30) and ticked, as an older party's timeline can hold it.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 00 | Today's staging calendar, every park | one invented event, over; nothing running at 22:14 | none |
| 01 | Before the deploy: the Chalong party, its bar at 10:30, a typed "Drinks" at 10:30, ticked | today's Day-of view shows "Drinks Service" and the typed "Drinks" ticked; the one list of the release then running left the typed row out (the review's HIGH finding) | `p01-older-party-day-of-before-deploy.png` |
| 02 | After the deploy: Mila read as found; kids' food and bar at 14:45, own cake at 16:00 | 14:00 Guests arrive, 14:45 "Food and drinks: kids' menu, bar" (one row, two stored rows), 16:00 Cake moment, 17:00 Party ends | none |
| 03 | The record's Programme part; Edit | one row per moment; the window opens on its own read | `p02-record-programme-before.png`, `p03-window-open.png` |
| 03 | Add "ZZ TEST Magician" at 15:00, Who runs it "Outside company", then Party Host with + to 2, a note | "15:00 · ZZ TEST Magician", "Outside company · not on the POS bill", "2 × Party Host" | `p04-window-magician.png` |
| 03 | Add "Birthday cake" at 16:00 | "This is already "Cake moment" at 16:00. Add your words to it?" with Add these words / Keep as its own activity | `p05-window-same-moment-offer.png` |
| 03 | Add these words to "Cake moment" | no new row; the Cake moment's words "Birthday cake" | `p06-window-cake-words.png` |
| 03 | Words on Guests arrive: "ZZ TEST photo zone, free play" | in the chosen moment and under the row | `p07-window-guests-words.png` |
| 04 | Save | one `PUT …/beo/programme` 200; "Saved. The print and the Day-of view use this programme now."; five rows, one per minute, the Magician once, no "Birthday cake" row | `p08-record-programme-after-save.png` |
| 05 | More > Day-of view | the same five rows and words; Party ends has no tick; Guests arrive has no hide | `p09-day-of-timeline.png` |
| 05 | Add Step, "ZZ TEST balloons out", Enter, then a click on the heading | one `POST …/beo/timeline` 201, one stored row (16:15, after the last moment before the end) | `p10-day-of-step-added-once.png` |
| 05 | Tick the 14:45 joined row | two `POST …/timeline/:id/complete` 200, one per part; both parts done | `p11-day-of-joined-row-ticked.png` |
| 06 | The record's Print | the Staff BEO's Programme: the same six rows (the Day-of step among them), the same words | `p12-print-staff-beo-page1.png` |
| 07 | The Events calendar, the party's preview | the programme rows with the same words, in place of the Activities text | `p13-calendar-preview.png` |
| 07b | The record read again | the same six rows as the Day-of view, the print and the preview (`sameEverywhere` in the receipt) | `p15-record-after-day-of.png` |
| 08 | The Chalong party after the deploy (switch off): it still opens in the side sheet; its Day-of view; its Staff BEO | the typed "Drinks" still shown and still ticked, marked "Looks like a repeat of "Drinks". Both print until one is removed."; Party ends without a tick; the print lists both rows | `p14-other-park-day-of.png`, `p16-other-park-print-page1.png` |
| 09 | Clean-up | the joined row unticked (each part once), the Day-of step removed (204), the Magician removed and the words cleared through the Programme's Save, Food & Drinks put back; the Chalong party deleted (204, then 404) | none |

**Left as found.** Mila's programme rows, hidden rows, rows with no time and stored timeline rows equal
the read of step 02, and all four part versions (Event, Food & Drinks, Notes, Programme) equal step
02's. The switch lists Central Floresta only, as before. The Activity Logbook keeps the records of this
proof.

**Retries.** Step 07's first two runs waited for the party on the Events page, which had opened on its
board view; nothing was written by them. The step was corrected to press the Calendar tab and run again;
`receipt.json` keeps both failures.
