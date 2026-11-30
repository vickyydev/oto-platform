# SCRUM-1090 / SCRUM-1057 staging proof (30 Nov 2026)

HR app staging, ZZ TEST records only. The plan and the full record are in
`docs/progress/plans/signed-documents-20261130/PLAN.md` (sections 8 and 12).

| when (UTC) | what |
|---|---|
| 14:59-15:01 | `before.mjs` on the previous version (568e06c0): ZZ TEST employee, contract signed, resignation letter without a template signed; Download answered "Missing signature data" |
| 15:02 | `lose-file.job.js` (one-off job, ZZ TEST names only): the ZZ TEST contract's file removed and its path set to the old server's disk, as the 55 |
| 15:03 | main `fad4efc19` pushed; `oto-app-staging` deployed by name |
| 15:06:48 | `fad4efc19` live |
| 15:07-15:18 | the rebuild tool as one-off jobs: dry run, `--write --only`, `--build`, `--compare`, `--write --only` again |
| 15:09-15:17 | `after.mjs` and `after-letter.mjs` in the HR app, then `cleanup.mjs` (contract archived) |

Every picture is of a record made after 14:59 UTC; the letter and contract
pictures after the 15:06:48 deploy.

## Pictures

- `before-letters-row.png`, `before-letter-download.png`: the ZZ TEST
  resignation letter, Signed, and what its Download gave before the release.
- `contract-detail.png`, `contract-preview.png`: the ZZ TEST contract in the
  HR app after the rebuild: Signed, Download Signed PDF, Contract Preview.
- `contract-page1-original-vs-rebuilt.png`,
  `contract-page3-original-vs-rebuilt.png`: the PDF that Download Signed PDF
  gives now (right) beside the one the app made at signing (left): the same
  pages and layout; the line "Rebuilt from the signing record on 30/11/2026"
  is the only addition.
- `letter-rebuilt.png`: the PDF the letter's Download gives now: the signing
  page's words, the reason and last working day, the signature, name and
  date, the footer line.
- `letter-at-signing.png`: a ZZ TEST resignation letter without a template
  signed after the release: PDF at signing, no footer line.

## Numbers (`after.json`, `receipt.json`; the tool's own lines)

- Tool on staging, dry run over every record: signed 76, present 20, missing
  and ready 56 (the 55 + the ZZ TEST one), refused 0.
- `--write --only=<ZZ TEST>`: 1 written, 70,226 bytes, 3 pages; again: 0
  written, 1 present.
- `--build`: 55 built, 0 failed, nothing written. `--compare`: 21 of 21 with
  the same pages, pictures and text.
- Rebuilt contract against the original: 3 and 3 pages, the same text apart
  from the footer line.
- Letter: one "built from the signing record" log line; the second Download
  gives the same file; the letter names its file now.
- Read-only letter check on staging: 13 real letters, all 13 would open.
- The 55 real contracts were not written; the 13 real letters not opened.
