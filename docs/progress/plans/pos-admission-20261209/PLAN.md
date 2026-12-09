# Reception admission changes: campaigns sale, ongoing-order edit, gate and order rules

Status on 9 December 2026: **plan proposed, nothing built, waiting for the owner's go.**
Tickets: SCRUM-1203 (campaigns sale: start screen, School Group, campaign
tickets), SCRUM-1204 (add Drop-Off to a visit already inside), SCRUM-1205 (gate
and order rules from the test day). The birthday booking is its own plan:
`docs/progress/plans/birthday-pos-booking/PLAN.md` (SCRUM-1200).

The POS launch is targeted for Friday 11 December 2026. Operations asks for the
admission changes first.

## 1. What is asked

Source: the operations proposal for the reception flow (8 December 2026), an
earlier development brief, and the notes written after the test day of
8 December. Where the two documents differ, this plan follows the 8 December
proposal and the notes (the owner has been asked to confirm, section 5).

**Reception start screen.** Three doors: Park Admission, School Group, Birthday
Sale.

**Park Admission** (individual and family visits, including campaigns):

1. Phone number: required, one per family order.
2. Customer category: Thai, Expat or Tourist; saved for returning guests;
   independent of the ticket chosen.
3. Tickets: regular tickets (1 Hour, 2 Hours, Full Day), campaign tickets, or
   Eat & Play. Different children may have different tickets in one order; paid
   and free tickets can be combined.
4. Guests and supervision: quantities, and Drop-Off or Nanny assigned to the
   child concerned.
5. Forms: no child form when the parent stays. Drop-Off and Nanny forms only
   when the child's age and the service need them, before payment.
6. Payment or zero-value confirmation, wristbands, gate access.

**Campaign tickets:**

| Ticket | Rules |
|---|---|
| First temporary campaign | 1 Hour, 2 Hours, Full Day at special prices; no extra conditions; until 31 December 2026 |
| Thai Kid Voucher | 2 Hours, THB 200; Thai guests only; physical voucher collected and attached to the receipt |
| Golden Ticket Entry | THB 0, Full Day; one child with one adult, or one child with Drop-Off; free child socks; no Nanny; physical ticket collected; further children need their own tickets; the revenue of the gift sale is not counted a second time |
| Golden Ticket sale | stays in Shop at THB 1,500; no visit, no wristbands |
| Eat & Play | its own price for every category; no campaign discounts |

Campaign tickets must be easy to switch on and off for later promotions without
changing the admission flow.

**School Group.** School or International Admission Ticket, number of children,
payment. No phone number, no individual forms, no wristbands. The quantity
counts in admission statistics and the sale is admission revenue, not
merchandise.

**Ongoing order.** When a parent decides to leave, reception adds Drop-Off to
the active visit; the form and the extra payment are completed before the
parent leaves; existing tickets, wristbands and visit history stay valid.

**Gate and order rules.** Ticket time starts at the first successful entrance
scan. A 15-minute grace period. After it, the exit gate refuses and shows that
a payment is needed; after payment the exit opens again. Emergency exit and an
override by authorised staff always available. One discount per order, no
stacking (the three rates are prices, not discounts). Eat & Play food credit is
shared across the family order.

## 2. What the code has today (read on main `ceb2c6a38`, 9 December 2026)

Already as asked, nothing to build:

- Phone number required on the till (customer display; no Skip).
- No child form when a parent stays: the supervision form opens only when the
  order has kids and no adult (`apps/pos/src/pages/Till.tsx`,
  `evaluateUnaccompanied`); age rules in `packages/shared/src/supervision.ts`
  (0 to 4 nanny, 5 to 8 drop-off, 9 and over none).
- Different tickets in one order as separate lines; an explicit zero price is
  valid; Drop-Off and Nanny lines belong to one child.
- One rate per order (`restateLinesToTier`).
- Golden Ticket: the shop item's sale mints a voucher
  (`promo.voucher_sale_item`, `apps/api/src/services/voucher-sale-issue.ts`) and
  makes no visit and no bands; redeeming it at the till gives a Full Day child
  ticket at zero with bands, the forgone value recorded as a promotion; a
  drop-off option exists. To verify on staging: the free adult and the free
  socks.
- Ticket time starts at the first entrance passage
  (`apps/api/src/services/band-entry-times.ts`).

Missing or different:

- **Start screen.** None. The till is one wizard that starts at the phone
  number; its first step has two side doors, Event Pass and Redeem Booking,
  which bypass the step machine and are the pattern for new doors.
- **School tickets.** Shop items today: reported as merchandise, left out of
  the guest counts, no visit. A ticket sale with no phone, no registration and
  no bands is blocked three times: the till asks the phone; kids with no adult
  open the supervision form and the api answers `SALE_KIDS_WITHOUT_REGISTRATION`
  (`apps/api/src/services/sale.ts`); `planBands` always makes a band for every
  kid and adult (`apps/api/src/services/bands.ts`).
- **Campaign tickets.** `pos.ticket_package`
  (`packages/db/src/schema/catalog.ts`) has prices per rate and per weekday or
  weekend, adult rules, freebies, a credit rule and an `active` flag, but no
  start or end date, no campaign grouping and no "voucher needed" mark. The
  Console's ticket editor never sends `active`
  (`packages/admin-screens/src/lifted/api/mappers.ts`); the till does not filter
  inactive packages (`apps/pos/src/api/catalogBridge.ts`) although sale pricing
  refuses them. A rate with no price is already refused on the ticket card, so
  a ticket priced for one rate only is in effect limited to that rate.
- **Add Drop-Off to a visit inside.** Not possible. After payment only Add time
  exists (`apps/api/src/services/sale-extensions.ts`: a separate charge sale
  linked to the source sale, minutes attached per band, bands reprinted).
  Blockers in the drop-off flow: the fee is only sold with a new ticket
  (`apps/pos/src/lib/dropoff.ts`); `loadChoice` needs the child's drop-off line
  on the same sale and allows one sale per stay
  (`apps/api/src/services/checkin.ts`, `CHECKIN_NOT_ON_SALE`,
  `CHECKIN_OTHER_SALE`); a new band is always made; the stay starts only when
  that new band is scanned at the entrance
  (`apps/api/src/services/gate-checkin.ts`); the form opens only when the cart
  has no adult; no route takes an existing sale or band as its target.
- **Finding an active visit.** History finds a sale by band scan, short code,
  receipt or member phone (not by the phone typed on the sale). A band scan at
  the till opens `WristbandLookup`. There is no list of who is inside on
  ordinary tickets.
- **Gate.** Grace is 0 minutes (`packages/box-agent/src/gate/decision.ts`).
  Over time, entry and exit are refused with `OVER_TIME`; the wording is
  editable per branch (`packages/shared/src/gate-messages.ts`). No overtime
  charge exists: the only way out is Add time in whole hours, THB 300 per child
  per hour, a constant in `packages/shared/src/extra-hour.ts`. An adults-only
  order and a Full Day pass cannot buy Add time, so that guest cannot pass the
  exit once over time. After a time refusal the box refreshes its band list and
  decides again. No staff override and no open command exist; the box only
  notices the gate being held open.
- **Discounts.** Manual discounts and promo codes can be combined
  (`packages/shared/src/cart-totals.ts`); a voucher excludes promo codes but
  not a manual discount.
- **Eat & Play credit.** One wallet per earning person, tied to that person's
  band (`apps/api/src/services/wallet.ts`). A wallet can hold several keys
  (`pos.wallet_key`), which is the way to one shared wallet per order.

## 3. Build

| Part | Ticket | Scope |
|---|---|---|
| A. Campaign tickets | SCRUM-1203 | On the ticket: campaign name, start and end date, on/off switch in the Console, optional "physical voucher needed". The till lists only tickets that are switched on and in date, as Regular and Campaigns. A voucher-needed ticket asks staff to confirm the voucher is collected and says so on the receipt. Set up the first campaign and Thai Kid Voucher on staging. |
| B. Start screen and School Group | SCRUM-1203 | Three doors on the reception screen. School Group: ticket, number of children, payment; a group ticket needs no phone, no registration and no bands; counted as admission revenue and in the guest counts. Built on top of the birthday booking's door on the same screen. |
| C. Add Drop-Off to an active visit | SCRUM-1204 | Find the visit by band scan or phone; choose the child; the family completes the form on the customer display; the service fee only, as a separate charge linked to the source sale; the child keeps the same band; the stay starts at once; the child appears on the check-in board; the pickup code prints on the charge's receipt. |
| D. Gate and order rules | SCRUM-1205 | 15-minute grace and the payment message at the exit; an "Allow exit" action for staff with a reason; one discount per order; one shared Eat & Play wallet per order. The gate part needs a box release on both counter boxes. |

Order: A and C first (they do not touch the birthday booking's files), B after
the birthday booking is joined, D after those.

## 4. Things to know

- A school group has no bands, so it cannot scan through the gate and is not in
  the live occupancy count; staff let the group through.
- A campaign price is a ticket price, not a discount, so it does not use up the
  one discount of an order. Golden Ticket Entry is recorded as a promotion
  today; whether that counts as the order's one discount must be decided in
  part D.
- Kids on a ticket line are counts, not named children; names appear on bands
  in the order reception confirmed them.

## 5. Open with the owner

1. Which document to follow: the 8 December proposal (three doors, campaign
   tickets inside Park Admission) or the earlier brief (Rates and Campaigns
   doors, campaigns before the phone, a child form on every visit).
2. The charge for Drop-Off added to a visit: proposed the normal drop-off
   service fee, no second ticket.
3. Gate rules this week (they need a box release on both counter boxes), with
   Add time in whole hours as the overtime payment and a staff "Allow exit".
4. The go to build.

## 6. Needed from operations

- The first campaign's prices for 1 Hour, 2 Hours and Full Day, and its adult
  price.
- The adult price with a Thai Kid Voucher ticket.
- The two school ticket prices.
