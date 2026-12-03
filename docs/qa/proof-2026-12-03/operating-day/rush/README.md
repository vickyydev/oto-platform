# Two-till operating-day rehearsal

Last transaction snapshot at 2026-12-03T15:30:29.163Z UTC. Both the cashier and customer sides used the live staging application. A and B had independent sessions, independent paired displays and separate controller simulators. Both staff sessions used the staged owner training account.

| Measure | Live staging A/B |
| --- | ---: |
| Paid checkouts | 425 |
| Unique receipts and sale IDs | 425 / 425 |
| Gross on paid receipts | ฿451,720.00 |
| Admission checkouts | 279 |
| Admitted children / adults | 420 / 279 |
| Food and drink checkouts | 144 |
| Cash received including partial payments | ฿451,380.00 |
| Cash refunded | ฿95.00 |
| Net cash | ฿451,285.00 |
| Receipted simulated card | ฿150.00 |
| Receipted simulated PromptPay | ฿135.00 |
| Purchased using existing band credit | ฿95.00 |
| Finalised sales independently read back | 425 |
| Sales with success observed on both screens | 424 |

Admissions include actual child and adult quantities. A food checkout establishes a processed order. The same person could buy food after buying admission. Bangkok is UTC+7. Separate tills used for the cash drawer, birthday, stock, role and customer-form exercises are reconciled in the main operating-day report.

## What the team saw

- **Two families asking for help.** A and B saw the correct child's name while it was still being typed. A received its own call in 217 ms, B in 320 ms. Dismissing A left B's help request and child draft intact. A separate branch's request also stayed independent. On the first admission identity screen, the cashier could see the family was supplying details. After 1.1 seconds of typing, the unsubmitted nickname was still visible only to the guest. Refreshing that guest before submission discarded its typed value. Refreshing a submitted cart restored the correct family and ฿1,440 quote in 471 ms.
- **Language and cashier mistakes.** One family finished in Thai and another in Chinese. A ฿1 entry on a ฿1,040 admission disabled the confirmation. A real double tap after correcting the cash generated one finalise call and one receipt. The independent Chinese checkout also produced one receipt.
- **When a paid sale loses its confirmation.** The cashier submitted ฿1,240 once. Its browser reply was delayed 4.8 seconds. The server committed the payment in 257 ms. A cashier reload reopened a blank order under another branch and restarted the guest at the language picker. Selecting the rehearsal branch and opening History recovered exactly one paid receipt, ZDA-000044. The cashier and guest missed their success messages. [SCRUM-1140](https://oto-suite-dev.atlassian.net/browse/SCRUM-1140)
- **A card waits while the other queue moves.** The B terminal simulator approved its one ฿95 attempt after 146.76 seconds. Refreshing the guest restored the Chinese waiting screen in 461 ms. The duplicate start was disabled. A could serve other families during the wait. B then confirmed ZDB-000033 and the guest saw the pickup number.
- **An approved terminal payment was left without a receipt.** B submitted one ฿135 card request and refreshed while the terminal still showed the attempt as outstanding. The terminal subsequently approved it. Both screens started a new order. After reselecting the correct branch, History showed an approved card and a ฿0 balance under Partly paid. End of Day blocked closing, and the cashier had no option to finish the original order. A manager used History to refund the full amount. The terminal confirmed the void, ZDB-R-000001, and the close blocker cleared. The customer would have to order again. [SCRUM-1153](https://oto-suite-dev.atlassian.net/browse/SCRUM-1153)
- **Two tills key the same pickup number.** Two simulated counter controllers were assigned an identical reserved test network kitchen endpoint. The two cashiers submitted #411 a millisecond apart. B received its reservation in 142 ms. A received a warning in 227 ms that named B. A explicitly chose to keep the number. The resulting two paid orders were separately collectible, even with an identical code. Both original kitchen routes were restored and both temporary device rows were archived. The reserved network endpoint intentionally had no physical printer. The original two queued jobs subsequently printed on the restored kitchen simulators, three attempts each. On its ordinary kitchen, A also used the other path and changed #27 to #60.
- **A returning guest uses band credit.** An earlier admission was found through its own training band in 239 ms. The F&B tablet loaded ฿350 credit and a snack cost ฿95. Both screens showed ฿0 due when the wallet covered the purchase. Receipt ZDA-000087 recorded one wallet tender. Presenting that same band again showed ฿255. Before an item was entered, the separate guest display showed “Please follow the staff screen” while the cashier could see the credit balance.
- **A family returns to another counter.** A held a ฿1,730 unpaid admission and served the next family. B resumed the original cart and amount, showed the correct family on B, and took one payment on receipt ZDB-000034. The receipt and all three band jobs were routed to B. This deliberate station transfer is excluded when assessing interleaved family data.
- **A partly paid food order.** The guest tendered ฿40 against ฿95. A confirmation explained how the remaining ฿55 affected Close Day. End of Day identified the counter and both amounts and disabled Close Day. The owner-role cashier found that order in History and recorded cash refund ZDA-R-000001. History retained the payment, separate refund, reason and instruction to hand back cash. End of Day returned to zero partly paid. The F&B screen offered refund after saving a partial order. The admission hold/resume flow is separate.
- **Food collection and reprint.** The two native History records independently changed from waiting to collected. Collecting A left B actionable. A's repeat action disappeared. B then collected its own order. A selective reprint generated one new linked receipt job, acknowledged in 2.39 seconds. The valid receipt and pickup numbers stayed attached to their original orders.
- **Paid meals disappear from the cashier’s list on a busy day.** At 240 paid receipts, 79 of 83 food orders still awaited collection. History showed only the newest 200 branch sales. Fourteen waiting orders were already absent. Searching the exact oldest receipt ZDB-000003 on the right trading date found no result; the manager found it in the Tax & VAT export. The cashier opened 14 reachable receipts to hand out 12 orders, including two that were already collected. That required 40 clicks and 14 scrolling gestures in 8.19 seconds of automated interaction. One new food order arrived during the handoff, leaving 68 waiting. [SCRUM-1156](https://oto-suite-dev.atlassian.net/browse/SCRUM-1156)
- **A cashier steps away.** The screen locked in 38 ms with an unpaid family ticket open. The paired guest display retained its family and ticket while the cashier was locked. After unlocking, the cashier was still on the same branch, the cart was intact and it settled once for ฿2,530 under ZDA-000109.
- **A preparation slip misses the bar.** Receipt ZDA-000029 printed when no bar printer had been assigned. The bar job was marked skipped. Once the printer had been added, the original paid order still had no preparation warning or bar-slip reissue option in History. A fresh ZDA-000032 drink sent a new bar ticket, acknowledged in 2.06 seconds. In a separate paper-out exercise, the live station eventually named the affected printer and the original queued job printed after the fault cleared. [SCRUM-1151](https://oto-suite-dev.atlassian.net/browse/SCRUM-1151)

## Evidence

[Staging transaction register](staging/transactions.json) · [Payment and refund movements](staging/money-movements.json) · [Per-receipt tenders, bands and print jobs](staging/receipt-detail-ledger.json) · [Timing and guest counts](staging/timing-summary.json) · [Paired-screen, print and supervisor observations](staging/control-observations.json) · [Staging printer jobs](staging/print-jobs.json) · [Guest-display monitor](staging/cross-display-log.json)

A ฿95 split checkout, ZDB-000170, recorded ฿40 received in cash and ฿55 through the simulated card terminal. The guest screen showed the balance remaining between tenders. Only one sale and one receipt were issued. Two owner-role sessions raced to resume one held family: one acquired it and issued ZDA-000137 for ฿1,040, the other saw the station that had already resumed it. The same race was repeated independently with two different ordinary reception accounts on the disposable compiled build, with one receipt and one clear refusal. [Ordinary cashier race](local/ordinary-cashiers-held-race.json)

A ฿55 single-item return on ZDA-000144 produced ZDA-R-000002, one cash return and no remaining refundable balance. History showed the approved cash and matching refund separately; it removed the refund action. The guest display did not give the family a refund acknowledgement. The cashier was instructed to hand cash back manually.

The receipts include a simulated PromptPay approval in 2.237 s. The receipt total includes redemption of existing wallet credit. Two separate incomplete orders produced a ฿40 cash return and a ฿135 confirmed terminal reversal. Both netted to zero. The separate full cash return of a receipted drink deducted ฿55 from cash on hand. All three reversals are in the money movements register.

The staging timing includes automated UI interaction, deliberate pauses, and error recovery. It cannot predict a human queue length, SSD performance, customer language fluency or the time a physical printer takes to feed paper. The payment loss case has a verified saved sale and no live success message. Its receipt is counted once.

## Last shop unit and late food order

At 22:12:40 Bangkok, two tills took ฿120 for the same last remaining wrist strap. Each cashier received a different completed receipt, ZDA-000145 and ZDB-000219, and both customer displays said Thank you. An independent stock operator had verified one counter unit and zero reserve units before payment. Stock showed zero afterward. Usage included both sales. Both catalogs had previously offered 19 in stock, and the second till still showed 19 after opening Shop again following the stock adjustment. [SCRUM-1163](https://oto-suite-dev.atlassian.net/browse/SCRUM-1163)

At 22:17, cashier A deliberately left receipt ZDA-000154, pickup #987, ฿55, waiting for handout. Its note identifies it as the closing test order. History offered Mark collected and the saved record showed no collection time.

At the 22:23 stop, 144 food receipts included one whole-sale refund which correctly removed collection. Of the 143 eligible paid orders, 16 had been collected and 127 were waiting. The late #987 order accounted for one of them. Among the other 126, the oldest was ZDB-000003. The cashier’s F&B filter could reach 65 of 127 pending receipts within the newest 200 branch sales. Sixty-two waiting orders had already left the list. [All 144 receipt collection states at the trading stop](staging/closing-kitchen-at-trading-stop.json)

## Signed-day checks and cleanup

The rehearsal manager signed the branch trading day at 22:24:51 Bangkok. At the independent A cashier, a fresh ฿55 food order could be prepared and saved. A single Record cash action returned a definitive closed-day refusal. The cashier saw the reason, confirmation that payment had not been recorded, and a link to Admin scoped to the affected branch and day. The guest screen continued to ask the customer to pay staff. The saved draft had zero payment attempts, zero print jobs and no receipt. The cashier used History → Void unpaid sale, supplied the required reason and verified those three values again. [SCRUM-1166](https://oto-suite-dev.atlassian.net/browse/SCRUM-1166)

After signing, the cashier found the late #987 receipt and handed it out once. History changed to Collected and the repeat action disappeared. Gross ฿55, one approved ฿55 cash tender, no refunds and two jobs were identical before and after. The remaining eligible queue held 126 waiting orders and 17 collected, all individually reconciled. Actual next-calendar-day receipt retrieval was outside the two-hour window. [All food orders after the signed-day handout](staging/closing-kitchen-after-signed-handout.json)

Both dedicated cashier sessions signed out and independently returned HTTP 401 on the identity check. Both permanent guest credentials were revoked. A welcome-screen refresh created two short-lived temporary credentials, which were expired separately. Guest browser storage was cleared and all four contexts were closed. The two shared simulated kitchen printer rows had been archived, with original routing restored. The 279 distinct paid synthetic admission identities and receipts were retained as staging evidence.

## Separate disposable load run

Sixty additional paid admissions in a fresh compiled fixture simulated 90 children and 60 adults, with all sixty service intervals overlapping the other cashier. Gross and cash were both ฿89,040. The database recorded 150 bands and all 210 original print jobs. At the final snapshot, 203 were marked printed and seven were still queued. Median cashier time was 8.03 s, p95 9.99 s. Median guest completion was 8.23 s, p95 10.11 s. These sixty receipts belong exclusively to the disposable fixture.

[Disposable totals](local/summary.json) · [Transactions](local/transactions.json) · [Independent payment and print readback](local/ledger.json)
