# Drop-off extra time: Pay later, settled at pick-up (SCRUM-1223)

Status: PLAN ONLY, 10 December 2026. Nothing is built until the owner answers the decisions below.

## What the owner asked

When staff add more time to a child's wristband that has a drop-off, the till offers Pay later, so the
parent pays when they come to collect the child. When the parent shows the pick-up QR code from their
receipt and staff scan it, the till shows at once that a balance is waiting, that it was added as Pay
later and by which member of staff, and offers the till's payment methods to settle it.

## How it works today (read from the code)

- Add time sits in the sale's detail (`apps/pos/src/components/history/SaleExtensions.tsx`), served by
  `apps/api/src/services/sale-extensions.ts`. Price: 300 baht per hour for each child on a 1 or 2 hour
  ticket. It is its own charge linked to the first sale, and the record already keeps who added it.
- The extra time reaches the child's clock, the gate and the band only when the charge is PAID
  (`sale-extension-lifecycle.ts`). Only one unpaid Add time per ticket is allowed.
- The pick-up QR code holds only the sale's reference (`packages/shared/src/child-pickup.ts`). Scanning
  it opens a read-only screen (`ChildPickupLookup.tsx`): the stay, the photo and the times. No money.
- The child is released from the Drop-Off board (`services/release.ts`). Release checks who collects
  and the photo. It does not look at any balance.
- End of Day lists held and part-paid sales. It has no line for money that is owed.
- Add time needs the connection: it does not work on the box's offline lane.

## What would be built

1. The Add time payment window gets a **Pay later (at pick-up)** button, only for a child with a
   drop-off or nanny stay. Pressing it adds the time at once (clock, gate, band reprint) and records
   the amount, the member of staff and the time.
2. The QR code itself does not change: it already names the sale, and the balance is read live when it
   is scanned. The pick-up screen shows a clear box: the amount to pay, "added as Pay later by <staff>
   at <time>", and a **Take payment** button that opens the normal payment window.
3. The Drop-Off board's release shows the same balance (decision 2).
4. End of Day gets a line for Pay later amounts not yet collected (decision 3).

## Decisions for the owner

1. **Who may give Pay later.** (a) any reception staff; (b) managers only. Recommended: (a).
2. **Pick-up with a balance still unpaid.** (a) the till does not release the child until it is paid,
   and a manager can let it through with a reason; (b) a warning only. Recommended: (a).
3. **A balance nobody paid by End of Day.** (a) End of Day lists it and a manager must mark it "not
   collected" before the day closes; (b) it simply stays listed and the day closes. Recommended: (a).
4. **More than one Pay later for the same child.** (a) allowed, all shown and paid together at
   pick-up; (b) one at a time: the first must be paid before more time is added. Recommended: (a).
5. **Only drop-off and nanny, or every Add time.** Recommended: drop-off and nanny only, where the
   child cannot leave without the pick-up.

## Not in this build

- No message to the parent when time is added as Pay later (it would need the send-confirm window).
- Pay later on the offline lane: Add time itself needs the connection.

## Size

API, one database change and the till. One builder, about two hours to staging, then a hand check at
the test station with cash.
