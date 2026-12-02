# SCRUM-1093 staging proof, 2 December 2026

Story A of the BEO redesign: a BEO is saved one part at a time, and a Save over a part someone
else changed meanwhile is refused with who and when. Proved on oto-app-staging running
`ce2dd1366911907422d11b944fcd571faecfafa9` (the app's own runtime answer, read before any
step; it is the head of the story's fourteen commits).

**The release.** Deploy `dep-dc7nq9dg1s2s73fhub30`, live at 02:09:03 UTC (09:09 at the park).
Its pre-deploy ran the app's migrator: `migrate: applied 0064_beo_parts_data`, `otoapp now at
63 of 63 migration(s)` (`release-log.txt`). The party read back `beoStepsDoneAt`
02:08:27 UTC, the moment 0064 stamped every existing party.

**How.** `driver.mjs` signed in two separate browser sessions through the launcher
(credentials only through `need()`) and opened the HR app in Chrome (Playwright). The part
routes have no screen yet (stories B and C draw the record and its windows), so each session
called them with `fetch` from its own signed-in page, with the cookies the app itself uses;
the harness then drew the request and the answer in a panel over that page, on an opaque
backdrop, and took the picture. The panel is the harness's, not the app's. Steps are in
`steps/`, taken one at a time, each looked at before the next; `attempt-01/receipt.json` holds
what each step read and every write request (method and status). Account names are masked in
every picture and replaced by a label in the receipt.

**Two sessions, one account.** The staging manager login was refused at the HR app's sign-in
hand-off (403), so session B is a second, separate session of the staging admin. The refusal
therefore names the same person who is signed in as B; what it proves is unchanged: the second
Save is refused and names the Save that moved the part, with its time.

**The party.** "ZZ TEST Mila turns 6" (Saturday 12 December 2026, Central Floresta), made with
invented data for SCRUM-1092's proof. No money, no phone number, no message.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 1, 2 | Both sessions read `GET /api/events/:id/beo` | Both hold the same Food & Drinks version (`faca7173…`); `allergy` "none_recorded", Allergies box empty | `p1-session-a-reads.png`, `p1-session-b-reads.png` |
| 3 | A: `PUT …/beo/parts/food` with its version and `allergies: "ZZ TEST peanuts"` | 200; `changed: ["allergiesNotes"]`; the version moved to `827f26d4…`; `allergy` "recorded" from the Allergies box | `p2-session-a-saves-200.png` |
| 4 | B: the same route with the version it read before A's Save and `allergies: "ZZ TEST sesame"` | **409 `BEO_PART_CHANGED`, "Changed by [name] at 09:11"**, the version now; B's read-back still says "ZZ TEST peanuts": nothing of B's was written | `p3-session-b-refused-409.png` |
| 5 | The HR app's Activity Logbook, searched "ZZ TEST Mila" | "BEO Part Saved · Oto Play Park, Central Floresta · BEO "ZZ TEST Mila turns 6": Food & Drinks saved (allergies)", made 02:11:22 UTC, after the release | `p4-logbook-after-a-save.png` |
| 6 | Today's side-sheet editor opened on the party, Save pressed once, nothing changed by hand | the editor opens as before; `PUT /beo` 200, "BEO data saved successfully"; its own row "saved in the editor (Event: hosts; Food & Drinks: kitchen plan, bar, setup)" | `p5a-old-editor-open.png`, `p5b-old-editor-saved.png` |
| 7 | A: the Food & Drinks route with the version now and `allergies: null` | 200; Allergies box empty again; `allergy` "none_recorded" (the reader's "No allergy recorded. Ask the family.", never "all clear") | `p6-restored.png` |
| 8 | The Activity Logbook again | the three rows of this proof, newest first, under Central Floresta | `p7-logbook-final.png` |
| 9 | The party opened once more in today's editor, no Save | it opens as before, with the party's values | `p8-old-editor-reopened.png` |

**Left as found, with one difference.** The Allergies box is empty again and the Notes and
Programme versions are those of step 1. The Event and Food & Drinks versions differ from step
1 because the editor's first Save on this party (step 6) stored the empty kitchen, bar and
setup plans and an empty host row that today's editor writes on any party saved in it for the
first time (the party had been made through the events route, never saved in the editor). No
value was typed into them; this is today's editor's own behaviour, not changed by the story,
and the story now records it.

**Pictures.** In `p5a` and `p5b` the other parties' cards in the list behind the sheet are
masked, and the mask boxes overlap the sheet's left edge; `p8` hides that list with a style
instead. Two earlier starts of the harness were stopped after their first reads (no write),
because the list behind the panel showed other parties; their pictures were deleted and the
masking fixed before this run.
