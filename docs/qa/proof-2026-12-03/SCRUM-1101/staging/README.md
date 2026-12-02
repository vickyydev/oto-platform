# SCRUM-1101 staging proof, 3 December 2026

Story I of the BEO redesign: New Event asks the start time and opens a new party's steps (Event,
Food & Drinks in five parts, Programme, Notes, Review), each step saving its own part, then Finish
and the record. Proved on oto-app-staging running `2f1e8d5f31e97b179c3788af383307789d1a4386` (the
app's own runtime answer, read before any step; the head of main with the story's 19 commits).

**The release.** Deploy `dep-dc877f6k1f9s73fs0p30`, live at 19:41:49 UTC on 2 December (02:41 on
3 December at the park, outside party hours). Its pre-deploy ran the app's migrator:
`migrate: applied 0066_beo_steps_release`, `otoapp now at 65 of 65 migration(s)` (`release-log.txt`).
0066 stamped every party whose steps were open, so every party that existed at the release opens as
the record (R2): the ZZ TEST Mila party was already stamped by 0064 and reads the same before and after.

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only
through `need()`) and drove the HR app in Chrome (Playwright). Steps are in `steps/`, sent one at a
time and looked at before the next; `attempt-01/receipt.json` holds what each step read and every
write the page made. Every staff or account name met is masked in the pictures and replaced in the
receipt; the events list behind the record and the account corner are hidden. The only names in the
pictures are invented "ZZ TEST" ones. No till, no payment, no message, no print.

| Step | What was done | What was seen | Pictures |
|---|---|---|---|
| 01 | The parks, the record switch, the ZZ TEST Mila party and its steps read | switch on at Central Floresta only; Mila stamped (by 0064), `GET …/beo/steps` `open: false` | |
| 02 | Events, New Event, Birthday; Branch Central Floresta | **Start time** asked and empty, Children and Adults empty (no 10 and 5); Create with no start says "A party needs a start time" and sends nothing; with the title "ZZ TEST SCRUM-1101 Steps party", 19 Dec 2026, 15:00 and the child "ZZ TEST Nara", Create made the party (201) and **opened its steps on Event** ("Step 1 of 4", "0 of 4 parts done"); `GET …/beo/steps` `open: true`, nothing saved | `p01`, `p02`, `p03` |
| 03 | Event: end 17:30, 12 kids, 8 adults, a booking name; Next | one `PUT …/parts/event` 200, then Food & Drinks part 1 of 5; the allergy and kitchen notes typed; Next: one `PUT …/parts/food` 200, the summary's Allergy now the typed line; `GET …/beo/steps` `saved: [event, food]` | `p04` to `p07` |
| 04 | Left half way (to the events list), then the party opened again | back on Food & Drinks part 2 of 5, the first step not done. Next with nothing changed sent nothing. On the adults' food "Same as kids" chosen and the page **reloaded** before any Save: back on that step with "Restore your unsaved changes from 02:43?"; Restore put the choice back; the reload sent nothing | `p08`, `p09`, `p10` |
| 05 | Adults' food (Same as kids), Bar 15:30 and our cake at 16:30 with a note, the setup's decoration and notes, the Programme (ZZ TEST Bubble games at 15:45), the Notes request; on Notes the stepper's Programme entry pressed with the request typed; Review | each Next one `PUT` of its part (food three times, programme once), all 200; the stepper entry **saved Notes first** (one `PUT …/parts/notes` 200) and then opened the Programme; Review shows the record's own parts with a Change link each and Finish | `p11` to `p16` |
| 05c | From Review, Food & Drinks' Change link; the setup given a Ready by time (14:30) | one `PUT …/parts/food` 200; Review's Food & Drinks shows the setup rows (ready by 14:30, decoration, setup notes) | `p16b`, `p16c` |
| 06 | The steps at 820 × 1180 and at 390 × 844 (nothing typed) | 820: the stepper a strip under the header, the facts a row, the step below (Event; Food & Drinks, which opened its part 5); 390: the party opens as the **record**, never the steps (D3), its Food & Drinks page with the saved values | `p17`, `p18`, `p19`, `p20` |
| 07 | Finish | one `POST …/beo/steps/finish` 200; the record opens with "Finished. The party's record is open."; every part holds what was typed (Event, Food & Drinks, the six-row Programme with 14:30 Setup ready, Notes); opened again it is the record; `beoStepsDoneAt` stamped, `GET …/beo/steps` `open: false` | `p21`, `p22-record-food`, `p22-record-programme`, `p22-record-notes` |
| 08 | The inbox's link (`?beo=<id>&fill=inbox`) on a second invented party in its steps ("ZZ TEST SCRUM-1101 Inbox link", made through New Event's own route) | today's editor opens over the steps first and runs its AI Fill, the steps wait under it ("AI Fill is reading the chat. The steps go on with its values when its review closes."); the AI Fill answered 409 `not_from_inbox` before any model call (the party has no chat); when the window closed the steps opened **on Event** | `p23`, `p24` |
| 09 | New Event at Robinson Chalong (switch off) | exactly as before: no Start time box, 10 children and 5 adults, 14:00; Create made the party (201), the toast, **nothing opens** | `p25`, `p26` |
| 09b | New Event with no park chosen (All Branches), then Cancel | the start time asked, no presets (a park opens the record; the review's point 2); nothing made | `p27` |
| 10 | Clean-up | the three invented parties deleted (204, read back 404), none left; the Mila party's part versions, steps stamp and allergy as in step 01; the switch as found (Central Floresta only); signed out of the app and the launcher | |

**The inbox's own path (a party booked from a chat) was not driven on staging.** The inbox's Book
the date now books only once the family's deposit is paid through the live payment gateway
(SCRUM-987, `apps/api/src/services/inbox/book-date.ts`), and staging takes real money, which a proof
may not pay; no invented conversation on staging has a party booked after this release. Step 08 shows
on staging what the steps do with the inbox's link; the app's own check shows a party booked from
the inbox end to end: `apps/oto-app/tests/beo-steps-ui.check.ts` check 8 ("booked from the inbox
(fill=inbox): today's AI Fill review runs over the steps first; closed, the steps open on Event with the
values it stored"), green in the landing's battery (11 of 11).

**Seen and noted (not changed, the existing rule).** A setup with decoration and setup notes but no
task and no Ready by time is stored with `setupRequired: false` (the part route's rule, the same as
today's editor: `server/beo-part-routes.ts`, `beo-event-editor.tsx`), so the record then says "No setup
for this party" although the notes are stored; with a Ready by time they show (step 05c). And a Change
link from Review keeps "Back to Review" only on the step it opened: moving to another part of Food &
Drinks with the stepper shows that step's own Next. Both are for the owner's list, not story I's.

**Writes made by this proof.** Through the pages: one party made by New Event at Central Floresta and
one at Robinson Chalong (`POST /api/admin/events` 201 each), the steps' part saves listed above, one
Finish, one AI Fill refused (409). Through the app's own routes: the inbox-link party
(`POST /api/admin/events` 201) and the clean-up (`DELETE /api/admin/events/:id` 204, three times). No
payment, no message to anyone, no print, no Close Day; production untouched.
