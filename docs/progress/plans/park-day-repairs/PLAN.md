# Park-day repairs and release checks

On 4 December the register contained 28 findings. SCRUM-1139 was in progress in the party-page worktree. The other 27 were To Do. The existing 76 image attachments document the original failures. [Original rehearsal and receipts](../../../qa/proof-2026-12-03/operating-day/README.md) · [Jira index](../../../qa/proof-2026-12-03/operating-day/jira-register.md)

## Release blockers

| Ticket | Park impact | Repair and acceptance scenario |
| --- | --- | --- |
| 1152 | A seven-year-old could receive an alcoholic item in a child-care booking. | Apply the catalogue's child eligibility at selection and booking validation. Try the named child's menu, a permitted drink and an ordinary adult purchase. |
| 1154 | Adding bottled water silently broke a public booking. | Carry the same eligible item identifier through pricing and payment setup. Show a recoverable error if setup fails. Repeat two water bookings, a food-free booking and a normal family booking. |
| 1140 | Sign-in or refresh opened the wrong park's counters or drawer. | Initialise from the authenticated park, restore only its station, and withhold station operations until identities agree. Test a single-park cashier and a manager switching between two parks, including refresh. |
| 1153 | A card was approved but its order had no receipt or fulfilment. | Reconcile the original approved attempt after reconnect or reload, complete its original sale exactly once, and show its outcome on both screens. Delay approval across refresh and check terminal, receipt, kitchen and close. |
| 1163 | Two tills charged for one last wrist strap. | Protect the final unit before taking an irreversible tender. Race two carts containing the last unit, verify one success, one clear refusal, one stock deduction and clean retry/cancellation. Test offline rules separately. |
| 1150 | The signed drawer appeared ฿2,995 over despite counting every note. | Attribute party money to its original tender once and keep the deposit trail. Re-run ฿2,900 deposit, ฿8,000 balance, ฿95 extra and ฿200 safe drop, including noncash controls and preserved historical closes. |
| 1155 | All 430 VAT export rows labelled the wrong amount as net. | Use stored sale net, tax and service amounts in both report and export. Match discounted, full-price and refunded examples to the receipt's original accounting basis. |
| 1156 | Cashiers could not find 62 waiting food orders. | Look up outstanding collection work independently of the recent-receipt limit. Leave an old order waiting through more than 200 sales and collect it once, including after signing. |
| 1151 | A dropped bar slip had no per-order recovery. | Show preparation jobs and reasons on the paid receipt. Recover only the failed document after the route is available. Check that payment and successful kitchen jobs are unchanged. |
| 1165 | One cashier click could stop every counter. | Cashiers, managers and owners may start Close Day after explicit confirmation, as approved on 4 December. Show the park, date and impact on both till layouts. Cancel must leave every till selling. Provide a cashier with the details to take to a manager if the park needs to resume trading. |
| 1164 | A closing manager saw stale cash expectations and obsolete waiting warnings. | Refresh expected figures while retaining entered counts, refresh before confirmation, and clear prior warnings on signing. Keep one report open while another till sells, disconnects and reconnects. |
| 1166 | A guest was still asked to pay after the cashier received a definitive refusal. | Broadcast the original failure to the paired screen. On closed-day refusal, verify no receipt, tender or print job, then recover through the approved manager flow. |

## Service and operational repairs

| Ticket | Park impact | Repair and acceptance scenario |
| --- | --- | --- |
| 1141 | Cashier refresh discarded the guest's care form. | Resume the paired, unfinished form in its own session. Verify both tills, refresh and abandonment with no cross-family disclosure. |
| 1142 | A guest refresh allowed a duplicate help request. | Restore the outstanding request and its acknowledgment. Test two families, refresh and resolve each call once. |
| 1144 | A held drop-off hid its ฿225 fee from the paying family. | Rebuild the display from the same priced sale lines. Verify the guest sees ฿690 + ฿225 = ฿915 and pays exactly once. Preserve prototype pricing. |
| 1145 | Successful payment directed staff to the wrong band workflow. | Link to the child's actual check-in or reprint operation based on issuance state. Check an unissued band and an already-issued band. |
| 1146 | Staff could not see where a family was stuck during identification. | Mirror the active field and progress on the paired cashier screen with appropriate masking. Test separate tills and field corrections. |
| 1139 | An unpriced party looked paid; a settled one showed zero as its price. | Use actual pricing and settlement states. Test an unpriced party with a paid extra and a priced party settled by deposit and balance. Coordinate with the existing party-page lane. |
| 1143 | Refresh lost the unsigned drawer count and explanation. | Preserve editable entries for the same account, park and business date, clear on signature, and recompute using current expectations. Verify isolation across staff and parks. |
| 1148 | Enabling stock tracking could leave a new shop item absent from Inventory. | Create or link the branch stock record consistently, including retries. Create a new item, receive it and verify its till balance. |
| 1149 | Returning one of two units required a separate stock correction. | Accept a return quantity up to the unreturned quantity, calculate its actual paid allocation, and record one stock restoration when applicable. Check a repeated attempt. |
| 1157 | Receiving five against an order for four silently booked four. | Show the actual accepted quantity and prevent a misleading confirmation. If park policy caps receipt at four, tell staff how to record the extra. Check purchase history and stock. |
| 1160 | A scheduled employee disappeared from the missing-staff list. | Use the park's trading date and timezone consistently. Repeat the same employee's 13:30, 15:30 and 20:00 shifts, before and after clock-in. |
| 1147 | Refresh or automatic Inbox handling erased an unsent reply. | Preserve drafts by user and conversation and retain them through handling changes. Test two conversations, two users, refresh and successful send. |
| 1158 | One Admin click disconnected a working display or kiosk. | Confirm the device, station, disruption and re-pairing steps. Cancelling keeps the pairing live. Test a real staging display and kiosk. |
| 1161 | Refresh lost the completed public care form and consent progress. | Resume only the same family's unfinished session, with expiry and cleanup on completion. Verify shared-device privacy and renewed consent where required. |
| 1162 | The public payment button was clipped on narrow phones. | Wrap the footer for 320, 360 and 390 px widths. Verify the complete button and keyboard navigation at each width and on tablet. |
| 1159 | A whole-baht assertion skipped the remaining customer-display tests. | Compare monetary value with the approved format, retain layout assertions, add a fractional case and execute all three native QR/layout scenarios. |

## From local failure to staging proof

1. Reproduce the original ticket on a disposable local park. Record the initial failure, fix it, then repeat through the normal cashier, guest or Admin UI. Add a regression check for the actual failure and run the affected package checks.
2. Integrate reviewed changes, verify the full commit and CI, then deploy only affected staging services. Record the source each service actually serves.
3. Replay the same original scenario on staging using independent sessions and synthetic records. Check both sides of each handoff, the downstream receipt or ledger, and a negative control. For irreversible payments use the simulator.
4. Inspect and attach the staging screenshots to the individual Jira ticket. Record its receipt or job reference, expected and observed result, commit and cleanup. Move to Deployed only after verifying the evidence. Owner acceptance remains separate.
5. Repeat the combined two-till rush, real-time forms, remote controller outage, counted close and following day's float on the integrated build. Complete the onsite printer, gate, tablet and bank checks before production approval.
