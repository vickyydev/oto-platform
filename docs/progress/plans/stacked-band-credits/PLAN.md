# Stacked wristband credits on one order (SCRUM-1268)

Asked for by the owner on 11 December 2026, 17:50, from the counter staff:

> staff want to use a feature where we can stack the credits of multiple
> wristbands together. for example if a family comes and buy 2 adults passes
> and 2 kids, the adult has 350 baht credit in each, however when they want to
> order, staff can only use 350 credits of one parent in single order ... there
> should be an ability to make a second scan of wristband on top of one scan
> within same order which will also count the credits and add the credits to
> total combined number and can be used for the whole order.

Jira: SCRUM-1268. The owner answered the six decisions at 18:00 (section 4)
and asked for a plan Codex can build without colliding (section 5). Released
only after closing, on his go.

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
- **Offline (the box).** The box spends several bands on one offline sale from
  its wallet snapshot, in scan order, each within its offline cap
  (`walletOfflineCapMessage`), all or nothing, and the platform's replay
  (`apps/api/src/services/sync-wallet.ts`) records one spend per band, never
  twice. The shared bridge contract (`packages/shared/src/station-bridge.ts`,
  `BridgeWalletSpendSchema`) takes a list beside the single wallet, so an old
  box or till keeps working.
- **Tabs and party orders.** The same list of bands pays a guest tab when it is
  collected (SCRUM-1266) and a party guest's order.
- **No database migration**: payment attempts and wallet entries already hold
  one row per wallet.

## 4. The owner's decisions (11 December 2026, 18:00)

- **D1. Which wristbands can be added:** any band. Each shows the holder's name
  and balance before it is used, and the receipt lists every band.
- **D2. Children's bands:** yes. Reading of his "yes": a child's play-pass
  credit can be added; drop-off or nanny prepaid food, loaded for that child's
  own meals, stays for the child (as recommended; he may correct this).
- **D3. Which band is used first:** the order they were scanned.
- **D4. Which counters:** all of them: F&B, Shop and the phone order screen.
- **D5. Offline:** build offline stacking too (a box release, gate G3).
- **D6. Ongoing tabs and party orders:** yes, they can stack credits too.

## 5. For Codex: how to build it without colliding

This goes to **Agent B** (the other agent), so Agent A keeps the tills release,
SCRUM-1265 and SCRUM-1267. Follow `docs/handover/CODEX_PARALLEL_RULES_2026-12-11.md`.

Agent B is building SCRUM-1266 ("F&B can send unpaid orders to prep and
collect a guest tab at departure"); stacking fits after it, and the tab's
collection uses the same band list. Agent A holds (Claims table, 18:00) for
SCRUM-1265: `OrderStation.tsx`, `apps/pos/src/api/sales.ts`,
`apps/pos/src/components/fnb/**`, the mobile order station, `sale.ts`,
`sale-printing.ts`, `payments/offline.ts`, `packages/print/src`, the box's
offline sale and print path, `packages/shared/src/station-bridge.ts`.

- **Order of work:**
  1. Finish SCRUM-1266 first, as it stands.
  2. **Stage 1, files Agent A does not hold:** `apps/api/src/services/wallet.ts`
     (spend a list of wallets in one transaction, locks in wallet-id order,
     scan order for spending, all or nothing) and its tests;
     `apps/api/src/services/sync-wallet.ts` (replay of several offline spends);
     `apps/pos/src/lib/usePaymentStage.ts`; `apps/pos/src/pages/MerchStation.tsx`;
     a NEW shared till module for the order's list of credit bands (for
     example `apps/pos/src/lib/creditBands.ts`); the tab collection screens
     that are B's own from SCRUM-1266. Claim each before editing.
  3. **Stage 2, only after Agent A's SCRUM-1265 row is gone from the Claims
     table (landed):** rebase, claim, then `sale.ts` finalise (`wallets` list
     beside `wallet`), `apps/pos/src/api/sales.ts`, `OrderStation.tsx`,
     `components/fnb/ScanWristband.tsx` and `FnbPayment.tsx`, the mobile order
     station, `payments/offline.ts`, `packages/shared/src/station-bridge.ts`,
     the box's `station-bridge.ts` and `sale-queue.ts`, the receipt's credit
     lines, party guest orders. Regenerate the API contract after the rebase.
- **Tests**: two bands paying one order exactly; bands exceeding the order
  (first used fully, second partly); one band refused means nothing spent;
  replay of the same press; same band twice refused; two tills spending an
  overlapping band at once (no deadlock, no overdraft); refund restores each
  band; a child's prepaid food is not spent on someone else's order; old
  single-`wallet` till and old box still work; offline: several bands on the
  box within each band's offline cap, replayed once; a tab collected with
  several bands; a party guest order with several bands.
- **Staging**: never press Charge on an F&B or Shop order (it prints at the
  park). Prove the screens up to the payment step with pictures, and the
  spending through API tests only. Pictures on the ticket before Deployed.
- **Release**: after closing, on the owner's go, never during opening hours.

## 6. Implementation and checks, 11 December 2026

Stage 1 was claimed at `00b503085`. Stage 2 was rebased onto the landed SCRUM-1265 changes and claimed at `b34905637` before the shared F&B, sales and box edits.

The first scan keeps the order's guest and allergy details. The cashier can add or remove paying bands on the payment screen. Each row shows the holder, short code and available credit. Two ฿350 bands cover a ฿700 purchase. When an order costs less, the second band keeps the unused amount. A refund credits each original band.

The receipt and customer display show the split. The API checks every selected band before recording a spend, including bands beyond the amount needed. The box uses each band's offline allowance and saves the spends together for replay. A retry uses the original ledger entries. Guest tab and party guest orders use the same payment controls. The change uses the existing database.

An additional offline check put ฿120 of prepaid food on the order guest's band. After reconnecting, the two bands each had a ฿300 payment and only the guest's payment recorded the ฿120 meal portion. For the park rollout, bring the API up first so it can read the new box records, then update tills and boxes after closing with the owner's approval.

## 7. Staging verification, 11 December 2026

The staging API, POS and web till ran `e98b8e26eed3f253fa7681599a16d5c4d3539025`. Render job `job-dcdum2l6e07s73aedu0g` passed all 60 checks in seven suites using a disposable PostgreSQL database and simulated devices. It covered exact and partial payments, rejected bands, concurrent tills, retries, individual refunds, Shop, tabs, party orders, offline caps, reconnects and receipts. The corrected mixed purchase assigned the guest's ฿120 meal portion to that band alone. [Staging test results](../../../qa/jira-comments/attachments/SCRUM-1268/staging-credit-verification.png)

At the dedicated Central staging station, the till displayed two synthetic ฿350 bands and their ฿700 balance. The cashier removed the second band and verified its row disappeared. The desktop and phone tab screens showed ฿200 due, the phone F&B order showed ฿210 and the Shop example showed ฿700. The screen stated the exact amount of credit to be used. Shared-station testing stopped before confirmation and the session signed out. Wallet responses, the example tab and the unfinished Shop sale were isolated in the browser. [Desktop tab](../../../qa/jira-comments/attachments/SCRUM-1268/staging-tab-wristbands.png) · [Phone tab](../../../qa/jira-comments/attachments/SCRUM-1268/staging-phone-wristbands.png) · [Phone F&B](../../../qa/jira-comments/attachments/SCRUM-1268/staging-phone-fnb-payment.png) · [Shop](../../../qa/jira-comments/attachments/SCRUM-1268/staging-shop-wristbands.png)

The 446-file till suite passed 5,526 tests with 14 skipped. All 1,125 box tests passed. The extracted box package identified the same build. The day's checkpoint records the archive digest, separate feature branches and production approval gates. [Release checkpoint](../../../handover/POS_SESSION_CHECKPOINT_2026-12-11.md)
