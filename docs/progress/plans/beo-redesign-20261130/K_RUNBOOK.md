# Story K: older parties and one-time data (SCRUM-1103)

2 December 2026. What story K's staging part built (K1, K2 and the move of the timeline's keys of
before), how it is started, what its counts mean, and the steps for the live HR app.

> **The live HR app's steps (section 4) wait for the owner's go.** Nothing of this has run on the
> live database. On staging the move ran on 2 December at the landing (section 3): 3 parties moved,
> a second dry run 0, the undo of one invented party exact.

Counts only in this file, in the ticket and in every log: an allergy line is a child's medical
detail and a party's title holds a child's name. Examples are invented ("ZZ TEST").

| What | Where |
|---|---|
| The moves, the undo, K2's list | `apps/oto-app/server/lib/beoOlderParties.ts` |
| The one-off job (its modes, its printed lines) | `apps/oto-app/script/beo-older-parties.ts` |
| The launcher (bundles the job, starts it on a Render service, reads its lines back) | `tools/data/beo-older-parties.mjs` |
| The check (invented parties, a real database) | `apps/oto-app/tests/beo-older-parties.check.ts`, a CI step of the `oto-app` job |
| The logbook row | `activity_log`, type `beo_data_moved`, named "BEO One-time Move" |
| The job's own table | `otoapp.job_beo_k_moves` (made by the job, not a migration; no foreign key) |
| The owner's private list (K2) | `C:/oto-data/beo-k/` on the laptop that ran it; never committed, attached or printed |

---

## 1. What the job does

**K1, the allergies' one home (D8 A, BUILD_PLAN 1.1 M8).** For every upcoming birthday party of
the operator the job is run for, **not archived**:

- every line of the Day-of view's "Dietary Notes" (`beo_kitchen_plans.dietary_notes`) that holds
  a word, and every line of Special Requests (`core_events.special_requests`) that begins with an
  allergy label and a colon or a dash, move into the Allergies box (`core_events.allergies_notes`):
  "Allergy:", "Allergies -", "ALLERGY：", "Food allergy:", "Allergic:", "Allergic to:", "Allergens:",
  Thai "แพ้:", "แพ้อาหาร:", "อาการแพ้:", "ภูมิแพ้:", Russian "Аллергия:", "Аллергии:", "Аллерген:",
  an optional bullet in front. The label is taken off ("Allergy: ZZ TEST peanuts" goes in as
  "ZZ TEST peanuts");
- **a line that says there is no allergy** ("Allergy: none", "No allergies", "N/A", "ไม่มี", "нет":
  `saysNoAllergy` in `shared/beoAllergy.ts`) **and a question** ("Allergy: ZZ TEST nuts?") are not
  moved: they stay where they were typed, counted `noneLeft` and `questionsLeft`. D8: the page never
  shows an all clear, and the Allergy cell never shows the word none in red. The one Allergies value
  reads a "none" line as nothing recorded ("No allergy recorded. Ask the family."), wherever it is;
  a question is still read from Requests as today, for a person to ask the family;
- the box keeps what it holds, character for character, and gains each moved line once, under
  what it holds: the Day-of lines first, then the Requests' lines (the order the one Allergies value
  has always shown them in, so the Allergy cell reads the same);
- a line the box already says (the same words on a line of their own, the label, case, spacing and
  punctuation aside) is not added again, and still leaves its old place: the box says it;
- a line leaves its old place only in the transaction that leaves it in the box, with one line
  break (its own, or the one before it when it was the last line); nothing else of a note changes;
  a place left empty is stored empty;
- a line that is only a label ("Allergies:" over a list), a line that mentions an allergy further
  on, and a sentence with no label ("Allergic to …" with no colon) stay where they are;
- an archived party is read for its counts (`archivedWithLine`, `archivedWithOldKeys`) and never
  changed; a past party is never read; another operator's party is never read.

**The keys of before (PART_ROUTES.md 13.5; the s1096 review's finding "for story K").** Story D keys
a dish's own serving time by its group or line (`kids_food::grp:dessert`) where it used the time
(`kids_food::13:00`). It moves a party's stored rows and hidden keys only when that party is saved
again (the generator `generateTimelineFromBeo`, or a first Day-of tick of that one row), and every
reader matches the old key through an alias "for one release". **Story D moved them on save only,
never for all.** The job is the sweep the alias needs before it goes: a stored row the Day-of view
ticks (its tick with it), a hidden key and the words on a row still under a serving time's key of
before take the stable key, by the generator's own rule (checked against `madeStepRowsOf` and
`movedHiddenKeys` in the check). A key of before no step stands for now, or whose stable key already
holds a row, is left as it is (counted `left`).

**K2, the owner's one-time list (D24 A).** The upcoming parties (not archived, not cancelled) whose
older typed timeline rows look like a repeat of a row the BEO makes at the same minute, exactly as
the Programme part marks them ("Looks like a repeat of 'Cake moment'": `buildBeoProgramme`'s
`repeatOf`, the same-moment guard's rule and its English, Thai and Russian word list). A row that
only shares a word ("Kids' games" at the kids' menu's minute), or names a moment at another minute,
is not listed. It changes nothing. The list (date, park, party, time, the typed row, the row it
repeats) is written as a CSV into `C:/oto-data/beo-k/`; only its count is printed.

**Every move:** a dry run that changes nothing (one read-only transaction, not even the job's
table) and prints counts only; each party in a transaction of its own under the BEO's write lock
(`pg_advisory_xact_lock(hashtext(id))`) and the party's row lock, as every BEO writer; a
before-image of every changed field in `job_beo_k_moves`; one logbook row per moved party; the
party's saved time (`updated_at`) left as it is (the move is not an edit); a second run moves 0;
past parties never read for a move.

**A person's Save at the same moment.** The new record's windows send their part's version, and
the move changes the Food & Drinks and Notes versions, so a window opened before the move is
refused "Changed elsewhere". Two older writers send none and write the box whole: the Day-of view's
Allergies box (`PATCH /api/admin/events/:id`, the page re-reads every 30 seconds) and the
side-sheet editor. One opened before the move and saved after it can write the Allergies box
without the moved lines (the lines are still in `job_beo_k_moves`). `verify <run id>` reads, after
the move, whether every line the run took is still in the box and names any party that lost one,
by id. Run it after every apply; run the live move outside party hours.

**The job's table** (`job_beo_k_moves`) holds the notes' own words, so on every run the job takes
back every grant on it but its owner's (the login that reads and writes the notes): a role that the
schema's default privileges would give a new table cannot read the before-images.

**Told by name.** The job refuses a database it was not told by name: the launcher takes the name
from the Render database it is given (`--db`, default `oto-db-staging`), and the job checks it
against `current_database()` before it reads a row, so a service whose login points at another
database (the live one) stops there. A database holding several operators is refused unless one is
named (`--tenant <slug>`); staging holds one.

## 2. How it is started

From a checkout that holds the `.env` with `RENDER_API_KEY` (the main checkout), at the repo root:

```
node tools/data/beo-older-parties.mjs dry-run                 # counts, changes nothing
node tools/data/beo-older-parties.mjs repeats                 # K2: the list into C:/oto-data/beo-k
node tools/data/beo-older-parties.mjs apply                   # K1 and the keys; prints the run id
node tools/data/beo-older-parties.mjs verify <run id>         # changes nothing: the run's lines still in Allergies
node tools/data/beo-older-parties.mjs undo <run id>           # puts that run back
node tools/data/beo-older-parties.mjs undo <run id> --party <party id>   # puts back that one party of the run
node tools/data/beo-older-parties.mjs runs                    # the runs in the job's table
```

Options: `--service` (default `oto-api-staging`), `--db` (the Render database by name, default
`oto-db-staging`; the job refuses any other), `--tenant <slug>` (only where the database holds
several operators), `--out` (K2's folder, never inside a git checkout), `--today YYYY-MM-DD`.

The launcher bundles `apps/oto-app/script/beo-older-parties.ts` with the app's shared rules (esbuild
from `apps/oto-app/node_modules`), gzips it into a one-line command and starts it as a **one-off
job** on the service (default `oto-api-staging`, whose login reaches the HR app's `otoapp` schema
on staging; `--service oto-app-staging` works too). The job connects with the service's own
`DATABASE_URL`, names the schema (`set search_path to otoapp`) and proves it. The launcher waits,
reads the job's log back and prints only its `BEO-K` lines. A worktree without its own `.env`
runs it as `node --env-file=<the main checkout>/.env tools/data/beo-older-parties.mjs …`.

**K2's list never sits in a log as text.** For `repeats` the launcher makes an RSA key pair in its
own memory for that run; the job seals the list for the public key (AES-256-GCM, its key wrapped
with RSA-OAEP SHA-256) and prints it in parts (`BEO-K-LIST i/n …`); the launcher opens it and
writes it only into the folder.

A service or a database whose name does not end in `-staging` is refused unless `--production` is
given **and** `BEO_K_PRODUCTION_GO` holds today's date in Bangkok (`YYYY-MM-DD`).

### What the printed counts mean

`BEO-K scope {…}` names the database and the operator's slug the run read. `BEO-K dry-run {…}` and
`BEO-K applied {…}` carry the same keys:

| Key | Meaning |
|---|---|
| `looked` | Upcoming birthday parties of the operator read (their day, on the park's own clock, is today or later) |
| `archived` | Of those, archived: never moved |
| `archivedWithLine`, `archivedWithOldKeys` | Archived parties holding an allergy line, or a key of before, that a move would take: left as they are, counted for the owner |
| `partiesWithLine` | Parties with an allergy line to move |
| `lines.special_requests` | Allergy lines in Special Requests (moved, or that would move) |
| `lines.day_of_dietary_notes` | Lines of the Day-of dietary notes |
| `alreadyInAllergies` | Of those, lines the Allergies box already says: they leave their old place and are not added again |
| `added` | Lines added to the box |
| `labelsLeft` | "Allergies:" lines with nothing after them, left where they are |
| `noneLeft` | Lines that say there is no allergy ("Allergy: none"), left where they are; the Allergy cell reads them as nothing recorded |
| `questionsLeft` | Lines that ask ("Allergy: … ?"), left where they are; still read from Requests as today, for a person to ask the family |
| `labelledElsewhere` | Allergy lines in notes the Allergies value does not read (kitchen notes, the final message, cake notes, the older POS notes), by field: counted, **never moved**. Not empty: stop and ask the owner |
| `partiesWithOldKeys` | Parties holding a key of before |
| `keys.rows`, `keys.ticked` | Stored timeline rows under a key of before, and of them, ticked on the Day-of view |
| `keys.hidden`, `keys.words` | Hidden keys, and rows of words, under a key of before |
| `keys.left` | Rows under a key of before left as they are (no step stands for it now, or its stable key holds a row) |
| `keysRead` | False on a database before the app's migration 0064: the keys are not read there at all |
| `partiesMoved` | Parties changed (in a dry run: that would change). A second run: 0 |

`BEO-K verify {…}`: `parties` (moved by the run, not put back), `linesTaken` (lines the run took
from Requests and the Day-of notes), `partiesMissing` and `linesMissing` (lines the Allergies box no
longer says: a Save from a page opened before the move), `missingIds` (those parties' ids, to look
at; the lines are in `job_beo_k_moves`). Expected after every apply: `partiesMissing` 0.
`BEO-K undo {…}`: `partiesRestored`, `fields`, `changedSince` (parties a field of which changed since
the move: **left as edited**, never written over), `changedSinceIds` (their ids, to look at),
`alreadyUndone`. `BEO-K repeats {…}`: `looked`, `parties`, `rows` (the list's length).
`BEO-K error "…"`: the run stopped; the party it was on was rolled back whole; what moved before it
stands (with its before-images) and a run again carries on. `refused: this database is not …`, `the
job runs only on a database named to it`, `… operators: name one`: nothing was read or written.

## 3. Staging

| When | Run | Counts |
|---|---|---|
| 2 Dec 2026 | read of the shapes (one-off job, read only) | every party of staging's history (329 events, the park's records restored on 9 Nov): allergy lines typed only as "Allergy: …" in Special Requests (10 such lines; 8 parties hold an allergy line of any form, one more line mentions an allergy inside a request and stays); none in Thai or Russian, none bulleted, none in any other note; the Day-of dietary notes and the Allergies box empty everywhere |
| 2 Dec 2026 | `dry-run` | `looked` 71 (60 archived), `partiesWithLine` 7, `lines` 10 from Special Requests and 0 from the Day-of notes, `alreadyInAllergies` 0, `added` 10, `labelsLeft` 0, `labelledElsewhere` none; `partiesWithOldKeys` 1 (`keys.rows` 1, not ticked; hidden 0, words 0, left 0); `partiesMoved` 8 |
| 2 Dec 2026 | `repeats` | `looked` 11, `parties` 0, `rows` 0 (the two typed rows on upcoming parties read like no row the BEO makes) |
| 2 Dec 2026, review | read of the shapes (one-off job, read only, classes and counts only) | one operator on staging; the upcoming parties that are **not archived** (11) hold one "Allergy:" line, and it is a **question**; the 10 other "Allergy:" lines are on archived upcoming parties (9) or past ones; no "none" form typed; no Thai, Russian, dash or bulleted label; no allergy line in any other note; the job's table not there; the job's login (`oto_platform`) owns the HR app's tables and no default privilege gives a new table of its to another role |
| 2 Dec 2026, review | `dry-run` (the reviewed job: archived parties not moved, "none" lines and questions left) | `scope` the staging database, operator `default`; `looked` 71, `archived` 60 (`archivedWithLine` 6, `archivedWithOldKeys` 0); `partiesWithLine` 0, `lines` 0 and 0, `alreadyInAllergies` 0, `added` 0, `labelsLeft` 0, `noneLeft` 0, `questionsLeft` 1, `labelledElsewhere` none; `partiesWithOldKeys` 1 (`keys.rows` 1, not ticked; hidden 0, words 0, left 0); `partiesMoved` 1 |
| 2 Dec 2026, landing (main 98e7cff70) | `dry-run` with two invented parties added (an allergy party: one "Allergy:" line in Requests and a Day-of dietary note; an old-keys party: one ticked Day-of row stored under a serving time's key) | `looked` 74 (`archived` 60, `archivedWithLine` 6), `partiesWithLine` 1, `lines` 1 and 1, `alreadyInAllergies` 0, `added` 2, `labelsLeft` 0, `noneLeft` 0, `questionsLeft` 1, `labelledElsewhere` none; `partiesWithOldKeys` 2 (`keys.rows` 2, `ticked` 1, hidden 0, words 0, left 0); `partiesMoved` 3 |
| 2 Dec 2026, landing | **the move**, `apply`, run `1b4c39f2-154c-46e8-927f-ef03dd304d52` | the same counts as the dry run, `partiesMoved` 3 (the two invented parties and the one staging party whose stored row, not ticked, was under a key of before) |
| 2 Dec 2026, landing | `verify`, `dry-run` again, `runs` | `verify`: parties 1, `linesTaken` 2, `partiesMissing` 0; `dry-run`: `partiesMoved` 0 (`questionsLeft` 1 stays); `runs`: 1 run, 3 parties, 5 fields |
| 2 Dec 2026, landing | `undo <run id> --party <the invented allergy party>`, then `apply` again (run `b5437f5f-8515-4329-a43d-f7b45c4f9522`), `verify`, `dry-run` | undo: `partiesRestored` 1, `fields` 3, every field and the saved time exactly as before; the dry run then 1 party to move; the apply moved it again (`partiesMoved` 1); `verify` `partiesMissing` 0; the dry run after it `partiesMoved` 0 |
| 2 Dec 2026, landing | `repeats` (K2) | first `looked` 14, `rows` 0; after main's programme rule of the same evening (an older typed row saying a list word is shown and marked, not hidden) `looked` 12, `rows` 1, that row on an invented ZZ TEST party: no staging party of the park's own has a likely repeat. The list in `C:/oto-data/beo-k/` |

## 4. The live HR app: the runbook (WAITS FOR THE OWNER'S GO)

**Before:**

1. The owner's go, in his words, on SCRUM-1103 (it covers the move; dropping the job's table later
   is a second go, step 9).
2. The live HR app (`oto-app-production`) runs a release that holds app migration 0064 (story A),
   story D's server part (the stable keys and their alias) and the commit that added this job's
   logbook name. Read the deployed commit on the service's Events page and check
   `git merge-base --is-ancestor <this job's landing sha> <deployed sha>`. The live app must not be
   behind story D: the keys move writes keys only story D's readers know.
3. Outside party hours (BUILD_PLAN 9: the keys move re-keys rows the Day-of view ticks): no party
   in progress or about to start at either park.
4. The main checkout, fetched and at `origin/main`. In that shell only:
   `$env:BEO_K_PRODUCTION_GO = "<today, YYYY-MM-DD, Bangkok>"` (PowerShell), cleared after.

**Steps:**

Every command below names the live service **and** the live database
(`--service oto-app-production --db oto-db-production --production`); the job refuses to run on a
database it was not told by name, so a command that names one and not the other stops before it
reads a row.

5. Dry run: `node tools/data/beo-older-parties.mjs dry-run --service oto-app-production --db oto-db-production --production`.
   Check the `scope` line names the live database and the park's operator (if it says the database
   holds several operators, add `--tenant <slug>` of the park's operator to every command). Read
   the counts against section 2's table. **Stop and ask the owner** if `labelledElsewhere` is not
   empty, if `keysRead` is false, if `partiesWithLine` is far from what the Allergy cells show, or if
   `noneLeft`, `questionsLeft` or `archivedWithLine` are more than a handful (he decides whether a
   person goes through them). Post the counts (counts only) on SCRUM-1103.
6. K2: `node tools/data/beo-older-parties.mjs repeats --service oto-app-production --db oto-db-production --production`.
   The list is in `C:/oto-data/beo-k/oto-app-production-repeats-<time>.csv`; hand it to the owner
   privately (never Jira, never a commit, never a screenshot). Post the count only.
7. The move, outside party hours: `node tools/data/beo-older-parties.mjs apply --service oto-app-production --db oto-db-production --production`.
   Write the printed run id (an id, nothing personal) on SCRUM-1103 with the counts.
8. Check: `verify <run id>` (same options) shows `partiesMissing` 0 (else look at the parties of
   `missingIds` by hand: the lines are in `job_beo_k_moves`); the same `dry-run` again shows
   `partiesMoved` 0; `runs` shows the run with its parties and fields; one moved party's record shows
   the same Allergy lines as before, its Requests without them, and an Activity Logbook row "BEO
   One-time Move" with counts only.

**The undo**, if anything is wrong: `node tools/data/beo-older-parties.mjs undo <run id> --service
oto-app-production --db oto-db-production --production`. Every field the run moved is put back
exactly, party by party; a party edited since the move is left as edited and named by id in
`changedSinceIds` (look at those by hand). Each party put back gets a logbook row "one-time move put
back". `--party <party id>` puts back that one party of the run only (a party a person found wrong);
the run's other parties stay moved, and a later `apply` moves that party again.

**After:**

9. `otoapp.job_beo_k_moves` keeps the before-images, the moved allergy lines among them, inside the
   database only. When the owner says the move stands, it can be dropped by a one-off job
   (`drop table otoapp.job_beo_k_moves`): that deletes data, so it waits for his word too.
10. Once staging and the live app have both run the keys move, the release that removes story D's
    alias (`legacyKey`, the s1096 review's finding) can follow.

## 5. Decisions taken while building (where the plan left room)

1. **Which parties:** birthday parties of one operator whose day, on the park's own clock (its time
   zone, Bangkok's when none), is today or later. **Archived ones are not moved** (the lane's
   review: an archived party is not in use; staging has 60 archived upcoming parties, most of them
   Inbox tentatives, 6 with an allergy line): they are counted (`archivedWithLine`,
   `archivedWithOldKeys`), and the one Allergies value still reads their older places. One restored
   later is picked up by a run again; run the job again before any release that stops reading the
   older places or drops story D's alias. Cancelled ones that are not archived are moved. Camps and
   workshops are not BEO parties and are not read. K2 lists only parties neither archived nor
   cancelled: the list is for cleaning parties that will happen.
2. **Which lines:** the places the one Allergies value reads (PART_ROUTES 10): Special Requests'
   labelled lines and the Day-of notes. The forms typed on staging were read first: only
   "Allergy: …". The label list covers the case and language variants the plan names; a sentence
   with no label and a mention inside a line are left (none typed on staging). Other notes are
   counted, never moved (`labelledElsewhere`; 0 on staging).
3. **"Already there" is line to line** (the same words, label, case, spacing and punctuation
   aside), not AI Fill's "its words appear anywhere in the box" rule (`allergySaidIn`): that rule
   would drop a line "milk" from Requests when the box says "milk chocolate is fine".
4. **The label is taken off in the box**, as AI Fill writes the box since story G.
5. **A Day-of line with no word at all** (a row of dashes) stays in the Day-of box, as does a bare
   label (the lane's review: it named no allergy, and the box is not given a bare "Allergy:").
6. **The saved time is not touched** (the move is not an edit, as `moveHiddenStepKeys`); the
   logbook row says what happened.
7. **The logbook row carries no part versions:** a window open across the move is refused "Changed
   elsewhere", never naming a person for the job.
8. **The keys move takes a hidden step's stored row too** (hide keeps the stored row and its tick,
   PART_ROUTES 13.7 point 5); the generator leaves those for its next run, which would delete an
   unticked one under the old key.
9. **The job's table is the job's**, made by it (`create table if not exists`), not an app
   migration: nothing of the app reads it, and it is dropped when the move stands.
10. **The job runs where the database is** (a one-off job on the service, its own login), so no
    database is opened to the laptop; K2's list is sealed for a key that lives only in the
    launcher's memory.
11. **A run stops at its first failure**, that party rolled back whole; a run again carries on.

Decisions of the lane's review (one pass, 2 December 2026):

12. **"None" is no allergy, in the move and in the read (D8).** The one Allergies value read
    "Allergy: none" as a recorded allergy, so the record's cell said "none" in red; the move would
    have put it in the box for good. A line whose whole words say there is none (English, Thai,
    Russian, or no word at all) is now read as nothing recorded ("No allergy recorded. Ask the
    family.") and is left where it was typed. "No nuts" still names an allergy.
13. **A question is asked, not recorded:** "Allergy: … ?" stays in Requests (read there as today).
14. **"Allergic to:"** is a label too.
15. **The job's table is its owner's alone**, taken back on every run (decision 9 kept).
16. **Told by name:** the database (by the Render database's name, checked against
    `current_database()`) and, where a database holds several, the operator.
17. **`verify`** after every apply, for the two older writers that save the Allergies box whole.
18. **K2's folder is never inside a git checkout** (the launcher and the job both refuse one).

Decision of the landing (2 December 2026):

19. **The undo takes one party of a run** (`undo <run id> --party <party id>`): a party found wrong
    is put back alone, the run's other parties stay moved. The staging proof puts back its invented
    party this way, not the run's other party.

## 6. Not in this part

- **K3**, the "Other extra (type its price)" line in each package (D10): waits for the operations
  lead's answer (Q8).
- **K4**, retiring the side-sheet editor (R9): after the owner approves the record on the live app.
- **The live HR app's move** (section 4): waits for the owner's go.
