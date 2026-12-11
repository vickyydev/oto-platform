# F&B orders paid together at departure

**Approved for implementation and staging · 11 December 2026**

A cashier can start a normal F&B order for anyone, including a café walk-in, and choose to collect payment later. Food goes to prep immediately. Each additional order keeps its own number, staff member, time and items. The customer can settle everything together before leaving.

## What staff and guests see

1. Start the order as usual. On the F&B payment screen place a small **Pay later** button below the regular payment methods. Show **New tab** and **Add to existing tab**. If staff already scanned a wristband or selected a customer, bring up the matching open tab for confirmation. For a walk-in, one tap opens a numbered tab. Staff can show or print its reference and optionally add a name. The tab number alone is sufficient to find it again.
2. Give the order a number and show **On tab · unpaid**, the amount due and the status of each prep slip. Clear the cashier’s cart for the next guest. The bar gets the croissant immediately. Kitchen items go to the kitchen with their quantities, modifiers, notes and kids/adults portions. Staff can see a printer failure and recover that slip from the saved order.
3. When the customer orders again, staff retrieve the tab by its number, wristband or customer lookup. Show the reference, any guest name, the existing balance, the new order and the new total before **Add to tab & send order**. Each addition gets its own order number. Kitchen and bar receive only the items from that order.
4. At reception or F&B, open **Settle tab**. Staff and the customer see every order, its time, items and the total. Use normal cash, card or QR payment. An approved payment closes the tab, links every order to the payment and produces one itemised receipt. For example, a ฿120 croissant and a later ฿80 order produce one ฿200 payment. These amounts are illustrative.
5. At staffed departure, display the amount due and offer **Settle tab**. Staff can record **Left unpaid** and complete the departure. Record who saw the departure and when, retain the balance, and flag it for manager review at day close. For a café walk-in, reception or F&B can record the departure against the tab number. Any tab still open at close is visible for review, even if staff did not see the customer leave.

## Existing behaviour to build on

Regular F&B already records its sale before payment. Its usual completion queues the customer receipt and prep slips together. **Save as partly paid** handles an order with money already taken. The birthday party flow already sends food to prep as the host incurs each charge and records a unique slip for that charge and prep station. The existing **Pay later** for extra Drop-Off or Nanny time lists individual amounts owed on an admission and settles each charge separately. [F&B payment](../../../../apps/pos/src/components/fnb/FnbPayment.tsx) · [F&B order completion](../../../../apps/pos/src/pages/OrderStation.tsx) · [Party prep tickets](../../../../apps/api/src/services/party-order-tickets.ts) · [Extra care time](../pay-later/PLAN.md)

The counter already recognises ordinary ticket wristbands and can look up the family and food restrictions. Reuse that lookup when a band is present. When two open tabs match a name or phone, staff confirm the reference and order details. [Counter wristband lookup](../../../../apps/pos/src/components/fnb/ScanWristband.tsx)

## Implementation

1. **Create one payable bill per tab.** Each tab belongs to a branch, has a unique reference and can optionally link to a park visit, wristband or customer. Give each F&B order on the tab its own permanent ID, number and audit entry. Store the staff account, originating till, time, items, modifiers, quantities, quoted prices, tax, discounts and remaining amount in satang. Show each order in POS History with a link to its tab. A family can explicitly share a tab through its bands. A name or phone match alone never joins two tabs.
2. **Commit the order and its prep work together.** Reuse F&B pricing, stock checks, food safety rules and printer routing. Persist one original prep request per order and destination. A repeated tap, dropped network reply or retry returns the saved order and its print status. Account for tracked items once when the order is accepted. Keep the original quoted prices at settlement. A manager’s later correction records who changed what and why, updates what is owed and sends a cancellation or correction slip to the affected station. Handle prepared waste and returned stock distinctly.
3. **Use one sale to collect the balance.** Each order contributes its stored payable lines to one bill. Checkout fixes the set of orders being paid and shows another till that collection is in progress. Reuse the payment and reconciliation paths, including an uncertain terminal response and a recoverable till restart. A confirmed payment posts once, against the outstanding amount. Final payment prints the guest receipt. Prep slips, stock deductions and previously used vouchers or credit are already accounted for. Keep each original line traceable for a refund after settlement.
4. **Make outstanding money visible.** Add open tabs to guest lookup, the staffed departure screen and End of Day. Show what was ordered, what was collected and what is still owed. Record collections under the actual receiving till and shift. Include unpaid tabs in shift handover, and require a manager and a reason to write one off. Keep an outstanding balance traceable across a change of shift or trading day.

Offer **Pay later** while the order has no money collected and no payment in progress. When the till has already created an unpaid draft, move its lines onto the tab bill in the same transaction that links the original draft to the order. A consumed draft must disappear from amounts due. If the printer's response is lost, show which prep slip needs checking and mark any operator-requested copy as a reprint.

## Staging acceptance and rollout

Use staging tills, synthetic customers and printer simulators. Run the full flow for both a walk-in with only a tab number and a family using a wristband. Prove that a croissant goes to the bar immediately, then a later kids’ waffle goes to the kitchen with its portion label. Verify the order histories, combined balance, one terminal transaction, one itemised receipt, stock, VAT and End of Day. Repeat with two tills adding and settling at the same time, a lost response, a printer without paper, a declined or delayed payment, a corrected item, a refund and two customers with similar details. Check a recorded unpaid departure and an open tab carried into the next day. Exercise pay-now sales, party bills, prepaid credit and vouchers alongside the new flow.

Start with a connected, branch-enabled staging pilot. A switch can stop new tab orders while staff finish collecting existing balances. Present the staging screens, slips and reconciliation to the owner before enabling a live branch.

## Owner decisions, 11 December 2026

- **Q1. Customer eligibility.** Anyone can use Pay later. Staff start the order in the normal way. A walk-in can use a tab number without a membership, park admission, wristband or phone number.
- **Q2. Unpaid departure.** Show the balance to staff at departure, keep the balance outstanding and flag it for manager review at day close.

## Staging verification, 11 December 2026

Central Floresta's staging cashier can open **F&B tabs** at the counter. The staging API and both staging tills ran `fe17416cf8a4e6e5907d9d850456a8770eb254eb`. The branch's tab setting was enabled and read back. The dedicated test till opened the tab list and signed out after the walkthrough.

The deployed API's disposable test database passed all 15 cases in Render job `job-dcdtva6gekts73bmuu8g`. A 120-baht croissant went to the simulated bar printer. A later 80-baht kids' waffle went to the simulated kitchen printer. The till collected 200 baht once and produced one itemised receipt. The cases also covered card, QR, a declined payment, a duplicate request, a failed printer, two tills, a refund to the original food stations, stock, VAT, a family leaving with money due and collection on the next trading day.

The deployed desktop and phone screens displayed the two-order response from that disposable database. The shared cashier screen was checked through guest-tab lookup. Payment was exercised in the simulator. Production release requires the owner's go after closing.

[Staging check results](../../../qa/jira-comments/attachments/SCRUM-1266/staging-fnb-tab-verification.png) · [Cashier lookup](../../../qa/jira-comments/attachments/SCRUM-1266/staging-fnb-tabs.png) · [Two orders on the till](../../../qa/jira-comments/attachments/SCRUM-1266/staging-combined-tab.png) · [The same bill on a phone](../../../qa/jira-comments/attachments/SCRUM-1266/staging-combined-tab-mobile.png)
