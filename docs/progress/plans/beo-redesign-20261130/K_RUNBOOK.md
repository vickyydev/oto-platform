# Story K: older parties and one-time data (SCRUM-1103)

2 December 2026. What story K's staging part built (K1, K2 and the move of the timeline's keys of
before), how it is started, what its counts mean, and the steps for the live HR app.

> **The live HR app's steps (section 4) wait for the owner's go.** Nothing of this has run on the
> live database. On staging only the dry run and the K2 report (both change nothing) have run; the
> move itself runs on staging after the lane's review.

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

**K1, the allergies' one home (D8 A, BUILD_PLAN 1.1 M8).** For every upcoming birthday party:

- every line of the Day-of view's "Dietary Notes" (`beo_kitchen_plans.dietary_notes`) that holds
  a word, and every line of Special Requests (`core_events.special_requests`) that begins with an
  allergy label and a colon or a dash, move into the Allergies box (`core_events.allergies_notes`):
  "Allergy:", "Allergies -", "ALLERGY：", "Food allergy:", "Allergic:", "Allergens:", Thai "แพ้:",
  "แพ้อาหาร:", "อาการแพ้:", "ภูมิแพ้:", Russian "Аллергия:", "Аллергии:", "Аллерген:", an optional
  bullet in front. The label is taken off ("Allergy: ZZ TEST peanuts" goes in as "ZZ TEST peanuts");
- the box keeps what it holds, character for character, and gains each moved line once, under
  what it holds: the Day-of lines first, then the Requests' lines (the order the one Allergies value
  has always shown them in, so the Allergy cell reads the same);
- a line the box already says (the same words on a line of their own, the label, case, spacing and
  punctuation aside) is not added again, and still leaves its old place: the box says it;
- a line leaves its old place only in the transaction that leaves it in the box, with one line
  break (its own, or the one before it when it was the last line); nothing else of a note changes;
  a place left empty is stored empty;
- a line that is only a label ("Allergies:" over a list), a line that mentions an allergy further
  on, and a sentence with no label ("Allergic to …") stay where they are.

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

## 2. How it is started

From a checkout that holds the `.env` with `RENDER_API_KEY` (the main checkout), at the repo root:

```
node tools/data/beo-older-parties.mjs dry-run                 # counts, changes nothing
node tools/data/beo-older-parties.mjs repeats                 # K2: the list into C:/oto-data/beo-k
node tools/data/beo-older-parties.mjs apply                   # K1 and the keys; prints the run id
node tools/data/beo-older-parties.mjs undo <run id>           # puts that run back
node tools/data/beo-older-parties.mjs runs                    # the runs in the job's table
```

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

A service whose name does not end in `-staging` is refused unless `--production` is given **and**
`BEO_K_PRODUCTION_GO` holds today's date in Bangkok (`YYYY-MM-DD`).

### What the printed counts mean

`BEO-K dry-run {…}` and `BEO-K applied {…}` carry the same keys:

| Key | Meaning |
|---|---|
| `looked` | Upcoming birthday parties read (their day, on the park's own clock, is today or later) |
| `archived` | Of those, archived (they move too; see decision 1) |
| `partiesWithLine` | Parties with an allergy line to move |
| `lines.special_requests` | Allergy lines in Special Requests (moved, or that would move) |
| `lines.day_of_dietary_notes` | Lines of the Day-of dietary notes |
| `alreadyInAllergies` | Of those, lines the Allergies box already says: they leave their old place and are not added again |
| `added` | Lines added to the box |
| `labelsLeft` | "Allergies:" lines with nothing after them, left in Requests |
| `labelledElsewhere` | Allergy lines in notes the Allergies value does not read (kitchen notes, the final message, cake notes, the older POS notes), by field: counted, **never moved**. Not empty: stop and ask the owner |
| `partiesWithOldKeys` | Parties holding a key of before |
| `keys.rows`, `keys.ticked` | Stored timeline rows under a key of before, and of them, ticked on the Day-of view |
| `keys.hidden`, `keys.words` | Hidden keys, and rows of words, under a key of before |
| `keys.left` | Rows under a key of before left as they are (no step stands for it now, or its stable key holds a row) |
| `keysRead` | False on a database before the app's migration 0064: the keys are not read there at all |
| `partiesMoved` | Parties changed (in a dry run: that would change). A second run: 0 |

`BEO-K undo {…}`: `partiesRestored`, `fields`, `changedSince` (parties a field of which changed since
the move: **left as edited**, never written over), `changedSinceIds` (their ids, to look at),
`alreadyUndone`. `BEO-K repeats {…}`: `looked`, `parties`, `rows` (the list's length).
`BEO-K error "…"`: the run stopped; the party it was on was rolled back whole; what moved before it
stands (with its before-images) and a run again carries on.

## 3. Staging

| When | Run | Counts |
|---|---|---|
| 2 Dec 2026 | read of the shapes (one-off job, read only) | every party of staging's history (329 events, the park's records restored on 9 Nov): allergy lines typed only as "Allergy: …" in Special Requests (10 such lines; 8 parties hold an allergy line of any form, one more line mentions an allergy inside a request and stays); none in Thai or Russian, none bulleted, none in any other note; the Day-of dietary notes and the Allergies box empty everywhere |
| 2 Dec 2026 | `dry-run` | `looked` 71 (60 archived), `partiesWithLine` 7, `lines` 10 from Special Requests and 0 from the Day-of notes, `alreadyInAllergies` 0, `added` 10, `labelsLeft` 0, `labelledElsewhere` none; `partiesWithOldKeys` 1 (`keys.rows` 1, not ticked; hidden 0, words 0, left 0); `partiesMoved` 8 |
| 2 Dec 2026 | `repeats` | `looked` 11, `parties` 0, `rows` 0 (the two typed rows on upcoming parties read like no row the BEO makes) |
| after the review | `apply`, then `dry-run` again (expect `partiesMoved` 0), then `runs` | to record here |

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

5. Dry run: `node tools/data/beo-older-parties.mjs dry-run --service oto-app-production --production`.
   Read it against section 2's table. **Stop and ask the owner** if `labelledElsewhere` is not
   empty, if `keysRead` is false, or if `partiesWithLine` is far from what the Allergy cells show.
   Post the counts (counts only) on SCRUM-1103.
6. K2: `node tools/data/beo-older-parties.mjs repeats --service oto-app-production --production`.
   The list is in `C:/oto-data/beo-k/oto-app-production-repeats-<time>.csv`; hand it to the owner
   privately (never Jira, never a commit, never a screenshot). Post the count only.
7. The move: `node tools/data/beo-older-parties.mjs apply --service oto-app-production --production`.
   Write the printed run id (an id, nothing personal) on SCRUM-1103 with the counts.
8. Check: the same `dry-run` again shows `partiesMoved` 0; `runs` shows the run with its parties and
   fields; one moved party's record shows the same Allergy lines as before, its Requests without
   them, and an Activity Logbook row "BEO One-time Move" with counts only.

**The undo**, if anything is wrong: `node tools/data/beo-older-parties.mjs undo <run id> --service
oto-app-production --production`. Every field the run moved is put back exactly, party by party;
a party edited since the move is left as edited and named by id in `changedSinceIds` (look at those
by hand). Each party put back gets a logbook row "one-time move put back".

**After:**

9. `otoapp.job_beo_k_moves` keeps the before-images, the moved allergy lines among them, inside the
   database only. When the owner says the move stands, it can be dropped by a one-off job
   (`drop table otoapp.job_beo_k_moves`): that deletes data, so it waits for his word too.
10. Once staging and the live app have both run the keys move, the release that removes story D's
    alias (`legacyKey`, the s1096 review's finding) can follow.

## 5. Decisions taken while building (where the plan left room)

1. **Which parties:** birthday parties whose day, on the park's own clock (its time zone, Bangkok's
   when none), is today or later. For K1 archived and cancelled ones are moved too (a party restored
   later then reads its allergies in the one place; staging has 60 archived upcoming parties, most
   of them Inbox tentatives); camps and workshops are not BEO parties and are not read. K2 lists
   only parties neither archived nor cancelled: the list is for cleaning parties that will happen.
2. **Which lines:** the places the one Allergies value reads (PART_ROUTES 10): Special Requests'
   labelled lines and the Day-of notes. The forms typed on staging were read first: only
   "Allergy: …". The label list covers the case and language variants the plan names; a sentence
   with no label and a mention inside a line are left (none typed on staging). Other notes are
   counted, never moved (`labelledElsewhere`; 0 on staging).
3. **"Already there" is line to line** (the same words, label, case, spacing and punctuation
   aside), not AI Fill's "its words appear anywhere in the box" rule (`allergySaidIn`): that rule
   would drop a line "milk" from Requests when the box says "milk chocolate is fine".
4. **The label is taken off in the box**, as AI Fill writes the box since story G.
5. **A Day-of line with no word at all** (a row of dashes) stays in the Day-of box; a bare label
   there moves as typed.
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

## 6. Not in this part

- **K3**, the "Other extra (type its price)" line in each package (D10): waits for the operations
  lead's answer (Q8).
- **K4**, retiring the side-sheet editor (R9): after the owner approves the record on the live app.
- **The live HR app's move** (section 4): waits for the owner's go.
