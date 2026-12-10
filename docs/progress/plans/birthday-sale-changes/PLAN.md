# Custom birthday sale: changes after the first counter test

Raised at the park's reception on 10 Dec 2026, after the first bookings made by
hand on the counter's iPad. **State (10 Dec, 19:10): go given 18:39. Pieces 1, 2 and 4 are on main and on staging; piece 3 is being built.**

## What was found

### The deposit refusal (a fault, cause proven on staging)

A custom party booked with children and no adults cannot take a deposit: the
till shows what is still to pay from the booking it just made, and the server
answers "Nothing is left to pay on this party".

- The server works out what a party owes by pricing it as Settle party would
  (`partyMoneyOf` in `apps/api/src/services/party-deposit-slip.ts`).
- That pricing refuses a party of children with no adult
  (`SALE_KIDS_WITHOUT_REGISTRATION`), a rule for the day of the party, at the door.
- Any refusal makes the read fall back to the party's tab, which is empty on the
  day of booking, so the most a deposit may take is 0.
- Seen on staging: the booked party's settlement preview answers 409 with that
  code, and its tab reads 0 in total and 0 outstanding.

The fix: the read of what a party owes before its day prices the party without
the door rule. The rule stays where it belongs, at the settlement.

### The keyboard on the customer screen

The family's name field opens the screen's own keyboard. The form is rebuilt
whenever the till publishes it under a new request (`HostForm key={requestId}`),
and what the family types is itself part of what the till publishes
(`useBirthdayDisplay`'s state key holds the whole cart). So taking a letter
republishes the form and closes the keyboard. This is the reading of the code;
the first step of the build reproduces it before changing anything.

### The keyboard on the iPad

An iPad hides its own keyboard while a keyboard-type device is connected, and a
barcode scanner on the USB-C port or over Bluetooth is one. Zebra documents an
"Apple iOS Virtual Keyboard Toggle" setting for its cordless scanners; whether
the counter's model has it is to be confirmed in its reference guide.

### Admission on a custom party

Today a custom party must hold one kids' ticket and one adults' entry: the till
(`customDraftProblemOf`), the shared rule (`customPartyLinesProblemOf`), the
server's pricing (`priceCustomBuild`) and the BEO (`writeAdmission`) all read
the party's guest counts and prices from those two lines. Making admission
optional changes all four, and needs the guest count held on its own.

## The pieces, in the order they land

Each lands on its own, so a fault in one never holds the others.

| # | Piece | Where | Covers |
|---|---|---|---|
| 1 | The deposit reads what the party owes without the door rule | server | request 4 |
| 2 | The custom birthday screens | till, customer screen | requests 1, 2, 3 (customer screen), 6, 7, 8, 9, 10 (till), 11, 12 |
| 3 | Admission is optional | till, server, BEO | request 5 |
| 4 | A manager sets who pays for guests' orders in the BEO | BEO | request 10 |

### Piece 2 in detail

1. Date and time: the day's parties and the start times stand beside the
   calendar at the counter iPad's width, so no scroll reaches the times.
2. Build the party: the column of chosen lines goes. The catalogue takes the
   full width. Each line in the order panel on the right opens its own controls
   on a press: quantity, Price list / Agreed price / Free as agreed, remove.
3. A search box over Programs, Decoration, Food & Drinks, Reservations and Shop.
4. Food & Drinks keeps four tabs: Party, Food, Drinks, Special.
5. Shop gets three tabs: Merchandise, Workshop, Tickets and passes (today they
   sit under Food & Drinks). An item moved this way must still reach the bill
   and the stock as before, and never the kitchen.
6. Host and guests: the guests box with Change goes; the Guests row of the order
   panel carries the change. The question of who pays for guests' orders is not
   asked, on the till or on the customer screen.
7. Customer screen: "Parent's name" in place of "Your name"; the keyboard stays
   open while the family types, and opens by itself on the first field.

## Decisions, answered by the owner on 10 Dec 2026

1. Admission is optional: the till takes a quick booking without final details, the event's managers finish the party later, and the kids are counted on the party day.
2. Every booking is stored as "the host pays" until a manager changes it in the BEO.
3. The scanners work over Bluetooth.

## The questions as they were asked

1. A party with no admission ticket: its guests buy their own tickets at
   reception on the day (recommended), or the party's children enter free.
2. While the question is hidden, a booking is stored as "each guest pays their
   own order" (recommended, the code's own fallback) or "the host pays".
3. Whether the scanners were connected to the iPads when the keyboard did not
   show.

## Done the same evening

- The till locks after one hour untouched, not two minutes (`723ce952b`).

## Landed

- Piece 2, the screens: `9e3912585`. A kids' ticket is still required on the till (`CUSTOM_PARTY_ADMISSION_REQUIRED`) until piece 3 lands.
- Piece 1, the deposit: `213088b39`.
- Piece 4, the BEO control: `f6a5580ea` (the HR app on staging only).

## Known limits

- An item under the Shop tabs that is a menu product is still stored as a food line, so it reaches the kitchen plan and is read-only after booking, as before.
- The HR app's own money read still shows no quote for a party of children with no adult.
