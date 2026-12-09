# Birthday booking inside the till: hand-over contract

SCRUM-1200. The two build lanes build to this file. It changes screens only:
the booking's api calls, rules and stored values stay as they are (section 5).
Written from the code on `lane/birthday-inflow-20261209` (base `571a898e8`).

## 1. Lane ownership

| Lane | Worktree | Owns |
|---|---|---|
| TILL | `C:/oto-lanes/campaigns-core-20261209` | The in-till booking flow, the 30-day calendar component, the Events tab, the api calendar read (section 3), the hook that publishes the booking to the display and applies what the customer enters, and `apps/pos/src/lib/displaySession.ts` (the till side of the transport). |
| DISPLAY | `C:/oto-lanes/gate-rules-20261209` | Everything the customer display shows and collects for a birthday booking: `apps/pos/src/pages/Display.tsx`, the new display component, `apps/pos/src/lib/displaySendQueue.ts`, the display's i18n keys, and the box side of the transport in `packages/box-agent/src/station-session.ts` (and `packages/shared/src/display-presentation.ts` if its diagnostic view needs the new kind). |
| BOTH | | `packages/shared/src/display-birthday.ts` and its one export line, added by both with the identical content in section 2.5, so the branches merge cleanly. Neither lane edits it afterwards without telling the other. |

Neither lane edits a file the other owns. A lane that needs something there
names it in its report.

## 2. The seam

### 2.1 The transport (the existing one, nothing new)

The till and the display talk only through the station session document
(`packages/shared/src/station-session.ts`, `StationSessionDocumentSchema`).
The box (`packages/box-agent/src/station-session.ts`; the virtual box in
`apps/api` runs the same package) is its only writer and sends a full snapshot
to both screens after every change; the display gets the customer view made by
`redactForCustomer`.

- **Till to display.** The till publishes a presentation
  `{ stage, step, cart, member, totals, payment, prompt }` with the intent
  `session.publish_display` (box `station-session.ts:1204`). In the POS this is
  `useStationDisplay` / `StationDisplayState` (`apps/pos/src/lib/displaySession.ts:647`, `:716`).
  The till page already holds the display with `useTicketDisplay`
  (`apps/pos/src/pages/Till.tsx:4538`, `linkedDisplay`), and a screen inside
  the till takes it over with `linkedDisplay.handover(state)` and gives it back
  with the cleanup it returns, as Add Drop-Off does
  (`displayHandoff={linkedDisplay.handover}`, `Till.tsx:5351`, `:5459`). The
  birthday flow does the same: no second publisher.
- **Display to till.** The display sends an intent (`send(type, payload)`,
  `Display.tsx:369`) with no lease; the box writes the answer into
  `document.prompt.answer` and the till reads it from its next snapshot
  (`readDisplayAnswer`, `displaySession.ts:412`) and receives it through
  `StationDisplayState.onAnswer` while its hand-over is held.
- **How a new kind of screen is added today** (tender, `SCRUM-859`): a cart
  `kind` with its own zod schema and `read…Cart(value, stage)` in
  `packages/shared`; the box accepts it in `session.publish_display` and passes
  it in `customerDisplayCart` / `redactForCustomer`; `Display.tsx` picks the
  component by `document.cart.kind` before falling back to
  `readTicketDisplayView`. A new display answer is a new `display.*` intent in
  the box's intent table with `sources: ['display']`, its stage, and its answer
  schema (as `display.consent`, `station-session.ts:1348`).

### 2.2 Stages

`step` (the document's ticket wizard position) is always `null` for a
birthday publication, so the consent (`step 7`) and child review (`step 8`)
rules never match it. The booking's own step rides in the cart.

| Flow step (till) | `cart.step` | `document.stage` | `prompt` | `payment` |
|---|---|---|---|---|
| 1 Date and time | `when` | `order` | null | null |
| 2 Package | `package` | `order` | null | null |
| 3 Host and guests | `host` | `input` | `{ kind: 'birthday_form', requestId }` | null |
| 4 Summary | `summary` | `order` | null | null |
| 5 Booked, deposit being taken | `deposit` | `payment` | null | `DisplayPayment` when the method has a QR attempt, else null |
| 5 Booked | `booked` | `thankyou` | null | null |

`member` and `totals` are always null. Money is in satang in the cart.

### 2.3 What the till publishes

`cart: DisplayBirthdayCart` (section 2.5), built by the TILL lane from the
draft (`BookingDraft`, `apps/pos/src/components/parties/booking/bookingDraft.ts:17`)
and the chosen package (`PartyBookingPackage`):

- `bookingKey` = `BookingDraft.id` (minted when the flow opens; a new booking is a new key).
- `date` = `draft.date`, `startTime` = `draft.startTime` (null while empty),
  `endTime` = `bookingEndTimeOf(startTime, package.hours)`.
- `rateMode` = the packages answer's `rateMode` for that date.
- `package` = `{ name, priceSatang }` of the chosen package.
- `kids`, `adults` = `guestCountOf(kidsText | adultsText)` when a number, else null.
- `form` = `{ hostName, phone, childName, guestOrdersPaidBy }` as the draft holds them now
  (whoever typed them last). `note` is NEVER sent (staff text; also a denied key).
- `summary` = `bookingSummaryOf(pkg, paidSatang)` (lines, total, paid, balance), from step `summary` on.
- `deposit` = `{ amountSatang, methodKind: paymentMethodKind(method), methodLabel: paymentMethodLabel(method), status }`
  on step `deposit` only; `status` is `choosing` (no method yet), `collecting`
  (after "Take deposit", before "Deposit received"), `received`.
- A QR deposit (the deposit window's own QR, `usePartyDepositQr`): while its QR
  waits for the gateway, `payment` is the tender's `DisplayPayment` (the QR and
  the amount) and `status` is `collecting`; with no QR on screen (not shown yet,
  cancelled, expired) `payment` is null and `status` is `choosing`; once the
  gateway confirms and the deposit is read back, `payment` is null and `status`
  is `received`. Nothing is recorded on a press.
- `booked` = `{ bookingNumber, label }` on step `booked` (label `pending_deposit`
  or `confirmed`, `partyBookingLabelOf`).

The hand-over key (`StationDisplayState.key`) is
`birthday:${bookingKey}:${step}:${JSON of the cart}` so every change republishes.
`supported: true`. `endsOnLock`: not set: a lock keeps the draft, and the
display keeps the booking screen until the flow ends (the existing lock
farewell is unchanged).

### 2.4 What the display sends back

One intent, `display.birthday_form` (`BIRTHDAY_FORM_INTENT`), only on step
`host` (stage `input`, prompt kind `birthday_form`):

```
intent.type    = 'display.birthday_form'
intent.actionId = a new id per send (max 64)
intent.payload = { requestId: <prompt.requestId>, entries: BirthdayFormEntries }
```

- `entries` holds EVERY field the customer has entered on this form (this
  `requestId`), each at its latest value: `hostName`, `phone` (digits from the
  display's own keypad, as typed; the api normalises it at Save),
  `childName`, `guestOrdersPaidBy` (`guests_pay` | `host_pays`, the two large
  buttons). A field the customer never touched is absent. Cumulative, so a
  lost or overtaken send loses nothing.
- When: on each change, debounced about 400 ms, and at once on a button
  press. It goes again by itself (as the consent form's `fill`): the display
  lane adds it to `goesAgainByItself` and `SENT_AGAIN_WHEN_BACK`
  (`displaySendQueue.ts`). It never locks the form.
- The box writes `document.prompt.answer = { type: 'birthday_form', actionId, payload }`
  and `answeredAt` (server time), checked with `BirthdayFormAnswerSchema`;
  `sources: ['display']`, `stages: ['input']`, `requiresLease: false`,
  `advanceSequence: true` (as `display.consent`). It refuses (`not_permitted`)
  when the open prompt is not `birthday_form` with that `requestId`, the cart
  is not a `birthday` cart on step `host`, or the payload has other keys.
  On a republish with the same prompt `kind` and `requestId` the box keeps
  the answer (the existing rule at `station-session.ts:1260`).
- **Last entry wins.** The till keeps, per field, the value it last took
  from the display. For each field in a new answer (new `actionId`) whose
  value differs from that, it sets the draft field and records it. Staff
  typing on the till change only the draft. So whichever of the two changed a
  field last is what the draft holds, and the next publication shows it on
  both screens. While a display field has focus, the display shows its own
  typing for that field and the published value for the others.
- The till reads it by a `birthday_form` branch in `readDisplayAnswer` and a
  `BirthdayFormAnswer` member of `DisplayAnswer` (`displaySession.ts:41`, TILL
  lane), received through the hand-over's `onAnswer`.

### 2.5 The shared file (identical in both lanes)

`packages/shared/src/display-birthday.ts`, and in
`packages/shared/src/index.ts` the line `export * from './display-birthday';`
directly after `export * from './display-tender';`:

```ts
import { z } from 'zod';
import { PARTY_DEPOSIT_RULES } from './party-booking';
import type { StationSessionStage } from './station-session';

/**
 * SCRUM-1200 — a birthday booking made at the till, on its paired customer
 * display: what the till shows the family while it books, and the host's
 * details the family fills in. Only this booking: never a member record,
 * another family's party, or the staff note.
 */
export const BIRTHDAY_DISPLAY_STEPS = ['when', 'package', 'host', 'summary', 'deposit', 'booked'] as const;
export type BirthdayDisplayStep = (typeof BIRTHDAY_DISPLAY_STEPS)[number];

/** The document stage each step is published under. */
export const BIRTHDAY_DISPLAY_STAGE: Record<BirthdayDisplayStep, StationSessionStage> = {
  when: 'order', package: 'order', host: 'input', summary: 'order', deposit: 'payment', booked: 'thankyou',
};

export const BIRTHDAY_FORM_INTENT = 'display.birthday_form';

const satang = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const clockTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const guests = z.number().int().min(0).max(100_000);
const requestId = z.string().min(1).max(64);

export const DisplayBirthdayFormSchema = z.object({
  hostName: z.string().max(200),
  phone: z.string().max(40),
  childName: z.string().max(200),
  guestOrdersPaidBy: z.enum(PARTY_DEPOSIT_RULES).nullable(),
}).strict();
export type DisplayBirthdayForm = z.infer<typeof DisplayBirthdayFormSchema>;

export const DisplayBirthdayCartSchema = z.object({
  kind: z.literal('birthday'),
  supported: z.literal(true),
  bookingKey: z.string().uuid(),
  step: z.enum(BIRTHDAY_DISPLAY_STEPS),
  date: isoDate.nullable(),
  startTime: clockTime.nullable(),
  endTime: clockTime.nullable(),
  rateMode: z.enum(['weekday', 'weekend']).nullable(),
  package: z.object({ name: z.string().min(1).max(200), priceSatang: satang }).strict().nullable(),
  kids: guests.nullable(),
  adults: guests.nullable(),
  form: DisplayBirthdayFormSchema,
  summary: z.object({
    lines: z.array(z.object({ label: z.string().min(1).max(200), amountSatang: satang }).strict()).max(50),
    totalSatang: satang, paidSatang: satang, balanceSatang: satang,
  }).strict().nullable(),
  deposit: z.object({
    amountSatang: satang,
    methodKind: z.string().max(32).nullable(),
    methodLabel: z.string().max(100).nullable(),
    status: z.enum(['choosing', 'collecting', 'received']),
  }).strict().nullable(),
  booked: z.object({
    bookingNumber: z.string().max(40).nullable(),
    label: z.enum(['pending_deposit', 'confirmed']).nullable(),
  }).strict().nullable(),
}).strict();
export type DisplayBirthdayCart = z.infer<typeof DisplayBirthdayCartSchema>;

/** The cart as published for `stage`, or null when it does not belong to that stage. */
export function readDisplayBirthdayCart(value: unknown, stage: string): DisplayBirthdayCart | null {
  const parsed = DisplayBirthdayCartSchema.safeParse(value);
  if (!parsed.success) return null;
  const cart = parsed.data;
  if (BIRTHDAY_DISPLAY_STAGE[cart.step] !== stage) return null;
  if ((cart.step === 'summary' || cart.step === 'deposit' || cart.step === 'booked') && !cart.summary) return null;
  if ((cart.step === 'deposit') !== (cart.deposit !== null)) return null;
  if ((cart.step === 'booked') !== (cart.booked !== null)) return null;
  return cart;
}

export const BirthdayFormPromptSchema = z.object({ kind: z.literal('birthday_form'), requestId }).strict();
export type BirthdayFormPrompt = z.infer<typeof BirthdayFormPromptSchema>;

export const BirthdayFormEntriesSchema = z.object({
  hostName: z.string().max(200),
  phone: z.string().max(40),
  childName: z.string().max(200),
  guestOrdersPaidBy: z.enum(PARTY_DEPOSIT_RULES),
}).partial().strict();
export type BirthdayFormEntries = z.infer<typeof BirthdayFormEntriesSchema>;

export const BirthdayFormAnswerSchema = z.object({
  type: z.literal('birthday_form'),
  actionId: z.string().min(1).max(64),
  payload: z.object({ requestId, entries: BirthdayFormEntriesSchema }).strict(),
}).strict();
export type BirthdayFormAnswer = z.infer<typeof BirthdayFormAnswerSchema>;

/** The prompt as the document holds it once answered. */
export const BirthdayFormDocumentPromptSchema = BirthdayFormPromptSchema.extend({
  answer: BirthdayFormAnswerSchema.optional(),
  answeredAt: z.string().nullable().optional(),
});
```

### 2.6 The box's rules for the new kind (DISPLAY lane)

In `session.publish_display`: a `birthday` cart passes only through
`readDisplayBirthdayCart(cart, stage)`; with it `member` and `totals` must be
null; `prompt` must be null, or `BirthdayFormPromptSchema` on step `host`;
`payment` must be null or a valid `DisplayPaymentSchema` and only on step
`deposit`; otherwise `not_permitted`. In `customerDisplayCart` and
`redactForCustomer`: the cart goes out as `readDisplayBirthdayCart` returns
it, `member` and `totals` null, `payment` as parsed, the prompt through
`BirthdayFormDocumentPromptSchema` (or null). Every other kind behaves
exactly as before.

### 2.7 When the booking ends

Done, Discard (after "Discard this booking?"), leaving the flow, or sign-out:
the till calls the cleanup its `handover` returned; `useTicketDisplay` puts
the till's own presentation back (the welcome screen at the start screen). The
display shows whatever the next snapshot holds; a cart that is no longer
`birthday` ends the birthday screen at once, and no booking value stays on
the display (the display component holds nothing past its `bookingKey`). A
till lock keeps the hand-over and the draft. The display's language choice is
never touched.

### 2.8 Display texts

English is the source; the display lane adds keys `display.birthday.*` to
`apps/pos/src/i18n/dictionary.ts` with Thai as the display's other new texts
are handled. The till sends data only (names, numbers, enum values); the
display words the payer answers itself (English = `PARTY_DEPOSIT_RULE_WORDS`,
question = `PARTY_DEPOSIT_RULE_QUESTION`).

## 3. The calendar read (TILL lane)

`GET /events/calendar` in `apps/api/src/routes/events.ts`, beside `GET /events`.

- Guard: `config: { permission: 'pos:event:read', target: { branchId: 'query.branchId' } }`, as `GET /events`.
- Query `EventCalendarQuerySchema` (in `packages/shared/src/events.ts`, TILL lane):
  `{ branchId: uuid, from: IsoDate, to: IsoDate, type?: OTO_EVENT_TYPES }`;
  `to >= from`, at most 42 days inclusive, else 400.
- Source: `listBranchEvents(db, { branchId, from, to })` (`apps/api/src/services/otoapp-events.ts:307`),
  the same read as `eventsForDay`, inside `seamRead` (503 `EVENTS_SEAM_NOT_GRANTED`, never an empty list),
  branch loaded inside the caller's operator as `eventsForDay` does; one row per day an event is listed on
  (the `eventListedOn` rule, so a camp appears on each day of its range, minus its cancelled days);
  archived left out; `cancelled` rows are returned (the till hides them; the Events filter decides).
- Response `EventCalendarAnswerSchema`:

```ts
{
  branchId: string,
  from: IsoDate, to: IsoDate,
  days: { date: IsoDate, rateMode: 'weekday' | 'weekend' }[],   // every day from..to, by rateModeOf (party-settlement)
  events: {
    id: string,
    date: IsoDate,                    // the day this row is listed on
    type: 'party' | 'camp' | 'event', // the Events filter
    appEventType: string,
    status: OtoEventStatus,
    title: string,
    startTime: string,                // HH:mm
    endTime: string | null,
    packageName: string | null,       // otoapp_v.event_packages.package's name, read for the range's events in one query;
                                      // same reading as the local packageNameOf in party-booking-confirmation.ts
                                      // (copy it into events-calendar.ts, do not edit that file); null without a row
    kids: number | null,              // expectedKids
    adults: number | null,            // expectedAdults
    label: 'pending_deposit' | 'confirmed' | null, // partyBookingLabelOf
    bookingNumber: string | null,
  }[],                                // sorted by date, then start time
}
```

The POS calls it through `apps/pos/src/api/events.ts` after regenerating the
generated api types (the script in `package.json`) and running its check. No
names, phone numbers or notes in this answer.

## 4. Names each lane creates

TILL lane:

- `apps/pos/src/components/parties/booking/BirthdaySaleFlow.tsx`: the in-till flow (steps, step bar, side panel).
- `apps/pos/src/components/parties/booking/BirthdayOrderPanel.tsx`: the always-visible chosen-so-far and price panel.
- `apps/pos/src/components/parties/booking/BirthdayDepositStep.tsx`: the deposit inside step 5, using the deposit window's own method list (`getEnabledPaymentMethods().filter(m => isPartyDepositTender(m.kind))`) and the same deposit call.
- `apps/pos/src/components/parties/booking/useBirthdayDisplay.ts`: builds `DisplayBirthdayCart`, hands the display over, applies `BirthdayFormAnswer`.
- `apps/pos/src/components/parties/booking/birthdayDisplayCart.ts`: pure cart builder (unit-tested).
- `apps/pos/src/components/parties/calendar/PartyCalendar.tsx`: the 30-day calendar (Events tab and step 1).
- `apps/pos/src/components/parties/calendar/partyCalendar.ts`: pure date and grouping helpers.
- `apps/api/src/services/events-calendar.ts`: `eventsCalendar(db, q)`.
- Shared names: `EventCalendarQuerySchema`, `EventCalendarItemSchema`, `EventCalendarAnswerSchema` in `packages/shared/src/events.ts`.
- `BirthdayBookingFlow.tsx`, `BookingConfirmationWindow.tsx`, `PartyDepositModal.tsx` stay where they are (other lanes land fixes in them tonight); the new flow uses their exports, it does not move them.

DISPLAY lane:

- `apps/pos/src/components/display/BirthdayCustomerDisplay.tsx`: every birthday screen on the display, including the host form with the display's own keypad for the phone number.
- `apps/pos/src/components/display/birthdayDisplay.ts`: pure helpers (which screen, entries to send, debounce).
- The `display.birthday_form` intent, the cart and prompt rules in `packages/box-agent/src/station-session.ts`.
- `display.birthday.*` keys in `apps/pos/src/i18n/dictionary.ts`.

## 5. What must not change

- `GET /parties/booking/packages`, `POST /parties/bookings` (idempotency key `party-booking:<draft id>`), `PartyBookingBodySchema`.
- The fourth-party rule: `overlappingPartiesOf`, `needsManagerApproval` (`PARTY_SLOT_LIMIT`), the approval request and the save again with `approvalRequestId`.
- `bookingDraftProblems` / `whenProblems` validation, `bookingSummaryOf`, `partyBookingLabelOf`.
- The deposit: `partiesApi.deposit` (`party-deposit:<paymentId>`), its methods (`isPartyDepositTender`), its rules (no more than still to pay, card needs approval code and TID, nothing recorded before "Deposit received").
- The confirmation check-and-send window (`BookingConfirmationWindow`).
- `GET /events` and every existing display screen, cart kind, prompt and intent; Park Admission, Campaigns and every hand-over into the till.
