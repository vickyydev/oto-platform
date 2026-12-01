# Work order for Codex: the BEO redesign build, 1 December 2026

> **2 December 2026: this build is being run by the planner's own session, on the owner's word
> ("you can start working on it right now and execute till completion"). Do not start a second
> build from this file.** The plan, the order, the proofs and the rules below still apply as written;
> only production (gate G3) still waits for the owner's word, and the look at gate G1 is shown to
> him without stopping the work.

The owner hands this build to Codex with full accountability. Everything needed is written down
here and in the files it points to. Where a pointed-to plan is more specific, the plan wins.

## 1. State on arrival (verify before you rely on it)

- **The design is approved** (owner, 1 Dec 2026, his words: "C and B seems better, and I go with
  your recommendations. Make sure earlier Maria's requests are carefully considered and compared
  in this new flow, verifying they are resolved or handled."). Jira: **SCRUM-1086** and its
  sub-tasks **SCRUM-1092 to SCRUM-1105** (one per story below).
- **The plan** is `docs/progress/plans/beo-redesign-20261130/BUILD_PLAN.md` (data, server,
  platform and POS, client, prints, tickets, order, risks). Read it whole before any code.
- **The trace** of every request of the operations lead (Maria) and the sales team, and of the
  owner's standing rulings, is `TRACEABILITY.md` in the same folder. Every story you finish must
  keep its rows true; update the row's status when your story handles it.
- **The design boards** are in `docs/progress/plans/beo-redesign-20261130/boards/` (the approved
  `C-*.dc.html`, `B-NewParty.dc.html`, `Print-Staff.dc.html`, `Print-KitchenSheet.dc.html`, and
  for reference the minimal directions `MinB-*` and `MinC-*`). They are HTML with inline styles
  for a design canvas: read them as the exact layout, wording, colours and states to build. The
  owner can share the live canvas (page "Approved: C + B") if you need to see them rendered.
  Tokens and type: `redesign/BRAND.md` and `MINIMAL_BRIEF.md`; main action coral (the till's),
  fonts Prompt + Inter.
- **Background reports** in the same folder: `FEEDBACK_READING.md`, `CURRENT_FORM.md`,
  `AI_FILL_AND_PRINT.md`, `FLOW_AND_ADJACENT.md`, `DESIGN.md`, `DECISIONS.md` (D1 to D39, Q1 to
  Q18). The 19 November record: `docs/progress/plans/dropoff-beo-20261119/ANSWERS.md` and
  `BEO_COMPARISON.md`.
- **Systems today:** staging HR app (oto-app-staging) runs main; the live HR app
  (oto-app-production) runs a cherry-pick branch, `a583742b1` (6cd1569d7 + the signed-documents
  fix); the offboarding-confirmation fix waits as `production/oto-app-offboarding-confirm`
  (`c239eda99`) for the owner's word. **Plain main never goes to production.**

## 2. What is decided (do not ask again)

- **Direction C "Record"** for daily use: full-screen page over the Events calendar; key facts
  fixed on top (when, guests, allergy, money); a part list on the left with markers for what
  needs attention; the chosen part read-only on the right; **Edit opens one window with one
  Save**. **B "Steps"** only when a new party is created (Event, Food & Drinks, Programme,
  Notes, Review, then the record).
- **All recommended decisions** in `DECISIONS.md`, among them: D6 the adults' menu is its own
  (Own / Same as kids / No adults' food), never copied from the kids'; D8 one Allergies box that
  feeds the header, kitchen print and Day-of, never "all clear"; D10 "Add an extra with its
  price", charged at the POS; D11 package add-ons stay editable on the BEO; D13 kitchen print
  "dish x count" merged, no slot labels like "(Pizza 1)"; D16 no prices on the Staff BEO; D21
  coloured print blocks (placeholder colours until the operations lead's 12 Nov reference); D22
  one programme list with who runs each row and a note, no duplicates; D28 an outside company's
  show found by AI Fill becomes an activity marked "Outside company"; D29 times from the chat go
  into their own fields; D31 two money chips and one read-only Money card (the "From the till"
  and "Deposit from the family chat" panels go); D32 a cash or bank deposit is taken at the POS,
  the BEO only shows it. **D15** (till slips follow the kitchen names) waits on the operations
  lead's answer whether the kitchen cooks from the slip.
- **Visual:** V1 coral main action, V2 Prompt + Inter, V3 a separate large-type Kitchen sheet.
- **The planner's readings R1 to R10** in `BUILD_PLAN.md` section 0 stand (one Save per edit
  window with a device draft; Steps for every party created after the release; AI values ticked
  in their fields is the last story with its own demo; the counter deposit uses the existing
  party-payment permission; month totals read the POS through one batch read; kitchen names per
  set-menu choice before the new kitchen lines print; the POS party page shows programme rows;
  the side-sheet editor stays behind a setting on live until the owner approves; programme
  writes need the BEO edit role). Tell the owner if building shows one of them is wrong.

## 3. The work

| Order | Jira | Story | Size |
|---|---|---|---|
| 0, first, quick | SCRUM-1092 | Stopgap: today's editor stops making duplicate timeline rows | S |
| 1 | SCRUM-1093 | A. The BEO's data and saving one part at a time | M |
| 2 | SCRUM-1094 | B. The record (C): read-only parts, header, summary bar, money chips | L |
| 3 | SCRUM-1095 | C. The edit windows, one Save each | L |
| 4 | SCRUM-1096 | D. Programme: one list, no duplicates | L |
| 5 | SCRUM-1097 | E. The adults' menu of their own on the BEO and the POS | M-L |
| 6 | SCRUM-1098 | F. The Staff BEO print and the Kitchen sheet | M |
| 7 | SCRUM-1100 | H. Deposits at the POS and the POS's money controls | M-L |
| 8 | SCRUM-1099 | G. AI Fill puts times and outside shows in their place | L |
| 9 | SCRUM-1101 | I. Steps for a new party, and New Event | M |
| alongside | SCRUM-1103 | K. Older parties and one-time data (staging; production parts only at gate G3) | S each |
| parked | SCRUM-1102 | J. AI values checked in their fields: needs its own demo and the owner's approval first | L |
| parked | SCRUM-1104 | L. Waits on the operations lead: slips (D15, Q13), print colours (D21, Q1), heading time (D18, Q10) | M/S |
| separate, waits | SCRUM-1105 | M. The Inbox reads Russian: waits on one Russian chat with names removed (Q7) | S |

**Order and lanes** as `BUILD_PLAN.md` section 8: story 0 first (it relieves the sales team
now); A next and alone; then at most two lanes side by side (lane 1 the client: B, C, I and D's
client part; lane 2 the server: D's server part, F, G); E after C (it changes what the POS
reads), H in the platform lane. You may run several agents in parallel, one lead agent and one
worktree per lane; land onto main one at a time.

## 4. How every story is built and proved

1. Work in a fresh worktree under `C:/oto-lanes/` cut from `origin/main` (the Desktop checkout
   is stale: never build in it, never reset or clean it). `pnpm install --frozen-lockfile
   --prefer-offline`; `npm ci` in `apps/oto-app` when its lockfile moved.
2. New screens sit behind the `beo_record_view` setting on staging; today's editor keeps working
   until the owner switches.
3. Gates before each landing, run unpiped: the package's own typecheck; the touched checks;
   the HR app's checks with `TZ=UTC`; when `apps/oto-app/server/*` changes, the platform's text
   pins (`apps/api` tests named `*review*`, among them `s217b-r6-review` and
   `s660-beo-confirmation-review`); when the till changes, the till's unit suites for the area
   and its end-to-end smoke spec; when API types change, the api-types check. One test already
   fails on main and is not yours: the `s217b-r7-payroll-cross-review` route census.
4. Push to main (normal push), deploy the changed staging services by name at that commit
   (`node scripts/agent/render.mjs deploy <service> <sha>`), poll every 30 s until live. Hosted
   CI never holds a ticket (owner's rulings of 4, 11 and 12 November).
5. Prove on staging with the **ZZ TEST Mila** party at OTO Central Floresta (invented data only).
   Screenshots, names masked, attached to the story's Jira ticket with one plain comment for a
   non-engineer; walk it to Deployed only with an attached staging picture. Never Done. Update
   the story's rows in `TRACEABILITY.md`.

## 5. Gates: stop and ask the owner (one short message each, plain words)

- **G1, the look:** after B and C are on staging, show the owner and the operations lead the
  record on staging (links and pictures) before D's client part and I continue. The server lane
  may continue meanwhile.
- **G2, the POS:** before story E's or H's first staging release that changes what the POS
  reads or what money it takes.
- **G3, production:** before anything reaches the live HR app or the live platform. Production
  releases are cherry-pick branches on top of what production runs, never plain main, each with
  health checks and a way back.
- **G4:** anything this order and the plan do not cover.

## 6. Rules that cannot bend

- Staging takes real money (live 2C2P). Money proofs in cash or transfer only; never pay a
  payment link unless the owner does it himself. Never Close Day. Never void or refund a sale
  older than today. Never send a message to a guest from the staging Inbox.
- Production is read-only until G3.
- Never print or write a secret's value, a phone number, an email, a salary, a contract or a
  child's photo. Invented "ZZ TEST" data in every proof. Pictures of the live app go on Jira only.
- Commits as `CONTRIBUTING.md` says (`type(scope): summary`, bullet body, `Refs: SCRUM-xxxx`,
  explicit file list) with **no attribution lines of any kind**. Never force-push main, never
  reset or clean shared folders, never commit `imports/`, `.env` or `services/`.
- Keep the laptop responsive: check free memory before heavy jobs, keep about 3 GB spare, at
  most two build lanes at once.

## 7. Reporting

- One plain Jira comment per landing (what changed, how it was proved, the commits).
- A short dated block at the top of `docs/progress/STATUS.md` at each landing.
- When you stop for a gate, one message to the owner with the link, the question and your
  recommendation.

## 8. Not in this work order

The gates and counter boxes at the park; face clock-in; production deploys without G3; the
offboarding live release (the owner's word goes to the planner); anything in story J before its
demo is approved.
