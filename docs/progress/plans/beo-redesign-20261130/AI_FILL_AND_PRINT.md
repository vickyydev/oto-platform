# AI Fill and the Staff BEO print: what the code does today

30 November 2026. Read-only. Code read on `origin/main` at `b5c6af872` in the worktree
`C:/oto-lanes/beo-redesign-20261130`. No model, no staging or production endpoint and no Jira
write was used. Paths are relative to `apps/oto-app/` unless they start with `docs/` or `apps/`.
No real guest, child or staff name appears here; dish names are quoted from the park's set menu
as the marked print shows them, because they are what the kitchen reads.

Sources for the new feedback: the three messages of 30 November, the operations lead's marked
print (images/48.png, the Kitchen part of a real party's Staff BEO) and her drawing of the editor
(images/49.png, made with an AI tool, not a screenshot of the app).

---

## 0. In plain English

- **AI Fill and the times.** AI Fill reads the chat twice at the same time: once the whole
  conversation, once the team's final message alone. Only the whole-conversation read has a
  place for the bar time and for a show's time. The other read is told not to put those times
  in the timeline "because they have their own fields", but it has no such fields, so it drops
  them. On top of that: a show that is not on the park's entertainment list (for example an
  outside company) never becomes an activity with a time; its time is written as text into
  Special Requests. "Fetch from chat" never changes activities at all. An activity that already
  has a time keeps it even when the chat now says another one. And when the model writes the
  drinks or a show only as a "timeline step", nothing moves that time into the bar or the
  activity: it stays a typed step, and when staff later type the bar time by hand the timeline
  shows the same moment twice (the marked print shows exactly that).
- **What AI Fill never fills:** the time of a single dish or drink, the people on an activity,
  an activity for an outside show, a deposit as received (by an earlier rule; the amount asked
  is filled), the "No food" tick and the calendar colour. Everything else it can fill, if the
  model finds it, but several fields only on one of its four paths (table in 1.5).
- **The kitchen lines.** Each set-menu dish is stored with its slot name ("Pizza 1") in its note
  field, and the print shows it in brackets because the owner asked for that on 19 November
  (R13). Printing only "Dish × quantity" is a print change, but three things are needed first:
  a real kitchen name for options that only make sense with their slot ("Chicken" in the
  "Fried Rice" group), the portion count that today sits inside a slot name ("Sweets x2") or a
  dish name ("French fries x3"), and a decision on the SET / EXTRA badges and prices, which the
  owner ruled stay on the print.
- **"Live looks closer than staging".** The print code is the same on live, on staging and on
  main, and has been since 21 November 15:50. The difference she saw comes from the parties she
  compared (their data), or from the old app's print she used until 21 November. We need the
  two PDFs she compared to say which.

---

## 1. AI Fill

### 1.1 The ways AI Fill runs

| Path | Button | Server | What is read | What applies it |
|---|---|---|---|---|
| A. Create BEO from the Inbox | runs by itself when the BEO opens from the inbox (`beo-event-editor.tsx:1864-1880`) | `POST /api/events/:id/beo/ai-fill/inbox` (`server/ai-routes.ts:826-944`) | the whole conversation (catalogue read) and, beside it, the team's final message (form read) | the review in edit mode, "Approve and create" (`server/lib/beoAiApprove.ts`) |
| B. AI Fill with pasted text | "AI Fill", paste, "Parse" (`beo-event-editor.tsx:2032-2063`) | `POST /api/ai/parse-beo` (`server/ai-routes.ts:711-792`) | the pasted text as a one-line conversation (catalogue read, `:750-762`) and as the form read | the same review, "Approve and create" |
| C. Fetch from chat | "Fetch from chat" on an open BEO (`beo-event-editor.tsx:1932-1953`) | the same inbox route with `purpose: "fetch"` | the same two reads | a list of changes, each accepted or declined (`client/src/lib/beo-fetch-from-chat.ts`) |
| D. Load into Editor | the free-text preview: when the event has no park, when the catalogue read fails, or "Load into Editor instead" in the review (`components/beo/beo-ai-review.tsx:1354-1357`) | the form read only | the team's final message or the pasted text | `handleAiFillApply` (`beo-event-editor.tsx:2065-2235`) |

### 1.2 The prompts and the shape the model fills

Every read builds one system prompt in `runAiHelperOnce` (`server/lib/aiFill.ts:745-756`):

1. the advice: `BUILT_IN_BEO_PARSING_ADVICE` (`aiFill.ts:85-103`), replaced entirely by the park
   group's saved setting `ai_beo_parsing_advice` when one exists (`aiFill.ts:26-32, 218-240`);
2. the output format: `BUILT_IN_BEO_PARSING_OUTPUT_FORMAT` (`aiFill.ts:105-167`), replaced by the
   saved `ai_beo_parsing_output_format` when one exists;
3. "FIELDS THE APP REQUIRES", generated from the schema the answer is read by
   (`requiredFieldsBlock`, `aiFill.ts:244-338`);
4. the legacy deposit instruction (`shared/beoLegacyDeposit.ts`, `aiFill.ts:754`);
5. for a catalogue read: `beoCatalogueSystemBlock` (`server/lib/beoCatalogueFill.ts:603-631`): the
   conversation rules (`:496-502`), the park's catalogue as JSON with the till's menu table
   (`:415-466`), the matching rules (`:612-625`, `:473-474`), the `catalogue` key's format
   (`:577-595`) and the rest-of-the-form rules with their format (`:551-574`, `:508-541`);
6. `BEO_QUESTION_NOT_AGREED` (SCRUM-1035, `aiFill.ts:178-185`);
7. the park's today (`beoTodayLine`, `aiFill.ts:872-880`).

The model is the app's default (`server/lib/anthropic.ts:27`) unless the saved setting
`ai_event_extraction_model` names another; one answer of up to 16,000 tokens.

The two reads run side by side in `runBeoFill` (`server/ai-routes.ts:351-594`):

- **Form read** (`:399-410`): read by `BeoFillSchema` (`aiFill.ts:464-527`). Its fields: event
  (title, child, booking name, date, counts, start, end, location, special requests, final
  message, activities, decoration), setupPlan, kitchenPlan (kids' and adults' lists, cake),
  partyDetails, timeline, team. **There is no bar time, no kids' or adults' food time, no bar
  line and no show or show time in it.**
- **Conversation read** (`:415-426`): only the `catalogue` key, read by `CONVERSATION_SHAPE`
  (`beoCatalogueFill.ts:815-879`). This is the only read with `event.kidsFoodTime`,
  `event.adultsFoodTime`, `event.barServiceTime` (`:514-516`, `:831-833`), bar lines
  (`menu: "bar"`) and a show's `time` (`:539`, `:793`).

The resolver turns the conversation read into the review's proposal
(`resolveCatalogueAnswer`; shows with their time `:1137-1156`; food and bar times `:1182-1185`;
timeline steps `:1441-1456`), then `detailsFromFill` (`:2669-2770`) adds what only the form read
gave (booking name, location, setup, POS box, requests, and timeline steps only when the
conversation read gave none, `:2735-2748`).

### 1.3 Why the bar and entertainment times did not land

The code cannot say which of these hit the latest party (section 1.6 says how to find out). In
order of likelihood:

**1. The model wrote the time as a timeline step, not in the field, and nothing moves it.**
The resolver keeps a timeline step as a typed step unless the same time is already in its own
field (`timedElsewhere`, `beoCatalogueFill.ts:1473-1510`; drinks `:1486`; shows `:1479-1485`).
When the bar time was not given, a step "Food and drinks 15:30" stays a typed step and the bar
time stays empty. For shows this is written down as intended: "A show with no time makes no step
of its own, so the chat's step for it stays a typed step at its time: nothing moves into the
show (SCRUM-1035 review)" (`:1447-1451`). Staff then type the bar time; the timeline makes its
own "Drinks Service" step and also keeps the typed one. The marked print shows this pattern:
"15:30 Drinks Service" next to "15:30 Food and drinks", "18:00 Cake moment" next to "18:00
Birthday cake and celebration", "15:00 Guests arrive" next to a longer guest-arrival step. The
timeline shows a typed row and a system row once only when they have the same minute and the
same words (`shared/beoTimeline.ts:44-48`); the owner ruled on 19 November that older typed rows
show beside the system's (R23, `dropoff-beo-20261119/ANSWERS.md:245-246`).

**2. A show that is not on the park's entertainment list never becomes an activity.**
At approval only shows matched to the entertainment catalogue are written
(`beoAiApprove.ts:804`, acts `:839-860`). A show the catalogue lacks (an outside company, or a
name the model could not match) needs the reviewer's "keep", and is then written into Special
Requests as text: "<name> x 1 - entertainment and price unresolved; requested time 15:30"
(`beoAiApprove.ts:490-499`; the review says so, `beo-ai-review.tsx:1091`). This is deliberate
and tested: `tests/beo-fill-till-menu.check.ts:525-541` ("unknown show creates no act") and
`tests/beo-prefill-ui.check.ts:837` ("the edited requested time reaches approval without
scheduling an act"). It is the opposite of what the sales team now asks ("entertainment
provided by an external company" as an activity), so it is a decision (D5).

**3. An activity the BEO already holds keeps its own time.** When an activity with the same name
exists, the chat's time is written only if the activity has no time yet
(`beoAiApprove.ts:847-854`). A changed time in the chat is not applied and not offered.

**4. Fetch from chat never changes entertainment.** It lists the package, set menu, food and
entertainment "to read, not applied here" (`beo-fetch-from-chat.ts:164-168, 574-577, 662`). It
does offer the bar time (`:462`), only if the conversation read gave one.

**5. The free-text path loses every service time.** The form read has no field for them, and its
advice tells the model that drinks, food and shows are "timed in their own fields, never as a
timeline step" (`aiFill.ts:101`). In path D the model therefore has nowhere to put them, and
`handleAiFillApply` sets no food time, no bar time and no activity (`beo-event-editor.tsx:2065-2235`).
It also writes the form read's timeline steps straight to the timeline, one request per step,
with no duplicate check (`:2202-2224`), and replaces the kids' list with the read's dishes
(`:2145-2154`).

**6. The review cannot add a time the model missed.** The Kids' food, Adults' food and Bar
service rows appear only when the proposal has a value (`beo-ai-review.tsx:1028-1030`). If the
model gave none, the reviewer approves without it and types it later in the editor.

**7. A time in another shape is dropped without a word.** The conversation read accepts a time
only as an object `{ value, said, line, source }` (`readOne`, `beoCatalogueFill.ts:882-886`) and
only as exactly HH:MM or HH.MM (`:657-661`). "barServiceTime": "15:30" as a plain string, or a
range "15:30-17:00" (a bar service is often a range), gives nothing.

**8. A time the team only asked about is dropped on purpose.** SCRUM-1035 removes a value whose
line is a team question the family did not answer in its next turn: the bar time
(`beoCatalogueFill.ts:2504`) and a whole show with its time (`:2500`). For a pasted text there is
no family line after it, so a time written inside a question sentence of the pasted message is
always dropped. Less likely for a final confirmation, but possible.

Two facts that make 1, 5 and 6 more likely than they look: the conversation read's prompt
carries two output formats (the whole free-text structure at the top, then "answer ONLY the
catalogue key", `beoCatalogueFill.ts:502`), and the bar time is one line among about twenty field
rules (`:560`) after a catalogue of about 140 till items.

### 1.4 What the tests check, and what they do not

All BEO AI Fill checks script the model's answer: "Every model answer here is scripted: no model
key is used" (`tests/beo-fill-phase-b.check.ts:36`). They prove the mapping when the model puts
each value in the right key:

- bar, kids' and adults' food times read, reviewed and approved
  (`beo-fill-phase-b.check.ts:168, 198-204, 378-379, 436, 457, 705`);
- a catalogue show with its time becomes an activity at that time and is not a second timeline
  step (`:396-398, 464, 788-821`);
- an outside show keeps its time in the proposal (`:597-610`) and becomes Special Requests text,
  no activity (`beo-fill-till-menu.check.ts:525-541`).

Not covered by any check:

- the model gives the drinks or a show only as a timeline step (cause 1);
- a plain-string time or a time range (cause 7);
- Load into Editor with service times (cause 5);
- Fetch from chat with a show time, and a new chat time for an activity that already has one
  (causes 3 and 4);
- any run against the real model on a real-shaped chat. There is no recorded evaluation set for
  the BEO fill (the only golden sets in `tests/` are payroll's).

### 1.5 What AI Fill can fill, and what it never fills

"Review path" = A and B with "Approve and create". "Fetch" = C. "Load" = D.

| Part of the BEO | Field | Review path | Fetch | Load |
|---|---|---|---|---|
| Event Info | Title | yes, the app's own rule from child and age, not the chat (`beoCatalogueFill.ts:2692-2698`) | yes | model's title |
| | Date | only when ticked | yes | only when ticked |
| | Start, end | yes | yes | yes |
| | Child, age turning | yes | yes | child only |
| | Children, adults planned | yes | yes | yes |
| | Booking name, location | yes | yes | yes |
| | WhatsApp number | only when its digits are in the chat line | yes | no |
| | Party host, entertainment host | proposed from the park's people, applied when ticked | no | when ticked |
| | Package and add-ons | yes, matched to the catalogue | listed only | no |
| | Expected extra guests, socks | yes, only a count the family writes | yes | no |
| | POS name, POS lines | yes | name and notes | yes |
| | Deposit asked (the amount the team asked for) | yes, as Billing's deposit required (`beoAiApprove.ts:970-983`) | no | no |
| | Deposit received and its date | **never** (earlier rule: a chat claim never records money; shown as "Payment claimed in chat", `beo-ai-review.tsx:1136`; `beoAiApprove.ts:61-62, 977`) | never | never (`beo-event-editor.tsx:2189`) |
| | Calendar colour | **never** | never | never |
| Food & Drinks | Setup ready by, who, tasks, notes, decoration | yes | yes, except tasks | yes, except setup notes |
| | No food tick | **never** | never | never |
| | Kitchen Notes | yes | yes | no |
| | Kids' and adults' service time | yes (conversation read only) | yes | **no** |
| | Set menu and choices | yes | listed only | no |
| | Kids' and adults' extra dishes, counts, till codes, prices | yes | listed only | yes, replaces the list |
| | A time per dish or group (SCRUM-1033) | **never** | never | never |
| | Cake: type, count, in package, price, time, notes | yes | yes | yes |
| | Bar drinks | yes | listed only | **no** |
| | Bar service time | yes, only if the model gives it as a field; no row to add it in the review | yes | **no** |
| | A time per drink | **never** | never | never |
| Entertainment & Program | Activities from the park's list, with time | yes; time only if the model puts it on the show; an existing time is kept | **no** | **no** |
| | Outside shows | **never an activity**: Special Requests text with "requested time" | no | no |
| | People on an activity, activity notes (SCRUM-1032) | **never** | never | never |
| | Activities (free text) | yes | yes | yes |
| | Other timed steps | yes, filtered by `timedElsewhere` | no | yes, unfiltered |
| Notes | Special requests (allergies go here) | yes | yes | yes |
| | Final message to parent | the team's final message, when empty | no | yes |
| Billing, Parent Experience | | never (the till and the parent link own them) | | |

### 1.6 How to find which cause hit the latest party (read-only)

Each run writes an activity row of type `beo_ai_fill` with counts only, never chat words
(`server/ai-routes.ts:522-577`): `purpose` (fill or fetch), `source` (pasted or inbox),
`promptFrom` (whether a saved advice or format replaced the built-in one), `sections`,
`catalogue.event` (how many event fields the conversation read gave, the bar time among them,
`:297`), `catalogue.acts` (shows with a time), `catalogue.notInCatalogue` (outside shows),
`catalogue.timeline` (typed steps proposed) and `answerShape`. Reading that row for the latest
party (a one-off read on production, no chat text) tells whether the model never gave the times
(causes 1, 7, 8: prompt), or gave them and they were lost later (causes 2-6: apply path), and
whether a park group's saved advice replaced the built-in one.

### 1.7 Directions for the plan (nothing built here)

1. Give the bar and food times, bar lines and shows a place in the form read too, or drop the
   "timed in their own fields" line from it; make Load into Editor apply them.
2. Move a step that only names the drinks into the bar time when none was given, and a step that
   only names a show into that show's time (reverses the SCRUM-1035 review rule: decision D6).
3. Write an outside show as an activity with its time, its price left unresolved for the till
   (reverses the tested rule: decision D5).
4. Offer a changed show time in the review and in Fetch from chat, each accepted by hand.
5. Show the three service-time rows in the review always, empty when the chat gives none.
6. Accept a plain-string time and the start of a range.
7. Keep a small set of anonymised "ZZ TEST" chats with the expected BEO and run them against the
   real model before each AI Fill change, since every check today scripts the answer.

---

## 2. The Staff BEO print: the kitchen lines

The print is one server function: `beoPdfHtml` in `server/pdf.ts:718-1278`, made into a PDF by
Chromium (`generateBeoPdf`, `:1280-1311`) from `GET /api/events/:eventId/beo/pdf`
(`server/beo-routes.ts:2788`). The editor's and the view-only page's Print and Download buttons
all open that route (`beo-event-editor.tsx:2359, 2370`; `beo-view-only.tsx:431-490`). It is
made fresh at each press.

### 2.1 How a kitchen line is built today

- **The stored line.** A set-menu choice is stored with the option as its name and the group's
  label as its note: `notes: "(" + label + ")"` (`server/lib/setMenuResolve.ts:46-61`). A note
  the chat gives for that dish is added after it: "(Pizza 1) · no olives"
  (`beoAiApprove.ts:551-553`). Always-included dishes have an empty note (`:35-45`). The
  quantity is the group's `qty` when one option is chosen, else 1 (`:52-54`).
- **The row** (`foodRow`, `pdf.ts:904-922`): three cells.
  1. Quantity "1x" (`:918`), left out only for a set dish whose name already carries its count
     ("French fries x3", `COUNT_IN_NAME`, `:893-895`).
  2. The name, through `beoDishNameOf` (`:912`; "Adult Waffles" for the package's waffles,
     `shared/beoAdultWaffles.ts:33-35`), then the note in one pair of brackets (`:871-874,
     906-911`): for a set dish this is the group label, "Margherita (Pizza 2)" (R13, SCRUM-1050,
     `:898-900`); then a blue time chip when the dish has its own serving time (SCRUM-1033,
     `:916, 919`).
  3. A badge (`:920`): blue SET for a set dish (`:734`), yellow EXTRA with the price words
     ("120฿ each", "charged once, with the kids' line"), or EXTRA with a "*" whose words print
     once under the list (R24, `:877-887`).
- **The section header.** "Kids Menu (12 kids) — Service: 15:30" (`:951`, `serviceWords` `:928`);
  "Adults Menu (12 adults) — Service: 15:30" or one line "Adults: same as kids — Service"
  (`:984-993`). The set dishes sit in a green box headed "SET MENU <set menu name> — Received
  <date>" or "Awaiting parent selections" (`:963-977`); other dishes follow under "Additional
  Items" (`:978-980`).

### 2.2 What her marks on the real print show

The marked print (a party of 29 November) lists, inside the set-menu box: "1x Margharita
(Pizza 1)", "1x Hawaii (Pizza 2)", "1x Margharita (Pizza 3)", "1x Chicken (Fried Rice)", "1x Mini
Pancakes (Sweets x2)", "1x Chicken schnitzel (Mains 1)", "1x Fish Fingers (Sea Bass) (Mains 2)",
then "French fries x3", "Fruit skewers x2", "Vegetable sticks x2" with no count, each with a SET
badge; the adults' own list has three EXTRA lines with "*". A red stroke runs through "— Service:
15:30" in the Kids Menu heading and a bracket encloses the bracketed slot labels down to the
always-included lines. Our reading (to confirm with her): no slot labels, no "1x" in front, and
possibly no service time in the heading because the timeline above already says "15:30 Kids'
menu served".

Three things in that print matter for the change:

- **"Chicken (Fried Rice)"**: the option is "Chicken" and the group "Fried Rice" is the dish.
  Dropping the label prints "Chicken", which the kitchen cannot cook from. Her own example says
  "Chicken Fried Rice × 3". "Pizza 1", "Mains 2" are slots; "Fried Rice" is a dish. The code
  cannot tell the two kinds of label apart.
- **"Sweets x2"**: the portion count is in the slot's label, while the line's quantity is 1.
  Dropping the label would tell the kitchen 1 instead of 2 (if 2 is meant). "French fries x3"
  carries its count in the dish name the same way.
- **"Margharita" twice** (Pizza 1 and Pizza 3): her example's merge, "Margherita × 2".

### 2.3 What "Dish name × quantity" needs

All in the print (`pdf.ts`); nothing stored changes, the parent link, the till and the slips
keep reading the lines as today.

1. **One row per dish, "Margherita × 2"**: quantity after the name, no "1x" column, no SET or
   EXTRA badge, no price words in the Kitchen. Whether the set-menu box and the "Additional
   Items" heading stay is a design choice (the kitchen does not need the difference; billing
   does).
2. **Merge**: within one list (kids; adults when they differ), lines with the same kitchen name
   and the same serving time add up. Key: the folded kitchen name (or the till code when both
   lines have one), plus the dish's own serving time or group (SCRUM-1033), plus its own note.
   Two Margheritas from Pizza 1 and Pizza 3 become "Margherita × 2"; a Margherita "no olives"
   stays its own row. A SET and an EXTRA of the same dish merge only if the owner agrees (D3).
3. **Strip the slot label, keep a real note**: the print removes a leading "(<group label>)"
   from a set dish's note and keeps the rest ("no olives"). The route passes the set menu's
   items so the label is matched by the line's `groupId`, not guessed. The stored note must
   stay: an older line with no `groupId` is matched to its group by that very note
   (`setMenuResolve.ts:83-109`).
4. **The kitchen name** (section 2.4) and **the portions**: `qty` on the group or the
   always-included item in Settings; a count left in a name ("x3") read as the quantity, as
   `COUNT_IN_NAME` already recognises it.
5. **"Adult Waffles"** stays: `beoDishNameOf` is applied last, whatever the name source.
6. **Tests to change**: `tests/beo-staff-print.check.ts:175-185, 297-304` and
   `tests/beo-print-fields.check.ts:182-205` pin "1x Margherita (Pizza 2) SET".

### 2.4 Where plain dish names come from

- **The set menu in Settings** (`beo_set_menu_templates.items`, type in
  `server/db/coreSchema.ts:3781-3830`): each item has a `label`; a choice group has `options`
  (the names the parent picks and the kitchen line is named after), `productCode` (the till code
  for every option without its own), `optionProductCodes` (a till code per option), `qty`
  (portions) and `note`.
- **The till's menu**: each till code has the till's own name (for example "Fried rice
  (Chicken)"). The print already reads the party park's till menu, but only to price extras
  (`beo-routes.ts`, `extrasTill`, about `:3021-3024`).
- **Three ways to get "Chicken Fried Rice"**: (a) rename the options in Settings so each option
  is the full dish name and the slot label is only a slot (data, no code; the parent link shows
  the same words); (b) print the till's name for the option's code (code, but the name is then
  the till's, which may differ from the parent link's, and every option needs its code); (c) add
  a "kitchen name" per option in Settings (code and data). Recommended: (a), with the `qty`
  clean-up in the same pass, because it is one visit to Settings per set menu and the kitchen,
  the parent and the print then read the same name. Whether production's set menus already have
  codes and portions filled in cannot be told from code (data).

### 2.5 Conflicts with earlier owner rulings (decisions, nothing overridden)

- **R13, 19 November evening**: "the set menu's group label beside a dish: the label comes back:
  'Margherita (Pizza 2)'" (`dropoff-beo-20261119/ANSWERS.md:241-242`; built in `b380d051e`,
  `pdf.ts:898-900`). The operations lead's brief of 12 November had asked for "the chosen pizza
  names without numbering" (`BEO_COMPARISON.md:27`); R13 reversed it; today's feedback asks for
  the brief again.
- **Prices stay on the print** (`ANSWERS.md:136-137`) and **R24**, the "*" mark with its words
  once under the list (`ANSWERS.md:247-248`). "Without brackets or additional labels" removes
  the SET / EXTRA badges, the price words and the mark from the Kitchen.
- **SCRUM-1042, "Adult Waffles" on the BEO and its print only** (`ANSWERS.md:142-147`): no
  conflict if the rename is kept as the last step; a conflict if the plain names come from the
  till (the till's name is "Mini Waffles").
- **SCRUM-1028, the adults as their own list when they differ** (`ANSWERS.md:154-158`): kept;
  the merge is inside each list.

---

## 3. "The printable BEO in live is much closer to what I had in mind than the staging version"

### 3.1 The print code is the same

- Live HR app: `2cdd670bd` from 21 November 15:50 (`docs/progress/STATUS.md:396-398`), then
  `8870cabab` from 26 November, which is `2cdd670bd` plus clock-in fixes (`STATUS.md:111`), then
  `6cd1569d7` from 28 November 22:34 (`STATUS.md:24`). Staging HR app: `9ad2418f7`.
- `git diff 9ad2418f7 origin/main -- apps/oto-app`: no difference.
- `git diff 2cdd670bd origin/main` on `server/pdf.ts`, `shared/beoAdultWaffles.ts`,
  `shared/beoTimeline.ts`, `server/lib/beoTimelineRead.ts`: no difference. The last change to
  `pdf.ts` is `aa605ddab` (19 November 22:33), already in `2cdd670bd`.
- Between `8870cabab` and `6cd1569d7` the BEO changes are the Save's paid-line guard
  (`beo-routes.ts`, 69 lines), 7 lines of `beoAiApprove.ts`, the Billing panel wording
  (`beo-billing-module.tsx`, `beo-till-billing.tsx`) and migrations 0060/0061. None touches the
  print or the editor's layout.
- The marked print (images/48.png) is itself the current layout: the system timeline steps, the
  R13 labels and the footer that names the party on every page.

So "live" and "staging" print with the same code since 21 November. The older build that live
ran until 28 November 22:34 prints the same page.

### 3.2 So the difference is in the data, or in when she looked

- **Data.** A staging party has usually been through many AI Fill and Fetch runs during testing,
  each leaving typed timeline rows (R23: both show), so its timeline is longer and repeats itself;
  staging's till is connected and settles test parties, so the POS box prints money lines in
  green and red and EXTRA lines print till prices ("120฿ each") or "*"; staging set menus may
  still be "Awaiting parent selections"; ZZ TEST items appear. A live party typed mostly by the
  sales team prints shorter and calmer. The till money on live depends on whether the party is
  on the production till; with no reading the box prints "Party money: <reason>" in amber
  (`server/lib/beoPdfMoney.ts:22-29`).
- **When.** Until 21 November 18:05, app.otoplay.org was still the old app (`STATUS.md:347-381`),
  whose print is the older one-column layout described below. If she remembers that print as
  "live", that is the one she prefers in parts.
- **To settle it**: ask her for the two PDFs (or the two parties) she compared.

### 3.3 The two prints, for a designer

**The older print** (the old app; in this repository from `9d9ebc1af`, 20 September, to the
rebuild `43da58713`, 19 November; production ran it from 12 to 21 November at `14a7bcdf1`):
one column, each part kept whole on a page, more white space (line height 1.5, 16 px between
parts, 20 px page padding).

1. Header: logo, party title, big date and time, room, status badge; park name and address right.
2. EVENT DETAILS: two-column grid of Date, Time, Child, Booking Name, Parent, WhatsApp, Kid
   Turning Age, Children, Adults, Program, Activities, Decoration, Location.
3. PARTY HOST: Assigned, Backup, Role, notes.
4. POS: package name, Included lines (green INCL), Extras (yellow EXTRA), the money lines.
5. SETUP PLAN: Ready By, Who, a Task / Notes table, notes.
6. KITCHEN PLAN: Kids Menu — Service; the green set-menu box with **names only, no "1x"**
   ("Margherita (Pizza 1)" with a SET badge); Additional Items with "2x" and EXTRA; the adults
   folded into the kids' rows as marks ("kids 10 · adults 4", "adults only"); "Adults: same as
   kids"; the Cake inside the Kitchen; Cake Notes; kitchen notes at the bottom.
7. BAR PLAN: Service Time; "2x Mors SET" rows, no prices.
8. TIMELINE: near the end, a Time / Activity table.
9. NOTES: Allergies & Dietary Notes, Special Requests.
10. "Generated <date> • Banquet Event Order" centred at the very end.

**The current print** (SCRUM-1028 and after): section 4 below. In short: compact (line height
1.25), a two-box header band, the timeline second, then two columns (Kitchen left; Setup, Bar,
Entertainment, Cake, Notes right), a footer on every page.

---

## 4. The current print's layout, block by block

A4 portrait, margins 15 mm (18 mm at the foot), one font stack (Helvetica Neue or Arial, Thai
fonts after), body 11 px in near-black `#1a202c`, line height 1.25 (`pdf.ts:1141-1237`).

1. **Header row** (`:1240-1257`): left, the park's logo when it has one, the party title (18 px
   bold), and under it the date and time in 20 px extra bold ("29 November '26 • 15:00 – 18:45"),
   the room, and a small status badge (light blue `#ebf8ff`, blue `#2b6cb0` text, uppercase).
   Right: park name (13 px bold, slate `#2d3748`), park address (9 px grey) and "Generated
   <date> • Banquet Event Order" (8 px light grey). A 2 px slate rule under the row.
2. **Header band, two boxes side by side** (`:1259`):
   - left, the party's facts (1 px grey border `#cbd5e0`, 4 px radius, white): a two-column grid
     of "Label: value": Child, Kid Turning Age, Children, Adults, Party Host (or Host role),
     Backup, Booking Name, Parent, WhatsApp, Socks arrangement across the width
     (`:765-785`); then the expected extra guests on a pale amber strip (`#fffbeb`, border
     `#f6e05e`, `:762-764`); then the host's notes in a grey italic box;
   - right, 44 % wide, the POS box on very light grey `#f7fafc` (`:793-833`): "POS: <package>",
     "Included: 10 kids + 4 adults, <summary>" on a grey pill `#edf2f7`, an Included table with
     green INCL badges (`#c6f6d5` / `#276749`), an Extras table with yellow EXTRA badges
     (`#fefcbf` / `#975a16`), the till's money (total; deposit paid in green `#38a169`; deposit
     date; outstanding in bold red `#e53e3e` or green; receipt), or one amber line "Party money:
     <reason>", and the POS notes in a grey italic box.
3. **TIMELINE**, full width (`:840-865`): an uppercase 12 px heading with a thin grey rule, then
   a bordered table (`#e2e8f0`) with a light grey header row "TIME / ACTIVITY", the time bold in
   a narrow column, the step's words, its few words in grey italic (what the cake is) and
   "· person". Steps with no time: one grey line "No time set: ...".
4. **Two columns** (`:1263-1274`):
   - **left, 50 %, KITCHEN** (`:999-1014`): "Not Needed" badge when so; Kitchen Notes on a grey
     box at the top; "Kids Menu (n kids) — Service: hh:mm"; the set-menu box (2 px green border
     `#6ee7b7`, 6 px radius, a green header band `#d1fae5` "SET MENU <name> — Received <date>" in
     dark green `#065f46`, or "Awaiting parent selections" in amber); its rows "1x Dish (Slot)"
     with blue SET badges (`#dbeafe` / `#1e40af`); "Additional Items" with "2x Dish" and EXTRA
     plus price words; serving-time chips in blue (`#eff6ff`, `#1e3a8a`, border `#bfdbfe`);
     "Adults Menu (n adults) — Service" as its own list or "Adults: same as kids"; the "*" note
     under a list;
   - **right, SETUP** (Ready By, Who, Decoration; a Task / Notes table; notes), **BAR** (Service
     Time; drinks with counts, SET or EXTRA and prices), **ENTERTAINMENT** (a table: time bold,
     activity name with its note in grey italic, a people column only when someone is named;
     then Program and Activities), **CAKE** ("Our cake (provided) x2 INCL — Time — notes", the
     event's own Cake Notes), **NOTES** (Allergies & Dietary Notes; Special Requests)
     (`:1016-1133`).
5. **Footer on every page** (`:686-692`): "Staff BEO • <title> • <date time>" left, "Page n of m"
   right, 8 px grey.

**Colour today**: almost none. Parts are separated only by an uppercase heading with a thin grey
rule; only the two header boxes are boxed. Colour appears only in small badges (SET blue, INCL
green, EXTRA yellow, status blue), the green set-menu box, the amber expected-guests strip and
the money lines. Backgrounds do print (`printBackground: true`, `:1302`).

**Against her request** ("separate blocks for the timeline, event details, etc." and a colour
scheme): each part would become its own bordered block with a tinted header band. Her editor
drawing (images/49.png) colours the parts: Event Info pink, Food & Drinks blue, Entertainment &
Program purple, Notes amber; the 12 November mock-up's print side is described in
`dropoff-beo-20261119/BEO_COMPARISON.md:25` (its picture, images/31.jpg, is not in this
workflow's inputs). A designer should check that the tints still read on a black-and-white
printer, since the kitchen copy may be printed in grey.

---

## 5. Decisions for the owner

- **D1.** Kitchen lines as "Dish × quantity" with no slot label, replacing R13 ("Margherita
  (Pizza 2)")? Yes / keep R13 / labels only where the option is not a dish name by itself.
- **D2.** SET / EXTRA badges, price words and the "*" mark leave the Kitchen and Bar lists
  (changes the ruling "prices stay on the print" and R24). If yes: keep the extras and their
  prices once in the POS box at the top instead, so the print still carries them?
- **D3.** The same dish as SET and as EXTRA prints as one kitchen row (for example "Margherita
  × 3")? Or two rows?
- **D4.** The kitchen name of a set-menu option: rename options in Settings (recommended), use
  the till's name, or a new kitchen-name field; and fill each group's portions (`qty`).
- **D5.** A show not on the park's entertainment list (an outside company) becomes an activity
  with its time; its price stays for the till to settle. Reverses the tested rule of SCRUM-988
  (`69a1e470d`, 17 November: "retain the editable requested time without promising an act or
  scheduling").
- **D6.** A timeline step that only names the drinks or a show moves into the bar time or that
  show's time. Reverses the SCRUM-1035 review rule.
- **D7.** Typed timeline rows that repeat a system step at the same minute stop printing
  (changes R23, "both show").
- **D8.** The service time leaves the Kids / Adults Menu headings (it stays on the timeline)?
- **D9.** The print gets coloured blocks per part: which colours, and are they the editor's?

## 6. Questions for the operations lead and the sales team

- Which two PDFs (or parties) did you compare when you found live closer than staging?
- Please send the print reference again (the picture, not only the description).
- The red stroke through "Service: 15:30": remove the time from the Kitchen heading, or keep it?
- "Sweets x2" and "French fries x3": is that two (three) portions for the party?
- A dish's own note ("no olives"): keep it beside the dish in the Kitchen?
- For the latest party: was the BEO made from the Inbox, from pasted text, or with Fetch from
  chat, and did the review list the bar time and the shows' times?
