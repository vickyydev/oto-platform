# SCRUM-1103 staging proof, 2 December 2026

Story K of the BEO redesign, its staging part: the one-time moves of the upcoming parties (K1, the
allergy lines into the one Allergies box; the timeline's keys of before) and K2's list, run on the
staging database. Counts only below; the only party text shown is invented ("ZZ TEST").

**What ran where.** The code landed on main at `98e7cff70de6c93fb70df2e7d8d6a4acb31edf45`.
oto-app-staging was deployed at that commit (`dep-dc83cbc9v7es7380pqlg`, live 15:19 UTC) for the
read's "none" rule and the logbook's "BEO One-time Move" name; the harness read the app's runtime
answer (`98e7cff7…`) before any step. The moves themselves ran as one-off jobs on oto-api-staging
(its own database login, told the staging database by name), started from the laptop with
`tools/data/beo-older-parties.mjs`, bundled from the landed tree: no deploy is needed for them.

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only through
`need()`) and drove the HR app in Chrome (Playwright) at Central Floresta, where the record view is
on. Steps are in `steps/`, sent one at a time and looked at before the next;
`attempt-01/receipt.json` holds what each step read and every write made. Writes: two invented
parties, their kitchen plans, one typed timeline row, and the two archives at the end; the pages
themselves wrote nothing.

## The invented parties (Central Floresta, Wednesday 9 December, 14:00 to 17:00)

- **"ZZ TEST SCRUM-1103 allergy"**: Requests "ZZ TEST balloons, blue / Allergy: ZZ TEST peanuts /
  ZZ TEST photo at 15:00"; the Day-of view's dietary note "ZZ TEST sesame (2 kids)"; the Allergies
  box empty.
- **"ZZ TEST SCRUM-1103 old keys"**: a kids' menu with an invented dessert at 16:30 in its own group,
  and one stored Day-of row in the shape a party saved before story D holds it: the dessert's row
  under its time's key (`kids_food::16:30`), ticked. Today's app cannot make that shape (its Day-of
  tick stores a row under the stable key), so `old-shape.mjs` wrote it with a one-off job on that one
  party (its id and its title checked): before 0 stored rows, after 1 ticked under the old key, 0
  under the stable key.

**The brief expected the allergy party's Allergy cell to say "Not recorded" before the move.** It
did not, and correctly: since story A the one Allergies value already reads the Day-of note and
Requests' "Allergy:" lines, so the cell was red with both lines before, with "Also read from the
Day-of view's Dietary Notes and Requests" under the Food & Drinks line (`p01`). What the move
changes is where the lines live: after it the same two lines are in the Allergies box, the note under
the line is gone (`p04`), Requests no longer hold the line (`p05`). The old-keys party's cell is the
one that reads "Not recorded · Ask the family" (amber, `p03`): it has no allergy.

## Counts (staging, operator `default`, database told by name)

| When | Run | Counts |
|---|---|---|
| 22:18 Bangkok, before the invented parties | `dry-run` | looked 72 (archived 60, archivedWithLine 6), partiesWithLine 0, questionsLeft 1, partiesWithOldKeys 1 (1 row, not ticked), partiesMoved 1 |
| after the invented parties | `dry-run` | looked 74 (archived 60, archivedWithLine 6), partiesWithLine 1, lines 1 from Requests and 1 from the Day-of notes, alreadyInAllergies 0, added 2, labelsLeft 0, noneLeft 0, questionsLeft 1, labelledElsewhere none, partiesWithOldKeys 2 (rows 2, ticked 1, hidden 0, words 0, left 0), keysRead true, partiesMoved 3 |
| the real run, run id `1b4c39f2-154c-46e8-927f-ef03dd304d52` | `apply` | the same counts as the dry run: partiesMoved 3 (the allergy party, the old-keys party, and one staging party whose one stored row, not ticked, was under a key of before) |
| | `verify` | parties 1, linesTaken 2, partiesMissing 0, linesMissing 0 |
| | `dry-run` again | partiesWithLine 0, partiesWithOldKeys 0, partiesMoved 0 (questionsLeft 1: the one question line stays where it was typed) |
| | `runs` | 1 run: 3 parties, 5 fields, 0 undone |
| the undo of the allergy party only | `undo <run id> --party <its id>` | partiesRestored 1, fields 3, changedSince 0, alreadyUndone 0 |
| | `dry-run` | partiesWithLine 1 (lines 1 and 1, added 2), partiesWithOldKeys 0, partiesMoved 1 |
| the job again, run id `b5437f5f-8515-4329-a43d-f7b45c4f9522` | `apply` | partiesMoved 1 (the allergy party, 2 lines) |
| | `verify` | parties 1, linesTaken 2, partiesMissing 0 |
| | `dry-run` again | partiesMoved 0 |
| | `runs` | the first run 3 parties, 5 fields, 3 undone (the allergy party's); the second 1 party, 3 fields, 0 undone |
| K2 | `repeats` (the landed code) | looked 14, parties 0, rows 0 (header only), in `C:/oto-data/beo-k/` on the laptop |
| K2 with one invented repeat | a row typed by hand "ZZ TEST Welcome" at 14:00 on the old-keys party (the Programme read marks it "repeat of Guests arrive"), then `repeats --out C:/oto-data/beo-k/proof-zz-test` | looked 14, parties 1, rows 1: the invented row only, in a folder of its own |
| K2 after main moved (22:37 Bangkok, the invented parties archived) | `repeats` from the tree rebased on main's newer programme rule (`acbce796b`: an older typed row saying a list word is shown and marked as a likely repeat, no longer hidden) | looked 12, parties 1, rows 1, and that row is on an invented ZZ TEST party of another proof: no party of the park's own has a likely repeat on staging. The owner's list: `C:/oto-data/beo-k/oto-api-staging-repeats-202612021537.csv` |
| the last dry run | `dry-run` | looked 74 (archived 62: the two invented parties now among them), partiesMoved 0 |

## What was seen

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 01 | Read Central Floresta and its switch | the record on at Central Floresta; no party of this proof's names there yet | |
| 02 | Made the two invented parties | the allergy party's one Allergies value: the two lines, read from the Day-of note and Requests | |
| 03 | `old-shape.mjs` on the old-keys party | 1 stored row under `kids_food::16:30`, ticked; the programme reads it ticked through story D's alias | |
| 04 | Before the move | the allergy party: Allergy cell red with both lines; Food & Drinks' line "Also read from the Day-of view's Dietary Notes and Requests and notes for the team"; Notes' Requests hold "Allergy: ZZ TEST peanuts". The old-keys party's Day-of view: "4:30 PM Kids' menu served, ZZ Dessert" struck through with its green tick | `p01`, `p02`, `p03` |
| 05 | After the move | the Allergies box holds "ZZ TEST sesame (2 kids)" and "ZZ TEST peanuts"; Requests exactly as typed less that one line; the Day-of note emptied; the party's saved time unchanged; the cell red with the same two lines and the Food & Drinks line with no "Also read from" note; the logbook: "one-time move: 2 allergy lines moved into Allergies (1 from Requests, 1 from the Day-of dietary notes)" and "one-time move: 1 timeline row kept under the timeline's new keys". The old-keys party's Day-of view: the same row still ticked (now under `kids_food::grp:zz dessert`) | `p04`, `p05`, `p06` |
| 06 | After the undo of the allergy party alone | its Allergies box, Requests, Day-of note, saved time and part versions exactly as before the move; Requests hold the line again; the old-keys party still under its stable key, still ticked | `p07` |
| 07 | After the job again | the allergy party moved again, every field as after the first move; the Activity Logbook, searched for "ZZ TEST SCRUM-1103": four "BEO One-time Move" rows (moved, put back, moved again; the old keys), counts and places only | `p08` |
| 07b | One typed repeat for K2 | the Programme read marks "ZZ TEST Welcome" at 14:00 as a repeat of Guests arrive; K2 lists it (1 row) | |
| 08 | Clean-up | both invented parties archived (read back archived); the record switch as found | |

Pictures mask any staff name met and hide the account corner; only the invented parties are open.

## Left as it is on staging

- The job's own table `otoapp.job_beo_k_moves` keeps the before-images of both runs (the invented
  parties' lines and the one staging party's key), readable by its owner login only; dropping it
  waits for the owner (runbook step 9).
- The staging party whose stored row moved to its stable key stays moved (the story's purpose).
- The one question line on an upcoming staging party ("Allergy: …?") stays in its Requests
  (`questionsLeft` 1), and the six archived upcoming parties with an allergy line are left as they
  are (`archivedWithLine` 6), as the runbook says.
- The two invented parties are archived, not deleted (their before-images name them).
