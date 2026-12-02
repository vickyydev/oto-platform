# SCRUM-1127 staging proof, 3 December 2026

The BEO record's finishing pass: the record's colours in the Programme part and its Edit Programme
window, three small fixes on the record (the closed payment link's hint, the figure column, the
set-menu banner's tint), and AI Fill's wording (short names, notes, quotes). Invented ZZ TEST data
only, at Central Floresta, where the record view is on. **Nothing was sent to anyone and no payment
link was made.**

**Two releases, two attempts.**

- `attempt-01`: oto-app-staging at `7d6ca5575b716156e402f74e0b32ad3987e7c9b7` (deploy
  `dep-dc86jt68bjmc73ck4jgg`, live 19:00 UTC, 02:00 at the park; the app's own runtime answer read
  before any step). Parts 1 and 2 proved here, and AI Fill's ten chats run once. That run found one
  thing to fix: the read now names a show in short ("magician"), and the rest of the chat's words
  for it, which lead its note, ended on the show's own time said again ("… performs at 15:00").
- The fix, `42f18cf88` (a note part that ends on its field's own time said again loses that time;
  a range's end stays) and its contract `6664330eb`, went through the gates again and to main.
- `attempt-02`: oto-app-staging at `7f5086733be634fe97f6281b722b584e2a0658d4` (deploy
  `dep-dc87e5t9fdbs73at1sfg`, live 19:56 UTC; it holds the fix and its contract, up to `6664330eb`, and the new party's
  steps of SCRUM-1101, landed in between). Part 3 proved again here.

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only through
`need()`) and drove the HR app in Chrome (Playwright). Steps are in `steps/`, sent one at a time,
each picture looked at before the next. A safety net aborted, before it left the browser, any page
request that was not a read, unless the step allowed that one path on the proof's own party; a POST
to a send path was never allowed. Over both attempts it caught nothing: no blocked write, no send
attempt. The page writes allowed were the AI Fill parse and the approval on the proof's own party;
the harness's own writes were the proof's party (made, its older typed row in attempt 01, its steps
finished in attempt 02, deleted). `attempt-NN/receipt.json` holds every read and request; names met
are replaced, and the pictures mask them.

**The parties.** "ZZ TEST Mila turns 6" (12 Dec 2026): its Programme window opened, typed in,
**cancelled** with Discard, never saved; its four part versions, allergy, steps and deposit state
read equal before and after. "ZZ TEST SCRUM-1127 finishing" (12 Dec 2026, made for each attempt,
deleted at the end of each: 204, then 404). "ZZ Test Child's 7th Birthday" (28 Nov, an inbox test
party): Money read only (its newest link expired), and its Food & Drinks window opened and cancelled.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 01 | Read the Mila party, the switch, the closed links and the set menus | switch on for Central Floresta only; one party with a closed link (expired), ten with a set menu | |
| 03 | Mila's Programme window at 1440 and 820: "ZZ TEST Magician" 15:00, Outside company; "Welcome balloons" 14:00; Cancel, Discard | the Magician's "Outside company · not on the POS bill" a neutral chip; "This is already "Guests arrive" at 14:00. Add your words to it?" an amber note box with its two answers; the rows from the BEO's own times untinted with their source line; every row 50 px at both widths, no chip cut by its box, no page wider than its screen; at 820, with a moment chosen and the offer showing, the window body scrolls (the chosen moment's panel sits under the list there) | `attempt-01/p01-mila-window-1440.png`, `attempt-01/p01-mila-window-820.png` |
| 03b | Mila on a phone (390) | the Programme page has no Edit on a phone (D3: changed on a tablet or computer), so no window there | |
| 04, 05 | The proof's party: AI Fill's C01 approved; an older typed "Drinks" at the bar's 14:30 added through the timeline route; the record's Programme part at 1440, 820, 390; Edit, the typed row chosen; Cancel | the outside Magician neutral "Not on the POS bill"; the typed "Drinks" an amber chip "Looks like a repeat of "Drinks"" in the part, the window row and the chosen panel's amber note box with Keep both and Remove this one; the BEO's own rows quiet; times in strong ink, Party ends plain; the window body did not scroll at 1440 | `attempt-01/p03-mine-programme-part-1440.png`, `attempt-01/p04-mine-window-repeat-1440.png`, `attempt-01/p05-mine-programme-part-390.png` |
| 06 | Money on the 28 Nov party, read only, 1440 and 390 | "Link expired · ฿5,000" and "The payment link ran out unpaid. Press "Ask for the deposit by link" to send a fresh one.", the name of the button under it; never "Request deposit"; no figure cut, no page wider than the screen; the deposit answer equal before and after (the first run compared the read's own time too and stopped after its pictures; corrected, run again) | `attempt-01/p06-money-closed-link-1440.png` |
| 07 | Its Food & Drinks window at 1440 and 820; Cancel | the set-menu banner amber ("waiting for the family's choices") as wide as its row (488 of 488 px, 740 of 740 px) with "Send the menu link" inside the tint; not pressed; part versions equal | `attempt-01/p07-food-window-banner-1440.png` |
| 04 (02) | AI Fill's C01 on the proof's party after the fix: the review, then Approve and create | the show "magician", Outside company, 15:00, its note "from an outside company (ZZ TEST Magic Co, the family booked him themselves)" (no time said again), the chat says quote its own sentence; approved: the bar 14:30, kids' food 14:45, the family's cake 16:00, the allergy, the Magician an Outside company activity, no typed row | `attempt-02/p02-ai-fill-review-show.png`, `attempt-02/p08-ai-fill-approved-programme-1440.png` |
| 08 | Clean-up | the proof's party deleted (204, then 404); Mila, the switch and the 28 Nov party as found; 0 send attempts, 0 blocked writes | |

## The ten invented chats, before and after

`ten-chats.mjs` ran the ten ZZ TEST chats of SCRUM-1099
(`../../../proof-2026-12-02/SCRUM-1099/ten-chats/chats.mjs`, unchanged) through AI Fill's pasted
path on the proof's own party, nothing approved. Before: SCRUM-1099's staging run of 2 December
(`AI_FILL_TEN_CHATS.md` section 4). After: attempt 02 (`ten-chats/attempt-02-summary.json`; attempt
01's run, before the fix, is `ten-chats/attempt-01-summary.json`).

| Id | Places (bar, kids, adults, shows, allergy, cake, typed rows) | Show's name, before → after | Its note, before → after | Quotes |
|---|---|---|---|---|
| C01 | as before | the whole sentence → "magician" | "ZZ TEST Magic Co, the family …" → "from an outside company (ZZ TEST Magic Co, the family …)" | each its own line |
| C02 | as before | Pinata (the list's) | none | adults' 15:30 quoted the first sentence → "served at 15:30"; the dishes as words on the kids' and adults' food left out (they repeat the menu) |
| C03 | as before | the whole Thai sentence → "มายากล" | "ลูกค้าจ้างเอง" → the chat's own words for the show, whole | the cake's words quoted the message's start → their own line |
| C04 | as before | the whole sentence → "аниматор" | "с 15:30 до 16:15; until 16:15" → "от сторонней компании «ZZ TEST …» с 15:30 до 16:15" | the cake's words quoted the message's start → their own line |
| C05 | as before | Bubble show (the list's) | none | own lines, as before |
| C06 | as before | none | the cake's words "family's own cake" left out (they repeat the cake's type) | own lines |
| C07 | as before | Face painting (the list's) | none | own lines |
| C08 | as before | "Фокусник от внешней компании" → "фокусник" | the whole sentence again → none | the kids' and adults' words quoted the first sentence → their own sentences; the cake's "from the park" left out |
| C09 | as before | Bubble show (the list's) | the cake's words "brought by the family", quoted "Family: Yes please!", left out | own lines |
| C10 | as before (one run of three read the adults' mode "own"; two none: the model's reading, not the guards) | Face painting, Outside company | "15:00-16:00 by an outside company (ZZ TEST …)", as before | Guests arrive's words quoted the message's first line → their own line |

**Counts.** Every value in the same field as SCRUM-1099's table in all ten; typed timeline rows 0
(0 before); each allergy once. Shows named by a whole sentence: 4 → 0. Notes or words that only
repeat their field: 7 → 0 (C04's "until 16:15", C08's note, C02's two dish words, C06's and C09's
cake words; C08's "from the park"). A note ending on its own time again: 1 in attempt 01 (C01) → 0.
Quotes from another line: 7 → 0.

**What still reads as written, on purpose.** Three notes keep the Outside company words or the
name's word inside the chat's longer words (C01 "from an outside company (…)", C03 the Thai words
whole, C10 "15:00-16:00 by an outside company (…)"): the rule moves the rest of the sentence to the
note and drops nothing. The read's own short names keep their case ("magician", "аниматор",
"фокусник"), as a free line keeps the family's words (SCRUM-903); a capital was tried and taken back
because it changed those words in older checks ("a magic show" read "A magic show"). Words on a
moment in the model's English for a Thai or Russian chat stay (PART_ROUTES 19.8).

**Not shown here, covered by the checks:** "On the POS bill" in green for a billed show, an
activity's amber "Not set", ฿1,250,000 drawn whole in the figure column at 1440, 820 and 390, a
refusal and "Changed by … at …" in the window (`tests/beo-record-panes-ui.check.ts`,
`beo-programme-window-ui.check.ts`, `beo-record-tones.check.ts`; the local pictures in
`../../proof-2026-12-02/SCRUM-1127/local/`). The Day-of view and the prints are unchanged.
