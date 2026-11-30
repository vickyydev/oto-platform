# The BEO form as it is today (30 November 2026)

Read from the code of `origin/main` (b5c6af872) in this worktree. Nothing was run,
built or changed. Every example party is invented ("ZZ TEST ...").

**The same code runs everywhere.** The BEO editor, its print, AI Fill, the timeline and
the Events page are byte-identical on live (HR app 6cd1569d7), staging (9ad2418f7) and
main: `git diff 6cd1569d7 HEAD -- apps/oto-app` touches only payroll files and tests,
and `git diff 9ad2418f7 HEAD -- apps/oto-app` is empty. When the operations lead says
"the printable BEO in live is much closer to what I had in mind than the staging
version", the program is the same. What differs is the party each print was made
from: a set menu with group labels, rows AI Fill wrote, the till's money, an adults'
list of their own. To confirm, print the same ZZ TEST party on both.

Short names used below:

- **Editor**: `apps/oto-app/client/src/components/beo/beo-event-editor.tsx` (4,474 lines).
- **Events page**: `apps/oto-app/client/src/pages/studio/events.tsx` (4,191 lines).
- **Print**: the Staff BEO PDF, `GET /api/events/:id/beo/pdf` (`server/beo-routes.ts:2788-3046`, `server/pdf.ts`).
- **Till view**: the platform's read of the HR app, `otoapp_v.events` (latest `migrations/0045`) and `otoapp_v.event_packages` (latest `migrations/0060`).
- **Timeline**: the one timeline the system builds (`shared/beoTimeline.ts`, SCRUM-1027).

---

## 1. How the editor opens, and what a full page would need

### Where it lives today

The editor is not a page. It is a component inside the Events page's state. A
right-hand side sheet, `sm:max-w-2xl` (672 px wide), shows it:

- `events.tsx:410-414`: the state `showBeoEditor`, `showBeoDayOf` and `beoAutoFill`.
- `events.tsx:861-865`: `openBeoEditor(event)` sets the event and opens the sheet.
- `events.tsx:3819-3838`: the sheet: `<Sheet open={showBeoEditor}>` → `<SheetContent side="right" className="w-full sm:max-w-2xl p-0 overflow-hidden">` → `<BeoEventEditor eventId=… autoFill=… onClose=… />`.
- `events.tsx:3840-3852`: the Day-of view is a second side sheet (`sm:max-w-md`).

Two routes render the same Events page, so the editor exists under both:
`/events` (Events layout, `App.tsx:646-647`, `pages/events/index.tsx`) and
`/studio/events/kanban|list|calendar[/:month]` (Studio layout, `App.tsx:661-665`). Both
are limited to `requiredRole={["manager","admin"]}`. Staff who are not managers see a
separate read-only BEO at `/core/events/:id` (`pages/core/event-detail.tsx`,
`components/beo/beo-view-only.tsx`). There the old name "Party Details" survives
(`beo-view-only.tsx:823`). In the editor the same box has been called "POS" since
SCRUM-1029.

### The ways in

| Way in | What the person presses | Code |
|---|---|---|
| Kanban or list card of a birthday or private event | the card (1 click) opens the sheet directly | `events.tsx:1410-1419` |
| Calendar month | the party's chip opens a small **preview dialog** (time, child, guests, room, deposit, activities, decoration), then **Open Full Details** opens the sheet (2 clicks) | `events.tsx:2296-2299`, `2342-2459` (button `2440-2455`) |
| "Recent Updates" side list → Edit Event dialog | **Edit BEO** button in that dialog (also **Day-of View**) | `events.tsx:2085`, `2486-2511` |
| Inbox → **Create BEO** (or Book Date with "then open the BEO") | the platform issues a sign-in hand-off to `/studio/events/kanban?beo=<event id>[&fill=inbox]`. The Events page reads `?beo=`, strips it from the address, loads the event and opens the sheet. With `fill=inbox`, AI Fill runs once on opening | `packages/shared/src/inbox.ts:576-577` (`beoPathOf`), `apps/api/src/services/inbox/book-date.ts:569-587`, `client/src/lib/beo-deep-link.ts`, `events.tsx:866-897` |

Closing the sheet (×, Escape, a click outside it, or the editor's **Cancel**) also
clears the Events page's studio-event state (`events.tsx:3820`, `3831`). The editor
and the page are wired together.

### What a full page route would need

1. **Router** (wouter, `App.tsx:1`). Add a route such as `/events/:eventId/beo` (and
   decide whether `/studio/events/:eventId/beo` also exists, since two layouts host
   Events today) as a `ProtectedRoute` with the same `requiredRole={["manager","admin"]}`.
   Lazy-load the editor. Route order is safe: no existing pattern clashes.
2. **Deep links.** The Inbox's Create BEO builds its address in the *platform's* shared
   package (`beoPathOf`, `packages/shared/src/inbox.ts:576`), used by
   `apps/api/.../book-date.ts:572`. There are two options:
   (a) change `beoPathOf` to the new page. This is a platform change (shared, api, inbox),
   and `safeTargetPath` already accepts such a path; or
   (b) keep `?beo=` and have the Events page *redirect* to the page (`events.tsx:866-897`).
   `fill=inbox` must be read once and removed from the address, as `withoutBeoParam`
   does today, or a reload runs AI Fill again. Old links in sent messages keep working
   only with (b) or with both.
3. **Permissions.** No new rule. The reads check the event's park
   (`verifyEventAccess`, `beo-routes.ts:486-492`) and every BEO write is
   `requireManager` (`server/auth-middleware.ts:150`: global admin, operator admin,
   admin, manager). The page needs its own "not found or not yours" state. Today that
   is only a toast (`events.tsx:880-883`).
4. **Unsaved-changes guard.** There is none today. The sheet closes on Escape and on a
   click outside it (the BEO's `SheetContent` has no `onInteractOutside` guard; the camp
   sheet at `events.tsx:3292` has one). **Cancel** (`Editor:4033`) closes with no
   question. Typed values are lost silently. A page needs a "changed" flag compared with
   the loaded BEO, a `beforeunload` warning, and a block on in-app navigation and the
   browser Back button. wouter has no built-in blocker, so this must be written.
5. **Two save models in one form.** This makes the guard and the users' picture harder.
   These parts write **at once**:
   - activities (acts) and their people (`Editor:869-910`)
   - "Other timed steps" (`beo-timeline-editor.tsx:60-103`)
   - the package apply, change and remove, its add-ons and the slips time (`beo-package-module.tsx:906-935`, `1127-1134`)
   - the set menu's parent link and reset (`Editor:1124-1149`)
   - a new custom dish (`Editor:1461-1479`)
   - the branch picker in the header (`Editor:2253-2259`, a PATCH)
   - everything in Billing (`Editor:949-996`, `beo-till-billing.tsx:489-512`)
   - AI Fill's "Approve and create", and the timeline rows of "Load into Editor" (`Editor:2202-2224`)

   Everything else waits for **Save** (`Editor:1322-1404`). Cancel does not undo the
   parts written at once.
6. **Back navigation.** Today closing the sheet leaves the person exactly where they
   were. A page must send them back to the same view. Calendar months are in the
   address (`/studio/events/calendar/:month`), but the kanban, list, branch filter,
   type filter and search are local state of the Events page. They would be lost
   unless they move into the address.
7. **Layout assumptions.** The editor is written for a 672 px column: grids of
   `sm:grid-cols-2/3`, one scroll box (`Editor:2247`, `flex-1 overflow-y-auto`) and a
   sticky footer inside a fixed-height parent (`Editor:2246`, `4019-4050`). A page can
   use two columns, but the sticky footer must follow the window.
8. **What stays easy.** Every query is keyed by the event id. The section marks
   already scroll (`Editor:1679-1684`). The dialogs inside the editor (AI Fill, the
   review, Fetch from chat, New custom dish, Parent link) stay dialogs on a page. The
   read is thrown away on unmount after an item is added (`Editor:1451-1454`), which
   works the same on a page.

The hard part is not the route. It is the size and coupling of one component
(about 60 pieces of state), the mixed save model (point 5) and the missing guard
(point 4).

---

## 2. Field inventory, in screen order

Notes on the columns:

- **Open?** says whether the part shows its fields when the BEO opens. Only Event Info is open (`Editor:758`). Every Food & Drinks line is folded (`Editor:760-761`).
- **Req.**: "\*" means a red star only. Save enforces none of them except two rules: a start time that was set before cannot be emptied (`Editor:1417-1425`), and the end must be after the start (`Editor:1426-1434`). The stars feed the section marks only (`Editor:1629-1676`).
- **From** says where the value comes from. *Typed*: typed in the editor. *AI*: AI Fill's review ("Approve and create") or "Load into Editor". *Book Date*: the Inbox's Book Date. *Create Event*: the HR app's New Event dialog. *Till*: the platform, read live. *Package*: the applied package snapshot.
- **Read by**: *Print* (Staff BEO PDF), *Day-of* (Day-of view), *Till view* (`otoapp_v.*`, used by the till's settlement, kitchen plan and slips), *Timeline* (a step on the built timeline), *Calendar* (Events cards, preview, chips).
- **Saves** says whether a value is kept by the Save button or written the moment it changes ("at once").

### Header (always visible)

| Label | Input | From | Stored | Read by | Saves |
|---|---|---|---|---|---|
| Title (the big heading shows the *saved* title) | text | Create Event / Book Date / AI / typed (also in Event Info) | `core_events.title` | Print, Calendar, Till view (`events.title`) | Save |
| Branch picker (with several parks) | select | typed | `core_events.branch_id` | everything | at once (PATCH) |
| "From the inbox" badge | read | Book Date | `core_events.inbox_conversation_id` | Fetch from chat, deposit request | n/a |
| "฿X Due" / "No Deposit" / "Paid" / additional bill open | read | Till | (none) | n/a | n/a |
| Buttons: **AI Fill**, **Fetch from chat** (inbox parties only), **Print**, **Download PDF** | actions | n/a | n/a | n/a | n/a |
| Four section marks: Event, Food & Drinks, Entertainment, Notes | buttons (open and scroll; never close) | n/a | n/a | n/a | n/a |

### 1. Event Info (open)

| Label as shown | Input | Req. | From | Stored | Read by | Saves |
|---|---|---|---|---|---|---|
| Title | click-to-edit text | | as header | `core_events.title` | Print, Calendar, Till view | Save |
| Date | date picker | \* | Create Event / Book Date / AI (only when ticked) | `core_events.event_date` | Print, Calendar, Till view (`party_date`, `start_date`), Timeline | Save |
| Start Time | time box | \* (cannot be emptied once set) | Book Date / AI (Create Event silently sets 14:00) | `core_events.start_time` | Print, Till view, Timeline ("Guests arrive"), Day-of | Save |
| End Time | time box (empty: start + 3 h) | | AI / typed | `core_events.end_time` | Print, Till view | Save |
| Child / Guest of Honor Name | text | \* | Create Event / Book Date / AI | `core_events.child_name` | Print, invite card | Save |
| Kid Turning Age | number | \* | Book Date / AI | `core_events.kid_turning_age` | Print, invite card | Save |
| Location | text | \* | AI / typed | `core_events.location_text` | Print, Till view (`events.location`) | Save |
| Expected Kids | number | \* | Create Event / Book Date / AI | `core_events.num_children` | Print, Till view (counts: extra kids priced), package total | Save |
| Expected Adults | number | \* | same | `core_events.num_adults` | same | Save |
| Parent / Booking Name | text | \* | Create Event / Book Date / AI | `core_events.booking_name` (falls back to `parent_name`) | Print | Save |
| WhatsApp Number (+ a WhatsApp link) | text | | Create Event / Book Date / AI | `core_events.whatsapp_phone_raw` (`_e164` to the till) | Print, Till view (`parent_phone`) | Save |
| Calendar Color (studio events only) | swatches | | typed | `core_events.color` | Calendar | Save |
| **Party Host:** Assigned Party Host | search (staff or role) | \* | AI (ticked) / typed | `beo_party_host_assignments.assigned_employee_id / assigned_user_id / assigned_role_id` | Print (Host), Day-of, Calendar | Save |
| **Package:** Choose a package… + **Apply Package** (then Change Package / Re-apply / remove) | select + buttons | | Package / AI | `beo_package_snapshots` (+ items) | Print header (name, allowance), Till view (`package`, `add_ons`), the set menu it starts | at once |
| "Included: …" | read | | Package | `beo_package_snapshots.included_summary`, kids and adults included | Print | n/a |
| Add-ons (folded): each add-on's Qty, Price, Billable, Notes | numbers, switch, text | | Package | `beo_package_snapshot_items` | Till view (`add_ons`: billed), package total | at once |
| **Extra guests and socks:** Expected extra: + children, + adults | numbers | | AI / typed | `core_events.expected_extra_kids`, `expected_extra_adults` | Print only (never the till) | Save |
| Socks (Not set / options) + a note for "Other / Custom" | select + text | | AI / typed | `core_events.socks_arrangement`, `socks_note` | Print only | Save |
| **POS:** POS Name | text | (mark: POS part "complete" when set) | AI / typed | `beo_event_billing.add_ons.partyDetails.packageName` | Print (POS box title) | Save |
| Line Items: **+ INCL** / **+ EXTRA**. Each row: INCL/EXTRA toggle, words, note, delete | text rows, **no price** (removed by SCRUM-822) | | AI / typed | `…add_ons.partyDetails.items[]` | Print (POS box: Included / Extras). **Not** the till | Save |
| Total · from the till | read | | Till | (none) | n/a | n/a |
| Deposit (+ Deposit date) | managers: number + date. Others: read-only with "Only a manager can type or change the deposit." | | Book Date's paid deposit / payment link / typed (cash) | the one deposit: `…partyDetails.prepaymentReceived/depositDate` + `beo_event_billing.deposit_paid*` + `core_events.prepayment_amount/date` (`beo-routes.ts:1948-2031`) | Till view (`deposit_satang`), Print, Calendar preview | Save |
| Outstanding | read | | Till | (none) | n/a | n/a |

### 2. Food & Drinks (folded; four lines, each folded)

| Label as shown | Input | Req. | From | Stored | Read by | Saves |
|---|---|---|---|---|---|---|
| **Setup / Table** line: Ready by | time box | | AI / typed | `beo_setup_plans.setup_tasks.readyBy` | Print, Timeline ("Setup ready"), Day-of | Save |
| Who | search staff or department, or free words | | AI (ticked) / typed | `…setup_tasks.responsible/responsibleId/responsibleType` | Print, Day-of | Save |
| Decoration | text | | AI / typed | `core_events.decoration` | Print (Setup), Calendar preview | Save |
| Setup tasks (each: words, note, delete; **Add Task**) | rows | (mark: tasks without words make it "warning") | AI / typed | `…setup_tasks.simplifiedTasks[]` | Print, Day-of | Save |
| General Setup Notes (inside a closed "details" fold) | multiline | | typed | `beo_setup_plans.setup_notes` | Print, Day-of | Save |
| No food for this party | tick | | typed | `beo_kitchen_plans.food_required` (inverted) | Print ("Not Needed"), Timeline, Till view | Save |
| Kitchen & bar slips at (birthday with a package) | time | | Package (default 11:00) | `beo_package_snapshots.slips_time` | Till view (`kitchen.slips_time`): the slips | at once |
| Kitchen Notes | multiline | | AI / typed (Day-of edits it too) | `beo_kitchen_plans.kitchen_notes` | Print (top of Kitchen), Day-of | Save (only when changed here) |
| **Kids Menu** line: Service time | time box | | AI / typed | `beo_kitchen_plans.menus.kidsFoodTime` | Print, Timeline, Till view (`kitchen.kids_food_time`), slips | Save |
| Set Menu switch + Set Menu Template | switch + select | | Package / typed | `beo_kitchen_plans.set_menu_enabled`, `set_menu_template_id` | Print ("SET MENU" block + label), Till view (`set_menu`) | Save |
| Set menu block: fixed items, choice groups ("pending parent selection" / chosen), "Resolved Items (editable)", **+ Add item** | rows | | the parent's link / AI ("chosen from the chat") / typed | `menus.kids[]` rows with `source: set_menu`, `groupId`; `beo_set_menu_selections` | Print, Till view, slips | Save (rows) |
| **Get Parent Link** / **Reset Selections** | buttons → link dialog (Copy) | | n/a | `beo_set_menu_selections` | n/a | at once |
| Additional Items rows: SET/EXTRA badge, **− / count / +** (no typing), Price ฿ (EXTRA only, with the till's price beside it), dish name, till-menu pick, till code, note button, serving-time clock (time + group, Done), delete | row | | AI / till menu / typed | `menus.kids[]`: itemName, quantity, notes, included, price, source, productCode, chargeApproved, billingSync, serviceTime, serviceGroup | Print, Till view (kitchen lines, EXTRA charged), slips, Timeline (own times), additional bill at Save | Save |
| **+ EXTRA**, **+ NEW ITEM (not in the menu)** (dialog: Name, Made at, Price ฿, part of the package) | buttons | | typed | the new item is made in the till's party menu and written to the plan at once | Till, slips | at once |
| **Adults Menu** line: Service time | time box | | AI / typed | `menus.adultsFoodTime` | same as kids | Save |
| Different for adults (off: "Same as the kids' menu" shows the kids' list read-only. On: the kids' list is **copied** in) | switch | | AI / typed | `menus.adultsDiffer`; `menus.adults[]` (saved empty when off) | Print (own list, or folded into kids' rows), Till view (audience marks) | Save |
| Adults rows (as the kids' rows), **+ EXTRA**, **+ NEW ITEM** | rows | | AI / typed | `menus.adults[]` | as kids | Save |
| (kitchen extras total) | read | | computed as the till will charge | n/a | n/a | n/a |
| Cake: No Cake / Our Cake / Own Cake | three buttons | | AI / typed | `beo_kitchen_plans.cake_mode` | Print, Timeline ("Cake moment"), Day-of | Save |
| Qty 1 / 2 / 3, INCL/EXTRA, Cake Time, Price (when EXTRA), cake notes | buttons, time, number, text | | AI / typed | `cake_quantity`, `menus.cakeIncluded`, `cake_time`, `menus.cakePrice`, `cake_notes` | Print, Timeline | Save |
| **Bar** line: Service time | time box | | AI (review only) / typed | `beo_bar_plans.service_time` | Print, Timeline ("Drinks Service") | Save |
| Bar rows: SET/EXTRA badge, name, till pick, code, notes, **Qty (typed)**, Price (EXTRA), serving clock, delete. **+ CUSTOM DISH**, **+ SET**, **+ EXTRA** | rows | | AI / till menu / typed | `beo_bar_plans.items[]` | Print, Till view (`bar_items`, kitchen lines), bar slips | Save |

### 3. Entertainment & Program (folded)

| Label as shown | Input | Req. | From | Stored | Read by | Saves |
|---|---|---|---|---|---|---|
| Entertainment Acts: **Add Act**. Each act: name, time ("Its time puts the activity on the timeline"), staff or role chips (a role with a count), note, delete | rows | (none) | AI (only shows on the park's entertainment menu) / typed | `beo_entertainment_items` (custom_name, start_time, notes); people in `beo_assignment_targets` | Print (Entertainment), Timeline (step with people), Day-of. **Not** the till | at once |
| Activities | text | | AI / typed | `core_events.activities` | Print (Entertainment: "Activities"), Calendar preview | Save |
| Entertainment Host (Optional) | search staff | | AI (ticked) / typed | `beo_party_host_assignments.backup_employee_id / backup_user_id` | Print ("Backup"), Day-of | Save |
| **Other timed steps**: rows of time + words ("auto"/"manual" tag), delete, **Add Step**, **Restore auto items**, then "The timeline as saved" (read-only) | rows | (mark "complete" only when there is a timeline) | AI / typed | `beo_timeline_items` (is_system_generated = false, offset_from_start_minutes, label) | Print (Timeline), Day-of | at once |

Not in the editor: the shows the **till charges** (`beo_entertainment_selections`). Only
AI Fill's approval writes them (`server/lib/beoAiApprove.ts:804-823`); the editor no
longer shows the package module's entertainment part (it is used read-only in
`beo-view-only.tsx:508`). An act added by hand is never charged.

### 4. Internal Notes (folded)

| Label as shown | Input | From | Stored | Read by | Saves |
|---|---|---|---|---|---|
| Special Requests | multiline | AI (it also receives unresolved shows and lines not in the catalogue) / typed | `core_events.special_requests` | Print (Notes), Day-of | Save |
| POS Notes | multiline | AI / typed | `beo_event_billing.add_ons.partyDetails.notes` | Print (POS box) | Save |
| Final Message to Parent ("staff only, not printed") | multiline | AI review fills it with the team's confirmation / typed | `core_events.internal_staff_notes` | Day-of | Save |

### 5. Billing (folded)

| Part | What it holds | Who may act | Stored or read |
|---|---|---|---|
| **From the till** card | Expected total, Deposit paid, Outstanding, the breakdown, Quote PDF. Once settled: receipt, station, payments, additional bills. **Refresh from the till** | read only | Till, read live (`party-billing-routes.ts`) |
| **Deposit from the family's chat** | "Deposit to ask" + **Request deposit**. When requested: state, link, **Resend**, **Cancel request**. **Send the menu choice link** | managers | platform `party_deposit_request` (`party-deposit-routes.ts`) |
| "The app's own invoice rows": **Financial Summary** | Total inc/ex VAT, VAT 7 %, Outstanding (the app's own figure), **Deposit Paid** + **Date Paid** (typed, managers) | managers | `beo_event_billing.deposit_paid_amount/deposit_paid_at` (the same one deposit) |
| Line Items | **From BEO**, **From Templates**, **Add Manual** (Name, Category, Qty, Unit Price, Included, Notes, Override reason) | managers | `event_line_items`. **Not** the till |
| POS Entry Checklist (folded) | "Add to POS" list from the rows above | read | computed |

### 6. Parent Experience (folded)

Message Language, **Copy WhatsApp Message**, Shareable links (parent portal, RSVP),
RSVP Summary. A missing Kid Turning Age is warned here.

### Footer

Archive, **Cancel** (no question), **Save**. Save may ask in a browser box: "Save the
BEO and bill newly added priced items …" when the main receipt is already paid
(`Editor:1324-1326`).

### Fields the editor does not show but the BEO uses

- `core_events.allergies_notes`: printed as "Allergies & Dietary Notes" (`pdf.ts:1120`). Typed only on the Day-of view (`beo-day-of-view.tsx:1773-1786`).
- `core_events.cake_notes` (the event's own, separate from the kitchen plan's cake notes): Day-of and Print.
- `core_events.program_name / program_details`: printed.
- `partyDetails.packageBasePrice`: kept and never typed (`Editor:774-775`).
- `beo_entertainment_selections`: the billed shows (above).
- The Edit Event dialog's Total Value, Prepayment Amount, Prepayment Date and Payment Method (`events.tsx:2620-2675`). This is a third place where the deposit can be typed.

### How many places hold the same idea

| Idea | Places in or next to the BEO |
|---|---|
| The deposit | Inbox Book Date (paid by link) · POS tile "Deposit" (typed, managers) · From the till "Deposit paid" · "Deposit from the family's chat" (request) · Financial Summary "Deposit Paid / Date Paid" (typed) · Edit Event "Prepayment" · AI review "Deposit asked / Payment claimed in chat" (never written as received) |
| What the party costs / owes | header badge · POS tiles · From the till · Financial Summary (the app's own, can differ) · Billing badge · Day-of POS section |
| An "extra" | POS Line Items "+ EXTRA" (words, no price, not billed) · food/bar EXTRA rows (price, billed) · package add-ons (price, billed) · Billing "Add Manual" (price, not billed at the till) · "+ NEW ITEM" (makes a till item) · AI "Not in the catalogue" lines (go to Special Requests) |
| Entertainment | Acts (timeline) · Activities text · Entertainment Host · billed shows (not editable) · unresolved shows written into Special Requests |
| Times | Start, End, Ready by, Slips time, Kids service, Adults service, a time per dish, Cake time, Bar service, a time per drink, each act's time, Other timed steps |
| Notes | Special Requests, POS Notes, Final Message, Kitchen Notes, General Setup Notes, task notes, dish notes, act notes, cake notes, POS line notes (and Allergies, which is not in the editor) |

---

## 3. "From the till" and "Deposit from the family's chat", explained

### "From the till"

It appears as the Billing card **"From the till"** (`beo-till-billing.tsx:247-371`),
the Event Info tile **"Total · from the till"** (`:153-221`) and the header badge
(`Editor:2289-2307`).

- **What it shows.** The party's money as the till works it out: before the party is
  settled, a *quote* (Expected total, Deposit paid, Outstanding, each charged line,
  Quote PDF). After it is settled, the *sale* (receipt number, station, payments) and
  each additional bill, open or paid.
- **Where it comes from.** The HR app asks the platform (`GET /api/events/:id/beo/till-billing`,
  `server/party-billing-routes.ts`, with the provisioning key). The platform prices the
  party from the till view: package for the party's day, the guests beyond the
  allowance, billed add-ons, billed shows, the EXTRA food and bar lines, and the one
  deposit. Nothing is added up in the HR app. It is read when the BEO opens, when the
  window comes back, and every minute.
- **Who can edit.** Nobody, here. It changes only when the parts it reads are changed
  and **saved**, or at the till.
- **Why a manager reads it as confusing:**
  1. "Till" is the developers' word. Sales and managers think "POS" or "the bill", and the card never says "what the family still owes".
  2. The same figures appear in three places with different words: "Expected total", "Total", "Main bill", "฿X Due".
  3. Just below, the app's own **Financial Summary** shows a second Total and Outstanding from the app's invoice rows. These can disagree with the till's.
  4. The figures follow the *saved* BEO. After typing, they show the old numbers, and a small amber line says "Save the BEO to send the new deposit to the till".
  5. When the platform cannot be reached, "Till not reachable" replaces the numbers.

### "Deposit from the family's chat"

This is the Billing card at `beo-till-billing.tsx:452-678`.

- **What it does.** It is an *action*, not a field. A manager types "Deposit to ask" and
  presses **Request deposit**. The platform makes a 2C2P payment link, the Inbox
  assistant posts it in the family's WhatsApp chat (the conversation the party was
  booked from), watches the payment, and writes the paid deposit back to the party.
  The card then shows Requested / Overdue / Paid, with Resend and Cancel request. It
  also holds **Send the menu choice link**.
- **Where it comes from.** `GET /api/events/:id/beo/deposit-request` reads the
  platform's deposit request. A party with no Inbox chat says "This party is not linked
  to an inbox chat …".
- **Who can edit.** Managers press. Others read.
- **Why it confuses.** The operations lead asked: "Shouldn't this information come from
  the Inbox?" It *does*. Inbox Book Date already refuses to book until the agreed
  deposit is paid through the gateway (`BookDateDialog.tsx:430-436`, `486`). So for a
  party booked from the Inbox this card offers to ask for a deposit that was already
  paid. Its title reads like a field, not a button. It sits next to two typed deposit
  boxes (POS tile and Financial Summary). "Family's chat" and "Inbox" name the same
  place in two ways.

---

## 4. Causes of the three reported problems

### 4a. The Kids Menu "duplicates" into the Adults Menu

It is built that way (SCRUM-829, kept by the owner's SCRUM-1029 answer: "The 'Same as
kids' switch stays", `dropoff-beo-20261119/ANSWERS.md` §5 and `beo-inbox/PLAN.md` §8):

- `Editor:793-795`: the rule. With "Different for adults" off, the adults eat the kids' list.
- `Editor:3437-3458`: with the switch off, the Adults Menu shows the kids' list (read-only) under "Same as the kids' menu". To a reader this *is* the kids' menu duplicated.
- `Editor:3399-3403` (`switchAdults(true)`): turning the switch on **copies every kids' line** into the adults' list. The manager then deletes, one click each, what the adults do not eat (`Editor:740-748`). A line already paid at the till cannot be deleted (`Editor:3405-3410`).
- `Editor:1353`: Save stores `adults: []` while the switch is off. The print folds the adults into the kids' rows (`pdf.ts`, SCRUM-1028). The till view marks lines by audience (`migrations/0048` → `0060`).
- AI Fill follows the same rule: `server/lib/aiFill.ts:99` ("put every dish in kidsMenu and leave adultsMenu out") and `Editor:2139-2173` (an adults' list naming the same dishes is folded away). `shared/kitchenAdults.ts:103-109` treats an adults' list equal to the kids' as "same".

**Decision for the owner (contradicts an earlier ruling):** the sales team asks for two
independent menus. The owner kept "Same as kids" on 19 November.

### 4b. Duplicate timeline entries

**How the timeline is made since SCRUM-1027.** `shared/beoTimeline.ts:242-356`
(`beoMadeSteps`) builds the system's steps from stored fields: Setup ready (ready-by),
Guests arrive (start), Kids' and Adults' menu served (service times, plus a step for
each dish's own time), Drinks Service (bar time, and each drink's own time), Cake
moment, and each act with a time and its people. `:395-427` adds the rows typed by
hand or written by AI Fill. `:429-433` sorts them. The editor, Day-of and the print
read it through `GET /beo/timeline/built` (`beo-routes.ts:1552-1566`). Stored copies of
the automatic steps (for ticks on the Day-of view) are refreshed by
`generateTimelineFromBeo` (`beo-routes.ts:401-489`) after every Save (`:2033`) and
after AI approval (`ai-routes.ts:247-248`).

**Where a manager can change it.**
- *In the editor*: only "Other timed steps" (`beo-timeline-editor.tsx:108` filters out the system's rows). The system's steps are shown read-only under "The timeline as saved" (`:224-227`). A system step's time is changed through its own field (bar time, act time, cake time, a menu time, start). A system step cannot be removed or reworded here. There is only "Restore auto items" (`:209-223`).
- *On the Day-of view*: a stored system step can be ticked or removed. Removing it hides it for good (`beo-day-of-view.tsx:1026-1036` → `beo-routes.ts:1639-1649`). Typed rows can be edited there too.

**Causes of the duplicates:**

1. **The "Add Step" row stays on screen after it is saved** (`beo-timeline-editor.tsx`):
   - Pressing Enter in a new row's words runs `handleLabelChange` (`:284-294`), which saves (POST) and removes the row from the screen list with `setLocalItems(localItems.filter(…))` (`:129-141`).
   - The same key press then runs `onAddNext` → `handleAddInline` (`:115-127`, called from `:338-343`), which writes `setLocalItems([...localItems, new])` from the *same old list*. That list still holds the row just saved.
   - The saved row reappears as an unsaved local row beside the stored one: the same step is shown twice.
   - Editing that leftover row saves it **again**, because `handleLabelChange` does not check whether the row was already saved (`savedRef`, `:286-290`). This makes a real duplicate row.
   - Further risk: `EditableText` sends a change on Enter (`components/ui/editable-text.tsx:90-98`) and on blur (`:76-81`). If the browser also fires blur as the box closes, the same row is posted twice. This needs a browser check.
2. **"Load into Editor" writes AI timeline rows immediately, with no check** (`Editor:2202-2224`). Every run posts every step again, and the rows stay even if the form is then cancelled. The server's POST accepts any row (`beo-routes.ts:1568-1583`). The review's approval only skips rows with the same words (`server/lib/beoAiApprove.ts:941-957`).
3. **A typed row hides behind a system step only when the minute *and* the words match** (`shared/beoTimeline.ts:44-48`, `:425`). AI Fill's filter (`server/lib/beoCatalogueFill.ts:1474-1505`, `timedElsewhere`) catches only some phrasings: drinks only at exactly the bar's time, food only when the words say nothing else, cake only with cake words. So "Guest arrival, photos …" beside "Guests arrive", "Food and drinks" beside "Kids' menu served" and "Drinks Service", and "Birthday cake and celebration" beside "Cake moment" all print twice. That is exactly what the real print the operations lead marked shows: three such pairs at 15:00, 15:30 and 18:00.
4. **AI Fill writes times as timeline rows instead of into their own fields** (see 4d). Each such row then sits beside the system step that the manager creates by typing the time in the right field.

### 4c. Sections must be opened one by one

- `Editor:758`: only "Event Info" is open when the BEO opens.
- `Editor:760-761`: every Food & Drinks part (Setup / Table, Kids Menu, Adults Menu, Bar) starts folded. `beo-food-line.tsx:78-82` draws a part's fields only while it is open. Each part opens with its own press (`Editor:2805-2806`, `3071-3072`, `3385-3386`, `3644-3645`).
- `Editor:2435-2440`: the sections are an accordion with several open at once, controlled by that list. Food & Drinks, Entertainment, Internal Notes, Billing and Parent Experience each need a press (`Editor:2786`, `3820`, `3927`, `3972`, `3997`).
- Inner folds: General Setup Notes inside a closed fold (`Editor:3010-3020`), package Add-ons (`beo-package-module.tsx:898`, `1074-1094`), POS Entry Checklist (`beo-billing-module.tsx:590`), a dish's note behind a speech-bubble button (`Editor:711-730`), and a dish's own time behind a clock (`beo-serving-time.tsx:86-161`).
- The section marks at the top only *open* and scroll (`Editor:1678-1684`, `2416-2430`). After AI approval, only the parts the chat filled open (`Editor:4377-4385`).
- One technical reason for the folding: the till's menu is fetched only once Food & Drinks is open (`Editor:1079-1082`).

### 4d. (For the AI Fill report) Why bar and entertainment times land in the wrong place

- **The free-text fill has nowhere to put them.** Its built-in instructions say the food, drinks and show times go "in their own fields, never as a timeline step" (`server/lib/aiFill.ts:101`). But its answer format (`:105-165`) has no bar service time, no kids' or adults' food time and no show list, only `cakeTime` and `timeline[]`. That path is "Load into Editor", a pasted message without the park's catalogue, and the review's fallback. On that path these times are dropped or come back as timeline rows, and `handleAiFillApply` writes them only as timeline rows (`Editor:2202-2224`). A park group's saved advice or format setting replaces the built-in one (`aiFill.ts:225-235`); whether one is saved on live was not checked.
- **The catalogue review shows a time only when the model found one.** "Kids' food", "Adults' food" and "Bar service" rows appear only when present (`beo-ai-review.tsx:1028-1030`), so the reviewer cannot add a missing bar time there. A drinks step is moved out of the timeline only when its time equals the bar time the model also gave (`beoCatalogueFill.ts:1486`).
- **An outside company's show never becomes an act.** A show not on the park's entertainment menu is "Kept as an unresolved request" (`beo-ai-review.tsx:1082-1092`). Approval writes it as words into Special Requests ("… entertainment and price unresolved; requested time 15:00", `beoAiApprove.ts:490-500`). Only shows on the menu become acts with times (`:804-861`). The manager then types the act, its time and its staff by hand. This matches the sales team's report that the bar and entertainment times were entered manually.

---

## 5. Clicks and typing today (counted from the code; to confirm in a browser)

**The example party: "ZZ TEST Birthday".** Saturday 14:00-17:00, 15 kids and 8 adults,
the "ZZ TEST Gold" package and its set menu (the parent answered by the link). The kids
also get Chicken Fried Rice × 3. The adults eat their own Pad Thai × 4, Spring Rolls × 2
and a Fruit Platter × 1 at 16:00. Drinks at 14:30. A magician from an outside company at
15:00 with two of our staff. The family's own cake at 16:00. The deposit was paid
through the payment link.

### (a) A new BEO filled from the family's chat with AI Fill, then reviewed

| # | Where | Step | Clicks | Typed |
|---|---|---|---|---|
| 0 | Inbox (earlier) | Book Date: type the agreed deposit, **Request deposit**, the family pays | 1 | 1 |
| 1 | Inbox | **Create BEO**. Book Date opens with nine fields read from the chat (date, time, park, kids, adults, child, age, booking name, phone): check them and choose one "read two ways" | 2 | 1 |
| 2 | Inbox | **Book … and open the BEO**: a new tab opens the HR app, the side sheet opens, AI Fill reads the chat (wait) | 1 | 0 |
| 3 | Review dialog | read nine sections; tick the party host; the magician "Not on the entertainment menu": **Keep as an unresolved request**; the 14:30 drinks sit under Timeline, not Bar service; **Approve and create** | 3 | 0 |
| 4 | Form, Bar | type the bar's Service time | 1 | 1 |
| 5 | Form, Other timed steps | delete the AI's "drinks" and "cake" rows that duplicate system steps | 2 | 0 |
| 6 | Form, Entertainment | **Add Act**, name, time, two staff (search and pick ×2) | 7 | 4 |
| 7 | Form, Internal Notes | open it and remove the "magician … unresolved; requested time 15:00" words from Special Requests | 2 | 1 |
| 8 | Form | **Save** | 1 | 0 |
| | | **Total** | **≈ 20** | **≈ 8** |

If AI Fill put every time in its field and the show were on the park's menu, steps 4, 5
and 7 and most of 6 disappear: **≈ 11 clicks, ≈ 3 typed** (the two staff remain). From a
pasted message instead of the Inbox: **AI Fill** → paste → **Parse with AI** → the same
review → the same corrections.

### (b) Add an entertainment act with a time and two staff (saved party, from the calendar)

| # | Step | Clicks | Typed |
|---|---|---|---|
| 1 | Calendar: the party's chip → preview dialog | 1 | |
| 2 | **Open Full Details** → side sheet (Event Info open) | 1 | |
| 3 | **Entertainment** (mark or header) | 1 | |
| 4 | **Add Act**: an empty act is stored at once | 1 | |
| 5 | click the name, type it | 1 | 1 |
| 6 | click the time, type it | 1 | 1 |
| 7 | "Add staff or a role…", type, pick | 2 | 1 |
| 8 | type the second, pick (maybe one more click into the box) | 1-2 | 1 |
| 9 | close the sheet (the act is already stored; Save is not needed for it, and Cancel does not remove it) | 1 | |
| | **Total** | **10-11** (9-10 from kanban) | **4** |

An act added this way is not charged. To bill an outside show, the editor has no place
except a food or bar EXTRA line.

### (c) The kids' menu and a separate adults' menu, with counts and service times

| # | Step | Clicks | Typed |
|---|---|---|---|
| 1 | **Food & Drinks**, then the **Kids Menu** line | 2 | |
| 2 | kids' Service time | 1 | 1 |
| 3 | set menu: already on from the package; the parent's choices arrived by the link (otherwise **Get Parent Link** → **Copy** → close, or Billing → **Send the menu choice link**) | 0 (3) | |
| 4 | **+ EXTRA**, name or till pick, then **+** twice for × 3 (food counts have no typing: one click per portion) | 4 | 1 |
| 5 | the **Adults Menu** line; adults' Service time | 2 | 1 |
| 6 | **Different for adults** on: the kids' six lines are copied in | 1 | |
| 7 | delete the six copied lines | 6 | |
| 8 | Pad Thai × 4 (**+ EXTRA**, name, + × 3), Spring Rolls × 2 (+ EXTRA, name, + × 1), Fruit Platter (+ EXTRA, name) | 10 | 3 |
| 9 | the Fruit Platter's own time: clock, time, **Done** | 3 | 1 |
| 10 | price boxes where the till has no price for an EXTRA (0-3 × click + type) | 0-3 | 0-3 |
| 11 | **Save** | 1 | |
| | **Total** | **≈ 30-33** | **≈ 7-10** |

Twelve pizzas on one line cost eleven presses of **+**. Bar lines have a typed count;
food lines do not (`Editor:561-594`).

### (d) Check what the family still owes

| # | Step | Clicks |
|---|---|---|
| 1 | Calendar chip → preview: it shows only the deposit, not what is owed | 1 |
| 2 | **Open Full Details**: the header badge reads "฿X Due" / "No Deposit" / "Paid" / "Additional bill … open"; Event Info → POS: "Outstanding" (scroll) | 1 |
| 3 | (to see why) **Billing** → "From the till": expected total, deposit paid, outstanding, lines, additional bills; **Refresh from the till** | 1-2 |
| | **Total** | **2-4** |

The risk is reading the wrong number, not the clicks. "Financial Summary → Outstanding",
just below, is the app's own invoice rows' figure and can differ from the till's. The
POS "Deposit" tile shows a typed, unsaved deposit while the tiles beside it still show
the saved one.

---

## 6. Creating a booking: what exists, and how the Inbox deposit reaches the party

### The Inbox's Book Date (the usual way in)

`apps/inbox/src/components/BookDateDialog.tsx:223-779`:

- **Deposit first** (`:497-575`): "Agreed deposit (฿)" + **Request deposit**. A manager asks; "The birthdays team can book after gateway verification". **Save is disabled until the deposit is paid through the gateway** (`:430-436`, `:486`). There is **no typed deposit date**: the date is the gateway's paid time.
- **Fields** (`:644-765`): Date, Start time, Park, Children, Adults, Birthday child, Turning, Booking name, Phone. Each is read from the chat (with the chat's words under it, and a choice where the chat reads two ways). There is **Fetch from chat**.
- **No notes field.** Customer requests, entertainment and decoration have no home at booking. They reach the BEO only through AI Fill later.
- **How the deposit reaches the party.** Save → `apps/api/src/services/inbox/book-date.ts:395-416` sends `verifiedDeposit` (amount, paid date, provider) → the HR app's `server/directory/eventWrites.ts:1142-1192` creates the tentative birthday with `core_events.prepayment_amount/prepayment_date`, and `beo_event_billing` with `deposit_paid = true`, `deposit_paid_amount`, `deposit_paid_at`, `add_ons.partyDetails.prepaymentReceived/depositDate` and `add_ons.prebookingDeposit` (the receipt). From then on it is the party's **one deposit**: the BEO's POS tile, the till (`otoapp_v.events.deposit_satang`, `event_packages.settlement.deposit_satang`), the Financial Summary and the calendar preview all read it. A later deposit asked from the BEO's Billing card is written back the same way by the platform.

### The HR app's own "New Event → Birthday"

`events.tsx:2840-2861` (type picker), `2461-2806` (dialog), `521-556` (create):

- Fields: Branch\*, Title\*, Date\*, Child Name, Parent Name, WhatsApp (country code + number), Children (preset **10**), Adults (preset **5**).
- **No start time on the form.** It is silently saved as **14:00** (`events.tsx:135-158`).
- **No deposit, no deposit date, no notes.** "Payment Details" (Total Value, Prepayment Amount, Prepayment Date, Payment Method) and Tasks appear only when *editing* (`:2620-2796`). A birthday opens the BEO, not this dialog, except from "Recent Updates".
- After **Create** the dialog closes with a toast. The BEO does not open; the manager must find the card and open it.
- There is an "AI Assist" button (`events.tsx:2470-2482`, `AIEventAssistant`) that fills this short form from pasted text.

### What this means for the sales team's request

They ask for "deposit amount and deposit date when creating a new booking" and "a
Notes field". On the Inbox path the deposit exists, is required and is gateway-verified,
and its date is the payment's. A typed deposit and date would only fit a cash deposit
(today a manager-only field in the BEO, SCRUM-1034). Notes exist on neither creation
path.

---

## 7. Earlier owner rulings the new feedback touches (decisions for the owner, not to override)

| New request | Earlier ruling (approved behaviour) | Where |
|---|---|---|
| Print: dish names and counts only, no "(Pizza 1)", no set or item numbers | R13 (19 Nov): "the set menu's group label beside a dish: the label comes back: 'Margherita (Pizza 2)'" (SCRUM-1050) | `dropoff-beo-20261119/ANSWERS.md` §8 |
| Kids' and adults' menus filled independently, never copied | "The 'Same as kids' switch stays" (SCRUM-1029); SCRUM-829 | `ANSWERS.md` §5, `beo-inbox/PLAN.md` §8 |
| A price typed on an Extra (POS Line Items) | SCRUM-822: the POS lines carry no price, "the prices are the till's"; "the price box stays in the editor and prices stay on the print" for extra dishes and drinks | `Editor:411-415`, `ANSWERS.md` §5 |
| Fewer money boxes ("From the till", "Deposit from the family's chat") | "the Billing section stays as it is, under the four sections; the money clean-up step is not built" | `ANSWERS.md` §5 |
| Deposit typed at booking | SCRUM-1034: the typed deposit is for cash, managers only; Book Date books only after a gateway-verified deposit | `shared/beoDepositManager.ts`, `BookDateDialog.tsx:430-436` |
| Print like the reference layout | SCRUM-1028's layout (header, one timeline, Kitchen left; Setup, Bar, Entertainment, Cake, Notes right); "Adult Waffles" only on the BEO and its print (SCRUM-1042) | `ANSWERS.md` §5 |
