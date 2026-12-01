# The BEO's part routes: the contract (story A, SCRUM-1093)

2 December 2026. What story A built for the stories after it (B, C, D, E, G, I) to call. The
plan is `BUILD_PLAN.md` sections 1, 2.1, 2.4, 2.8, 2.9; where this file is more specific it
records a decision taken while building, listed in section 8. Paths are relative to
`apps/oto-app/`.

| What | Where |
|---|---|
| The three part routes | `server/beo-part-routes.ts` (registered in `server/routes.ts` right after the BEO's own routes) |
| Their bodies (zod) and the refusal words | `server/lib/beoPartBodies.ts` |
| The parts, their versions, the "Changed by" words | `server/lib/beoPartVersions.ts` |
| The adults' mode (M5) | `shared/kitchenAdults.ts` (`adultsModeOf`, `adultsModeToStore`, `withAdultsModeStored`), `server/lib/beoAdultsMode.ts` |
| Migration M1 to M4 | `migrations/0064_beo_parts_data.sql` |
| The checks | `tests/beo-part-routes.check.ts` (database, real routes), `tests/beo-adults-mode.check.ts` (pure) |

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
timeline row's tick (`isCompleted`, `completedAt`, `completedByUserId`).

`GET /api/events/:eventId/beo` answers everything it answered before, plus:

```json
"partVersions": { "event": "<64 hex>", "food": "<64 hex>", "notes": "<64 hex>", "programme": "<64 hex>" }
```

and, from the event row it already spreads, `beoStepsDoneAt` (M2; null on a party made since
the release whose steps are not finished).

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
  **409** (section 3). Then the writes, all or none.
- After the commit: the timeline builder runs (`generateTimelineFromBeo`), as after the
  editor's Save; the Food & Drinks route also runs the additional-bill sync
  (`syncApprovedBeoAdditions`, SCRUM-1001).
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
  "…": "the part as stored (section 4, 5, 6)"
}
```

`changed` lists the part's keys whose stored value the Save changed (for the event part, the
event's own fields by name, then `partyHost`, `package`): what the activity row of A4 records
as "fields changed". `additionalBilling` is null on the Event and Notes parts (they write no
kitchen or bar line). `paidLinesKept` is SCRUM-1002's list (a billed and paid line neither
lowered nor removed; the rest of the Save written), shown with `BEO_PAID_LINE_REFUSAL`.

## 3. The refusal when a part moved: `409 BEO_PART_CHANGED`

```json
{ "error": "Changed by ZZ TEST Host A at 15:40", "code": "BEO_PART_CHANGED", "part": "food",
  "version": "<the part's version now>", "changedBy": "ZZ TEST Host A", "changedAt": "2026-12-02T08:40:00.000Z" }
```

- `error` is the words to show as they are. The window then offers to reload the part (its
  draft kept on the device, R1); `version` is the part's version now.
- **Who and when:** the newest `activity_log` row of the party (its `metadataJson` names
  `"eventId":"<id>"`, the park group's own rows only) whose `metadataJson.partVersions[<part>]`
  is the part's version now: the row of the Save that left the part as it is. The name is that
  row's user's full name; the time is the row's, on the park's clock (`branches.timezone`).
  A row with no user: "Changed elsewhere at 15:40".
- **No such row: `"Changed elsewhere"`** (`changedBy` and `changedAt` null). A writer that
  keeps no such row (the Day-of view, the parent's set-menu answer, the package routes of the
  old editor) is never given another person's name.

**For A4 (records of who did what):** every BEO activity row of BUILD_PLAN 2.8
(`beo_part_saved`, `beo_plan_moved`, `beo_programme_changed`, `beo_timeline_row_hidden` /
`_shown`, `beo_steps_finished`, and the editor's own Save when it writes one) must carry in its
`metadataJson`:

```json
{ "eventId": "<id>", "part": "food", "partVersions": { "event": "…", "food": "…", "notes": "…", "programme": "…" }, "fields": ["…"] }
```

with `partVersions` read **after** the write (for the Food & Drinks route, after the
additional-bill sync: the answer's own `partVersions` are exactly these). Then the refusal names
that Save's author with no further change. `tests/beo-part-routes.check.ts` pins the reader with
rows shaped this way.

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
| `allergies` | the one Allergies box (D8): `core_events.allergies_notes`. (The read that joins the other allergy sources is A5.) |
| `kids.lines`, `adults.lines`, `bar.items` | menu lines as the kitchen plan keeps them (`kitchenPlanLineSchema`, SCRUM-978): `itemName`, `quantity`, `price`, `notes`, `productCode`, `source`, `groupId`, and every other key of a line (`id`, `included`, `serviceTime`, `serviceGroup`, `chargeApproved` …) kept as sent. A dish's own serving time and group: SCRUM-1033's rule and words |
| `adults.mode` | **required with `adults`**: `own` \| `same` \| `none` \| `unset` (section 7). `lines` only with `own` ("the adults' dishes are kept only with a menu of their own"); any other mode stores an empty adults' list. `own` with no `lines` keeps the stored own list |
| `setMenu` | `enabled` and `templateId` (a set menu of the park group: "The set menu is not one of the park's set menus."). The set-menu lines the window sends stand over the family's answer it read (the version proves it read it) |
| `cake` | no price (D12): a stored cake price stays as it is; `quantity` 1–99 |
| `slipsTime` | a party with a package only: "This party has no package, so it has no slips time of its own." |
| paid lines | SCRUM-1002 as on the editor's Save: a billed and paid line is kept, named in `paidLinesKept`; the POS's reading is asked before the transaction; when the POS cannot say, `503 TILL_VERIFICATION_UNAVAILABLE` as today |

Answer: `{ allergiesNotes, decoration, kitchenPlan, barPlan, setupPlan, hasPackage, slipsTime }` as stored, plus section 2's keys.

On a phone (D3) the window sends `{ version, allergies }` only: nothing else is written, the
kitchen plan row is not even rewritten.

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

Answer: `{ requests, finalMessage, reminders, posNotes }` as stored, plus section 2's keys.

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

**For story E:** the four copy points still copy (E1). The POS's view in M7 should publish the
mode by the same rule, in SQL: `menus->>'adultsMode'` when it is one of the four (with the
switch winning as above), else `own` when `adultsDiffer` is true or the adults' list differs,
else `unset` when `core_events.beo_steps_done_at IS NULL`, else `same`. One case to decide in
E: a paid adults' line kept (SCRUM-1002) after the mode moved to `same` or `none` stays in the
adults' list with the mode as asked; today's print reads that list as the adults' own.

**For story I:** Finish should store the kitchen plan's mode (`unset` when never chosen) before
it stamps `beo_steps_done_at`, or a plan with no mode would read `same` after it.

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
   `POST …/beo/move-plan` (C1, D25) are not built in story A.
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

## 9. Not in story A's first half (agent 2: A4, A5, A6)

- **A4** the `activity_log` rows of BUILD_PLAN 2.8, shaped as section 3 says; the new activity
  types in `shared/schema.ts` `activityTypes` (and the Activity Logbook's labels).
- **A5** `GET /beo`'s `allergy: { text, sources, state }` (BUILD_PLAN 2.3).
- **A6** checked bodies on the old timeline routes (`POST`, `PATCH`, `PUT /beo/timeline/:id`
  spread the body today, so a row could set `isSystemGenerated` or `sourceKey`).
