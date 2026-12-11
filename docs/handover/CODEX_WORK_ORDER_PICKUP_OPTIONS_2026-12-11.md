# Codex work order: Takeaway and No Serve on the pick-up code window (SCRUM-1265)

Written 11 December 2026, 17:35, launch day. The owner's go, in his words:
"Delegate it to codex". Relayed questions never narrow it.

**This belongs to Agent A, the tills agent**, and follows
`CODEX_PARALLEL_RULES_2026-12-11.md` (two Codex agents at once): claim the
files there before editing, no migration for this ticket.

This sits beside `CODEX_WORK_ORDER_TILLS_2026-12-11.md`. Its sections 6
(how to work), 7 (staging rules) and 8 (gates) apply here unchanged. In
particular: fresh worktree, never `git stash`, never release to production
during opening hours, production only after closing on the owner's go.

## 1. What the owner asked for

He sent a picture of the pick-up code window with two option cards above the
number field, each with a switch: **Takeaway** (box icon) and **No Serve**
(cup icon). When Takeaway is on, the number field shows a small **TAKEAWAY**
badge beside `# 5`. The window's line reads "Prints on the receipt and goes
to the kitchen & bar." The buttons are Cancel and "Continue to payment · ฿230".
The picture is kept privately at
`C:\oto-data\golive\pickup-options-owner-picture-2026-12-11.png`: follow it.
It is not in the repository and must not be added (public repository).

His answers, 11 December:

1. **Takeaway**: the kitchen slip and the bar slip print
   **`TAKEAWAY - #<pick-up code>`** at the very top.
2. **No Serve**: the order prints **no kitchen slip and no bar slip**. The
   customer receipt still prints.
3. A No Serve order **still needs a pick-up number**, as today.
4. **No price change** for either option.
5. The label is **"No Serve"**. There is no "bar sale" option; do not add one.
6. No rule ties No Serve to drinks only: it is a switch staff choose per order.

## 2. What exists today (read from main, 32533b246)

- `apps/pos/src/components/fnb/PickupCodeModal.tsx`: the window. Number
  keypad only, no switches. `onConfirm(code, claimId)`.
- `apps/pos/src/api/sales.ts` (~272): the pick-up code rides with the order.
- `apps/api/src/services/sale.ts`: `pickupCode` is stored on each `fnb_item`
  line's payload (~2808), read back by `recordedPickupCode` (~1371),
  required before an F&B sale is finalised (~4310), bound to the food
  number list (~4731).
- `apps/api/src/services/sale-printing.ts` and `prep-slips.ts`: the server
  composes the kitchen and bar slips. `packages/print/src/templates/prep.ts`
  `buildPrepTicket` prints: optional CHECK COPY band, header, VOID/UPDATED
  band, the black **KITCHEN / BAR** station band, then `#<orderRef>` and the
  time.
- `apps/pos/src/lib/fnb.ts` `buildPrepTickets` and `lib/printRouting.tsx`:
  the till's own slip list (confirmation screen, routing).
- `apps/api/src/services/payments/offline.ts` (~256, ~604): the offline cart
  carries `pickupCode`. Check how slips print when the station is offline.
- The staff check printer copy (`order_check` job, live since 14:20) is a copy
  of the kitchen and bar slips with a CHECK COPY band.

## 3. The build

1. **Window.** Two option cards with switches above the number field, as in
   the picture, both off by default, independent of each other. Takeaway on
   shows the TAKEAWAY badge in the number field. Keep the keypad, Clear,
   backspace, Cancel and Continue as they are. Keep the SCRUM-1233 rule (a
   number in use is taken again at once).
2. **Saved with the order.** `takeaway` and `noServe` travel with the sale
   the same way `pickupCode` does (line payload or sale, your choice; say
   which), online and offline. Reopening the window on the same order shows
   the switches as saved. An edited order keeps them.
3. **Takeaway on the slips.** The kitchen slip, the bar slip and their CHECK
   COPY print a black band **`TAKEAWAY - #5`** as the first band after the
   header (above KITCHEN / BAR; a VOID/UPDATED band stays first if present).
   A VOID or UPDATED slip for a takeaway order also carries it.
4. **No Serve.** No kitchen slip, no bar slip, so no CHECK COPY either. The
   receipt prints as today. The number is still claimed.
5. **Receipt and History.** The receipt shows `TAKEAWAY - #5` where it shows
   the pick-up code today; History's sale shows Takeaway and No Serve as
   small labels. No price, tax or service charge change.
6. **A clear warning, never a silent block** (owner's standing rule): when No
   Serve is on and the order has kitchen or bar items, the window says under
   the switch "No kitchen or bar slip will print for this order." It does not
   stop the sale.
7. **The box.** Prefer changes on the server and the till only, so no box
   install is needed. If the offline path needs a box change, say so and
   hold it for gate G3.

## 4. Tests and proof

- Unit tests: the prep template with the TAKEAWAY band (normal, check copy,
  void); the slip routing skipping kitchen and bar for No Serve; the sale
  keeping both flags through save, edit and read-back; offline cart.
- **Staging: never press Charge on an F&B or Shop order.** Staging prints on
  the park's real kitchen and bar printers. Prove the slips with the print
  preview, rendered slip images from the template, or the dev print sink; prove
  the window with screenshots on staging up to the payment screen and Cancel
  there.
- Screenshots of the window (both switches, badge, warning) and a rendered
  TAKEAWAY slip attached to SCRUM-1265 before it moves to Deployed.

## 5. Release

Land on main, deploy staging by name, report. Production api and till release
only **after closing, on the owner's go**, together with or after the
SCRUM-1253/1254 release (G1). Never an api older than `c4c8598a7` on
production while the stations carry `order_check`.

## 6. Reporting

Comment on SCRUM-1265 in plain words for a non-engineer: what was built, the
commits, how it was checked, and what waits for the owner. Add a top block to
`docs/progress/STATUS.md` when it lands.
