# Central Floresta park visit, 8 December 2026

The staffed staging session is closed. All times are Bangkok time. Both physical tills reported box release `0.1.0-20261208-c245e7d4e`. At 18:58 each box and guest kiosk service was active. Both local print queues were empty. Till 1 was listening for Entrance and Exit on port 8790. The old POS remained in service throughout the visit.

## Cash, credit, PromptPay and paper

- Till 1 order PI1-000045 totalled 420 baht. The wallet paid 350 and cash paid 70. The kitchen ticket printed at 16:36:07 on its fourth attempt, 3 minutes 15 seconds after checkout.
- Till 1 order PI1-000046 was a 230-baht porridge discounted to 1 baht. The real 2C2P PromptPay payment was approved at 18:35:40. The customer receipt took 4.3 seconds. The kitchen ticket completed on attempt two at 18:37:08. The park saw the paper at 18:37.
- Ten staggered staging cash orders generated ten customer receipts, seven kitchen tickets and seven bar tickets. Every prep ticket initially timed out opening its network connection. Six kitchen jobs completed between 18:42:06 and 18:42:10, and the seventh at 18:43:04. The park confirmed the numbered kitchen slips. All seven bar jobs completed between 18:45:00 and 18:45:07. The oldest waited 6 minutes 18 seconds. The park also reported the delayed bar paper.
- Five further orders each included a dish and drink on one full-price cash sale with a shared pickup code. The counter received five receipts, the kitchen received five food jobs and the bar received five drink jobs. The Pis marked all fifteen jobs printed. Their cash total of 2,460 baht belongs to the staging exercise. The 1-baht PromptPay transaction above was a real payment.

| Pickup | Receipt | Dish and drink | Cash (baht) | Paid | Kitchen completed | Bar completed |
|---|---|---|---:|---|---|---|
| 721 | PI1-000052 | Spaghetti Bolognese and fresh cold pressed orange juice | 610 | 18:48:11 | 18:48:15 | 18:51:05 |
| 722 | PI2-000019 | Mac & cheese and hot chocolate | 350 | 18:48:33 | 18:48:35 | 18:51:00 |
| 723 | PI1-000053 | Fish & chips and iced latte | 600 | 18:48:50 | 18:48:54 | 18:51:06 |
| 724 | PI2-000020 | French fries and espresso | 290 | 18:49:07 | 18:49:10 | 18:51:00 |
| 725 | PI1-000054 | Hawaiian pizza and Coke zero | 610 | 18:49:24 | 18:49:30 | 18:51:06 |

### Why the slips arrived together

Both Pis could reach the printers' status pages. Both printers reported online with paper present, covers closed and cutters clear. During the failure the bar print port did not complete a TCP connection within twelve seconds from Till 1. The kitchen print port answered the same check in four milliseconds. The previous box software tried immediately at checkout and processed retries on its roughly one-minute heartbeat. When a connection succeeded, the queue sent the waiting slips in succession. The available device pages do not identify other clients or timestamp individual paper ejections. The park asked that the old POS stay running. Its involvement remains unproven.

SCRUM-1194 installed independent three-second retry schedules for kitchen and bar connection failures on both Pis. A job that might already have written bytes retains the existing duplicate protection. A running-box test exercised the three-second retry and one simulated print after recovery. The full box suite passed 1,056 tests, and box typechecking and touched-file lint passed. The offline receipt test was updated to match the park's existing rule that admission codes print on wristbands. The five physical full-price orders preceded installation. SCRUM-1195 remains open for the intermittent print-port failure and post-update paper timing. [Full timing log](../../../qa/jira-comments/attachments/SCRUM-1194/central-printer-timing.md) and [staging and box evidence](../../../qa/jira-comments/attachments/SCRUM-1194/central-prep-retry-1194.png).

## Other changes and findings

| Area | Verified result and remaining check |
|---|---|
| Wristband timing and gates ? SCRUM-1183, SCRUM-1192 | The timer starts at the first confirmed Entrance scan. A repeat preserves the start. A missing event stays highlighted until the box confirms it. Three one-hour bands had deadlines exactly 60 minutes after first entry and two unentered bands had no deadline. Future bookings stay separate. A fresh delayed physical entry and the child-only Exit refusal remain on the floor checklist. |
| Guest display and pickup ? SCRUM-1182, SCRUM-1184, SCRUM-1185, SCRUM-1188 | A child-only drop-off gets a pickup QR on the main receipt, with estimated pickup time and duration below it. Admission and spending codes stay on the wristband. Pickup lookup shows the child's saved photo, first entry, booked time, elapsed time and remaining time when available. An existing saved image was verified. The Tickets wristband lookup opens F&B, Shop and filtered History. The paired-browser check passed child review from guest to staff and back twice. Retest the physical second-child keyboard, phone country-code search and fresh camera capture through payment and pickup. |
| Printer warning ? SCRUM-1187 | Four expired dispatches from November were excluded from the till's waiting count. The December prep-printer timeouts above were real queued jobs. |
| Voucher handling ? SCRUM-1193 | Scanning an outside workshop QR opens a cashier warning. Dismissing it preserves the sale. Automated coverage retained an applied voucher. The F&B wallet card shows the short wristband reference beside credit. Staging browser checks exercised both action buttons at two widths with a synthetic 350-baht wallet. |
| Radar and booth ? SCRUM-1189, SCRUM-1190 | December 7 Central revenue reconciled to 866 baht across four receipts. The Dashboard and Calendar now show a failure when a read fails. Two staged booth draws each gave a 100-baht discount on a 600-baht paid receipt. The unique voucher linked to its original spin. The shared-code redemption cannot identify the individual slip. Booth printing in this check was simulated. |
| Staffing and payroll ? SCRUM-1179, SCRUM-1186 | The earlier two-session staging check received roster additions and removals. Payroll profile editing and the additional Accountant grant were verified on the HR releases. The private staff-import verification recorded 58 of 58 available matched tax IDs in production and 56 of 56 in staging with zero further changes proposed. These counts describe matched source records. Personal payroll values remain in the restricted import records. |
| Birthday hosts ? SCRUM-1181 | The earlier fix had been demonstrated on a staging build outside main. Both editors now retain multiple hosts on the shared source line. Staging save-and-reopen passed. The production HR app served the legacy host control. A real production party edit was outside the check. |
| Guardian notices ? SCRUM-1191 | Inbox distinguishes locally recorded check-in notices. The paid account's Verify service covers OTPs. The customer-notice flow still needs a usable ordinary SMS or registered WhatsApp sender and a handset delivery check on the selected channel. |
| Card and gate-reader Android | Physical EDC payment and reversal await the terminal. The existing gate host was listening at close. Persistence of the reader destination across restarts and operation of a custom Android foreground app remain unverified. |

## Resume at the next staffed visit

1. Check both box heartbeats and Till 1's gate listener. Reuse the staging tills and their existing assignments.
2. Start SCRUM-1195 with one ordinary full-price cash order containing a dish and drink. Record payment, pickup code and the physical arrival of both prep slips. Match each with its box journal. If the port is unavailable, check the independent three-second attempts and whether the queue drains once without duplicate paper. Keep the old POS running unless the park explicitly authorizes an isolation window.
3. Sell a fresh one-hour child admission, wait before Entrance and check the recorded start and deadline. Check child-only Exit protection, reopen the pickup QR and compare photo and timer on the staff display. Verify the second-child keyboard and guest-to-staff hand-back at the physical till.
4. Continue the outstanding guardian handset delivery and EDC checks when the sender and terminal are available. Owner acceptance remains outstanding for the park hardware checks.

The active follow-up is SCRUM-1195. The box code is on main at `c245e7d4e3626ab17ef2cfe25af5a098337919fb`. Read this checkpoint with the [previous floor record](CENTRAL_ADMISSION_AND_PICKUP.md) and [live test phase](../../LIVE_TEST_PHASE.md).
