# Birthday booking at the POS: plan

Ticket: SCRUM-1200 (birthday booking at the POS).
Status: **wave 1 in build since 9 December 2026.** The lanes build to `CONTRACT.md`
in this folder, which wins over this plan where they differ.
Lane branch: `lane/birthday-pos-20261209` (worktree `C:/oto-lanes/birthday-pos-20261209`).

The flow was drawn as a 14-step page and answered by the operations lead on
9 December 2026. The owner then settled the open points the same day. This file
is the agreed flow, what the code has today, and the build order.

## 1. The agreed flow

Booking, at reception or in the restaurant:

1. Staff presses Birthday Sale. The POS does not ask for a phone number first.
2. The POS opens the booking calendar. Staff chooses the date and start time.
   The POS sets the weekday or weekend price and shows the parties already
   booked that day.
3. Fewer than three parties at that time: continue. A fourth needs a manager's
   approval (section 3).
4. Staff chooses the party type: After School 10, After School 20, Birthday
   Package, or Custom Party.
5. Details now or later: extra kids and adults, program, decoration, food and
   drinks, table or zone reservation, shop items. Everything can also be added
   later on the POS or in the BEO.
6. The POS shows the summary: every line with its price, then Total, Paid and
   Balance.
7. One phone number is required before the booking can be saved.
8. A deposit is optional and can be any amount. Without one the booking is saved
   and stays Pending.
9. The booking gets one booking number and appears at once in the OTO App, on
   the Events calendar and as a BEO. Changes on either side show on the other.
10. The POS prepares a WhatsApp confirmation; staff checks it and presses Send.
11. The sales manager completes the BEO in the OTO App as today.

Party day:

12. Staff opens the booking from the calendar or by its number.
13. As each guest arrives staff presses Issue Kids Band or Issue Adult Band; the
    POS prints one band and counts arrived against booked (Kids 7 / 10).
14. Guests leave and come back through the gate with their band. A party band is
    valid the full day.
15. Food, drinks and shop items are added to the party during the party.
16. The POS works out the final price from real attendance, what the package
    includes and what was ordered.
17. Final payment: the deposit and anything already paid come off, the balance
    is paid, the booking is Completed on the POS and in the OTO App.

## 2. Decisions taken (9 December 2026)

| # | Point | Decision |
|---|---|---|
| 1 | Who may book | Any reception or restaurant staff: anyone who can sell at a till |
| 2 | Phone number | Always required, one per booking, asked before saving, not first |
| 3 | No deposit | Allowed; the booking stays Pending and keeps its time with no limit. It must read clearly as pending deposit, on the calendar too |
| 4 | Pending to Confirmed | When a deposit of any amount is paid; no separate confirmation by the sales manager |
| 5 | Fourth party at the same time | A manager must approve |
| 6 | Confirmation | WhatsApp message (there is always a number) |
| 7 | Party wristband | Valid at the gate the full day |
| 8 | Cancelled booking | A manager decides each time what happens to the deposit. This replaces the earlier answer on SCRUM-1126. Built in wave 2 |
| 9 | Deposit | A payment towards the party bill, not a credit: money paid in advance that comes off the final bill |
| 10 | Who pays for guests' orders | At booking the POS asks the host one required question: "Who pays for what guests order during the party?" Two answers: "The host (on the party bill)" (`host_pays`) or "Each guest pays their own order" (`guests_pay`); there is no third answer. Wave 1 asks, stores and shows it on the POS party page and on the BEO; applying it to orders on party day is wave 2 |
| 12 | Deposit tender | Optional, any amount, taken with the POS's own payment methods: cash, QR and card |
| 11 | Manager approval | The staff member's request, with a reason, reaches the manager in the OTO App as a bell notification and a popup to approve or refuse |

Not yet confirmed by the operations lead: extra guests beyond the package's
included guests are charged at the package's extra price when their band is
issued.

## 3. Rules to build

- **Pending deposit.** A booking with nothing paid shows "Pending deposit"
  (amber) on the POS party list and party page, on the OTO App calendar and on
  the BEO. The first deposit turns it to "Confirmed" without anyone pressing
  anything.
- **Three parties.** Parties at the same branch whose times overlap are counted;
  a Pending booking counts, a cancelled one does not. The fourth is held as
  "Waiting for manager" until the request is approved or refused.
- **Approval request.** One mechanism for every request type: who asks, the
  branch, the request type, the reason, what it concerns, pending / approved /
  refused, who decided and their note. Managers and admins with access to that
  branch get the bell and a popup with Approve and Refuse. The POS shows the
  outcome and continues only on approval. Wave 1 request type: a fourth party
  at the same time. Wave 2: cancelling a booking that holds a deposit (the
  manager chooses keep, or hand back an amount).
- **Who pays for guests' orders** (owner, 9 December 2026): the deposit is only
  a payment towards the party bill, not a credit. The booking stores the host's
  answer to "Who pays for what guests order during the party?", `host_pays` or
  `guests_pay`, asked once at booking and shown on the POS party page and the
  BEO. Wave 2 applies it on party day: with `host_pays` a guest's order goes on
  the party bill; with `guests_pay` each guest pays their own order.
- **Pending deposit label.** Derived, never stored: a birthday party that is not
  cancelled, completed or in progress reads "Pending deposit" with nothing paid
  and "Confirmed" with any deposit paid. A booking made at the POS is stored
  with the OTO App's existing upcoming status value. The exact rule is section 6
  of `CONTRACT.md`.

## 4. What the code has today (read on main `ceb2c6a38`)

Reusable as it is:

- The party record is the OTO App's (`core_events`, `beo_event_billing`,
  `beo_package_snapshots`). The POS reads it through the `otoapp_v` views
  (`apps/api/src/services/otoapp-events.ts`) and writes back through the
  directory API (`apps/oto-app/server/directory/eventWrites.ts`: edits, attendees,
  check-ins).
- Events tab on the POS (`apps/pos/src/pages/Events.tsx`, route `/parties`) and
  the party page (`components/parties/PartyDetail.tsx`): bill, deposit, charges,
  settle.
- Counter deposit: `POST /parties/:id/deposits`
  (`apps/api/src/services/party-counter-deposit.ts`), cash or "Other" only,
  counted on the End of Day `party_prepay` line, taken off at settlement as the
  tender "Deposit (paid in advance)".
- Party bill during the party: `POST /parties/:id/charges` (`pos.party_charge`);
  after settlement `pos.party_additional_bill`, one open at a time, own receipt.
- Package templates with weekday and weekend prices and extra kid / extra adult
  prices (`birthday_package_templates`).
- The OTO App bell (`notifications`, `notification-service.ts`,
  `notification-bell.tsx`) and the ask / decide pattern of
  `server/leave-balance-requests.ts`.
- Event check-in bands (`apps/api/src/services/event-checkins.ts`).

Exists, needs extending:

- `POST /api/directory/events` creates a party only from the Inbox and only
  with a gateway-verified deposit. It needs a POS mode: package, date and time,
  required phone, optional deposit.
- Statuses: only Upcoming, In Progress, Completed, Cancelled and the Inbox's
  Tentative. The POS shows every other value as Upcoming
  (`packages/shared/src/events.ts`). Nothing changes a status when a deposit is
  paid or a party is settled.
- The OTO App calendar colours birthdays by branch, with no unpaid marker
  (`client/src/pages/studio/events.tsx`).
- The till is one wizard that asks the phone number first
  (`apps/pos/src/pages/Till.tsx`, `components/till/StepIdentify.tsx`); the first
  step has two side doors (Event Pass, Redeem Booking). There is no start screen
  with sale types.
- Additional bills record no payer and allow one open bill at a time.
- Bands: issued per named attendee, or all at once at settlement. Validity is
  first entry plus the package's hours; a band with no hours has no end time.
- The two After School packages have no extra kid or extra adult price; the POS
  refuses to settle a party that needs one (`PARTY_EXTRA_ADULT_NOT_PRICED`).
- The send previews (`SendToFamilyWindow`) cover the menu link and deposit
  messages only and need an Inbox conversation.

Does not exist:

- Creating a party from the POS, a booking calendar on the POS, a booking number.
- Any count or limit of parties at the same time.
- A stored approval request that reaches a manager, from any POS feature.
- Handing a deposit back on a cancellation.
- The over-the-deposit setting.
- A party confirmation message.
- Custom Party and minimum spend.

## 5. Build order

| Phase | Scope | Depends on |
|---|---|---|
| A (wave 1) | Booking at the POS for the three fixed packages: Birthday Sale door, calendar with booked parties, package and price, the required "who pays for what guests order during the party" question, required phone, summary, optional deposit in cash, QR or card, booking number, write to the OTO App, Pending deposit / Confirmed on the POS, the OTO App calendar and the BEO | given 9 December 2026 |
| B (wave 1) | Approval requests: request with reason from the POS, bell and popup in the OTO App, fourth party | given 9 December 2026; runs beside A |
| B2 (wave 2) | Cancelling a booking that holds a deposit, through an approval request | A and B |
| C | Party day: open by booking number, band per arrival with a count, full-day validity, extras at the package's extra price, Completed at final payment | A; extra prices for the After School packages |
| D (wave 2) | Applying the stored "who pays for what guests order" answer to orders on party day, payer on a guest's bill, several guest bills open at once | A |
| E | WhatsApp confirmation with check and Send | A; an approved message template |
| F | Custom Party and minimum spend | the operations lead's rules and figures |

Each phase goes to staging by name after local checks, with proof there, before
the next starts. Production follows only on the owner's word.

## 6. Settled with the owner on 9 December 2026

1. Who pays for guests' orders: one required question at booking, `host_pays`
   or `guests_pay` (decision 10).
2. The Birthday Sale door: on the till's first screen beside Redeem Booking, and
   as "New booking" on the Events tab.
3. Deposit tender: the POS's own payment methods, cash, QR and card (decision 12).
4. The go for wave 1 (phases A and B).

## 7. Needed from the operations lead

- Extra kid and extra adult prices for the two After School packages.
- The answer on extra guests (section 2, last line).
- Minimum spend figures and Custom Party rules, for phase F.
