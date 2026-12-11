# Stacked wristband credits on one order (plan, waits for the owner)

Asked for by the owner on 11 December 2026, 17:50, from the counter staff:

> staff want to use a feature where we can stack the credits of multiple
> wristbands together. for example if a family comes and buy 2 adults passes
> and 2 kids, the adult has 350 baht credit in each, however when they want to
> order, staff can only use 350 credits of one parent in single order ... there
> should be an ability to make a second scan of wristband on top of one scan
> within same order which will also count the credits and add the credits to
> total combined number and can be used for the whole order.

Jira: SCRUM-1268. Nothing is built. The decisions in section 4 wait for the owner; the build
starts only on his go.

## 1. What happens today (read from main, 0ec3222e8)

- **The server can already take more than one credit payment on an order.**
  `debitForSale` (`apps/api/src/services/wallet.ts` ~550) spends ONE
  wristband's wallet against what the order still owes, as its own payment
  attempt, under that wallet's row lock. A refund puts credit back on the same
  wallet the attempt spent (`restoreForRefund`). The sale's finalise
  (`apps/api/src/services/sale.ts` ~5226) takes one `wallet` per press, keyed
  `<press>:wallet`.
- **The till allows one wristband per order.** The F&B counter
  (`apps/pos/src/pages/OrderStation.tsx`), the Shop (`MerchStation.tsx`) and
  the phone order screen (`components/mobile/order-station/MobileOrderStation.tsx`)
  each hold one scanned `wristband` and one `useCredit` switch. The payment
  step (`apps/pos/src/lib/usePaymentStage.ts` ~524-553) spends that one
  wallet once per sale. `FnbPayment.tsx` shows one credit line.
- **Offline (the box):** the box spends one wallet per sale from its wallet
  snapshot (`packages/box-agent/src/station-bridge.ts`, `sale-queue.ts`).
- Receipts already list what each wallet has left (`saleWalletsLeftOf`).

## 2. What staff will see

1. Staff scan the first wristband as today. That band stays **the order's
   guest**: the name on the kitchen slip, the allergy line, the order history.
2. On the payment step, under the credit line, a new button **"Add another
   wristband's credit"** opens the same scan window. Staff scan the second
   parent's band (and a third, a fourth...).
3. Each added band shows as a row: holder name, short band code, balance, and
   an × to take it off before paying.
4. The credit line becomes **"Credit from 2 wristbands: ฿700"**, and the order
   uses up to that much. The rest, if any, is paid by cash, card or QR as
   today.
5. The receipt lists each band with what was used and what is left on it. The
   customer display shows the combined credit and each band.
6. A refund puts each band's credit back on that band (already how refunds
   work, per payment).

## 3. How it is built

- **Server (one press, all bands at once).** Finalise accepts a list
  `wallets: [{ key }, ...]` beside the existing single `wallet` (old tills keep
  working). In ONE transaction it locks the wallets **in a fixed order (by
  wallet id)** so two tills spending overlapping bands cannot deadlock, then
  spends them in the order staff scanned them, each as its own payment
  attempt keyed `<press>:wallet:<n>` (the first keeps `<press>:wallet`). If any
  band is refused (expired, empty, unknown, other operator), **nothing** is
  spent and the till names that band and why. A retry of the same press
  replays, never charges twice. The same band twice on one order is refused.
- **Till.** One shared piece holds the list of credit bands for the order
  (first = the guest), used by the F&B counter, the Shop and the phone order
  screen, so all three behave the same. `usePaymentStage` sends the list.
- **Offline.** See D5.
- **No database migration**: payment attempts and wallet entries already hold
  one row per wallet.

## 4. Decisions for the owner (my recommendation in brackets)

- **D1. Which wristbands can be added?** (Any active band at this park that
  staff scan in front of them; each shows the holder's name before it is used,
  and the receipt lists every band. Not limited to bands bought in the same
  sale, because families often pay in two sales.)
- **D2. Children's bands:** may a child's credit be added? (Yes for play-pass
  credit. No for drop-off or nanny prepaid food, which was loaded for that
  child's own meals and stays for the child.)
- **D3. Which band is used first?** (In the order scanned: the first band is
  used up first, then the next. The receipt shows each.)
- **D4. Which counters?** (F&B, Shop and the phone order screen, all three.)
- **D5. When the till is offline (on its box):** (First release: one band's
  credit only, and the "Add another wristband" button shows a line saying
  "Several wristbands' credit needs the connection; use one band now".
  Offline stacking follows as a box release later.)
- **D6. Ongoing tabs and party orders:** (Not in the first release; plain
  counter orders only.)

## 5. For Codex: how to build it without colliding

This goes to **Agent B** (the other agent), so Agent A keeps the tills release,
SCRUM-1265 and SCRUM-1267. Follow `docs/handover/CODEX_PARALLEL_RULES_2026-12-11.md`.

- **Claim** in its table before editing:
  `apps/api/src/services/wallet.ts`, the finalise wallet part of
  `apps/api/src/services/sale.ts`, `apps/pos/src/lib/usePaymentStage.ts`,
  `apps/pos/src/components/fnb/FnbPayment.tsx`,
  `apps/pos/src/components/fnb/ScanWristband.tsx`,
  `apps/pos/src/pages/OrderStation.tsx`, `apps/pos/src/pages/MerchStation.tsx`,
  `apps/pos/src/components/mobile/order-station/MobileOrderStation.tsx`,
  `apps/pos/src/api/sales.ts`, the receipt's credit lines in
  `packages/print/src/templates/`, and the shared cart/payment schemas it
  changes in `packages/shared/src/`.
- **Order of work**, because Agent A's SCRUM-1265 also changes `sale.ts`,
  `apps/pos/src/api/sales.ts`, `OrderStation.tsx` and the slip templates:
  1. First, files Agent A has not claimed: `wallet.ts` (multi-wallet spend with
     fixed lock order) and its tests, the shared credit-band list for the till,
     `ScanWristband.tsx`, `FnbPayment.tsx`, `usePaymentStage.ts`,
     `MerchStation.tsx`, `MobileOrderStation.tsx`.
  2. Then `sale.ts`, `apps/pos/src/api/sales.ts`, `OrderStation.tsx` and the
     receipt template **only after Agent A's SCRUM-1265 row is gone from the
     Claims table** (landed). Rebase on it before editing those.
- **Tests**: two bands paying one order exactly; bands exceeding the order
  (first used fully, second partly); one band refused means nothing spent;
  replay of the same press; same band twice refused; two tills spending an
  overlapping band at once (no deadlock, no overdraft); refund restores each
  band; old single-`wallet` till still works; offline shows the D5 line.
- **Staging**: never press Charge on an F&B or Shop order (it prints at the
  park). Prove the screens up to the payment step with pictures, and the
  spending through API tests only. Pictures on the ticket before Deployed.
- **Release**: after closing, on the owner's go, never during opening hours.
