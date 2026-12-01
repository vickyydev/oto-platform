# Offboarding: nothing changes until it is confirmed

SCRUM-1091. Plan written 1 December 2026 on branch
`lane/offboarding-confirm-20261201` (from origin/main `d48b96157`).

**The report (operations lead, 1 Dec 2026):** she opened an employee's
offboarding to see how the resignation and termination forms work, did not
press "Skip termination letter" or any other confirming button, and the
profile went to **Leaving**. No letter was given or signed.

**The owner's go (1 Dec 2026, his words):** "this flow is not good, and it
needs some verifications and proper checks and only after offboarding is
confirmed the profile status updates, not only change to leaving with a
button click ... can we fix this flow so it's more reliable? Because right
now it's too easy to make a mistake." He also asked for the reported profile
to be put back as it was before the click.

That is the go to build, land on main and prove on **staging**. Production
gets the code, and the reported profile its revert, **only on his separate
word** (section 11 prepares both).

Privacy: no real name, phone, email, salary or document is printed,
committed or attached. The reported profile is called "the reported profile"
here; jobs on real data print ids and counts only. Tests and staging
pictures use ZZ TEST employees only.

---

## 0. Urgent: read the reported profile today (read only)

The status read **Leaving**, so the last working day she picked was today
or later. If it was **today (1 Dec) or earlier**, the 03:00 Bangkok night
run on 2 Dec ends the employment: status Resigned/Terminated, state Left,
every shift after the last day deleted, clock-in closed, the login moved to
My pay only (`storage.ts:7237-7331`, `scheduled-jobs.ts:610-633`). Shifts
the night run deletes cannot be brought back exactly.

So the first step, before any build, is the read-only job of 11.4 step P0
(ids and counts only). If it shows a last working day of today or earlier,
the owner is told the same turn and asked for the go on the one-off revert
(11.4 step P2) **before 03:00 Bangkok**. If the day is later, nothing runs
until the release and the revert goes through the new Cancel button (P1).

---

## 1. What happened (code read, main = production for these files)

`offboarding-modal.tsx`, `employee-editor-page.tsx` and the offboarding
routes are byte-identical on main and on production (`a583742b1`).

**The first screen's button writes everything.** The Offboard dialog has
three steps: details, letter, complete. The details step is a `<form>`
(`client/src/components/offboarding-modal.tsx:234`) whose button reads
**"Continue"** (`:432-441`, `type="submit"`). Continue runs `onSubmit`
(`:181-183`) → `createOffboardingMutation` (`:123-150`) →
`POST /api/employees/:id/offboarding` (`:125`). There is no review and no
second press: "Continue" is the offboarding.

**Enter also writes.** Because the step is a submitting form, pressing Enter
in any of its inputs (Public Holidays, Annual Leave, Other: `:349-356`,
`:370-377`, `:391-398`) submits it the same way. Someone filling the form in
can offboard without pressing any button at all.

**Nothing says it is done.** After the write, the dialog moves to the letter
step, titled "Termination Letter" with **"Skip Letter"** and
**"Generate Letter"** (`:447-547`). Its description is "Generate a
termination letter for signing." (`:227`). The code knows the offboarding is
already recorded (comment `:518-519`: "No Back: the offboarding is already
recorded by now") but the screen does not say so. Closing the dialog there
(X, Escape or a click outside: `onOpenChange={handleClose}` `:218`,
`handleClose` `:197-206`) closes it silently; only "Skip Letter" shows a
toast. Behind the dialog the profile query was already refreshed, so the
badge reads **Leaving** (`employee-editor-page.tsx:3264-3266`, from
`employmentState`).

That matches the report exactly: she reached the termination-letter screen,
did not press Skip, closed it, and the offboarding was already recorded.

**What the one press wrote** (`server/routes.ts:8335-8581`, one
transaction): the `employee_offboarding` row (`:8415-8429`); on the employee
`employmentState` LEAVING (or LEFT for a past day, `:8382`),
`offboardingType`, `endReason`, `lastWorkingDay`, `noticeDate`
(`:8432-8439`), and the status Resigned/Terminated **at once** when the
last day is today or earlier (`:8390`, `:8433`); the login to My pay only
for a past day (`:8447-8449`); a "shift(s) after departure date" Attention
item (`:8462-8472`); every unreturned asset's return date **overwritten**,
the old date not kept (`:8475`); a Resigned/Terminated change record for
Staff Movements and the profile history (`:8479-8485`); two activity rows
(`:8488-8503`); six checklist items (`:8506-8558`).

**There is no way back.** Once recorded, the Offboard button is hidden
(`employee-editor-page.tsx:3332`) and no door anywhere removes an
offboarding. Onboard Again plans a new contract; it is not an undo.

**Other one-click state changes in the same area:**

- the last working day's pencil → date → save icon
  (`employee-editor-page.tsx:4855-4864`) calls
  `PATCH /api/employees/:id/offboarding` at once: it deletes shifts after the
  new day (`routes.ts:8667-8669`) and sets the status at once when the new
  day is today or earlier (`:8646-8651`);
- the bin on an uploaded offboarding document deletes it at once
  (`employee-editor-page.tsx:5089-5100`);
- the profile's general Save sends `status`, `endReason` and
  `lastWorkingDay` back every time (`:2895-2897`, `:2954-2966`), and
  `PATCH /api/employees/:id` writes whatever it is sent (`routes.ts:4332`):
  an admin could mark someone resigned or terminated there with no
  offboarding at all (a manager is refused a termination, `:4275-4278`).

---

## 2. Every door that changes the offboarding (inventory)

| Door | Today | After this lane |
|---|---|---|
| `POST /api/employees/:employeeId/offboarding` | the dialog's Continue or Enter | **the only door that starts an offboarding**: needs `confirmed: true`, takes an `actionId`, idempotent, snapshot kept (4.1) |
| `PATCH /api/employees/:employeeId/offboarding` | the last-day save icon, no question | asks first in the UI; `confirmed: true` required for any move of the last working day (4.2) |
| `PATCH /api/employees/:id` | the general Save, sends status and offboarding fields | client stops sending them; server refuses an offboarding change here (4.3) |
| `POST /api/employees/:employeeId/letters` | Generate Letter | unchanged door; the dialog says what it makes (3.6) |
| `DELETE .../documents/:docId` (offboarding documents) | the bin, no question | asks first (3.8) |
| **new** `POST /api/employees/:employeeId/offboarding/cancel` | none | Cancel offboarding, started by mistake (section 5) |
| 03:00 night run (`transitionLeavingToLeft`, `departedLogins`) | ends the employment the day after the last day | unchanged (SCRUM-794/769) |
| Onboard Again, fold (`employee-onboard-again-routes.ts`) | plan/start a new employment, fold a duplicate | unchanged |
| Console Data admin (raw rows) | platform's raw editor | out of scope, unchanged |

---

## 3. The new flow, screen by screen (exact wording)

Opening, reading or filling the dialog writes nothing. Values live only in
the open dialog (no draft on the server, D1). One write happens: the press
of **Confirm offboarding** on the last step.

Under the title of steps 1 to 3, a muted line with a grey "Not started"
badge: **"Nothing changes until you press Confirm offboarding."**

### 3.1 Step 1 of 3: Details

Title **"Offboard Employee"** (as today). Description: **"Record {name}'s
departure. Step 1 of 3."**

Fields as today: Type, Reason, Additional Details, Notice Date, Last
Working Day *, Leave Balances (days), Internal Notes. One change: for a user
without `hr.terminate_employee`, the Type list shows
**"Termination (needs an admin)"** disabled, instead of letting them fill
everything and get a 403 at the end.

Checks on Next (client, then again on the server): reason chosen; a real
last working day; a real notice date when one is given. A notice date after
the last working day is allowed (a termination for absence is often
recorded after the last day worked); step 3 warns about it.

Buttons: **Cancel** · **Next**. The form's submit is Next: Enter moves to
step 2 after the checks and never writes.

### 3.2 Step 2 of 3: Letter

Card **"{Resignation|Termination} Letter"** with two choices (radio):

- **"Make a {resignation|termination} letter to sign"**, with "Select
  Template" (or today's "No templates available ... A basic letter will be
  generated.")
- **"No letter now"**, hint: "You can make one later from the Offboarding
  section."

Buttons: **Back** · **Next**. ("Skip Letter" no longer exists: skipping is a
choice made before the confirmation, not a step that changes anything.)

### 3.3 Step 3 of 3: Review and confirm

Title **"Check and confirm"**. A summary, every line from what was filled in
and the profile:

| Line | Wording |
|---|---|
| Employee | {name} · {branch} |
| Type | Resignation / Termination |
| Reason | {reason label} (+ "Details: {text}" when given) |
| Notice date | {date} / "Not set" |
| Last working day | {date} ("in N days" / "today" / amber "already passed") |
| Status | future day: "Shows as Leaving from now. Works as usual until {last day}. From {day after}: {Resigned/Terminated}." · today: "Becomes {Resigned/Terminated} now and works until the end of today." · past: "The employment ends now: {Resigned/Terminated}, shown as Left." |
| Login and face | login + future/today: "Kept and working until {last day}. From {day after}, the login opens My pay only and the face no longer clocks in." · past: "From now, the login opens My pay only and the face no longer clocks in." · no login: "No login." (Never switched off: SCRUM-794/769.) |
| Shifts after the last day | future/today: "Flagged on Attention now, and removed the night after {last day} (single shifts they are invited to stay)." · past: "Flagged on Attention to reassign or remove." |
| Company property | "{N} items to return by {last day}" / "Nothing to return." |
| Leave balances | "Public holidays X · Annual Y · Other Z" (only when not all zero) |
| Letter | "A {termination} letter with a signing link ({template name or 'basic letter'})." / "No letter now." |

Warnings (amber, above the button) when they apply: "The last working day
has already passed." · "The notice date is after the last working day." ·
"The last working day is before the start date ({date})."

A tick box, unticked: **"I have checked these details."** The red button
**Confirm offboarding** is disabled until it is ticked and while the request
runs (D2). Buttons: **Back** · **Confirm offboarding**. Confirm is a plain
button outside any form, so Enter can never press it.

### 3.4 Closing before the confirm

Closing with anything filled in (Cancel, X, Escape, a click outside) asks
first (`alert-dialog`): **"Discard this offboarding?"** / "Nothing has been
saved. {name}'s profile is unchanged." Buttons **Keep editing** ·
**Discard**. An untouched dialog just closes. While the confirm (or the
letter after it) is on its way, closing and Back do nothing until it
answers; the letter made after the confirm is the one chosen at the press
(type and template captured then, never read again from the form).

### 3.5 Done

Title **"Offboarding confirmed"** (no longer "Offboarding Complete": it has
started, not finished). Badge "Confirmed". Text: future/today day: "{name}
now shows as Leaving. Last working day: {date}." · past day: "{name}'s
employment has ended. Last working day: {date}."

When a letter was chosen the client calls `POST .../letters` right after the
confirm (D3): success shows today's Signing Link card; a failure shows, in
amber, "The letter was not made: {reason}. Make it from the Offboarding
section." Company Property to Return as today. Button **Done**.

### 3.6 Generate Letter from the profile (an offboarding already confirmed)

The profile's **Generate Letter** opens the letter step alone (as today).
Its description says what the press does: "This makes a {termination}
letter for {name} with a signing link to send them." Buttons **Cancel** ·
**Generate Letter**. The dialog is the confirmation.

### 3.7 Changing the last working day

The save icon opens **"Change the last working day?"** with "From {old} to
{new}." and only the lines that apply: "Shifts after {new} are removed
(single shifts they are invited to stay)." · "The employment ends now:
{Resigned/Terminated}. From tomorrow the login opens My pay only and the
face no longer clocks in." · a Left profile moved to today or later: "The
login opens the whole app again until {new}; the status stays
{Resigned/Terminated}." (no login: "The status stays {Resigned/Terminated}.")
Buttons **Keep {old}** · **Change last day** (sends `confirmed: true`).

The Offboarding section's Status reads "Leaving · {Resignation/Termination}
on {last day}" while the person works out their notice (Leaving, status
still active); "Resigned" or "Terminated" only once the status is that.

### 3.8 Deleting an offboarding document

The bin asks **"Delete {file name}?"** / "It can't be brought back."
Buttons **Keep** · **Delete**.

### 3.9 Cancel offboarding (section 5 for what it does)

In the profile's Offboarding section (tab "Leaving & property"), at the
bottom: "Started by mistake?" and an outline button **Cancel offboarding**.
Shown when the profile has an open offboarding (`GET .../offboarding`
answers one) to a user who may edit it (managers; a termination needs
`hr.terminate_employee`, as editing one does). With an Onboard Again
employment planned it is disabled, with the hint "Cancel the planned Onboard
Again employment first." For an offboarding recorded, or whose last working
day passed, more than 30 days ago, the button is replaced by the line "This
offboarding is older than 30 days; use Onboard Again to keep them on." (the
server refuses it in the same words).

The dialog: **"Cancel this offboarding?"** / "Use this when it was started
by mistake. {name}'s profile goes back to how it was before:" then the lines
that apply:

- "Status back to {Active}; the last working day, reason and notice date are cleared."
- "The unsigned {termination} letter is withdrawn; its signing link stops working."
- "Company property return dates are set back."
- "The login opens the whole app again." (when it was in My pay only)
- "The offboarding checklist and its Attention alerts are removed."
- "The activity log keeps a record of the offboarding and of this cancellation."

and, in amber, what cannot come back, when it applies: "Shifts removed
after the last working day are not brought back; add them again on the
rota." A required field **"Why?"** prefilled "Started by mistake". Buttons
**Keep offboarding** · **Cancel offboarding** (red).

Toast after: "Offboarding cancelled" / "{name} is active again." plus, when
they apply, "Their till and Console roles were taken back when they left; a
Console administrator gives them back on Login users." (Onboard Again's own
words) and "Payroll's Month end still lists an exit for them; payroll
corrects it there." The Offboard button is back.

---

## 4. Server guard

### 4.1 The confirm door: `POST /api/employees/:employeeId/offboarding`

The existing door becomes the confirm endpoint; its writes, their order and
its single transaction stay as they are (the H16 pins in
`apps/api/test/s217b-r6.test.ts` and the order list in
`s217b-r6-review.test.ts` keep holding).

- Body gains `confirmed: z.literal(true)`. Without it: **400** "This page
  is out of date. Reload it, then review the offboarding and confirm it."
  and nothing written. An old browser tab still on today's bundle gets this
  answer on Continue: the intended outcome.
- Body gains `actionId` (uuid, optional for scripts; the dialog mints one
  when step 3 opens and keeps it for retries).
- New checks before any write: a real ISO last working day (today an
  invalid date reaches the database) and a real notice date when one is
  sent. A notice after the last day is accepted (review round 1).
- **Idempotent.** Inside the transaction, after the per-employee advisory
  lock, when an open offboarding exists: if the newest `offboarding_started`
  activity rows of this employee (read and `JSON.parse`d in a try, so an old
  non-JSON row is just skipped) carry this `actionId` for that offboarding,
  the answer is the same 201 and the same row, nothing written; otherwise
  409 as today. Two presses (or a lost reply and a retry) make one
  offboarding, one change record, six checklist items.
- **Snapshot for an exact undo.** The first `storage.logActivity` inside the
  transaction (`offboarding_started`) gets `metadataJson`:
  `{ actionId, offboardingId, before: { status, employmentState,
  offboardingType, endReason, lastWorkingDay, noticeDate, loginAccessMode,
  assets: [{ id, expectedReturnBy }] }, made: { changeId, attentionItemId } }`
  (the assets and the login are read on `tx` before the asset update; no
  pay field). Still two `logActivity` calls: the pin holds.
- Rights unchanged: `requireManager`; a termination also needs
  `hr.terminate_employee` (SCRUM-605).

### 4.2 `PATCH /api/employees/:employeeId/offboarding`

Unchanged, except: any body carrying `lastWorkingDay` must also carry
`confirmed: true` (a move removes shifts, can end the employment now or
open a Left login again), else **400** "This page is out of date. Reload
it, then change the last working day again and confirm it." The dialog of
3.7 always sends it; a tab on the old bundle (save icon, no question) gets
the 400. The 404 for an employee or offboarding out of reach still comes
first (the census order). Reason, notes and notice date alone need no
confirming.

### 4.3 `PATCH /api/employees/:id` (the general Save)

- Client: the update body no longer carries `status`, `endReason` or
  `lastWorkingDay` (`employee-editor-page.tsx:2954-2966`).
- Server, after the existing rights checks (so a manager's termination
  attempt still answers 403, as `tests/named-rights.check.ts` expects):
  **409** "Offboarding is changed from the Offboarding section, not here."
  when the body changes the status to or from resigned/terminated, changes
  `employmentState` or `offboardingType`, or carries a `lastWorkingDay`,
  `endReason` or `noticeDate` other than the stored one (dates compared as
  `YYYY-MM-DD`, so an old bundle sending back the stored values still saves).

### 4.4 Audit

Every write door above logs to `activity_log` inside its transaction, as
today; the new cancel adds `offboarding_cancelled` (5.4). Activity types are
a TypeScript list on a text column (`shared/schema.ts:1355-1417`; no
database check), so adding one needs no migration. The Activity Logbook
gets labels "Offboarding Started" and "Offboarding Cancelled"
(`activity-logbook-page.tsx:33`).

---

## 5. Cancel offboarding (started by mistake)

### 5.1 The door

`POST /api/employees/:employeeId/offboarding/cancel`, body
`{ confirmed: true, offboardingId, reason (1-500), actionId? }`, in a new
module `server/offboarding-cancel-routes.ts` registered from `routes.ts`
beside Onboard Again (`routes.ts:4935`). As SCRUM-794's doors, it sits
outside the 49-door census of `employeeParkGroups.ts`; its own check proves
the park-group fence (D6).

Rights: `requireAuth, requireManager`; the employee looked up in the
caller's park group and branch reach (`employeeOfParkGroup` +
`canUserAccessBranch`, another park group's answer 404); a termination also
needs `hr.terminate_employee`.

### 5.2 One transaction, under the offboarding lock

1. `pg_advisory_xact_lock(hashtext('employee_offboarding'), hashtext(id))`
   (the lock of create and Onboard Again); employee and open offboarding
   `for update`.
2. No open offboarding: if an `offboarding_cancelled` row of this employee
   carries this `actionId`, answer it again (200, nothing written); else
   404 "No offboarding to cancel."
3. `offboardingId` is not the open one: 409 "This offboarding has changed.
   Reload the profile."
4. Refusals, in words: recorded, or its last working day passed, more than
   30 days ago (409 "This offboarding is older than 30 days; use Onboard
   Again to keep them on."; review round 1: an old offboarding has no
   snapshot and would come back as a working profile); an Onboard Again
   employment planned (409 "Cancel the planned Onboard Again employment
   first."); a **signed** resignation or
   termination letter on this offboarding (409 "{Resignation} letter already
   signed, so this offboarding can't be cancelled. Use Onboard Again to keep
   them on.").
5. Restore the employee:
   - with the 4.1 snapshot: `status`, `employmentState`, `offboardingType`,
     `endReason`, `lastWorkingDay`, `noticeDate` exactly as `before`;
   - an offboarding recorded before this lane (no snapshot, the reported
     one): status `active` when it is now resigned/terminated (the Offboard
     button only exists on an active profile), `employmentState` ACTIVE, the
     other four cleared: the state Onboard Again's start writes for a
     working profile (`lib/onboardAgain.ts:90-103`).
6. Assets: snapshot → each unreturned asset whose return date still equals
   the offboarding's last day gets its `before` date back (one a manager
   has changed since is left alone); no snapshot → those dates are cleared.
7. Login (only one in the profile's park group, the create's backstop):
   `liftPayOnlyIfWorkingWithin(tx, userId)` after the last day is cleared;
   it lifts My pay only unless another profile of the same login has ended
   (the night run's own rule, `lib/payOnlyAccess.ts:156-167`). The answer
   says when the platform had already taken the till and Console roles back
   (`platformRestrictionDelivered`).
8. Remove what the offboarding made: its checklist items; its **unsigned**
   letters (their signing links then answer "Letter not found"); its change
   record (snapshot `changeId`; without one, the employee's
   resigned/terminated change with `created_at` equal to the offboarding's:
   both are `now()` of the same transaction); the offboarding row
   (`employee_engagements.offboarding_id` is `set null`; letters and
   checklist go first, as their foreign keys have no cascade).
9. Attention: the open `SHIFT_NEEDS_COVERAGE` item it raised (snapshot id,
   or the same `created_at` rule) is resolved by the actor; after the commit
   `evaluateForEmployee(id)` lets the engine resolve its rule items
   (Offboarding Unsigned, Incomplete Offboarding, Company property).
10. Activity: `offboarding_cancelled` "{name}'s offboarding was cancelled:
    {reason}" and `employment_state_changed` "... from {LEAVING|LEFT} to
    ACTIVE", both by the actor; the first carries `metadataJson`
    `{ actionId, reason, offboarding: <the deleted row>, restored, removed:
    { checklist, letterIds, changeId, attentionIds }, loginLifted,
    shiftsNotRestored }`. The `offboarding_started` row stays: history is
    kept.

Answer: `{ cancelled: true, status, employmentState, loginLifted,
platformRolesTakenBack, shiftsNotRestored, payrollExitRecorded }`.

### 5.3 What it does not bring back (said on screen, never hidden)

- Shifts deleted after the last day, by the night run (Leaving → Left) or by
  a last-day change (its `schedule_assignment_removed` row): no record holds
  them, so `shiftsNotRestored` is true and the dialog says so (D5).
- Uploaded documents stay on the profile (a person put them there).
- Payroll's own exit record (`payroll_offboarding`, Month end) is payroll's
  and is left as it is; the answer names it. Month end has no door to
  remove one today: raised for the owner (12.2).

### 5.4 After a cancel

The profile reads Active, the Offboard button is back, and a new offboarding
can be confirmed (the one-open index `employee_offboarding_one_open` is free
again because the row is gone).

---

## 6. The SCRUM-794 rulings, kept

- Offboard keeps the login and the face working until the last working day;
  the login is never switched off at Offboard (a past day still means My pay
  only at once, SCRUM-769). The confirm's own writes are unchanged.
- Onboard Again plans the next contract and start date and still follows a
  confirmed offboarding; a cancel is refused while one is planned.
- Duplicates folded into the login profile: the fold is not touched.
- Nothing reintroduces login-off at Offboard.

---

## 7. Files touched, and why no migration

**No migration** (D7). Production (`a583742b1`) has migrations up to 0061;
main has 0062 and 0063. A new 0064 cherry-picked onto the production branch
would sit after 0061 there and before 0062/0063 on main, and the migrator
skips migrations older than the last one applied: a real hazard. The
snapshot lives in `activity_log.metadata_json` (an existing text column) and
the cancel removes rows instead of marking them.

- `apps/oto-app/client/src/components/offboarding-modal.tsx`: the three
  steps, review, discard prompt, letter after confirm, "Not started" line,
  termination option by right
- `apps/oto-app/client/src/components/offboarding-cancel-dialog.tsx` (new)
- `apps/oto-app/client/src/pages/employee-editor-page.tsx`: Cancel
  offboarding button and dialog, the last-day and document confirmations,
  the general Save without offboarding fields
- `apps/oto-app/client/src/pages/activity-logbook-page.tsx`: two labels
- `apps/oto-app/server/routes.ts`: 4.1, 4.2, 4.3, the cancel module's
  registration
- `apps/oto-app/server/offboarding-cancel-routes.ts` (new) and
  `apps/oto-app/server/lib/offboardingCancel.ts` (new: the cancel as one
  function on a transaction, used by the route and by the production revert
  job of 11.4)
- `apps/oto-app/shared/schema.ts`: `offboarding_cancelled` in
  `activityTypes`
- tests and CI: section 8

---

## 8. Tests and gates

### 8.1 New `apps/oto-app/tests/offboarding-confirm.check.ts`

Migrated database, the app's routes through `tests/harness/serve-routes.ts`,
its own ZZ TEST park group.

1. POST without `confirmed`: 400; employee row, offboarding, change,
   checklist, activity and Attention counts all unchanged.
2. Confirm a resignation with a later day: 201, Leaving, status active,
   login full; the snapshot is in `offboarding_started`; the same `actionId`
   again: the same body, one offboarding, one change, six checklist items,
   two activity rows; another `actionId`: 409; two at once with one
   `actionId`: one offboarding.
3. Invalid last day, notice after last day: 400, nothing written.
4. Cancel: without `confirmed` 400; another park group's admin 404; a
   manager on a termination 403; a stale `offboardingId` 409; Onboard Again
   planned 409; a signed letter 409; each writes nothing.
5. Cancel a later-day offboarding: the employees row deep-equals its
   pre-offboarding read (but `updated_at`); one asset with a prior return
   date gets it back, one without gets null; checklist 0; the unsigned
   letter gone and its signing link 404; the change record gone; the
   coverage alert resolved; `offboarding_cancelled` with its metadata; a new
   confirm then works.
6. Cancel a past-day offboarding: the login back to full; with the
   platform's restriction marked delivered, `platformRolesTakenBack` true.
7. Cancel an offboarding without a snapshot (the snapshot stripped by SQL,
   the shape of the reported one): the fallback restore of 5.2.
8. Cancel after the night run (`transitionLeavingToLeft` for the day after):
   allowed, `shiftsNotRestored` true, Active again.
9. Cancel replayed with its `actionId`: 200, the same answer, one cancel row.
10. A failure injected (trigger) at the offboarding row's delete: nothing
    changed; the same request then succeeds.
11. `PATCH /api/employees/:id`: an admin's `status: "resigned"` 409; a
    different `lastWorkingDay` 409; the stored values sent back 200; a
    manager's `status: "terminated"` still 403.
12. `PATCH .../offboarding` to a past day without `confirmed` 400, with it
    200.

### 8.2 New `apps/oto-app/tests/offboarding-confirm-ui.check.ts`

jsdom against the real routes, the pattern of
`employee-onboard-again-ui.check.ts` (the profile page, its dialog and the
toaster, the app's auth provider), with the request log watched:

1. Open Offboard, fill every field, press **Enter** in Annual Leave: step 2,
   no POST, the database unchanged.
2. Next to step 3: the summary lines of 3.3; still no write; the badge reads
   Active.
3. Escape: "Discard this offboarding?"; Discard: nothing written.
4. Back to step 3: Confirm disabled until the tick; double-click Confirm:
   one POST with `confirmed: true` and an `actionId`, one offboarding; the
   Done screen; the badge Leaving.
5. Cancel offboarding: the dialog's lines; confirm: Active, the Offboard
   button back.
6. A manager without the right: "Termination (needs an admin)" disabled.
7. The last-day save icon opens 3.7; "Keep" sends no PATCH.

### 8.3 Existing files that change with the contract

- POST bodies gain `confirmed: true`: `tests/attention.check.ts:579`,
  `documents.check.ts:844, 923, 1235`, `employee-fold.check.ts:403`,
  `employee-left-access.check.ts:333`, `employee-onboard-again-ui.check.ts:274`,
  `employee-onboard-again.check.ts:646`, `named-rights.check.ts:330`,
  `signed-documents-routes.check.ts:431, 559`;
  `apps/api/test/s217b-r6-review.test.ts:1398, 1848, 1863, 2018`.
- Past-day PATCH bodies gain `confirmed: true`:
  `signed-documents-routes.check.ts:522`, `s217b-r6-review.test.ts:1522`.
- `tests/departed-deactivation.spec.ts:78-80` (Playwright): Next, "No letter
  now", Next, the tick, Confirm offboarding, Done.
- `.github/workflows/*.yml`: the two new checks in the OTO App job after
  the Onboard Again screen check (the UI one with
  `TSX_TSCONFIG_PATH: tests/tsconfig.jsx.json`).
- The census (49 doors, `{ review: 18, lift: 26, app: 1, port: 4 }`) and the
  H16 pins are expected to hold unchanged; any pin that moves is changed
  with its reason in the commit body, never loosened silently.

### 8.4 Gates (unpiped, before landing; no hosted-CI watching)

- `apps/oto-app`: `npm ci --ignore-scripts`, `npm run check:ratchet` (no new
  error in a changed file), `npm run build`; with `DATABASE_URL` naming a
  local database the app's migrator built (never staging or production) and
  `TZ=UTC`: the two new checks and every check of 8.3.
- `apps/api`: `pnpm --filter @oto/api typecheck`; eslint on the changed test
  files; vitest on `s217b-r6.test.ts` and every `test/*review*.test.ts`
  (they read the oto-app sources). The payroll route census in
  `s217b-r7-payroll-cross-review` already fails on main: noted, not fixed
  here.

---

## 9. Commits (CONTRIBUTING.md; explicit file lists; no attribution lines)

1. `docs(progress): plan the offboarding confirmation step` (this file)
2. `fix(oto-app): start an offboarding only on its confirm` (4.1-4.4 server,
   activity type and labels, the bodies of 8.3, check 8.1 items 1-3, 11, 12)
3. `feat(oto-app): cancel an offboarding started by mistake` (section 5,
   check 8.1 items 4-10)
4. `fix(oto-app): review the offboarding before it is confirmed` (section 3,
   the UI check, the Playwright spec, CI lines)
5. `docs(qa): staging proof of the offboarding confirmation` (section 10)

Each ends `Refs: SCRUM-1091`. Commits 2-4 are the production set.

---

## 10. Staging proof (ZZ TEST only)

Land on main (normal push, never force), then
`node scripts/agent/render.mjs deploy oto-app-staging <pushed SHA>`, poll
every 30 s, start at live. Pictures to
`docs/qa/proof-2026-12-01/SCRUM-1091/staging/`.

1. ZZ TEST Leaver A, active with a login and one unreturned asset with a
   return date. Open Offboard, fill everything, press Enter, go to step 3:
   picture of the summary; the profile behind it still **Active** (picture);
   a read-only job shows no offboarding row for A.
2. Close: "Discard this offboarding?" (picture), Discard; A unchanged.
3. Again, tick, Confirm offboarding with a letter: Done with the signing
   link (picture); badge Leaving.
4. Cancel offboarding (picture of the dialog's lines): A Active; the signing
   link now "Letter not found"; the asset's return date back; the logbook
   shows "Offboarding Cancelled" (picture).
5. ZZ TEST Leaver B, last day yesterday: confirm; login My pay only; cancel;
   login whole app again.
6. A ZZ TEST manager login: Termination shown "needs an admin".
7. Last-day change on a ZZ TEST offboarding: the 3.7 dialog (picture).
8. Clean-up: ZZ TEST rows left offboarded or cancelled, nothing real
   touched; a read-only count job shows the real offboarding count
   unchanged.

Jira SCRUM-1091: the pictures referenced in one plain comment; Deployed on
the staging proof.

---

## 11. Production release and the revert (only on the owner's word)

Production's HR app runs `a583742b1` (branch
`production/oto-app-signed-documents` = `6cd1569d7` + the SCRUM-1090/1057
commits). Plain main must not go there. Every file this lane touches is
identical on `a583742b1` and main except `routes.ts` (main has 8 more lines
of face clock-in, away from the offboarding routes) and `shared/schema.ts`
(main adds tables elsewhere), so the cherry-picks should apply clean.

### 11.1 Prepare (no deploy)

```
git fetch origin
git switch -c production/oto-app-offboarding-confirm a583742b1
git cherry-pick <commits 2, 3, 4 of section 9, as landed on main>
git diff --stat a583742b1..HEAD     # only the files of section 7 and 8.3
cd apps/oto-app && npm ci --ignore-scripts && npm run check:ratchet && npm run build
DATABASE_URL=<local migrated db> TZ=UTC npx tsx tests/offboarding-confirm.check.ts
DATABASE_URL=<local migrated db> TZ=UTC npx tsx tests/named-rights.check.ts
cd ../api && npx vitest run test/s217b-r6.test.ts test/s217b-r6-review.test.ts
git push origin production/oto-app-offboarding-confirm
```

No migration in the set, so the pre-deploy migrate is a no-op.

### 11.2 Release (on his word)

1. `node C:/oto-data/golive/scripts/deploy.mjs oto-app-production <branch SHA>`,
   then `deploy.mjs wait oto-app-production`.
2. Smoke on production without touching anyone: open Offboard on a profile,
   go to step 3, Discard; a read-only job shows no new offboarding row.
3. STATUS and the memory note "production HR app runs <SHA>".

### 11.3 Rollback

Redeploy `oto-app-production` at `a583742b1`. Nothing to undo in the data:
the lane adds no column, and a cancel already done stays done (its activity
rows remain readable on the old code as unlabelled types).

### 11.4 The reported profile

- **P0, read only, today** (section 0): a one-off job on
  `oto-app-production` (`node C:/oto-data/golive/scripts/job.mjs
  oto-app-production "node -e ..."` with the script as base64; `set
  search_path to otoapp`; `begin read only`). For every offboarding recorded
  in the last seven days (`S1091_SINCE` reaches further back), or, with
  `S1091_EMPLOYEE_ID`, every open offboarding of that employee whatever day
  it was recorded on (the click may be older than the 1 December report),
  it prints **ids and counts only**: offboarding and employee ids, type,
  created at, `recordedOn` (the Bangkok day it was recorded on), the last
  working day as past / today /
  future + days, the employee's status and state, the login's access mode,
  letters on it (signed / unsigned), checklist items, open Attention items,
  assets whose return date equals the last day, planned Onboard Again
  employments, a payroll exit record, earlier offboardings of the same
  employee (re-onboarded), and whether a change record shares its
  `created_at`. Its result goes to the owner with the ids, never a name.
- **P1, preferred, after 11.2:** a manager opens the reported profile,
  Offboarding section, **Cancel offboarding**, reason "Started by mistake".
  The no-snapshot restore of 5.2 applies. P0 is run again to read it back
  (Active, no open offboarding, login as before). Picture for the ticket
  from the logbook row only.
- **P2, only if P0 shows the last day is today or earlier, and only on his
  explicit word before 03:00 Bangkok:** a one-off revert job on the image
  production runs now, which carries the same steps as
  `lib/offboardingCancel.ts` written out in SQL for that one offboarding id:
  dry run first (prints what it would change, ids and counts), then
  `--write`, one transaction, refusing unless the id matches, was recorded
  on the day given as `S1091_CREATED_DAY` (no default: take it from P0's
  `recordedOn` for that row), is still open, has no signed letter and no
  planned Onboard Again;
  it writes the same `offboarding_cancelled` activity row with "SCRUM-1091
  revert" as the reason. The build lane writes it as
  `production-offboarding-revert.js` beside this plan and proves it on a
  ZZ TEST offboarding on staging first.

---

## 12. Decisions and points for the owner

### 12.1 Decided this way inside his go (said back to him on the ticket)

- **D1** No draft on the server: the dialog keeps the values while open and
  asks before discarding them. (A saved draft would need a migration, see
  D7.)
- **D2** A tick box "I have checked these details." before Confirm
  offboarding, besides the separate review step.
- **D3** The letter is made right after the confirm by its own door; a
  failure leaves the offboarding confirmed and says how to make the letter.
  (Making it in the same transaction would change the H16 write pins.)
- **D4** Cancel is refused when the letter has been signed or an Onboard
  Again employment is planned, and says why and what to do instead.
- **D5** Cancel is allowed after the night run has ended the employment, and
  says that the removed shifts do not come back (no record keeps them).
- **D6** The new cancel door lives in its own module, as SCRUM-794's doors
  do, outside the 49-door census; its own check proves its park-group fence.
- **D7** No migration (production/main migration order, section 7).
- **D8** The unsigned letters, checklist and change record of a cancelled
  offboarding are removed; the activity log keeps the full record.

### 12.2 For the owner (not blocking the build)

- Payroll's Month end has no way to remove an exit it recorded. A cancelled
  offboarding that payroll already recorded leaves that record; payroll
  would need a remove there (a follow-up ticket if he wants it).
- A manager without `hr.terminate_employee` can still make a termination
  **letter** from the profile for an offboarding an admin confirmed
  (`POST .../letters` has no such check). Left as is unless he says.

---

## 13. As built (1 December 2026)

On `lane/offboarding-confirm-20261201`, not pushed:

| Commit | What |
|---|---|
| `af66125ca` | fix(oto-app): start an offboarding only on its confirm (4.1-4.4, the bodies of 8.3, check 8.1 items 1-3, 11, 12) |
| `0e4787f4a` | feat(oto-app): cancel an offboarding started by mistake (section 5, check 8.1 items 4-10) |
| `b98a97311` | fix(oto-app): review the offboarding before it is confirmed (section 3, the UI check, the Playwright spec, CI lines) |
| `f6e26667d` | fix(oto-app): read a cancelled offboarding's days in the database |
| `fb8136fb7` | fix(oto-app): treat a confirmed offboarding as saved while its letter is made |
| this commit | the two production jobs of 11.4 and this section |

The production set is the five `fix`/`feat` commits. They cherry-pick
cleanly onto `a583742b1`; a local branch `production/oto-app-offboarding-confirm`
holds them (not pushed, no migration in the set).

### 13.1 Where the build differs from the plan

- **The action id uses the app's own receipts.** The confirm and the
  cancel keep their answer in `employee_action_receipts` (migration 0015,
  on production) instead of reading `offboarding_started` rows: the same
  id with the same body answers the first answer and writes nothing; the
  same id on another body or profile is refused (409 "This confirmation
  was already used for something else. Reload the profile and try
  again."). The snapshot still lives in the `offboarding_started` row's
  `metadata_json` (4.1).
- **A double press sends one request.** The dialog also holds the second
  press of the same click; the server's answer-once covers a lost reply.
- **Files.** The shared pieces are `server/lib/offboardingConfirm.ts`;
  the last-day question is its own `client/src/components/offboarding-last-day-dialog.tsx`.
- **Days read in the database.** The cancel reads the last working day and
  the Bangkok day of the confirm with `to_char` in the database (the stored
  times have no zone), and matches the confirm's change record and alert by
  the offboarding's own `created_at` in SQL (a JavaScript date drops the
  microseconds).
- **The cancel needs a reason** (1-500 characters; the dialog fills
  "Started by mistake").
- **`tests/bug-template-apply-stale-assignments.spec.ts`** (Playwright, not
  in CI) recorded a departure through the general save; it now confirms an
  offboarding instead.

### 13.2 The production jobs of 11.4 (written, proven locally, not run)

- `production-readonly-offboardings.js` (P0): every offboarding since
  `S1091_SINCE` (default: seven days before the run), or with
  `S1091_EMPLOYEE_ID` that employee's open offboardings whatever their day;
  ids, counts, states, `recordedOn` (the Bangkok day it was recorded on)
  and the last day as past/today/future only. Stored times are read in the
  database's own zone.
- `production-offboarding-revert.js` (P2): the no-snapshot cancel of one
  offboarding in SQL. Env: `S1091_OFFBOARDING_ID`, `S1091_EMPLOYEE_ID`,
  `S1091_CREATED_DAY` (required, no default: P0's `recordedOn` for that
  row), optional `S1091_ACTOR_ID`,
  and `S1091_WRITE=1` to write (otherwise a dry run that rolls back). It
  refuses (exit 3, nothing written) unless the id is that employee's open
  offboarding recorded on that Bangkok day, with no signed resignation or
  termination letter and no Onboard Again planned. As a job cannot run
  the attention engine, it also resolves the employee's open offboarding
  rule alerts (`MISSING_OFFBOARD_DOC`, `OFFBOARDING_DATES_INCOMPLETE`,
  `OFFBOARDING_LETTER_UNSIGNED`).
- Proven on a disposable embedded Postgres with ZZ TEST rows: a
  termination confirmed through the app's route for today with a letter
  made, its snapshot stripped (the shape of the reported one); P0 listed it
  (today, 1 unsigned letter, 6 checklist items, 1 property item due on the
  last day, 1 change record at the same instant); P2 refused a wrong day
  and a wrong id; the dry run wrote nothing; the write put the profile back
  (active, ACTIVE, the four fields cleared, the return date cleared), took
  away the checklist, the letter and the change record, kept the
  `offboarding_started` row and added `offboarding_cancelled` and the state
  change; a second run refused (no open offboarding); a signed letter was
  refused; a new offboarding could then be confirmed. Not yet run on
  staging (11.4 asks for a ZZ TEST run there first).

### 13.3 Gates (local, unpiped)

At `fb8136fb7`, on a disposable embedded Postgres (no Docker), `TZ=UTC`:

- `apps/oto-app`: `npm ci --ignore-scripts`; `npm run check:ratchet` exit 0
  (410/411, no new error in a changed file; it also notes main's
  `checklist-run.tsx` 13 -> 12, not this lane's); `npm run build` exit 0.
- The two new checks: `offboarding-confirm.check.ts` 23 passed,
  `offboarding-confirm-ui.check.ts` 7 passed.
- The checks of 8.3: `named-rights` 16, `attention` 25, `employee-fold` 29,
  `employee-left-access` 34, `employee-left-access-ui` 8,
  `employee-onboard-again` 46, `employee-onboard-again-ui` 4,
  `signed-documents-routes` 18, `documents` 43: all passed.
- `apps/api`: eslint on `test/s217b-r6-review.test.ts` clean; `tsc -p
  tsconfig.json` reports 3 errors, all in
  `packages/box-agent/src/terminal/native-serial.ts` (the `serialport`
  module is not installed in this worktree), none in a file this lane
  touches; vitest on `s217b-r6.test.ts` and every `test/*review*.test.ts`
  that reads the oto-app sources (60 files): 59 passed; the one failure is
  the known payroll route census in `s217b-r7-payroll-cross-review`, as on
  main.
- The Playwright specs changed (`departed-deactivation`,
  `bug-template-apply-stale-assignments`) were not run (not in CI).

### 13.4 Review round 1 (1 December 2026)

One commit on the lane fixes the review's items; it joins the production
set (cherry-pick it after the five when the production branch is
prepared, on his word).

- **Closing while the confirm is on its way (the must).** Escape, the X,
  a click outside and Back do nothing until the confirm (and the letter
  after it) answers; Back and the tick box are disabled meanwhile. The
  details and the letter choice (type, template, or none) are captured at
  the press and passed to the requests, so the letter is never read from a
  reset form. The UI check holds the confirm's request back, presses
  Escape, the X and Back, and proves no discard prompt, the dialog still on
  step 3, then no letter for "No letter now" and a termination letter for a
  termination. Run against the previous dialog, the same check fails.
- **Notice date after the last day:** accepted again (client and server);
  step 3 warns "The notice date is after the last working day." Only "is a
  date" is refused.
- **The last-day PATCH:** any `lastWorkingDay` needs `confirmed: true`
  (after the 404s, census order kept). The two stale-screen answers now say
  the page is out of date and to reload, review and confirm.
- **Cancel age:** refused (409) and not offered when the offboarding was
  recorded, or its last working day passed, more than 30 days ago
  (`CANCEL_OFFBOARDING_WITHIN_DAYS` in `shared/schema.ts`); 30 days exactly
  still cancels.
- **Wording:** the last-day question for a Left profile says "The login
  opens the whole app again until {day}; the status stays {Resigned}." The
  Offboarding section's Status is its own component
  (`offboarding-status-badge.tsx`): "Leaving · {Termination} on {day}"
  while the notice is worked out.
- **Checks added:** a manager cancels a resignation (200, the row as
  before, the activity row theirs); a manager of another branch gets 404
  and nothing changes; the 30-day refusal on both clocks; the UI checks of
  the hold, the Status badge, the too-old line and the Left-profile line.
- **Production jobs:** P0 looks back seven days by default, or lists one
  employee's open offboardings whatever their day, and prints `recordedOn`;
  P2's `S1091_CREATED_DAY` has no default (take P0's `recordedOn`). Both
  dry-run on the disposable database: P0 in both modes, P2 refusing without
  a day.

Gates of the round (local, unpiped, a disposable embedded Postgres, `TZ=UTC`):

- `apps/oto-app`: `npm run check:ratchet` exit 0 (410/411, the same note
  on main's `checklist-run.tsx`); `npm run build` exit 0.
- `offboarding-confirm.check.ts` 27 passed; `offboarding-confirm-ui.check.ts`
  12 passed (the new hold check fails against the previous dialog).
- `named-rights` 16, `attention` 25, `employee-fold` 29,
  `employee-left-access` 34, `employee-left-access-ui` 8,
  `employee-onboard-again` 46, `employee-onboard-again-ui` 4,
  `signed-documents-routes` 18, `documents` 43: all passed.
- `apps/api`: eslint on `test/s217b-r6-review.test.ts` clean; vitest on
  `s217b-r6.test.ts` and the `test/*review*.test.ts` files that read the
  oto-app sources (60 files): 59 passed, 989 tests; the one failure is the
  known payroll route census in `s217b-r7-payroll-cross-review` (68 routes
  against 65), as on main, not touched here.

### 13.5 Landed, proven on staging, production prepared (1 December 2026)

**Main.** origin/main was still `d48b96157`, the lane's base, so nothing was
rebased. Before the push, on the committed tree (`TZ=UTC`, a fresh embedded
Postgres migrated by the app's migrator): `check:ratchet` exit 0 (410/411),
`build` exit 0, `offboarding-confirm` 27 passed, `offboarding-confirm-ui` 12
passed. Pushed `d48b96157..6880dc60c` (the nine lane commits, `e22e05f30`
to `6880dc60c`) to main, fast-forward, normal push.

**Staging.** `oto-app-staging` deployed by name at `6880dc60c`, live at
07:56:27 UTC; the app answered that SHA as its version. The proof of
section 10 ran on one ZZ TEST employee (Head Office, active, no login), every
record after the deploy: Enter on step 1, step 3 and Discard left the profile
and the offboarding read exactly as before; Confirm offboarding with a letter
made it Leaving with a signing link; the last day's change asked first and
Keep changed nothing; Cancel offboarding put the profile back to the first
read, the signing link answered 404, and the logbook shows Offboarding
Started and Offboarding Cancelled. The ZZ TEST employee was then deleted
through the app (204). Pictures, scripts and the receipt:
`docs/qa/proof-2026-12-01/SCRUM-1091/staging/`.

Not run on staging: the manager's own cancel (the staging manager sign-in
has no HR app account; the check of 8.1 covers it), the ZZ TEST manager of
step 6, the last-day-yesterday profile of step 5, and 11.4's revert job (not
needed, below).

**The reported profile.** It was put back on the live HR app at 12:47
Bangkok on 1 December, on the owner's word, by a separate one-off change
(recorded on the ticket): Active, no offboarding, no Staff Movements entry,
login, face, contract and shifts never touched. The jobs of 11.4 and 13.2
are kept for reference only; nothing more is to run for it.

**Production branch, prepared and not deployed.** `production/oto-app-offboarding-confirm`
= `a583742b1` + the six code commits (the five of 13 and the review fix):
`cdd8e2fa7`, `e94a0e6a4`, `256547d5d`, `232748f40`, `a42d6aa99`,
`c239eda99` (the cherry-pick of `1ef09b4d0`), pushed at
`c239eda9904d629cbea7ba1dd7dfecf0ecc4da99`. All cherry-picks applied
clean; the offboarding files are byte-identical to main's. No migration (the
app's migrator: 60 of 60, as production). Gates in its own worktree
`C:/oto-lanes/codex-offboarding-production-20261201`, `TZ=UTC`, a fresh
database: `npm ci`, `check:ratchet` exit 0 (410/411), `build` exit 0;
`offboarding-confirm` 27, `offboarding-confirm-ui` 12, `named-rights` 16,
`documents` 43, `employee-left-access` 34, `employee-left-access-ui` 8,
`signed-documents-routes` 18, `employee-onboard-again` 46,
`employee-onboard-again-ui` 4, `employee-fold` 29, `attention` 25: all
passed. `apps/api` vitest on `s217b-r6.test.ts` and `s217b-r6-review.test.ts`:
100 of 101 passed; the one failure is the `beo-routes.ts` byte pin, which is
stale on `a583742b1` itself (production's test file pins `5a717716...`, its
`beo-routes.ts` is the same blob as main's, `8852aed7...`; main repaired
the pin in `d310b010b`); the lane does not touch either file.

Release, on the owner's word only (11.2):

1. `node C:/oto-data/golive/scripts/deploy.mjs oto-app-production c239eda9904d629cbea7ba1dd7dfecf0ecc4da99`
2. `node C:/oto-data/golive/scripts/deploy.mjs wait oto-app-production`
   (live, exit 0)
3. `https://oto-app-production.onrender.com/api/status` answers 200
   `"status":"ok"`; `/` answers 200; `deploy.mjs status` shows `c239eda99`;
   `deploy.mjs logs oto-app-production 15` has no start-up error.
4. Smoke without touching anyone: open Offboard on a profile, go to step 3,
   Discard; nothing is recorded.
5. Rollback: `node C:/oto-data/golive/scripts/deploy.mjs oto-app-production a583742b13213e98d2630ac105cc8dcbc671da68`
   (no data to undo, 11.3).
