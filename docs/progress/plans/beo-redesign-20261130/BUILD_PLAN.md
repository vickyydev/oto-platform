# BEO redesign: the build plan for the approved design

1 December 2026. A plan only: nothing is built, migrated, deployed or filed in Jira by this
file. Code read on `origin/main` `d48b96157` (the BEO files are byte-identical to `b5c6af872`,
which the four reports in this folder read; since then only face clock-in and signed documents
changed in `apps/oto-app`). Paths are relative to `apps/oto-app/` unless they start with `apps/`
or `packages/`. Examples use the invented party only ("ZZ TEST Mila turns 6"). On every screen
and paper the till is called **the POS**; "till" stays only in code names.

**The approval (owner, 1 December):** "C and B seems better, and I go with your
recommendations. Make sure earlier Maria's requests are carefully considered and compared in
this new flow, verifying they are resolved or handled."

**What that approves:**

| Part | Approved |
|---|---|
| Daily use | **C "Record"**: five key facts fixed on top (When, Guests, Allergy, Deposit, Still to pay); a list of parts on the left (Event, Food & Drinks, Programme, Notes, then Money, Family links) with a dot where something needs attention; the chosen part read-only on the right; **Edit** opens one focused window for that part with one **Save** |
| New party | **B "Steps"**, only when a party is created: Event, Food & Drinks, Programme, Notes, Review, ending in the C record |
| Decisions | Every recommendation of `DECISIONS.md` D1 to D39, including D6, D8, D10, D11, D13, D15, D16, D21, D22, D28, D29, D31, D32 as listed in the approval |
| Look | V1 the POS's coral for the one main action (deepened to `#C04F15` so white text passes, `redesign/BRAND.md` 3.2); V2 Prompt for titles and Inter for text, Noto Sans Thai behind both; V3 a separate large-type Kitchen sheet as well as the Staff BEO |

Sources: `DECISIONS.md`, `DESIGN.md`, `CURRENT_FORM.md`, `AI_FILL_AND_PRINT.md`,
`FEEDBACK_READING.md`, `redesign/UX_BRIEF.md`, `redesign/DESIGN_SPEC.md`, the canvas
`MINIMAL_BRIEF.md` (directions B and C, sections 2 and 3), and the 19 November record
(`../dropoff-beo-20261119/BEO_COMPARISON.md`, `ANSWERS.md`).

---

## 0. My reading of the approval, for the owner to confirm

These are the places where the approval had to be read into a build. Each is what this plan
does unless the owner changes it.

| # | Reading | Why |
|---|---|---|
| R1 | **One Save per edit window** replaces D2's "one Save for the whole page". A draft of the open window is kept on the device until Save or Cancel | Direction C saves per part (`MINIMAL_BRIEF.md` 3.C and its point 5). D2's aim (nothing lost, nothing half-sent to the POS) holds per window |
| R2 | **Steps opens for every party created after the release** (from New Event and from the Inbox's "Book the date") until its Review is finished. Every party that exists at the release opens in the record | B is "only when a new party is created". A stored mark (`core_events.beo_steps_done_at`) decides it, so no link in the Inbox has to change |
| R3 | **AI values ticked inside the fields (D27 A) is the last story, with its own demo and approval**, as D27 itself says. Until then AI Fill keeps today's review window, restyled, with the new mapping of D28, D29, D30 and D8 | D27: "Built and approved as its own step" |
| R4 | **A cash or bank deposit at the POS (D32 A)** is taken with the permission that already takes party money at the POS (`pos:party:payment`, reception included), because it is a real tender in the cash drawer and counted at End of Day. Until that is live, the BEO keeps today's typed deposit for managers (SCRUM-1034) as one action in the Money part; it goes the day the POS deposit is live | D32 A: "The money is counted where the cash is". Removing the typed box first would leave a cash deposit with no home |
| R5 | **Events cards and month totals (D31)** show the POS's figure through one batch read; where the POS cannot answer, they say "app estimate" | D31 A, and DESIGN.md section 3's fallback |
| R6 | **The kitchen print's new lines (D13) start per set menu once its options have kitchen names (D14 C).** Until the operations lead fills them, that set menu prints as today and Settings says "Kitchen names missing". Her complaint about "Pizza 1" is therefore fixed by code plus her filling the names (Q18) | D14 C; printing "Chicken" for "Chicken Fried Rice" would be wrong |
| R7 | **The POS's party page shows the programme rows** after the Activities box goes (D36 A). This needs the HR app's view to publish the programme rows | D36 A names this reader |
| R8 | **The minimal brief's drawn defaults are taken:** × at the top right closes (Esc and the browser's Back do the same); AI values to check have a dashed border and an "AI" label (no teal); AI Fill, Open the chat, Day-of view, Rename, Change park and Archive live in More; an empty printed field ("Who sets up: Not set") counts as "1 open" and never blocks Save. **"Open in POS" is left out of More**, although the boards draw it: D35 C says not now | `MINIMAL_BRIEF.md` section 4, points 2 to 6; D35 |
| R9 | **The side-sheet editor stays reachable behind a setting** on live until the owner approves the record there, then it is removed | Live testing at the park is under way; nothing goes live without his word |
| R10 | **Programme writes need the BEO edit role.** The new programme route checks the manager roles that edit a BEO today (`requireManager`: global admin, operator admin, admin, manager). Today's activity routes check sign-in only (`beo-routes.ts:756-935`, `requireAuth`); they are left as they are for the Day-of view and listed as a finding | D23: "anyone who may edit the BEO"; no permission is widened |

---

## 1. Data: what changes, and how older parties keep working

### 1.1 Changes

All migrations are **expand only**: new columns with defaults, a new table, new keys inside JSON.
Nothing is renamed or dropped, so the code before the release still runs on the new schema.
Numbers are the next free ones at build time (0064 is the next today: `migrations/meta/_journal.json`
ends at `0063_staging_face_clock`). Every generated file has `"public".` stripped before commit
(`migrations/README.md`).

| # | Change | Where | Migration | Decision |
|---|---|---|---|---|
| M1 | `outside_company boolean not null default false` | `beo_entertainment_items` | HR app migration | D28 |
| M2 | `beo_steps_done_at timestamptz null`, **backfilled to the migration time for every existing event** | `core_events` | HR app migration | R2 |
| M3 | New table `beo_timeline_step_words` (id, event_id → core_events on delete cascade, source_key text, words text, updated_by_user_id, updated_at, unique (event_id, source_key)) | new | HR app migration | D23 (words added to a row the BEO makes) |
| M4 | `name_typed_per_party boolean not null default false` | `package_line_item_templates` | HR app migration | D10 (the "Other extra (type its price)" line) |
| M5 | `menus.adultsMode`: `own` / `same` / `none` / `unset` | `beo_kitchen_plans.menus` (JSON) | none (JSON key) | D6 |
| M6 | `optionKitchenNames` (option → kitchen name) and `optionPortions` (option → portions) on each choice group, `kitchenName` and `portions` on an always-included item | `beo_set_menu_templates.items` (JSON) | none (JSON keys) | D14 C |
| M7 | The POS's view publishes `adults_mode` in `kitchen_plan` and the party's `programme` rows (time, name, outside company) | `otoapp_v.event_packages` (latest `0060`) | HR app migration, `CREATE OR REPLACE VIEW` from `0060` plus the two keys | D6, D36 |
| M8 | Allergies have one home: `core_events.allergies_notes` (exists, printed today, typed only on the Day-of view) | none | one-time data move (story K) | D8 |

Not changed in storage: the deposit (still the one deposit of SCRUM-813 and SCRUM-840), the
package snapshot, the set-menu selections, the activity people (SCRUM-1032), the serving times
(SCRUM-1033), the typed timeline rows (`beo_timeline_items`), the hidden-row list
(`core_events.suppressed_timeline_sources`).

**No version column.** The check that stops two people overwriting each other (section 2.1)
hashes the stored rows of one part, as the AI approval already does for the whole BEO
(`server/lib/beoReviewState.ts`). It catches every writer, the POS's kitchen edit and Edit party
included, with no column to raise.

### 1.2 Older parties

| What an older party holds | How it reads and prints after the release |
|---|---|
| No `adultsMode` | Read as today by `adultsDifferOf` (`shared/kitchenAdults.ts:103-109`): `adultsDiffer` true or a list of its own = Own menu; otherwise Same as kids. Never "not chosen" on an older party, so no warning appears on the POS for a party already planned |
| Typed timeline rows that repeat a row the BEO makes | Still shown and printed (R23, D24 A). The Programme part marks each "Looks like a repeat of 'Cake moment'" with **Keep both** / **Remove this one**; the owner gets the one-time list of upcoming parties (story K) |
| Text in the Activities box (`core_events.activities`) or a POS Name | Shown read-only under "From older boxes" in its part, still printed (D36 A) |
| POS Notes (`partyDetails.notes`) | Shown read-only in Notes, still printed. New notes go in "Requests and notes for the team" (D5 A) |
| "Allergy: …" lines in Special Requests, or Day-of dietary notes | The Allergy cell and the print read all three sources until story K moves them; never "all clear" |
| A deposit typed in the BEO (SCRUM-1034) | It is the party's one deposit, as today. The chip says "Deposit ฿3,000 paid · recorded in the BEO" |
| A cake with a price | The price box is hidden (D12 A). The POS never charged it, so nothing changes on any bill |
| App invoice rows (`event_line_items`) | Read-only, only on parties that have them, totals hidden, labelled "Older invoice rows · not the bill" (D31 A) |
| A set menu with no kitchen names | Prints as today, labels included, until its names are filled (R6) |
| Links already sent (`?beo=<id>&fill=inbox`) | Open the record (or Steps for a new party). The Inbox's `beoPathOf` (`packages/shared/src/inbox.ts`) does not change |
| Hidden automatic rows keyed by time (`kids_food::13:00`) | Moved to the new stable key in the same release (section 2.2); the old key is still honoured for one release |

---

## 2. The HR app's server

### 2.1 Saving one part at a time

Today `PUT /api/events/:eventId/beo` (`server/beo-routes.ts:1769-2076`) takes any mix of parts,
spreads `event` straight into `core_events` (`:1886`) and checks nothing but the start, the
end, guests and socks, serving times and the deposit rule. Several other parts write at once
from their own routes (package, set-menu link, activities, timeline rows; `CURRENT_FORM.md` 1.5).

**New:** one route per edit window, each a thin wrapper that runs today's writers for that part
inside one transaction:

| Route | Writes | Keeps |
|---|---|---|
| `PUT /api/events/:id/beo/parts/event` | title, date, start, end, room, child, age, guests, extra guests and socks, booking name, WhatsApp, calendar colour, final message, party host and second host, the package (apply, change, remove) and its add-ons | `refuseStartTime`, end after start, `guestsSocksRefusal`; the package apply of `beo-package-module.tsx` moves server side so it saves with the window, not at once |
| `PUT /api/events/:id/beo/parts/food` | allergies, kitchen notes, no-food tick, kids' set menu and its choices, kids' and adults' lists, adults' mode, bar, setup and table, cake, slips time | `servingRefusal`, `keepPaidLinesOnSave` (a paid line is never lowered or removed, SCRUM-1002), `lockKitchenPlanMutation`, the additional-bill sync after Save (`syncApprovedBeoAdditions`, SCRUM-1001), `isStaleSetMenuSubmission` |
| `PUT /api/events/:id/beo/parts/notes` | requests and notes for the team, reminders that are not billed | |
| `PUT /api/events/:id/beo/programme` | section 2.2 | |
| `POST /api/events/:id/beo/move-plan` | D25: every time of the plan moved by the same minutes in one transaction (setup ready, kids' and adults' food, each dish and drink of its own time, bar, cake, each activity, end) | refuses a move that would cross midnight |

Each route:

- reads a **zod body** listing exactly the fields it may write (the `event` spread at `:1886`
  ends; an unknown field is refused in words);
- takes the part's **version** (a hash of that part's stored rows, read when the window opened)
  and refuses `409 BEO_PART_CHANGED` with "Changed by ZZ TEST Host A at 15:40" when it moved
  (the name and time from the newest `activity_log` row for that party, else "changed elsewhere");
- runs `generateTimelineFromBeo` (`:401`) after writing, as Save does today;
- writes one `activity_log` row (section 2.8);
- answers the part as stored, its new version, `additionalBilling`, `paidLinesKept`.

`GET /api/events/:eventId/beo` (`:942`) adds `partVersions` and `allergy` (section 2.3). The
current `PUT /beo` stays, unchanged, for the side-sheet editor behind the setting and for B's
final Save (which sends every part at once, with every part's version).

**Deposit rule kept:** no new route writes a deposit. `PUT /beo` keeps SCRUM-840 and SCRUM-1034
exactly as today until story H removes the typed deposit.

### 2.2 Programme and timeline: one list (D22 to D26)

Builder changes in `shared/beoTimeline.ts` (every reader goes through it: the record, the
Day-of view, the print, the view-only page, through `GET /beo/timeline/built`):

1. **A "Party ends" row** from the end time (new key `party_end`).
2. **Words on a row the BEO makes** (D23): `beoMadeSteps` reads `beo_timeline_step_words` by
   source key and puts the words in `detail` ("Guests arrive · photos at the photo zone").
3. **Food and drinks at the same minute join** into one row for display ("14:45 Kids' menu
   served"; at a shared minute "15:30 Food and drinks: adults' menu, bar"). The stored rows the
   Day-of view ticks stay one per key.
4. **Stable keys** for rows a dish's own time makes: `kids_food::grp:<group>` (or
   `::line:<line id>` with no group) instead of `kids_food::13:00`
   (`servingSteps`, `beoTimeline.ts:222-234`). The release moves stored hidden keys and stored
   rows to the new keys; the old form is still matched for one release. A re-timed dish then
   keeps its words and its hidden state.
5. **Hide and show one row:** `POST /beo/timeline/hidden` and `DELETE /beo/timeline/hidden/:key`
   (only "show all again" exists today, `:1659`). Hiding a row whose time is still used asks
   first in the client (Remove the time / Hide from the timeline only / Cancel).
6. **No new typed rows.** The builder still shows older typed rows (R23, D24) and marks a likely
   repeat (same kind of moment within the same minute, from the word list in point 8).

`PUT /api/events/:id/beo/programme` (requireManager, R10) takes the whole Programme window in
one body, every new activity carrying an **id minted on the device** so a double press, a retry
or Enter plus a click stores it once:

- activities: add, change, remove (`beo_entertainment_items`: name, start time, note,
  `outside_company`), with their people through `server/lib/beoActivityPeopleWrite.ts`
  (SCRUM-1032, unchanged);
- words on a row the BEO makes (set or clear, in `beo_timeline_step_words`);
- older typed rows removed;
- a new activity whose name reads like a row the BEO makes at the same minute is refused
  `409 BEO_PROGRAMME_SAME_MOMENT` with that row's key, unless the body says `keepAsActivity`.

The old timeline routes stay for the old editor and the Day-of view, but their bodies are checked:
today `PATCH` and `PUT /beo/timeline/:id` spread the body (`:1585-1622`), so a row could set
`isSystemGenerated` or `sourceKey`.

**Billed shows (D26 B):** `beo_entertainment_selections` (written only by AI approval) are
read-only rows in the Programme part, "On the POS bill", with the POS's amount for that line
(section 3.4). An activity added by hand is never charged.

### 2.3 Allergies (D8)

- One home: `core_events.allergies_notes`. Written by the Food & Drinks window, the Day-of view
  (as today) and AI approval (story G).
- `GET /beo` answers `allergy: { text, sources, state }`, where `state` is `recorded` or
  `none_recorded`. Until story K has moved them, `text` joins the column, the Day-of
  `beo_kitchen_plans.dietary_notes` and the "Allergy: …" lines of Special Requests
  (`client/src/lib/beo-ai-review.ts:337`). Nothing ever answers "all clear".
- The Day-of view's "Dietary Notes" box writes into the same column (merged; D8 A).

### 2.4 The adults' menu (D6, D7)

- `shared/kitchenAdults.ts` gets `adultsModeOf(menus)`: the stored `adultsMode`, else the old
  reading (1.2). Writers store `adultsMode` and keep `adultsDiffer` true exactly when the mode
  is Own, so the POS's view keeps working until M7 is deployed.
- **Nothing copies the kids' list into the adults' any more.** The four copy points are changed
  in the same story: the parent's set-menu submission (`beo-routes.ts:146-185`), AI approval
  (`server/lib/beoAiApprove.ts:655-717`), the POS's kitchen edit written into the BEO
  (`server/lib/tillKitchenEdit.ts:284`, `:315`), the Day-of switch
  (`beo-day-of-view.tsx:503-509`). The set menu stays the kids' menu.
- A new party starts **Not chosen**; it is a "needs attention" mark, never a block.
- Adding a dish to the adults' list sets Own (the 18 November ruling of SCRUM-998 stays true).
- Switching Own to Same or None keeps a paid line (SCRUM-1002 refusal, today's words).
- Every reader of `adultsDiffer` (listed by `grep`: the print, `beoPaidLines.ts`,
  `beoBillingSource.ts`, `beoExtras.ts`, `kitchenPlanBody.ts`, `party-menu-routes.ts`,
  the view-only and Day-of pages, the AI review) moves to `adultsModeOf`.

### 2.5 AI Fill: times and outside shows in their place (D28, D29, D30, D8)

| Change | Where | Decision |
|---|---|---|
| The form read gets a place for the bar time, the kids' and adults' food times and the shows with their times | `BeoFillSchema` (`server/lib/aiFill.ts:464-527`) and the built-in output format (`:105-165`); the "FIELDS THE APP REQUIRES" block is generated from the schema (`:244-338`), so a park's saved format still gets the new fields | D29 |
| A timeline step that only names the drinks, a menu, the cake or a show moves into that field when the field is empty; its extra words go to the row's words (M3), never a second row | the resolver's `timedElsewhere` (`server/lib/beoCatalogueFill.ts:1473-1510`) becomes "move into its field"; `detailsFromFill` (`:2735-2748`) | D29 |
| A plain "15:30" and the start of a range "15:30-17:00" are read as a time | `readOne` (`beoCatalogueFill.ts:882-886`) and the clock reader (`:657-661`) | D29 |
| A step with no field (a piñata at 13:30) becomes an activity proposal, not a typed row | resolver; Load into Editor's direct posting of steps (`beo-event-editor.tsx:2202-2224`) is retired | D22 |
| A show not on the park's list becomes an **activity marked "Outside company"** with its time and note, no price, no billed-show row | approval (`beoAiApprove.ts:490-500` today writes it into Special Requests); the review's "Keep as an unresolved request" (`beo-ai-review.tsx:1082-1092`) becomes "Add as an activity · Outside company" | D28 |
| A chat time for an activity that already has another time is offered ("AI suggests 16:00, now 15:00"), never applied silently | approval (`:847-854`) and Fetch from chat (`client/src/lib/beo-fetch-from-chat.ts`) | D27, D29 |
| On a BEO already filled, package, set menu and billed shows are listed for a person to apply, not filled | as Fetch from chat does today | D30 |
| The review always shows the kids', adults' and bar time rows, empty when the chat gives none | `beo-ai-review.tsx:1028-1030` | D29 |
| An allergy request goes to the Allergies box, not Special Requests | `HELD_OF_KIND` (`client/src/lib/beo-ai-review.ts:324`), approval, the prompt rule at `beoCatalogueFill.ts:569` | D8 |
| AI never chooses "Same as kids" unless the chat says so; otherwise Not chosen | `aiFill.ts:99`, `sameKitchenDishNames` folding | D6 |
| Kept: never records money received; never fills the no-food tick, the calendar colour or an activity's people; never writes a question the family did not answer (SCRUM-1035) | unchanged | |

Tests that pin the old behaviour and must change with it: `tests/beo-fill-till-menu.check.ts:525-541`
("unknown show creates no act"), `tests/beo-prefill-ui.check.ts:837`,
`tests/beo-fill-phase-b.check.ts` (service-time cases), `tests/kitchen-adults*.check.ts`.

**A real-model check before release** (`DESIGN.md` 4.3): about ten ZZ TEST chats (English,
Thai, Russian; an outside magician; a bar time given as a range; an adults' own menu; a peanut
allergy) run once against the real model, the key put in place for the run and removed after,
the expected values and the results recorded in the repository. Every AI Fill test today
scripts the model's answer.

### 2.6 Money from the POS (D31, D32, D33, D7, D26)

The HR app adds nothing up. Every figure is the POS's answer through
`GET /api/events/:eventId/beo/till-billing` (`server/party-billing-routes.ts:98`), which asks the
platform's `GET /otoapp/parties/:eventId/billing` (`apps/api/src/services/party-billing.ts`).

| On the record | Read from |
|---|---|
| Deposit cell: "฿3,000 paid · 23 Nov · payment link" (or "at the POS", or "recorded in the BEO" for an older typed one) | the one deposit (`oneDepositOf`) and, after story H, the POS's deposit payments |
| Still to pay cell: "฿9,850 · from the POS at 15:42" | the quote's balance before settlement; after it, the sale's outstanding plus open additional bills (`shared/tillBilling.ts`, `tillFiguresOf`, `openAdditionalBillsOf`) |
| Money part: the POS breakdown (folded), additional bills, the deposit request's state in one line ("Link sent 23 Nov, not paid yet · Resend · Cancel"), **Ask for another payment by link** (D33 A), Quote PDF, Refresh | today's routes (`party-deposit-routes.ts`, `party-billing-routes.ts`) |
| Adults' preorder line: "3 dishes · 7 portions · priced at the POS" with the POS total (D7) | the billing answer's lines by source (section 3.4) |
| A billed show's amount (D26 B) | the same |
| Older invoice rows | `event_line_items`, read-only, only when present, totals hidden |

The "From the till" and "Deposit from the family chat" titles and cards go (D31 A). When the
POS cannot be reached the cells say "POS not reachable" and never ฿0.

### 2.7 Prints

| Route | What |
|---|---|
| `GET /api/events/:eventId/beo/pdf` (`beo-routes.ts:2788`, `server/pdf.ts:718-1278`) | The Staff BEO, rebuilt per section 5.1 |
| `GET /api/events/:eventId/beo/kitchen-pdf` (new) | The Kitchen sheet, section 5.2 (V3) |

Both use one kitchen-block builder (new `server/lib/beoKitchenLines.ts`), so the two papers can
never name the same food differently.

### 2.8 Records of who did what

Into `activity_log` (`storage.createActivityLog`, as `beo_ai_fill` rows are written today,
`server/ai-routes.ts:532`). Counts, field names and times only; no chat words.

| Row | Written by |
|---|---|
| `beo_part_saved`: part, fields changed, guests and times before and after | each part route, B's final Save |
| `beo_plan_moved`: minutes, the times moved | `move-plan` |
| `beo_programme_changed`: activities added, changed, removed; words set; older rows removed | `programme` |
| `beo_timeline_row_hidden` / `_shown` | hide and show routes, the Day-of view |
| `beo_ai_values_accepted`: which fields, how many (story J) | approval |
| `beo_ai_fill` | unchanged (fill run and approval) |
| `beo_steps_finished` | Finish on B's Review |

Platform side, the existing `audit` helper records a deposit taken at the POS and a refused
deposit edit (story H).

### 2.9 Permissions

No widening. Reads check the party's park (`verifyEventAccess`, `beo-routes.ts:486-492`; 404 for
another park's or a deleted party). Every new write is `requireManager`
(`server/auth-middleware.ts:150`). Staff who are not managers keep the read-only Party Details
page (`/core/events/:id`, `beo-view-only.tsx`). Settings' kitchen names use the set-menu routes,
already `requireManager` (`beo-routes.ts:3052-3104`). POS permissions: section 3.

---

## 3. The platform and the POS (`apps/api`, `apps/pos`, `packages/shared`)

### 3.1 Adults' food not chosen (D6)

After the view publishes `adults_mode` (M7): `apps/api/src/services/party-plan.ts` reads it;
`packages/shared/src/party-slips.ts` and the POS's party page and kitchen editor
(`apps/pos/src/components/parties/PartyKitchenPlanEditor.tsx`, `apps/pos/src/lib/partyKitchen.ts`,
`partyKitchenEdit.ts`) say "Adults' food not chosen yet: ask the birthday manager" for `unset`,
print nothing for the adults for `none`, and keep today's reading for `own` and `same`. A view
without the key (before the HR app migration is deployed) reads as today, so the order of
deploys is HR app first, then the platform.

### 3.2 A deposit taken at the POS (D32 A)

Today the POS can take party money before the party (`POST /parties/:id/payments`,
`apps/api/src/routes/parties.ts:302`, counted by End of Day on the party prepayments line), but
settling then refuses `PARTY_PAID_ON_TAB` (`apps/api/src/services/party-settlement.ts:780-789`),
and the money never becomes the party's deposit. So:

- **"Take a deposit"** on the POS party page: cash or bank transfer, at a station, with
  `pos:party:payment`. Recorded as a party deposit (a tender with the deposit mark, as the
  gateway deposit has, `isPartyDepositAttempt`, `packages/shared/src/party-settlement.ts:620`),
  so the cash drawer opens and End of Day counts it once, on its day, on the party prepayments
  line.
- It is **written back to the HR app as part of the one deposit**, through the same path the
  gateway deposit uses (`confirmPartyDepositPaid` in `party-deposit.ts` → the app's
  `writePartyDeposit`), so the BEO, the view's `deposit_satang` and the Inbox all read one figure.
  It adds to a deposit already paid by link; it never lowers it (SCRUM-840).
- **Settling** treats it as "Deposit (paid in advance)", not as tab money, and End of Day never
  counts it a second time at settlement.
- A refund goes through the party deposit's refund path (`party-deposit-balance.ts`), checked in
  the story.

### 3.3 Edit party closes the back door (D34 A)

`PATCH /parties/:id` (`pos:party:update`, reception included) can change the deposit, its date
and the base price today. A new permission `pos:party:deposit_update` (branch manager and
administrators, synced by the platform's role sync) is required for those three fields; the HR
app's write of a POS edit (`server/directory/eventWrites.ts`) refuses them without it; the POS's
Edit form shows them read-only to others.

### 3.4 Billing answer names its lines; one batch read (D7, D26, D31)

- `GET /otoapp/parties/:eventId/billing` adds, on each quote line, its source (package, add-on,
  show, BEO kitchen or bar line with its audience) so the BEO can show the POS's amount for the
  adults' preorder and for a billed show without adding anything up itself.
- `GET /otoapp/parties/billing?eventIds=…` (provisioning key, at most one month of parties)
  answers each party's deposit and still-to-pay for the Events cards and month totals.

### 3.5 Activities leave the POS's Edit party (D36 A)

`apps/pos/src/api/parties.ts` stops sending `activities` (the `put('activities', …)` line, 461
on this base); the POS's party page shows the programme rows the view publishes (M7).

### 3.6 Not in this build, waiting on the operations lead

The kitchen and bar slips' names and the allergy line on the kitchen slip (D15, D9): section 6.

---

## 4. The client (the HR app)

### 4.1 The record frame (C)

- **Mounted by the Events page**, in both layouts that host it (`/events` and
  `/studio/events/…`, `App.tsx:646-665`), as a full-screen modal (16 px in from each edge over
  the dimmed calendar), so the calendar, its month, park filter and search are still there on
  close. Replaces the side sheet (`events.tsx:3819-3838`) when the setting `beo_record_view` is
  on (R9).
- **Address:** `?beo=<id>` stays in the address while the record is open (a reload reopens it);
  `fill=inbox` is read once and removed (`client/src/lib/beo-deep-link.ts`). Opening adds one
  history entry; the browser's Back, Esc and × close it, through the leave question when a
  window has unsaved changes.
- **Ways in:** kanban or list card (one press); calendar chip → preview (now with "Still to pay"
  and the programme rows) → **Open BEO**; Recent Updates → Edit BEO; the Inbox's Create BEO;
  the read-only Party Details page shows **Edit BEO** to editors.
- **Not yours or deleted:** one message, "This party is not available to you", with Back
  (the server's 404 for both stays).
- New folder `client/src/components/beo/record/`: `BeoRecord.tsx`, `RecordHeader.tsx`,
  `SummaryBar.tsx`, `PartList.tsx`, `panes/*`, `windows/*`, `useWindowDraft.ts`,
  `recordModel.ts` (turns the reads into what each pane shows and the markers).

### 4.2 Header, summary bar, list, markers

Per `MINIMAL_BRIEF.md` 2.7 to 2.9 and 3.C:

- Header line 1: "ZZ TEST Mila turns 6" and "Sat 12 Dec 2026, 14:00–17:00"; line 2: "Birthday
  party · Confirmed · Booked from WhatsApp, 22 Nov · Saved 15:42". Right: Print, More, ×. No Save
  in the header: the windows save.
- Summary bar, five cells, each a jump: When · Guests · Allergy · Deposit · Still to pay.
- Part list: Event, Food & Drinks, Programme, Notes | Money, Family links. One marker per item:
  ✓, "1 open", "2 to check" (AI), "Changed".
- "Needs attention" (a mark, never a block): a required value missing (date, start, child, age,
  room, guests, booking name, party host); AI values not checked; a menu choice not made; no
  allergy recorded ("Allergy not asked yet"); adults' food not chosen; portions that do not match
  the kids; an empty printed field (R8).
- The record opens on the first part with a mark, else on Event.

### 4.3 The read-only parts

| Part | Shows |
|---|---|
| Event | When, room, park; child and age; guests, with "6 adults beyond the package"; package with what it includes; add-ons; hosts; "On arrival at the POS: +2 kids, +3 adults expected · socks: guests pay at reception"; the contact summary line "ZZ TEST Family · +66 00 000 0000" with the slips time only when it differs from the package's, and the calendar colour for studio events (D4) |
| Food & Drinks | The allergy line in full; then two columns as in board C1: Kids' set menu served 14:45 (Margherita × 2 … , always included, "12 portions for 12 kids"), kitchen notes; Adults' food (Own, served 15:30, three dishes, the POS preorder line), Bar served 14:30, Setup & table ready 13:30, Cake 16:00. All parts open, nothing to unfold (the sales team's P10) |
| Programme | One list in time order: 13:30 Setup ready · 14:00 Guests arrive · photo zone, free play · 14:30 Drinks · 14:45 Kids' menu served · 15:00 Magician, Outside company · 15:30 Adults' menu served · 15:45 ZZ TEST Bubble Show, On the POS bill · 16:00 Cake moment · own cake · 17:00 Party ends. Rows the BEO makes are grey with ⓘ naming their source |
| Notes | Requests and notes for the team; Reminders (not billed); Final message to the family (not printed); "From older boxes" only when present |
| Money | Section 2.6 |
| Family links | Today's Parent Experience, unchanged (message language, Copy the WhatsApp message, menu link, parent portal, RSVP) |

### 4.4 The edit windows

One dialog per part, over the dimmed record, one **Save** (coral) and Cancel. While a window is
open its draft is kept on the device (wrapped in try/catch; a reload offers "Restore your
unsaved changes from 15:42?").

- **Event:** fields in the read pane's places. Choosing a package applies it at Save (asks first
  when one is applied). Add-ons editable in place (qty, price, billable: D11 A). The "Other extra
  (type its price)" line takes a name and a price on this party (D10 A, M4); the POS charges it as
  an add-on, as it charges add-ons today (view `0060` lines 32-44). **Changing the start** asks
  in one sentence "The start moved from 14:00 to 15:00. Move the whole plan by +60 min?" · Move
  all · Only the start (D25 A), sent to `move-plan`.
- **Food & Drinks:** two columns as in board C2. Allergy box (red, "Shown in the header and
  printed at the top of the kitchen block"); Kitchen notes ("Printed for the kitchen"); Kids' set
  menu with "Served" and one line per choice ("Pizza 1: Margherita ▾", the slot shown here
  because it matters for the set); counts are typed boxes with − and +; **+ Add a dish** is a
  search of the POS menu, every match tap-to-choose (Enter never picks); a dish's details one tap
  deeper (serve at, note for the kitchen, in the set or extra, a price only for a dish not on the
  POS menu); Adults' food as a segmented Own menu · Same as kids · No adults' food (D6), starting
  empty when Own; Bar with **+ Add a drink**; Setup & table; Cake with no price box (D12). In ⋯:
  No food for this party, set menu, reset the family's choices, slips time. **Send the menu
  link** sits beside the set menu and asks "Save first?" when the window has changes. The paid
  line refusal and the additional-bill question at Save are today's (`refusePaidLine`,
  `mayBillAtSave`).
- **Notes:** the boxes of D5 with a grey line under each saying who reads it ("Printed for the
  host and the team", "Not printed").
- **Programme:** section 4.5.

**On a phone (D3 A)** the record stacks in one column; Notes and the Allergy box can be edited;
Event, Food & Drinks and Money show "Edit on a tablet or computer".

### 4.5 The Programme list without duplicates

- One box at the end, **Add to the programme…**: time, name (the park's list or typed), people
  (the SCRUM-1032 picker: staff by name, or a role with a number), note, and an **Outside
  company** switch.
- A row the BEO makes: change its time = change its field (Drinks 14:30 → 15:00 changes the bar
  time; Guests arrive and Party ends only in Event); add words to it; hide it (asks first).
- **Same moment:** an activity named like a row the BEO makes at the same minute (arrival, food,
  drinks, cake: a word list in English, Thai and Russian, kept in one shared file) shows "This is
  already 'Cake moment' at 16:00" with **Add these words to 'Cake moment'** (the default) and
  **Keep as its own activity**.
- Every new row has a device-made id from the moment it appears, so it cannot be stored twice.
  The two bugs of today's editor (`CURRENT_FORM.md` 4b, causes 1 and 2) go with the old
  component.
- Billed shows read-only. Older typed rows marked as possible repeats (1.2).

### 4.6 Allergies on screen

The Allergy cell in the summary bar, the full line at the top of Food & Drinks, the Allergy box
in its window, and nowhere else on one screen. With nothing recorded: "No allergy recorded. Ask
the family." in grey, never green, never "all clear" (D8). Since SCRUM-1116 (the owner's colour
rule) "not recorded" is amber, a person asks the family; still never green (PART_ROUTES.md 17).

### 4.7 B "Steps" for a new party

- Opens instead of the record when `beo_steps_done_at` is empty (R2): every party made by New
  Event or by the Inbox's "Book the date" after the release.
- Stepper (left): Event, Food & Drinks (sub-steps Allergy and kitchen notes, Kids' set menu,
  Adults' food, Bar and cake, Setup & table), Programme, Notes, Review. Right: When, Guests,
  Allergy, Money from the POS. Footer: Back and **Next: <next part>**.
- The step bodies are the record's window bodies, so there is one set of fields to build and
  test.
- **Review** is "check your answers" with a Change link per part; **Save** sends every part with
  its version through `PUT /beo`; **Finish** stamps `beo_steps_done_at` and lands in the record.
  A Save before Review keeps what is done; reopening continues at the first unfinished step.
  "Open as a record" in More skips the rest.
- From the Inbox (`fill=inbox`): AI Fill runs once on opening. Until story J, today's review
  window runs first and Steps opens with the approved values; with J, the values wait in each
  step to be ticked.
- **New Event (D37 A):** asks the start time, no preset 10 children and 5 adults
  (`events.tsx:135-158`, `2461-2806`), and Create opens Steps. Steps' Notes step is where
  requests at booking are typed now (the sales team's P18), until the booking review (D38).

### 4.8 Other screens touched

- **Events page:** calendar preview shows "Still to pay" and the programme rows (not the
  Activities text); cards and month totals show the POS figure or "app estimate" (R5); the Edit
  Event dialog shows Total Value and the deposit read-only for birthdays (`events.tsx:2620-2675`).
- **Read-only Party Details** (`beo-view-only.tsx`): the same parts, read-only, including the
  Allergy line and the outside-company mark.
- **Day-of view:** Dietary Notes merged into Allergies; the adults' switch replaced by the mode;
  the timeline from the same builder.
- **Settings:** set-menu templates get a kitchen name and portions per option
  (`set-menu-templates-settings.tsx`); package templates get "Name typed on the party" (M4).

### 4.9 Look

Tokens from `MINIMAL_BRIEF.md` 2.1 to 2.5, scoped to the BEO record, Steps and prints, so no
other HR app screen changes: one coral main action `#C04F15` (hover `#9E4011`, pressed
`#84350E`); the four section colours only as 8 px dots; red only for allergies and a choice not
made; 44 px controls; 16 px body so an iPad does not zoom. Prompt 600 for the party name, part
and window titles; Inter 400/600 for everything else; Noto Sans Thai behind both, served with the
app (no outside font host at run time). Sizes: 1440 and 1366 two columns in Food & Drinks;
1180 landscape tablet the same with narrower columns; 820 upright and phones one column.

SCRUM-1116 adds light tints, one meaning per colour beside the words: green settled, amber waiting
or needs a person (a choice not made moves here from red), red an allergy recorded or refused, grey
no information yet; the section colours also as a light band on each part's heading
(PART_ROUTES.md 17).

---

## 5. Prints

### 5.1 The Staff BEO (D13, D16, D17, D18, D19, D20, D21)

Order kept from SCRUM-1028: header; facts; allergy band; timeline (Time · Moment · Who);
Kitchen left; Bar, Programme, Setup, Cake, Notes right; footer on every page.

- **Kitchen lines:** one line per dish, name left, bold "× 2" right (D19 A). No "1x", brackets,
  slot labels (D13 A), SET or EXTRA badges, prices or "*". The same dish in the same menu and time
  is one line with the total, a set and an extra of it included (D17 A); a dish's own note on an
  indented line under it ("3 of them: no chilli"). A dish with its own time under "At 16:00".
- **Slot labels** are stripped by the line's `groupId` matched to the template's group (the
  stored note keeps the label: older lines are matched to their group by it,
  `server/lib/setMenuResolve.ts:83-109`). The name is the option's kitchen name and the count its
  portions; a set menu without all its kitchen names prints as today (R6). A count written in a
  name or label ("x3", "Sweets x2") is read as the portions, never 1.
- **A choice not made** prints as a bold line ("1 pizza: not chosen yet, ask the birthday
  manager").
- **Adults:** their own list; or "Adults eat the kids' menu: the quantities above are for 12
  kids and 10 adults" (wording to confirm, Q14); or "No adults' food"; or, bold, "Adults' food
  not chosen yet: ask the birthday manager".
- **Serving time stays in each menu heading** (D18 A) unless the operations lead's answer to Q10
  says remove it.
- **"Adult Waffles"** stays the BEO's and the print's name for the package's waffles (D20 A,
  `shared/beoAdultWaffles.ts`), applied last.
- **No money on the Staff BEO** (D16 A): the POS money box and `beoPdfMoney.ts` leave it; the
  Quote PDF in the Money part keeps the POS's figures.
- **Programme block:** time, name, who ("Outside company", "Park show", a host).
- **Coloured blocks** (D21 B): each part a bordered block with a tinted band; the colours are
  placeholders in one place in the print's style until the operations lead's 12 November
  reference arrives (Q1); it must read in black and white.
- **Allergy:** the band under the facts, repeated at the top of the Kitchen block, and repeated
  with the menu heading when the Kitchen block runs onto a second page.

### 5.2 The Kitchen sheet (V3)

A4, large type, from the same kitchen builder (`DESIGN_SPEC.md` 7.9): "Kitchen", the party line,
an allergy band, a times strip (Drinks 14:30 · Kids' menu 14:45 · Adults' menu 15:30 · Cake
16:00), the kids' menu, the adults' menu, the bar, the kitchen notes ("Cut the grapes in half. No
chilli in the kids' food."), a footer with the print time. No prices, no slot labels. In More:
"Print the kitchen sheet".

### 5.3 Tests that change

`tests/beo-staff-print.check.ts:175-185, 297-304` and `tests/beo-print-fields.check.ts:182-205`
pin "1x Margherita (Pizza 2) SET"; `tests/beo-timeline*.check.ts` pin the step list; the
fixtures `tests/fixtures/beo-staff-print.ts` and `beo-four-sections.ts` gain the ZZ TEST Mila
party.

---

## 6. What waits on the operations lead (Maria) and the sales team

| Waits on | Question | Blocks | Until then |
|---|---|---|---|
| Operations lead | **Q13** Which paper the kitchen cooks from: the 11:00 slip or the Staff BEO | **D15** (slips name dishes the same way, "Adult Waffles" on the slip) and **D9** (allergy line on the kitchen slip) | Slips unchanged; nothing about slips is built or drawn |
| Operations lead | **Q1** Her 12 November print reference, full size | **D21** colours | Placeholder colours in one place |
| Operations lead | **Q10** What the red stroke over "Service: 15:30" means | **D18** | The time stays in the heading |
| Operations lead | **Q18** The kitchen's name and portions for each set-menu option ("Sweets x2" = 2?) | **D13** taking effect per set menu (R6) | That set menu prints as today; Settings warns |
| Operations lead | **Q14** "Adults eat the kids' menu" wording; **Q15** where Adult Waffles are served | Print wording, the waffles' heading | Proposed wording; waffles printed where they are today |
| Sales team | **Q8** Which extras need a typed price | Which packages get the "Other extra" line (story K) | One line per birthday package, on the owner's word |
| Sales team | **Q4** The party where times were typed by hand; **Q6** a duplicate screenshot | The AI check set and the duplicate proof | ZZ TEST chats only |
| Sales team | **Q11** Their device; **Q12** one serving time or two | Final sizes; Food & Drinks layout | Built for 1180 landscape and 820 upright; two times kept |
| Sales team | **Q7** One Russian chat, names removed | D39 (story M) | Not started |
| Owner | **Q16** Who on the sales team has a POS sign-in and which HR role | Nothing in this build (D35 C: no "Open in POS" now) | |

Both glance at the full set on staging once before live (the approval message's last step).

---

## 7. Tickets under SCRUM-1086

Sizes: **S** a day or two, **M** about a week, **L** more. Every story is proved on staging
with the ZZ TEST Mila party at OTO Central Floresta and screenshots attached to the ticket.
**Staging takes real money (live 2C2P):** money proofs use cash and transfer tenders only; no
payment link is paid unless the owner pays it himself.

| Order | Story | Size | Sub-tasks | Proof on staging |
|---|---|---|---|---|
| 0 (optional, owner's tick) | **Stopgap: today's editor stops making duplicate timeline rows** | S | 0.1 a saved "Add Step" row leaves the local list and a second change edits it (`beo-timeline-editor.tsx:115-141, 284-294`); 0.2 Load into Editor posts no row that repeats a stored one (`beo-event-editor.tsx:2202-2224`) | Enter on a new step then edit it: one row; Load into Editor twice: no new rows |
| 1 | **A. The BEO's data and saving one part at a time** | M | A1 migration M1 to M4; A2 `adultsModeOf` and writers (M5); A3 part routes with zod bodies and part versions (2.1); A4 `activity_log` rows (2.8); A5 `allergy` read (2.3); A6 checked bodies on the old timeline routes | Two browser tabs change Food & Drinks; the second Save is refused "Changed by … at …"; the activity rows show in the HR app |
| 2 | **B. The record (C): read-only parts, header, summary bar, money** | L | B1 frame, address, history, leave question, not-yours state; B2 header and More; B3 summary bar, part list, markers; B4 Event, Food & Drinks, Programme, Notes, Family links parts; B5 Money part and cells (D31, D33), older invoice rows, the managers' typed deposit kept as one action until H (R4); B6 tokens and fonts (V1, V2), tablet and phone layouts, phone rule (D3); B7 setting `beo_record_view`, read-only Party Details aligned | Screenshots at 1440, 1180, 820 and 390 wide; the two money cells equal the POS party page's figures |
| 3 | **C. The edit windows** | L | C1 Event window (package at Save, add-ons D11, Other extra D10, contact line D4, move the plan D25); C2 Food & Drinks window (allergy, kitchen notes, set menu, typed counts, Add a dish, dish details, adults' mode D6, bar, setup, cake without price D12, ⋯ options); C3 Notes window (D5); C4 device draft and "Save first?" before the menu link, a payment link and printing | Margherita 2 → 3, Save: the POS party page and slip preview say 3; a paid line cannot be lowered; the additional-bill question appears on a settled ZZ TEST party; start 14:00 → 15:00 with Move all moves every time |
| 4 | **D. Programme: one list, no duplicates** | L | D1 builder: Party ends, words, same-minute food join, stable keys with the move of stored keys, hide and show one row; D2 `PUT /beo/programme` with device ids, outside company; D3 same-moment guard (EN, TH, RU word list); D4 Programme part and window, billed shows read-only (D26 B), older rows marked (D24); D5 Day-of view, print and calendar preview read the one list; Activities box and POS Name removed with their readers (D36) | Magician 15:00, outside company, two staff; "Birthday cake" at 16:00 offers to add to Cake moment; words on Guests arrive; the print has one row per moment |
| 5 | **E. The adults' menu of their own, on the BEO and the POS** (HR app and platform) | M to L | E1 the four copy points removed; E2 view migration M7 (adults mode, programme rows); E3 platform and POS readers with the "not chosen" warning; E4 the adults' preorder line from the POS (D7, needs H4's line sources or ships with it) | POS party page for the ZZ TEST party: Not chosen shows the warning; Own puts Pad Thai × 4 on the slip preview; Same counts the kids' dishes for both |
| 6 | **F. The Staff BEO and the Kitchen sheet** | M, plus data | F1 shared kitchen builder (merge, labels by group id, kitchen names and portions, count in a name, open choice line, adults lines, allergy at top and on page 2); F2 Staff BEO without money, coloured blocks with placeholder colours, Programme block, time kept in headings; F3 Kitchen sheet route and More item; F4 Settings: kitchen name and portions per option, "Kitchen names missing"; F5 with the operations lead: fill the names (Q18) on staging, then live | Both PDFs of the ZZ TEST party, printed once in black and white; a set menu with no kitchen names prints as today and Settings warns |
| 7 | **H. Deposits at the POS and the POS's money controls** (platform and POS) | M to L | H1 "Take a deposit" (cash, transfer): one deposit, End of Day once, settlement as paid in advance, refund path, write-back to the HR app, audit; H2 `pos:party:deposit_update` for deposit, date and base price on Edit party (D34), HR app write refuses without it; H3 POS Edit party stops sending activities, party page shows programme rows (D36); H4 billing answer line sources and the batch read; H5 HR app: the typed deposit action removed, Edit Event money read-only for birthdays, Events cards and totals from the POS or "app estimate" | Take ฿3,000 cash for the ZZ TEST party: the BEO's Deposit cell says "at the POS"; End of Day shows it on party prepayments; settling shows "Deposit (paid in advance)" and no second count; reception cannot change the deposit on Edit party |
| 8 | **G. AI Fill puts times and outside shows in their place** | L | G1 form read fields; G2 resolver moves times into fields, words onto rows, reads plain and range times, leftover steps become activity proposals; G3 approval: outside show as activity, offered time changes, allergies to the Allergies box, no timeline row for a field; G4 review and Fetch from chat: three time rows always, show times, D30 listing kept; G5 the ten ZZ TEST chats against the real model, results recorded | A pasted ZZ TEST chat ("drinks at 14:30, a magician from an outside company at 15:00, one child allergic to peanuts") gives bar 14:30, Magician 15:00 Outside company, the allergy in its box, and no extra timeline row |
| 9 | **I. B "Steps" for a new party, and New Event** | M | I1 New Event asks the start time, no presets, opens Steps (D37); I2 Steps frame (stepper, right summary, footer, Review, Finish), reusing the window bodies; I3 Inbox-made parties open in Steps after today's review window | New Event → Steps → Review → record; a ZZ TEST chat booked from the Inbox opens Steps with the chat's values |
| 10 | **J. AI values checked in their fields (D27 A)**, own demo and approval first | L | J1 board and demo for approval; J2 proposals in each step and window (dashed, "AI", ⓘ with the chat line), one tick per time, count, price, allergy, date, package and host; "Accept all notes here (n)" per part; never overwrite silently; list matching; J3 approval writes only accepted fields; J4 Save with unchecked values asks once | Owner's and sales team's approval of the demo; then the same ZZ TEST chat ticked value by value |
| alongside | **K. Older parties and one-time data** | S each | K1 move upcoming parties' "Allergy:" lines and Day-of dietary notes into Allergies (staging, then production by a one-off job on the owner's go); K2 the owner's one-time list of upcoming parties with likely timeline repeats (D24); K3 the "Other extra (type its price)" line in each package, after Q8 (D10); K4 retire the side-sheet editor once live is approved (R9) | K1: counts before and after, no text in the record; K2: the list to the owner; K3: a typed extra on the ZZ TEST party appears on the POS quote; K4: the old components gone, every BEO check green |
| parked | **L. Waits on the operations lead** | M (slips), S (others) | L1 slips follow the kitchen names and "dish × count", allergy line on the kitchen slip (D15, D9; Q13); L2 print colours matched (D21; Q1); L3 heading time (D18; Q10); L4 wording and the waffles' heading (Q14, Q15) | Each with her answer |
| separate | **M. The Inbox reads Russian** (D39) | S | Each customer message's language read from its letters, the newest wins, staff can change it | Waits on one Russian chat (Q7) |

The letters are placeholders until the stories are filed under SCRUM-1086 on the owner's go;
each story's numbered sub-tasks become its Jira sub-tasks, and every key named to the owner
carries its title. "Order" is the order of starting; section 8 says which run side by side.

**The ticket list in one line each:**
0 Stopgap for duplicate timeline rows (optional) · A Data and part saves ·
B The record, read-only · C The edit windows · D Programme, one list · E Adults' menu of their
own on the BEO and the POS · F Staff BEO and Kitchen sheet · H Deposits at the POS and money
controls · G AI Fill times and outside shows · I Steps for a new party and New Event · J AI
values checked in their fields · K Older parties and data moves · L Waits on the operations lead
· M Inbox Russian.

---

## 8. Order, lanes and release

1. **A** first: everything else builds on its routes, migration and records.
2. Then two lanes at most (the laptop's memory): **lane 1, the client:** B, then C, then I;
   **lane 2, the server:** D's server part (D1 to D3), then F, then G. D's client part (D4, D5)
   follows C in lane 1.
3. **E** after C (it changes what the POS reads, so it ships with a POS check), then **H** in
   the platform lane. E2's view migration deploys before the platform readers.
4. Staging after each story behind `beo_record_view`; the operations lead and the sales team
   glance at the full set on staging once; **live on the owner's word**, park by park.
5. **J** last, after its own demo approval; **K4** after live approval.

Gates for every lane: the package's own typecheck and the touched checks run locally; a lane
that touches `apps/oto-app/server/*` also runs the platform's text pins
(`apps/api` `*review*` checks, among them `s217b-r6-review` and `s660-beo-confirmation-review`);
local app checks with `TZ=UTC`; then push and deploy staging by name. CI does not gate a ticket
(owner's rulings of 4, 11 and 12 November). Tickets stay at Deployed with the staging proof
attached.

Rough length with two lanes: about five to six weeks to the staging review of A to I, then J
(L) on its approval. This is rough; the slowest parts are C2 (Food & Drinks) and G (prompts).

---

## 9. Risks

| Risk | Where | What reduces it |
|---|---|---|
| The adults' mode changes what the POS reads; a view mistake prints the wrong food on the slip | E | Older parties read as today; `adultsDiffer` kept in step; HR app view first; slip previews checked for Own, Same, None and Not chosen on staging |
| A counter deposit counted twice (End of Day and settlement) or lost on refund | H1 | Built on the gateway deposit's existing mark and refund path; End of Day and settlement checked in one staging run with cash |
| Re-keying the dish-time rows loses a Day-of tick on the day | D1 | Old keys matched for one release; deploy outside party hours |
| Package apply moves from "at once" into the Event window's Save | C1 | One transaction; the snapshot code is reused, not rewritten |
| A park's saved AI format replaces the built-in one, hiding the new fields | G | The schema-generated required-fields block carries them; read the latest `beo_ai_fill` row's `promptFrom` on live before release |
| Prompt changes move other AI values | G | The ten ZZ TEST chats before and after; SCRUM-1035 tests kept |
| Kitchen names not filled, so "Pizza 1" keeps printing | F5 | Settings warns per set menu; filled with the operations lead in one sitting per set menu |
| Food & Drinks window too large for a tablet with the keyboard open | C2 | Two columns that stack; Save in the window's footer above the keyboard; checked on the sales team's device (Q11) |
| Platform text pins break on BEO server changes | A, D, G | Run them in every lane that touches the HR app server |
| Staging money is real | H | Cash and transfer only in proofs |

---

## 10. The operations lead's requests, checked against the new flow

This section ties each request to the story that builds it. The full trace, with her
9 November open points and every board, is `TRACEABILITY.md` in this folder (written beside
this plan the same day); the two agree that the bar lines' kids-or-adults mark (E9, its B20)
is the one request with no home.

Status words: **RESOLVED** (this build does it), **KEPT** (built earlier and kept), **BY RULING**
(an owner ruling decides it; nothing more to build), **WAITS** (on an answer), **OPEN** (not in
the approved design: needs a decision).

### 10.1 Her 12 November brief ("Simplified BEO Editor", `BEO_COMPARISON.md` E1 to E18)

| Id | Her request | In the new flow | Status |
|---|---|---|---|
| E1 | Four sections; no doubled time inputs, status row or "Mark … Done" buttons | The part list (Event, Food & Drinks, Programme, Notes, then Money, Family links) with one marker each; one typed box per time; no task buttons (B, C) | RESOLVED |
| E2 | Host, package and POS information in Event Info; one package line with its allowance; no second package name | Event part: package with "12 kids + 4 adults included", hosts; POS Name removed (D36) | RESOLVED |
| E3 | Expected extra guests | "On arrival at the POS: +2 kids, +3 adults" (SCRUM-1031) in Event and the print | KEPT |
| E4 | Socks arrangement | Same line (SCRUM-1031) | KEPT |
| E5 | One Food & Drinks section with four parts | Food & Drinks part shows Setup & table, Kids, Adults, Bar (and Cake) at once, nothing to open | RESOLVED |
| E6 | Setup and table inside Food & Drinks; decoration there; ready time on the timeline | Setup & table in Food & Drinks with decoration; "Setup ready" row (R12) | RESOLVED |
| E7 | Kids' menu: set menu, parent link, real dish names without numbering on the print, counts, comments on set lines, "Adult Waffles" | Set menu, choices and "Send the menu link" beside it; print "Margherita × 2" without labels once kitchen names are in (D13, D14, R6); counts typed; a note on any line in its details; Adult Waffles kept (D20). A missing count stays 1 (owner, 19 Nov) | RESOLVED (names: WAITS on Q18) |
| E8 | Adults as their own list, a time per dish or group, never folded into the kids' | Own menu / Same as kids / No adults' food (D6), never copied; times per dish (SCRUM-1033); the print lists the adults' own menu separately; "Same as kids" prints one explicit line | RESOLVED (the "Same" choice kept BY RULING D6) |
| E9 | Bar holds many drinks, a time per drink, no prices on the print | Bar with Add a drink, drink times (SCRUM-1033), no prices (D16) | RESOLVED |
| E9 | Kids or adults on a bar line | Not in the approved design and never ruled | **OPEN**: one question for her and the owner |
| E10 | Activities with people and instructions; no free-text Activities; an Entertainment part on the print | Programme rows with people and a note (SCRUM-1032), Outside company (D28); Activities box removed (D36); Programme block on the print | RESOLVED |
| E11 | Internal notes in one section, beside the department they concern, no repeats | Notes part with who reads each box; POS Notes merged; kitchen notes in Food & Drinks; allergies in one box (D5, D8) | RESOLVED |
| E12 | Money only from the POS, "Open in POS", no app totals | Two cells and a read-only Money part from the POS (D31); older invoice rows read-only; "Open in POS" not now, the breakdown shown in place (D35 C) | RESOLVED ("Open in POS" BY RULING D35) |
| E13 | Print: header facts, one timeline, two columns, Entertainment, Cake its own box, kitchen notes on top, no prices | Kept from SCRUM-1028, plus no money, coloured blocks, Kitchen sheet | RESOLVED (colours WAIT on Q1) |
| E14 | Kitchen Notes in the form, AI Fill and the print | Kept (SCRUM-1030), in Food & Drinks and both prints | KEPT |
| E15 | AI never takes an unanswered question as agreed | Kept (SCRUM-1035) | KEPT |
| E16 | Keep the calendar preview | Kept, now with "Still to pay" and the programme rows | RESOLVED |
| E17 | Saved events keep opening and printing | Section 1.2 | RESOLVED |
| E18 | AI reads the whole conversation | Kept (SCRUM-815, SCRUM-903) | KEPT |

From her 12 November picture (not in the written list): an "AI filled" mark → "2 to check" on
the part (RESOLVED); a park picker in the header → More, "Change park" (RESOLVED); activities
with drag handles → rows sorted by time, no dragging (BY RULING: one list in time order, D22);
"Print BEO (PDF)" and "Open in POS" in the footer → Print in the header, Open in POS later
(D35); "Preordered food (฿7,290)" in Notes → a note typed by staff still prints as typed
(19 November ruling); the system prints no money (D16).

### 10.2 Her points of 30 November, and the sales team's points she confirmed

| Id | Point | In the new flow | Status |
|---|---|---|---|
| P1, P4 | No set and item numbers, no "Pizza 1" | D13 with kitchen names (F, R6) | RESOLVED (names WAIT on Q18) |
| P2, P5 | Dish names and quantities only | No brackets, badges, prices or "*" in Kitchen and Bar (F) | RESOLVED |
| P3 | "Chicken Fried Rice × 3 · Margherita × 2 · Hawaiian × 1" | Name left, "× n" right, same dish added up, kitchen names (D19, D17, D14) | RESOLVED |
| P6 | Copy her print reference, colours and separate blocks | Coloured blocks (D21 B), placeholder colours | WAITS on Q1 |
| P7 | AI Fill left the bar and entertainment times empty | Times into their fields, outside show as an activity (G) | RESOLVED (the real party, Q4, for the check set) |
| P8 | The form like her drawing; "inputs essentially the same" | The record keeps every field; her one-line view lives in the part list's markers and Steps' sub-lines; Food & Drinks reads on one screen | RESOLVED |
| P9, P25 | The sales team found the layout harder; they should test | The sales team glances at the staging set before live; device confirmed (Q11) | RESOLVED (their glance is a release step) |
| P10 | Open all menu parts at once | Food & Drinks part has nothing to open | RESOLVED |
| P11 | The kids' menu must not copy into the adults' | D6, four copy points removed (E) | RESOLVED |
| P12 | Duplicate timeline rows | One list, device ids, same-moment guard (D); optional stopgap (0) | RESOLVED |
| P13 | Timeline built from the BEO, managers add, edit or remove single rows, an outside company's show | Rows the BEO makes with words and hide; activities with Outside company (D) | RESOLVED |
| P14 | A price on an extra | "Other extra (type its price)" add-on charged at the POS (D10); food and drink extras keep their price | RESOLVED (which extras: Q8) |
| P15, P21 | The POS link; avoid building what the POS can do | The money, the deposit and the bill stay the POS's (H, D31, D32) | RESOLVED |
| P16 | Russian in the Inbox | Story M | WAITS on Q7 |
| P17 | Deposit and its date when creating a booking | Inbox bookings already need a paid link deposit; a cash or bank deposit is taken at the POS (H1) and shows on the BEO; the full booking review is D38, later | RESOLVED for cash and bank; booking review BY RULING D38 |
| P18 | A notes field when creating a booking | Steps' Notes step right after New Event or Book the date (I) | RESOLVED (booking screens themselves: D38 later) |
| P19 | Enter booking information once | Repeat boxes removed (D36); the booking review is D38 | BY RULING D38 |
| P20, P24 | Fewer clicks, less typing, nothing lost; less overwhelming | One-screen parts, typed counts and times, move the plan, device draft, minimal look | RESOLVED (counts redone on her team's device) |
| P22 | "From the till" and "Deposit from the family chat" confusing | Both titles gone; two cells and one Money part in plain words (D31) | RESOLVED |
| P23 | AI Fill still misses details | The ten-chat check before release (G5); examples asked (Q4) | WAITS on examples |
| P26 | The live print looked closer than staging | Same print code on both; the parties' data differs | WAITS on Q3 (the two prints) |
| P27 | Red stroke through the kids' service time | Time kept (D18) | WAITS on Q10 |

**One point is open and new:** E9's kids-or-adults mark on bar lines was in her 12 November
brief, was never ruled, and is not in the approved design. It is the only request of hers that
this build neither does nor has a ruling for. Proposed: ask her and the owner one question
before story C2 ("Do drinks need a kids or adults mark, or is one bar list enough?").

---

## 11. Not in this build

The booking review of both ways in (D38, step 3); "Open in POS" as a read-only POS view (D35 A,
later if still wanted); charging a show picked by hand (D26 A); the fold-out chat panel on wide
screens; the slips' changes (D15, D9) until Q13 is answered.
