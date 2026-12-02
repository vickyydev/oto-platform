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
| Migration M1 to M4 | `migrations/0064_beo_parts_data.sql` |
| The checks | `tests/beo-part-routes.check.ts` (database, real routes), `tests/beo-adults-mode.check.ts` and `tests/beo-allergy.check.ts` (pure); the house review `apps/api/test/s1093-beo-parts-review.test.ts` |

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

**For story E:** the four copy points still copy (E1). The POS's view in M7 should publish the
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
| `beo_plan_moved` | BEO Plan Moved | story C's `POST …/beo/move-plan` | its minutes and the times moved |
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
- **LOW, story D:** rows typed through the old timeline routes and activities changed through the
  old activity routes move the Programme version with no record, so a Programme window refused
  over them reads "Changed elsewhere". Story D's `PUT …/beo/programme` writes
  `beo_programme_changed`; the old routes retire with the old editor.
- **LOW, story E:** the POS's kitchen edit records its change (`beo_kitchen_plan_till_edit`)
  without part versions, so a Food & Drinks window refused over it reads "Changed elsewhere".
  Story E gives that row `part: "food"` and the versions it left, adds its type to
  `BEO_PART_ROW_TYPES`, and names the POS user from its metadata.
