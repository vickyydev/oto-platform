# Signed documents: rebuild lost contracts and leaving letters

SCRUM-1090 (signed leaving letters cannot be downloaded) and SCRUM-1057
(signed contracts whose PDF files stayed on the old server's disk).
Plan written 30 November 2026 on branch `lane/signed-documents-20261130`
(from main 749f6fe4c).

**The owner's go (30 Nov 2026, his words):** "yes lets go with option 2
... make sure the layout is kept similar to old one so tom dont feel any
big difference."

That is the go to build and prove on **staging**. Production gets the code
and the rebuild **only on his separate word** (section 9).

Privacy: these are staff contracts and signatures. Nothing real is printed,
committed, attached or pasted. Checks on real data report counts and ids
only; tests and the staging pictures use ZZ TEST employees only.

---

## 0. What the read-only staging check found (30 Nov 2026)

Two one-off jobs on `oto-app-staging` (its own image and database login,
`begin read only`, storage existence by HEAD only, counts and ids printed).
Staging holds a copy of the park's HR data.

**Signed contracts: 75.** 20 have their file, **55 do not**.

| The 55 without a file | count |
|---|---|
| stored path is the old server's disk, `/uploads/signed-contracts/signed_contract_<id>.pdf` | 55 |
| signed in May 2026 | 55 |
| contract text as signed (`template_snapshot_html`) present | 55 |
| employee signature image present (PNG data URL) | 55 |
| signer's name present | 55 |
| stored signing date equals the app's own date of `signed_at` (DD/MM/YYYY, park clock) | 55 |
| file name in the path carries the contract's own id | 55 |
| employer (MD) signature image stored | 0 (the employer name and date are stored) |
| contract names a branch | 0 (so no letterhead, see below) |
| status active / superseded | 53 / 2 |
| policy attached | 0 |
| would be refused for a missing part | 0 |

The **20 surviving originals** (made by the old app, 9 of them in May 2026,
the rest July to November) are the yardstick for "the same layout": none
names a branch either, each holds two image objects (one signature picture
and its transparency layer, no logo), 18 are three pages, one is one page,
one four pages. That matches what the current builder makes from such a
record, so rebuilding with the app's own builder should give the GM the
document he knows. Section 3 adds a read-only `--compare` mode that proves
it on those 20 before anything is written.

**Signed leaving letters: 13, all without saved text** (11 resignation, 2
termination, 0 warning). All 13 hold the signature (data URL), the signer's
name and their offboarding record; none has a reason text; none has a stored
PDF path. One offboarding was edited after the letter was signed, but its
last working day and reason equal the letter's own snapshot. Production has
15 such letters (SCRUM-1090); the two extra were signed after the copy.

---

## 1. How it works today (code read)

**Leaving letter download**, `GET /api/employees/:employeeId/letters/:letterId/download`
(`apps/oto-app/server/routes.ts`, about line 9135): after the employee and
branch access checks, it uses `signedPdfPath`; when that is empty and the
letter has `renderedHtmlSnapshot` and a signature, it builds the PDF on the
spot with `generateSignedLetterPdf` and stores it. A letter made **without a
template** has `renderedHtmlSnapshot = ""`, the sign route
(`POST /api/letter-sign/:token`, about line 9050) therefore never made a PDF,
and the download ends at
`400 "Unable to generate signed PDF. Missing signature data."`.

**What the employee saw and signed** for such a letter
(`apps/oto-app/client/src/pages/letter-signing-page.tsx`, lines 194-258):
the title `Resignation Letter` (any other type reads `Termination Letter`),
and in the "Letter Content" box, word for word:

- `This is to confirm that <strong>{employee full name}</strong> is leaving the company voluntarily.`
  (resignation) or `... is leaving the company.` (any other type)
- `Reason: {offboarding reason text}`, only when the offboarding has one
- `Last working day: {DD/MM/YYYY}`, only when known; the date is the
  offboarding's `lastWorkingDay`, else the letter's `metadataJson.lastWorkingDay`

The name sent with the signature is the employee's full name, stored as the
letter's `employeeSignedName`.

**The template-letter PDF layout** (`apps/oto-app/server/pdf.ts`,
`generateSignedLetterPdf` + `wrapContentInDocument`, lifted from the old app
unchanged): A4, 20 mm margins, Segoe UI/Arial 14 px; the branch letterhead
(logo left, name and address right, rule under it) when the letter names a
branch; the letter's HTML; then an "Acknowledgment" block with the signature
picture, a line, "Employee Signature", "Name: ..." and "Date: DD/MM/YYYY".
The sign route passes the letter's branch as the letterhead.

**The signed-contract builder** (`generateSignedPdf`, same file), as the
contract sign route calls it (`POST /api/signing/:token/sign`, about line
7159): the contract's `templateSnapshotHtml` with any old signature section
removed, a "Signatures" block with the employee's signature, name and date
and the employer's block (signature, name, title, date when an MD signature
image was set, blank name lines otherwise), wrapped in the same document;
the letterhead only when the contract names a branch and its template's
`headerShowLogo` / `headerShowAddress` allow it.

**Where the files are** (`apps/oto-app/server/pdf-storage.ts`): signed
contracts at `<STORAGE_ENV_PREFIX>/contracts/signed_contract_<id>.pdf` in
the platform bucket (R2), letters at `<prefix>/letters/signed_letter_<id>.pdf`.
`ownPdfKey` (SCRUM-1047) maps every stored path, including the old disk's
`/uploads/signed-contracts/<name>`, to the key in the app's own bucket and
environment folder; all three download routes presign that key after a HEAD.
So a file written at `ownPdfKey(signedPdfPath)` opens through the existing
buttons with **no database change**.

**One-off data tools** in this app: plain `.mjs` scripts copied into the
image (`script/offboarding-census.mjs`, `script/seed-birthday-packages.mjs`,
with a dry run first), or TypeScript run with tsx locally. The rebuild needs
the app's own PDF builder (TypeScript, Puppeteer), so it is bundled into
`dist/` by `script/build.ts` like the QA worker (`dist/qa-worker.cjs`) and
runs on Render as a one-off job: `node dist/rebuild-signed-contracts.cjs`.
The runtime image already has Chromium (`PUPPETEER_EXECUTABLE_PATH`) and
`TZ=UTC`; no Dockerfile change.

---

## 2. Change 1: leaving letters open (SCRUM-1090)

### 2.1 The wording, in one place

New pure module `apps/oto-app/server/lib/signedDocumentRebuild.ts`:

- `leavingLetterFacts(letter, offboarding)` returns
  `{ title, employeeName, voluntarily, reasonText, lastWorkingDay }` by the
  signing page's own rules: name = `employeeSignedName` (what was signed);
  reason = the offboarding's `reasonText` only (as the page); last working
  day = the offboarding's, else the letter's metadata snapshot.
- `signingPageLetterHtml(facts)` returns the HTML: `<h1>Resignation Letter</h1>`
  (or `Termination Letter`) and the paragraphs of section 1 word for word,
  every value HTML-escaped, the date as DD/MM/YYYY on the park's clock
  (`formatParkSignedDate`, what a phone in Bangkok showed).
- `letterPdfBranchHeader(branch)`: the letterhead the sign route builds
  today (moved, not changed; the sign route calls it).
- Only `resignation` and `termination` get this wording. A warning letter
  without text keeps today's answer (0 on staging; noted in section 10).

### 2.2 Download builds it (the 15 on production)

In the download route, after the access checks and before the final
"Missing signature data" answer: when `signedPdfPath` is empty, the letter
has no `renderedHtmlSnapshot`, it is a resignation or termination letter,
and it holds the signature, build the HTML of 2.1, run it through
`generateSignedLetterPdf` with the letter's branch letterhead (as the sign
route does) **and the footer line of section 4**, store it with
`uploadSignedLetterPdf`, set `signedPdfPath` (only where it is still
empty), log one line `[LetterPdf] built from the signing record letter=<id>`
(id only), and serve it as every stored letter is served. The second
download serves the stored file; nothing is rebuilt.

**Nothing is built when the record no longer says what was signed**
(`leavingLetterRefusals`, checked before the build; Download keeps a 400
with a plain message and logs one line, the id only,
`[LetterPdf] not rebuilt: <reason> letter=<id>`):

- `offboarding-changed-after-signing`: the offboarding was saved after the
  letter's `signedAt` (`PATCH /api/employees/:employeeId/offboarding` can
  still change the last working day and reason; Onboard Again saves it too)
  **and** the reason or last working day the letter would print is no longer
  the letter's own copy taken when it was made (`metadataJson.reasonText`,
  `metadataJson.lastWorkingDay`, the day compared on the park's clock). A
  later save with the same values builds as normal.
- `signed-date-differs`: a stored `employeeSignedDate` that is not the park
  date of `signedAt` (the contract tool's own rule), so the Acknowledgment
  never shows a date the record does not hold.

### 2.3 New letters without a template get their PDF at signing

In the sign route, when the letter has no snapshot and is a resignation or
termination letter, build the same HTML from the offboarding as the page
just showed it, and store the PDF as signing does today for template
letters. **No footer line**: this one is made at signing, so it is the
original. This stops new letters from joining the 15. (Kept as a separate
commit so it can be held back if the owner prefers.)

### 2.4 What does not change

Template letters, warning letters, the signing page, the access checks, the
letter list, the existing on-demand path for template letters, every stored
path and key.

---

## 3. Change 2: the contract rebuild tool (SCRUM-1057)

`apps/oto-app/server/tools/rebuild-signed-contracts.ts`, bundled to
`dist/rebuild-signed-contracts.cjs` (third esbuild entry in
`script/build.ts`). Locally: `npx tsx server/tools/rebuild-signed-contracts.ts`.

### 3.1 What it rebuilds from

For each signed contract (`signing_status = 'signed'`) with a stored path,
exactly what the sign route passed to `generateSignedPdf`, read from the
record:

| builder input | taken from |
|---|---|
| html | `template_snapshot_html` |
| signer name | `employee_signed_name`, else `signature_name` |
| signed at | `signed_at` (the builder prints its park date; equal to the stored date for 55/55) |
| employee signature | `employee_signature_image` |
| employer block | the stored snapshot (`employer_signature_image`, name, title, date), passed **only when the image is stored**, as the sign route did (so 0 of 55) |
| letterhead | `contractPdfBranchHeader(template, branch)`: the sign route's rule moved into the module of 2.1 and called by both; none of the 55 names a branch |
| footer | section 4 |

It never reads today's MD settings or today's employee record.

### 3.2 Flags

| flag | what it does | writes |
|---|---|---|
| *(none)* | **dry run** (default): signed contracts, file present, missing and ready, refused (by reason); ids of the ready and refused ones | nothing |
| `--build` | dry run that also renders every ready PDF in memory; prints id, pages and bytes; lists any failure | nothing |
| `--compare` | for contracts whose original file **is present**: rebuild in memory, compare with the original (page count, image count, extracted text with whitespace normalised and the footer line removed, by the app's `pdf-parse`); prints match counts and the ids that differ, never the text | nothing |
| `--write` | builds and writes the missing, ready ones | the missing files only |
| `--only=<id,...>` | limits any mode to these contract ids | |
| `--limit=<n>` | at most n records in this run | |

Unknown flags, `--write` with `--compare`, or storage other than `s3` stop
the run before anything is read (exit 2).

### 3.3 Safety rules

1. **Dry run by default**; nothing is written without `--write`.
2. **The database is only read**: one `BEGIN READ ONLY` transaction reads the
   rows, then closes, before any rendering. No row is changed.
3. **The key is the one the record already names**: `ownPdfKey(signed_pdf_path)`.
   A path that names no key, or a file name whose id is not the contract's
   own, is refused.
4. **Never overwrites**: HEAD the key right before each write; present means
   skipped. The PUT also carries `If-None-Match: *` so a file that appears
   in between is not replaced (R2's answer to that header is proven on
   staging first, step 8.9; the HEAD stays the first guard either way).
5. **Refuses a record that lacks its text, signature image (PNG data URL),
   signer name or signing date**: listed by id and reason, never built or
   written; the complete ones go ahead.
6. **One log line per file written**:
   `[rebuild-signed-contracts] wrote contract=<id> key=<key> bytes=<n> pages=<n> at=<iso>`,
   then a HEAD confirms the stored size. The object carries metadata
   `rebuilt-from=signing-record`, `rebuilt-at=<iso>`, `contract-id=<id>`.
7. **Idempotent**: a second `--write` finds every file present and writes 0.
8. Sequential, one Chromium at a time; exit 1 when any build or write failed.
9. Prints counts, ids, keys and sizes only: never a name, text or image.
10. **Only the old server's disk, unless named**: a missing file whose stored
    path is not `/uploads/signed-contracts/signed_contract_<own id>.pdf`
    (an old storage bucket's path, or the app's own) is refused as
    `not-old-disk`, because its original may still sit in the old bucket and
    a rebuilt copy would shadow it for good (the app reads only its own
    bucket and the tool never replaces a file). Such a record is built and
    written only when `--only` names it. A file that is present is still
    `present`, so `--compare` reads it as before.

---

## 4. The footer line

`generateSignedPdf` and `generateSignedLetterPdf` take one new optional
last argument, `{ footerLine?: string }`. When given, Chromium prints it at
the foot of every page (`displayHeaderFooter`, an empty header, the footer
in 8 px grey, inside the existing 20 mm bottom margin, the BEO PDF's
pattern). The margins, the content area and the page breaks are unchanged,
and without the option the PDF is made exactly as before. The line is
`Rebuilt from the signing record on DD/MM/YYYY` (English, the park's date
of the rebuild), made by `rebuiltFooterLine(now)` in the module of 2.1.

It appears on: every contract the tool writes; every leaving letter the
download fallback builds. Not on: anything signed from now on, including
2.3.

---

## 5. Files touched

| file | change |
|---|---|
| `apps/oto-app/server/lib/signedDocumentRebuild.ts` | new: wording, facts, letterheads, footer line, contract rebuild input and refusal rules |
| `apps/oto-app/server/pdf.ts` | optional footer line on the two signed builders |
| `apps/oto-app/server/routes.ts` | letter download fallback (2.2); sign-time build (2.3); the two sign routes call the moved letterhead helpers |
| `apps/oto-app/server/tools/rebuild-signed-contracts.ts` | new: the tool |
| `apps/oto-app/script/build.ts` | third bundle entry |
| `apps/oto-app/tests/signed-documents.check.ts` | new, no database (6.1) |
| `apps/oto-app/tests/signed-documents-routes.check.ts` | new, database + routes (6.2) |
| `apps/api/test/s1057-1090-signed-documents.test.ts` | new: runs 6.2 on a fresh test database |
| `apps/api/test/s217b-r6-review.test.ts` | `pdf.ts` hash with its SCRUM-1090/1057 comment |
| `.github/workflows/ci.yml` | two steps after "The app's restored contract path checks" |

Not touched: `pdf-storage.ts`, `storage/s3Client.ts`, the schema, any
migration, the client, the Dockerfile.

---

## 6. Tests and gates

### 6.1 `tests/signed-documents.check.ts` (no database; Chrome renders)

- wording: resignation reads "voluntarily", termination does not; the
  Reason line only with a reason text; the last day from the offboarding,
  else the metadata; a 17:00 UTC timestamp prints the next Bangkok date;
  a name or reason with `<`, `&` or quotes is escaped
- a ZZ TEST letter and a ZZ TEST contract rendered with and without the
  footer: same page count; the footer text only on the footer version; the
  letter's text holds the title, the paragraphs, "Acknowledgment", the name
  and date
- the tool's planner over in-memory rows and a stand-in bucket (the
  `contract-pdf-paths.check.ts` pattern): dry run, `--build` and `--compare`
  write nothing; `--write` writes only missing ready files at the named key;
  a present file keeps its bytes; a second run writes 0; `--only` and
  `--limit` hold; each refusal reason is listed and never written; a 412 on
  the conditional PUT counts as present; one log line per file
- a letter's refusals: another stored signing date; an offboarding saved
  after the signing with another last working day or reason (the same day
  at another hour on the park's clock is no change); saved before the
  signing builds; no save time or no copy is checked as if saved after
- `not-old-disk`: a missing file at an old bucket's or the app's own path
  is refused and never written, and written when `--only` names it; a
  present one is still compared

### 6.2 `tests/signed-documents-routes.check.ts` (migrated database, the app's routes through `tests/harness/serve-routes.ts`, stand-in bucket, Chrome)

- a signed ZZ TEST resignation letter with no text: Download answers 302,
  the stored object is a PDF with the wording and the footer line, the
  letter now names it; a second Download builds nothing new (same object)
- the same for a termination letter (no "voluntarily")
- a signed ZZ TEST letter whose offboarding's last working day is changed
  afterwards (PATCH): Download answers 400, builds and stores nothing, logs
  `[LetterPdf] not rebuilt: offboarding changed after signing letter=<id>`
  and nothing else about it; a second Download the same
- a warning letter with no text still answers 400 "Missing signature data"
- a template letter is unchanged
- a user without access to the branch gets 403 and nothing is built
- a resignation letter without a template signed now has its PDF at
  signing, with no footer line
- the tool end to end against the same database: dry run writes nothing;
  `--write --only=<zz id>` writes the one file at the old-disk path's key,
  and the contract's Download opens it; a re-run writes 0

### 6.3 Gates (unpiped, before landing)

- `apps/oto-app`: `npm ci --ignore-scripts` first (the worktree has no app
  modules), then `npm run check:ratchet`, `npm run build` (the bundle
  exists), `npx tsx tests/signed-documents.check.ts`,
  `npx tsx tests/contract-pdf-paths.check.ts`
- `apps/api`: `pnpm --filter @oto/api typecheck`; eslint on the changed api
  test files; vitest on `s1057-1090-signed-documents.test.ts`,
  `s217b-r6.test.ts` (runs `documents.check.ts`) and every
  `apps/api/test/*review*.test.ts` (the text pins), with
  `PUPPETEER_EXECUTABLE_PATH` set to the laptop's Chrome and `TZ=UTC`
- no hosted-CI watching

---

## 7. Commits (CONTRIBUTING.md; explicit file lists; no attribution lines)

1. `feat(oto-app): open a leaving letter signed without a template`:
   module, `pdf.ts` footer option, download fallback, pin hash. Refs: SCRUM-1090
2. `feat(oto-app): make a template-less leaving letter's PDF at signing`:
   2.3 only. Refs: SCRUM-1090
3. `feat(oto-app): rebuild signed contracts whose file was lost`:
   the tool, bundle entry, contract letterhead helper. Refs: SCRUM-1057
4. `test(oto-app): prove rebuilt letters and contracts`:
   checks, api test, CI steps. Refs: SCRUM-1090, SCRUM-1057
5. `docs(progress): ...` for the proof record (main only)

---

## 8. Staging proof (ZZ TEST only)

Staging HR app now runs 568e06c0. Order matters: the "before" letters are
signed **before** the lane is deployed.

1. **Before, on today's staging:** create ZZ TEST Leaver A (resignation
   offboarding, a last working day, a ZZ reason text) and ZZ TEST Leaver B
   (termination, no reason). Generate Letter without a template for each,
   sign both on the signing page (drawn signature). Download answers
   "Missing signature data" for both: picture.
2. **ZZ TEST contract in the 55's shape:** ZZ TEST Contract C gets a contract
   from a template and signs it on the signing page. Download its signed
   PDF and keep it (ZZ only) as "the original". A one-off job, refusing
   unless the employee's name starts with `ZZ TEST`, sets its
   `signed_pdf_path` to `/uploads/signed-contracts/signed_contract_<id>.pdf`
   and deletes its object, so it is exactly one of the 55. Download now
   answers "not found": picture.
3. Land on main, push, deploy `oto-app-staging` at the pushed SHA, wait
   for live.
4. Job `node dist/rebuild-signed-contracts.cjs`: expect 76 signed, 20
   present, 56 missing and ready (55 + C), 0 refused.
5. Job `--build`: 56 built, 0 failed, pages and bytes listed.
6. Job `--compare`: the 20 originals' page, image and text parity counts.
   All 20 matching text is the acceptance; a page-count difference from a
   different server font is reported to the owner as a note, not hidden.
7. Job `--write --only=<C>`: 1 written, its log line.
8. Job `--write --only=<C>` again: 0 written, 1 present.
9. R2 and `If-None-Match`: one PUT of the same bytes to C's (now present)
   key with the header answers 412 and leaves the object unchanged (ETag
   before and after). If R2 ignores the header, the tool drops it and the
   HEAD check alone guards (noted on SCRUM-1057).
10. In the app: C's Download Signed PDF opens the rebuilt PDF. Picture:
    the original of step 2 beside the rebuilt one (same layout, the footer
    line the only addition).
11. Leaver A and B: Download now opens each letter. Pictures: the
    resignation letter (with Reason, "voluntarily") and the termination
    letter, footer line visible. A second download serves the same file.
12. ZZ TEST Leaver D: a resignation letter without a template signed after
    the deploy has its PDF at once, no footer line: picture.
13. The 55 real contracts on staging are **not** written (dry run,
    `--build` and `--compare` only); the 13 real letters are not opened.
14. Read-only count job afterwards: the real counts are unchanged except
    C's file. Jira: SCRUM-1090 and SCRUM-1057 comments with the ZZ TEST
    pictures and the job counts; walk both to Deployed on the staging proof.

---

## 9. Production release plan (only on the owner's word)

Production's HR app (`oto-app-production`) runs **6cd1569d7**. Plain main
must not go there: main carries 52 later commits (face clock-in, payroll,
till and BEO work, schema changes) production does not have. Between
6cd1569d7 and main, `pdf.ts`, `pdf-storage.ts`, `script/build.ts` and the
letter and contract routes are identical, so the cherry-picks apply clean.

### 9.1 Prepare the branch (no deploy)

```
git fetch origin
git switch -c production/oto-app-signed-documents 6cd1569d7
git cherry-pick <the code commits of section 11, in its order>
git diff --stat 6cd1569d7..HEAD        # only the files of section 5
cd apps/oto-app && npm ci --ignore-scripts && npm run build
npx tsx tests/signed-documents.check.ts
cd ../api && npx vitest run test/s217b-r6-review.test.ts test/s1057-1090-signed-documents.test.ts
git push origin production/oto-app-signed-documents
```

(The same pattern as `production/oto-app-stuck-clock-in-1074`. The 2.3
commit is left out if the owner holds 2.3 back. Docs commits stay on main.)

### 9.2 On his word

0. **Read-only letter check, before the deploy** (a one-off job on the image
   production runs now: `job.mjs oto-app-production` with the script below
   passed as base64, `node -e "eval(Buffer.from('<base64>','base64').toString())"`;
   `set search_path to otoapp`, `begin read only`, counts and ids only). It applies the Download rules of 2.2 to the signed
   leaving letters without text or file, so the owner knows how many, if
   any, stay closed before anything is released:

   ```js
   const { Client } = require('pg');
   const park = (v) => {
     const t = new Date(v);
     if (Number.isNaN(t.getTime())) return String(v);
     const [y, m, d] = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(t).split('-');
     return `${d}/${m}/${y}`;
   };
   (async () => {
     const c = new Client({ connectionString: process.env.DATABASE_URL });
     await c.connect();
     await c.query('set search_path to otoapp');
     await c.query('begin read only');
     const { rows } = await c.query(`
       select l.id, (extract(epoch from l.signed_at) * 1000)::float8 as signed_ms, l.employee_signed_date,
              l.metadata_json, o.id as off_id, o.reason_text,
              (extract(epoch from o.last_working_day) * 1000)::float8 as day_ms,
              (extract(epoch from o.updated_at) * 1000)::float8 as saved_ms
         from employee_letters l left join employee_offboarding o on o.id = l.offboarding_id
        where l.status = 'signed' and l.letter_type in ('resignation', 'termination')
          and coalesce(l.rendered_html_snapshot, '') = '' and coalesce(l.signed_pdf_path, '') = ''
          and coalesce(l.signature_image_url, '') <> '' and l.signed_at is not null`);
     await c.query('commit');
     await c.end();
     const dateDiffers = [], changed = [];
     let opens = 0;
     for (const r of rows) {
       const meta = r.metadata_json && typeof r.metadata_json === 'object' ? r.metadata_json : {};
       const signedMs = Number(r.signed_ms);
       let closed = false;
       if (r.employee_signed_date && r.employee_signed_date !== park(signedMs)) { dateDiffers.push(r.id); closed = true; }
       if (r.off_id && (r.saved_ms === null || Number(r.saved_ms) > signedMs)) {
         const day = r.day_ms !== null ? Number(r.day_ms) : meta.lastWorkingDay;
         const nowDay = day ? park(day) : null;
         const copyDay = meta.lastWorkingDay ? park(meta.lastWorkingDay) : null;
         if ((r.reason_text || null) !== (meta.reasonText || null) || nowDay !== copyDay) { changed.push(r.id); closed = true; }
       }
       if (!closed) opens += 1;
     }
     console.log(JSON.stringify({ letters: rows.length, opens, signedDateDiffers: dateDiffers, offboardingChangedAfterSigning: changed }));
   })();
   ```

   Expected from staging: 13 letters (production 15), every one opens; one
   offboarding there was saved after its letter was signed with the same
   values, which opens. Any id in either list is reported to the owner
   (ids only): that letter keeps answering 400 after the release, and the
   choice of what to do with it is his.
1. `node C:/oto-data/golive/scripts/deploy.mjs oto-app-production <branch SHA>`,
   then `deploy.mjs wait oto-app-production`. The pre-deploy migrate is a
   no-op (no migration in these commits).
2. Dry run: `node C:/oto-data/golive/scripts/job.mjs oto-app-production "node dist/rebuild-signed-contracts.cjs"`.
   Expect 55 missing and ready, 0 refused, about 21 present. **Stop and
   report to the owner unless the ready ids are exactly the 55 ids of
   SCRUM-1057** (the old server's disk paths): a different count, an extra
   or a missing id, or any refusal (ids and reasons; `not-old-disk` means a
   stored path in an old storage bucket whose original may still exist
   there) stops here. A `not-old-disk` record is rebuilt only on his word,
   by naming it with `--only`.
3. `... "node dist/rebuild-signed-contracts.cjs --build"`: 55 built, 0 failed.
4. `... "node dist/rebuild-signed-contracts.cjs --compare"`: parity counts
   on the surviving originals.
5. `... "node dist/rebuild-signed-contracts.cjs --write --only=<one id>"`:
   the contract the GM asked for first; he opens it in the HR app and
   confirms it reads as before.
6. `... "node dist/rebuild-signed-contracts.cjs --write"`: the rest (54
   written, 1 present).
7. `... --write` again: 0 written (idempotent). Keep the job log (keys and
   ids) in `C:/oto-data/golive/` as the record of what was written.
8. Letters: nothing to run. The first Download of each of the 15 builds and
   stores it, except any that step 0 listed, which keep answering 400. A
   read-only count job later reports how many now have a file.
9. Jira comments on both tickets (counts only, ZZ TEST pictures from
   staging), STATUS update, the memory note "production HR app runs <SHA>".

### 9.3 Rollback

Redeploy `oto-app-production` at 6cd1569d7. The written contract files stay
where the records point and keep opening on 6cd1569d7 (SCRUM-1047 is in
it). Letters already built keep their stored PDF and also keep opening.
Removing written files, if ever wanted, is a key list from the step 7 log.

---

## 10. Notes for the owner (decided this way unless he says otherwise)

1. The rebuilt documents use the app's own builder, so the layout is the one
   the old app printed; the only visible addition is the small footer line.
2. A leaving letter prints what the employee's signing page showed, in the
   app's letter layout: title, the confirmation sentence, the reason (only
   when the offboarding has a reason text; none of the 13 on staging has),
   the last working day, then the signature, name and date. The tick-box
   sentence on the signing page is not printed, as for template letters.
3. A termination letter keeps the page's own words, "is leaving the
   company." (the page wrote no "voluntarily" for it).
4. Warning letters made without a template are not covered (none signed on
   staging); they keep today's answer.
5. If the old disk's original files ever turn up, the tool never replaces a
   file: putting an original back over a rebuilt one would be a separate,
   deliberate step on his word.
6. Letters signed from now on without a template get their PDF at signing
   (2.3), without the footer line, so the fault does not come back.
7. A leaving letter is not rebuilt when its record no longer says what the
   employee signed: its offboarding's last working day or reason was
   changed after the signing, or its stored signing date is not the date of
   its signing time. Download then says so (400) and builds nothing, rather
   than print words the employee never saw. Step 9.2.0 counts these before
   release (0 expected).
8. A contract whose stored path points at an old storage bucket rather than
   the old server's disk is not rebuilt by the plain run, because its
   original may still exist in that bucket; it is rebuilt only by name, on
   his word (9.2 step 2).

---

## 11. As built (30 Nov 2026; landed on main at fad4efc19)

Six code commits on top of this plan, in this order (ids as on main):

| commit | what | production |
|---|---|---|
| 8c287106c `feat(oto-app): open a leaving letter signed without a template` | `server/lib/signedDocumentRebuild.ts`, the `pdf.ts` footer option, the Download fallback, the letter sign route's letterhead helper, the `pdf.ts` pin hash | cherry-pick |
| 0a26eb97f `feat(oto-app): rebuild signed contracts whose file was lost` | `server/lib/signedContractRebuild.ts`, `server/tools/rebuild-signed-contracts.ts`, the bundle entry, the contract sign route's letterhead helper | cherry-pick |
| 4a6a7830b `test(oto-app): prove rebuilt leaving letters and contracts` | the two checks, `apps/api/test/s1057-1090-signed-documents.test.ts`, the two CI steps | cherry-pick |
| 5908229dc `feat(oto-app): make a template-less leaving letter's PDF at signing` | section 2.3 and its check lines | cherry-pick unless held back |
| 3466c6fb3 `fix(oto-app): keep a leaving letter closed when its record changed` | the letter refusals of 2.2 (`leavingLetterRefusals`), the Download's 400 and its log line, their checks | cherry-pick |
| 42afa3300 `fix(oto-app): rebuild only contracts lost from the old server's disk` | `not-old-disk` (3.3 rule 10), its checks | cherry-pick |

Where it differs from the sections above:

- **Two modules, not one.** The letter's wording, the footer line and the
  letter letterhead are in `signedDocumentRebuild.ts`; the contract's
  letterhead, the rebuild input and refusals, the flags, the run and the
  bucket store are in `signedContractRebuild.ts`. The tool file only wires
  the database, the bucket, the builder and the PDF reader.
- **Section 2.3 is the fourth commit**, not the second: the commits before
  it carry no test of it, and the two review fixes after it apply cleanly
  without it (checked with `git merge-tree`), so holding it back is leaving
  out that one cherry-pick. A failure to build at signing is caught: the
  letter is signed as before and its first Download builds it (with the
  footer line).
- **Review round (30 Nov), two guards added**: a leaving letter whose
  record no longer says what was signed is not rebuilt (2.2: the
  offboarding changed after the signing, or another stored signing date),
  and a missing contract file whose stored path is not the old server's
  disk is rebuilt only by name (3.3 rule 10). The production steps gained
  the read-only letter check before release (9.2 step 0) and the stop
  unless the ready ids are exactly the 55 (9.2 step 2).
- **One more refusal reason**, `signed-date-differs`: a stored signing date
  that is not the date the builder prints (0 of 55 on staging). `no-key` and
  `not-own-name` are the stored-path refusals of 3.3.3.
- **The letter fallback also needs `signed_at`**; without it the letter keeps
  today's answer rather than printing a date the record does not hold.
- **`--compare` compares text without whitespace** (and without the footer
  line), so a different line break is not a difference; pages and image
  objects are compared as counts.
- **`--only` naming an id that is no signed contract stops the run (exit 2)**
  after the read and before anything is built or written.
- The routes check runs the bundled tool instead of its source with
  `SIGNED_DOCUMENTS_TOOL=bundle` (after `npm run build`); proven locally.
- The six commits apply cleanly onto 6cd1569d7 (checked with
  `git merge-tree`, no branch made); `pdf.ts`, `pdf-storage.ts`,
  `script/build.ts` and the new files come out identical to main's.

---

## 12. Landed, proven on staging, production prepared (30 Nov 2026)

**Main.** Landed at `fad4efc19` (normal push, after a rebase onto
`379b4ac9f`; nothing under `apps/oto-app` or the CI file had moved). Focused
gates on the rebased lane: the app's typecheck ratchet (410/411, no error in
the changed files), `pnpm --filter @oto/api typecheck`, eslint on the two
changed api tests, `tests/signed-documents.check.ts` (21 of 21),
`tests/contract-pdf-paths.check.ts`, and vitest over
`s1057-1090-signed-documents.test.ts`, `s217b-r6.test.ts` and the 28
`*review*` files that read the touched files: 610 of 611; the one failure is
the payroll route census in `s217b-r7-payroll-cross-review` that also fails
on main (the lane does not touch payroll).

**Staging** (`oto-app-staging` deployed by name at `fad4efc19`, live
15:06:48 UTC). ZZ TEST only; pictures and receipts in
`docs/qa/proof-2026-11-30/SCRUM-1090/staging/` (README there). The order of
section 8 was kept: the ZZ TEST letter was signed on the previous version
(568e06c0), so it is exactly one of the 15.

| step | result |
|---|---|
| before: the ZZ TEST resignation letter, no template, signed | Download answered 400 "Missing signature data" |
| ZZ TEST contract signed, then put in the 55's shape by a one-off job (ZZ TEST names only, one activity row) | its file gone, stored path the old server's disk |
| tool, dry run (all records) | signed 76, present 20, missing and ready 56 (the 55 + the ZZ TEST one), refused 0 |
| `--write --only=<ZZ TEST>` | 1 written (70,226 bytes, 3 pages), the record unchanged |
| `--build` (all, nothing written) | 55 built, 0 failed |
| `--compare` (every file present, nothing written) | 21 of 21 the same pages, pictures and text (the 20 originals and the ZZ TEST one) |
| `--write --only=<ZZ TEST>` again | 0 written, 1 present |
| the contract's Download Signed PDF in the HR app | the rebuilt file; beside the original: same pages and layout, the footer line the only addition |
| the letter's Download in the HR app | the PDF, built once (one log line), stored; a second Download gives the same file |
| a new ZZ TEST letter without a template signed after the deploy | PDF made at signing, no footer line |
| read-only letter check (9.2 step 0) on staging | 13 letters, 13 open, none refused |
| clean-up | the ZZ TEST contract archived; the ZZ TEST employee is offboarded (resigned, last day passed) |

The 55 real contracts on staging were **not** written, and the 13 real
letters were not opened.

**Production, prepared only (nothing deployed, nothing written).**

- Branch `production/oto-app-signed-documents` (head `a583742b1`) = `6cd1569d7` + the six code
  commits of section 11 (all six, 2.3 included), pushed. `pdf.ts`,
  `pdf-storage.ts`, `script/build.ts`, both lib files, the tool, both checks
  and the api test are byte-identical to main's.
- Read-only job on `oto-app-production` (its own image and settings, one
  `READ ONLY` transaction, HEAD only), script
  `production-readonly-check.js` beside this plan: the rebuild tool's dry run
  without the tool in the image, plus step 0's letter rules. First checked on
  staging, where it gave the tool's own counts and the same 55 ids.
  - Contracts: **signed 78, present 23, missing and ready 55, refused 0**;
    the 55 ready ids are the 55 staging found (the SCRUM-1057 set).
  - Leaving letters without text or file: **15, all 15 open**, none with
    another signing date, none whose offboarding changed after signing.
- So steps 0 and 2 of 9.2 are already answered: after the deploy the dry
  run should show 55 ready, 0 refused, 23 present.
- Gates on that branch (its own install): the app's typecheck ratchet,
  `npm run build` (the tool bundle is in `dist/`), both app checks, and
  vitest `s1057-1090-signed-documents.test.ts` (10 of 10, the routes check
  with the bundled tool). `s217b-r6-review.test.ts` has one failure there,
  the `beo-routes.ts` byte pin, which already fails on `6cd1569d7` itself
  (that file is not touched here); the `pdf.ts` pin this work moves matches.
