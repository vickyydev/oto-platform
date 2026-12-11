# Old flyer and QR discounts on the new till: work brief

**Authorisation.** The owner gave the explicit go for the production move on
11 December and asked on the same morning that the new till must redeem the
discounts of the old till system. This brief is that task. Questions relayed
through a chat never narrow it. What needs the owner's decision is listed in
the report, not guessed and not built.

**Deadline.** The park sells from 10:00 today. Work fast: no CI wait, no pull
request, no long test suites. One branch, one push, one short report.

## 1. The goal

Every discount in the park's "Discount & QR Code Knowledge Base" (10 pages,
PDF) can be redeemed at the new till **by scanning the same QR code on the same
flyer**, with the same value and the same rule, at the Central branch
(`hkt-central`). Nothing already on production changes.

## 2. What is already known (verified in code and data this morning)

- The till already has the mechanism. A voucher type
  (`promo.voucher_definition`, `packages/db/src/schema/promo.ts`) with
  `code_mode = 'fixed'` and a `fixed_code` is redeemed when the till receives
  that code: `fixedCodeDefinition` and `fixedRedemptionRow` in
  `apps/api/src/services/vouchers.ts` (from line 1621). The scanned text is
  trimmed and upper-cased, must match `^[0-9A-Z-]{4,32}$`, and is redeemed
  against the type with the type's own window and limits. Every redemption
  mints its own voucher row with source `fixed`.
- All twelve promotion QR codes in the PDF were read this morning. **Each one
  is a 16-character code that fits the fixed-code rule after upper-casing.** So
  this is expected to be a data task: new voucher types, no change to the till
  or the api.
- Two codes repeat across pages: the 100 baht code is printed for both the
  Google review reward and the Instagram reward. That is one voucher type.
- Production already has nine voucher types (the booth's). **Do not change,
  rename or archive any of them.** One of them (`spin-voucher-100`) is already
  a fixed-code type: where a setting is not stated in the PDF, copy that type's
  choice (offline policy, single use, cost, limits).
- A voucher type is created by `createVoucherDefinition` in
  `apps/api/src/services/voucher-definitions.ts` (around line 900). The rules
  a type can carry (what a discount comes off, limits, window) are
  `VoucherPromoRulesSchema` in `packages/shared`.

## 3. What to deliver

1. **A tool**, `tools/data/old-voucher-types.mjs`, in the style of
   `tools/data/booth-data-copy.mjs` (same flags and guards):
   - `--target <connection> --spec <path> [--apply] [--report <path>]
     [--allow-remote-target]`; dry run unless `--apply`.
   - Reads the list of types from a spec file **outside the repository**.
   - Writes exactly the row the service would write for the same input, in one
     transaction, with one `core.audit_log` row per type (action in the style
     of the other tools, request id `tool:old-voucher-types`), the code shown
     as `[redacted]` in the audit row as the service does.
   - Safe to run twice: the second run changes nothing and writes no audit row.
   - Refuses, before writing anything, when a code in the spec already belongs
     to another live type, or when a type's slug exists with different values.
   - Never prints a code. Print the last four characters only.
2. **The spec**, `C:\oto-data\golive\old-vouchers\spec.json` (private folder,
   already holds `decoded.json`: page, position and content of every QR read
   from the PDF). One entry per promotion: slug, English and Thai name, kind,
   value, what it comes off, limits, window, the code, the PDF page.
3. **A report**, `docs/progress/plans/till-on-production/reports/old-vouchers.md`,
   with **no codes in it**: one table row per promotion (what the PDF says, how
   it is set up, what the cashier does at the new till), then the open points
   of section 5.
4. **A rehearsal** on a local copy: create your own database from the local
   copy named in the hand-over message, run dry run, apply, second run, and show
   with one query per type that the till's own look-up
   (`fixedCodeDefinition`'s query) finds it. Put the counts in the report.

## 4. The promotions, as read from the PDF (confirm each against the page)

| Promotion | Value | Comes off | QR in the PDF |
|---|---|---|---|
| TOPS flyer | 10 % | one child ticket | page 1 |
| TOPS flyer | 20 % | one child ticket | page 1 |
| Central Department Store | 10 % | one child ticket | page 2 |
| Central Department Store | 20 % | one child ticket | page 2 |
| Airport flyer | 250 baht | admission tickets or a restaurant order, once per visit | page 3 |
| School flyer | 250 baht | admission tickets or a restaurant order, once per visit | page 3 |
| Google review and feedback | 100 baht | admission or restaurant | page 4 |
| Instagram tag reward | 100 baht | one child ticket | page 6, same code as page 4 |
| Sale booth | 50 %, 20 %, 10 % | one child ticket | page 5, three codes in one row: map each by its own caption |
| Mascot QR | 150 baht | child ticket | page 7 |

The PDF's general rules: a discount applies to one child ticket unless stated;
adults and further children are added separately; no combining unless a manager
approves.

## 5. Report these, do not build them

- **"One child ticket only."** Read how the pricing engine applies a percentage
  voucher with a ticket scope. If it discounts every child ticket on the bill
  and not one, say so exactly, with the file and line. Do not change the engine.
- **Two different rules on one code** (Google review: admission or restaurant;
  Instagram: one child ticket). Say which rule the single type carries and why.
- **Instagram and Mascot activation.** The PDF describes a "QR Activation page"
  and a six-character guest code before the till scan. Find where that page and
  those codes live (search `apps/radar`, `imports/`), say whether the new till
  needs anything from it, and propose. Do not build.
- **Not vouchers:** "Thai child ticket 2 hours 200 baht incl. one adult" is a
  till button. Say whether a matching ticket package exists in the copied
  catalogue. List the Chalong branch promotions as "not set up": the new till
  runs at Central only.
- **Two vouchers on one bill.** Say what the till does today when a second
  voucher is scanned.
- Anything in the PDF that does not fit a fixed-code voucher type.

## 6. Rules

- **Never run the tool against staging or production.** The lead session
  reviews the branch, rehearses it again and runs it.
- **The repository is public. No QR content and no code, whole or in part
  beyond the last four characters, in any commit, file, report or log line.**
  The spec and `decoded.json` stay in the private folder.
- No change under `apps/` or `packages/`. If one seems needed, stop and write
  why in the report.
- No personal data anywhere. No `git stash`. No force push. Do not touch `main`.
- Branch `codex/old-vouchers-20261211` from `origin/main`; commits follow
  `CONTRIBUTING.md` (conventional subject, bullet body, `Refs: SCRUM-1242`), no
  attribution line of any kind.
- When done, answer in the chat with: the branch, the commit, the report path,
  the rehearsal counts, and the open points in plain words.
