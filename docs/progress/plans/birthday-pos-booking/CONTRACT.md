# Birthday booking at the POS: wave 1 hand-over contract

Ticket: SCRUM-1200. Plan: `PLAN.md` in this folder. Written against main `e5307c1d0`.
Three lanes build to this file in parallel; a joining step merges them. Where this
file and the plan differ, this file wins for wave 1.

## 1. Lane ownership

| Lane | Worktree / branch | Owns |
|---|---|---|
| APP | `C:/oto-lanes/birthday-app-20261209` / `lane/birthday-app-20261209` | `apps/oto-app/migrations/0074_*`; `apps/oto-app/server/directory/partyBookings.ts` (new: create service, overlap count, package list); `apps/oto-app/server/directory/partyBookingRoutes.ts` (new router, mounted in `server/routes.ts` next to `directoryEventRouter`); `apps/oto-app/server/lib/approvalCoversPartySlot.ts` (new, stub); `apps/oto-app/shared/partyBookingLabel.ts` (new); the two new `core_events` columns in `server/db/coreSchema.ts`; the calendar marker in `client/src/pages/studio/events.tsx`; the BEO's label and deposit-rule line (`client/src/components/beo/*` header / party details read-only line, `server/pdf.ts` one line) |
| TILL | `C:/oto-lanes/birthday-till-20261209` / `lane/birthday-till-20261209` | `apps/api/src/routes/party-bookings.ts` (new); `apps/api/src/services/party-booking.ts` (new); `apps/api/src/services/otoapp-directory.ts` (its two methods only, see 3.6); `apps/api/src/services/otoapp-events.ts` (the two tolerant columns, see 3.5); `packages/shared/src/party-booking.ts` (new); `packages/shared/src/events.ts` (two optional fields on `EventPartyViewSchema`); `packages/shared/src/permissions.ts` (section 5, both permissions); `apps/pos/src/components/parties/booking/*` (new); the "Birthday Sale" door in `apps/pos/src/components/till/StepIdentify.tsx`; "New booking" in `apps/pos/src/pages/Events.tsx`; the label and rule line in `apps/pos/src/components/parties/PartyDetail.tsx` and the Events list row |
| APPROVALS | `C:/oto-lanes/birthday-approvals-20261209` / `lane/birthday-approvals-20261209` | `apps/oto-app/migrations/0075_*`; `apps/oto-app/server/approval-requests.ts` (new: manager routes); `apps/oto-app/server/directory/approvalRequestRoutes.ts` (new); `approval_requests` in `server/db/coreSchema.ts`; `client/src/components/notification-bell.tsx`; `client/src/components/approval-request-popup.tsx` (new, mounted where the bell is); `apps/api/src/routes/approval-requests.ts` (new); `apps/api/src/services/approval-requests.ts` (new); `apps/api/src/services/otoapp-directory.ts` (its two methods only); `apps/pos/src/components/approvals/ApprovalRequestDialog.tsx` (new); then the counter deposit's tenders: `apps/api/src/services/party-counter-deposit.ts`, its refusal words in `packages/shared`, and the deposit dialog under `apps/pos/src/components/parties/` |

Shared-file rules:
- `otoapp-directory.ts`: each lane adds its own methods in its own block at the end of the `OtoAppDirectory` interface and of the returned object, nothing else. TILL also adds the optional `details` on a refusal (3.6).
- `server/db/coreSchema.ts`: APP appends its two `coreEvents` columns; APPROVALS appends `approvalRequests` at the end of the file.
- `server/routes.ts` (OTO App): each lane adds one `app.use(...)` line after `directoryNotificationRouter` (APP first line, APPROVALS second) and APPROVALS one `registerApprovalRequests(app)` call next to `registerLeaveBalanceRequests(app)`.
- Generated api types: each lane regenerates (`pnpm api-types:generate`) for its own branch; the joining step regenerates once after the merge and commits the result.
- `packages/shared/src/permissions.ts`: both lanes write the byte-identical lines of section 5, so the merge is clean.

## 2. Migration numbers

| Lane | Number | Content |
|---|---|---|
| APP | `apps/oto-app/migrations/0074_core_events_pos_booking.sql` | sequence, two columns, index, view (3.4, 3.5) |
| APPROVALS | `apps/oto-app/migrations/0075_approval_requests.sql` | enum value, table (4.1) |
| TILL | `packages/db` 0147 | not needed: the api stores no new rows (the booking is the app's, the deposit uses `pos.party_payment`). Take it only if truly needed |
| APPROVALS | `packages/db` 0148 | not needed: the request is the app's. Same rule |

Each OTO App migration also gets its entry in `apps/oto-app/migrations/meta` as the neighbouring migrations do.

## 3. Seam A: booking (APP provides, TILL consumes)

### 3.1 Create a party from the POS

`POST /api/directory/party-bookings`
Auth: `requireDirectoryClient(pool, "events:write")` (the key the api already holds); the tenant is the key's; the branch is the app branch with `lower(core_branch_id) = lower(coreBranchId)` in that tenant, else `409 branch_not_mapped`.

Request (zod `.strict()`):

```json
{
  "id": "uuid, minted by the api; a retry is a replay",
  "coreBranchId": "uuid, the platform branch",
  "eventDate": "yyyy-MM-dd",
  "startTime": "HH:mm",
  "packageTemplateId": "uuid of birthday_package_templates (active, this tenant, branch_id null or this branch)",
  "contactPhone": "+66812345678 (E.164, required)",
  "hostName": "string max 200, optional",
  "childName": "string max 200, optional",
  "kids": "int 0..100000, optional",
  "adults": "int 0..100000, optional",
  "note": "string max 2000, optional",
  "guestOrdersPaidBy": "guests_pay | host_pays (required)",
  "createdByName": "string 1..255 (the POS account's display name)",
  "approvalRequestId": "uuid, optional"
}
```

What is written, in one transaction (`inTransaction` as `createInboxBirthdayEvent`):
- `core_events`: `event_type 'birthday'`; `title` = `"<childName>'s birthday"` when a child name is given, else `"Birthday – <hostName>"`, else `"Birthday party"`; `event_date`, `start_time`; `end_time` = start + template `hours` (2 when the template has none), `HH:mm`; `num_children` / `num_adults`; `child_name`; `booking_name` and `parent_name` = `hostName`; `whatsapp_phone_raw` = `whatsapp_phone_e164` = `contactPhone`, `whatsapp_parse_valid true`; `internal_staff_notes` = `note`; `status` = the upcoming status value (below); `booking_number` and `guest_orders_paid_by` (3.4); `pos_created_by_name` = `createdByName`; no prepayment (the deposit is taken afterwards through the existing `POST /parties/:id/deposits`).
- The package: `applyPackageSnapshot(tx, { eventId, template })` (`server/lib/packageSnapshot.ts`), exactly as the BEO's package module applies it, so the BEO and `otoapp_v.event_packages` read it at once.
- Upcoming status value: the tenant's `event_statuses` row with `value = 'upcoming'`, else the one named "Upcoming" (case and spaces aside), else make the four defaults the way `tentativeStatusValue` does and use `'upcoming'`.

Overlap count (`countOverlappingParties(tx, { tenantId, branchId, eventDate, startTime, endTime, excludeEventId })`), under `pg_advisory_xact_lock(hashtextextended('otoapp.party_slot:' || branch_id || ':' || event_date, 0))`:
- counts `core_events` at the same app branch and `event_date`, `event_type in ('birthday','private_event','school_group')`, `not is_archived`, `status <> 'cancelled'`;
- a party's span is `[start_time, end_time)`; a party with no valid `end_time` spans `start_time + 2 hours`;
- two spans overlap when `a.start < b.end and b.start < a.end`.
- `overlapCount >= 3` and no covering approval: refuse `409 party_slot_needs_approval`, nothing written.
- With `approvalRequestId`: `approvalCoversPartySlot(tx, { tenantId, branchId, approvalRequestId, eventDate, startTime, eventId })` must return true, else the same 409. APP ships it in `server/lib/approvalCoversPartySlot.ts` as `export async function approvalCoversPartySlot(...): Promise<boolean> { return false; }`. The joining step wires it to 4.1: approved, same tenant, branch (`core_branch_id`), `request_type = 'party_fourth_at_time'`, `payload.eventDate` and `payload.startTime` equal, `used_by_event_id is null`; it then sets `used_by_event_id = eventId`.

Response `201` (replay `200`, same body, `replayed: true`; the same id with a different body or tenant is `409 id_in_use`):

```json
{
  "event": {
    "id": "uuid",
    "bookingNumber": "B-1001",
    "branchId": "app branch id",
    "coreBranchId": "uuid",
    "status": "upcoming",
    "statusName": "Upcoming",
    "eventDate": "2026-12-20",
    "startTime": "14:00",
    "endTime": "16:00",
    "packageTemplateId": "uuid",
    "packageName": "Birthday Package",
    "guestOrdersPaidBy": "host_pays",
    "createdAt": "ISO timestamp"
  },
  "overlapCount": 2,
  "replayed": false
}
```

`overlapCount` = the other parties overlapping this one when it was made.

Errors (`{ error, message, details? }`, as `send()` in `eventRoutes.ts`):

| Status | `error` | When | `details` |
|---|---|---|---|
| 400 | `Validation error` | body fails the schema | zod flatten |
| 404 | `package_not_found` | template missing, inactive, other tenant or other branch | |
| 409 | `branch_not_mapped` | no app branch for `coreBranchId` | |
| 409 | `id_in_use` | id taken by another event or another body | |
| 409 | `party_slot_needs_approval` | three or more overlapping, no covering approval | `{ "overlapCount": 3, "overlapping": [{ "id", "title", "startTime", "endTime", "status" }] }` |
| 422 | `phone_required` | `contactPhone` missing or not `^\+[1-9]\d{6,14}$` | |

The api answers its own codes: `PARTY_SLOT_NEEDS_APPROVAL` (409, same `details`), `PARTY_BOOKING_PHONE` (422, the api normalises with `normalizePhone` from `packages/shared`, default region TH, before calling), `PARTY_PACKAGE_NOT_FOUND` (404), `PARTY_BRANCH_NOT_MAPPED` (409).

### 3.2 Birthday packages for a date

`GET /api/directory/birthday-packages?coreBranchId=<uuid>`
Auth: `events:write`, tenant as above. The app has no rule that picks a day's price (its screens show both), so the price for a date is chosen by the api with the rule its party settlement already uses: `rateModeOf` in `apps/api/src/services/party-settlement.ts` (Saturday, Sunday or a POS branch holiday = weekend; `getRateModeForDate`). TILL exports that function and reuses it; no second rule.

Response `200`:

```json
{
  "packages": [
    {
      "templateId": "uuid",
      "name": "After School 10",
      "description": "text or null",
      "includedSummary": "text or null",
      "kidsIncluded": 10,
      "adultsIncluded": 10,
      "hours": 2,
      "priceWeekdaySatang": 0,
      "priceWeekendSatang": 0,
      "extraChildWeekdaySatang": null,
      "extraChildWeekendSatang": null,
      "extraAdultWeekdaySatang": null,
      "extraAdultWeekendSatang": null,
      "sortOrder": 0
    }
  ]
}
```

Rows: `is_active`, this tenant, `branch_id is null or = app branch`, ordered by `sort_order, name`. `priceWeekdaySatang` = `price_weekday ?? base_price`; `priceWeekendSatang` = `price_weekend ?? priceWeekdaySatang` (the fallbacks `otoapp_v.event_packages` documents). All money is satang already (SCRUM-803).

### 3.3 The api routes the POS calls (TILL)

| Route | Permission (target `branchId`) | Body / query | Answer |
|---|---|---|---|
| `GET /parties/booking/packages` | `pos:party:book` (query `branchId`) | `?branchId=<uuid>&date=yyyy-MM-dd` | `{ "date", "rateMode": "weekday"｜"weekend", "packages": [{ "templateId", "name", "description", "includedSummary", "kidsIncluded", "adultsIncluded", "hours", "priceSatang", "extraChildSatang", "extraAdultSatang" }] }` (prices for that date's rate) |
| `POST /parties/bookings` | `pos:party:book` (`body.branchId`) | `{ "id", "branchId", "eventDate", "startTime", "packageTemplateId", "contactPhone" (as typed), "hostName"?, "childName"?, "kids"?, "adults"?, "note"?, "guestOrdersPaidBy", "approvalRequestId"? }` | `201 { "eventId", "bookingNumber", "overlapCount", "replayed" }`; replay under `x-oto-replay` |

Every write: zod request and response schemas, the guard, the id the POS minted as the idempotency key (as `POST /parties/:id/deposits`), `audit.record` action `party.booking.create`, entity `party` / the event id, `after` = the body without the phone's digits beyond the last four. The deposit is then taken through the existing `POST /parties/:id/deposits`; the POS's parties of the day come from the existing events-of-the-day read.

### 3.4 Booking number and the deposit rule column (APP, migration 0074)

```sql
CREATE SEQUENCE IF NOT EXISTS core_event_booking_number_seq START 1001;
ALTER TABLE core_events ADD COLUMN IF NOT EXISTS booking_number text;
ALTER TABLE core_events ADD COLUMN IF NOT EXISTS guest_orders_paid_by text
  CHECK (guest_orders_paid_by IS NULL OR guest_orders_paid_by IN ('guests_pay', 'host_pays'));
ALTER TABLE core_events ADD COLUMN IF NOT EXISTS pos_created_by_name text;
CREATE UNIQUE INDEX IF NOT EXISTS uq_core_events_tenant_booking_number
  ON core_events (tenant_id, booking_number) WHERE booking_number IS NOT NULL;
```

- Format `B-<n>`, `n = nextval('core_event_booking_number_seq')`: short, readable, unique per tenant (the sequence is global, the index per tenant).
- Given only to a booking made at the POS in wave 1. Existing events keep `null`; nothing is backfilled.
- Drizzle: `bookingNumber: text("booking_number")`, `guestOrdersPaidBy: text("guest_orders_paid_by")`, `posCreatedByName: text("pos_created_by_name")` on `coreEvents`.

### 3.5 View columns the POS reads (APP, same migration)

`CREATE OR REPLACE VIEW otoapp_v.events` restated exactly as 0045 wrote it, with two columns APPENDED after `updated_at` (Postgres refuses any other position):

| Column | Type | Source |
|---|---|---|
| `booking_number` | text | `e.booking_number` |
| `guest_orders_paid_by` | text | `e.guest_orders_paid_by` |

TILL reads them tolerantly, so an api deployed before the app's migration (and every api test fixture that builds its own `otoapp_v.events`) keeps working: in `otoapp-events.ts` select `to_jsonb(ev) ->> 'booking_number' as booking_number, to_jsonb(ev) ->> 'guest_orders_paid_by' as guest_orders_paid_by` from `otoapp_v.events ev`, never the bare column names. `EventPartyViewSchema` gains `bookingNumber: z.string().nullable().optional()` and `guestOrdersPaidBy: z.enum(['guests_pay','host_pays']).nullable().optional()`.

### 3.6 The api's directory client (TILL)

`OtoAppDirectory` gains `listBirthdayPackages?(coreBranchId)` (GET 3.2) and `createPartyBooking?(body)` (POST 3.1), optional as the neighbours are. `DirectoryOutcome`'s refusal gains `details?: unknown`, filled by `post()` from the app's `details`, so `PARTY_SLOT_NEEDS_APPROVAL` carries the overlap count to the POS (`refusalOf` keeps only code and message today).

### 3.7 POS screens (TILL)

- "Birthday Sale" door on `StepIdentify.tsx` beside "Redeem Booking"; "New booking" on `Events.tsx`. Both open `components/parties/booking/BirthdayBookingFlow.tsx`.
- Steps: date and start time with the day's parties listed; package with the date's price; details (host, child, kids, adults, note); the required question "Who pays for what guests order during the party?" with "The host (on the party bill)" (`host_pays`) and "Each guest pays their own order" (`guests_pay`), no default; phone (required before Save); summary (Total = package price for the date, Paid, Balance); Save; then the optional deposit through the existing counter deposit.
- On `PARTY_SLOT_NEEDS_APPROVAL` the flow opens `ApprovalRequestDialog` (4.4) and, on approval, saves again with the same `id` plus `approvalRequestId`.

## 4. Seam B: approvals (APPROVALS provides, the joining step consumes)

### 4.1 Table (OTO App, migration 0075)

```sql
ALTER TYPE "notification_type" ADD VALUE IF NOT EXISTS 'approval_request';
CREATE TABLE IF NOT EXISTS approval_requests (
  id uuid PRIMARY KEY,                       -- minted by the api; a retry is a replay
  tenant_id uuid NOT NULL REFERENCES tenants(id),
  branch_id varchar NOT NULL REFERENCES branches(id),
  request_type text NOT NULL,                -- 'party_fourth_at_time' (generic text)
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  subject_type text NOT NULL,                -- 'party_slot'
  subject_id text,                           -- the event id once one exists, else null
  subject_label text NOT NULL,               -- what the manager reads: "Sat 20 Dec, 14:00 to 16:00, Birthday Package"
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','refused')),
  requested_by_name text NOT NULL,           -- the POS account's display name
  requested_by_account_id uuid,              -- the platform account
  decided_by_user_id varchar REFERENCES users(id),
  decision_note text,
  decided_at timestamptz,
  used_by_event_id uuid,                     -- set when a booking consumes the approval
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_approval_requests_tenant_branch_status ON approval_requests (tenant_id, branch_id, status);
```

`payload` for `party_fourth_at_time`: `{ "eventDate": "yyyy-MM-dd", "startTime": "HH:mm", "endTime": "HH:mm", "packageTemplateId": "uuid", "overlapCount": 3 }`.

Request types: `party_fourth_at_time` now. The type is free text checked by a zod enum in the routes (`APPROVAL_REQUEST_TYPES = ['party_fourth_at_time'] as const`), so a new type is a code change, never a migration.

### 4.2 Directory routes (the api calls them)

Auth `events:write` (the key the api holds; no new scope, so no key change on any environment).

`POST /api/directory/approval-requests`
```json
{ "id": "uuid", "coreBranchId": "uuid", "requestType": "party_fourth_at_time", "reason": "text",
  "subject": { "type": "party_slot", "id": null, "label": "text" },
  "payload": { }, "requestedByName": "text", "requestedByAccountId": "uuid" }
```
Answer `201` / replay `200`: `{ "request": ApprovalRequest, "replayed": bool }`; `404 branch_not_mapped`; `409 id_in_use`; `409 no_manager` (nobody can be told, nothing written). It inserts the row and, in the same transaction, one `notifications` row per manager (4.3): `type 'approval_request'`, `reference_type 'approval_request'`, `reference_id` = the request id, title `"Approval needed: <type words>"`, body `"<requestedByName>: <reason>"`.

`GET /api/directory/approval-requests/:id` → `200 { "request": ApprovalRequest }`; `404 approval_request_not_found` (other tenant too).

```json
ApprovalRequest = { "id", "coreBranchId", "requestType", "reason", "subject": { "type", "id", "label" },
  "payload", "status": "pending|approved|refused", "requestedByName", "decidedByName": "text|null",
  "decisionNote": "text|null", "decidedAt": "ISO|null", "createdAt": "ISO" }
```

### 4.3 OTO App manager routes and who is a manager

- `GET /api/approval-requests/pending` (`requireAuth`, `requireManager`): pending requests of the user's tenant at branches `canUserAccessBranch` allows, newest first.
- `POST /api/approval-requests/:id/decision` (`requireAuth`, `requireManager`), body `{ "decision": "approve" | "refuse", "note": "text max 1000, optional" }`: `for update` lock, branch access checked, `409` when already decided otherwise, the same decision again answers the stored state; marks the bell rows read; the decision is final.
- A manager: an active user, `access_mode = 'full'`, role in `global_admin, operator_admin, admin, manager` (`requireManager`), with `user_branch_access` at that branch or `all_branches` (the recipient query of `leave-balance-requests.ts`, with `manager` added).

### 4.4 The api routes the POS calls and the POS dialog

| Route | Permission (target `branchId`) | Body | Answer |
|---|---|---|---|
| `POST /approval-requests` | `pos:approval:request` (`body.branchId`) | `{ "id", "branchId", "requestType", "reason" (required, 1..1000), "subject": { "type", "id"?, "label" }, "payload" }` | `201 { "request": ApprovalRequest, "replayed" }`; audit `approval_request.create` |
| `GET /approval-requests/:id` | `pos:approval:request` (the request's branch) | | `200 { "request": ApprovalRequest }` |

POS component `apps/pos/src/components/approvals/ApprovalRequestDialog.tsx`:

```ts
export interface ApprovalRequestDialogProps {
  open: boolean;
  branchId: string;
  requestType: 'party_fourth_at_time';
  subject: { type: 'party_slot'; id?: string | null; label: string };
  payload: Record<string, unknown>;
  /** What the staff member reads above the reason box. */
  explanation: string;
  onApproved: (requestId: string) => void;
  onRefused: (note: string | null) => void;
  onClose: () => void;
}
```

It asks for the reason, sends once (id minted on open, kept on retry), then reads `GET /approval-requests/:id` every 5 seconds while open and pending, and shows "Waiting for a manager", then Approved or Refused with the manager's note.

### 4.5 Bell and popup

- Bell: the `notifications` rows of 4.2; `notification-bell.tsx` shows `approval_request` with its own icon and opens the popup on click.
- Popup: `client/src/components/approval-request-popup.tsx`, mounted beside the bell for managers, reads `GET /api/approval-requests/pending` on the bell's own refetch interval and opens for the oldest pending request not dismissed in this browser session: subject label, reason, who asked, Approve and Refuse with an optional note.

### 4.6 Counter deposit tenders (APPROVALS, after 4.1 to 4.5)

`POST /parties/:id/deposits` keeps its body (`PartyDepositBody`); the method check in `party-counter-deposit.ts` widens from cash and Other to cash, QR and card, each taken through the tender machine (`payments/attempt.ts`) exactly as the till's own sale takes it. Tests use the simulators only.

## 5. Permissions (`packages/shared/src/permissions.ts`)

Add to `PERMISSIONS`, directly after `'pos:party:deposit_update',`:

```ts
  /** SCRUM-1200 — book a birthday party at the POS (anyone who can sell at a till). */
  'pos:party:book',
  /** SCRUM-1200 — send a manager an approval request from the POS. */
  'pos:approval:request',
```

Add both to the `SELL` list, after `'pos:print:reprint',` (same two lines, same order), so `reception` and `branch_manager` get them; `operator_admin` and `platform_admin` get them through `ALL` / `PERMISSIONS`. Add their words to `permission-words.ts` if its test asks for every permission.

## 6. The derived label

For an event whose type is birthday (OTO App `core_events.event_type = 'birthday'`; POS `EventView.appEventType === 'birthday'`) and whose stored status value is not `cancelled`, `completed` or `in_progress` (OTO App `core_events.status`; POS `EventView.appStatus`), the label is "Confirmed" when the party's one deposit is above zero (OTO App `currentDeposit(billing, event).amountThb > 0` from `server/lib/partyDeposit.ts`; POS `EventView.party.depositSatang > 0`, the figure the api already serves with deposits taken at the POS laid over), otherwise "Pending deposit" (amber); any other event has no label and no stored status is changed. Functions: `partyBookingLabelOf({ appEventType, appStatus, depositSatang })` in `packages/shared/src/party-booking.ts` and `partyBookingLabelOf({ eventType, status, depositThb })` in `apps/oto-app/shared/partyBookingLabel.ts`, both answering `'pending_deposit' | 'confirmed' | null`.
