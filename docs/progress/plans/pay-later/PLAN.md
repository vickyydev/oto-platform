# Pay later on extra drop-off time: the build (SCRUM-1223)

Built from the owner's five answers of 11 Dec 2026 (row 1 of `../owner-answers-20261211/PLAN.md`).

## What exists
- Add time (`services/sale-extensions.ts`) opens a separate charge sale (`tendering`) and a `pending`
  extension; paying the charge applies the time (`applySaleExtension`: clock, bands, reprint). One
  pending extension per admission (`sale_extension_pending_unique`).
- The pick-up QR (`ChildPickupLookup.tsx`) is read-only. Release (`services/release.ts`) never looks at money.
- End of Day lists held/part-paid sales; an unpaid charge with no hold is not listed and never voided.

## What changes
1. **Pay later (server).** `POST /sales/:id/extensions/:extensionId/pay-later`: a pending extension on an
   admission with a child in Drop-Off or Nanny care (booked or in the park) is applied now (same clock,
   band and reprint path as a paid one) and marked Pay later with the giver and the time. Its charge stays
   open (`tendering`). Any `pos:sale:create` holder (reception). Refused: no drop-off/nanny stay, money
   already started on the charge, not pending. An applied extension is no longer `pending`, so more time
   (and more Pay later) can follow: several may wait on one admission.
2. **Owed** = Pay later extensions still `applied` whose charge is still `tendering` and not marked "not
   collected". Read on `GET /sales/:id/extensions` (who, when, owed), on the release context and on End of Day.
3. **Release.** `releaseChild` refuses `PAY_LATER_OWED` while anything is owed on the stay's admission. A
   `pos:cash:approve` holder may release with `payLaterOverride.reason`; audited `release.pay_later_override`.
4. **End of Day.** `payLater` on the open record (the day's owed rows). Close is refused `PAY_LATER_OWED`
   while any is owed. `POST /end-of-day/:branchId/pay-later/:extensionId/not-collected` (`pos:cash:approve`,
   reason required) marks one; audited `sale.extension.not_collected`. The charge stays open (unpaid).

## The data (migration 0158, additive)
`pos.sale_extension` + `pay_later_at`, `pay_later_by_account_id`, `pay_later_by_name`, `not_collected_at`,
`not_collected_by_account_id`, `not_collected_reason` (all nullable), indexes on the two account columns.

## The screens
- Add time payment window: **Pay later (at pick-up)** beside the payment methods once the charge exists;
  when not offered, a line says why (no drop-off/nanny child; offline: needs the server).
- Pick-up QR screen and the Drop-Off release window: an "Owed" box (amount, "added as Pay later by ... at
  ...", **Take payment** opening each owed charge's payment window in turn). Release window: the refusal in
  words; a manager sees a reason box to release anyway.
- History's Time added card: "Pay later · owed" / "Not collected" and Take payment.
- End of Day: its own new card "Owed, Pay later" with the rows and, for a manager, Not collected + reason.

## Left out
Offline Pay later; a message to the parent; the OTO App approval request (a manager signs in at the till);
one combined receipt for several Pay later charges (each is paid in its own window, one after the other).
