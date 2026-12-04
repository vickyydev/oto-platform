# The BEO's part routes: the contract (story A, SCRUM-1093)

2 December 2026. What story A built for the stories after it (B, C, D, E, G, I) to call. The
plan is `BUILD_PLAN.md` sections 1, 2.1, 2.2 (A6), 2.3, 2.4, 2.8, 2.9; where this file is more
specific it records a decision taken while building, listed in section 8. Paths are relative
to `apps/oto-app/`.

| What | Where |
|---|---|
| The three part routes | `server/beo-part-routes.ts` (registered in `server/routes.ts` right after the BEO's own routes) |
| Their bodies (zod) and the refusal words | `server/lib/beoPartBodies.ts` |
| The parts, their versions, the "Changed by" words | `server/lib/beoPartVersions.ts` |
| The records of who did what (A4) | `server/lib/beoActivity.ts` (`recordBeoActivity`, `recordPartSaved`, `recordEditorSave`), the types in `shared/schema.ts` `activityTypes`, their names in `client/src/pages/activity-logbook-page.tsx` |
| The one Allergies value (A5) | `shared/beoAllergy.ts` (`beoAllergyOf`, `NO_ALLERGY_RECORDED`) |
| The old timeline routes' bodies (A6) | `server/lib/beoTimelineBodies.ts` |
| The adults' mode (M5) | `shared/kitchenAdults.ts` (`adultsModeOf`, `adultsModeToStore`, `withAdultsModeStored`), `server/lib/beoAdultsMode.ts` |
| The adults' menu of their own, no copy, the POS's view of it, and what the POS reads and prices (story E, E1 to E4, SCRUM-1097) | section 22 |
| Migration M1 to M4 | `migrations/0064_beo_parts_data.sql` |
| The checks | `tests/beo-part-routes.check.ts` (database, real routes), `tests/beo-adults-mode.check.ts` and `tests/beo-allergy.check.ts` (pure); the house review `apps/api/test/s1093-beo-parts-review.test.ts` |
| The programme as one list, its Save, hide and show (story D's server part, SCRUM-1096) | section 13 |
| The record page story C mounts on (story B, SCRUM-1094) | section 14 |
| The one kitchen builder of both kitchen papers, and a set menu's kitchen names in Settings (story F, F1 and F4, SCRUM-1098) | section 15 |
| The edit windows' frame, the Event window and moving the whole plan, the Food & Drinks window, the Notes window, "Save first?" and More's Rename, Change park and Archive (story C, SCRUM-1095); how the Programme window mounts (D4) | section 16 |
| The Programme part reading the one list and the Programme window (story D's D4, SCRUM-1096) | section 20 |
| The Day-of view, Party Details, the calendar preview and the side sheet's preview reading the one list; the Activities box and the POS Name's readers (story D's D5, SCRUM-1096); the review of D4 and D5, and what the record's switch does not hold | section 21 (21.7) |
| A new party's steps: New Event, the steps frame on the record's windows, where the steps stand, Finish, the Inbox's party (story I, SCRUM-1101) | section 23 |
| Activities leave the POS's Edit party and the POS lists the programme; no screen types a party's deposit; Edit Event's money read-only; the Events page's figures from the POS or "app estimate" (story H part 2, H3 and H5, SCRUM-1100) | section 24 |
| The same dish for the kids and the adults: two lines, each its own quantity, both charged; where the fold was and why (SCRUM-1132) | section 25 |

---

## 1. The parts and their versions

Four parts, each with a version: a sha256 (64 hex characters) of that part's stored rows.
A window reads `partVersions` from `GET /api/events/:eventId/beo`, keeps the one of its part,
and sends it back as `version` with its Save. There is no version column: any writer that
changes the rows (a part's Save, the editor's Save, the POS's kitchen edit, the Day-of view,
the parent's set-menu answer, AI approval, the package routes) moves the version.

| Part | Its stored rows (what the version hashes; `read*Part` in `beoPartVersions.ts`) |
|---|---|
| `event` | `core_events`: title, eventDate, startTime, endTime, locationText, childName, kidTurningAge, numChildren, numAdults, expectedExtraKids, expectedExtraAdults, socksArrangement, socksNote, bookingName, whatsappPhoneRaw, color · the hosts (`beo_party_host_assignments`: mode, assigned employee/user/role, second host employee/user) · the package snapshot and its add-on lines (the slips time aside: it is Food & Drinks') |
| `food` | `core_events.allergies_notes`, `core_events.decoration` · the kitchen plan row · the bar plan row · the setup plan row · whether a package is applied and its `slips_time` |
| `notes` | `core_events.special_requests` (requests and notes for the team), `core_events.internal_staff_notes` (final message to the family) · `beo_event_billing.add_ons.partyDetails.items` (reminders, not billed) and `.notes` (the older POS notes, read-only) |
| `programme` | the activities (`beo_entertainment_items`, `outside_company` among them) with their people (`beo_assignment_targets`) · the words on the BEO's own rows (`beo_timeline_step_words`) · the older typed rows (`beo_timeline_items` not system made) · the hidden rows (`core_events.suppressed_timeline_sources`) |

Never in a version, at any depth: `updatedAt`, `updatedByUserId` (a Save that changes nothing
changes no version), `billingSync` (the POS's billing marks the additional-bill sync writes
after a Save), the kitchen sign-off (`kitchenResolvedUserId`, `kitchenResolvedAt`), a
timeline row's tick (`isCompleted`, `completedAt`, `completedByUserId`). The kitchen plan's
older copy of its food lists (`simplifiedMenus`) is in the Food & Drinks version only for a
list `menus` does not hold, which is the only time any reader reads it (`versionedPart`,
`versionOfPart`): the additional-bill sync rewrites that copy after a Save, and that moves no
version.

`GET /api/events/:eventId/beo` answers everything it answered before, plus:

```json
"partVersions": { "event": "<64 hex>", "food": "<64 hex>", "notes": "<64 hex>", "programme": "<64 hex>" },
"allergy": { "text": "One child allergic to peanuts\nsesame", "sources": [ { "source": "allergies", "text": "…" } ], "state": "recorded" }
```

and, from the event row it already spreads, `beoStepsDoneAt` (M2; null on a party made since
the release whose steps are not finished). `allergy` is section 10.

The read takes `partVersions` right after its access check and **before** every row it answers.
Its reads are not one snapshot, so a change that lands while they run leaves the answered
version older than the rows: the window's Save is then refused over that change, never
written over it. A read that took the versions last could answer older rows with a newer
version, and the Save would overwrite the change unrefused. Any later read that hands a
window a version keeps this order.

## 2. The rules every part route keeps

- `PUT`, JSON body, signed in, **`requireManager`** (global admin, operator admin, admin,
  manager); 403 otherwise. The party must be of the caller's park group and a park they may
  see: **404 `{ "error": "Event not found" }`** otherwise (another park group's, a deleted one).
- The body is checked first (`.strict()` at every level but a menu line's own keys): a field
  the window does not save is refused **400** `{ "error": "The Food & Drinks part was not saved: it does not save \"cakePrice\"." }`;
  a value the part cannot hold is refused 400 in words ("…: line 1 of the kids' menu: the count
  is a number."). Nothing is written.
- **A field left out is not changed.** A window may send only what it holds.
- Then one transaction: the BEO's write lock (`pg_advisory_xact_lock(hashtext(eventId))`, the
  one every BEO writer takes) and the party's row lock (`FOR UPDATE`, the one the deposit
  writers take); the part's version is read again; when it is not the `version` sent:
  **409** (section 3). Then the writes, all or none, and **in the same transaction** the part
  as it now stands, every part's version, and the Save's `beo_part_saved` row (section 9): a
  Save and its record are one.
- After the commit: the timeline builder runs (`generateTimelineFromBeo`), as after the
  editor's Save; the Food & Drinks route also runs the additional-bill sync
  (`syncApprovedBeoAdditions`, SCRUM-1001). Neither moves a version.
- **No part route writes a deposit** (BUILD_PLAN 2.1: `PUT /beo` keeps SCRUM-840 and
  SCRUM-1034 until story H). `prepaymentAmount`, `prepaymentReceived` and the like are refused
  as unknown fields.
- The answer, **200**:

```json
{
  "part": "food",
  "version": "<the part's version now>",
  "partVersions": { "event": "…", "food": "…", "notes": "…", "programme": "…" },
  "changed": ["allergiesNotes", "kitchenPlan"],
  "additionalBilling": { "status": "plan_only", "message": "…" },
  "paidLinesKept": [],
  "allergy": { "text": "…", "sources": [], "state": "recorded" },
  "…": "the part as stored (section 4, 5, 6)"
}
```

`version` and `partVersions` are the versions the Save left, read in its own transaction (the
ones its activity row records). `changed` lists the part's keys whose stored value the Save
changed (for the event part, the event's own fields by name, then `partyHost`, `package`):
the activity row's `fields`; `[]` when nothing changed (no row is written then).
`additionalBilling` is null on the Event and Notes parts (they write no kitchen or bar line).
`paidLinesKept` is SCRUM-1002's list (a billed and paid line neither lowered nor removed; the
rest of the Save written), shown with `BEO_PAID_LINE_REFUSAL`. `allergy` (section 10) is in the
Food & Drinks and Notes answers, the two parts that hold an allergy.

## 3. The refusal when a part moved: `409 BEO_PART_CHANGED`

```json
{ "error": "Changed by ZZ TEST Host A at 15:40", "code": "BEO_PART_CHANGED", "part": "food",
  "version": "<the part's version now>", "changedBy": "ZZ TEST Host A", "changedAt": "2026-12-02T08:40:00.000Z" }
```

- `error` is the words to show as they are. The window then offers to reload the part (its
  draft kept on the device, R1); `version` is the part's version now.
- **Who and when:** the newest BEO activity row of the party (one of the types of section 9,
  its `metadataJson` naming `"eventId":"<id>"`, the park group's own rows only) that **saved
  this part** (its `part`, or one of its `parts`) and whose `partVersions[<part>]` is the part's
  version now: the row of the Save that left the part as it is. The name is that row's user's
  full name; the time is the row's, on the park's clock (`branches.timezone`). A row with no
  user: "Changed elsewhere at 15:40".
- **No such row: `"Changed elsewhere"`** (`changedBy` and `changedAt` null). A writer that
  keeps no such row (the Day-of view's notes and kitchen boxes, the parent's set-menu answer,
  the package routes of the old editor, the POS's kitchen edit) is never given another
  person's name, nor is a row that saved another part though it lists this part's version.

The second of two tabs on the same part is refused naming the first tab's author:
`tests/beo-part-routes.check.ts` drives it through the real routes with two managers.

## 4. `PUT /api/events/:eventId/beo/parts/event`

The Event window: the party's own fields, both hosts, the package and its add-ons.

```json
{
  "version": "<partVersions.event>",
  "event": {
    "title": "ZZ TEST Mila turns 6", "eventDate": "2026-12-12", "startTime": "14:00", "endTime": "17:00",
    "locationText": "Party room 2", "childName": "ZZ TEST Mila", "kidTurningAge": 6,
    "numChildren": 12, "numAdults": 8, "expectedExtraKids": 2, "expectedExtraAdults": 3,
    "socksArrangement": "guests", "socksNote": null, "bookingName": "ZZ TEST Family",
    "whatsappPhoneRaw": "+66 00 000 0000", "color": null
  },
  "partyHost": { "type": "employee", "id": "<employee id>" },
  "secondHost": { "type": "employee", "id": "<employee id>" },
  "package": { "templateId": "<package template id>", "reapply": false },
  "addOns": [
    { "templateLineId": "<package line id>", "qty": 2 },
    { "id": "<the party's add-on line id>", "label": "ZZ TEST Magician, outside company", "unitPrice": 150000, "billable": true, "notes": null }
  ]
}
```

| Field | Rule |
|---|---|
| `event.*` | each optional; text fields take `null` or `""` as empty. `eventDate` a real day `YYYY-MM-DD`; `endTime` a clock time or empty; counts whole numbers (ages to 120, guests to 9,999) or null |
| `event.startTime` | the editor's rule (`refuseStartTime`, SCRUM-836): "A party needs a start time" / "The start time must be a time as HH:MM on the 24-hour clock" |
| end after start | checked whenever either is sent, against the stored other: "End time must be after start time" |
| `expectedExtra*`, `socks*` | the editor's rule (`guestsSocksRefusal`, SCRUM-1031), its words |
| `whatsappPhoneRaw` | written with the form the POS reads (`whatsapp_phone_e164`, `whatsapp_parse_valid`, `whatsapp_parse_error`) by the app's phone rule (`whatsappColumnsOf`); null clears all |
| `partyHost` | `{ type: "employee" \| "user" \| "role", id }` or null (no host). Must be of the party's park group (a member of its staff list, a login of its operator, a role of its park group): "The party host is not on the park's staff list." |
| `secondHost` | `{ type: "employee" \| "user", id }` or null |
| `package` | `{ templateId }` applies a package of the park group ("The package is not one of the park's packages."); the package already applied changes nothing unless `reapply: true`; another package replaces it (lines, prices, slips time copied again, `applyPackageSnapshot`); `null` removes it |
| `addOns[]` | each names a line by `id` (the party's add-on line) or, after a package applied in the same Save, by `templateLineId` (the package's own line); `qty` 0–9,999, `unitPrice` satang 0–100,000,000, `billable`, `notes`. "An add-on of this Save is not on the party's package." / "This party has no package, so it has no add-ons to change." |
| `addOns[].label` | only on a line whose package line is `name_typed_per_party` (M4, "Other extra (type its price)", D10): else "\"<name>\" takes its name from the package; only the \"Other extra\" line takes a name typed on the party." |
| `movePlan` | SCRUM-1095 (C1, D25, "Move all"): `{ minutes, foodVersion, programmeVersion }`. The rest of the plan moves by `minutes` in this Save's transaction (section 16.4). Needs `event.startTime`, and `minutes` must be what the start moves from its stored time: "The Event part was not saved: the plan moves by as much as the start moves (from 14:00 to 15:00, +60 min)." Food & Drinks or the Programme changed since the window read them: 409 `BEO_PART_CHANGED` with `part: "food"` or `"programme"`. A time carried past midnight: "The plan was not moved: Cake at 23:30 would pass midnight. Move it by hand, or choose \"Only the start\"." Nothing of a refused Save is written |

Refused as unknown: `activities` (D36), `decoration` (Food & Drinks), `specialRequests` and
`internalStaffNotes` (Notes), `allergiesNotes` (Food & Drinks), every deposit field,
`branchId` and `tenantId`. The park is changed elsewhere (More, "Change park").

Answer: the part as stored, `{ event: {…the fields above…}, partyHost: {…} | null, packageSnapshot: {…, items: […]} | null }`, plus section 2's keys.

## 5. `PUT /api/events/:eventId/beo/parts/food`

The Food & Drinks window. Every block is optional; inside a block, a field left out is kept.

```json
{
  "version": "<partVersions.food>",
  "allergies": "One child allergic to peanuts",
  "kitchenNotes": "Cut the grapes in half",
  "foodRequired": true,
  "setMenu": { "enabled": true, "templateId": "<set menu template id>" },
  "kids":   { "lines": [ /* menu lines */ ], "foodTime": "14:45" },
  "adults": { "mode": "own", "lines": [ /* menu lines */ ], "foodTime": "15:30" },
  "bar":    { "serviceTime": "14:30", "items": [ /* menu lines */ ] },
  "setup":  { "readyBy": "13:30", "responsible": "ZZ TEST Host A", "responsibleId": "<id>", "responsibleType": "employee",
              "tasks": [ { "id": "t1", "itemLabel": "Table cloth", "notes": "" } ], "notes": "…", "decoration": "Balloons" },
  "cake":   { "mode": "EXTERNAL", "quantity": 1, "time": "16:00", "notes": "Own cake", "included": true },
  "slipsTime": "11:00"
}
```

| Field | Rule |
|---|---|
| `allergies` | the one Allergies box (D8): `core_events.allergies_notes`. The value every reader shows joins the older places too: section 10 |
| `kids.lines`, `adults.lines`, `bar.items` | menu lines as the kitchen plan keeps them (`kitchenPlanLineSchema`, SCRUM-978): `itemName`, `quantity`, `price`, `notes`, `productCode`, `source`, `groupId`, and every other key of a line (`id`, `included`, `serviceTime`, `serviceGroup`, `chargeApproved` …) kept as sent. A dish's own serving time and group: SCRUM-1033's rule and words |
| `adults.mode` | **required with `adults`**: `own` \| `same` \| `none` \| `unset` (section 7). `lines` only with `own` ("the adults' dishes are kept only with a menu of their own"); any other mode stores an empty adults' list. `own` with no `lines` keeps the stored own list |
| `setMenu` | `enabled` and `templateId` (a set menu of the park group: "The set menu is not one of the park's set menus."). The set-menu lines the window sends stand over the family's answer it read (the version proves it read it) |
| `cake` | no price (D12): a stored cake price stays as it is; `quantity` 1–99 |
| `slipsTime` | a party with a package only: "This party has no package, so it has no slips time of its own." |
| paid lines | SCRUM-1002 as on the editor's Save: a billed and paid line is kept, named in `paidLinesKept`; the POS's reading is asked before the transaction; when the POS cannot say, `503 TILL_VERIFICATION_UNAVAILABLE` as today |

Answer: `{ allergiesNotes, decoration, kitchenPlan, barPlan, setupPlan, hasPackage, slipsTime }` as stored (read after the additional-bill sync, so a line's billing marks are in it), plus section 2's keys and `allergy`.

On a phone (D3) the allergy's sheet sends `{ version, allergies }` only: nothing else is written, the
kitchen plan row is not even rewritten. The kitchen notes' own sheet (boards/C-Phone) sends `{ version,
kitchenNotes }` only (section 16.7).

## 6. `PUT /api/events/:eventId/beo/parts/notes`

```json
{
  "version": "<partVersions.notes>",
  "requests": "The family asks for a photo with the magician.",
  "finalMessage": "Confirmed: Sat 12 Dec 14:00 …",
  "reminders": [ { "id": "r1", "description": "Photo frame", "notes": "" } ]
}
```

| Field | Rule |
|---|---|
| `requests` | "Requests and notes for the team", printed: `core_events.special_requests` |
| `finalMessage` | "Final message to the family", not printed: `core_events.internal_staff_notes` |
| `reminders` | "Reminders (not billed)": the whole list, stored as the old POS line items (`add_ons.partyDetails.items`, which the Staff BEO prints): `{ id, description, type, price, notes }`. `type` (`included` \| `extra`) as sent, else the stored line's, else `extra`; `price` the stored line's, else 0 (SCRUM-822: never billed), and refused in the body |

The rest of `partyDetails` (the deposit, the older POS name and notes) and of `add_ons` is kept
as it is. A billing row this route makes takes the deposit the party already holds (as the
editor's Save does, SCRUM-840), so every reader reads the one deposit.

Answer: `{ requests, finalMessage, reminders, posNotes }` as stored, plus section 2's keys and `allergy` (an "Allergy:" line of the requests is read into it).

## 7. The adults' mode (M5, D6)

Stored in the kitchen plan's `menus.adultsMode` beside `menus.adultsDiffer`. Every server
writer of the menus stores both, agreeing: **`adultsDiffer === (adultsMode === "own")`**.
`adultsDiffer` stays exactly as each writer of before computes it, so the POS's view (app
migration 0060, which reads `adultsDiffer` as a boolean) reads every party as it does today
until M7 (story E).

**Reading** (`adultsModeOf(menus, party)`; pass the GET answer as `party`, it carries
`beoStepsDoneAt`):

| Stored | Reads |
|---|---|
| `adultsMode` with `adultsDiffer` | the mode; a writer of before that flipped the switch alone: `true` is `own`, `false` over `own` is `same` |
| `adultsMode` alone | the mode |
| no mode (every plan before) | as `adultsDifferOf` always read: `own` when the adults' list is their own or the switch was saved on; else `same`, except a party whose `beoStepsDoneAt` is null (made after the release, steps not finished): `unset`. Never `unset` on an older party (BUILD_PLAN 1.2) |
| no kitchen plan | as "no mode" |

**Writing** (`withAdultsModeStored` / `menusWithAdultsMode`): the switch the writer computed
stands; on is `own`; off keeps the mode asked (if not `own`), else the stored one, a stored
`own` turning `same` (the switch was turned off) and a new party's first plan `unset`. Writers
wired: the editor's Save and the POS's kitchen edit (`writeKitchenPlanRow`), the Day-of view's
door (`PUT …/kitchen-plan`, which also refuses a mode that is no mode), the parent's set-menu
answer, AI approval, a new dish added from the BEO (party menu routes), and the Food & Drinks
route (mode first: it sets the switch from the mode).

**For story E:** done, section 22 (E1: nothing copies the kids' list into the adults' any more; E2: the view publishes the mode and the programme rows; the two cases below decided in 22.4, 1 and 2). Before: the four copy points still copied (E1). The POS's view in M7 should publish the
mode by the same rule, in SQL: `menus->>'adultsMode'` when it is one of the four (with the
switch winning as above), else `own` when `adultsDiffer` is true or the adults' list differs,
else `unset` when `core_events.beo_steps_done_at IS NULL`, else `same`. One case to decide in
E: a paid adults' line kept (SCRUM-1002) after the mode moved to `same` or `none` stays in the
adults' list with the mode as asked; today's print reads that list as the adults' own. A second
case for E: a party made after the release and saved only by the side-sheet editor, the POS, the
Day-of view or a parent's link never chooses, so its mode stays `unset` while its switch is off,
though in the side-sheet editor the switch off has always meant Same as kids. Before E3 shows the
"not chosen" warning, decide whether the side-sheet editor's Save (kept behind the setting, R9)
stores `same` for its switch off on such a party.

**For story I:** Finish should store the kitchen plan's mode (`unset` when never chosen) before
it stamps `beo_steps_done_at`, or a plan with no mode would read `same` after it. Every party
made between this migration's run and story I's release also has `beo_steps_done_at` empty, so it
opens in Steps once I is live (R2: "created after the release"). Story I decides at its release
whether to stamp those; on staging they are test parties, and on the live HR app this only arises
if A reaches it before I.

## 8. Decisions taken while building (where the plan left room)

1. **The final message is saved by the Notes window**, not the Event window: the approved
   boards (`C-Overview`, `B-NewParty` step 4), `TRACEABILITY.md` B26 and BUILD_PLAN 4.3 place it
   in Notes; BUILD_PLAN 2.1's table listed it under Event.
2. **Reminders (not billed) are the old POS line items** (`partyDetails.items`, DESIGN.md:
   "Extras to remember: printed on the Staff BEO only, not on the POS bill"), so older parties'
   lines show and print as they did.
3. **"Changed by" names only the row that left the part at its current version** (section 3),
   never the newest row of any kind, so a change by a writer that keeps no row is never put on
   another person.
4. **The programme part has a version now**; its route (`PUT …/beo/programme`, D2) and
   `POST …/beo/move-plan` (C1, D25) are not built in story A. (The programme's route is built
   by story D's server part: section 13; the move of the plan travels in the Event part's own
   Save as `movePlan`, story C: section 16.4.)
5. **Hosts are named `{ type, id }`** and checked against the party's park group (the old Save
   took any id: a park-group crossing).
6. **The WhatsApp number is written with the form the POS reads** (the old Save wrote the typed
   number only, so the POS kept an older one).
7. **End after start** is checked against the stored other time when only one is sent.
8. **A field left out is kept**, in every block of every part (the phone's allergy-only Save).
9. **The additional-bill sync runs only after a Food & Drinks Save**; the other two parts write
   no kitchen or bar line.
10. **A new party's adults' menu is "not chosen"** by `beo_steps_done_at` being empty, both when
    read with no mode stored and when its first plan is written.
11. **A Save's record is written in the Save's own transaction**, with the versions read there:
    a Save is never without its record, and the refusal can never name a person for another's
    Save. The answer's `version` and `partVersions` are those same versions.
12. **The refusal names only a row that saved that part** (its `part` or `parts`): every row
    lists all four versions, and a later Save of another part must not be named for this one.
13. **The kitchen plan's older copy of its lists is read by the version only where `menus`
    lacks the list** (section 1), so the additional-bill sync's copy moves no version (a window
    opened just after a Save is not refused for it).
14. **A Save that changes nothing writes no record.** It moved no version either, so nothing
    can be refused over it.
15. **The editor's Save records only the parts its body named and moved**, after its writes
    and the sync, under the BEO's lock; a part another writer's row already claims at the
    version it has now (a Save that ran while this one did) is left to that row. The editor's
    Save is not one transaction, so a record that fails is logged and the Save stands (finding,
    story I).
16. **Hide and show write their records now**: today's delete of a row the BEO makes (the
    Day-of view's and the editor's) is the hide, and "Restore auto items" is the show, so the
    Programme window of story D finds who hid a row. A typed row deleted writes none.
17. **The Day-of view's "Dietary Notes" box is not merged on screen in story A** (nothing in this
    story changes what the screen shows): the one Allergies value reads it as a source, so
    nothing typed there is lost; the box goes with the Day-of view's change (BUILD_PLAN 4.8) and
    its text moves with story K1.
18. **The old timeline routes keep what today's editor and Day-of view send** (words, time from
    the start, who it is for, place in the list) and nothing else; a row's assigned login is
    refused because no screen sends one and a login of another park group could be named.
19. **`GET /beo` reads the part versions before the rows it answers** (from the review of the
    lane; section 1). This way a change that lands during the read is refused at Save time and
    never overwritten.

## 9. Records of who did what (A4, BUILD_PLAN 2.8)

Rows of `activity_log`, written through `storage.createActivityLog` (which marks a row written
while viewing as someone else), in the Activity Logbook under the park's branch: counts, field
names and clock times only, never a note's or a chat's words, never a phone number.

| Type | Logbook name | Written by | `metadataJson` beyond the common keys |
|---|---|---|---|
| `beo_part_saved` | BEO Part Saved | each part route (`part`), the editor's Save (`part: "beo"`, `parts`) | `before` / `after`: the guests and times that moved |
| `beo_timeline_row_hidden` | BEO Timeline Row Hidden | `DELETE /api/events/:eventId/beo/timeline/:id` on a row the BEO makes (the Day-of view's and the editor's delete) | `sourceKey` |
| `beo_timeline_row_shown` | BEO Timeline Rows Shown | `DELETE /api/events/:eventId/beo/timeline-suppressions` ("Restore auto items"), when something was hidden | `sourceKeys` |
| `beo_plan_moved` | BEO Plan Moved | the Event part's Save with `movePlan` (story C, section 16.4), beside its `beo_part_saved` row | `minutes`, `timesMoved` and the counts by kind (`menuTimes`, `dishTimes`, `barTimes`, `drinkTimes`, `cakeTimes`, `setupTimes`, `serviceBlocks`, `activities`); `before` / `after` of the start, the end and Food & Drinks' times that moved |
| `beo_programme_changed` | BEO Programme Changed | story D's `PUT …/beo/programme` | activities added, changed, removed; words set; older rows removed (counts) |
| `beo_steps_finished` | BEO Steps Finished | story I's Finish | |

The common keys, in this order:

```json
{ "eventId": "<id>", "part": "food", "parts": ["event", "food"], "partVersions": { "event": "…", "food": "…", "notes": "…", "programme": "…" }, "fields": ["allergiesNotes", "kitchenPlan"] }
```

- `part`: the window's part, or `"beo"` for the editor's Save. `parts` only when the Save moved
  more than one part (the Event window's package moves the Food & Drinks slips time too; the
  editor's Save lists every part it moved). The refusal of section 3 reads these two.
- `partVersions`: all four, as the Save left them, read in the same transaction (the editor's
  Save: after its writes and the sync, under the BEO's lock).
- `fields`: the part's keys the Save changed (the answer's `changed`); for the editor's Save,
  every moved part's fields in turn.
- `before` / `after` (`beo_part_saved` only, and only the keys that moved): the Event part's
  `eventDate`, `startTime`, `endTime`, `numChildren`, `numAdults`, `expectedExtraKids`,
  `expectedExtraAdults`; the Food & Drinks part's `kidsFoodTime`, `adultsFoodTime`, `cakeTime`,
  `barTime`, `setupReadyBy`, `slipsTime`. An empty time is `null`.
- `summaryText`: `BEO "ZZ TEST Mila turns 6": Food & Drinks saved (allergies, kitchen plan, bar)`;
  the editor's: `BEO "…": saved in the editor (Event: start time; Food & Drinks: kitchen plan)`;
  hide: `BEO "…": "Drinks" hidden from the timeline`; show: `BEO "…": 2 hidden timeline rows
  shown again`.

**For stories C, D and I:** write the row with `recordBeoActivity(tx, { type, party, userId,
summary, part, parts?, partVersions, fields, extra })` (`server/lib/beoActivity.ts`) inside the
route's own transaction, after its writes, with `partVersions` from `partVersionsOf(tx, eventId)`.
`beo_plan_moved` moves times of several parts: give `part` the window's part and `parts` every
part it moved. `beo_steps_finished` changes no part (`beo_steps_done_at` is in no version):
`part: "beo"`, no `parts`, `fields: []`, so it never answers a refusal for a Save it did not make.

## 10. The one Allergies value (A5, BUILD_PLAN 2.3, D8)

`GET /api/events/:eventId/beo` answers, and the Food & Drinks and Notes Saves answer:

```json
"allergy": {
  "text": "One child allergic to peanuts\nNo pork\nsesame",
  "sources": [
    { "source": "allergies", "text": "One child allergic to peanuts" },
    { "source": "day_of_dietary_notes", "text": "No pork" },
    { "source": "special_requests", "text": "sesame" }
  ],
  "state": "recorded"
}
```

- Read from, in this order: the Allergies box (`core_events.allergies_notes`), the Day-of view's
  "Dietary Notes" (`beo_kitchen_plans.dietary_notes`), and the lines of Special Requests that
  start "Allergy:" or "Allergies:" (AI Fill's, `requestLineText`), their "Allergy:" taken off.
  Each line once in `text` (case, spacing and "Allergy:" aside); each place keeps its own words
  in `sources`.
- **Nothing recorded:** `{ "text": null, "sources": [], "state": "none_recorded" }`. The reader
  shows `NO_ALLERGY_RECORDED`, "No allergy recorded. Ask the family.", in grey (BUILD_PLAN 4.6);
  nothing ever says "all clear".
- One function for every reader: `beoAllergyOf` (`shared/beoAllergy.ts`). The record's header
  and Food & Drinks part (B), the Staff BEO and the Kitchen sheet (F, at the top of the kitchen
  block) and the Day-of view (its change in B/D5) read it; today's print and Day-of view are
  not changed in story A.
- Writing stays where it is: the Food & Drinks window writes the box; story K1 moves the older
  places' text into the box on staging, then production on the owner's word.

## 11. The old timeline routes (A6, BUILD_PLAN 2.2)

`POST /api/events/:eventId/beo/timeline`, `PATCH` and `PUT /api/events/:eventId/beo/timeline/:id`
(managers, the party's own park group as before) read a checked body
(`server/lib/beoTimelineBodies.ts`):

| Field | Rule |
|---|---|
| `label` | text up to 2,000 characters; required on `POST` ("the step's words are missing") |
| `offsetFromStartMinutes` | whole minutes from the start, -1,440 to 1,440 |
| `assignedToType` | `PARTY_HOST`, `SETUP_RESPONSIBLE`, `KITCHEN_RESPONSIBLE`, `ENTERTAINMENT`, `SPECIFIC_USER` |
| `sortOrder` | a whole number, 0 to 100,000 |

Anything else (`isSystemGenerated`, `sourceKey`, `isCompleted`, `completedAt`,
`completedByUserId`, `eventId`, `assignedUserId`, …) is refused **400**: `{ "error": "The timeline
step was not saved: it does not save \"isSystemGenerated\", \"sourceKey\"." }`, and nothing is
written. `PATCH` and `PUT` take the same body; the row keeps its party and its marks. Answers as
before (201 with the row; 200 with the row; 404 for another party's row).

## 12. What stands after story A (findings in the house review)

- **LOW, story I:** the editor's Save is not one transaction, so its record is written after its
  writes; a failure between leaves that Save unrecorded (logged). Story I puts its writes and
  its row in one transaction when it sends every part with its version.
- **LOW, story D (in part fixed by SCRUM-1096):** rows typed through the old timeline routes and
  activities changed through the old activity routes move the Programme version with no record,
  so a Programme window refused over them reads "Changed elsewhere". Story D's
  `PUT …/beo/programme` writes `beo_programme_changed` (section 13); the old routes retire with
  the old editor (K4), and the finding stands for them in `s1096-beo-programme-review`.
- **LOW, story E:** the POS's kitchen edit records its change (`beo_kitchen_plan_till_edit`)
  without part versions, so a Food & Drinks window refused over it reads "Changed elsewhere".
  Story E gives that row `part: "food"` and the versions it left, adds its type to
  `BEO_PART_ROW_TYPES`, and names the POS user from its metadata.

---

## 13. The programme: the one list and its save (story D, its server part; SCRUM-1096)

2 December 2026. What story D's server part (D1 to D3) built for D4 (the Programme part and its
window) and D5 (the Day-of view, the print and the calendar preview reading the one list), in
the client lane. The plan is `BUILD_PLAN.md` 2.2, 2.8, 2.9 and 4.5 (D22 to D26, D28); where this
section is more specific it records a decision taken while building (13.7). Nothing a user sees
changes in this part: today's editor, Day-of view and print read `buildBeoTimeline` and
`GET …/beo/timeline/built` exactly as before, and the readers added here sit beside them.

| What | Where |
|---|---|
| The one list (D1) | `shared/beoProgramme.ts` (`buildBeoProgramme`, `programmeRowLine`, `programmeWordKeys`, `programmeHideKeys`, `programmeMomentRows`) |
| The stable keys of a dish's own serving time, and the keys of before | `shared/beoTimeline.ts` (`servingStepKeyOf`, `legacyServingKeyOf`, a made step's `legacyKey`); `server/lib/beoTimelineRead.ts` (`madeStepOfKey`, `movedHiddenKeys`, `moveHiddenStepKeys`); the generator `generateTimelineFromBeo` in `server/beo-routes.ts` |
| The same-moment words, English, Thai and Russian (D3) | `shared/beoSameMoment.ts` (`SAME_MOMENT_WORDS`, `sameMomentOf`, `namesMoment`) |
| The reader | `server/lib/beoProgrammeRead.ts` (`programmeSourceOf`, `readBeoProgramme`) |
| The routes (D2, hide and show) | `server/beo-programme-routes.ts`, registered right after the part routes |
| The body (zod) and its refusals in words | `server/lib/beoProgrammeBody.ts` |
| The checks | `tests/beo-programme.check.ts` (pure, 18), `tests/beo-programme-routes.check.ts` (real routes, database, 12); the house review `apps/api/test/s1096-beo-programme-review.test.ts` |

No migration: every table it writes exists since app migration 0064 (story A).

### 13.1 `GET /api/events/:eventId/beo/programme`

Anyone signed in who may see the party (as `GET …/beo/timeline/built`); another park group's or
a deleted party: 404 `{ "error": "Event not found" }`. The Programme part's version is read
**before** the rows (section 1's order), so a change landing meanwhile refuses the window's Save.

```json
{
  "version": "<partVersions.programme>",
  "partVersions": { "event": "…", "food": "…", "notes": "…", "programme": "…" },
  "programme": { "rows": [ "13.2, in time order" ], "hidden": [ "hidden rows, in time order" ], "untimed": [ "rows with no time" ] }
}
```

The ZZ TEST Mila party reads: 13:30 Setup ready · 14:00 Guests arrive · photo zone, free play ·
14:30 Drinks · 14:45 Kids' menu served · 15:00 Magician · Outside company · 15:30 Adults' menu
served · 15:45 ZZ TEST Bubble Show (on the POS bill) · 16:00 Cake moment: Own cake: Candles ·
17:00 Party ends.

### 13.2 A row

| Field | What it holds |
|---|---|
| `key` | A row the BEO makes: its key (below); a joined food row: its first row's key; an activity: `entertainment::<activity id>`; an older typed row: `row:<row id>`; a show on the POS bill with no activity: `show:<selection id>` |
| `keys` | Every key the row stands for: one, or each food and drink row joined at the minute. **Words, hide and a new time act on these keys**, one by one |
| `members` | Each of `keys` as its own row says it, in the same order: `[{ key, label, detail, words }]` ("Drinks", its own words). A window shows, edits and adds words **key by key from here**, never from the joined `words` (a joined row's `words` and `label` are made of these) |
| `time`, `minuteOfDay` | "HH:MM" on the park's clock, and its minute of the day; null in `untimed` |
| `origin` | `beo` (made from the BEO's fields), `activity`, `typed` (an older row typed by hand), `billed_show` |
| `kind` | `party`, `food`, `activity`, `other` (the order at an equal minute; "Party ends" always last) |
| `label` | The row's words: "Guests arrive", "Drinks", "Food and drinks: adults' menu, bar", "Magician" |
| `detail` | What the BEO says beside it: the cake ("Own cake: Candles"), a group served at its own time ("Dessert"); null on a joined row (its groups are in its label) |
| `words` | A row the BEO makes: the words a manager added (`beo_timeline_step_words`; a joined row: its rows' words joined " · "); an activity: its note |
| `person`, `people` | An activity's people in one line, and each as said ("ZZ Nok", "2 × Animator") |
| `outsideCompany` | D28: an activity run by an outside company |
| `billedShow` | D26 B: `{ id, name, billable }` of the show on the POS bill an activity is (its name, folded, is the selection's); its amount is the POS's (BUILD_PLAN 3.4, story H) |
| `timeFrom` | Where its time changes: `event` (Guests arrive, Party ends: the Event window), `food` (a Food & Drinks field, re-timed from the Programme window too, 13.3), `activity`, null (an older typed row, a setup task: not re-timed here) |
| `home` | Where a row with no time is shown instead (`timeline`, `setup`, `kitchen`, `bar`, `entertainment`) |
| `repeatOf` | D24: an older typed row that reads like a row the BEO makes at its minute: `{ key, label }` ("Looks like a repeat of 'Cake moment'"); else null |
| `ticks` | The stored rows the Day-of view ticks, `[{ key, rowId, isCompleted }]`, one per key (a joined row: several); none on Party ends and a show with no activity |
| `isCompleted` | Every tick done |
| `activity` | An activity as the window edits it: `{ id, name, time, note, outsideCompany, people }`, `people` as `GET …/entertainment-items` answers them (each `{ type, id, targetId, label, count, kept? }`) |

**Keys of the rows the BEO makes:** `setup_ready`, `guests_arrive`, `bar_service`, `kids_food`,
`adults_food`, `cake`, `party_end` (the list's only; never stored, never ticked: the end time
stores no step, SCRUM-1027), `kitchen_service::<n>` (an old service block), `setup_task::<n>` and
`setup_item::<n>` (no time of their own: in `untimed`, home `setup`). **A dish's or a drink's own
serving time** (SCRUM-1033) is keyed by the first group of its list named at that minute,
`kids_food::grp:<group, lower case, single spaces>`, else by the first dish served then that has
an id, `kids_food::line:<line id>` (and `adults_food::`, `bar_service::` alike), whatever the
list's order: a dish with no group moved or removed never takes a group's row with it. A minute
with no such key free (lines of before with neither a group nor an id; a group's second time
with nothing else served then) keeps `kids_food::<HH:MM>`. A group re-timed keeps its key, so
its words, its hidden state and its stored row's tick go with it.

**One row per moment:** rows of the menus and the bar (their own times and their dishes' own
times, and old service blocks) at one minute are one row: "Food and drinks: kids' menu, bar" when
the bar is one of them, else "Food: kids' menu (Dessert), adults' menu". The cake is its own
moment. The stored rows stay one per key (`ticks`). The list calls the bar's row "Drinks"; its
stored row keeps "Drinks Service", which today's Day-of view shows.

**Older typed rows:** shown (R23, D24 A) unless they say exactly what a row the BEO makes (or one
already shown) says at the same minute, as before (SCRUM-1027); a likely repeat is marked
`repeatOf`, never hidden. No new typed rows are made (D22). "As before" is the BEO's own words for
the row, as the timeline of before compared them ("Drinks Service"): the list's own words ("Drinks")
and "Party ends", a row the list adds, are not compared, so an older typed "Drinks" at the bar's
minute or "Party ends" at the end, shown and ticked on the Day-of view before, stays shown with its
tick, marked as a likely repeat (the D5 review; `tests/beo-programme-readers.check.ts`).

### 13.3 `PUT /api/events/:eventId/beo/programme`

The Programme window's one Save. Managers of the party's park group (`requireManager`, R10);
staff 403; another park group's or a deleted party 404. Every level strict; **a field left out
is not changed**.

```json
{
  "version": "<partVersions.programme>",
  "activities": [
    { "id": "<uuid minted on the device when the row appeared>", "name": "Magician", "time": "15:00",
      "note": "Photo after the show", "outsideCompany": true,
      "people": [ { "type": "employee", "id": "<employee id>" }, { "type": "role", "id": "<role id>", "count": 2 } ] },
    { "id": "<id of a stored activity>", "time": "15:10" },
    { "id": "<uuid>", "name": "Birthday song", "time": "16:00", "keepAsActivity": true }
  ],
  "removeActivities": [ "<activity id>" ],
  "words": [ { "key": "guests_arrive", "words": "photo zone, free play" }, { "key": "cake", "words": null } ],
  "removeRows": [ "<older typed row id>" ],
  "hide": [ "party_end" ],
  "show": [ "bar_service" ],
  "times": [ { "key": "bar_service", "time": "15:00" } ],
  "foodVersion": "<partVersions.food>"
}
```

| Field | Rule |
|---|---|
| `activities[]` | Added or changed **by id**. An id not stored is a new activity: it needs `name` and `time` ("activity 1: a new activity needs its time, for example 15:00."), and is stored under that id; an id stored is a change of the fields sent. The same id twice in one body is one activity (later fields win). An id of another party's activity: "an activity of this Save is not one of this party's." `name` 1 to 200 characters; `time` a clock time or empty; `note` up to 500 (SCRUM-1032's box); `outsideCompany` on or off; `people` SCRUM-1032's people list and rules (a person of another park group: "someone on this activity is not on the park's staff list."), written only when it differs from the stored people |
| `keepAsActivity` | On a new activity: let it through the same-moment guard ("Keep as its own activity") |
| `removeActivities[]` | Taken off the programme with their people; an id not stored changes nothing. Both changed and removed in one body: refused. A show on the POS bill stays on the bill (it is the POS's): its row comes back with no time |
| `words[]` | Words on a row the BEO makes, by one of its `keys` (`programmeWordKeys`: shown, hidden or with no time, Party ends included; never an activity, which keeps its note): up to 500 characters; null or empty clears. Another key: "\"setup_task::7\" is not a row the BEO makes on this party." |
| `removeRows[]` | Older typed rows removed (D24: a person removes a repeat). A row the BEO makes is hidden, not removed: refused |
| `hide[]`, `show[]` | By key (`programmeHideKeys`: rows the BEO makes and activities). Hiding a hidden row, or showing a shown one, changes nothing; a key both hidden and shown: refused. Showing a serving time's row also drops its key of before (13.5) |
| `times[]` | D23: a new time of a row the BEO makes is a new time of its field, written in Food & Drinks: `setup_ready` the setup's ready-by, `kids_food` / `adults_food` the menus' food times, `bar_service` the bar's time, `cake` the cake's time; a dish's own row (`kids_food::grp:…`, `…::line:…`) moves **every dish of its list served at that row's minute** (a group keeps its group). An empty time takes the row off the timeline (the field has no time). Guests arrive and Party ends: "\"Guests arrive\" takes its time from the party's start, which is changed in Event."; a setup task, an old service block: not re-timed here. A joined row is re-timed by sending each of its keys |
| `foodVersion` | Needed with `times` (they write Food & Drinks): the Food & Drinks version the window read |

**One transaction:** the BEO's write lock and the party's row lock; the versions read; the writes;
then, when the Save changed anything: refused `409 BEO_PART_CHANGED` (section 3, `part:
"programme"`, or `part: "food"` when its new times met a moved Food & Drinks) when the window's
version is not the part's now, then the same-moment guard and the one-activity-once check on the
new activities, then the `beo_programme_changed` record; any refusal writes nothing. After the
commit the timeline generator stores the rows the Day-of view ticks.

**A row sent twice is stored once.** A Save sent again (a double press, a retry after a lost
answer) carries the same ids: its activities, words and rows are stored already, it changes
nothing, and it is answered as saved (`changed: []`, the version now), with no second record,
although its version moved (by its own first send). Two windows that change something are still
refused against each other.

**The answer, 200:** `{ part: "programme", version, partVersions, changed, additionalBilling:
null, paidLinesKept: [], programme: {…13.1}, food? }`. `changed` lists the part's keys the Save
changed (`activities`, `stepWords`, `typedRows`, `hiddenRows`, then Food & Drinks' `kitchenPlan`,
`barPlan`, `setupPlan` when `times` moved them); `food` (Food & Drinks as stored, section 5's
answer shape) only when it moved.

**Refusals:**

| Status | When | Body |
|---|---|---|
| 400 | a body it does not take, a value it cannot hold, a rule above | `{ "error": "The Programme was not saved: activity 2: the activity's time is a time such as 14:00, or empty." }` (`it does not save "sourceKey".` for an unknown field) |
| 403 | not a manager | as `requireManager` answers |
| 404 | another park group's party, a deleted one | `{ "error": "Event not found" }` |
| 409 | the window's part moved | section 3's body: `{ "error": "Changed by ZZ TEST Host A at 15:40", "code": "BEO_PART_CHANGED", "part": "programme", … }` |
| 409 | D3, a new activity named like a row the BEO makes at its minute | `{ "error": "This is already \"Cake moment\" at 16:00.", "code": "BEO_PROGRAMME_SAME_MOMENT", "activityId": "<the new id>", "key": "cake", "rowKey": "cake", "label": "Cake moment", "time": "16:00", "words": "Birthday cake" }`. In a joined row, `key` is the row it names (`bar_service`) and `label` that row's own ("Drinks") |
| 409 | a new activity named like another activity at its minute (case, spacing and punctuation aside) | `{ "error": "Already in the plan: 15:00 Magician. Nothing was added.", "code": "BEO_PROGRAMME_ALREADY_IN_PLAN", "activityId": "<the new id>", "existingId": "<the stored one>", "time": "15:00" }` |

**The record** (section 9): `beo_programme_changed`, part `programme` (`parts: ["programme",
"food"]` when `times` moved Food & Drinks), the versions it left, `fields` as `changed`, and the
counts `activitiesAdded`, `activitiesChanged`, `activitiesRemoved`, `wordsSet`, `wordsCleared`,
`rowsRemoved`, `rowsHidden`, `rowsShown`, `timesMoved`; with `times`, `before` / `after` of the
Food & Drinks times that moved. Never a name, a note or a word. Logbook: `BEO "…": Programme saved
(activities, words on the timeline)`.

### 13.4 Hide and show one row (the Day-of view's too)

- `POST /api/events/:eventId/beo/timeline/hidden` with `{ "key": "cake" }`: hides one row by
  key (`programmeHideKeys`); refused 400 for a key the party's programme does not have. Already
  hidden: `{ hidden: false }`, nothing written. **The stored row and its tick are kept** (today's
  delete of a row removes it): shown again, the row comes back ticked as it was. Record:
  `beo_timeline_row_hidden` with `sourceKey`, its summary naming the key's own row (`"Drinks"
  hidden from the timeline`, also when it was shown joined with a menu).
- `DELETE /api/events/:eventId/beo/timeline/hidden/:key` (the key `encodeURIComponent`ed: it
  holds `::` and a group's spaces): shows it again, its key of before too (13.5). Not hidden:
  `{ shown: false }`. Record: `beo_timeline_row_shown` with `sourceKeys`. The generator runs.
- Both answer `{ key, hidden | shown, version, partVersions, programme }`; managers only, the
  party's own park group (as 13.3). No version is sent: one row is one change, and a Programme
  window open meanwhile is refused naming who hid it.

Hiding a row whose time is still used asks first, in the window (BUILD_PLAN 4.5: Remove the time,
which is `times` with an empty time / Hide from the timeline only, which is `hide` / Cancel).

### 13.5 Keys of before, for one release (risk "Re-keying the dish-time rows loses a Day-of tick")

Before this release a dish's own serving time was keyed by the time (`kids_food::13:00`). Every
reader still matches that key beside the stable one: today's timeline and the print
(`buildBeoTimeline`), the one list, the Day-of view's first tick (`POST
…/timeline/steps/:key/complete` with a key of before, from a page opened before the deploy, finds
its step and ticks it; a row stored under the key of before takes the stable key with the tick),
and hide and show. The generator (every Save of any part, AI approval, the POS's kitchen edit,
"Restore auto items", `…/timeline/generate`) moves both: a stored row under the key of before takes
the stable key with its tick, and a hidden key of before becomes the stable one (under the BEO's
write lock; that move changes the Programme version once, so a Programme window open on such a
party during another part's Save is refused "Changed elsewhere" once). Deploy outside party
hours (BUILD_PLAN 9). **Before the release that drops the alias**, the generator must run over
every upcoming party (finding in `s1096-beo-programme-review`, for story K).

### 13.6 What D4 and D5 read, and stop reading

**D4, the Programme part and its window** (client lane):

- Read the pane from `GET …/beo/programme` (`rows`; "2 moments hidden · Show again" from
  `hidden`; `untimed` under the list); the window opens with `partVersions.programme` and
  `partVersions.food` from the same answer (or `GET /beo`, read first).
- A new row gets `crypto.randomUUID()` the moment it appears and keeps it in the window's draft
  (R1's device draft), so Enter plus a click or a second Save sends the same id.
- Words on a row are shown and edited key by key from its `members` (a joined row: one box per
  member, each sent as `words: [{ key: <that member's key>, words }]`); the joined `words` are
  for reading only, and sending them back would copy one menu's words onto the other's row.
- Save sends 13.3's body. On `BEO_PROGRAMME_SAME_MOMENT`: show `error` with **Add these words to
  "<label>"** (the default: send again without that activity and with `words: [{ key, words:
  <the words of the member whose key is `key`, then ", ", then the name> }]`) and **Keep as its
  own activity** (send again with `keepAsActivity: true` on it). On `BEO_PROGRAMME_ALREADY_IN_PLAN`: show `error` and drop
  the new row. On `BEO_PART_CHANGED`: section 3.
- A new time on a row with `timeFrom: "food"` goes in `times` (each of a joined row's `keys`),
  with `foodVersion`; `timeFrom: "event"` rows send the user to the Event window; an older typed
  row marked `repeatOf` offers **Keep both** (nothing) and **Remove this one** (`removeRows`).
- Billed shows (`billedShow`) are read-only "On the POS bill" rows, the amount from the POS
  (story H's line sources). An activity added by hand is never charged (D26 B).
- Stops calling, from the new record: `POST`/`PUT`/`DELETE …/beo/entertainment-items[/:id]`,
  `PUT …/entertainment-items/:id/people`, `POST`/`PATCH`/`PUT`/`DELETE …/beo/timeline[/:id]` and
  `DELETE …/beo/timeline-suppressions`. They stay for the side-sheet editor and today's Day-of
  view until K4.

**D5, the Day-of view, the print and the calendar preview:** read `programme.rows` (and
`untimed` where `buildBeoTimeline`'s were shown) in place of `buildBeoTimeline` and `GET
…/beo/timeline/built`; print a row with `programmeRowLine` ("Guests arrive · photo zone, free
play", "Magician · Outside company · ZZ Nok"); a row's tick ticks each of its `ticks` **that is
not done yet** (a `rowId`: `POST …/beo/timeline/:rowId/complete`; none yet: `POST
…/beo/timeline/steps/:key/complete`), and its untick sends only the ones done: `…/:rowId/complete`
**toggles** the stored row, so sending it for every tick of a joined row half done would untick
the done one. Party ends has no tick. Then stop reading `core_events.activities` (the Activities
box) and the POS Name (D36), whose boxes go with D4.

**The one thing the client lane must add for this part to be used:** the Programme part (D4)
reading `GET /api/events/:eventId/beo/programme` and saving through `PUT …/beo/programme`;
nothing on the new record page is needed by the server part, and nothing of it shows until then.

### 13.7 Decisions taken while building (where the plan left room)

1. **Party ends is shown, never stored or ticked:** the generator's steps are unchanged, as the
   SCRUM-1027 pin "the end time stores no step" asks; the Day-of view shows it without a tick.
2. **A dish's serving row is keyed by the first group named at its minute, else the first dish
   with an id served then**: today's one row per minute stays one row (nothing a user sees
   changes), and a group or dish re-timed keeps its key. Two groups at one minute stay one row
   keyed by the first. A group goes before a dish with no group whatever the list's order (from
   the lane's review): keyed by the first dish of the list, a dish with no group listed before a
   group took the group's row, and moving that dish carried the group's tick and words to the
   dish's new minute.
3. **The join takes the menus and the bar** (and old service blocks); the cake stays its own
   moment. The list says "Drinks" for the bar, as the approved list does; the stored row keeps
   "Drinks Service" for today's Day-of view.
4. **The move of stored keys is done by the generator and read through an alias for one
   release**, not by a one-off at deploy: nothing waits on a job, and no tick can be lost between
   a deploy and a job. The sweep before the alias goes is story K's (finding).
5. **Hide keeps the stored row and its tick**; show brings them back.
6. **A Save sent again that is stored already is answered as saved**, not refused naming its own
   author: the device ids make it a no-op, and nothing is written.
7. **One activity once:** the board's "Already in the plan" is refused by the server too.
8. **A new time of a row the BEO makes goes through the programme's own Save** (`times`, with the
   Food & Drinks version, recorded for both parts), so the Programme window keeps its one Save
   (R1) while D23's "re-timing changes the field it comes from" holds. The plan's route list
   did not name it; Food & Drinks' own rules are not touched (only times are written).
9. **The guard asks of a new activity only**, as the plan says; an activity re-timed onto a
   moment is not asked.
10. **A row the BEO makes holds words, not a person:** the approved board draws "Who runs it" on
    Guests arrive, but M3 holds words only; the row's role stays the party host's (today's
    `assignedToType`). D4 shows words on those rows.
11. **A show on the POS bill marks the activity of its name** (AI approval writes both); one with
    no activity is an untimed read-only row; removing that activity leaves the charge (the POS's).
12. **The list is read by anyone who may see the party**, as `GET …/timeline/built` is (the Day-of
    view and the read-only Party Details page read it); every write is a manager's.

---

## 14. The record page: what story C mounts on (story B, SCRUM-1094)

Story B builds the record (direction C) read-only: nothing is edited on it. Story C mounts one
edit window per part on it. Paths are relative to `apps/oto-app/client/src/components/beo/record/`
unless they start with `apps/` or `client/`.

### 14.1 Where the record is, and the switch that shows it

| What | Where |
|---|---|
| The switch, per park, off by default | settings key `beo_record_view` of the park group: `{"parks":["<branch id>", …]}` (`apps/oto-app/shared/beoRecordView.ts`). Read: `GET /api/beo/record-view` (any signed-in person, their park group's parks only). Switched: `PUT /api/beo/record-view` `{ branchId, on }`, administrators only (global admin, operator admin, admin), a park of their own park group (`apps/oto-app/server/beo-record-view-routes.ts`). The row is read and changed only through the storage helper's own-row methods, `storage.getOwnSettingValue(key, park group)` and `storage.changeOwnSetting(key, park group, change)` (one change at a time per park group and key), so the settings table is still touched by the storage helper alone (the park group review, S2-17b round 4a). On screen: Event Settings, tab **BEO record** (`RecordViewSettings.tsx`) |
| The client's read of it | `useBeoRecordView()` (`client/src/lib/beo-record-view.ts`, query key `["/api/beo/record-view"]`) |
| Who opens it | the Events page (`client/src/pages/studio/events.tsx`, both `/events` and `/studio/events/…`): `openBeoEditor(event)` opens the record when the party's park is on, else today's side sheet; Edit Event's **Edit BEO** and the calendar preview (**Open BEO**) the same; a link `?beo=<id>` on arrival, Back and Forward (`arriveAtBeo`). The read-only Party Details page (`client/src/pages/core/event-detail.tsx`) shows **Edit BEO** to the manager roles where the park is on, a link to `/studio/events/kanban?beo=<id>` |
| The address and history | `useRecordRoute.ts` (`useBeoRecordRoute`): `?beo=<id>` stays while open; opening from the page adds one history entry, closing takes it back; a record found in the address is closed in place; Back with unsaved changes puts the address back and asks |
| The frame | `BeoRecord.tsx`: Radix dialog, 16 px in from each edge over the calendar; `RecordHeader.tsx` (title, when, status line, Print, More, ×), `SummaryBar.tsx` (the five key facts), `PartList.tsx` (parts and markers), `panes/index.tsx` (the chosen part), `LeaveQuestion.tsx` |
| What it says | `recordModel.ts`, pure: `headerOf`, `summaryOf`, `attentionOf`, `markersOf`, `firstPartOf` (checked by `apps/oto-app/tests/beo-record-view.check.ts`) |
| The reads | `useRecordReads.ts` (`useRecordReads(eventId)`): the BEO, the POS's money, the deposit request, the activities, the statuses and the clock, for the record and the Party Details page alike; `BeoReadError` (a 403 reads as 404) |
| The widths (B6) | `useRecordLayout.ts` (`useRecordLayout()`): `"wide"` (1280 and up, C-Overview), `"tablet"` (to 1279, C-Tablet), `"upright"` (to 1023, C-TabletUpright), `"phone"` (to 639, C-Phone), the style sheet's own breakpoints; `"wide"` where the window cannot be measured |
| The phone (B6, D3) | `PhoneRecord.tsx`: its own overview (×, name, More; when and line 2 without the kind of party; four key facts two a row; the allergy as a line in place of the Allergy cell; the phone rule in one sentence; the parts as a list) and one page per part (‹ back, dot, title, the part's pane). `BeoRecord.tsx` draws it in place of the header, the summary bar and the list when `layout === "phone"` |
| The Party Details page (B7) | `BeoRecordReadOnly.tsx`: Event, Food & Drinks, Programme, Notes and Money read-only (`DETAILS_PARTS`), from `useRecordReads`, drawn narrow at any width (`.br-details.br-compact`); mounted by `client/src/pages/core/event-detail.tsx` as the accordion item **BEO** where the party's park has the switch on (`showBeoRecordParts`) |
| The look | `recordStyles.ts`: the tokens (`--br-*`) and the classes (`br-pb` primary, `br-tb` text, `br-qb` quiet, `br-ib` icon, `br-ob` outline buttons; `br-in`, `br-tm`, `br-ct`, `br-ta` controls; `br-rr`/`br-rl` read rows, `br-dr`/`br-dn`/`br-dc` dish rows; `br-allergy`, `br-allergy-none`; `br-h2`, `br-h3`, `br-lb`, `br-mu`), fonts `BEO Prompt` 600, `BEO Inter`, `BEO Noto Sans Thai` served from `client/public/beo-record/fonts/`. Popovers rendered outside the record use `beo-rec-pop` and `br-mi` |

### 14.2 The context a window reads (`RecordContext.tsx`, `useRecord()`)

| Field | What it is |
|---|---|
| `eventId`, `beo` | the party, and `GET /api/events/:eventId/beo` as answered (story A's shape: `partVersions`, `allergy`, `beoStepsDoneAt`) |
| `reads` | everything `recordModel` takes: `beo`, `till` (the POS's billing reading), `deposit` (the deposit request), `statuses`, `activities`, `now` |
| `attention` | each reason a part needs attention, `{ part, key, words }`; a pane puts the attention dot after the field whose `key` it names (`eventDate`, `startTime`, `childName`, `kidTurningAge`, `room`, `numChildren`, `bookingName`, `partyHost`, `allergy`, `adultsMode`, `choice:<group>`, `setupResponsible`, `activity:<id>`) |
| `canEdit` | the manager roles `requireManager` lets write |
| `layout` | `"wide"`, `"tablet"`, `"upright"` or `"phone"` (14.8). A window reads it to draw itself as its board does; on a phone only the allergy and the notes windows open (D3) |
| `mode` | `"record"` over the Events calendar; `"details"` on the Party Details page, where no window mounts: `PartHeading` draws no Edit, Money no action, and Family links is not shown |
| `edit(part)` | **the one place story C changes.** Every part's outline **Edit** (`PartHeading.tsx`) calls it. It opens the part's window when `windows/index.tsx` names one for the width (`windowOpensOn`, section 16: Event, Food & Drinks and Notes; on a phone Food & Drinks' two sheets and the notes' sheet), and today's side-sheet editor over the record (R9) for a part with no window yet (the Programme until D4), never on a phone (D3: a phone opens nothing else); More keeps "Edit in the older BEO form" until K4 |
| `ask(question)` | SCRUM-1095 (C4): a question over the record and over any open window (`RecordQuestionDialog.tsx`, the leave question's look): `{ title, words, answers: [{ id, label, primary? }] }`, resolving the answer's id, or null when closed |
| `beforeOutside(action)` | SCRUM-1095 (C4): what leaves the saved BEO goes through it. `{ kind: "print" }` (the Staff BEO, the kitchen sheet, the PDF) or `{ kind: "send", what: "The menu link" }` (the menu link, a payment link, a reset of the family's choices). With nothing unsaved it resolves true at once; with a window's draft held it asks "Save first?" (section 16.10) and resolves true once each draft saved, or for "Print the saved version" |
| `setDraft(part, draft \| null)` | a window reports its unsaved draft as `{ save: () => Promise<boolean> }` while it has changes and `null` once saved or cancelled. The part list then reads "Changed", the status line "Unsaved changes", and ×, Esc and Back ask the leave question; "Save and close" calls each `save()` in turn and closes only when all answer true |
| `goTo(part)`, `toast(words)` | show another part; a short line at the foot ("Saved. The POS uses this plan now.") |
| `refresh()` | reads the BEO, its money, the deposit request and the activities again (one invalidation of the prefix `["/api/events", eventId, "beo"]`) and the Events list |

### 14.3 Query keys the record reads with

| Read | Key | Notes |
|---|---|---|
| The BEO | `["/api/events", eventId, "beo"]` (`beoRecordReadKey`) | the side-sheet editor's own key, so its Saves refresh the record; read afresh on opening and when the window comes back, **except while today's side-sheet editor is open over the record** (`useRecordReads(eventId, { live: false })`, 14.10): that editor fills its whole form again from every new read under this key, so a read taken under it wiped what was typed. The record reads it afresh when the sheet closes |
| The POS's money | `["/api/events", eventId, "beo", "till-billing"]` (`tillBillingKey`) | live, once a minute, as every BEO screen |
| The deposit request | `["/api/events", eventId, "beo", "deposit-request"]` (`depositRequestKey`) | the same |
| The activities | `["/api/events", eventId, "beo", "entertainment-items"]` (`beoActivitiesKey`) | the editor's key |
| The park's statuses | `["/api/admin/event-statuses"]` | the Events page's key |

**After a window's Save:** the part route answers the part as stored with its new `version` and
every `partVersions` (sections 2, 4 to 6). The window then calls `refresh()` (or writes the
answer into the BEO's query with `queryClient.setQueryData(beoRecordReadKey(id), …)`, merging
the part's fields and `partVersions`), `setDraft(part, null)` and `toast("Saved. …")`. A 409
`BEO_PART_CHANGED` keeps the draft and shows `error` as it is.

**A window seeds its draft once, when it opens** (its fields and the part's version from the read
of that moment), and never again from a later read while it is open: the record reads the BEO
afresh whenever the window comes back, and a draft re-seeded from that read loses what was typed
(the fault the review found in today's editor over the record, 14.10). A newer read while a window
is open is the 409's business at Save, not the draft's.

### 14.4 What later stories add to the record

| Story | Adds |
|---|---|
| B4, B5 | **Built** (section 14.6): each part's read-only pane in `panes/`, named in `RECORD_PANES` |
| B6, B7 (the rest of story B) | **Built** (section 14.8): the tablet sizes, the phone's own overview and part pages (D3), the read-only Party Details aligned |
| C | **Built** (section 16): `windows/*` and `useWindowDraft.ts`; `edit(part)` opens the Event, Food & Drinks and Notes windows (the Programme's is D4's, on the same frame, 16.14); Print, the kitchen sheet, the PDF, the menu link and a payment link ask "Save first?" while a draft is open (16.10); More gains Rename, Change park, Archive… (16.11) |
| D | the Programme pane's list from the one builder: D4 swaps `programmeReadOf` (`programmeRead.ts`) and nothing else |
| H | **Built** (section 24): H5 takes the managers' typed deposit out of the Money part (`TypedDeposit` in `panes/MoneyPane.tsx`) and puts the board's words back, naming the POS's button: "Take it at the POS with “Take a deposit”…" |
| F | More gains "Print the kitchen sheet (large type)" |
| G | More gains "Fill from the chat (AI Fill)" and "Open the chat"; an inbox link (`fill=inbox`) runs AI Fill in the record instead of in today's editor over it |
| I | Steps for a party whose `beoStepsDoneAt` is empty |

### 14.5 Decisions taken while building story B (B1, B2, B3, B7 and the look)

1. **The switch is one settings row per park group naming its parks**, no migration; no row,
   an empty list or an unreadable value is off everywhere, and a park of another park group in
   the list is never answered.
2. **Administrators switch it**, not managers: it changes what every member of staff at the
   park sees, and R9 keeps the side sheet until the owner's word. Managers see where it is on.
3. **With the switch off everywhere the Events page does exactly what it did**, Back and Forward
   included; the one difference is that a `?beo=` link waits for the switch's read before it
   acts.
4. **A link with `fill=inbox` opens the record with today's editor over it**, which runs AI Fill
   as before (the record cannot fill until story G). `fill` is taken off the address at once.
5. **A party that cannot be read** (another park, deleted, another park group) shows "This party
   is not available to you" with Back when any park has the switch on; with it off everywhere,
   today's "Event not found".
6. **"Booked from the inbox, 22 Nov"** for a party with an inbox conversation (the channel is the
   platform's, not read here), else "Added 22 Nov". "Saved 15:42" is the newest save of the
   party, its plans, its billing and its host, on the park's clock. The boards' "AI checked"
   is left out: nothing stores AI values waiting to be checked until story J.
7. **The money cells are the POS's figures**: Deposit `tillFiguresOf().depositSatang`, with the
   day of the one deposit and "payment link" when a request was paid, else "recorded in the
   BEO"; Still to pay the quote's balance, or the sale's outstanding plus open additional bills
   ("Paid" at nothing left), read through `partyBillStateOf` as every BEO screen reads it, so
   never below ฿0 (14.10). No figure: "POS not reachable", "No quote from the POS", "Not
   settled at the POS" or "Reading the POS…", never ฿0.
8. **Markers built:** Event's required values (date, start, child and age for a birthday, room,
   guests, booking name, party host); Food & Drinks' allergy not asked, adults' food not chosen
   (`adultsModeOf`, only a party whose `beoStepsDoneAt` is empty), a set-menu choice group with
   no choice, who sets up not set (R8); Programme's activity with no time. **Not built: "portions
   that do not match the kids"**: the park's set menus give one portion per choice group (the
   Floresta set: five groups for twelve kids), so the comparison would mark every party; it
   waits for the portions per option of D14 (story F4, Q18). "2 to check" (AI) comes with story J.
9. **More in story B:** "Edit in the older BEO form" (managers), "Download PDF", "Day-of view".
   Items that would edit or are not built yet are left out rather than shown dead.
10. **The fonts are declared as `BEO Inter`, `BEO Prompt` and `BEO Noto Sans Thai`**, so a screen
    elsewhere that names "Inter" (the hiring post templates) keeps the font it had.
11. **The look is a style string the record renders**, not an imported CSS file: the app's
    screen checks bundle with esbuild without an output folder, where a CSS import fails.

### 14.6 The read-only parts (B4, B5): where story C's windows and story D's list go

Every pane is its own file in `panes/`, named in `RECORD_PANES`; it reads `useRecord()`, starts
with its `PartHeading` (whose outline **Edit** calls `edit(part)`) and draws only what a pure
function answers, so the checks hold the words without a browser.

| Part | Pane | What it draws, from | Attention keys it places |
|---|---|---|---|
| Event | `panes/EventPane.tsx` | `eventPaneOf(beo, attention)` (`paneModel.ts`): two groups of label rows; "From older boxes": the POS name | `childName`/`kidTurningAge` (Birthday child), `eventDate`/`startTime` (When), `room` (Where), `numChildren` (Guests), `partyHost`, `bookingName` (Family contact) |
| Food & Drinks | `panes/FoodPane.tsx` | `foodPaneOf(beo, attention, now)`: the slips line, the allergy line (`allergyLineOf(beo.allergy)`), two columns (`.br-cols`/`.br-col`, stacking under about 860 px of pane) | `allergy` (on the grey line), `choice:<group>` (a red row per open choice), `adultsMode` (beside "Adults' food"), `setupResponsible` (Who sets up) |
| Programme | `panes/ProgrammePane.tsx` | `programmeReadOf({ beo, timeline, activities, till })` (`programmeRead.ts`): today's built timeline (`GET …/beo/timeline/built`) joined with the activities | `activity:<id>` (the time cell of an activity with no time) |
| Notes | `panes/NotesPane.tsx` | `notesPaneOf(beo)`: the three boxes with who reads each; "From older boxes": POS notes, the cake notes column | none |
| Money | `panes/MoneyPane.tsx` | `moneyPaneOf(beo, till, deposit, now)`: the two rows (the summary cells' figures), the POS's breakdown folded in place, additional bills, the payment link, the typed deposit (until H), the older invoice rows "not the bill" | none (a read-only part) |
| Family links | `panes/FamilyPane.tsx` | `menuChoicesWordsOf`, `rsvpWordsOf`; the same reads and writes as `beo-parent-experience-module.tsx` | none |

Shared pieces: `panes/parts.tsx` (`AttentionDot`, `ReadRows`, `GroupTitle`, `DishRows`,
`AllergyLineView`, `Rule`, `OlderBoxes`); the look is `recordStyles.ts` ("The read-only parts").
A window of story C draws its fields in the read pane's places, from the same `paneModel`
readers for its starting values where it can.

**Reads added by the parts** (all live, all refreshed by `refresh()` unless marked):

| Read | Key |
|---|---|
| The built timeline | `["/api/events", eventId, "beo", "timeline", "built"]` (`builtTimelineKey`): under the BEO prefix, so a Save's `refresh()` reads it again |
| The parent portal and RSVP links, the RSVP replies | `["/api/events", eventId, "parent-portal-token" \| "guest-invite-token" \| "rsvp-summary"]`: **outside** the BEO prefix, as today's Parent Experience keeps them; a window never changes them |

**For story D (D4):** swap `programmeReadOf` for the one list's reader with the same answer
(`ProgrammeRead`: rows of time, name, words, who, made, source, mark, attention key; a summary; the
hidden count; the older Activities box). Its `madeRowSourceOf` already names the "Party ends" row
(`party_end`). The pane needs no change.

**For story H (H5):** the managers' typed deposit (`TypedDeposit`, R4) is the one money write on
the record; it goes the day the POS takes a party's deposit, and the Money part's words become the
board's, naming the POS's button ("Take it at the POS with “Take a deposit”…"). `typedDepositProblem` goes with it. **Built**
(section 24).

### 14.7 Decisions taken while building B4 and B5

1. **The Programme part reads today's programme**, the built timeline and the activities, through one
   reader (`programmeRead.ts`) that story D swaps. Its labels are today's ("Drinks Service"); a row
   with no time is shown here only when the programme is its home (an activity, a typed row on a
   party with no start): a dish, the bar, the cake or a setup task with no time stays in Food &
   Drinks, where its time is set.
2. **A billed show (D26 B)** is an activity whose name is one of the party's billable
   `beo_entertainment_selections` (AI approval writes both under one name); it reads "On the POS bill"
   with the amount of the POS's own `entertainment` line of that name, and with no amount when the POS
   names none. An outside company's activity is never on the POS bill. A billed show with no activity
   (written before shows became activities) is a row of its own with no time.
3. **Money rows are the cells' figures**: the deposit row's amount is the cell's ("฿3,000" / "฿3,000
   paid"), Still to pay the same value; the breakdown's last row is "Still to pay on the main bill" when
   the party has additional bills, which follow it. The till's shared words read "POS" on the record.
4. **The typed deposit (R4) uses the Billing section's own write** (`PUT …/beo/billing`, the path the
   server's words already name for correcting a paid deposit), with `expectedDeposit` from the
   record's read (SCRUM-840: a deposit that moved is kept and said). It is typed as the party's one
   deposit in total. **It is never lowered below what was paid by payment link, nor lowered while
   that cannot be read** (the rule the BEO's Save keeps, `depositSaveGuard.ts` rules 2 and 3; the
   Billing section's own field never asked). Raising it or changing its day always goes through.
   Managers only (`canEdit`: the same roles as `BEO_DEPOSIT_ROLES`).
5. **Until story H the Money part does not say "Take it at the POS"**: the POS cannot take a party's
   deposit yet (settling refuses a party paid on its tab), so the words say a manager records a cash
   or transfer deposit here, as the plan's R4 keeps it.
6. **"Ask for another payment by link" (D33)** is today's deposit request (`POST …/deposit-request`,
   one open request per party, each press its own id kept for a retry after a lost answer); "Ask for
   the deposit by link" while no deposit is paid. Resend and Cancel are today's routes.
7. **The allergy line names where else it was read from** ("Also read from the Day-of view's Dietary
   Notes and Requests and notes for the team") until story K moves those places into the box, so
   staff can find the words the box alone does not hold. Its text is only `beo.allergy`'s.
8. **The kids' list hides a set-menu slot label** (a note that is "(Pizza 1)") and reads the same
   dish chosen in two slots once, counted together ("Margherita × 2"); extras are never merged. The
   always-included items are those whose group is the set menu's `always_included` item. A line
   outside the set menu or the package reads "extra" in the kids' list and the bar, **never in the
   adults' own menu** (the boards' `kind !== "adults"`: that list is the adults' preorder, D6; 14.10).
9. **"Adults' preorder · 3 dishes, 7 portions · priced at the POS"** carries no figure: the POS's total
   for it needs the billing answer's line sources (story H4, plan E4). Done in story E: the POS's
   figure when it gives one (22.5).
10. **"No adults' food"** reads "No food for the adults." only: the POS reads the mode from story E on,
    so "the POS and the print say so" (the board's words) would not be true yet. Done in story E (22.6, 7).
11. **An extra with neither a price nor a POS code** reads "No price yet · not charged" (R24, the
    editor's mark, `beoExtraChargeOf`), with no attention dot: it is not among the marks of BUILD_PLAN 4.2.
12. **A bar with drinks shows on a party with no food**, so no drink is hidden.
13. **Family links make a link on first use**, as today's "Generate Link" does, and "Copy the WhatsApp
    message" makes the RSVP link once and logs the message, as today. "Send the menu link" is for
    managers, with the party's chat.
14. **Who sets up is read from the editor's own field** (`setupTasks.responsible` or its id), or an
    older plan's columns ("Named in the older setup plan"); the marker reads the same
    (`setupResponsibleSetOf`), so a Save of the editor's "Who" clears the mark.

### 14.8 The tablets, the phone and the Party Details page (B6, B7): where story C's windows go there

The record is drawn as the board for its width (`useRecordLayout()`, `layout` in the context):

| Layout | Board | What changes |
|---|---|---|
| `wide` (1280 and up) | C-Overview | as built in 14.1 to 14.7 |
| `tablet` (1024 to 1279) | C-Tablet | the record fills the screen; key facts in columns `1.25fr 1fr 1.15fr .8fr .8fr`, the Allergy cell's words in red with no fill; the list's items tighter; Food & Drinks with the **kitchen notes first**; the Programme as **Time · Moment · Who · Note** (the row's source or money mark in Note) |
| `upright` (640 to 1023) | C-TabletUpright | the parts a strip of tabs under the key facts, each marker right after its label (the strip scrolls sideways when the markers do not fit); each key fact on **two short lines** (`SummaryCell.upright`: "Sat 12 Dec" / "14:00–17:00 · 3 h", "12 kids" / "10 adults", "23 Nov · link", "POS at 15:42", the same POS figures); one column; kitchen notes first; the Programme's Note column |
| `phone` (to 639) | C-Phone | `PhoneRecord.tsx`: the overview page and one page per part (14.1). The part's pane is the same file, in one column; `PartHeading` draws nothing (the page's header holds the title) |

**On a phone (D3)** only the allergy and the notes have a way in, and every way in is the
record's one `edit(part)`:

| Where | Calls |
|---|---|
| the overview's allergy line, its pencil ("Edit the allergy", "Add the allergy" with none) | `edit("food")` |
| Food & Drinks: the allergy line's pencil and the kitchen notes' pencil | `edit("food")` |
| Notes: the page header's **Edit** and **Edit the notes** at its foot | `edit("notes")` |

Event, Food & Drinks' menus, the Programme and Money say "… is changed on a tablet or computer"
(the board's words); the typed deposit (R4) is not offered on a phone ("A deposit paid in cash or
by bank transfer is recorded on a tablet or computer."); the payment link stays (asking for a
payment is not changing the bill, C-Phone). A phone's More holds the Day-of view and the PDF only.

**For story C:** on a phone, `edit("food")` opens the **allergy window** (the phone's sheet sends
`{ version, allergies }` only, section 5) and the kitchen notes' pencil may open a kitchen-notes
sheet of its own, never the whole Food & Drinks window; `edit("notes")` opens the Notes window as a
sheet. `layout` tells `edit` which. In story B `edit(part)` opens today's side-sheet editor over the
record at every width (R9), so a manager on a phone reaches what today's editor offers until then.
**Built by story C** (16.7, 16.9): the allergy's and the kitchen notes' sheets and the notes' sheet; on
a phone `edit` of any other part opens nothing (never today's whole form), so the note of 14.10 ("the
allergy and notes pencils open today's whole editor") no longer stands.

**The Party Details page (`mode: "details"`)** mounts no window: no Edit, no money action, no family
link. A Save in a window of the record refreshes it through the same query keys (14.3).

### 14.9 Decisions taken while building B6 and B7

1. **The layout is read in the page as well as in the style sheet** (`useRecordLayout`, the same
   breakpoints): a phone is a different page, not the tablet frame narrowed, and the short key facts
   and the Programme's columns are words, not only widths. With no `matchMedia` (a check) it is
   `wide`, so every earlier check reads the record as before.
2. **Kitchen notes come first on a tablet and a phone** (C-Tablet, C-TabletUpright, C-Phone draw
   them above the kids' menu); wide keeps them after the kids' menu (C-Overview, BUILD_PLAN 4.3).
3. **A tablet's Programme has a Note column** (both tablet boards); the note is the row's money
   mark or where a made row comes from, in the reader's words (story D's reader may change them).
4. **The upright tablet's short lines are the model's** (`summaryOf` gives `upright` and, for When,
   `phone`), so the figures never differ from the wide cells: the Still to pay figure is the same,
   only "From the POS at" shortens to "POS at". A money cell with no POS figure has no short form.
5. **A phone's line 2 leaves out the kind of party** ("Confirmed · Booked from the inbox, 22 Nov ·
   Saved 15:42"), as C-Phone draws it; `headerOf` gives `kind` for that.
6. **The phone's overview opens on the overview**, not on the first part with a mark (C-Phone):
   the parts' markers are on the list. A key fact opens its part's page.
7. **No older form from a phone's More** (D3: the older form changes menus and money). The pencils
   and Edit still open it in story B through `edit(part)` (R9), until story C's phone windows.
8. **The money rows on a phone keep the amount beside the words** (label above), as C-Phone draws
   them; the narrow rules are written once for a phone and for the Party Details page.
9. **The read-only Party Details is the record's own parts** (`BeoRecordReadOnly`), not the older
   `beo-view-only.tsx`: that component is rendered by no page (its import in `event-detail.tsx` is
   unused), so the record's panes are mounted where the Party Details page is,
   `client/src/pages/core/event-detail.tsx`, as an accordion item **BEO** under the Day-of view,
   closed until opened, only where the park has the switch on (off: the page is as before).
   `beo-view-only.tsx` goes with the older components (K4).
10. **Party Details shows Event, Food & Drinks, Programme, Notes and Money** to everyone who opens
    the page (the reads are `requireAuth`, as the Day-of view's); Family links is left out (it makes
    links and logs a message); the Money part shows the POS's figures and the link's state only.
11. **The switch's row goes through the storage helper.** The park group review (S2-17b round 4a)
    holds that only `server/storage.ts` (with the dev-only production copy and Data Admin) touches
    the settings table; the switch read and wrote its row in its own route file. It now calls two
    own-row methods of the storage helper, `getOwnSettingValue` (never the default park group's row
    in its place, as `getSetting` would read) and `changeOwnSetting` (the transaction lock per park
    group and key, so two switches at once are both kept), with the same answers as before.

### 14.10 The independent review of story B (one pass)

2 December 2026. The whole lane read against BUILD_PLAN 4.1 to 4.3, 4.6, 4.8, 4.9, row B and the
C boards, in the order: the switch off; money; the allergy; older, empty and other parks' parties;
the boards at 1440, 1180, 820 and 390; this hand-over; secrets and names. Three findings, each
held by a check that failed first, then fixed:

1. **HIGH: today's editor over the record lost what was typed.** The record read the BEO afresh
   when the window came back; today's side-sheet editor (Edit, More's "Edit in the older BEO
   form", the inbox's AI Fill) reads the same key and fills its whole form again from every new
   read, so a manager who left the window and came back lost every unsaved change once the party
   had changed elsewhere. The record's read is now held still while that sheet is open
   (`useRecordReads(eventId, { live: false })`) and read afresh when it closes
   (`closeOlderForm`); the editor's own Save still reads it again. Story C's windows seed their
   draft once (14.3). Check: `tests/beo-record-ui.check.ts`, "today's editor over the record keeps
   what is typed".
2. **MEDIUM: Still to pay could read below nothing.** A deposit larger than the POS's bill gave
   the quote a balance below zero and the cell, the Money row and the breakdown showed "-฿2,975",
   where the POS's party page shows Outstanding ฿0 and every other BEO screen reads
   `partyBillStateOf`. All three now read it that way (14.5 point 7). Check:
   `tests/beo-record-panes.check.ts`, "a quote whose deposit is more than the bill".
3. **LOW: "extra" on every adults' dish.** The boards mark "extra" in the kids' list and the bar,
   never in the adults' own menu; the record marked each adults' dish (14.7 point 8). Check: the
   same file, the adults' own menu.

Read and holding, nothing changed: with the switch off everywhere the Events page, Edit Event, the
calendar preview, the inbox's `?beo=` link (after the switch's read, 14.5 point 3), Back and Forward
and Party Details behave as before, and every style sits under `.beo-rec`; the summary cells and the
Money rows are `tillFiguresOf` and `partyBillStateOf`, the POS party page's own figures; the allergy
is read only from the read's `allergy` (shared/beoAllergy.ts) and nothing reads as "all clear"; a
party of another park answers 404 and opens "This party is not available to you"; the managers'
typed deposit is one action (R4); the 1440 and 390 pictures match C-Overview and C-Phone apart from
the decisions above; no secret, phone number or real name is in a test, a fixture or a document
(the contact line is the plan's invented `+66 00 000 0000`).

Noted for the owner, not changed:

- **On a phone in story B the allergy and notes pencils open today's whole editor** (R9: the side
  sheet stays reachable from the record), so a manager on a phone can still change menus and money
  there although the overview says they are changed on a tablet or computer. Story C's phone
  windows (14.8) end it.
- **Event Settings shows the "BEO record" tab with the switch off everywhere**: it is the switch's
  own place; nothing else of the record shows.
- **Party Details shows the Money part's POS figures to everyone who opens the page**, as its Day-of
  view's POS section already does (no read was widened: the routes were `requireAuth` before).
- **"Saved 18:59" at 11:59** in a local run is most likely the embedded Postgres writing `now()`
  on the laptop's Bangkok clock into a column without a time zone (the app's own writes store UTC);
  not verified here. The staging proof confirms the "Saved" time.

## 15. The kitchen's lines and the two papers (story F; SCRUM-1098)

2 December 2026. F1 (the shared kitchen builder), F4 (Settings: kitchen names and portions), F2
(the Staff BEO rebuilt) and F3 (the Kitchen sheet). The plan is `BUILD_PLAN.md` 2.7, 5.1, 5.2,
5.3, M6 and R6 (D6, D8, D13, D14 C, D16 to D22); the approved looks are
`boards/Print-Staff.dc.html` and `boards/Print-KitchenSheet.dc.html`. Where this section is more
specific it records a decision taken while building (15.5, 15.8).

| What | Where |
|---|---|
| The builder (pure: reads, never writes) | `server/lib/beoKitchenLines.ts` (`beoKitchenBlockOf`, and the words `kitchenCountWords` "× 2", `kitchenNoteWords` "3 of them: no chilli", `kitchenTimeWords` "At 16:00 · Dessert", `kitchenMenuHeading`) |
| A set menu's kitchen names and portions, for the print and Settings | `shared/setMenuKitchenNames.ts` (`setMenuKitchenNamesOf`, `kitchenNameOf`, `portionsOf`, `optionOfItem`, `kitchenNamesMissingWords`, `KITCHEN_NAMES_MISSING`) |
| Their keys on a set menu's items, checked by the server | `server/db/coreSchema.ts` (`SetMenuTemplateItem`, `setMenuTemplateItemsSchema`) |
| Settings > Set menu templates | `client/src/components/beo/set-menu-templates-settings.tsx`, under Event settings (`client/src/pages/studio/event-settings.tsx`) |
| The Staff BEO, printed from the builder and the one list | `server/pdf.ts` (`beoPdfHtml`, `beoPdfProgrammeLinesOf`, `beoPdfFooterTemplate`, `BEO_PRINT_TINTS`); the route `GET /api/events/:eventId/beo/pdf` (15.6) |
| The Kitchen sheet | `server/pdf.ts` (`beoKitchenSheetHtml`, `beoKitchenSheetFooterTemplate`, `generateBeoKitchenPdf`); the route `GET /api/events/:eventId/beo/kitchen-pdf` (15.7) |
| What both papers read, once | `server/beo-routes.ts` (`beoPrintDataOf`, after each route's access check) |
| The checks | `tests/beo-kitchen-lines.check.ts` (pure, 19), `tests/set-menu-kitchen-names-ui.check.ts` (jsdom, 5), `tests/beo-staff-print.check.ts` (27), `tests/beo-kitchen-sheet.check.ts` (12), and the checks that changed with them (5.3): `beo-print-fields`, `beo-activities-times`, `beo-timeline`, `beo-extra-price`, `beo-left-978`, `kitchen-adults`, `beo-fill-read-shapes`, `beo-guests-socks`, `beo-guests-socks-db`, `till-billing`, `documents`; the house review `apps/api/test/s1098-beo-kitchen-lines-review.test.ts`; SCRUM-1138's `tests/beo-set-menu-always-included.check.ts` (pure, 16), `tests/beo-reminders-print.check.ts` (5), `tests/beo-set-menu-change.check.ts` (12), `tests/kitchen-adults-day-of-ui.check.ts` (jsdom, 7), `tests/beo-set-menu-window-ui.check.ts` (jsdom, 4), `tests/beo-papers-routes.check.ts` (the routes on a database, 9) |
| The ZZ TEST Mila party of the boards, with its set menu named and unnamed | `tests/fixtures/beo-staff-print.ts` (`milaParty`, `milaSetMenu`, `milaSetMenuUnnamed`, `milaKids`, `chosenLine`, `alwaysLine`) |

No migration: the kitchen names are JSON keys on `beo_set_menu_templates.items` (M6).

### 15.1 `beoKitchenBlockOf(source)`

`source` is the stored BEO as the Staff BEO's data holds it (`BeoPdfData` is one): `numChildren`,
`numAdults`, `expectedExtraKids`, `expectedExtraAdults`, `allergiesNotes`, `specialRequests`,
`beoStepsDoneAt` (only when the reader knows it), `setMenuItems` (the party's set menu's `items`),
`kitchenPlan` (`required`, `menus`, `simplifiedMenus`, `setMenuEnabled`, `notes`, `dietaryNotes`,
the cake's four fields), `barPlan`. It answers:

| Key | What it holds |
|---|---|
| `food` | `needed`, `not_needed` (the kitchen set to Not Needed), `no_plan` (no kitchen plan: nothing is inferred) |
| `allergy` | `{ text, state, words }`: the party's one Allergies value (`beoAllergyOf`: the box, the Day-of view's dietary notes, Special Requests' "Allergy:" lines); `words` is the text or "No allergy recorded. Ask the family." Never "all clear" |
| `kitchenNotes` | The Kitchen Notes, with the kitchen needed only |
| `kids` | The kids' menu (with the kitchen needed and a list or the set menu on): `title` "Kids' menu", `facts` ["12 kids, 2 more may come", "served 14:45"], `servedAt`, `times` (the menu's own dishes first, `time: null`, then each time of its own in clock order, each with its serving groups and `lines`), `openChoices`, `portions` (every count added) |
| `adults` | `{ mode: "own", menu }` (facts start "own menu"; `emptyWords` "No dishes listed for the adults." with no dish), or `{ mode: "same", line: "Adults eat the kids' menu: the quantities above are for 12 kids and 10 adults", servedAt }` (only under a kids' menu), `{ mode: "none", line: "No adults' food" }`, `{ mode: "unset", line: "Adults' food not chosen yet: ask the birthday manager", bold: true }`, by `adultsModeOf` |
| `bar` | The bar's lines by the same rules (no "Adult Waffles", a count in a name only on a set-menu drink), `servedAt`; the Staff BEO's Bar prints from it (F2) |
| `cake` | `{ kind: "own" or "ours", words: "Own cake" or "Our cake", quantity, time, notes }`, with the kitchen needed and a cake |
| `times` | The Kitchen sheet's strip in clock order: Drinks, Kids' menu ("12 kids"), Adults' menu ("Own menu · 7 portions" or "Same as kids"), Cake ("Own cake · candles", with its count when more than one: "Our cake · × 2 · candles", `kitchenCakeWords`, the Staff BEO's Cake block's words too) |
| `setMenu` | `{ kitchenNames: "complete" or "missing" or "no_set_menu" }` when a set menu is in play, else null |
| `printsKitchen` | Whether the Kitchen block has anything to print (a plan with nothing on it prints none, as before) |

A line is `{ name, count, notes: [{ count, text }], from }`; a note's `count` is null when it is for
all of the line.

### 15.2 The rules it holds (BUILD_PLAN 5.1 and 5.2)

- One line per dish, its name and "× n" (D19); no "1x", no SET or EXTRA badge, no price, no "*"
  (D13, D16). The same dish (the same printed name, case and spacing aside) in the same list at
  the same time is one line with the total, a set dish and an extra of it included (D17).
- A dish's own note under it, "3 of them: no chilli", or the note alone when it is for all of
  them; a set line's leading "(Pizza 2)" is its slot label, never a note.
- A dish with a time of its own (SCRUM-1033) under "At 16:00" (with its group's name), after the
  menu's own dishes; a group named at the menu's own time gets its heading too.
- Slot labels by the line's `groupId` matched to the set menu's item (an older line by its note
  "(<label>)", an item always included by its name). **Once every item and option of the set
  menu has a kitchen name** (R6), a choice prints its option's kitchen name with no label, and its
  count is the option's portions; **until then** the set menu prints as before: the dish's name
  and its label, "Margherita (Pizza 2) × 1". A choice whose option has no kitchen name (an option
  removed since) prints as before in either case.
- A count written in a name or label ("French fries x3", "Sweets x2") is the count when the line
  holds none of its own, printed once ("French fries × 3", "Mini Pancakes (Sweets) × 2"); a
  label's count only for its group's one choice (two choices of "Sweets x2" are one each, as
  `resolveSetMenuLines` reads it); a count a person changed from the set menu's own, raised or
  lowered, stands.
- A choice not made: "Pizza 2: not chosen yet, ask the birthday manager"; with no set menu to read
  and nothing of it stored, "Set menu: not chosen yet, ask the birthday manager".
- "Adult Waffles" (D20) last, over a kitchen name too; drinks never renamed. A line with no name is
  not printed. The stored lines are never changed.
- **The dishes every set includes** (SCRUM-1138, fault 1): with the set menu on, each item always
  included that no stored set-menu line answers (by its group id, or by its name when the line is no
  other item's of the set: a Sides choice "French fries" is that choice, never the dish) is listed
  once, as the family's link writes it: its label, the set's portions rule (its `qty`, else 1), not
  charged; with the kids' set (the adults' list keeps it only for a plan of before that holds a line
  of this set there and none in the kids': a dish put "In the set" by hand in the adults' own menu
  never pulls the set's dishes into their section);
  whoever made the choices (the window, the family's link, AI Fill, the POS's choose) and before any
  is made. One reading, `shared/setMenuAlwaysIncluded.ts` (`menusWithAlwaysIncluded`), for the
  builder (both papers), the record's Food & Drinks part (and the phone), the window's "Always
  included" and the Day-of view's "Included". Nothing is stored: a party saved through the window
  reads right without being opened again, a party the link or AI Fill answered holds the dishes and
  reads exactly as stored, and the adults' food is read from the stored lists. Kitchen names and
  portions (story F) apply to them as to any line. The POS's view lists them the same way (app
  migration 0068: a set-menu item no line answers is the set menu's own line).

### 15.3 The Kitchen block's shape (F1), which both papers keep

The block is a table, `.kitchen-frame`, whose head is the allergy band (`data-allergy="recorded"`,
or `"none_recorded"` in grey) and whose one body row holds the Kitchen notes and one table per
menu (`.kitchen-menu`, `data-menu="kids"` and `data-adults="own"`), each headed by its heading
(`h3 data-menu-heading`). Chromium prints a table's head again on every page the table runs onto,
so the allergy and the menu's heading open every page the Kitchen runs onto (checked on a three-page
ZZ TEST order). Rows: `tr[data-kitchen-line]` (a dish, its notes inside its own row as
`div.dish-note[data-kitchen-note]`, so a page never parts them), `tr[data-kitchen-at]`,
`tr[data-open-choice]` (bold). The adults' line is `p.adults-line[data-adults="same|none|unset"]`
(bold for `unset`). The kitchen set to Not Needed prints its heading and the allergy, nothing else.
The Kitchen sheet keeps the same shape in large type (`.frame`, `.sheet-menu`, `.sheet-line`): any
restyle keeps the frame and the tables, or the page-2 repeat is lost.

### 15.4 Settings (F4)

Under each item always included and each option of a choice group: **Kitchen print** with a kitchen
name (up to 120 characters) and portions (a whole number 1 to 1,000). Stored as `kitchenName` and
`portions` on the item, `optionKitchenNames` and `optionPortions` (keyed by the option's exact text)
on the group; blank ones are not stored, an option retyped keeps its name and portions, a removed one
drops them. The existing **Qty** stays what it was (the count the POS and the stored line take);
the portions are the print's only. A set menu not every choice of which has a kitchen name shows
**Kitchen names missing** in the list, and, opened or in its form, "Kitchen names missing: 3 of 4
choices have no kitchen name yet. Until each has one, the kitchen print shows this set menu as before,
with its slot labels." The set-menu routes (`requireManager`) check the keys; an item without them
reads and saves as before.

### 15.5 Decisions taken while building (where the plan left room)

1. **The builder is pure and lives where the plan put it** (`server/lib/beoKitchenLines.ts`); the
   reading of a set menu's kitchen names is in `shared/` because Settings shows the same warning.
2. **"The same dish" is the same printed name.** Two lines of one till code with different names
   (a POS name, a name a person changed: "Margherita no cheese") stay two lines, so no typed word is
   lost; AI_FILL_AND_PRINT 2.3's till-code key is not used (BUILD_PLAN 5.1 speaks of the same dish).
3. **Portions replace the set menu's own count** (its `qty` as `resolveSetMenuLines` writes it, or 1);
   **a count a person changed from it stands as typed**, never multiplied by the portions (the record's
   counts read as the counts; a question for the operations lead with Q18 if she means "picks").
   Lowered counts too (the review of story F): a smaller order, or one choice of a group left after the
   other was taken out, prints its stored count, the count the POS's slip prints for that line
   (`otoapp_v.event_packages` reads the line's own `quantity` first), never the portions over it.
4. **A count written in a label is read for its group's one choice only**, and taken out of the label
   so it prints once: "Mini Pancakes (Sweets) × 2" while the set menu is unnamed.
5. **A choice whose option has no kitchen name prints as before** even in a set menu otherwise named.
6. **A choice not made names its slot label** ("Pizza 2: …"): it is the only name the choice has.
7. **A dish's note sits in its own row**, under its name, so a page break never parts them.
8. **The Kitchen's allergy prints with the kitchen Not Needed too** (the cake and the bar may still
   be served); no kitchen plan prints no Kitchen, as before.
9. **The Kitchen notes' label is "Kitchen notes:"**, as the board writes it (it was "Kitchen Notes:").
10. **The PDF route reads the set menu of the party's own park group only** (the template id is the
    party's; a park-group crossing is never followed).
11. **A party made since app migration 0064 whose steps are open** reads its adults' food by
    `adultsModeOf` with its steps mark: with no mode stored, or "unset" stored by the side-sheet
    editor's Save with the switch off (section 7), the print says "Adults' food not chosen yet" in
    bold. Story E decides whether the side-sheet editor stores "same" for its switch off (section 7).
12. **Settings keeps the existing Qty beside the new Portions**: Qty feeds the POS and the stored
    line; Portions only the print (D14 C, "used only by the print").

### 15.6 The Staff BEO (F2): `GET /api/events/:eventId/beo/pdf`

Signed in, the party in the caller's park group at a park they may see (`verifyEventAccess`), else
404 `{ "error": "Event not found" }`; signed out 401. The party is read by `beoPrintDataOf`, the
same reader as the Kitchen sheet's; the PDF opens inline, or from a five-minute signed link under
`beo-pdfs/<event id>.pdf` where the app keeps its files in the bucket. **No money is read for it**
(D16): not the POS's figures (`readingFor`), not the POS's menu, not a typed price, the base price or
the deposit of Party Details; the route asks the platform nothing. The page, in the board's order,
each part a bordered block with a tinted band (D21 B):

| Block | What it prints |
|---|---|
| Header | "Staff BEO · <status>", the party's name, "Sat 12 Dec 2026 · 14:00–17:00 · <room>"; the park, its address, "Printed 12 Dec 2026, 09:00" on the park's clock |
| Party (`data-part="party"`) | Birthday child ("ZZ TEST Mila, turns 6"), Party host (or Host role), Guests planned ("12 kids · 10 adults"), Second host, Booking name, Parent, WhatsApp; Package ("<name> · Included: <SCRUM-1029's words>, <Party Details' included lines>"); SCRUM-1031's two facts on one line in their own labels ("Expected extra (add to POS on arrival): +2 children · +3 adults · Socks arrangement: Guests Pay Individually"); "Extras on the bill: <the shows on the POS bill> · deposit and bill on the POS, no money on this sheet" (SCRUM-1138: only what the POS bills; Party Details' lines are never billed by the POS, SCRUM-822); the host's notes; then **the allergy band** (always: the text, or "No allergy recorded. Ask the family." dashed and grey) |
| Programme (`data-part="programme"`) | The one list's `rows` (section 13): Time · Moment · Who · Note, one row per moment; Who is an activity's people ("Outside company" first, D28), the party host on Guests arrive and the setup's person on Setup ready, else "Not set" in grey; Note is the row's detail, its words and "On the POS bill" (a billable show) or "Not on the POS bill" (an outside company's show with none). Hidden rows are not printed; an untimed row whose home is the timeline is listed "No time set: …". The band and the columns' heads are the table's head, so they open every page |
| Kitchen (left) | 15.3, from the builder |
| Setup | "ready by 13:30" on the band; Who sets up (or "Not set"); Decoration; Tasks with their notes ("Balloon arch · Table cloths"); the setup notes |
| Bar | "served 14:30" on the band; the builder's `bar` in the Kitchen's rows: "Lemonade × 6", a drink of its own time under "At 15:00", its note under it |
| Entertainment | Every activity of the one list (a row hidden from the timeline too: it still happens) and every show on the POS bill with no activity, in time order, those with no time last ("No time set"): time, name with "Outside company" or "On the POS bill", its note under it, its people in a column when any activity names someone; then Program and Activities as typed |
| Cake | Its time on the band; "Own cake · × 2 · candles"; the event's cake notes. No price, INCL or EXTRA (D12) |
| Notes | Special Requests as typed (a note the family agreed an amount in stays as typed); **Reminders (not billed)** (SCRUM-1138: every Party Details line but one kept as "included", one a line in the record's words, "Photo frame · bring tape", `beoPdfRemindersOf`); POS notes. The allergy is not repeated here: it is the band |

**Reminders are not extras** (SCRUM-1138, fault 3; the finding of 16.15): the Notes window keeps a
reminder as an old POS line item of kind "extra" (section 6), and the Staff BEO printed every such line
under "Extras on the bill". It prints them under "Reminders (not billed)" in Notes, read as stored, so a
reminder saved before prints right without being saved again; "Extras on the bill" holds only what the
POS bills. Nothing the POS reads or charges changed: its plan and its bill come from the app's view,
which reads nothing of Party Details (`tests/beo-papers-routes.check.ts`: the view's row is byte for byte
the same with reminders as without). **A set menu changed** (SCRUM-1138, fault 2): no Save leaves the old
set menu's lines beside the new set's, so neither paper prints them (16.7).

The colours are `BEO_PRINT_TINTS` in `server/pdf.ts`, the one place both papers take them from
(placeholders until Q1; story L2 changes them there only); every page's foot names the party, its day
and times, says the colours are placeholders, and "Page n of m".

### 15.7 The Kitchen sheet (F3): `GET /api/events/:eventId/beo/kitchen-pdf`

The same access check and the same reader as the Staff BEO; a five-minute signed link under
`beo-pdfs/<event id>-kitchen.pdf` in the bucket, else inline as `Kitchen_<title>_<date>.pdf`. A4 in
large type, per `boards/Print-KitchenSheet.dc.html`: "Kitchen sheet", the party's name, "Sat 12 Dec
2026 · <room> · 14:00–17:00", the planned guests ("12 kids · 10 adults") and "+2 children · +3 adults
may come"; then a frame whose head is the allergy (22 px label, 20 px text, 4 px border; on every page);
the Kitchen notes (20 px); the serving times of the kids' menu, the adults' menu and the cake in clock
order (the builder's `times` without the drinks; the cake with its count, and a cake with no time of its
own still listed, last, "No time set", since the strip is the cake's only place on the sheet and the
kitchen slip prints it either way); the kids' and the adults' menus in bordered tables
whose heads are their bands (title, guests, "served 14:45"), dish 22 px and "× n" 26 px; the adults' line
in their mode (bold "not chosen yet"); "No food for this party" (Not Needed) or "Nothing for the kitchen
on this BEO yet." (no plan, or a plan with no menu, kitchen note or cake). The foot: "Kitchen sheet · <title> · printed 12 Dec 2026, 09:00", the
colours' note, "Page n of m". The lines are the Staff BEO Kitchen's, line for line (checked on five
parties).

**Where it opens:** in the record's More menu (section 14), "Print the kitchen sheet", first of its
group as MINIMAL_BRIEF 2.7 orders it (`beo-record-more-kitchen-sheet`), opening
`/api/events/<id>/beo/kitchen-pdf` in a new tab on a computer and a tablet; a phone's More stays the
Day-of view and the PDF (D3). Where the park still opens today's editor, a "Kitchen sheet" button
beside Print in the editor and the view-only page (`data-testid="button-print-kitchen-sheet"`).

### 15.8 Decisions taken while building F2 and F3

1. **The board's labels for the party's facts** ("Birthday child", "Guests planned", "Second host"),
   but **the operations lead's own labels for SCRUM-1031's two facts** ("Expected extra (add to POS on
   arrival)", "Socks arrangement", from her 12 November brief) and SCRUM-1029's package words (the
   editor's Event Info says the same), so no request of hers is reworded.
2. **No money is read, not only not printed:** the route asks the POS nothing for either paper; the
   till figures stay the Money part's and the Quote PDF's. `server/lib/beoPdfMoney.ts` is removed.
3. **The Kitchen sheet follows the board, not the plan's list:** no Bar and no "Drinks" in its times
   (the board: "the bar is not here: drinks are on the Staff BEO's Bar block and the bar slip");
   BUILD_PLAN 5.2 lists both. One line to add if the operations lead wants them.
4. **Who on a row the BEO makes:** the party host on Guests arrive, the setup's person on Setup ready,
   "Not set" when nobody is (R8: an empty printed field is one open, never a block); the other rows the
   BEO makes print no person (M3 holds words only, 13.7 point 10).
5. **"Not on the POS bill"** is printed only beside an outside company's show (the board); an activity
   added by hand is never charged (D26 B), so saying so on every in-house activity would be noise.
6. **The Entertainment block reads the one list** (its activities, hidden ones included, and the shows
   on the POS bill), so the papers never list an activity the Programme does not know.
7. **The allergy band is the Party block's last line** and is always printed (D8: never blank, never
   "all clear"); the Notes block no longer repeats the allergies (E11: no repeats).
8. **Fonts:** the papers keep their stack (Arial's metric twin and the Thai faces the app's image
   installs); V2's Prompt and Inter are not on the server's image, and an outside font host at print
   time is not allowed. The board's sizes, weights and colours are kept.
9. **The time stays in each menu's heading** (D18) and on the Bar's and the Cake's bands until Q10.
10. **The status prints in the header's small line** ("Staff BEO · confirmed"), where the board has
    "Birthday party": the paper must still say when a party is cancelled.

---

## 16. The edit windows: the frame and the Event window (story C, SCRUM-1095)

2 December 2026. Story C's first lane built the frame every edit window shares and C1, the Event
window; its second lane built C2, the Food & Drinks window (section 16.7); its third lane built C3,
the Notes window (16.9), C4's "Save first?" with the family's menu link and the reset of the
family's choices (16.10), More's Rename, Change park and Archive (16.11), and looked at every window
in the app at four widths (16.13). The Programme window (story D's D4) mounts on the same frame
(16.14). Paths are relative to `apps/oto-app/client/src/components/beo/record/` unless they start with
`apps/` or `server/`. The plan is `BUILD_PLAN.md` 4.4, 2.1, R1, D4, D10, D11, D25; the boards
`C-Overview`, `C-Tablet` and `C-TabletUpright` ("Edit window: only that part's fields, one Save").

| What | Where |
|---|---|
| Which part has a window, and at which width | `windows/index.tsx`: `RECORD_WINDOWS` (part → component taking `{ onClose }`), `windowOpensOn(part, layout)` (a phone opens only `notes` and `food`, D3) |
| What every window does | `windows/usePartWindow.ts` (`usePartWindow(spec)`, the controller) |
| How every window looks | `windows/PartWindow.tsx` (`<PartWindow controller title hint width size headerActions>`) |
| The device draft | `useWindowDraft.ts` (`useWindowDraft`, `windowDraftKey`, `readStoredDraft`, `hasStoredDraft`, `mergeOwnChanges`, `changedKeysOf`) |
| The Event window | `windows/EventWindow.tsx`; what it holds and sends, pure: `windows/eventWindowModel.ts` |
| Where it mounts | `BeoRecord.tsx`: `edit(part)` sets `openWindow`; the window renders inside the record's context; after a reload a window whose draft the device kept opens again |
| The move of the plan (D25) | `server/lib/beoMovePlan.ts` (`movedPlanOf` pure, `movePlanIn` in the Save's transaction), called by `saveEventPart` in `server/beo-part-routes.ts` when the body has `movePlan` (section 4) |
| The Food & Drinks window (C2) | `windows/FoodWindow.tsx` (the window, and on a phone the allergy's and the kitchen notes' sheets); what it holds and sends, pure: `windows/foodWindowModel.ts` |
| The Notes window (C3) | `windows/NotesWindow.tsx` (a sheet on a phone); what it holds and sends, pure: `windows/notesWindowModel.ts`; its start, the Notes part's own reader `notesPaneOf(beo).boxes` (`paneModel.ts`) |
| "Save first?" (C4) | `BeoRecord.tsx` (`beforeOutside`, `outside`, `ask`), `RecordQuestionDialog.tsx`, the context's `ask` and `beforeOutside` (`RecordContext.tsx`) |
| The family's menu link and the reset of their choices (C4) | `familyLinks.ts` (`sendMenuLink`, `resetFamilyChoices`, `savedSetMenuOf`), called by the Food & Drinks window and Family links |
| More's Rename, Change park, Archive | `windows/RenameWindow.tsx` (rules in `windows/eventWindowModel.ts`: `renameRefusalOf`, `renameBodyOf`), `ChangeParkDialog.tsx`, `BeoRecord.tsx` (`archive`) |
| The checks | `apps/oto-app/tests/beo-event-window.check.ts` and `beo-move-plan.check.ts` (pure), `beo-event-window-routes.check.ts` (the route on a database), `beo-event-window-ui.check.ts` (the record and the window under jsdom); C2's `beo-food-window.check.ts` (pure), `beo-food-window-routes.check.ts` (the Food & Drinks route on a database) and `beo-food-window-ui.check.ts`; C3's `beo-notes-window.check.ts` (pure) and `beo-notes-window-ui.check.ts`; C4's and More's `beo-record-actions-ui.check.ts`; the house review `apps/api/test/s1095-beo-windows-review.test.ts` |

### 16.1 How a window is added (C2, C3, D4)

```tsx
export function FoodWindow({ onClose }: RecordWindowProps) {
  const { eventId } = useRecord();
  const c = usePartWindow<FoodDraft>({
    part: "food",
    seedOf: (b) => foodDraftOf(b),                       // the draft from the record's read, taken once
    bodyOf: ({ draft, seed, versions }) => foodBodyOf(…), // section 5's body: { version: versions.food, …only what changed }, or null
    refusalOf: (draft) => null,                           // the window's own words before sending (or null)
    path: `/api/events/${encodeURIComponent(eventId)}/beo/parts/food`,
    savedWords: "Saved. The POS uses this plan now.",
    fieldWords: (key) => FOOD_FIELD_WORDS[key] ?? key,    // "Your changes are on top: kids' menu, bar"
    onClose,
  });
  return (
    <PartWindow controller={c} title="Edit Food & Drinks" hint="Saving updates the kitchen plan the POS uses." width={1088} size="tall" headerActions={<FoodOptions />}>
      {/* the fields, from c.draft; each change through c.update(patch | (d) => next) */}
    </PartWindow>
  );
}
```

then name it in `RECORD_WINDOWS` (`food: FoodWindow`). Sizes from the boards: Event 1088 `full`, Food &
Drinks and the Programme 1088 `tall` (904 high on a wide screen), Notes 640 `small` (centred at 720 on
a tablet). The controller gives `draft`, `seed`, `versions`, `update`, `dirty`, `saving`, `banner`,
`setBanner`, `save()`, `requestClose()` and the rest; a window that must refuse a Save for a reason
only its screen knows (the Event window's unanswered start question) does it in `refusalOf`.

### 16.2 The rules the frame keeps (so no window has to)

- **Seeded once** from the record's read of the moment it opens, with `beo.partVersions` (section
  14.3); never re-seeded by a later read. Only the person re-seeds: **Restore**, or **Load the newest**
  after a refusal.
- **One Save, only its part.** `PUT` to the window's `path` with the body `bodyOf` builds; nothing is
  sent without Save; with no changes the window just closes. A body that sends only what changed
  never writes over another person's change to another field of the same part.
- **A refusal keeps the typing.** 409 `BEO_PART_CHANGED`: the server's `error` as it is ("Changed by
  ZZ TEST Host B at 15:40"), prefixed with the other part's name when the refusal names another part
  (the Event Save's move refused over Food & Drinks), then "Nothing was saved; your changes are still
  here." and **Load the newest**: the record's read is fetched again and the person's own changes are
  put back on top of it (each field they changed keeps their value, every other takes the newest; an
  object of rows merged row by row, and a list of rows with ids of their own, the menus' lines and the
  setup tasks, row by row too, so another person's or the family's new line is kept; an add-on row
  holds only the fields the person changed, 16.16), listed ("The newest Event is loaded, with your changes on top:
  birthday child, kids. Check them, then Save."). Any other refusal shows its words. The draft stays on
  screen and on the device in every case.
- **After a Save** the device's copy goes, the record's cached read takes the versions the Save left,
  the window closes with the toast, and `refresh()` reads the party again so the part shows what was
  stored.
- **Leaving.** ×, Cancel and Esc with unsaved changes ask the leave question (Stay / Close without
  saving / Save and close). While a window has unsaved changes the record holds its draft
  (`setDraft(part, { save, discard })`): the part reads "Changed", the browser's Back asks the record's
  leave question, and its "Close without saving" also drops the device's copy (`discard`).
- **The device draft** (R1, BUILD_PLAN 4.4): every change kept in the browser's storage under
  `beo-window-draft:v1:<person>:<party>:<part>` with the versions and the read it was made from, in
  try/catch (a private window keeps it in memory only); a reload reopens the window and offers
  "Restore your unsaved changes from 15:42?" (Restore / Discard; until answered the kept draft is never
  written over, and closing the window without an answer keeps it to be offered again); restored, it
  is saved with the versions it was made from, so a part changed since is refused, never overwritten;
  only a Save that went through, Discard or "Close without saving" remove it; a draft older than a
  week is not offered.
- **After "Load the newest"** the Event window asks about the start only when the person moved it: a
  start another person changed is the newest start, not a move to ask about.
- **Sizes**: wide centred at the part's width, at most 904 tall; a landscape tablet 24 px in from each
  edge, an upright one 16; the height follows `window.visualViewport`, so with a tablet's keyboard open
  the footer and Save stay above it (risk C2).

### 16.3 The Event window (C1)

| Field | Sent as (section 4) | Notes |
|---|---|---|
| Birthday child, Turns | `childName`, `kidTurningAge` | a birthday only |
| Date, Start, End | `eventDate`, `startTime`, `endTime` | "1500", "9.30" read as 15:00, 09:30; the editor's start rule and "End time must be after start time" before sending |
| Room | `locationText` | the park's rooms (`GET /api/beo/locations?branchId=`) to pick, or "Type another room…" |
| Kids, Adults | `numChildren`, `numAdults` | "The package includes 12 kids + 4 adults. 2 kids beyond the package, priced at the POS." |
| Package | `package` | applied at Save (section 4), never before; another package while one is applied asks first ("Change the package to … at Save? Its lines, prices and slips time are copied again, and the add-ons chosen for … go."); "No package" asks to remove it; a package changed in Settings since it was applied: "Copy it again at Save" (`reapply`) |
| Add-ons and extras | `addOns` | each add-on line of the package: count, price ("Change the price of …"), "Billable · on the POS bill" (D11 A); after a package change, by the package's own lines (`templateLineId`); the "Other extra (type its price)" line (M4) through "+ Add an extra with its price", name and price (D10 A); on a party settled at the POS: "a change to the add-ons here is not charged or refunded there" |
| Party host, Second host | `partyHost`, `secondHost` | staff (`GET /api/beo/party-hosts`) or a role (`GET /api/beo/roles`) for the party host; staff only for the second |
| Booking name, WhatsApp number | `bookingName`, `whatsappPhoneRaw` | two fields (D4), "From the chat contact" |
| On arrival at the POS, Socks | `expectedExtraKids`, `expectedExtraAdults`, `socksArrangement`, `socksNote` | "Printed, not sent to the POS" |
| Calendar colour | `color` | a studio event only |
| Move all (D25) | `movePlan` | the question after the start moved; section 16.4 |

The body holds `version` and only the fields that changed; never a field of another part, a deposit,
the cake (D12) or a price other than the add-ons' and the Other extra's. The hint: "Choosing another
package applies it at Save." (wide) and "Start and end move the POS, the calendar and the slips."
(tablets), as the boards write them.

### 16.4 Moving the whole plan (D25)

When the start moves from the time last decided (the stored start, or the start of the last answer),
the window asks: "The start moved from 14:00 to 15:00. Move the whole plan by +60 min?" ("Setup, both
menus, the bar, the cake, the shows and the end move with it.") with **Move all** and **Only the
start**; Save waits for the answer ("The start moved: choose Move all or Only the start first.").
**Move all** moves the end in the window at once (the person sees it; past midnight it is left for
them to set) and marks the draft; the Save then carries `movePlan: { minutes, foodVersion,
programmeVersion }`, the minutes being the whole move from the stored start. **Only the start** sends
no move.

On the server (`server/lib/beoMovePlan.ts`), in the Event Save's transaction after the party's own
fields, hosts, package and add-ons: the setup's ready-by, the kids' and the adults' food times, each
dish's and each drink's own serving time (SCRUM-1033; an older plan's list in its older copy), an old
service block's time, the bar's time, the cake's time and each activity's time move by the same
minutes; a hidden row, the words on a row and a ticked stored row under a key of before that names a
time ("kids_food::13:00") follow their time. Not moved: the slips time (the package's print time, not
a moment of the party; the boards' list leaves it out) and what is kept as minutes from the start (a
typed timeline row, a setup task's deadline, an older setup plan's offset), which follow the start by
themselves. The record: the Save's `beo_part_saved` (with `parts: ["event", "food", "programme"]` as
moved) and a `beo_plan_moved` row (section 9).

### 16.5 Decisions taken while building (where the plan left room)

1. **The move travels in the Event Save** (`movePlan` on `PUT …/beo/parts/event`), not in a route of
   its own: the new start and every moved time are one transaction, so a Save is never half done
   (R1). No separate `POST …/beo/move-plan` was built; nothing else asks to move a plan.
2. **Move all moves the whole plan with the whole move of the start**, or nothing: the minutes are
   checked against the stored start on the server, and a second change of the start asks again.
3. **The slips time does not move** (16.4).
4. **A Save sends only what changed** in the window, with the part's version (section 4 allows any
   subset); so the record and the Activity Logbook name exactly the fields the person changed.
5. **"Load the newest" keeps the person's own changes on top of the newest read and lists them**
   (DESIGN.md 2.2: "the person's own changes are listed"), so nothing typed is lost and nothing of the
   other person's is overwritten without being shown.
6. **Add-on prices stay editable** (D11 A, BUILD_PLAN 4.4, today's editor); the only new typed price
   is the Other extra's (D10 A). On a party settled at the POS the window says a change is not
   charged or refunded there (a finding for the owner in the review: whether to lock them).
7. **The Other extra line** is the package's `name_typed_per_party` line; while no package has one
   (K3, Q8) the window says "This package has no "Other extra" line yet, so an extra with its own
   price is not added here."
8. **The record reads the typed room first** (`locationText`, then the park's room record), as the
   Staff BEO and the calendar preview do: the window writes the typed room, and the part must show it.
9. **A reload reopens the window** whose draft the device kept (the address keeps only the party), so
   the offer to restore is seen at once.
10. **The window's leave question is the record's** (`LeaveQuestion.tsx`), the same words and buttons.

### 16.6 What the next windows still have to do (D4)

- **Food & Drinks (C2):** built (16.7); its menu link and the reset of the family's choices with C4 (16.10).
- **Notes (C3):** built (16.9).
- **C4:** built (16.10): "Save first?" before a print, the menu link, a payment link and a reset.
- **Rename, Change park, Archive** in More: built (16.11).
- **The Programme (D4):** built, section 20.

### 16.7 The Food & Drinks window (C2)

Food & Drinks' Edit opens `windows/FoodWindow.tsx` (board `C-Food`: 1088 wide, `tall`, 904 high on a
wide screen), in two columns (`.br-win-cols`) that stack on an upright tablet; the Save in the footer
stays above a tablet's keyboard (the frame follows `window.visualViewport`, risk C2). The draft and
the body are `windows/foodWindowModel.ts` (`foodDraftOf`, `foodBodyOf`, `foodRefusalOf`): the body is
section 5's, `version` and only what changed.

| Field | Sent as (section 5) | Notes |
|---|---|---|
| Allergy | `allergies` | the box's own words: seeded from the read's `allergy.sources` (the `allergies` place), never from `allergiesNotes`; the older places the one value reads (the Day-of view's Dietary Notes, an "Allergy:" line of the requests) are named under the box, never copied into it (story K1 moves them) |
| Kitchen notes | `kitchenNotes` | "Printed at the top of the kitchen block" |
| Kids' (set) menu, Served | `kids.lines`, `kids.foodTime` | the whole list as held, each line with every key it stores (billing marks, POS code, own time); a set menu's open choice ("Pizza 2: not chosen yet", red) chosen here as the family's link writes a choice (`choiceLineOf`, `server/lib/setMenuResolve.ts`: the choice only); "Always included" read-only, every dish the set always includes whether stored or not (SCRUM-1138, 15.2: listed, never sent) |
| A dish's row | the list | typed count with − and + (1 to 999,999; a count that is no number is marked and holds the Save); details one tap deeper: the choice of its group, "Serve at" (`withLineServing`, a group's dishes together), a note for the kitchen or the bar, In the set or Extra, a price only for a dish with no POS code, Remove |
| + Add a dish / a drink | the list | a search of the POS menu (`useTillMenu`, the kitchen's dishes or the bar's drinks, `tillMenuSearch`), every match a tap; Enter never picks; the dish takes the POS's name, code and price (`lineWithTillItem`, as today's pick); "Not on the menu? Add it with its price" adds one with its typed price (charged at the POS as today's entered price) |
| Adults' food | `adults: { mode, lines?, foodTime? }` | Own menu · Same as kids · No adults' food (D6); a new party reads "not chosen yet" (marked, never a block); Own starts with the adults' own dishes only (a stored copy of the kids' list of before is never shown as theirs); the mode goes with every adults' change; dishes only with Own |
| Bar, Served | `bar.items`, `bar.serviceTime` | drinks as dishes; "Who drinks it" (B20) below |
| Setup & table | `setup` | ready by, who sets up (staff or a department, or the words kept), decoration, tasks, setup notes |
| Cake | `cake` | No cake · Our cake · Own cake, its time, how many (our cake), a note; no price (D12): "Not charged from here. A cake to charge is added as a dish with its price." |
| ⋯ | `foodRequired`, `setMenu`, `slipsTime` | No food for this party (the menus and the cake kept, hidden); the set menu and which (SCRUM-1138: a change takes the old set menu's lines out, below); the slips time (a party with a package) |

**A set menu changed or switched off (SCRUM-1138, fault 2; `shared/setMenuChange.ts`).** A line that
exists only as a choice of a set menu (a choice of one of its groups, or a dish it always includes) belongs
to that set menu. When the party's set menu is changed to another or switched off, the old set menu's
lines go, in the kids' list and the adults': the window shows the draft without them and says so in its
footer before Save, in one plain line, "Changing the set menu removes the choices made for <set menu>"
(`setMenuChangeWordsOf`); changed back to the first set menu, its lines are all there again and nothing is
said; a choice made in the window for a set menu since left goes too. Extras the team added, a dish put
"in the set" by hand that no group names, the adults' own dishes and the bar stay. A paid line is never
taken (the paid-line rule decides; a set-menu dish is never held as paid). The older editor says the same
line beside its set menu and its Save sends the lists without them (its "keep the items" question went);
the Day-of view, whose switch and picker write at once, says it beside the switch and drops the same
lines from its own lists, so its next write never puts them back. Every server writer
takes them out again (`withoutOldSetMenuLines` before the paid-line rule: the part route, the older
editor's Save, `PUT …/beo/kitchen-plan`), and a family's answer kept over a stale form is not kept when the
set menu changed. A family's link made for a set menu the party no longer has is refused at submit, 409
`SET_MENU_LINK_FOR_ANOTHER_SET_MENU`, nothing written; the record's "Send a new menu link?" stays as it
is. The read (`GET …/beo`, both papers) names the kitchen plan's set menu first, the link's only for a
plan that names none.

**Money, as today (SCRUM-1001, SCRUM-1002):**

- A line the POS has billed and paid (the POS's `beoLines`, read as the plan was opened:
  `paidLinesHeldOf`) is never lowered, removed or put in the set, and the adults' own menu with a
  paid dish is never left: the window refuses it under the row in today's words ("Already billed and
  paid: this item cannot be reduced or removed. Margherita: 2 billed and paid at the POS.") and shows
  "2 paid at the POS" under the dish before anything is tried. The route keeps the rule too
  (`paidLinesKept`); a Save that kept a line says so ("Kept as billed: …").
- **The additional-bill question** is today's editor's, word for word, asked in the window before
  anything is sent (the frame's `askBeforeSave`, "Save and bill" / "Cancel"), only when the Save
  writes the kitchen or the bar and `mayBillAtSave` says it may bill (the party settled at the POS, a
  priced extra above what was billed). Cancel sends nothing: "Save cancelled before billing. Your
  changes are still here."
- The POS that cannot say what is paid (`503 TILL_VERIFICATION_UNAVAILABLE`): its words, "till" read as
  "POS", then "Nothing was saved; your changes are still here."
- After a Save the toast says what the route answered: the paid lines kept, the additional bill linked
  or nothing new to bill, else "Saved. The POS uses this plan now."

**On a phone (D3, board `C-Phone`)** `edit("food")` (the allergy's pencil) opens "Edit the allergy",
which sends `{ version, allergies }` only; the kitchen notes' pencil calls `edit("food",
"kitchenNotes")` and opens "Edit the kitchen notes", which sends `{ version, kitchenNotes }` only.
`edit(part, focus?)` and `RecordWindowProps.focus` carry which.

**The frame gained** (`windows/usePartWindow.ts`, `PartWindow.tsx`): `askBeforeSave` (a question
across the top of the window, nothing sent until it is answered yes), `savedWordsOf` (the toast from
the route's answer), and the 503's words.

**The route** (`server/beo-part-routes.ts` `saveFoodPart`) keeps a list the Save does not send as
every reader reads it: the plan's own, else its older copy (`simplifiedMenus`). Read from `menus` alone,
a Save of the kitchen notes wrote an older party's two lists empty (`tests/beo-food-window-routes.check.ts`
check 6 failed first).

### 16.8 Decisions taken while building C2 (where the plan left room)

1. **No price is typed for a dish from the POS menu** (BUILD_PLAN 4.4: "a price only for a dish not on
   the POS menu"; D16); the board's pencil on such a price is not built. A dish picked from the POS menu
   takes the POS's price as today's pick does; an older line with a price entered keeps it and is
   charged at it, as today.
2. **The Allergy box holds the box's own words** and names the older places under it; it does not seed
   from the joined value, which would copy the Day-of view's and the requests' words into the box on
   the first Save (that move is story K1's, with its counts).
3. **The additional-bill question is asked in the window**, with today's words and today's two answers,
   not by the browser's `confirm`.
4. **A paid line is also kept out of the set** (its SET mark): put in the set it would leave the bill's
   approved lines. The server does not hold this yet for other clients (a finding in the review).
5. **"Who drinks it" (B20) is built as the boards draw it**, with their waiting words; it is kept on the
   drink as `audience` (`kids` or `adults`; none is everyone) and no print or POS reads it until the
   owner rules (a finding in the review). The plan's own recommendation was one question to him; the
   approved boards draw the control waiting, and that is what is built.
6. **"Send the menu link" and "Reset the family's choices" are not in the window yet**: both write at
   once to the family's link (a new link, the family's answer cleared), and a window saves nothing
   without Save. C4 adds them with its "Save first?" (a finding in the review); the Family links part
   keeps "Send the menu link" meanwhile. (Story C's third lane added both: 16.10.)
7. **A set-menu choice not made can be chosen in the window**, writing the line as the family's link
   writes it, so the red "not chosen yet" can be cleared where it is shown.
8. **Dish names are not typed in the window**: a dish is picked from the POS menu, typed with its price
   when the POS menu does not have it, or chosen among its group's options; Remove takes a dish off.
9. **The phone has two sheets** (the allergy's, the kitchen notes'), each sending only its box, as the
   phone board draws them; the record's `edit` carries which (`focus`).

### 16.9 The Notes window (C3)

Notes' Edit opens `windows/NotesWindow.tsx` (boards `C-Overview` "NOTES window", `C-Tablet`,
`C-TabletUpright`, `C-Phone` "Edit the notes"): 640 wide on a wide screen; `small`, so centred on a
tablet, 720 wide and at most 628 high (landscape) or 640 (upright), as the tablet boards draw it; on
a phone the notes' sheet. The draft and the body are `windows/notesWindowModel.ts` (`notesDraftOf`,
`notesBodyOf`, `notesRefusalOf`, `remindersOf`): section 6's body, `version` and only the boxes that
changed (an emptied box is sent as `null`).

| Box | Sent as (section 6) | Notes |
|---|---|---|
| Requests and notes for the team | `requests` | "Printed on the Staff BEO". When it holds an amount (the boards' pattern: "฿7,290", "7290 baht", "7,290 THB") a status box under it says the owner has not decided whether an amount in a note prints (B27/R-10); nothing is refused and the note prints as typed |
| Reminders (not billed) | `reminders` | one a line, "For the team. Nothing here goes on the POS bill". A line left as the part shows it ("Photo frame · bring tape") keeps its stored reminder by id, so the route keeps its kind and any older price; a new or changed line is a new reminder; a removed line goes. The whole list is sent, only when its lines changed |
| Final message to the family | `finalMessage` | "For the family. Not printed" |
| From older boxes | nothing | an older party's POS notes and cake notes, read-only, only when present |

The window starts from the part's own reader (`notesPaneOf(beo).boxes`, `paneModel.ts`), so the
requests box is still read in one place on the record (the s1094 pin). The route's limits are said
before sending (8,000 characters a box; at most 100 reminders of 500 characters).

### 16.10 "Save first?" (C4)

One question, the record's (`beforeOutside` in `BeoRecord.tsx`, drawn by `RecordQuestionDialog.tsx`
above every window). With nothing unsaved an action goes at once (a print opens its tab within the
press, so the browser allows it); with a window's draft held:

| Action | Where | The question |
|---|---|---|
| A print: the Staff BEO, the kitchen sheet, the PDF | the header's Print; More | "The print shows the saved BEO. Your changes to Food & Drinks are not saved yet, so they are not in it." Cancel · Print the saved version · **Save and print** |
| The menu link | the Food & Drinks window (on the set menu's line); Family links | "The menu link works from the saved BEO, so the family never gets an old plan. Your changes to … are not saved yet." Cancel · **Save and continue** |
| A payment link (ask, resend) | Money | the same, "The payment link …"; cancelling a request is not asked |
| Reset the family's choices | the Food & Drinks window's ⋯ | the same, "Resetting the family's choices …" |

"Save and …" saves each window as its own Save does (its refusals and today's additional-bill
question included); a Save refused keeps its window open with its typing, and nothing is sent. The
windows are modal, so the record's own buttons are reached with no window open; the question
matters today for the windows' own family-link buttons, and for Steps (story I), whose step bodies
sit in the page.

**The family's link** (`familyLinks.ts`), the same routes as today's editor and Family links:

- **Send the menu link** is for the set menu the BEO has SAVED (the record's newest read), never a
  window's draft. A party with no link yet gets one (`POST /api/beo/set-menu-selections`, which clears
  nothing then); a link made for another set menu is replaced only when asked ("Send a new menu
  link?": the new link clears the choices the family sent and the set-menu dishes, as today's "Get
  Parent Link" did unasked); then `POST …/beo/menu-link` with the press's own id. With no set menu
  saved, a link the party already has is sent as it is (as Family links always did); with neither, the
  words say why. A party with no inbox chat is told at once, nothing asked.
- **Reset the family's choices** (⋯, shown when the party has a link) asks first ("Reset the family's
  choices?"), then today's reset route; a link of another set menu is made again for the saved one.
- After either, an open window with nothing typed takes the part as it is now stored when its version
  moved (a new link or a reset clears the set-menu dishes); a window that saved first has closed, and
  the record's foot says the result.

### 16.11 More: Rename, Change park, Archive…

For managers, never on a phone (D3), the last group after the prints, as `C-Overview` orders More.

- **Rename** (`windows/RenameWindow.tsx`): a small window on the frame, the party's name, saved through
  the Event part's route with the Event part's version (`{ version, event: { title } }` only); an empty
  name or one over 500 characters is said before sending. Its device draft is kept under `rename`, never
  offered to the Event window nor the Event window's to it (`usePartWindow`'s `draftName`).
- **Change park · <park>** (`ChangeParkDialog.tsx`): the parks of `GET /api/branches` (a manager's
  assigned parks only, SCRUM-1115) without the archived ones; **Move the party** is today's write,
  `PATCH /api/admin/events/:id` with `{ branchId }` only (the server keeps its park-group and access
  rule); the record reads the party again: "The party is at <park> now." No part route writes the park.
- **Archive…** asks "Archive this party?", then today's `POST /api/admin/events/:id/archive` with
  `{ archived: true }`, and the record closes; "Show archived events" on the Events page brings it back.

### 16.12 Decisions taken while building C3, C4 and More (where the plan left room)

1. **The Notes window says "Requests and notes for the team"**, D5's words and the read pane's (pinned
   by the s1094 review), where the boards write "Notes for the team": one label for one box.
2. **Reminders are one box, one a line**, as the boards draw them; the route's list is made from the
   lines, a line as stored keeping its reminder.
3. **B27/R-10 is built as the boards draw it** (the plan's own recommendation: waiting for the owner): a
   status box, nothing refused, the print unchanged (a finding for the owner in the review).
4. **"Save first?" is the record's one question** (`beforeOutside`), not each button's, so every way out
   of the saved BEO asks the same and Steps can use it.
5. **A payment link's Resend asks too** (it reaches the family); cancelling a request does not.
6. **The menu link makes the family's link when there is none** for the saved set menu (the record has no
   other place to make it once the older form goes, K4); replacing a link of another set menu asks first.
7. **The reset asks first** (today's "Reset Selections" did not): it clears what the family sent.
8. **Rename saves through the Event part's route** with its version; Change park and Archive use today's
   writes, which no part route holds (the park is not a part's field; archiving is the event's).
9. **On a phone, `edit` of a part with no sheet opens nothing**, never today's whole form (D3).

### 16.13 The look at four widths, with a tablet's keyboard

The HR app ran locally (its dev server with Vite) on an embedded Postgres built by the app's own
migrator, with invented ZZ TEST rows: one park with the record switched on, a manager, two hosts, a
package with an "Other extra (type its price)" line, a set menu, and the ZZ TEST Mila party. Chromium at
1440 × 900, 1180 × 820, 820 × 1180 and 390 × 844; the keyboard as a tablet reports it, the visible screen
(`window.visualViewport`) 398, 313 and 291 px shorter. Each window was set beside its board's HTML (its
sizes, words and order: the boards' runtime, `support.js`, is not in the repository, so they were read,
not rendered). The package was chosen in the Event window and an "Other extra" added: both were applied
at Save in one transaction and read back.

| Width | Event | Food & Drinks | Notes | Save with the keyboard open |
|---|---|---|---|---|
| 1440 | 1088 wide, centred, at most 904 high | 1088 wide, 868 high | 640 wide, centred | (no keyboard) |
| 1180 | 24 in from each edge, 1132 × 772 (the board's) | the same | 720 × 628 at 230, 96 (the board's) | at 385 of 422 visible, every window; the field typed in scrolled into view |
| 820 | 16 in, 788 × 1148 (the board's) | the same | 720 × 640 at 50, 270 (board: 50, 280, at most 640) | at 838 of 867 (Event, Food & Drinks), 740 of 867 (Notes) |
| 390 | no Event window on a phone (D3) | the allergy's and the kitchen notes' sheets, from 48 to the foot | the notes' sheet, "Edit the notes" | at 540 of 553 |

Fixed after looking: a landscape tablet's window now fills its width with its two columns (they were
capped at 488 with a gap at the right); Notes takes the tablet boards' size; a field being typed in is
brought back into view when the keyboard opens; "Send the menu link" sits on the set menu's line (a
paragraph shown under a disabled button for a party with no chat went); the Food & Drinks window's
placeholders and the phone's allergy words are the boards' (C-Phone's last sentence said as "An empty
box never means there is none.": nothing on the record may name an allergy-free state, D8 and the s1094
pin); a phone sheet's boxes have the board's height. Seen and left as built: the Event window's date is the browser's date box (the board types it);
an add-on row carries its count, price and billing (D11) where the board draws only "Charged at the POS".

### 16.14 How the Programme window mounts (D4, next in this lane)

The same way as the three windows: `windows/ProgrammeWindow.tsx`, named `programme: ProgrammeWindow` in
`RECORD_WINDOWS` (then `edit("programme")` opens it, and today's side sheet is reached only through
More's "Edit in the older BEO form" until K4); `windowOpensOn` keeps it off a phone (D3).

- Built on `usePartWindow` and `PartWindow` with `part: "programme"`, `path:
  /api/events/<id>/beo/programme` (13.3), 1088 wide `tall` (board `C-Programme`).
- Its rows come from `GET …/beo/programme` (13.1), not `GET /beo`: read it first (a query key under the
  BEO prefix, so `refresh()` reads it again after a Save) and mount the part with `usePartWindow` only
  once the read is there, its `seedOf` closing over it. The versions: that read answers the Programme's
  `version` and every `partVersions` (read before its rows); the frame takes them from `beo.partVersions`
  today, so D4 gives the spec an optional `versionsOf` (or seeds from a BEO read taken with it).
- New rows take `crypto.randomUUID()` when they appear and keep it in the draft, so the device draft and
  a retry send the same id (13.3: a row sent twice is stored once).
- `BEO_PART_CHANGED` is the frame's (16.2). The two programme refusals need the window's own answer:
  `BEO_PROGRAMME_SAME_MOMENT` offers **Add these words to "<label>"** and **Keep as its own activity**,
  `BEO_PROGRAMME_ALREADY_IN_PLAN` drops the new row (13.6); the frame shows a refusal's words today, so D4
  adds a hook for a refusal the window answers itself (the frame's `askBeforeSave` is the pattern).
- A new time on a row the BEO makes goes in `times` with `foodVersion` (13.3); a hidden row asks first
  (13.4); a print or a link from the Programme goes through `beforeOutside` like every other.

### 16.15 What stands after C3, C4 and More (findings in s1095)

- **MEDIUM, story D4:** the Programme has no window yet (16.14).
- **Closed by SCRUM-1138 (fault 3), was LOW, the papers:** a reminder typed in Notes is still stored as
  the older POS line items' "extra" kind, and the Staff BEO prints the reminders under "Reminders (not
  billed)" in Notes, never under "Extras on the bill" (15.6); the s1095 pin passes.
- **LOW, owner (B27/R-10):** an amount in the notes for the team prints as typed while D16 says the Staff
  BEO prints no money; the window says it waits for him.
- Carried from C1 and C2: B20 "Who drinks it" waits for the owner; the server does not keep a paid line's
  SET mark (SCRUM-1002, today's editor's badge); add-ons on a settled party are not locked (owner); no
  package has its "Other extra" line on staging yet (K3, Q8).

### 16.16 The independent review of story C (one pass)

2 December 2026. The whole lane read against BUILD_PLAN 4.4, 2.1, 2.3, 2.4, row C, the risk rows C1 and
C2 and this section, in the order: a Save that loses another person's change or writes before Save;
money; the device draft; the adults' menu; the allergy; older parties; the switch off and the manager
rule of SCRUM-1115; the boards; secrets and names. Five findings, each held by a check that failed
first, then fixed:

1. **MEDIUM, money: the phone's kitchen-notes sheet skipped the additional-bill question.** The Food &
   Drinks route bills a settled party's new priced lines after any Save that writes the kitchen plan, the
   kitchen notes alone included; the window asked today's question first, the phone's sheet did not. Both
   now ask through one helper (`billQuestionOf`, `FoodWindow.tsx`); the allergy alone writes no kitchen
   line and is not asked. Check: `tests/beo-food-window-ui.check.ts` 7.
2. **MEDIUM, a Save that lost another person's change: "Load the newest" put the person's whole list of
   before over the newest.** A dish another person added, or the set-menu choice the family sent, was
   dropped by the next Save. Lists of rows with ids of their own are merged row by row
   (`mergeOwnRows`, `useWindowDraft.ts`); a line of before given an id by its place ("menu_held_0") is
   never matched by it. Check: `tests/beo-food-window.check.ts` 8.
3. **MEDIUM, money: an add-on row held its price and billing as read when only its count was touched.**
   After "Load the newest" the Save sent that price back over another person's new one. A row now holds
   only the fields the person changed (`addOnChangeOf`, `eventWindowModel.ts`). Check:
   `tests/beo-event-window.check.ts` 8.
4. **LOW, D25: a restored Event draft whose start moved was saved as "Only the start" unasked.** The
   device keeps the draft's Move all, not whether the question was answered; a restored start that moved
   without Move all is now asked about again, and Save waits. Check: `tests/beo-event-window-ui.check.ts` 7.
5. **LOW: Move all failed on the database's rule for two keys of before a move apart.** The words' key is
   unique per party; the rows are now rewritten latest first (earliest first moving back), `moveOrderOf`
   in `server/lib/beoMovePlan.ts`. Check: `tests/beo-move-plan.check.ts` 5.

Read and holding, nothing changed: every window saves only its part through its route, with its version and
only what changed, nothing before Save (the menu link, a reset and More's Change park and Archive write at
once, by the person's own press, after "Save first?" where a window holds changes); the package is applied
once, in the Event Save's transaction, with `applyPackageSnapshot`; a paid line is never lowered, removed or
put in the set and the window says why; the cake has no price; no price is typed but the add-ons', the Other
extra's and a dish's not on the POS menu; Own starts with the adults' own dishes only and the mode goes as
section 7 names it; the Allergy box is the one value's own place and nothing copies the older places into it;
an older party's lists are kept by the route; with the switch off no part route is called (the record is not
mounted) and the side sheet is as before; the windows read only routes the SCRUM-1115 fence lets a manager
read (`/api/beo/*`, the list of `/api/departments`, `/api/branches` answering the assigned parks), and Change
park is refused by the server for a park the manager is not assigned to; no secret, phone number or real name
is in a test, a fixture or a document (the contact line is the plan's invented `+66 00 000 0000`).

Noted, not changed:

- **While "Restore your unsaved changes?" waits, what is typed is not kept on the device** (the draft of
  before is never written over unasked, 16.2); a second reload before the answer offers the draft of before
  again. Answering Restore or Discard first avoids it.
- **"Save and print" or "Save and continue" on a settled party with a bill question** stops at the window's
  question; once answered and saved, the print or the link is pressed again.
- **The boards were not rendered again in this pass**: story C's third lane looked at every window at the
  four widths (16.13); the fixes above change no layout.

### 16.17 The time field: typed, or picked (SCRUM-1136)

3 December 2026. Every time box of the record's windows, and so of a new party's steps (which draw the
same windows, 23.3), is one component: `windows/TimeField.tsx`, its pure rules `windows/timeFieldModel.ts`,
its look `.br-tf` and `.br-tp` in `recordStyles.ts`. The older BEO form keeps the browser's own time box
and is not drawn from here; a phone has no time box (D3).

| Box | Window | Clear |
|---|---|---|
| `fw-kids-time`, `fw-adults-time`, `fw-bar-time`, `fw-cake-time`, `fw-ready-by` | Food & Drinks (and its steps) | yes |
| `fw-dish-at` (a dish's own Serve at; empty, it opens at its menu's time) | Food & Drinks | yes |
| `fw-slips` (in ⋯) | Food & Drinks | no: `foodRefusalOf` refuses it empty |
| `ew-start` | Event (and its step) | no: required |
| `ew-end` (empty, it opens at the start's hour) | Event (and its step) | yes |
| `pw-row-time` | Programme | an activity's yes; a row the BEO makes no (it leaves through "Hide or remove…") |
| `pw-add-time` | Programme | no: a new moment needs its time |

- **Typing is unchanged.** The same input with its id, data-testid, aria-label and placeholder, read with
  `typedClockOf` and each window's own rules, given to the window as typed (`onChange`) and when the box
  is left (`onLeave`; Food & Drinks' boxes write a typed time as HH:MM, the Programme's rows commit on
  leaving and on Enter, as before). The box's focus never opens the picker.
- **A choice is the same event as typing that time and leaving the box:** `onChange(time)` then
  `onLeave(time)`. So a start picked asks D25's "Move the whole plan by …?" once, a Programme row moves
  once and a new moment's time makes the same-moment offer, the part reads "Changed", the device keeps
  the same draft and a refusal's "Load the newest" says the same. Nothing is stored, sent or refused
  differently; a Save's body is the one typing gives.
- **The picker:** a clock button inside the box at its right (the box keeps its 88 by 44); a panel
  anchored to the box with Hour (00 to 23) and Minute (5-minute steps), always 24-hour; the value marked
  and scrolled into view; a typed minute that is no 5-minute step (14:47) kept and shown, its hour
  marked and no minute; an hour keeps the panel open, a minute sets the time and closes it; an empty box
  opens at the party's start (its window's hour where it knows one) with that hour marked, else 12, and
  sets nothing until a choice. Escape or a press outside closes it with no change.
- **By pointer:** a mouse opens it with the button only. On a touch screen a tap on the box opens it too,
  holding back the on-screen keypad (which would cover it); a tap while it is open, or on a box being
  typed in, types as before; after a choice by touch the focus goes to the clock button, never into the
  box. **From the keyboard:** Tab reaches the button, Enter opens it on the marked hour, the arrows move
  (Left and Right between the columns), Enter chooses, Tab loops inside the panel, the focus comes back to
  the box.
- **Where it is drawn:** inside the window's dialog (in a step, the record's), so it sits above the
  window's body, banners and footer, inside its focus trap, and is never cut by the scrolling body; it
  flips above the box when the window has no room below and is never taller than the room it has.
  Escape closes the panel first and the window only on a second press (the window and the panel are one
  stack of Radix layers). When the body scrolls, the panel follows its box while the box shows and closes
  with no change once the box has left the body's view (it never floats over the header or the footer).
- **Checks:** `tests/beo-time-field.check.ts` (pure, 6) and `tests/beo-time-field-ui.check.ts` (jsdom, 10:
  each kind of box picked against the same box typed, Clear, Escape, the press outside, the keyboard,
  14:47, the start's question once, a row moved once, the same-moment offer, a step, touch and mouse, the
  body scrolled while it is open).
  The windows' and the steps' checks run unchanged. Looked at:
  `docs/qa/proof-2026-12-03/SCRUM-1136/local/`.

---

## 17. Ask before anything is sent to a family: the previews and the window (SCRUM-1116, part 1)

2 December 2026. Every press in the BEO that has the assistant post in a family's chat (the
parent's menu link, a deposit asked by payment link, the link sent again) and Cancel request
first opens one window: who receives it, the exact words in the language they go in, Send and
Cancel. The words are answered by the code that sends; the press carries a fingerprint of what
was shown and is refused when that no longer stands.

### 17.1 The platform's previews (`apps/api`)

Beside the send doors of SCRUM-825, under the same provisioning key (`credential:
'otoapp-provision'`, the operator the key's; a party at none of its parks 404). Routes:
`apps/api/src/routes/otoapp-party-send-preview.ts`; service: `apps/api/src/services/party-send-preview.ts`.

| Preview | Of the send | Carries |
|---|---|---|
| `POST /otoapp/parties/:eventId/menu-link/preview` | `POST …/menu-link` | `{ link }`, the link the send would post (a POST, so the parent's link never travels in an address) |
| `POST /otoapp/parties/:eventId/deposit-request/preview` | `POST …/deposit-request` | `{ amountSatang, conversationId? }`, as the send |
| `GET /otoapp/parties/:eventId/deposit-request/:requestId/resend/preview` | `POST …/resend` | nothing |
| `GET /otoapp/parties/:eventId/deposit-request/:requestId/cancel/preview` | `POST …/cancel` | nothing |

The answer (`PartySendPreviewSchema`, `packages/shared/src/party-send-preview.ts`):
`{ action, eventId, recipient: { conversationId, name, channel, channelName, handleEnding }, message:
{ text, language, templateKey, placeholders } | null, amountSatang, requestId, fingerprint }`.

- **The words are the send's own.** `partyLineWordsOf` (`services/inbox/party-messages.ts`) is the
  template ladder, the variables and the unfilled-placeholder refusal `postPartyMessage` itself now
  calls; each preview gives it the same thread (`conversationOfParty`, or the request's own) and the
  same variables (`requestVariables`, `menuLinkVariables`, exported from `services/party-deposit.ts`).
- **Only what the send mints is marked.** A new request's text keeps `{{link}}` and `{{validUntil}}`,
  each named in `placeholders` with what is read in its place ("Payment link · made when you press
  Send"; the time about the link's validity from now, in the message's language). Resend's words are
  whole: the request's own link and time.
- **The recipient**: the contact's shown name (none when erased), the account's channel and its name
  ("WhatsApp"), and the handle's last four characters, never the rest. An Inbox name is often the
  number itself, so the name is read through `recipientNameOf` (packages/shared): a run of seven
  digits or more is cut to "…" and its last four, an address left out, and a name with no letters
  left is none ("The family's chat").
- **Cancel** answers `message: null`: nothing is said to the family (the send posts nothing).
- **The send's refusals in the send's words**: no linked chat (`PARTY_NO_CONVERSATION`), another chat
  named, a request already open, an archived party, no return page, a request no longer open, a link
  that has run out.
- **A pure read**: no gateway page, request, attempt, line, pill, audit row or lock; no
  Idempotency-Key asked or kept (the two POSTs are on `OUTSIDE_THE_REPLAY_STORE`).
- **The fingerprint** is the first 20 hex characters of a sha256 over the action, the party, the
  thread, its contact and full handle, the channel, the template row, the language, the text with its
  placeholders, the amount, the request and its state. It holds while nothing changed and moves when
  the chat is linked to another family, the thread's language or the template changes, or the amount
  differs.

### 17.2 The HR app's relay and the check at the press (`apps/oto-app`)

`server/party-send-preview-routes.ts`, the platform calls in `server/lib/partySendPreview.ts`, the
shared shape and words in `shared/partySendPreview.ts`.

| Route | Answers |
|---|---|
| `GET /api/events/:eventId/beo/menu-link/preview` | the platform's preview of the menu link as the send would build it (`menuLinkForParty`, shared with the send) |
| `GET /api/events/:eventId/beo/deposit-request/preview?amount=3000` | the deposit request for that amount (whole baht, the send's amount rule) and the party's chat |
| `GET /api/events/:eventId/beo/deposit-request/:requestId/resend/preview`, `…/cancel/preview` | Resend, Cancel request |

Guarded as the sends: `requireAuth`, `requireManager`, `eventFor` (the caller's park group and a
park they may open, which SCRUM-1115's assigned-parks rule keeps), `platformFor` (a party the till
settles, a linked park, this deployment's key), then the send's own refusals: no chat in the words
the buttons use (`NO_CONVERSATION_WORDS`), no menu link, the menu already chosen.

**The press carries `previewFingerprint`** beside its `actionId`. `registerPartySendGuards` registers
a guard on each send's own path BEFORE `registerPartyDepositRoutes`: it takes the field off the body
(the sends' strict schemas are unchanged), asks the platform for the preview again with the press's
own inputs and, when the fingerprint differs, answers `409 { code: "PARTY_SEND_CHANGED", message:
"This changed since you looked. Look again.", preview }` without sending. A press with no fingerprint
(a page opened before this) goes straight through, and so does one whose preview cannot be asked:
the send then answers in its own words, and a replayed press is answered as made.

### 17.3 The window (`client/src/components/beo/record/`)

`SendToFamilyWindow.tsx` (its look `sendWindowStyles.ts`, under `.beo-send` and `.beo-send-scrim`,
with the record's fonts named again so it reads the same over today's editor), and
`CopyMessageWindow.tsx` for the copy of the WhatsApp message.

| Where | Button | Through |
|---|---|---|
| Record, Family links (`panes/FamilyPane.tsx`), every width and the phone's page | Send the menu link | the send window |
| Record, the Food & Drinks window (`windows/FoodWindow.tsx`, story C's C4), beside the set menu | Send the menu link | "Save first?" while the window has changes, the link made for the saved set menu ("Send a new menu link?" when it is for another, its answer now "Make a new link"), then the send window, held by the record (`FamilySendHost.tsx`) so it stays when the edit window has saved and closed |
| Record, Money (`panes/MoneyPane.tsx`), every width and the phone's page | Ask for the deposit by link / another payment: the amount, then **Continue** | the send window |
| | Resend | the send window |
| | Cancel the request | the send window with its cancel words: "Cancel the request for ฿3,000? The link stops working. Nothing is said to the family.", Keep it / Cancel the request (while its preview is read, or when it is refused: "Cancel the request?", never "Send to the family?") |
| Today's BEO editor, Billing (`beo-till-billing.tsx` `DepositRequestPanel`) | Request deposit (and Enter in its amount), Resend, Cancel request, Send the menu choice link | the send window |
| Record, Family links | Copy the WhatsApp message | the copy window ("Nothing is sent. Copy it and paste it in the family's chat."; the message logged when it is copied, as before) |
| Record, Family links | Copy the parent portal link, Copy the RSVP link | copied at once, as before, under "Copy · nothing is sent" |

The window reads the preview on opening; Send is its one primary action and is off until the
preview is read and while it sends (a second click or Enter makes nothing); Cancel has the focus on
opening, Escape and Cancel close it, and the focus goes back to the button that opened it. The press
id is the caller's (`usePressId`): an answer that never came (no connection, a 5xx) keeps the window
open with the same id for the next Send; an answer closes it, and a refusal is said where the button
is, as before; `PARTY_SEND_CHANGED` keeps it open on the new preview with its words.

Story C's "Save first?" (16.10) is asked before the window opens, never instead of it: Family links' and the
Food & Drinks window's menu link and Money's ask and Resend ask it first; Cancel the request does not.
`familyLinks.ts` gets the link ready (`linkForSavedSetMenu`) and names the preview and the send
(`menuLinkSendAsk`); it posts no send of its own.

Not a send, left as they are: today's editor's Parent Experience (`beo-parent-experience-module.tsx`)
only copies the message and the links; the `wa.me` links (the Day-of view, the editor's WhatsApp
number, Party Details) open WhatsApp on the person's own device with nothing sent by the app; the
confirmation of the parent's own menu choices is the platform's answer to the parent's submit, not a
press in the BEO.

### 17.4 Checks

`apps/api/test/party-send-preview.test.ts` (each preview equals what its send then posts, text and
recipient; a preview writes nothing; the send's refusals; the fingerprint holds and moves);
`apps/oto-app/tests/party-send-preview.check.ts` (the relay, its fences, the guard: a changed
fingerprint refused, a matching one forwarded without it, none as before);
`apps/oto-app/tests/beo-send-window-ui.check.ts` (the record's window under jsdom: nothing posted
until Send, Cancel and Escape post nothing, Send once, the changed preview, the phone);
`tests/party-deposit-ui.check.ts` and `tests/beo-record-panes-ui.check.ts` walk their presses through
the window.

## 18. Light colour on the important details (SCRUM-1116, part 2)

The record was almost all black and grey. It now carries light tints, one meaning per colour, always
beside the words (a colour is never the only signal). Nothing on the two prints changes.

### 18.1 The tones (`client/src/components/beo/record/recordTones.ts`)

| Tone | Means | Tint | Edge | Words on it | Icon | Words on the tint |
|---|---|---|---|---|---|---|
| green | settled: paid, confirmed, complete, replies in | `#EAF6EE` | `#BCE0C7` | `#1B5E34` | `#2F7D4A` | 7.01:1 |
| amber | waiting, or needs a person: tentative, not recorded, not in yet, still to pay, asked and unpaid, link expired | `#FFF4DB` | `#EFD49A` | `#7A4600` | `#A0640A` | 7.11:1 |
| red | an allergy recorded, refused, a cancelled party (the record's own allergy red) | `#FFF1EF` | `#F3C7C1` | `#7A1209` | `#9B1B12` | 9.95:1 |
| grey | no information yet: no quote from the POS, POS not reachable, no deposit taken | `#F1F0EE` | `#DCD8D3` | `#575049` | `#6B6259` | 6.96:1 |
| neutral | a plain fact (When, Guests), its value in strong ink; who a message goes to | `#F2F5F9` | `#D7DFEA` | `#3A4657` | `#56657A` | 8.75:1 |

The record's ink (`#1D1D1B`) is 14.82:1 or more on every tint, ink-2 (`#4A433D`) 8.53:1 or more, muted
(`#6B6259`) 5.24:1 or more (`RECORD_TONE_CONTRAST`, measured again by
`tests/beo-record-tones.check.ts`). Each part keeps its dot colour as a light band on its heading with
the dot's colour as the left edge (`PART_BAND_FILL`: Event `#FAF0F5`, Food & Drinks `#EEF4FA`,
Programme `#F4F2FB`, Notes `#F8F4EB`, Money `#F3F2F1`; Family links, with no dot, the record's subtle
`#F6F3EF` with its line as the edge), the phone's part pages the same on their bar.

The style sheet is a string rendered once beside the record's own (`BeoRecord.tsx`,
`BeoRecordReadOnly.tsx`) and inside the send and copy windows' (`sendWindowStyles.ts`, so the
windows read the same over today's editor). Every rule is under `.beo-rec` or `.beo-send`. Classes:
`.br-chip` with `.br-tone-<tone>` (a short state; `.br-chip-wrap` for two lines, `.br-chip-amount` for
a figure at the size of its words), `.br-note` (a note box with its icon), `.br-strong` (a value in
strong ink), `.br-cell-tile` (a key fact's tile), `.br-part-band` (a part's heading), `.br-tick` (✓).
`Tone.tsx` draws them: `Chip`, `Note`, `NoteIcon`, `StrongTimes`.

### 18.2 Where the tone is decided (models) and drawn

The tone is decided beside the words, so a screen built later colours the same fact the same way:

| Model | Field | Rule |
|---|---|---|
| `recordModel.headerOf` | `state: { words, tone }`, `rest` (`status` unchanged) | `partyStatusToneOf(value, name)`: cancelled red; tentative, pending, an enquiry, on hold amber; confirmed, upcoming, booked, completed green; else (In progress) neutral. The park's own status names are read too |
| `recordModel.summaryOf` | `SummaryCell.tone` | When, Guests neutral; Allergy red recorded, amber none ("Not recorded · Ask the family"), never green; Deposit green paid, amber asked by a link and unpaid, its newest link expired, or the BEO asking one ("The BEO asks ฿3,000"), grey none taken or no figure; Still to pay amber owed, green nothing owed ("Paid", or ฿0), grey no figure |
| `recordModel.moneyCellsOf` | no quote | the cells say "No quote from the POS" / "Why: see Money" (`NO_QUOTE_WHY`), never the POS's long reason cut; a narrow cell (`upright`, `phone`) "No POS quote"; the reason is in the cell's spoken words and whole in Money's note. Not billed at the POS: "Not at the POS" / "Not billed there" narrow. The deposit has a short line in every state ("Link sent 23 Nov", "Link expired", "BEO asks ฿3,000", "None taken yet"). SCRUM-1167: with no figures from a platform that answered (no quote, a park not linked, no POS set up, not billed there) a deposit the party holds (`heldDepositSatangOf`: the BEO's one deposit, or link and POS together when that is more) fills the Deposit cell in a quote's words and green ("฿2,500 paid" / "2 Dec · recorded in the BEO", "2 Dec · in the BEO" narrow, and on a phone's overview where the park types its deposits: `PhoneRecord`); Still to pay keeps its no-figure words, never ฿0 or "Paid"; before the POS answers both read "Reading the POS…", and a platform not reached "POS not reachable" as before (D31: never a figure of the app's own in its place; its deposit reading is down with it, so where a deposit came from could not be said) |
| `recordModel.markerToneOf` | the list's markers | "1 open", "2 to check" amber (a small pill); ✓ green; Changed and none untinted |
| `paneModel.ReadRow` | `tone`, `strong` | a required value not set (the attention dot's rows) an amber "Not set"; When and Guests in strong ink |
| `paneModel.allergyLineOf` | `tone` | red recorded; amber none ("No allergy recorded. Ask the family.", grey before), never green |
| `paneModel.foodPaneOf` | `kids.setMenuParts`, `adults.lineTone` | the family's set-menu choices green when in, amber while waiting (`setMenu` unchanged); adults' food not chosen an amber note |
| `paneModel.moneyPaneOf` | `MoneyRow.tone`, `state`; `DepositLink.chipTone`; `AdditionalBill.chipTone` | as the cells; a figure drawn as a chip of the row's tone, with no figure a short state ("Asked ฿3,000", "Link expired"), with neither the words (grey "POS not reachable"); SCRUM-1167: a deposit the party holds with no figures (but for a platform not reached) is the Deposit row of a quote ("Paid 2 Dec, recorded in the BEO", the shares when it came from two, a green ฿2,500), Still to pay and the note keep the reason whole, the button is "Ask for another payment by link"; the link: paid green, asked, overdue, expired amber, not made (`gateway_refused`) red, cancelled or closed grey (`depositLinkToneOf`); an open additional bill amber, a paid one green |
| `paneModel.menuChoicesToneOf`, `rsvpToneOf` | Family links | choices in green, not in yet amber, no set menu untinted; RSVP replies green, none amber |

Drawn as the model says, on the record at every width, the phone's overview and pages, and the
read-only Party Details. The key facts keep their heights (88 wide, 80 on a tablet, 72 on a phone):
each fact is a tile inside its cell, white between the tiles. On a landscape tablet the two money
cells are the narrow columns and take their short lines. In the parts: the header's status a chip
beside the kind ("Birthday party [Confirmed] · Booked from the inbox, 22 Nov · Saved 15:42"; on a
phone the chip leads, no dot after it); a choice not made and an extra with no price amber (red
before, BUILD_PLAN 4.9: the owner's colour rule moves "not in yet" to amber); the no-quote reason, the
BEO's asked deposit and adults' food not chosen in note boxes; served times in strong ink.

In the windows: who a message goes to on the neutral tint; a deposit's amount an amber chip; the
part made on Send marked amber; "This changed since you looked. Look again." and an answer that never
came amber notes; a refusal of the preview a red note; "Nothing is sent" (copy) a neutral note.

### 18.3 Checks

`apps/oto-app/tests/beo-record-tones.check.ts` (pure: the contrast table measured, the rules
scoped, each state's tone from the models); the record's screen checks read the tones on screen
(`beo-record-ui`, `beo-record-layouts-ui`, `beo-record-panes-ui`, `beo-send-window-ui`), and
`beo-record-view` and `beo-record-panes` hold the models' new fields; `apps/api/test/s1094-beo-record-review.test.ts`
pins the allergy line's amber. SCRUM-1167: `tests/beo-typed-deposit.check.ts` (the deposit with no quote: typed, at
the POS, by link, two shares, each equal to the same party with a quote; Still to pay's words; every no-figure
state; the steps' summary; no deposit unchanged) and `tests/beo-typed-deposit-ui.check.ts` (the same at 1440,
1180, 820 and 390, the read-only Party Details, both states of the setting).

### 18.4 The programme's tones (SCRUM-1127)

The Programme part and its Edit window landed after 18.1 to 18.3 and take the same five tones; no new
colour. Each state's tone is decided beside its words (paths under `client/src/components/beo/record/`):

| State | Words | Tone | Decided in | Drawn |
|---|---|---|---|---|
| An outside company's activity | "Outside company · not on the POS bill" ("Not on the POS bill" in the part when the company alone runs it) | neutral (a plain fact, never amber or red) | `programmeRead.ts` `programmeMarkToneOf` (`ProgrammeRow.markTone`); `windows/programmeWindowModel.ts` (`WindowRow.subParts`, `chosenSourceOf`) | a chip inside its line |
| A show on the POS bill | "On the POS bill ฿1,500" | green (settled with the POS) | the same | a chip inside its line |
| An older typed row that looks like a repeat | "Looks like a repeat of "Cake moment"" (in the window it leads its line) | amber (a person decides) | the same; `PROGRAMME_STATE_TONES.repeat` | a chip; the chosen moment's question an amber note box, Keep both and Remove this one as they are |
| The same moment offered (Add, and the server's refusal at Save) | "This is already "Cake moment" at 16:00. Add your words to it?" | amber | `PROGRAMME_STATE_TONES.sameMoment` | an amber note box with its icon, its two answers as they are |
| An activity with no time, or no name | "Time not set", "Name not set" | amber | `programmeNotSetOf` (`ProgrammeRow.notSet`, `WindowRow.subParts`) | a chip leading its line |
| A row the BEO makes | its source ("Cake time, in Food & Drinks"), its words | none: quiet | — | muted, its small icon in the part |
| "Added by hand · not charged", "Hidden from the print", a note, "Typed on the timeline" | as they are | none | — | plain words |
| Times and counts | "14:45", "2 × Party Host", "10 moments" | strong ink; the party's end plain | `ProgrammeRow.end`, `WindowRow.end` | `StrongTimes` with `counts` |
| An edit window's banner (every window: the frame) | "Changed by … at …"; a refusal; what Load the newest kept; a Save that never reached the app or a read that never came; a question answered no; the question before a Save | amber; red; neutral; amber; neutral; amber | `windows/windowBanner.ts` `windowBannerToneOf`, `WINDOW_QUESTION_TONE` | the tint across the window, the note's icon before the words |
| The Food & Drinks window's set-menu banner | "Set menu: … · waiting for the family's choices" with Send the menu link | green once the choices are in; amber while waiting or with no set menu chosen | `paneModel.ts` `setMenuBannerToneOf` | the tint across the whole row, the button inside it |

"Who runs it" left empty takes no tint: the plan marks only an activity's time as required (the
attention dot, `attentionOf`). A chip inside a line (`Chip line`, `.br-chip-line`) is drawn inline at the
line's own 18 px (in a window row, whose one line is cut at its end, it cuts its own words and keeps its
edge), so no row grows and no window scrolls more: measured before and after at 1440, 1024 and 820, the
window's rows stay 50 high and its body as tall; in the part only an activity's "Not set" adds its own
line (`docs/qa/proof-2026-12-02/SCRUM-1127/local/`). The table of 18.1 gains `accent`, the coral
words of a text button on each tint (green 5.92, amber 6.01, red 5.97, grey 5.77, neutral 6.01:1), for
the answers in the amber boxes, a banner's Load the newest and the set-menu banner's button. The phone and
Party Details draw the part as the record does. The Day-of view and the two prints do not change.

**The record's small fixes (SCRUM-1127, part 2; the set-menu banner is in the table above).** An expired, failed or cancelled payment link says
to press the button of the screen it is shown on: the older editor's "Request deposit"
(`REQUEST_DEPOSIT_BUTTON`, `shared/partyDeposit.ts`, read by its button too), the record's "Ask for the
deposit by link", or "Ask for another payment by link" once a deposit is paid (`RECORD_ASK_*_BUTTON`,
`paneModel.ts`, read by the button as `askLabel`). Money's figure column grows with its figure at every
width (`minmax(120px, max-content)`; the breakdown's `minmax(96px, max-content)` on a phone).

Checks: `tests/beo-record-tones.check.ts` (17: each state's tone and the words on it at 4.5:1, the part's
marks, the banners, the set-menu banner, the line's height), `beo-programme-window.check.ts` (12),
`beo-programme-window-ui.check.ts` (10), `beo-record-panes.check.ts` (24), `beo-record-panes-ui.check.ts`
(12: the programme's tones and Money at 1440, 820 and 390), `beo-food-window-ui.check.ts`,
`party-deposit-ui.check.ts`.

---

## 19. AI Fill: times and outside shows in their place (story G, G1 to G4; SCRUM-1099)

2 December 2026. What story G's reads (G1, the form read; G2, the resolver) give the review and
the approval, for G3 (approval) and G4 (the review and Fetch from chat). The plan is
`BUILD_PLAN.md` 2.5 (D6, D8, D22, D23, D28, D29), 2.3 and 2.2; the ten check chats and today's
answers to them are `AI_FILL_TEN_CHATS.md`. Nothing is written by a read: the review shows the
proposal and the approval writes it, as before.

| What | Where |
|---|---|
| The chat's clock: a plain time, a range's start (its end apart), Thai and Russian ranges, 12-hour where asked | `shared/beoClock.ts` `chatClockOf` |
| The form read's new fields and their required-fields lines | `server/lib/aiFill.ts` `BeoFillSchema` (`event.kidsFoodTime`, `event.adultsFoodTime`, `event.barServiceTime`, `event.allergies`, `kitchenPlan.adultsMode`, `shows[]`) |
| Where a moment's words stand in a step (the same-moment word list, EN, TH, RU) | `shared/beoSameMoment.ts` `momentWordsIn` |
| Each timed step put in its place | `server/lib/beoCatalogueFill.ts` `placeStep`, `stepWordsBeside`, `joinWords` |
| The proposal's new keys | `shared/beoAiFill.ts` (`BeoAiProposal`, `BeoAiDetails`) |
| The checks | `tests/beo-fill-times.check.ts` (no database) |

### 19.1 The proposal's new keys

| Key | What it holds | For |
|---|---|---|
| `details.activities[]` | `{ name, time, from }`: a moment of the chat's own that no field holds (a piñata, goody bags, a show's step at another time with words of its own), the chat's words as its name (200 characters at most) | G3 writes each as an activity of the programme (sent as the approval body's `details.programmeActivities`, 19.4), never a typed timeline row; G4 shows them as activity rows to keep or leave out |
| `details.stepWords[]` | `{ key, time, words, from }`: the chat's words on a moment the BEO makes, by the programme's key (`setup_ready`, `guests_arrive`, `bar_service`, `kids_food`, `adults_food`, `cake`, `party_end`), one entry per key, 500 characters at most | G3 writes them to `beo_timeline_step_words` (the programme's `words[]`), on a key whose words are empty or with the person's tick; G4 shows them on their moment |
| `details.timeline[]` | **Always empty now** (D22: no new typed rows); kept so a review opened before the release still reads | G3 and G4 retire the typed-row path, Load into Editor's direct posting included (`beo-event-editor.tsx:2202-2224`) |
| `entertainment[].outsideCompany` | `true` when the chat says an outside company runs the show or the family books it; such a show is never matched to the park's list (`templateId` null, `notInCatalogue` true), so it never reaches the POS bill | G3: every `notInCatalogue` show becomes an activity marked Outside company (D28), never Special Requests text; G4: "Add as an activity · Outside company" |
| `entertainment[].note` | The chat's other words about the show, and "until 16:15" for a range's end or a step saying the show ends | G3: the activity's note (500 characters) |
| `entertainment[].timeFrom` | The line of the step that gave a show with no time its time (absent when the show gave its own) | The question rule leaves that time out on its own |
| `cake.timeFrom` | The same for the cake's time | as above |
| `adultsMode` | `{ value: "own" \| "same" \| "none", said, from }` only when the chat says so (D6); absent is **not chosen**, never "Same as kids" | G3 stores the mode asked (`withAdultsModeStored`), and with none leaves the stored mode (a new party's `unset`); G4 shows it, empty when absent |

The activity row's counts gain `activities`, `stepWords` and `outsideCompany` (each only when not
zero); `timeline` stays, and is now 0.

### 19.2 The rules of `placeStep`, in order

1. A setup task before the party is the setup plan's: nothing more (SCRUM-946).
2. A step naming a show of the proposal (its name or the chat's words, accents aside: "Piñata" is
   "Pinata") is that show's: a show with no time takes the step's time (`timeFrom`); at the show's
   time, or naming nothing but the show, it adds nothing; saying the show ends after it, it adds
   "until HH:MM" to the show's note. A step that names no moment of the BEO, calls itself a show
   (show, magician, animator, face painting, โชว์, มายากล, аниматор, фокусник, …) or shares a word
   with one, is the one show at its minute (the ten chats: the model wrote "15:00 Magician
   performance" beside "A magician from an outside company", and a Thai show's step in English).
3. The party's start or end said alone at its time ("Party starts", "Event ends"): nothing more.
4. A step naming a moment the BEO makes (`momentWordsIn`; "Lunch for the adults" is the adults'
   food; a step saying nothing but a dish of the menus is the kids' food; a cake the party has none
   of, "NONE", is no moment), in this order:
   - at the party's end, naming the end: its other words on Party ends ("17:00 Party ends / bar
     closes" gives "bar closes"; what closes then is no service time);
   - naming a field of Food & Drinks that has no time yet (setup ready, drinks, kids' or adults'
     food, cake; never the party's start or end): the step's time goes in it, with the step's line,
     and its other words on that moment, the words of another moment at that minute aside ("15:00
     welcome drinks" at a 15:00 start is the drinks at 15:00, with no words);
   - a moment at the step's own time: its other words on it ("guests arrive, photos at the photo
     zone" gives Guests arrive "photos at the photo zone").
5. A step naming nothing but one moment the BEO makes, at another time than that moment holds, is
   that moment's and never a second row (the review's finding; the sales team's report P12: "15:15
   Kids' food served" beside the kids' food at 15:00). A field of Food & Drinks the read gives no
   time (only the BEO holds one: the form's own read, Load into Editor, the review's fallback) takes
   the step's time, shown in that field; one the read timed already keeps its time ("16:00 Drinks"
   beside drinks at 14:15 adds nothing); the party's start and end are the Event's, never moved.
6. Anything else is an activity proposal: a moment of its own (a piñata), or a step with words of
   its own at another time than the moment it names ("16:00 Drinks and a toast for the parents").

`detailsFromFill` places the conversation's activity proposals once more against what the BEO
holds (at the BEO's own start, "Welcome and photos" is words on Guests arrive), and the ruling
message's own steps only when the conversation's read gave none, as before. The form read's food
and drinks times, the time of a show the conversation named without one, the adults' food and the
allergies fill only what the conversation's read left empty; the form read's shows are never added
as shows of their own (only the conversation's read matches the park's list). An Activities wish
that only names the shows and activities proposed ("Treasure hunt at 16:15") is dropped as their
repeat. The question rule (SCRUM-1035) runs over every new key: a step the team only asked about
moves no time, proposes no activity and puts no words.

### 19.3 Decisions taken while building (where the plan left room)

1. **An outside company is read from the chat's words**, not only from a show missing from the
   park's list: the "before" run matched "Face painting 15:00-16:00 by an outside company" to the
   park's own Face painting (C10), which approval would have put on the POS bill. The read's
   `outsideCompany` overrides a match; staff still see the show and decide in the review.
2. **A new field of the form read that is no time is left out**, never fatal; the old fields keep
   SCRUM-660's strictness ("2pm" still makes the read unreadable), so an answer that read before
   reads the same.
3. **The pinned SCRUM-829 sentence stays** ("The adults eat what the kids eat unless the message
   says otherwise"): it shapes the lists; a new sentence beside it asks the mode, "same" only when
   said (D6). The model is never told to assume the mode.
4. **Words on a moment are what is left of the step** once the moment's own words, joining words and
   its time at either end are taken out; nothing left, no words. Two steps on one moment join theirs.
5. **A show's end goes in its note** ("until 16:15"): an activity holds one time.

### 19.4 The approval (G3): `POST /api/events/:eventId/beo/ai-fill/approve`

Same route, same guards (managers; the review's `expectedState`; every id checked again; one
transaction under the BEO's lock). The body (`BeoAiApproveBodySchema`, strict) takes these keys
beside the ones before:

| Key | Takes | Writes |
|---|---|---|
| `entertainment[].outsideCompany` | `true` on a show with no `templateId` | the show as an activity of the programme (`beo_entertainment_items`) marked `outside_company`, its `time` and its `notes` (500 characters) as the activity's note; never a selection, so never on the POS bill (D28). It was Special Requests text ("entertainment and price unresolved") |
| `entertainment[].moveTime` | `true` | the person took the chat's time for an activity held by that name at another time |
| `adultsMode` | `own` / `same` / `none` | the kitchen plan's mode beside its switch (`menusWithAdultsMode`): Own turns the switch on, Same and None turn it off (a billed and paid adults' line stays, SCRUM-1002). Absent: the stored mode stays, a new party's `unset` among them (D6) |
| `details.programmeActivities[]` | `{ name (200), time, moveTime? }` | activities at their time, no price, no people (D22). `details.activities` stays the Activities box's text |
| `details.stepWords[]` | `{ key (one of SAME_MOMENT_KEYS), words (500) }` | `beo_timeline_step_words`, only on a key with no words (D23) |
| `details.allergies` | text (4,000) | merged under `core_events.allergies_notes`: each line the box does not hold yet ("Allergy:", case and spacing aside), never replacing it (D8). The review sends only those lines |
| `details.timeline[]` | still taken (a review opened before the release) | never a typed row: each step is a `programmeActivities` entry |

`writeProgramme` (in the approval's transaction, after every field it writes, before its record):

1. Every show is an activity at its time: a show of the park's list beside its selection, as
   SCRUM-904 made its act; a show the list lacks marked Outside company with its note.
2. A moment of the chat's own (or a step of a review of before) that names a moment the BEO makes
   at its minute (`sameMomentOf` on the programme as the approval's own writes left it: "Birthday
   cake" at the cake's 16:00) is that moment's words, never a second row (D3's guard, its default).
3. An activity the programme holds by the same name (case and spacing aside) is not added again, so
   a second approval adds nothing: one with no time takes the chat's; one at another time keeps its
   own unless `moveTime`, and the answer says so: `notWritten.times: [{ name, chat, held }]` (the
   toast: "Not moved: Magician stays at 15:00 (the chat says 16:00)."). An Outside company mark and a
   note are added where it has none.
4. Words go only on a moment that has none; a moment holding other words keeps them:
   `notWritten.stepWords: [{ key, reason: "held" }]` ("Kept: the words already on Guests arrive.").
   A moment the party does not make yet (a cake with no type) keeps its words for when it does.

`written` gains `outsideShows`, `activities`, `activitiesAsWords`, `stepWords`, `timesMoved`,
`allergies`, `adultsMode` (each only when it happened; `entertainmentActs` as before);
`timelineLines` and `notWritten.timeline` are never set now. The `beo_ai_fill` record counts them
(`notWritten.times` as a count, `notWritten.stepWords` as keys): never a name, a note or a word.
After the commit the generator stores the rows the Day-of view ticks, as before.

`GET` of the review (`…/ai-fill/inbox`, `/api/ai/parse-beo`) answers `review.held`: `{ activities:
[{ name, time, outsideCompany }], stepWords: { <key>: words }, allergies, adultsMode }`
(`programmeHeldOf`; `adultsMode` as `adultsModeOf` reads the kitchen plan: own, same, none or
unset), so the review can offer a chat time beside a held one, show a moment's kept words, and offer
the chat's adults' food beside another the BEO holds.

### 19.5 The review, Fetch from chat and Load into Editor (G4)

Today's review window (R3), on today's screens:

- **Food & Drinks** (the "Kitchen Plan" section): an **Allergies** row (the box as held, the chat's
  new lines under it, "Added to the party's Allergies box. Nothing already there is taken away.");
  an **Adults' menu** row (Own menu / Same as kids / No adults' food, "Not chosen" when the chat
  does not say, and then nothing is sent). When the BEO holds another mode chosen already, the row
  opens "Not chosen" (the BEO's stays, nothing is sent) with the offer "AI suggests Same as kids, now
  Own menu. Tick to change it to Same as kids; unticked, it stays Own menu." (the review's finding:
  approved as it opened, a chat's "Same as kids" turned the switch off and dropped the adults' own
  dishes staff typed); the **Kids' food, Adults' food and Bar service** time rows always, empty when
  the chat gives none (D29).
- **Entertainment:** a show the list lacks reads "Outside company", "Activity at" its time, a Note
  box, and is kept with **Add as an activity · Outside company** or left out. Any show or activity
  whose name the programme holds at another time shows the offer "AI suggests 16:00, now 15:00.
  Tick to move it to 16:00; unticked, it stays at 15:00." (D27).
- **Programme** (in place of "Timeline"): the activity rows (time, name, remove) and the words rows
  (the moment's name, the words, remove; a moment with words of the team's shows them as kept). No
  typed step row.
- **Special requests** hold no allergy, nor a request that only says an allergy again.

**Fetch from chat** offers the allergies beside the Allergies box (`allergiesNotes`, each line on
its own, written with Save) and lists to read, never applies (D30), under "Programme": an activity
the chat names (`16:30 Piñata`), words on a moment (`Words on Guests arrive`), and a time offered for
an activity held at another time ("AI suggests 16:00, now 15:00 for Magician"). An unlisted show is
listed as "· Outside company".

**Load into Editor** (the fallback that fills the side sheet from the form read): the server answers
`fill.placed` (`placedFromFill`, only when something is placed) with the form read's steps put in
their place by `placeStep`: `times` (a food or bar time, the setup's ready-by, the cake's time an
empty field takes), `shows`, `activities`, `stepWords`. Load into Editor puts the times and the
allergies (merged into the box's value) in the form, and holds the shows, the activities and the
words for the form's Save (BUILD_PLAN 2.5 retires its direct posting; the review's finding): Load
into Editor itself writes nothing, and its toast says "The programme takes … when you save." The
form's Save writes the BEO first, then the held programme through one `PUT …/beo/programme`
(`client/src/lib/beo-load-programme.ts`): new activities with ids minted on the device
(`keepAsActivity`), words only on a moment with none; an activity the plan holds is not sent again,
and a second Load's are joined to the first's. Closed without Save, nothing is written. Nothing is
posted as a typed timeline row; the SCRUM-1092 filter for those rows is gone. A show with no time,
and words for a moment not on the programme yet, are named in the Save's toast.

### 19.6 Decisions taken while building G3 and G4 (where the plan left room)

1. **Every show the list lacks is an outside company's** (D28 reads "a show not on the park's list
   becomes an activity marked Outside company"), whether the chat said so or not: the park neither
   runs nor charges it. Staff still keep or leave it out.
2. **The approval's guard against a second row is the programme's own** (D3, its default "add these
   words"), applied to the chat's moments and to steps of a review of before, not to the shows.
3. **No `moveTime`, no move:** a chat time for an activity held at another time is never applied
   by the approval unless the person ticked it; the answer names each one not moved.
4. **The review sends only the allergy lines the box lacks**, and the server merges them under what
   the box holds at the approval: a line removed meanwhile does not come back, a long box is never
   cut.
5. **Load into Editor writes the programme with the form's Save**, never at once (changed by the
   review: BUILD_PLAN 2.5, approved on 1 December, retires Load into Editor's direct posting, and the
   SCRUM-660 finding prescribed exactly this). The SCRUM-660 finding is a pin now.
6. **Words for a moment the party does not make yet are kept** for when it does (a cake with no
   type); the programme route itself refuses those, the approval writes them by the seven moment
   keys only.

### 19.7 What the client lane connects

Nothing of G is needed by the new record page to work: AI Fill runs from today's editor (the
side sheet over the record, More → "Edit in the older BEO form", and the inbox's `fill=inbox`).
**The one thing to add:** the record's More menu item "AI Fill" (R8, MINIMAL_BRIEF 2.7; the
comment in `record/BeoRecord.tsx` says it comes with story G) opening today's editor with AI Fill,
as `fill=inbox` does now (`setOlderForm({ autoFill: "inbox" })` for a party booked from the Inbox,
else the editor's AI Fill paste box). On close, the record's own `refresh` already reads the party
again (programme, allergy, food times).

### 19.8 The wording guards (SCRUM-1127)

3 December 2026. The staging proof of story G placed every value in its place and left three points
of wording (`AI_FILL_TEN_CHATS.md` section 4, "What reads oddly"). The instruction asks the model for
them (the form read's `shows[].name` and `note`, the Shows rule of the built-in advice; the
conversation read's new `entertainment[].name`, a show's short name beside `said`, which stays the
chat's own words and its quote); whatever the model or a park's saved format does, the guards hold
them after the answer, in `server/lib/beoFillWording.ts` (`withProgrammeWording`), run once in
`runBeoFill` after the question rule and every rule of placing, and in `placedFromFill` for Load into
Editor (no quote there). They move nothing: no value changes its field, its key, its time or whether
it is an outside company's; no row, time or value is added; nothing is sent. In this order:

1. **(b) The note against the chat's name.** A part of a show's or an activity's note (the parts are
   what "; " joins) that, with case, spacing, punctuation and joining words (EN, TH, RU) set aside,
   says nothing beyond the name as the chat gave it and its time (in any form the reader accepts;
   "Outside company" too, on a show the list lacks: the company's words whole, never "outside" or
   "ภายนอก" alone, which may say where) is left out, and so is a part that says nothing
   the note's earlier parts did not ("с 15:30 до 16:15; until 16:15" keeps the first). A part that
   ends on its field's own time said again loses that time and the words that only lead to it
   ("from ZZ TEST Magic Co performs at 15:00" is "from ZZ TEST Magic Co", "… в 16:00", "… เวลา
   15.30 น."); a time that ends a range ("с 15:30 до 16:15", "15:00-16:00") or a time inside the
   words stays (`withoutRestatedTime`; added after the staging run of 3 December, where the read's
   short name left "performs at 15:00" at the end of the magician's note).
2. **(a) A short name.** A show the park's list lacks, and an activity of the chat's own, named in
   more than four words or 24 characters keep the leading words up to the first break (a bracket, a
   quote that opens after a word, a comma or a dash, a time, a joining word: "from", "by", "for",
   "runs", "จาก", "สำหรับ", "เวลา" before a time, "от", "в"), at most four and never ending on a
   joining word, a leading "A", "An" or "The" aside, its first letter a capital;
   the rest leads the note, so nothing is dropped ("A magician from an outside company (…)" is
   "Magician", note "from an outside company (…)"; "Fun run for every child" is "Fun run", a closing
   quote is the name's own, "ช่วงเวลา" a word of its own). A show the conversation's read named in
   short itself keeps in its note what the chat's words for it (`said`) say beyond that name and its
   note: the rest after the name ("Фокусник ZZ TEST" is "ZZ TEST"), or the words whole when the name
   is in another language. A show of the park's list keeps the list's name.
   SCRUM-1131 (3 December 2026, the owner's ruling): a name AI Fill makes, the short name the guard produces or the read gives ("magician" on staging), starts with a capital letter (`capitalisedName`: the first letter only, by Unicode's case rules, leading digits, quotes and brackets skipped; Thai untouched; "DJ set", "iPad games" as they are), while a line kept as the family typed it ("a magic show", or a read's name that only repeats it, spacing and punctuation aside: "a magic show" beside "a magic show?") does not change.
3. **(b) again**, on the joined note, against the short name.
4. **(b) Words on a moment.** Words that say nothing beyond what Food & Drinks holds for that moment
   (its time; the dishes of that menu; for the cake its type in words, "the family's own", "from the
   park", "ลูกค้านำมาเอง", "торт свой", and its notes) are left out with their entry.
5. **(c) The quote.** The "chat says" quote of what story G places (a show, an activity, words on a
   moment, the kids', adults' and bar times, and the step that gave a show or the cake its time,
   `timeFrom`) must show the value's telling words: its main word (the longest, joining words aside)
   when the chat writes it (a show's, else that of the chat's own words for it, `said`), else its
   time (a show's own quote is judged without a time a step gave
   it; the quotes of before, such as the cake's own and the setup's ready-by, are as they were). One that does stands, narrowed to its one sentence that does when
   it spans several; one that does not is replaced by the one sentence of the value's own chat line
   that does (its clause when longer than 120 characters; of several with the word, the one with
   the time too), else left out: never a quote of another topic. A full stop after Thai is an
   abbreviation ("16.30 น."), not a sentence's end.

An activity proposal now carries `note` (absent when none): the review shows it in a Note row under
the activity (`input-ai-review-activity-note`), the approval body's `programmeActivities[].note`
(500) writes it as the activity's note, and an activity that is a moment's words keeps it with its
name ("Drinks for the parents with a toast"), and the moment it names is found by its name and
note together, as by the long name before it was short ("Toast", note "for the grown-ups with lemonade
at the bar", is the drinks' words at their minute); Load into Editor's `placed.activities[].note` rides
to the programme's one Save. Checks: `tests/beo-fill-wording.check.ts` (no database: each guard with
the ten chats' staging cases in English, Thai and Russian, and that nothing is placed elsewhere),
`tests/beo-fill-approve-places.check.ts` (the note through the review, the approval and Load into
Editor). Not caught by the guards: the model's English for a Thai or Russian chat's dishes ("pizza
and french fries" beside "пицца, картошка фри") stays as words, its quote the line with its time.

### 19.9 One read, two faces: the engine (SCRUM-1170)

4 December 2026. Sections 19.1 to 19.8 describe two reads (the form read and the conversation's
read) and their prompts. **There is one read now**; what the review and the approval do with a
read (19.2, 19.4, 19.8) stands. What changed, for the client lane:

| What | Where |
|---|---|
| The one map of what AI Fill may fill: 31 one-value fields, 15 kinds of line, 6 notes boxes, and the fields it does not fill with why | `shared/beoFillFields.ts` (`BEO_FILL_FIELDS`, `BEO_FILL_SECTIONS`, `BEO_FILL_NOTE_BOXES`, `BEO_FILL_NOT_FILLED`) |
| The answer structure the API enforces, and what the model is told, both generated from the map | `beoFillAnswerSchema()`, `beoFillFieldsBrief()` |
| The instruction, the park's lists with short ids and prices, the read with its one retry, the answer checked against the lists | `server/lib/beoFillEngine.ts` (`FILL_INSTRUCTION`, `fillListsOf`, `readFill`, `rawOfFillAnswer`, `proposalOfFill`) |
| The model call: structured outputs, fast mode with a fallback, the instruction and lists cached | `server/lib/anthropic.ts` (`aiStructured`, `FILL_AI_MODEL`, `FILL_AI_SPEED`) |
| The checks | `tests/beo-fill-engine.check.ts` (30, no model, no database) with `tests/fixtures/ai-fill/` |

**The face.** The Inbox's route always reads a CONVERSATION (only what was agreed; SCRUM-1035's
question rule stays). A pasted text is a CONFIRMATION (read line by line, everything filled, no
question rule) unless the text has turns with speakers (`fillModeOf`), then it is a conversation
read as one line, as a pasted message was before.

**The routes' answers.** `POST /api/ai/parse-beo` answers `{ proposals, review }` only, and needs
the party (`eventId`; 404 without). `POST …/ai-fill/inbox` answers `source`, `chat`, `review` and
`fill: { proposals, event?: { internalStaffNotes } }` (the confirmation for Final Message to Parent
while the form's is empty). **No free-text fill is answered any more** (`fill.event.childName`,
`kitchenPlan`, `placed` and the rest are gone), so "Load into Editor instead" has nothing to load:
the review is the one way out. A read that fails twice answers `502 { message, reason }` with
`reason` one of `cut`, `refused`, `unreadable`, `model_error` (503 `not_configured`); never a
preview, never half a fill.

**New keys of `review` and `review.proposal`** (`shared/beoAiFill.ts`; each absent when there is none):

| Key | What it holds | For |
|---|---|---|
| `review.read` | `{ mode, seconds, lines[] }`; `lines` only for a confirmation: `{ n, text, placed, rest?, of? }` | the review's first line: every line is `placed` or called a `heading`, `greeting` or `repeat`: "Everything in the message was placed"; else list the lines that are neither, with "Put in notes" |
| `proposal.extras[]` | `{ name, quantity, unitPrice, total, note?, line, from }`, baht as the text writes them; `unitPrice` null when the text gives only a total for several | the Event's "Add-ons and extras" as typed priced lines (tickets, a promotion, an extra guest, a table, a cake fee). **Nothing writes them yet** |
| `proposal.totals[]` | `{ of, amount, filled, differs, line, from }`, `of` one of `kids_table`, `adults_table`, `menu`, `charges`, `final`; `filled` the sum of the lines filled, null where none sums to it | show a total that `differs` beside what was filled, never correct it |
| `proposal.depositRead` | `{ amount, date, paid, at: "typed" \| "pos", typed, notice, from }` | `typed` true: send the approval `typedDeposit: { amountThb, date }`. `notice` is the review's line where the POS takes deposits, or where the text names no amount |
| `proposal.packageNotOffered` | `{ name, price, words, from }`, `words` "This branch does not offer Birthday Package 20,900"; the line is also in `otherLines` | say it plainly; the line is kept as a "not in the catalogue" line |
| `proposal.parkNamed` | the park the text names, as written | compare with the party's park |
| `menuLines[].audience` | `kids`, `adults` or `everyone` on a bar line | the record's "who it is for" (not written by the approval yet) |
| `entertainment[].chatTotal` | `{ amount, quantity }`: the text's own total for a paid show ("Make & Take for 14 children: 1,400") | the show's price on the bill when it differs from the list's price for one |

**A line the park's list lacks is a typed line, kept:** a `menuLines` entry with `notInMenu: true`
carries its name, count and the text's price; the approval body already writes it when it is
sent, so the review should send it by default instead of waiting for "Keep as a free line". A
show the list lacks carries `outsideCompany` only when the text says an outside company runs it;
the approval now marks the activity "Outside company" only when the body's `outsideCompany` is
true (19.6's decision 1 is replaced).

**The approval body** (`BeoAiApproveBodySchema`) takes `typedDeposit: { amountThb, date }`: written
as the party's deposit in every place the app keeps one, by the Save's rule
(`server/lib/depositSaveGuard.ts`), only at a park where "The POS takes deposits here" is off;
where it is on, nothing is typed and the answer's `notWritten.deposit` has `reason: "pos"`.
`deposit.paid` (a chat's claim) stays informational.

**Settings.** The five AI settings are read by nothing of AI Fill or the event assistant (the rows
stay stored). `GET /api/ai/available-models` and the settings screen's editors are the client
lane's to remove; the payroll's clause reader still reads the stored model.

## 20. The Programme part and its window (story D's D4; SCRUM-1096)

2 December 2026. D4, the client lane: the record's Programme part reads the one list of section 13 and
its Edit opens the Programme window (board `C-Programme`), on the frame of section 16, with one Save
through `PUT …/beo/programme` (13.3). Every part with an Edit now has its window; today's side sheet is
reached from More's "Edit in the older BEO form" (R9) until K4. Paths are relative to
`apps/oto-app/client/src/components/beo/record/` unless they start with `apps/`, `tests/` or `shared/`.

| What | Where |
|---|---|
| The part's reader of the one list | `programmeRead.ts` (`programmeReadOf({ beo, programme, till })`, `madeRowSourcesOf`, `posShowAmountOf`, `isBilledShow`, `repeatWords`, `isProgramme`); the pane reads `GET …/beo/programme` under `programmeReadKey(eventId)` (`RecordContext.tsx`), inside the BEO's prefix, so every Save's `refresh()` reads it again |
| What the window holds and sends, pure | `windows/programmeWindowModel.ts` (`programmeDraftOf`, `windowRowsOf`, `addMoment`, `addWordsToMoment`, `programmeBodyOf`, `programmeRefusalOf`, `programmeRefusalOfAnswer`, the `with…` changes) |
| The window | `windows/ProgrammeWindow.tsx`, named `programme: ProgrammeWindow` in `windows/index.tsx`; not on a phone (D3) |
| The frame's three new hooks | `windows/usePartWindow.ts`: `versionsOf` (a window that opens on a read of its own), `loadNewestOf` (its own "Load the newest"), `onRefused` (a refusal the window answers itself) |
| The checks | `tests/beo-programme-window.check.ts` (pure, 10), `tests/beo-programme-window-ui.check.ts` (jsdom, 9); the record's checks that changed with it: `beo-record-panes`, `beo-record-panes-ui`, `beo-record-layouts-ui`, `beo-record-ui`, `beo-event-window-ui`; the house reviews `apps/api/test/s1096-beo-programme-review.test.ts` (the D4 pins and two findings), `s1095` (its D4 finding is a pin now), `s1094` (the reader's pin) |

### 20.1 The part

One row per moment, in the list's order: Party ends from the end time; food and drinks at one minute one
row ("Food and drinks: kids' menu, bar"), its source "Kids' menu time and bar time, in Food & Drinks"; a
row's words after what the BEO says of it ("Own cake: Candles · Birthday cake"); an activity's people or
"Outside company"; a show on the POS bill "On the POS bill ฿1,500" with the POS's own amount (none when the
POS names no line, never the app's figure); an older typed row "Typed on the timeline" with "Looks like a
repeat of "Cake moment"" when it is one (D24). A row with no time is shown only when the programme is its
home (an activity, a typed row, a show on the bill with no activity). "N moments are hidden from the print"
counts the list's `hidden`. The older Activities box stays read-only under "From older boxes" (BUILD_PLAN 1.2).

### 20.2 The window (board `C-Programme`; 1088 wide, `tall`)

- **Opens on a read of its own:** `GET …/beo/programme` afresh as it opens, the window seeded once from it
  with that read's `version` and `partVersions` (read before its rows, section 1). "Load the newest" reads
  the list again and keeps the person's changes on top (16.2's merge: activities by id, words and hidden
  rows key by key).
- **Left, the one list:** Time · Moment · Who runs it; a time box on an activity and on a row the BEO
  makes from a Food & Drinks field (a joined row moves as one: each of its keys); Guests arrive and Party
  ends show their time fixed (Event's); a row hidden stays in its place, "Hidden from the print". A time
  box gives its time to the draft when it is left ("1630" reads 16:30), so a row moves once; emptying the
  box of a row the BEO makes does nothing (its time is taken away through "Hide or remove…").
- **Add to the programme:** a time, what happens, who runs it (staff by name, a role with its number 1, or
  "Outside company"), Add. The new row's id is made on the device (`crypto.randomUUID()`) as either box is
  first typed in, and taken by the press: Enter and a click, a double press, a retry or a Save sent again
  carry the same id, so the server stores it once (13.3). Checked first: "Type a time, for example
  15:00.", "Type what happens.", the same activity at its minute ("Already in the plan: 15:00 Magician.
  Nothing was added."), then the same moment.
- **The same moment (D3):** a name the shared word list (`shared/beoSameMoment.ts`) reads as a row the BEO
  makes at that minute shows "This is already “Cake moment” at 16:00. Add your words to it?" with **Add
  these words to “Cake moment”** (no row; the words added after the member's own, ", ") and **Keep as its
  own activity** (`keepAsActivity`). In a joined row the member it names ("Drinks"). The server's own
  `BEO_PROGRAMME_SAME_MOMENT` at Save shows the same offer at the top of the body and sends the Save again
  with the answer; `BEO_PROGRAMME_ALREADY_IN_PLAN` drops the new row and shows its words.
- **Right, the chosen moment:** an activity's Name, Who runs it (chips; a role's number with − and +; "Add
  staff or a role…"), "Outside company · not on the POS bill", "Note for the hosts", **Hide on the print** /
  **Show on the print again**, **Remove…** (asks). A row the BEO makes: "Words for this moment" (a joined
  row: one box per member, "Words for “Drinks”"), **Hide or remove…** asking "The drinks are still planned
  for 14:30. Hide the row on the print only, or remove the time?" (Hide on the print only · Remove the time
  · Cancel). Guests arrive and Party ends: "The party's start. Change it in Event, where moving the start
  offers to move the whole plan." An older typed row: "Looks like a repeat of "Cake moment". Both are
  printed until one is removed." Keep both · Remove this one (`removeRows`).
- **A show on the POS bill (D26 B):** no Name box, no Remove, no outside-company switch; "Charged on the POS
  bill. Its charge is changed at the POS, so it is not removed here." Its time, people and note may change
  (the board draws them). A show on the bill with no activity is wholly read-only. No price, amount or
  deposit is ever in the body.
- **The Save:** 13.3's body, the version and only what changed; a new activity whole under its id; a new
  time in `times` with `foodVersion`; hide and show only of keys the list held (a new row is removed, never
  hidden). Toast: "Saved. The print and the Day-of view use this programme now." Hint: "Saving updates the
  Staff BEO's programme and the Day-of view." (wide), "Every change is recorded with who made it."
  (tablets), as the boards write them.
- **Move the whole plan…** (header): opens the Event window, where moving the start asks D25's question;
  with unsaved changes it says to save or cancel first.

### 20.3 Decisions taken while building D4

1. **The window reads the list afresh as it opens**, not the part's cached read, so its versions are the
   newest; a Save over a change that landed meanwhile is refused, never written over.
2. **"Move the whole plan…" opens the Event window** (the board draws a stepper in this window): the move
   travels in the Event part's Save (16.5), and the Programme's route takes no start. A finding for the
   owner in s1096.
3. **A row the BEO makes holds words, not a person** (13.7 point 10): the board's "Who runs it" on Guests
   arrive is not offered there. A finding for the owner in s1096.
4. **A show on the POS bill keeps its time, people and note editable**, as the board draws it; its name
   (the bill's) and its removal are not. "Read-only" is the money (D26 B).
5. **Guests arrive and Party ends are not hidden from the window** (the board draws no Hide on them); one
   hidden before can be shown again.
6. **A person picked is named as the server names them once stored** (the nickname, else the full name),
   so a chip does not change its words after the Save.
7. **A refusal's banner spans the window**: the look item of 16.16's lane (the Money part's `.br-refused`
   narrowed it to 760 on a wide screen) is fixed in the frame's style, for every window.
8. **A stored activity is checked only in what the Save sends of it** (the D5 review): the side sheet's
   "Add Act" stores an activity with no name at once, and an older party may keep one. The window says it
   as every reader does ("Entertainment") and never refuses a Save that does not touch it ("An activity has
   no name" blocked every Save of such a party, words on Guests arrive included). A name typed or emptied
   here, and a new activity, are checked as before. The frame hands `refusalOf` the window's seed.

### 20.4 Looked at

Chrome (the record built for the browser with every answer local and invented, the record's own fonts) at
1440 × 900, 1180 × 820 and 820 × 1180: the window 1088 × 868 centred on a wide screen, 1132 × 772 on a
landscape tablet, 788 × 1148 on an upright one (the list and the chosen moment stacked), Save in the
footer at each; the same-moment offer, the hide question and a refusal's banner (1088 wide) seen at each.
The answers that appear below the list (the offer, the chosen moment on an upright tablet) scroll into view.

### 20.5 What D5 still has to do (the Day-of view, the print, the calendar preview)

Section 13.6's D5 list stands: the Day-of view reads `programme.rows` (and `untimed` where it showed the
timeline's) in place of `buildBeoTimeline` and `GET …/beo/timeline/built`, ticks a joined row's `ticks`
that are not done yet (the complete route toggles), shows Party ends with no tick and the words put on a
row, and its own "Add" row stores a step once; the calendar preview reads the rows; the Activities box and
the POS Name go with their readers (D36). It can read the list under `programmeReadKey(eventId)` (so a
Programme Save refreshes it) and reuse `programmeRead.ts`'s helpers.

Built in D5: section 21.

## 21. The Day-of view, the print and the calendar preview read the one list (story D's D5; SCRUM-1096)

2 December 2026. D5, the client lane: every screen beside the record that showed the timeline now reads
the one list of section 13. Those screens are the Day-of view, the read-only Party Details page, the side
sheet's preview and the calendar preview. The print has read the one list since story F. The readers of
the Activities box and the POS Name go, except where an older value stays readable and printed (D36 A,
BUILD_PLAN 1.2). Paths are relative to `apps/oto-app/` unless they start with `apps/` or `docs/`.

| What | Where |
|---|---|
| How a screen says a row, and what a tick sends (pure) | `client/src/components/beo/programmeLines.ts`: `programmeMomentOf` ("Cake moment: Own cake: Candles"), `programmeAfterMomentOf` ("photo zone, free play", "Outside company · ZZ Nok"), `programmeUntimedLines` (the print's rule: a typed row with no time), `tickPathsOf`, `programmeRowDone` |
| The read, the list and the calendar preview | `client/src/components/beo/beo-programme-list.tsx`: `useProgrammeList(eventId, { refetchInterval })` under the record's own `programmeReadKey` (inside the BEO's prefix, so any Save and any tick reads it again), `invalidateProgrammeList`, `BeoProgrammeList`, `BeoPreviewProgramme`. It replaces `beo-built-timeline.tsx`, which is gone |
| The Day-of view | `client/src/components/beo/beo-day-of-view.tsx` |
| Party Details, the side sheet's preview, the calendar preview | `beo-view-only.tsx`; `beo-timeline-editor.tsx` and `beo-event-editor.tsx` (the preview and its refresh); `client/src/pages/studio/events.tsx` |
| The Events card's package mark | `server/routes.ts` (`sectionProgress.package`) |
| The checks | `tests/beo-day-of-programme-ui.check.ts` (jsdom, 12), `tests/beo-programme-readers.check.ts` (pure, 9), `tests/beo-day-of-tick-ui.check.ts` (3, now on the one list), `tests/beo-timeline.check.ts` (its screens' pin); the house reviews `apps/api/test/s1096-beo-programme-review.test.ts` (five D5 pins, three findings, a runner) and `s1098` (its D5 finding is now a pin) |

### 21.1 The Day-of view

- **The timeline is the one list.** It shows the same rows as the record's Programme part, in the same
  order. Food and drinks at one minute are one row. Each row shows its moment (and what the BEO says of
  it), then the words put on it, "Outside company" and who runs it. An older typed row is marked "Looks
  like a repeat of "Cake moment". Both print until one is removed." The list is read every 30 seconds, as
  the BEO is.
- **The tick (13.6).** Party ends has no tick. A row's tick is done when every one of its stored rows is
  done. Pressing it while ticking sends each part that is not done yet; pressing it while unticking sends
  each done part. A part that is stored already goes through `POST …/timeline/:rowId/complete`, which
  toggles. A part not stored yet goes through `POST …/timeline/steps/:key/complete`. A joined row that is
  half done never unticks its done part. A tick made before this release keeps its row, including one
  stored under a key of before (13.5).
- **Hide, not delete (13.4).** A row the BEO makes, and an activity, is hidden through `POST
  …/timeline/hidden` with each of its keys, and its stored row and tick are kept. Before, its delete
  removed the stored row and lost the tick. Guests arrive and Party ends are not hidden here, because
  their times are Event's. Only an older typed row keeps its bin (`DELETE …/timeline/:id`), its time box
  and its words.
- **Add Step stores a step once.** Enter saves the new row and closes its box. The blur that follows as
  the box closes used to post the row again, which made two rows of one step. That is the fault SCRUM-1092
  repaired in the side sheet. Now a row once posted is never posted again, the list of rows not stored yet
  changes from the list as it stands, and each new row has an id of its own. The check fails with the
  guard taken out (two posts) and passes with it in (one).
- **D36.** The header has no Activities line. An older party's Activities text shows read-only under the
  timeline, under "From older boxes" ("Still printed"), as the record shows it. The POS section names the
  party's package (its snapshot) and never the POS Name.

### 21.2 The print, Party Details, the side sheet's preview and the calendar preview

- **The Staff BEO** has read the one list since story F (`beoPrintDataOf` calls `readBeoProgramme`;
  `beoPdfProgrammeLinesOf` gives one row per moment, and the Entertainment block lists the activities).
  The print still reads the older Activities text and POS Name (D36 A: "still printed"). No print reads
  `buildBeoTimeline`. The Kitchen sheet prints the food times from the kitchen builder and no programme.
- **Party Details** (`beo-view-only.tsx`) and **the side sheet's preview** ("The timeline as saved") read
  the one list. Every write of the side sheet's timeline and activities reads that preview again.
- **The calendar preview** shows the party's programme rows ("13:30 Setup ready", "14:00 Guests arrive ·
  photo zone, free play", …) for a birthday or a private event, in place of the Activities text (B42). It
  shows nothing for a party with nothing planned.
- No screen reads `GET …/beo/timeline/built` now. The route stays, with its pin, until story K's release
  drops the keys of before.

### 21.3 D36: who still reads the Activities box and the POS Name

`tests/beo-programme-readers.check.ts` takes a census of every reader in the HR app's client, server and
shared code, so a new reader fails the check.

- **The Activities box** is read by the record's and the Day-of view's "From older boxes", by the Staff
  BEO's data and paper, by the side sheet until K4 and by AI Fill's form reading (story G).
- **The POS Name** is read by the record's "From older boxes", by the read-only Party Details page (an
  older value stays readable), by the Staff BEO's data and paper, by the side sheet until K4 and by AI
  Fill's proposal, review, preview, Fetch from chat and approval (story G).
- **No longer read** by the calendar preview, the Day-of header, the Day-of POS section or the Events
  card. The card's package mark now reads the package only; before, a POS Name alone marked it done.

### 21.4 Decisions taken while building D5

1. **The Day-of view's Add Step keeps the old timeline route**, as BUILD_PLAN 2.2 keeps it "for the old
   editor and the Day-of view". It is fixed to store a step once. Sending it as an activity through `PUT
   …/beo/programme` would need the window's version, the same-moment answer and a manager. That is a LOW
   finding for K4 in s1096.
2. **An older Activities text stays readable on the Day-of view**, read-only under the timeline as on the
   record, because hosts use that view on the day. D36 A: "Older values stay readable and printed."
3. **The side sheet keeps its Activities box and POS Name box until K4** (R9 keeps it as it is for parks
   with the record off). The record has neither box, and their readers moved. This is a LOW finding for
   K4 in s1096. AI Fill's proposals of both are story G's, a LOW finding in s1096.
4. **The Day-of view hides rather than deletes** a row the BEO makes (13.4: "the Day-of view's too"), so
   no tick is lost. It does not ask first, as its delete never did. Removing a row's time is done in the
   record's Programme window.
5. **The tick reads the parts' own marks** (`ticks`), not the joined `isCompleted`, so a press sends only
   what changes.
6. **The calendar preview reads the list when it opens**, for a birthday or a private event only (the
   event types that have a BEO).

### 21.5 More's AI Fill (story G's ask, 19.7)

The record's More gains **AI Fill** for a manager on a computer or a tablet. It is first in its group,
before "Edit in the older BEO form", as MINIMAL_BRIEF 2.7 orders it. It opens today's editor over the
record (R9):

- on a party booked from the inbox (`inboxConversationId`), AI Fill reads the chat, as the inbox's
  Create BEO does (`autoFill: "inbox"`, `POST …/beo/ai-fill/inbox`);
- on any other party, the editor opens with its AI Fill paste box (`autoFill: "paste"`, the same box
  the editor's own AI Fill button opens).

Nothing is written until the review is approved and saved. On close, the record reads the party again.
A phone's More is unchanged (D3). Checked by `tests/beo-record-ui.check.ts` (the chat read, the paste
box, nothing saved) and the More lists of `beo-record-actions-ui` and `beo-record-ui`.

### 21.6 Looked at

Chrome at 1440 × 900, 820 × 1180 and 390 × 844. The pictures are the app's own Events page, record and
Day-of view with the app's style sheet, every answer local and invented; the Staff BEO is drawn from
`beoPdfHtml`. They are in `docs/qa/proof-2026-12-02/SCRUM-1096/local-d5/` (README there).

- The Day-of timeline, the record's part, the window, the calendar preview and the print show the same
  ten rows of the invented party.
- The print's Programme matches board `Print-Staff`.
- Fixed after looking: the tick of Guests arrive (no hide there) keeps the others' column.

### 21.7 The independent review of D4 and D5 (one pass)

2 December 2026. The lane's diff read against BUILD_PLAN 4.5, 4.8, 2.2 and row D. Each finding has a check
that failed before its fix:

1. **HIGH, older parties: a typed step and its Day-of tick left the screens.** The one list said an older
   typed row once when it matched the list's own words ("Drinks") or "Party ends". The timeline of before
   compared only the BEO's own words ("Drinks Service") and had no "Party ends". Once the Day-of view,
   Party Details and the side sheet's preview read the one list, such a row was gone from them with its
   tick, without a person removing it. Fixed in `shared/beoProgramme.ts` (13.2): it stays shown with its
   tick, marked as a likely repeat (D24 A). `tests/beo-programme-readers.check.ts` (10 checks) holds it on
   the record, the screens and the print; the pinned case of `tests/beo-programme.check.ts` follows.
2. **MEDIUM: the Programme window refused every Save of a party holding an activity with no name.** The
   side sheet's "Add Act" stores one at once. Fixed in `programmeWindowModel.ts` (20.3 point 8): a stored
   activity is checked only in what the Save sends of it, it is said "Entertainment" as every reader says
   it, and "Already in the plan" compares activities by their own names, as the route does.
   `tests/beo-programme-window.check.ts` (11 checks).
3. **LOW: the Day-of view's Add Step started a new step after the party's end**, because "Party ends" is
   now the list's last row. It follows the last moment before the end again.
   `tests/beo-day-of-programme-ui.check.ts`.
4. **LOW: the Day-of view's hide sent every host to "Programme in the BEO"**, which a park with the record
   off does not have. Its words also name the older form's "Restore auto items", and say the tick is kept
   (s1096 pin).

Read and found as the plan says: a tick on a joined row sends only the parts not done (the stored row's
route toggles), Party ends has no tick, a stored tick under a key of before is kept; the Day-of Add row
posts a step once; the window sends only what changed, a new row under its device id, a new time with
the Food & Drinks version, and keeps another person's change through the version and "Load the newest";
a show on the POS bill keeps its name and charge (no Name box, no Remove, no outside-company switch; its
time, people and note may change, 20.3 point 4) and nothing about money is ever sent; the same-moment
guard is the shared word list (English, Thai, Russian) on both sides, and the server's own refusal is
answered in the window; the POS's screens are not touched (story H); no phone number, email, real name or
secret is in a check, a picture or this file.

**What the switch does not hold.** `beo_record_view` chooses between the record and the side sheet, and
nothing else. D5 changes, for every park, the switch on or off: the Day-of view (the one list: Party ends,
food and drinks at one minute as one row, the words on a row; hide in place of the bin for a row the BEO
makes; no Activities line in its header; the POS section names the package from its snapshot), the
read-only Party Details page, the side sheet's "The timeline as saved" preview, the calendar preview (the
programme rows in place of the Activities text) and the Events card's package mark (a POS Name alone no
longer marks it). The Staff BEO has read the one list for every park since story F. This is the plan's
reading (2.2: every reader through one builder; 4.8; row D's D5 names no switch), but it means these
screens change in every park at once when the release goes live, not park by park (section 8, point 4).
The side sheet's fields and saves are unchanged; only its preview reads the one list.

---

## 22. The adults' menu of their own (story E, E1 to E4; SCRUM-1097)

2 December 2026. What E1 and E2 built in the HR app (22.1 to 22.4), with what H3 reads (the POS's
party page showing the programme rows), and what E3 and E4 built on the platform, the POS and the
record (22.5 to 22.7). The plan is `BUILD_PLAN.md` 2.4, 2.6, 1.1 M7, 1.2, 3.1 and 3.4 (D6, D7, D36,
R7); where this section is more specific it records a decision taken while building (22.4, 22.6).

| What | Where |
|---|---|
| The view (M7, E2) | app migration `0065_otoapp_v_event_packages_adults_mode` (`CREATE OR REPLACE VIEW otoapp_v.event_packages` from 0060 plus two things) |
| No copy (E1) | the family's set-menu answer and a Save made before it (`server/beo-routes.ts` `writeResolvedSetMenu`, `preserveServerSetMenuItems`), AI approval (`server/lib/beoAiApprove.ts`), the POS's kitchen edit (`server/lib/tillKitchenEdit.ts`, `choose`), the Day-of switch (`beo-day-of-view.tsx`) and the side-sheet editor's switch (`beo-event-editor.tsx`) |
| Readers moved to `adultsModeOf` | `shared/beoPaidLines.ts`, `shared/beoTimeline.ts` (No adults' food has no adults' row), `server/party-menu-routes.ts`, `server/ai-routes.ts` (the review's saved switch), the Day-of view, the side-sheet editor, the read-only Party Details page |
| Words | `shared/kitchenAdults.ts`: `ADULTS_SAME_AS_KIDS` "Same as the kids' menu", `ADULTS_NO_FOOD` "No food for the adults.", `ADULTS_NOT_CHOSEN` "Adults' food not chosen yet" |
| Checks | `tests/beo-adults-own-menu.check.ts` (real routes, database, 8), `tests/beo-adults-view.check.ts` (the view, database, 3), `tests/beo-adults-mode.check.ts` (pure, 13), and the checks of before that pinned the copies, changed with it |
| The platform and the POS (E3, E4) | 22.5 |

### 22.1 What the POS's view publishes (E2), for E3, E4 and H3

Read the view as the platform already reads `kitchen_plan` (`to_jsonb(ep) -> 'programme'`), so a
view without the new keys reads the party as before. **The HR app deploys first.**

| Key | Shape | Rule |
|---|---|---|
| `kitchen_plan.adults_mode` | `"own"` \| `"same"` \| `"none"` \| `"unset"` | Exactly `adultsModeOf` on the lists the record reads (the plan's own, else its older copy `simplified_menus`): a stored mode, unless a writer of before flipped the switch alone (on is Own, off over a stored Own is Same); with no mode stored, an adults' list of their own (or the switch saved on) is Own, a party whose new-party steps are not finished (`core_events.beo_steps_done_at` empty, made since the release) is `unset`, every other `same`. An older party never reads `unset` unless that was stored. A party with no kitchen plan reads `same` (older) or `unset` (new). A party whose kitchen plan says no food ("Kitchen required" off) never reads `unset` but `same` (the record asks nothing of the adults' food then, 22.8). Absent on a view before 0065: read the party as today |
| `programme` (a new column, the last) | `[{ "id": "<activity uuid>", "time": "HH:MM" \| null, "name": "...", "outside_company": true \| false }]` | Each activity of the programme (`beo_entertainment_items`, the party's own park group) not hidden from the timeline (`entertainment::<id>` in `core_events.suppressed_timeline_sources`); `time` as the BEO reads a clock (`H:MM`, `HH:MM` or with seconds, trimmed; past 23:59 or no time is `null`); `name` the activity's own, trimmed, else "Entertainment" (the BEO list's word); timed rows by minute, then the rest, each in the BEO's own order. `[]` with none. The rows the BEO makes from its own fields (setup, guests arrive, food, drinks, cake, party ends) are not in it: the view's other columns carry those times |

Nothing else the view publishes moves: every other column and key is 0060's, value for value
(`tests/beo-adults-view.check.ts` 3 compares the two views over every party of the check).

**How E3 reads the mode** (BUILD_PLAN 3.1): `unset` says "Adults' food not chosen yet: ask the
birthday manager"; `none` prints nothing for the adults; `own` and `same` read the lines as today.
For `none` and `unset` the adults' list is empty, so `kitchen_plan.lines` carries no adults' line
and no `audience` mark (the switch is off); for `same` likewise (the adults eat the kids' list).
For `own`, as since 0048: the adults' own lines carry `audience: "adults"`; an adults' line that is
the same dish as a kids' line (name, count and till code) is folded into the kids' line (its note as
`adults_note`, its own serving time as `adult_serving`), so it is one line on the slip.

**E4 (D7)** reads no new view key: the adults' preorder line is the billing answer's lines by
source with audience adults (story H's H4), and its counts are the record's own adults' list.

### 22.2 What no longer copies (E1)

| Writer | Before | Now |
|---|---|---|
| The family's set-menu answer | with the adults' menu Own, the resolved kids' lines copied into it (`*_adults`), replacing its set lines but a group of the adults' own | the kids' menu only; the adults' list and food are stored as they were (a copy of before stays theirs; a set line of it with no till code may take its group's code, SCRUM-978) |
| A Save made before the family answered | the family's kids' set lines copied for the adults when the form's adults' list held set lines and the stored one none; else the stored adults' set lines over the form's | the family's lines over the form's in the list the set menu is kept in (the kids'; the adults' only on a plan of before that holds the set menu there); the other list is the form's as sent |
| AI approval | the adults' set lines dropped and the kids' set menu copied in whenever a set menu, an adults' extra or an adults' set line was written | the adults' list as it was; the adults' dishes the chat names written into it: an adults' set-menu line of their own (one per group, in place of their line of that group), a repeat of a kids' set dish as that kids' line's twin (no till code: the POS reads one dish), a repeat of a kids' extra as its twin (SCRUM-978, as before); a set menu the approval replaces drops the adults' set lines of the set menu before |
| The POS's kitchen edit (`choose`) | the adults' copy of the kids' line followed the choice; an open group chosen added an adults' copy | the kids' choice only (`set` and `remove` still carry the adults' line the POS shows folded into the kids' one: one POS line is both) |
| The Day-of switch, the side-sheet editor's switch | on: the kids' list copied into the adults' | on: the adults' own list starts empty |

### 22.3 What a person sees in the older screens

- **The Day-of view** (Adults Menu tab, switch off): Same as kids shows the kids' lines as today;
  No adults' food says "No food for the adults." with no lines and a count of 0; not chosen says
  "Adults' food not chosen yet" with **Same as kids** and **No adults' food**, each written at once
  (as the switch is). Switching off is Same as kids.
- **The side-sheet editor** (kept behind the setting, R9): the same three states and buttons (Same
  as kids also offers **No adults' food**), and its Save sends the adults' food as the screen shows
  it: `own` with the switch on, else the state shown. A party not chosen stays not chosen through a
  Save until someone picks.
- **The read-only Party Details page**: "Adults' Menu: same as the kids' menu", "Adults' Menu: no
  food for the adults." or "Adults' food not chosen yet".

### 22.4 Decisions taken while building (where the plan left room)

1. **PART_ROUTES 7's first case, a paid adults' dish when the food moves off Own:** the Own menu
   stays, mode and switch together, with its list (SCRUM-1002, today's words: the window refuses
   with "Already billed and paid: … 4 billed and paid at the POS.", the route answers `paidLinesKept`,
   "Kept as billed: … (4 paid). Everything else was saved."). `keepPaidBeoLines` now stores the mode
   Own with the switch, so no plan holds a paid adults' list under Same or None.
2. **PART_ROUTES 7's second case, the side-sheet editor on a party made since the release:** it
   does **not** store Same as kids for a switch left off. It shows "Adults' food not chosen yet" and
   lets the person pick (D6: the POS warns until someone picks); its switch off has always said Same
   as kids, and it still does once picked or when the party was planned that way.
3. **The programme rows are the activities**, not the rows the BEO makes from its fields: the view
   cannot run the programme builder, the Activities box they replace held activities (D36), and the
   times of the BEO's own rows are already in the view's columns.
4. **A fold the read made before the review** that names the kids' set-menu choice goes in the
   approval's body as the adults' set line of that choice (`approveBodyOf`), so an Own menu holds
   the dish the review says it has "from the set menu"; the rest is a count, as before.
5. **The bill keeps reading the saved switch** (`approvedBeoBillingSources`, the parent link's
   planned items): it is what the POS's view reads, and every writer keeps it on exactly when the
   food is Own.
6. **No adults' food has no adults' row** on the timeline and the programme, whatever time is stored.

### 22.5 What the platform and the POS read (E3, E4)

| What | Where |
|---|---|
| The mode on the plan | `packages/shared/src/party-settlement.ts` `PARTY_ADULTS_MODES`, `PartyPlan.adultsMode` and `PartyKitchenPlan.adultsMode` (optional); `apps/api/src/services/party-plan.ts` reads `kitchen_plan.adults_mode` (absent from a view before 0065, or a value it does not know: no key, the party reads as before) |
| The words | `packages/shared/src/party-slips.ts`: `PARTY_ADULTS_NOT_CHOSEN` "Adults' food not chosen yet: ask the birthday manager", `PARTY_NO_ADULTS_FOOD` "No adults' food" (the Kitchen sheet's word), `partyAdultsFoodSaid(mode)` |
| The kitchen slip | `composePartySlips`: Not chosen adds the warning under the kitchen slip's details (Room, Children), never on the bar slip; the lines are the view's, so None and Not chosen print no adults' food and Own and Same print as before. `PARTY_SLIP_COMPOSER` is 6 |
| A release is not a change | `apps/api/src/services/party-slips.ts` `printPartySlipChanges`: a station's snapshot recorded before the plan named the mode (an earlier composer, or this one from a view before 0065) is normalized once with the mode the plan names now (`withAdultsModeSince`, `adultsModeNewSince`), audited `party.slips_rebase` with reason `semantic_snapshot`; nothing prints for the warning alone; the next real change does |
| The POS's party page | `apps/pos/src/components/parties/PartyDetail.tsx` (the Kitchen plan card): Not chosen is an amber note `party-adults-food-not-chosen` where the adults' food time was; None is the row "Adults' food · No adults' food"; Own and Same as before (the adults' time row, the lines' "adults" and "kids only" marks) |
| The phone page | `apps/pos/src/api/events.ts` `withPartyKitchen`: the prototype's "Adults menu" row carries the warning or "No adults' food" |
| The edit form's kitchen card | `apps/pos/src/components/parties/PartyKitchenPlanEditor.tsx`: the same words under the food items (`kitchen-adults-food`), for managers and reception alike; the choice is made in the BEO |
| The adults' preorder (E4, D7) | `packages/shared/src/party-billing.ts` `partyAdultsPreorderOf` and `PartyBillingAnswer.adultsPreorder` `{ lines, portions, totalSatang }` (null when the bill charges nothing for the adults' own menu; absent from a platform before), read off the quote's lines before settlement and the sale's after (`apps/api/src/services/party-billing.ts`) |
| The record's preorder line | `apps/oto-app/shared/tillBilling.ts` (the answer's `adultsPreorder`), `client/src/components/beo/record/paneModel.ts` `foodPaneOf(…, till)`: "Adults' preorder · 3 dishes, 7 portions · ฿1,190 (POS prices)"; "· priced at the POS" while the POS gives no figure (none charged, a platform before, the POS not reachable); never a sum of the app's |
| Checks | `packages/shared/test/s1097-adults-food.test.ts` (12), `apps/api/test/s1097-adults-food.test.ts` (11, through the view 0065), `apps/pos/test/s1097-adults-food.test.ts` (7), `apps/oto-app/tests/beo-record-panes.check.ts` (2 added, 25) |

### 22.6 Decisions taken while building E3 and E4 (where the plan left room)

1. **The warning rides on the kitchen slip's details**, under Room and Children, not as a line: a
   line that went once someone picks would send the kitchen a VOID slip of a sentence. The bar slip
   does not carry it.
2. **None prints nothing for the adults on the slip; the party page says "No adults' food"** (the
   Kitchen sheet's word) where the adults' food time was, so reception can answer the family. The
   adults' food time is not shown for None or Not chosen.
3. **The composer is raised to 6, and a snapshot from before the mode takes the mode named now**
   (BUILD_PLAN 9's risk row for E): the platform's release, or the HR app's view arriving after it,
   sends the kitchen nothing for the warning alone. A real change of the mode afterwards is one.
4. **No line is filtered by the mode on the platform.** The view gives an adults' line, an adults'
   note or an adults' serving only with the switch on, and the switch is on exactly when the mode is
   Own; filtering on the POS would let the slip and the bill disagree on data that cannot occur.
5. **The adults' preorder figure is the POS's**: the adults' lines a charge covers (`beo_line`,
   food, audience adults), each charge's total shared by count when the kids' and the adults' lines
   of one dish at one price are one charge, rounded to the satang once per charge. Set-menu lines
   are in the package and never a charge; a dish the view folds into the kids' line (same name,
   count and till code, 0048) is charged once, as the kids' line, and is not the adults' figure.
6. **The record keeps its own count of the adults' dishes** ("3 dishes, 7 portions") beside the
   POS's figure, as the board draws it; the Food & Drinks window's footer names no figure (its
   dishes are a draft the POS has not priced).
7. **"No food for the adults. The POS and the print say so."** on the record and in the window, as
   the boards word it, now that the POS reads the mode (14.7, point 10).

### 22.7 Still open after E3 and E4

- **The 0048 fold stands** (BUILD_PLAN 1.2, "own and same read as today"): with Own, an adults' dish
  of the same name, count and till code as a kids' dish prints as one line and is charged once.
  Before story E that adults' line was a copy; now it may be an order of its own. Changing it
  changes money, so it is the owner's question. (Ruled on 3 December 2026 and changed: section 25.)
- **The Money part's breakdown** has no "Adults' preorder" row of its own (the boards draw one); the
  POS breakdown lists each charge, and the Food & Drinks part carries the POS's figure.
- **An adults' dish added after settlement** is billed on an additional bill, which the preorder
  figure (the main sale's lines) does not include.

### 22.8 The independent review of story E (one pass)

Read against BUILD_PLAN 2.4, 3.1, 3.4 and row E; each finding has a check that failed first.

1. **The family's set-menu answer went into the adults' own list** when the adults' preorder was
   planned before the family chose (Own, the kids' list still empty, D7). The list the answer is
   written into (`resolveSetMenuBucket`, `server/beo-routes.ts`) took any plan with adults' lines and
   no kids' line for a plan of before that keeps the set menu in the adults' list: the kids' set menu
   was stored as the adults', printed "adults only" on the kitchen slip, and the kids' list held
   nothing. Now the adults' list takes the answer only when it holds set-menu lines and the kids'
   list holds none (the shape of before), as the POS's kitchen edit already chooses its list.
   `tests/beo-adults-own-menu.check.ts` 1b.
2. **A programme time typed in other digits could fail the view's read.** The view read an
   activity's clock with the regex digit class, which follows the database's locale: under an ICU
   locale it takes Thai digits ("๑๕:๐๐"), and the integer cast then refuses them, failing the read of
   that day's parties (the slips job, the party page). It reads `[0-9]` now, as the view of before and
   the BEO's clock reader do: such a time is no time. `tests/beo-adults-view.check.ts` 2.
3. **"Not chosen" on a party with no food.** The record asks nothing of the adults' food when
   "Kitchen required" is off (`recordModel.ts`, no "Adults' food not chosen" mark), but the view
   published `unset`, so the POS's party page and a cake-only kitchen slip said "Adults' food not
   chosen yet: ask the birthday manager", which nobody could clear in the record. Such a party reads
   `same` now (nothing said, as today). `tests/beo-adults-view.check.ts` 1.

Looked at and left as built: the four copy points and every reader of the switch (the bill and the
parent link's planned items keep the saved switch by decision 22.4.5; the print reads the mode); the
slips' release rule in either deploy order (22.6.3, the api's release tests); the preorder figure is
display only and never a second charge; "not chosen" blocks nothing on the platform, the POS or the
HR app. **For the owner** (not changed, by the plan): on an older party with their own menu, the
adults' copy of a kids' set dish no longer follows a later change of the kids' choice (the family's
link, AI Fill, or the POS's choose, which the POS shows as one line), so it stays the old dish,
printed "adults only".

---

## 23. A new party's steps (story I, I1 to I3; SCRUM-1101)

2 December 2026. B "Steps" for a new party (BUILD_PLAN.md 4.7, R2, D37; board `B-NewParty`): New Event
asks the start time and opens the steps; the steps are the record's own windows drawn in the page;
Review, then Finish, then the record. Paths are relative to `apps/oto-app/` unless they start with
`apps/` or `docs/`. Story J (AI values ticked in their fields) is not part of it.

| What | Where |
|---|---|
| Who opens in Steps, the order, where a person comes back (pure, server and screen) | `shared/beoSteps.ts` (`opensInSteps`, `STEP_SEQUENCE`, `stepsDoneOf`, `resumeStepOf`, `stepsSavedPartsOf`) |
| Where the steps stand, and Finish | `server/beo-steps-routes.ts`, registered right after the programme's routes |
| The release's stamp of the parties made before it | `migrations/0066_beo_steps_release.sql` (data only; its snapshot is 0065's, story E's view) |
| What the steps say (pure) | `client/src/components/beo/record/steps/stepsModel.ts` |
| The steps frame (stepper, step, summary, Review, Finish) | `steps/BeoSteps.tsx`, its look `steps/stepsStyles.ts` |
| A window drawn as a step | `steps/StepHost.tsx` (`useStepHost`), `steps/StepWindowFrame.tsx`, `windows/PartWindow.tsx` (the step branch), `windows/WindowBanners.tsx` |
| Where the record shows Steps | `record/BeoRecord.tsx` (`inSteps`, More's items, the Inbox's start, `recordOnly` for the checks) |
| New Event (D37) | `client/src/pages/studio/events.tsx` (the Start time box, the presets by park, Create opening the steps) |
| The checks | `tests/beo-steps.check.ts` (pure, 10), `tests/beo-steps-routes.check.ts` (real routes, database, 7), `tests/beo-steps-ui.check.ts` (jsdom, 11); the house review `apps/api/test/s1101-beo-steps-review.test.ts` |

### 23.1 Who opens in Steps (R2)

A party opens in its steps when its read answers `beoStepsDoneAt: null`, it is a birthday or a private
event, the person changes BEOs (the manager roles), and the screen is a tablet or a computer. Everyone
and everything else opens the record: an older party (stamped by app migration 0064 or 0066), a party
whose steps were finished, a read with no word of the steps, staff, a phone (D3), a park whose
`beo_record_view` switch is off (the side sheet, as before).

**App migration 0066** stamps every party whose steps are open when it runs (the two cases section 7
names for story I): a party made between 0064 and this release opens as the record, as R2 asks
("every party that exists at the release opens in the record"). On staging this stamps the test parties
made since 0064, the ZZ TEST Mila party among them if it was one, so later stories' proofs keep the
record.

### 23.2 New Event (I1, D37)

Where the park chosen in New Event opens the record: a **Start time** box, required, empty; no preset
10 children and 5 adults (both empty); Create without a start says the server's own words ("A party
needs a start time") and sends nothing; Create makes the party as before (`POST /api/admin/events`)
and opens its record, which shows the steps. Changing the park in the dialog moves the fields still
holding the other park's start values. Where the park is off: exactly as before (no start box, 14:00,
10 and 5, the toast, nothing opens). With no park chosen (all parks in the park picker), New Event asks as
a park that opens the record wherever any park does (`newEventRecordOn` in `stepsModel.ts`): the server
then makes the party at the person's first park, which may be one (23.9, point 2).

### 23.3 The steps (I2)

The record's frame and header (no Print: boards/B-NewParty), then three columns at 1440 (the board's):
the stepper 280 (Event, Food & Drinks with its five parts while it is shown, Programme, Notes, Review;
each with its line and its ✓ or "1 open" from the record's own marks; "N of 4 parts done"), the step
(its fields 640 wide, the footer under it), the summary 288 (When, Guests, Allergy, the deposit and the
still to pay as the POS reads them). A landscape tablet: 256 and 240 at the sides. An upright tablet:
the steps a strip under the header, the facts a row under it. The money tile names its first figure
"Deposit" inside it, as the second says "Still to pay" (the board's "Deposit: none yet"; 23.9, point 3).

- **Each step is the part's own window** (`RECORD_WINDOWS`), drawn by `PartWindow` as a step when a
  `StepHost` is above it: the step's heading ("Step 2 of 4 · Food & Drinks, part 1 of 5", its title, the
  board's line), the window's banners and fields, the window's own actions beside the title (Food &
  Drinks' ⋯, the Programme's count and "Move the whole plan…"). Food & Drinks shows one of its five parts
  per step: Allergy and kitchen notes; Kids' set menu; Adults' food; Bar and cake; Setup & table.
- **Back and Next save the part** as the window's Save does (`usePartWindow`: only what changed, with the
  version the step opened on; a refusal keeps the typing and stays on the step, "Load the newest"
  included); with nothing changed nothing is sent. The party is read again before the next step opens,
  so every step is seeded from what is stored. From Review's Change links the primary action is "Back
  to Review".
- **Review** shows the record's own Event, Food & Drinks, Programme and Notes parts, each heading with a
  **Change** link (`mode: "steps"`). Its one action is **Finish**: `POST …/beo/steps/finish`, then the
  party is read again and the record opens on its first part with a mark ("Finished. The party's record
  is open.").
- **Leaving and coming back.** The steps passed are kept on the device (`beo-steps:v1:<person>:<party>`,
  in try/catch); `GET …/beo/steps` answers the parts a Save stored since the party was made. A person
  comes back at the first step not done: this device's steps, and a part saved from any device that
  this device knows nothing of (a Food & Drinks Save does not say which of its five parts, so this
  device's own steps of it win). A step's unsaved typing is the window's device draft, offered back as
  in the record; a part whose typing this device kept is where the person comes back, before any step
  left to do and never Review (`resumeStepOf(passed, saved, held)`). A stepper entry leaves a step with
  unsaved typing only through the step's own Save, as Next does (the record's `setDraft`, handed to the
  steps as `heldDraft`); a refusal or a question keeps the step. × with unsaved changes asks the record's
  leave question.
- **More in the steps:** AI Fill (today's editor, R3), Open as a record (BUILD_PLAN 4.7 "skips the rest":
  what a step holds is saved, then the steps are finished), Change park. "Discard this new party…" (the
  board's) is not built: it would delete or archive a party, which the plan does not cover (it waits for
  the owner).

### 23.4 The routes

`GET /api/events/:eventId/beo/steps` and `POST /api/events/:eventId/beo/steps/finish`: signed in,
`requireManager`, the party of the caller's park group at a park they may open (SCRUM-1115's assigned
parks, through `canUserAccessBranch`), else 404 `{ "error": "Event not found" }`.

- **GET** answers `{ open, beoStepsDoneAt, saved }`: `saved` the parts (`event`, `food`, `programme`,
  `notes`, in that order) that a `beo_part_saved`, `beo_programme_changed` or `beo_plan_moved` row of this
  party names (`part`, or one of `parts`); AI Fill's rows are not read (its values are checked step by step).
  A party whose steps are finished answers `open: false` and nothing saved.
- **POST** takes `{}` (strict: "The steps were not finished: it does not save "x"."). One transaction
  under the BEO's write lock and the party's row lock. Finished before: `{ finished: false, … }`, nothing
  written, no record. Else: the kitchen plan's adults' mode stored as it reads now when the plan has none
  (section 7: `unset` for a menu nobody chose, `own` for a list of the adults' own; only `adultsMode` is
  written, the switch the POS reads is left exactly as it is), `beo_steps_done_at` stamped, and one
  `beo_steps_finished` record: `part: "beo"`, and `parts: ["food"]`, `fields: ["kitchenPlan"]`,
  `adultsModeStored` only when the mode was stored (so a Food & Drinks window refused over it names who
  finished). Answers `{ finished, beoStepsDoneAt, partVersions, adultsModeStored }`.

### 23.5 The Inbox's party (I3)

A link `?beo=<id>&fill=inbox` on a party in its steps: today's editor opens over the steps and runs AI
Fill as before (R3); no step is drawn under it ("AI Fill is reading the chat. The steps go on with its
values when its review closes."). When it closes the party is read again and the steps open **on Event**
with what the review stored, whatever this device had passed before, so the chat's values are checked
step by step (story J later ticks them in place). With the switch off the Inbox's link is as before.

### 23.6 Decisions taken while building (where the plan left room)

1. **Each step saves its own part through its own route** (the task's "saving its part as it goes"),
   not one `PUT /beo` at Review as BUILD_PLAN 4.7 first wrote: the part routes are one transaction each
   with their versions and records, and a Save before Review keeps what is done. Finish writes no part's
   fields. Section 12's LOW finding on the editor's Save (not one transaction) is not met by the steps.
2. **Finish, not "Create the party"** (the board's words): New Event made the party already (D37), and
   every step saved as it went, so the words say what happens ("Each step is saved. Finish opens the
   record."). The header keeps the record's status line ("Saved 15:42"), not "Draft kept on this device".
3. **The summary's money is the POS's own reading** (the party exists), with the POS's reason in place of
   the record's "Why: see Money" (the steps have no Money part).
4. **App migration 0066 stamps the parties made between 0064 and the release** (section 7's two cases).
5. **Coming back reads the device first and the server second**, part by part (23.3).
6. **A phone and staff open the record**, never the steps (D3; the steps save as they go).
7. **The record's own checks of a new party's data mount the record itself** (`recordOnly`), as a phone or
   staff see it; no screen passes it.
8. **"Discard this new party…" is not built** (23.3).

### 23.7 Looked at

The steps built for the browser with every answer local and invented (the record's own fonts), in Chrome
at 1440 × 1000 (every step and Review), 1180 × 820, 820 × 1180 and 390 × 844, beside `B-NewParty`.
Fixed after looking: the stepper's connecting line over the items; "Food & Drinks" on one line on a
landscape tablet; Review's heading spacing; one-line facts on an upright tablet; the step shown counted as
begun in its line; the Programme step's "Choose a moment above"; no lone dot on the adults' food step.
Seen and left as built: the Event step is the Event window's body in one column (the board draws Room
and Package side by side); the summary's facts are the record's tinted tiles (SCRUM-1116), where the
board draws plain When and Guests; the board's "AI" values to confirm are story J's.

On staging (3 December, oto-app-staging at 2f1e8d5f3, app migration 0066 applied in its release;
`docs/qa/proof-2026-12-03/SCRUM-1101/staging/`): New Event at Central Floresta asked the start and opened
the steps; each Next one PUT of its part; leaving half way came back at the first step not done; a
reload offered the typing back; the stepper saved Notes before it moved; Review, Finish, the record; the
inbox's link opened today's AI Fill window over the steps, then the steps on Event; Robinson Chalong
(switch off) as before. Booking from a chat was not driven: the inbox's Book the date now needs a paid
gateway deposit (SCRUM-987), so check 8 of `tests/beo-steps-ui.check.ts` holds that path.

### 23.8 What stands (findings)

- **LOW, story E:** a party finished with no kitchen plan stores no adults' mode (Finish makes no plan,
  so nothing the POS reads changes); a plan written later for it reads Same as kids, not "not chosen".
- **LOW, owner:** "Discard this new party…" (board) waits; Archive is in the record's More once finished.
- **Noted:** every birthday or private party made after the release by any path (New Event, the
  Inbox's Book the date, the platform's event writes in `server/directory/eventWrites.ts`) opens in its
  steps for a manager, as R2 reads ("every party created after the release").
- **LOW, owner (at go-live, park by park):** a party made after the release at a park whose record switch
  is off is planned in the side sheet, which never finishes the steps; when that park's switch is turned on,
  each such upcoming party opens in its steps once for a manager (Review, then Finish, or More's "Open as a
  record"). Prescribed fix, if the owner prefers: turning a park's switch on stamps its upcoming parties'
  steps done (one transaction with the switch), or the side sheet's Save stamps them.
- **Standing from section 12 (LOW, the side sheet):** the steps do not use the editor's Save (`PUT /beo`),
  so its record written after its writes stays as section 12 says, for the side sheet until K4.
- **Noted on staging, for the owner (existing rules, not changed):** a setup with decoration and setup
  notes but no task and no Ready by time is stored with `setupRequired: false` (the part route's rule, as
  today's editor's: `server/beo-part-routes.ts`, `beo-event-editor.tsx`), so the record says "No setup for
  this party" although the notes are stored; a Ready by time shows them. And Review's Change link keeps
  "Back to Review" only on the step it opened; moving with the stepper to another of Food & Drinks' parts
  shows that step's own Next.

### 23.9 The independent review of story I (one pass)

3 December 2026. The lane's diff read against BUILD_PLAN 4.7, 4.4, 4.8, 1.2, row I and `boards/B-NewParty`.
Each finding has a check that failed before its fix:

1. **MEDIUM: a step's typing could be left behind.** A stepper entry unmounted the step's window with no
   Save and no leave question: the header stopped saying anything was unsaved, Review and Finish went
   ahead without the typing, and in Food & Drinks the draft was offered back in another of its five parts,
   where a Save there dropped it. A reload could also come back past the step whose typing the device kept
   (every step passed, so Review, where no window offers it). Fixed in `steps/BeoSteps.tsx` (`leaveTo`,
   through the window's own Save) and `shared/beoSteps.ts` (`resumeStepOf` reads the parts held on the
   device). `tests/beo-steps-ui.check.ts` 9 and 10, `tests/beo-steps.check.ts` (resume).
2. **LOW: New Event with all parks chosen kept today's presets.** It read no park's switch, so it asked no
   start and kept 14:00, 10 and 5; the server made the party at the person's first park, which may open
   the record, and its steps opened on those presets. Fixed in `events.tsx` and `stepsModel.ts`
   (`newEventRecordOn`). `tests/beo-steps-ui.check.ts` 11, `tests/beo-steps.check.ts` (New Event).
3. **LOW, the board: the summary did not name the deposit.** Its first money figure stood under "Money ·
   from the POS" alone ("No quote from the POS" said nothing of the deposit); it is labelled "Deposit" in
   its tile. `tests/beo-steps-ui.check.ts` 2, `tests/beo-steps.check.ts` (summary).

Read and found as the plan says: older parties (0064, 0066), parties finished before, staff, a phone and a
park with the switch off never open in the steps; each step is the window's own body (one set of fields:
`PartWindow` draws the step, Food & Drinks hides the other four parts), Review the record's own panes;
New Event asks the start with no presets where the park opens the record and is unchanged elsewhere;
the inbox's party runs today's review window first and writes nothing of the chat before it; no step
asks for or takes money (the money is the POS's reading, read-only), and no step sends anything to a
family other than story C's menu link behind "Save first?" and SCRUM-1116's window; the routes are a
manager's at a park they may open (SCRUM-1115). No phone number, email, real name or secret is in a
check, a picture or this file.

Seen and left: More's AI Fill in the steps unmounts a step with typing (it is offered back on that step
when the review closes, as story C's draft does); a Food & Drinks Save from another device counts all
five of its parts done on this one (23.6, decision 5).

---

## 24. Story H, part 2: activities leave the POS, no typed deposit, the Events page from the POS (H3, H5; SCRUM-1100)

3 December 2026. The plan is `BUILD_PLAN.md` 3.5, 2.6, 4.8, R4, R5, R7 (D31, D32 A, D34, D36 A);
where this section is more specific it records a decision taken while building (24.4). Part 1
(H1, H2, H4) is on main and staging; the adults' view M7 that publishes `programme` is section 22.

| What | Where |
|---|---|
| Edit party sends no `activities` (H3, D36 A) | `apps/pos/src/api/parties.ts` `partyEditOf`; the Edit form shows an older Activities text read-only (`party-edit-activities-older`), no box to type in (`PartyEditForm.tsx`) |
| The PATCH holds no `activities` | `packages/shared/src/parties.ts` `PartyEditFieldsSchema` (a till of before that sends it has it named in `edit.ignored`, unsaved; alone it is `400 PARTY_EDIT_EMPTY`); an edit stored before still carries it (`PartyStoredEditFields.activities`), written back as it was made |
| The programme rows on the POS (H3, R7) | the seam reads `to_jsonb(ep) -> 'programme'` (`apps/api/src/services/otoapp-events.ts`); `partyProgrammeOfRow` (`party-plan.ts`); `GET /parties/:id` answers `programme` (`PartyProgrammeRowSchema`: id, time "HH:mm" or null, name, outsideCompany), `[]` with none, absent from a view before 0065; the desk and phone party pages list them under Programme in Event info (`apps/pos/src/lib/partyProgramme.ts`, `party-programme`) |
| No door types a party's deposit (H5, R4, D32 A) | `shared/beoDepositManager.ts` (`partyMoneyIsThePos`: birthday, private event; the words); `server/lib/depositSaveGuard.ts` (`closed`, reason `pos`); the BEO's Save and its Billing section's write (`server/beo-routes.ts`), the Events page's Save (`server/routes.ts`) |
| The screens that typed it | the record's Money part (`panes/MoneyPane.tsx`: the board's words, no `TypedDeposit`), the older BEO form's Party Details (`beo-event-editor.tsx`: read-only, `text-deposit-at-the-pos`) and its Billing section (`beo-billing-module.tsx`: `billing-deposit-read-only`) |
| Edit Event's money (H5, 4.8) | `server/lib/eventMoneyLock.ts` (`eventMoneyKeptOf`, `newEventMoneyOf`); the dialog's Payment Details read-only for a birthday or a private event (`event-money-read-only`, `EVENT_MONEY_FROM_THE_POS`), its Save sends none of the four |
| The Events page from the POS (H5, R5, D31) | `GET /api/till-billing/parties?eventIds=…` (`server/party-billing-routes.ts`, `server/lib/tillBilling.ts` `readTillBillingBatch`, `tillBatchesOf`); `client/src/lib/events-pos-money.ts` (`cardMoneyOf`, `monthMoneyOf`, `previewMoneyOf`); the page (`pages/studio/events.tsx`) |
| Checks | `apps/pos/test/s1100-h3-programme.test.ts` (11), `apps/api/test/s1100-h3-programme.test.ts` (7, through the view 0065 and the app's own write); `tests/beo-deposit-manager.check.ts` (3 added, 9), `tests/events-pos-money.check.ts` (5, new), `tests/deposit-save.check.ts`, `deposit-save-ui`, `billing-deposit-ui`, `till-billing` (4 added, 21) and the record's checks, changed with it |

### 24.1 What the POS reads (H3)

`GET /parties/:id` adds `programme`, the view's rows in its order (timed rows by minute, then the
rest): `{ id, time, name, outsideCompany }`. Read as every seam field is: a row that is not an
object is left out, a time that is not "HH:MM" on the clock is null, a blank name is
"Entertainment" (the BEO's word). The rows the BEO makes from its own fields (setup, arrival,
food, drinks, cake, the end) are not in it (section 22.4, decision 3). The desk party page and
the phone page list them in Event info under **Programme**: "15:00 · ZZ TEST Magician · Outside
company"; a row with no time says "No time". None from a platform or a view before 0065, and
none planned, draw nothing: the page reads as it did. An older Activities text stays on the page
as its own row ("Activities"), beside the programme.

### 24.2 No typed deposit (H5)

A birthday's or a private event's deposit is paid by payment link or taken at the POS (H1); no
screen of this app types it. Every door is closed at the server as well as on screen (since
SCRUM-1137 only at a park whose "The POS takes deposits here" is on; the two states are at the end
of this section):

| Door | Before | Now |
|---|---|---|
| The record's Money part | "Change the deposit paid" (managers), `PUT …/beo/billing` | the board's words, naming the POS's button: "Deposit in cash or by bank transfer · Take it at the POS with “Take a deposit” on the party's page. It goes into the cash drawer and End of Day, and shows here once it is taken." (a phone: "Cash or bank deposit? Take it at the POS with “Take a deposit”. It shows here after.") |
| The older BEO form, Party Details | the Deposit box and its date (managers) | read-only, with the short words; the Save sends the deposit it read, `depositChanged: false` |
| The older BEO form, Billing section | Deposit Paid and Date Paid (managers) | `Deposit Paid: ฿3,000 · 1 Nov 2026`, read-only, with the short words |
| `PUT /api/events/:id/beo` | a deliberate figure written (SCRUM-840) | kept, `depositSave.reason: "pos"` |
| `PUT /api/events/:id/beo/billing` | a figure written | the deposit columns never written; another figure kept and said |
| `PATCH /api/admin/events/:id` | the Prepayment written | kept and said; Total Value and the payment method kept, `moneyKept` |
| `POST /api/admin/events` | the four written | a party is made without them; one the form carried is said (`moneyKept`) |

The rule (`decideDepositSave`, `closed`): the Save carrying the stored deposit says nothing; a
deposit that moved under the form says `moved` as before; any other figure is kept and said
"The deposit was not changed (it stays ฿3,000): a deposit is paid by payment link or taken at the
POS with “Take a deposit”, and this BEO only shows it. Your other changes were saved." (the Events
page: "this page").
The platform is never asked (nothing here lowers a deposit). The SCRUM-1034 refusal of a
non-manager's change stays where it was.

**A deposit typed before** stays the party's one deposit in every place the app keeps it: the
view reads it, the POS counts it in Still to pay, the record's Deposit cell names it ("23 Nov ·
recorded in the BEO", or with its share beside a POS deposit: "Paid 23 Nov: ฿1,000 at the POS,
฿3,000 recorded in the BEO"). Nothing lowers, clears or replaces it from a screen; a manager's
Edit party at the POS (H2) and the platform's facts still write it.

**With no quote (SCRUM-1167, 4 December).** A party the POS cannot price (no package, `no_quote`), or
whose figures the platform answers it has none of (a park not linked, an event it never settles), still shows the deposit it holds wherever the record shows the
deposit (the Deposit fact at every width and on the phone's overview, the Money row, the read-only
Party Details, the new party's steps' summary), in the words and green of a quote: "฿2,500 paid ·
2 Dec · recorded in the BEO", "at the POS", "payment link", or the shares. Still to pay cannot be
known without a quote: it keeps "No quote from the POS" and its reason. A platform not reached
reads "POS not reachable" in both, as before. In both states of the setting below.

Still writing the deposit, as before: the platform's facts (a link paid, a deposit taken at the
POS) and a manager's Edit party at the POS, through the directory (`server/directory/eventWrites.ts`).
Other events (a school group, a camp, a workshop) keep their Prepayment and Total Value on the
Events page under SCRUM-840's rule; its `gateway` words now send a paid deposit's correction to
"a manager at the POS (Edit party)".

**A park where the POS does not take deposits yet (SCRUM-1137, 3 December).** Everything above in
24.2 holds only at a park whose setting **"The POS takes deposits here"** is on. The owner's
decision of 3 December: where the POS is not live (production today), managers keep typing the
deposit exactly as before; it switches over when the POS goes live there.

| | |
|---|---|
| Stored | as `beo_record_view` is: one row of the park group's `settings`, key `beo_pos_deposits`, `{"parks":["<branch id>", …]}` (`shared/beoPosDeposits.ts`). No row, an empty list or an unreadable value is off |
| Default | **off for every park**, existing and new: a release changes nothing for a park until an administrator turns it on |
| Where | Event Settings → BEO record, the card "Deposits at the POS" beside the record switch (`record/PosDepositsSettings.tsx`), with one line saying what each state means |
| Who | administrators, as for the record switch (`PUT /api/beo/pos-deposits`, `requireAdmin`); everyone of the park group reads it (`GET`). The general settings form (`POST /api/settings`) refuses the key in words and saves nothing, so no change escapes the Activity Logbook |
| Recorded | each change is one Activity Logbook row in the same transaction (`beo_pos_deposits_switched`: the park, on or off, who); a change to the same state records nothing |
| Read by | every door on the server for the party's own park (`posTakesDepositsAt`, `server/beo-pos-deposits-routes.ts`): the BEO's Save, its Billing write, the Events page's Save (the park after the Save: a party moved follows its new park) and New Event (the park it is made at); every screen through one hook for the party's park (`client/src/lib/beo-pos-deposits.ts`) |
| The rule | `partyMoneyClosed(eventType, posTakesDeposits)` (`shared/beoDepositManager.ts`): a birthday or a private event AND a park that is on. A school group, a camp or a workshop is never closed |

The two states, for a birthday or a private event:

| | Off (the default) | On |
|---|---|---|
| The record's Money part | "Change the deposit paid" / "Record a deposit paid" for a manager (the party's one deposit in total and its day, `PUT …/beo/billing` with the deposit it read), never below what was paid by link and at the POS together (`typedDepositProblem`; at a park the POS is not linked to, or on a deployment without it, nothing was paid by link, so the floor is 0 as the server's is, `linkFloorSatangOf`); staff read "Only a manager can type or change the deposit."; a phone says it is recorded on a tablet or computer; the new party's steps show neither | the board's words naming “Take a deposit” |
| The older form, Party Details | the Deposit box and its date for a manager; anyone else reads it with "Only a manager can type or change the deposit." | read-only, the short words |
| The older form, Billing section | Deposit Paid and Date Paid for a manager (SCRUM-822, one write per figure); staff read the figure | `Deposit Paid: ฿3,000 · 1 Nov 2026`, read-only, the short words |
| Edit Event | Payment Details typed: Total Value, Prepayment Amount, Prepayment Date, Payment Method; the Save sends the four with the deposit it was opened with | read-only with the words; the Save sends none |
| New Event | made with the four it carries | made without them, said (`moneyKept`) |
| `PUT /api/events/:id/beo` | written under SCRUM-840 (moved, unconfirmed, the floor asked for a deliberate lowering) | kept, `pos` |
| `PUT /api/events/:id/beo/billing` | written under SCRUM-840's whole rule (it took `moved` only before part 2), so the floor holds here too | kept, `pos`; the deposit columns never written |
| `PATCH /api/admin/events/:id` | the Prepayment written to the event and the BEO, Total Value and the payment method written | kept and said |
| `POST /api/admin/events` | the four written | dropped and said |

A school group, a camp or a workshop keeps its rules in both states: the Events page types its
money, and its Billing section's Deposit Paid keeps the rule it always had there (a figure over a
deposit that moved is kept and said; any other is written, and the platform is not asked).

**The words that were untrue where the deposit is typed (SCRUM-1167, W1 and W11).** Off: the
record's Money part reads "price from the POS" beside its title and two short lines under it, "The
price is the POS's quote of the party's package and extras." / "A manager records the deposit in the
BEO." ("Price from the POS" on a phone), on the record and the read-only Party Details; the phone's
overview draws the Deposit fact on its short line ("2 Dec · in the BEO": "recorded in the BEO" was
cut on a phone's tile); the Staff BEO's extras line ends "· no money on this sheet" (the route hands
the paper the party's park's setting, `posTakesDeposits`). On, or while the setting is read: "from
the POS · read-only", "The POS holds the bill. These are its figures: nothing here is typed in or
added up in the BEO.", "From the POS, read-only", the phone's Deposit fact in its wide words, and "·
deposit and bill on the POS, no money on this sheet", as before. The other
sentences naming the POS (the pre-release check's list W2 to W10) name where the price comes from and
stay.

While a screen has not read the setting yet it shows the deposit with neither a field nor the
words. A read that fails reads as off everywhere (the default); the server reads the setting itself
on every door, so a page cannot type a deposit by sending the request itself where the park is on,
and a park that is off is never refused. In both states: a deposit taken at the POS or paid by link
is a fact every home shows; no typed figure goes below what was paid by link and at the POS
together (the `gateway` refusal, in words); SCRUM-1034's refusal of a non-manager's change stands;
the record's Deposit cell names where the deposit came from ("recorded in the BEO", "at the POS").
Not changed in either state: the Events page's cards and totals (24.3), the POS's own "Take a
deposit" and Edit party, the payment link, the prints (but for the Staff BEO's extras line, SCRUM-1167
above). Checks: `tests/beo-pos-deposits-db.check.ts`
(the setting's routes), `deposit-save.check.ts` (every door in both states, the floor, a non-manager,
a party moved between the two kinds of park), `birthday-packages.check.ts` (SCRUM-813's one deposit
in both states: before part 2's expectations where it is off), `beo-deposit-manager.check.ts`, and
under jsdom `beo-record-panes-ui`, `beo-record-layouts-ui`, `deposit-save-ui`, `billing-deposit-ui`,
`beo-four-sections-ui` and `pos-deposits-switch-ui` (Edit Event and the settings card).

### 24.3 The Events page from the POS (H5, R5)

`GET /api/till-billing/parties?eventIds=a,b,…` (signed in; at most 200 ids, each a uuid, else 400):
each party the person may see (their park group, a park they may open; any other is left out,
never named) answers `{ status: "ok", state, depositSatang, stillToPaySatang, totalSatang }` from
the platform's batch read, asked with the provisioning key in reads of at most 8 parties
(`TILL_BATCH_READ_PARTIES`) and 28 days (`tillBatchesOf`, under the platform's 31), the page reads
of one process taking turns read by read (`inTurn`, `party-billing-routes.ts`), or why not:
`no_quote`, `not_linked`, `unconfigured`, `not_a_party`, `not_found`, `not_reachable` (the platform
refused or did not answer: its words). The page asks once for the POS's parties of its window (the
calendar's whole grid, Monday to Sunday, so the days of the months beside it that a preview opens
are read too; on the board and the list this month and the next 62 days; `posMoneyWindowOf`), at
most 200, kept a minute.

**Found by the staging proof (3 Dec):** the platform prices each party as the till's Settle
preview, about a second (most of it the view's whole kitchen plan); reads of up to 200 made two
pages at once pass the app's 30 s wait, every card "POS not reachable". Reads of 8, one at a time:
12 parties in about 13 s, two pages at once in about 23 and 28 s. Reading several parties at once
on the platform was tried and reverted (no faster; under two batches its view reads were
cancelled). The per-party second was then measured and removed (SCRUM-1129, below). The
older form's Billing section reads the party's one deposit in the server's order
(`summaryBillingOf`, `client/src/lib/beo-deposit-buffer.ts`), so a billing record made after a
deposit (the settlement's additional bill) no longer reads ฿0 beside the POS's ฿3,000; and the
app's database pool logs a connection the database closed and carries on (`server/db.ts`).

| On the page | Shows |
|---|---|
| A card | what the party comes to at the POS (green with a deposit); without an answer the app's own total marked "app estimate"; with neither, nothing |
| The month totals | Total Revenue and Deposits Collected: the POS's sums, the app's own figure for a party the POS did not answer, marked "app estimate"; "POS not reachable" (or "Reading the POS…") when a party has no figure at all and nothing else is counted, never "฿0" for it (a free camp beside such parties included); a known ฿0 is ฿0; Confirmed Events counts the deposits paid. SCRUM-1167 (W12): those words say why, as the parties' cards do: "POS not reachable" only for a platform that could not be reached (said first when one could not), else what it answered: "No quote from the POS" for parties it cannot price ("Park not linked to the POS", "Not known to the POS" likewise); never "฿0" |
| The calendar preview | Deposit and **Still to pay** from the POS ("Paid" once settled with nothing left); without an answer the app's deposit marked "app estimate" and Still to pay in words |
| A camp, a workshop | the app's own figure, unmarked, as before: its money is the app's |

**The money read (SCRUM-1129, 3 December).** Measured on staging before the change
(`docs/qa/proof-2026-12-03/SCRUM-1129/measure-before.md`): the party's second was not the price
but Postgres's JIT compiler, about 1.1 s of each 1.1 s read of `otoapp_v.event_packages`. The
planner prices each JSON list of the kitchen plan at a hundred rows, so a read with the kitchen
plan in it is estimated above `jit_above_cost` and compiled first (about 1,200 functions); the
whole row (`to_jsonb(ep)`) worked every column out twice. The rows themselves take a millisecond
or two. So the platform's batch (`partyBillingBatchForOtoApp`) now finds its parties, reads the
plans of each park's parties in **one money read** (`listEventPackagesForMoney` in
`otoapp-events.ts`, through `readPartyPlansForMoney` in `party-plan.ts`), and prices each party as
its single read does (`billingOfParty`, the plan handed in). The money read:

| Asks for | |
|---|---|
| The columns, named one by one (`EVENT_PACKAGE_MONEY_COLUMNS`) | `event_id`, `core_branch_id`, `party_date`, `start_time`, `end_time`, `package`, `counts`, `add_ons`, `entertainment`, `set_menu`, `bar_items`, `kitchen`, `settlement`, `kitchen_plan`: every column `partyPlanOfRow` works a price out from. The kitchen plan stays because its EXTRA lines and the items made for the party alone are charged (SCRUM-906, SCRUM-828); `kitchen_plan` only where the view has it (read off the view's row type), else null as the single read reads it |
| Not | `programme` (only the party page reads it) and never the whole row |
| Which rows | the park's parties of the batch: `core_branch_id = <park>` and `lower(event_id) in (…)`, one read per park |
| How | in its own transaction with `set local jit = off`: the same plan and rows without the compile; nothing kept between reads (no cache can show a figure from before a payment) |
| When it fails | that park's parties read their own plans as their single reads do: a settled party reads none and is answered from its sale, a party still quoted fails as its single read fails |
| Unchanged | the single read (`GET /otoapp/parties/:eventId/billing`), the party page, the Settle preview, the kitchen's and the slips' reads (`getEventPackage`, `listEventPackagesOn`) and the view itself |

The same statements on staging, read-only, before the release: a read of 8 parties' plans 24 to
37 ms (the same 8 today, one at a time: 9.2 s), the 49 parties of the December window in one read
84 to 102 ms; its EXPLAIN has no JIT, no `beo_entertainment_items` and plans in 16 ms. The figures
are the single read's: `apps/api/test/s1129-events-money-read.test.ts` prices parties in every state
through the HR app's own view and both reads (no plan, a kitchen plan without a package, a package
with an add-on, a show, the kitchen plan's EXTRA lines and a bar extra, a weekend, a deposit typed
in the BEO, counts the till refuses, a deposit at the POS whose write-back waits, settled, paid with
an additional bill open, voided, part-paid then refunded, the other park; a camp, another
operator's party and an unknown id named back), each party's money plan equal to `readPartyPlan`'s;
`party-deposit.test.ts` the party paid by link. The HR app is unchanged: it still asks in reads of
8, one at a time (`TILL_BATCH_READ_PARTIES`).

### 24.4 Decisions taken while building (where the plan left room)

1. **"For birthdays" is the BEO's parties:** birthdays and private events (`partyMoneyIsThePos`).
   A school group's Prepayment and Total Value stay on the Events page (no BEO door types them,
   and the plan names birthdays); the cards and totals read the POS for every party the POS
   settles, school groups included.
2. **A typed deposit is kept and said, never refused whole:** the rest of the Save is written,
   as SCRUM-840's notes do, so a person on a page from before loses no other change. The
   platform's own PATCH refuses whole (H2) because a till's edit is one change; a BEO Save is many.
3. **The Edit form keeps an older Activities text visible, read-only,** labelled "Activities (older
   box)" with where the programme is planned; a party with none shows no field.
4. **A PATCH naming `activities` beside other fields is saved without it** and says so in
   `edit.ignored`; alone it is `PARTY_EDIT_EMPTY`. An edit stored before the release still
   carries it to the HR app as made (it was the till's change at the time).
5. **The Events page asks for one window, not every event:** at most one read's worth (200
   parties); a card outside the window shows the app's figure, marked. A camp's or a workshop's
   figure is the app's own and is not marked.
6. **The record's Money part no longer offers any deposit write**, for a manager too; the
   SCRUM-1034 words ("Only a manager can type or change the deposit.") are no longer shown, the
   board's words are, to everyone.
7. **New Event drops a party's four money fields** (the AI assistant may read one from a chat)
   and says so; the party is made.
8. **The words name the POS's button** (the review of part 2): the boards' "Take it at the POS as
   a party payment" named no button the POS has (its party page has "Take a deposit" and "Take
   balance", and Take balance settles the party). Every sentence that sends a person to the POS
   for a deposit (the Money part, the older form's Party Details and Billing section, Edit Event,
   the Save's `pos` note, the Events page's `moneyKept`) names “Take a deposit”
   (`POS_TAKE_A_DEPOSIT`, `shared/beoDepositManager.ts`). That is also where a manager records a
   deposit a family paid in cash or by transfer before today: no screen of this app types one.
   `tests/events-pos-money.check.ts` reads the POS's party page and pins the button's name.
9. **The money read keeps the kitchen plan** (SCRUM-1129). The ticket asked for a read without it;
   a price is worked out from it (the EXTRA lines and the party-only items are charged), so leaving
   it out would move figures. The time was the JIT compiler, not the kitchen plan's work: with the
   compiler off for the money read's own transaction the kitchen plan costs a millisecond or two.
   The pin is on the column list (no programme, no whole row) and on `set local jit = off`.
10. **No second view in the HR app, no cache, no parallel reads** (SCRUM-1129). A slim money view
    would have had to copy the kitchen plan's line rules to keep the figures, and would still be
    compiled; one read per park with the compiler off was enough (staging: a read of 8 in about
    30 ms). The single read and the kitchen's reads keep paying the compile: they are not the
    Events page's, and changing them is for its own ticket.
11. **The platform's deposit refusals name no button** (SCRUM-1129). The platform cannot know which
    screen asked: a link that ran out says "The payment link has run out. Ask for the deposit again
    to send a fresh one." (Resend and its preview, `PARTY_DEPOSIT_REFUSALS.LINK_RAN_OUT`, code
    `DEPOSIT_REQUEST_NOT_OPEN` as before), a page the gateway would not open "… Ask for the deposit
    again in a moment." Each screen's own hint keeps its own button (SCRUM-1127). The approval's
    `depositNotApprovedWords` had no reader (the approval writes no received deposit) and went.

---

## 25. The same dish for the kids and the adults: two lines, each its own quantity (SCRUM-1132)

3 December 2026. The owner's ruling of the same day ("print according to right quantity in right
sections"): with the adults' own menu, a dish on both lists is two lines, the kids' line with the
kids' quantity in the kids' section and the adults' line with the adults' quantity in the adults'
section, everywhere the food is shown or printed, and the bill charges both. Inside one list a
repeated line reads as it did. Same as kids and No adults' food do not change. Paths are relative
to `apps/oto-app/` unless they start with `apps/`, `packages/` or `docs/`.

### 25.1 Where the fold was, and why it was there

| Where (on `723038ce7`) | What merged with what | Since, and why |
|---|---|---|
| `migrations/0065_otoapp_v_event_packages_adults_mode.sql` lines 547 to 560 (`kitchen_plan.lines`, the adults' list, part 2) | with "Different for adults" saved on, an adults' line with the same name (case and spacing aside), count and till code as any kids' line was not emitted at all | 0048 (`305914840`, `f4174a80d`, SCRUM-829), carried by 0050, 0057, 0060 and 0065. SCRUM-829's mirror copied the whole kids' list into the adults' when the switch went on, and one list was charged once: without the fold every copied coded dish reached the till twice. `f4174a80d` widened it to a copy whose note alone changed (it was charged twice while the slip and the PDF printed it once) |
| the same file, lines 313 and 646 to 665 (`an0`), 332 and 666 to 680 (`an1`) | the folded adults' line's note rode on the kids' line as `adults_note` | `f4174a80d` (SCRUM-829): the slip and the PDF printed "adults: <note>" beside the one dish |
| the same file, lines 310 and 681 to 700 (`adult_service`) | the folded adults' line's own serving time rode on the kids' line as `adult_serving` (the slip then printed two lines, the bill one charge) | 0060 (`62d796edb`): "a second serving never adds a charge" |
| the same file, lines 314 to 327 and 333 to 338 | a kids' line was marked `audience: kids` only when the adults' list held no line of its name; one the adults also held was unmarked, "for everyone" | 0048: the kids' line was then the one line both ate from |
| `packages/shared/src/party-slips.ts` lines 349 to 363 (`composePartySlips`) | an adults' line of a dish name the station's slip already listed at the same time printed no line of its own: "kids N · adults M" beside the first line when the counts differed, "adults: <note>" when only the note did, nothing at all otherwise | `0de088d73` (SCRUM-829): ONE food list on the slip, the adults' changes marked |
| `shared/beoExtras.ts` lines 129 to 141 (`beoKitchenChargesOf`) | an adults' line that is the same dish as a kids' line is `with_kids`: "charged once, with the kids' line" in the side-sheet editor, and no part of its extras total | `08065ffeb` (SCRUM-958), mirroring the till |
| `shared/beoBillingSource.ts` line 28 (`approvedBeoBillingSources`) | a `with_kids` adults' line is never sent to the party's additional bill | `fdcce3eb7` (SCRUM-990), mirroring the till |
| `server/lib/tillKitchenEdit.ts` lines 164, 192, 208 and 229 to 231 (`foldedCopiesOf`) | a till's change of a kids' line (count, note, removal) also changed the adults' lines the view folded into it | `123f00b7f` (SCRUM-907): one till line was those BEO lines |
| `server/lib/beoAiApprove.ts` lines 921 to 933 and 963 | an approval whose adults' lines only repeat the kids' menu, the adults' food Own, writes each named kids' dish into the adults' list as the kids' line's twin, **in the kids' count** (an extra with its code and price; a set dish with its code taken off by `adultsSetCopiesUncoded`), "so the till's plan view and the PDF read the one dish, once" | `d93984500` (SCRUM-978) and SCRUM-1097's D6 (a repeat of a kids' set dish) |
| `shared/kitchenAdults.ts` lines 214 and 262 (`adultsSetCopiesUncoded`, `adultsSetLinesTillCoded`), called from `server/beo-routes.ts` lines 134, 182 and 199 to 203 | an adults' set-menu line that is the kids' set line's dish (same group, name and count) is stored with no till code, so the view folds it | `fda60115e` (SCRUM-970) and SCRUM-978's review |
| `shared/kitchenAdults.ts` line 163 (`kitchenAdultsMarks`), `shared/beoExtras.ts` line 234 (`beoPrintFoldable`) | "kids N · adults M" and "adults: <note>" on one printed list | SCRUM-829 and SCRUM-978; **no reader since story F** (the Staff BEO and the Kitchen sheet print the adults' own menu as its own list, `server/lib/beoKitchenLines.ts`), only checks |

What the money followed: the platform charges what the view emits (`apps/api/src/services/party-settlement.ts`
`partyExtraChargesOf`, `partyMenuChargesOf`), so a folded adults' line was never charged, and the adults'
preorder figure (`packages/shared/src/party-billing.ts` `partyAdultsPreorderOf`, the lines marked
`audience: adults`) left it out while the record counted its portions (22.6.5).

Not a fold, read and left as they are: the Staff BEO and the Kitchen sheet (two lists since story F), the
record's Food & Drinks part and window, the Day-of view's two tabs and the read-only Party Details page (each
list as stored); the family's set-menu page (the kids' menu only); the AI fill's reading of a chat whose
adults' lines only name the kids' dishes again as "Same as kids" (`sameKitchenDishNames`,
`adultsLinesRepeatKids`: what the chat means, not two stored lists merged); the receipt, where one charge may
cover a kids' line and an adults' line of one dish at one price (both quantities, `beoLines` naming each).

### 25.2 Whether removing it brings back the fault it was added for

- **The mirror's copies (SCRUM-829).** Nothing copies the kids' list into the adults' any more (story E,
  E1). A plan stored by the mirror before 2 December still holds such copies; by the ruling they now read,
  print and charge as two lines. That is the ruling's effect, counted on staging (25.5).
- **A copy charged twice while printed once (`f4174a80d`).** The fault was the disagreement. Every reader now
  takes the same two lines from the one view, so the slip, the page, the papers and the bill agree.
- **The AI approval's twins (SCRUM-978, SCRUM-1097).** This writer still stores a kids' dish in the adults'
  list meaning "the one dish", in the kids' count. Without the fold that twin would be cooked and charged a
  second time **in the kids' count**: the right section, the wrong quantity. The protection kept, narrower:
  the twin is written in the count the review gave the adults' line (what the person approved for the
  adults), everything else of the kids' line kept (name, till code, price, set or extra). It is the adults'
  own order, printed and charged as such.
- **An adults' set dish with its code taken off (SCRUM-970, SCRUM-978).** Without the fold such a line would
  reach the till with no code: "not on the till menu" beside a dish the set menu names (SCRUM-978's fault).
  The protection kept, narrower: the view gives an adults' set-menu line with no code of its own, whose group
  is an item of the party's set menu and whose dish the kids' list also holds, the code the set menu gives
  that option (the code the kids' line reads). The writers that take the code off are left as they are.

### 25.3 What was built

| What | Where |
|---|---|
| The view | app migration `0068_otoapp_v_event_packages_same_dish_two_lines` (`CREATE OR REPLACE VIEW otoapp_v.event_packages` from 0065; data-free; every column, its name and its order as 0065). In `kitchen_plan.lines` only: every named line of the adults' own list is emitted (0048's exclusion gone); no `adults_note` (`an0`, `an1`) and no `adult_serving` (`adult_service`); with the switch saved on a kids' line is marked `kids` whatever the adults' list holds (part 1; part 0 when the set menu is read from the kids' list, as 0065 when it is read from the adults' list); the adults' set-menu line of 25.2 reads the set menu's code. The `set_menu` column is 0065's (no platform reads it since the whole kitchen plan, 0050) |
| The slips | `packages/shared/src/party-slips.ts` `composePartySlips`: an adults' line is always a line of its own, "adults only" with its own count and note; `adultsNote` and `adultServing` print as before when a plan from a view before 0068 carries them; `partyCountsMark` gone; `PARTY_SLIP_COMPOSER` is 7 |
| The POS's money | no code change: the settlement charges every EXTRA line the view emits (`partyExtraChargesOf`: one charge per till code and price, its `beoLines` naming the kids' line and the adults'; two charges at two prices), and `partyAdultsPreorderOf` takes the adults' share by count, rounded once per charge |
| The HR app's own money | `shared/beoExtras.ts` `beoKitchenChargesOf`: no `with_kids`, each adults' line its own charge (the side-sheet editor's hints and extras total); `shared/beoBillingSource.ts` `approvedBeoBillingSources`: every approved adults' line is a source of the party's additional bill |
| The till's kitchen edit | `server/lib/tillKitchenEdit.ts`: `set` and `remove` change the line the till names and no other (`foldedCopiesOf` and "(the adults' too)" gone) |
| The AI approval | `server/lib/beoAiApprove.ts`: a repeat twin (`kidsLineCopies`, `setRepeatCopies`) in the count the review gave the adults' line, one per dish; `shared/beoAiFill.ts` `adultsFoldedAsKidsLineWords`: "The adults' line repeats a dish of the kids' menu: the adults' menu has it as a line of its own, in the adults' count, charged as the kids' line is." |
| Checks | `tests/beo-same-dish.check.ts` (4, database, its own CI step), `packages/shared/test/s1132-same-dish.test.ts` (15), `apps/api/test/s1132-same-dish.test.ts` (6, through the app's own migrations, 0065 and 0068 put in place in turn), `apps/pos/test/s1132-same-dish.test.ts` (2). Re-pinned to the rule: `kitchen-plan-view`, `s945-kitchen-view`, `till-kitchen-edit`, `beo-extra-price`, `beo-extra-price-ui`, `beo-left-978`, `beo-fill-read-shapes`, `beo-fill-corrections`, `beo-fill-followups`, `beo-activities-times`; `beo-adults-view` now holds 0065 itself to 0060 (the view in place is 0068); `packages/shared/test/s1097-adults-food.test.ts`, `apps/api/test/party-slips.test.ts`, `apps/api/test/s1051-serving-times.test.ts` |

### 25.4 Every reader, and how it lists a dish on both lists now

| Reader | Now |
|---|---|
| The POS's view, `kitchen_plan.lines` | the kids' line (`audience: kids`) and the adults' line (`audience: adults`), each with its own `line_id`, count, note, serving time, till code and price |
| The platform's plan (`apps/api/src/services/party-plan.ts`) | passes both through (no code change; it still reads `adults_note` and `adult_serving` from a view before 0068) |
| The kitchen slip and the bar slip (`composePartySlips`) | "4× Pad Thai · kids only" and "4× Pad Thai · adults only", each on the station its till product prints at |
| The POS's party page, Kitchen plan card (`PartyDetail.tsx`, `partyMenuLineLabel`) | two rows, "Pad Thai · kids only ×4" and "Pad Thai · adults ×4" (no code change); the phone page's food list the same (`withPartyKitchen`); the Edit form two lines, each changed alone (`kitchenDraftOf`, `kitchenChangesOf`) |
| The bill (quote before settlement, sale after) | both lines charged, each for its own count; the adults' preorder is the adults' share |
| The record's Food & Drinks part and window (`paneModel.ts`, `foodWindowModel.ts`) | each list as stored (no code change); the "Adults' preorder" line's POS figure now covers every adults' dish its own count names |
| The Staff BEO and the Kitchen sheet (`beoKitchenLines.ts`, `pdf.ts`) | the kids' menu and the adults' own menu, two lists, since story F (no code change): "ZZ Nuggets × 12" and "ZZ Nuggets × 8" |
| The Day-of view, the read-only Party Details page | each list on its own tab or block (no code change) |
| The family's set-menu page | the kids' menu only (no code change) |
| The side-sheet editor's price hints and extras total | each adults' line its own charge |
| A BEO Save after settlement (the additional bill) | each approved adults' line billed |

### 25.5 The older parties

A stored party whose two lists held the same dish (name, count, till code) was shown and charged as one;
it now shows and is charged as two (the ruling's effect). Counted read-only on staging before the release:
`docs/qa/proof-2026-12-03/SCRUM-1132/staging/older-parties.txt` (job `job-dc8h58nlot8c73apebtg`): of 5
upcoming parties, 1 has the adults' own menu, and that one, an invented ZZ TEST party, holds 12 such
lines, none of them charged; no party of the park's changes in money. The same count on the live system
before its release: the script's `COUNT_SQL`, read-only, on the live HR app's database (the note says how).

The review added two counts the HR app's release waits on (counted again on staging, job
`job-dc8hj5s9v7es7397r5cg`: both 0), counted a set-menu line's PARTY- code read from the set menu as
0068 reads it as charged (still 0 of the 12), and added a fingerprint to compare every party before
and after:

- **A party already settled** (`beo_event_billing.pos_order_ref`, any day) whose adults' own list holds a
  folded line that staff had approved for charging (`chargeApproved`, no set-menu line, not included).
  The main sale charged that dish once, with the kids' line. After 0068 `approvedBeoBillingSources`
  sends that adults' line at the party's next BEO Save, for whatever reason the Save was made, and the
  platform bills it on an additional bill (`syncBeoAdditionalCharges`: no baseline for its id), or leaves
  the Save's billing pending when it has no entered price. The paid lines stay as billed; this is a new
  bill nobody asked for. `settled_parties_folded_billed` must be 0 before the release, or each such
  party is put to the owner first.
- **A party of today with a dish on both lists** (folded or not). Its kitchen slip changes when 0068
  arrives (the adults' line of its own, the kids' line marked "kids only"), and the slips job looks at
  every party whose slips printed today at every run of the park day, not only in party hours: it sends
  that kitchen a real VOID and UPDATED slip. `today_parties_shared` must be 0 when the HR app deploys,
  or the deploy waits until the park day has ended (midnight park time).
- **Every party before and after** (`node older-parties.mjs snapshot`, or `print-snapshot` for the
  live system): each upcoming party's md5 of the view's whole `kitchen_plan`, its line count and
  whether it is a ZZ TEST party, keyed by 8 characters of md5 of its id. Taken right before and right
  after the HR app's deploy, kept in the scratch folder: a party whose fingerprint did not move reads,
  prints and costs as before (that column is the plan the POS reads, prints from and prices); every
  party whose fingerprint moved must be one `COUNT_SQL` counted.

### 25.6 Decisions taken while building (where the ruling left room)

1. **The kids' line is marked "kids only" whenever the adults have their own menu**, a dish they also have
   included: beside an "adults only" line of the same dish an unmarked line would read "for everyone".
2. **One charge may still cover both lines of one dish at one price** (one receipt line, both quantities,
   its `beoLines` naming each); the receipt is not split by section. Both quantities are charged.
3. **The composer is raised to 7** so a slip printed before the platform's release is not sent again for
   the release alone; the OTO App's view arriving after it is a change of the plan (the adults' line the
   kitchen had not been told of), and the kitchen gets one VOID and one UPDATED slip if its slips had
   printed that day (pinned in `apps/api/test/s1132-same-dish.test.ts`).
4. **The AI approval's twin takes the review's adults' count**, one line per dish named (25.2); its other
   fields are the kids' line's.
5. **The writers that take an adults' set line's code off** (`adultsSetCopiesUncoded`,
   `adultsSetLinesTillCoded`) are left as they are: the view gives such a line the set menu's code, so the
   stored rows of before read right too.
6. **`kitchenAdultsMarks` and `beoPrintFoldable` are left** with a note: no screen or paper reads them.
7. **The legacy `set_menu` column stays 0065's**: no platform reads it while the view publishes the whole
   kitchen plan.

### 25.7 The release order

1. **The platform** (oto-api-staging) first. With the HR app's view still 0065 every party reads and costs
   as it does today (the view folds), and nothing is sent to a printer for the release (composer 7: a slip
   printed today is recomposed, not resent). One print difference for the hours between the two deploys:
   a party whose adults' line shares a kids' dish name in another count or code (0065 emits it) prints it
   as its own "adults only" line, its kids' line unmarked as 0065 leaves it, where composer 6 printed one
   line "kids N · adults M" (`parties_shared_name_only`, 0 on staging).
2. **The HR app** (oto-app-staging; its pre-deploy applies 0068) second: from then a dish on both lists
   reads, prints and is charged as two lines. Before it, `older-parties.mjs staging` (25.5): deploy only
   with `settled_parties_folded_billed` 0 (else the owner first) and `today_parties_shared` 0 (else after
   midnight park time, as the slips job sends a real VOID and UPDATED slip at any hour of the park day,
   not only in party hours); take `snapshot` right before and right after and compare. Never the other way
   round: the platform of before folds an adults' line of a name already on the slip, and drops it from
   the slip altogether when its count is the kids' and it has no note, while the bill would charge it.
3. **The till** has no code change of its own (it reads the plan as given); it is released only with other
   till work.
