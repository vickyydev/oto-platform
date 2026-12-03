# SCRUM-1131 staging proof, 3 December 2026

A capital first letter on the short names AI Fill makes (the owner's ruling of 3 December:
"Capitalise AI Fill's short names ("Magician")? … Ok"). A name AI Fill makes for a show or an
activity starts with a capital letter, by Unicode's case rules (Thai has none); a line kept as the
family typed it is not changed. Invented ZZ TEST data only, at Central Floresta. **Nothing was sent to
anyone, nothing was approved, no payment link was made.**

**Release.** oto-app-staging at `ada0979fca739133fa90519972c82c74bfa052af` (deploy
`dep-dc8hoi6q1p3s73863sog`, live 07:41 UTC, 14:41 at the park; no migration); the HR app's runtime
answered `ada0979fc…` before any step (`attempt-01/receipt.json`).

**How.** `driver.mjs` (one Chrome through Playwright, made from SCRUM-1127's) signed in through the
launcher with the staging administrator (credentials only through `need()`); steps in `steps/`, one
at a time, each picture looked at before the next. A safety net aborted any page write the step had
not allowed; it caught none. The page writes allowed were the four AI Fill parses on the proof's own
party; the harness's own writes were that party (made, its new-party steps finished so it opens as
the record, deleted: 204, then 404, none left with its title). The first try at C01 stopped before
any write because a party made after SCRUM-1101 opens in its steps; step `01b` finished them.

**The party.** "ZZ TEST SCRUM-1131 names" (12 Dec 2026, 14:00 to 17:00, no phone, no chat, no
package, no money), made for this proof and deleted at its end.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 01, 01b | The proof's party made; its steps finished | made 201; steps finished 200 | |
| ten chats | `ten-chats.mjs`: SCRUM-1099's ten invented chats through AI Fill's pasted path on the party; C04 and C10 run twice more | see the table below | |
| 03 | C01 pasted in the older BEO form's AI Fill, Parse; closed without approving | the outside company's show "Magician" (was "magician"), the rest of the chat's words in its Note, the quote its own sentence | `attempt-01/p01-c01-review-magician.png` |
| 04 | C05, the same way | the family's own line "goody bags and goodbye" kept as typed, lower case; the park's list's "Bubble show" | `attempt-01/p02-c05-review-family-line.png` (the catalogue price masked) |
| 05 | C08 (Russian), the same way | the outside company's show "Фокусник" (was "фокусник"); the park's list's "Pinata" | `attempt-01/p03-c08-review-russian.png` (catalogue prices masked) |
| 06 | Clean-up | the party deleted (204, then 404); 0 send attempts, 0 blocked writes, 0 payslip requests | |

## The ten invented chats against SCRUM-1127's run

Before: SCRUM-1127's staging run (`../../SCRUM-1127/staging/ten-chats/attempt-02-summary.json`,
2 December). After: `ten-chats/attempt-01-summary.json`; C04 and C10 again in
`ten-chats/attempt-01-c04-c10-run2-summary.json` and `-run3-summary.json`.

| Id | Lang | Places (bar, kids, adults, shows, allergy, cake, typed rows) | Names, before → after | Whose name |
|---|---|---|---|---|
| C01 | EN | as before | "magician" → "Magician" | made by AI Fill: capital |
| C02 | EN | as before | "Pinata" → "Pinata" | the park's list |
| C03 | TH | as before | "มายากล" → "มายากล" | made by AI Fill: Thai has no capital |
| C04 | RU | as before; in 2 of 3 runs the read also proposed an activity "Animator finishes" at 16:15 (the end of the chat's 15:30 to 16:15) | "аниматор" → "Аниматор" | made by AI Fill: capital |
| C05 | EN | as before | "Bubble show"; activity "goody bags and goodbye" → as typed | the list; the family's own line, as typed |
| C06 | EN | as before | none | |
| C07 | TH | as before | "Face painting"; activity "ล่าสมบัติ" | the list; the family's line (Thai) |
| C08 | RU | as before | "фокусник" → "Фокусник"; "Pinata" | made by AI Fill: capital; the list |
| C09 | EN | as before | "Bubble show" | the list |
| C10 | EN | as before; the adults' mode not read as "own" ("none" once, not read twice; SCRUM-1127's runs read "own" once in three) | "Face painting" (outside company); activity "Treasure hunt" | the chat's own capitals, as typed |

**Counts.** Every value in the same field as SCRUM-1127's run in all ten; typed timeline rows 0; each
allergy once. Names AI Fill made in a cased script: 3 of 3 start with a capital (C01, C04, C08); Thai
unchanged (C03); the family's own lines as typed (C05 "goody bags and goodbye", C07, C10); names
from the park's list unchanged.

**The model's reading, not this change.** No AI Fill code changed since SCRUM-1127's run but the
capital (`capitalisedName`) and the rule that keeps a name repeating the chat's words as typed
(`git log 7f5086733..ada0979fc` on `aiFill.ts`, `beoCatalogueFill.ts`, `beoFillWording.ts`); neither
adds an activity or reads a mode. So C04's extra "Animator finishes" proposal (2 of 3 runs) and C10's
mode are the model's own answers, as the C10 mode was in SCRUM-1127's runs. Words on a moment also
read differently from run to run (C02 "parents opens (until 17:00)", C03 "blowing out candles", C04
"brought out", C10 "14:00, welcome drinks for the kids right away"), and C08's shows quote the
shorter words the read gave this time; each value stays in its field.

**Decided at the build (`PART_ROUTES` 19.8):** an activity's short name of the chat's own is kept as
typed (C05); a read's name that only repeats the chat's words, spacing and punctuation aside, is the
family's line ("a magic show" beside "a magic show?"); the form read's show names (Load into Editor)
always start with a capital, since that read has no chat words to compare a name against.
