# SCRUM-1099 staging proof, 2 December 2026

Story G of the BEO redesign: AI Fill puts the times and an outside company's show in their place.
Proved on oto-app-staging running `4b32fb5818d7e5ba9dba5e5a29ce704af9d86c1a` (the app's own
runtime answer, read before any step; it is the head of main with the story's 32 commits).

**The release.** Deploy `dep-dc81t7jm8hqs73duq3a0`, live at 13:38:52 UTC (20:38 at the park). No
migration: the story stores nothing new (every table it writes exists since app migration 0064).

**Before the release, read only.** `read-prompt-from.mjs` read the `beo_ai_fill` rows of the last
30 days through the app's Activity Logbook route: 169 rows; 121 say the park's saved advice and
saved output format replaced the built-in ones with the app's required-fields block appended (the
latest, 09:12 UTC today, among them), 2 the same without the block (older), 46 no prompt record.
So the staging park uses its saved format, and the new fields (food and bar times, the allergy,
the shows, the adults' mode) reach the model through the appended block, which is generated from
the schema. Printed: counts and prompt sources only, never a summary text or a name.

**The ten chats (G5).** `../ten-chats/run-chats.mjs after` ran the ten ZZ TEST chats of
`AI_FILL_TEN_CHATS.md` through AI Fill on the Mila party (13:39 to 13:42 UTC), before the browser
proof; nothing was approved. The summary is `../ten-chats/after-summary.json`; the before and after
tables and the verdict are in `AI_FILL_TEN_CHATS.md` section 4.

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only
through `need()`) and drove the HR app in Chrome (Playwright). Steps are in `steps/`, taken one at a
time, each looked at before the next; `attempt-01/receipt.json` holds what each step read and every
write the page made (method and status). Every staff or account name met is blacked out in the
pictures and replaced in the receipt; the events list behind the record and the account corner are
hidden. The only names in the pictures are the invented "ZZ TEST" ones.

**The party.** "ZZ TEST Mila turns 6" (Saturday 12 December 2026, 14:00 to 17:00, Central
Floresta, where the record is switched on). Found empty of what the chat brings: no allergy, no bar
time, the programme only Guests arrive and Party ends.

**The chat** (the plan's own): "ZZ TEST confirmation for Mila's 6th birthday party on Saturday 12
December, 14:00 to 17:00. Drinks at 14:30. A magician from an outside company (ZZ TEST Magic Co,
the family booked him themselves) performs at 15:00. One child is allergic to peanuts. Thank you!"

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 01 | The party, its BEO, its programme and the record switch read | as above; the adults' mode "same" (stored) | |
| 02 | The record opened | Allergy "Not recorded"; Programme: 14:00 Guests arrive only | `p1-record-before.png`, `p2-programme-before.png` |
| 03 | More, "Edit in the older BEO form", AI Fill, the chat pasted, Parse with AI | `POST /api/ai/parse-beo` 200; the review opens: Allergies "One child is allergic to peanuts" ("Added to the party's Allergies box. Nothing already there is taken away."); Adults' menu "Not chosen" ("the BEO keeps its own"); the Kids' food, Adults' food and Bar service rows always there, Bar service 14:30; the magician "Outside company", "Activity at 15:00", a Note box, "Add as an activity · Outside company" or "Leave out"; Programme "The chat gives no other moments" (no typed row) | `p3-ai-fill-pasted.png`, `p4-review-top.png`, `p5-review-kitchen-plan.png`, `p6-review-entertainment.png`, `p7-review-programme.png` |
| 03b | What a person does in the review: the show kept with "Add as an activity · Outside company"; its name, the model's whole sentence ("A magician from an outside company (…) performs at 15:00"), shortened to "Magician"; the Child row, which proposed the chat's "Mila", set back to the party's invented "ZZ TEST Mila" | Approve and create enabled | `p7b-review-show-kept.png` |
| 04 | Approve and create | `POST …/beo/ai-fill/approve` 200, `written`: allergies, event, bar time, one outside show; toast "Saved: the event's details (name, counts, times), the allergies, the bar and the programme." Read back: Allergies box "One child is allergic to peanuts" (allergy "recorded"); bar 14:30; the programme **14:00 Guests arrive · 14:30 Drinks · 15:00 Magician (Outside company, its note) · 17:00 Party ends**; no typed timeline row; the Event and Notes parts unchanged (same versions) | `p8-approved-older-form.png`, `p9-record-after.png` (Allergy in the summary bar; Programme: Drinks Service 14:30 "Bar time, in Food & Drinks", Magician 15:00 "Outside company", "Not on the POS bill"), `p10-record-food.png` (Allergy at the top; "Bar, served 14:30") |
| 06 | The test values taken off: Food & Drinks (`PUT …/beo/parts/food`: Allergies emptied, bar time cleared), Programme (`PUT …/beo/programme`: the Magician removed) | both 200; read back as found in step 01 on every field compared (allergy, bar and food times, adults' mode, requests, activities, child, title, guests, times, cake, the programme rows; Event and Notes versions the same) | |

**Left as found.** The party holds what it held at step 01. The approval's and the reads' activity
rows (`beo_ai_fill`, counts only) stay, as every AI Fill leaves them. The browser's session was
signed out of the app and the launcher.

**Not shown here, covered by the checks:** Load into Editor now writes the programme only with the
side sheet's Save (`tests/beo-timeline-stopgap-ui.check.ts`, checks 4 to 6); a chat's adults' mode
that differs from one the BEO holds is offered, never applied (`tests/beo-fill-approve-places.check.ts`);
a step naming only a moment at another time adds no row (`tests/beo-fill-times.check.ts`).
