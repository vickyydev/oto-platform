# Till layout for the iPad mini (SCRUM-1213)

Asked for on 10 December 2026 after the till was tried on an iPad mini at the
park: the screen was too congested. A proposal with clickable screens and eight
decisions was answered the same afternoon. This is the build plan. Front-end
only (`apps/pos`); no API, database, box or permission change.

The approved screens are in [screens/](screens/), drawn at 1133 x 744. They are
the visual reference: spacing, sizes and where things sit. The till's own
colours, fonts and components are used, not the drawing's.

## The eight decisions, as answered

| # | Decision | Answer |
|---|---|---|
| 1 | The new top row | As drawn |
| 2 | Alerts | A red dot with a count on the settings button; details in Settings. Nothing else on the main screen |
| 3 | What can be hidden | Both: Focus mode, and the order panel folds |
| 4 | Promo code, voucher code, Issue a voucher, manual discount | One "Discount or voucher" button |
| 5 | Check-in tab | Hidden for reception; admins and managers check children in and out on their own accounts |
| 6 | The overdue bar | An amber count on the Check-in tab, seen only by accounts that have the tab |
| 7 | Show customer display | A "Customer screen" button at the right of the top row, plus the buttons already inside the steps |
| 8 | When | Everything before launch |

## Rules every till screen is held to

1. One scroll per column. Nothing scrolls inside something that already scrolls.
2. No scroll window under 300 px high. A step that does not fit becomes its own
   step or a full-height window.
3. The total and the Pay button never move and are never covered.
4. Controls staff press are at least 44 px high.
5. Quiet when all is well: a count on the settings button when something is
   wrong, and a message at the moment something stops what staff are doing.
6. Measured at 1133 x 744, 1133 x 660 and 1024 x 690.

## Part 1: the top row (`components/shared/StationHeader.tsx`)

One row, 56 px high, on every staff page that uses `StationHeader`.

- Left: logo, Settings button (gear), account chip (name, cut with an ellipsis
  at 150 px), Lock button.
- Middle: the tabs, in today's order and with today's destinations: Tickets,
  F&B, Shop, Events, Check-in (managers only, Part 4), History, Today,
  Messages with its unread count.
- Right: "Customer screen" button on the pages that have the display harness
  (Till, OrderStation, MerchStation), then the Focus button.
- The row never wraps and never scrolls sideways. Under 1100 px wide the
  Customer screen button shows its icon only.
- Removed from the main screen: the "Test harness" strip in `pages/Till.tsx`,
  `pages/OrderStation.tsx` and `pages/MerchStation.tsx`; the second header
  row; the people counter, branch switcher, printer chip, printing button,
  cash drawer button, theme buttons and pricing chip (all into Settings,
  Part 2); the station link banner, the low-stock strip and the overdue
  banner.
- "Weekday pricing" / "Weekend pricing" stays visible where a price is being
  chosen: a small pill on the ticket screens. It is also in Settings.

Names that stay exactly as they are, because tests and staff rely on them:
the tab texts; "Lock screen"; "Show customer display" and "Hide customer
display" as the accessible name of the Customer screen button (its visible
text is "Customer screen"); "Printing"; "Theme settings".

## Part 2: the Settings window (new, `components/shared/SettingsWindow.tsx`)

Opened by the Settings button. The existing dialog component, about 900 x 600
at iPad mini size and never taller than the screen. A list of sections on the
left (250 px), one pane on the right that scrolls as a single piece.

1. **Needs attention** (with the count). Every row the main screen showed
   before, with the same words and the same buttons:
   - the station link states from `StationLinkBanner` (till box not answering,
     offline, platform not reachable), with their existing actions;
   - each printer that needs attention from `PrinterHealthIndicator`, with
     "Open printing";
   - out of stock and low stock from the header's stock strip.
   When there is nothing: "Nothing needs attention."
2. **This till**: branch (`BranchSwitcher`), station, people in the park
   (`OccupancyChip`, with its "stale since" words), pricing today
   (`PricingModeIndicator`), and whatever the old Settings button opened
   (station settings), for the same accounts as today.
3. **Printing and cash drawer**: the Printing entry (same panel as today),
   the cash drawer / cash movement entry (`CashMovementButton`), printer states.
4. **Display**: light and dark (`ThemeMenu`'s choices), customer screen.
5. **Account**: name, Lock, and what `OperatorBadge` offers today.

The existing components are moved and re-used, not rewritten: their data,
permissions and actions do not change.

**The red dot.** The Settings button carries a red count when the count is
above zero. Count = 1 if the station link needs attention, plus 1 for each
printer that needs attention, plus 1 if anything is out of stock. Low stock
alone shows in Settings without adding to the count. Its accessible name
says the number ("Settings, 3 need attention").

**Messages at the moment of use stay.** A toast or a reason beside a disabled
button that appears when staff try something (a band not printed, Pay held
while offline) is untouched. Only the permanent rows move.

## Part 3: Focus mode (new, `lib/focusMode.ts`)

- The Focus button hides the top row and shows a 44 px strip: "Exit focus",
  a Tickets | F&B | Shop switch, the attention count when above zero (opens
  Settings), the Customer screen button, Lock.
- Kept for the session across Tickets, F&B and Shop; cleared on lock and
  sign-out. It is an in-app state; the browser's own full-screen call is not
  used (it breaks typing on iPad Safari).
- Nothing about selling changes in Focus mode.

## Part 4: Check-in for managers only (new, `lib/checkInAccess.ts`)

- One helper, `seesCheckIn(operator)`: true when `operator.role === 'manager'`,
  the till's existing manager flag (`auth/OperatorContext.tsx`).
- Used by: the tablet tabs, the phone till's navigation, every link or button
  that leads to `/drop-off`, and the `/drop-off` page itself, which sends an
  account without it back to Tickets.
- The overdue count (today's `OverstayBanner` number) becomes an amber count
  on the Check-in tab. The board itself is unchanged.
- Selling a Drop-Off or Nanny stay at the till is unchanged for everyone.

## Part 5: the Current Order panel

In `components/till/OrderSummary.tsx`, `components/fnb/FnbCart.tsx`,
`components/merch/MerchCart.tsx` and the column that holds them in the three
pages.

- The column, top to bottom: title with a fold button; the member line; the
  order lines as the only scrolling part (`flex-1 min-h-0 overflow-y-auto`);
  one "Discount or voucher" button; the totals; Cancel and Pay. The totals and
  the two buttons are fixed at the bottom.
- **Discount or voucher** (new, `components/shared/DiscountOrVoucherWindow.tsx`)
  opens a window holding the controls each cart has today (promo code, voucher
  code, Issue a voucher, manual discount), unchanged in behaviour, with the
  one-discount greying and reasons of SCRUM-1205. When a discount is applied
  the button says which one and its amount.
- **Fold**: the fold button shrinks the column to a 96 px rail showing the
  number of items, the total and Pay; a button opens it again. Remembered on
  the device. Pay on the rail does exactly what Pay in the panel does.
- **A sale left unpaid at this till** (the card with Resume and Cancel, and
  the Add Drop-Off one) leaves the order column and becomes a full-width bar
  at the top of the selling area, with the same words, buttons and permissions.

## Part 6: the screens with small scroll windows

Fixed against the rules above, measured at the three sizes:

- the group ticket screen (the number pad and the adults choice);
- the refund window when the arrived-guests warning shows (the tick box and
  the confirm button are below the fold today): the footer stays in view;
- any other till screen or window the measurement finds breaking rule 1, 2
  or 3.

## What does not change

Server code, permissions, prices, the logic of any flow, money and consent
wording, the customer display page, the kiosk, the Console, and the phone
till's own layout (apart from Part 4).

## Build and checks

- Two lanes in parallel: Parts 1 to 4, and Part 5. A third joins them and
  does Part 6.
- Each lane updates the tests that name what it moves, adds a measured test
  for what it builds, and runs the typecheck and those test files.
- Then by hand on staging at iPad mini size, with pictures on SCRUM-1213.
