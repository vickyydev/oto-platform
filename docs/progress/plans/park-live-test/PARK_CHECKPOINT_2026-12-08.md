# Central Floresta park visit, 8 December 2026

The staffed staging session is closed. All times are Bangkok time. Both physical tills reported box release `0.1.0-20261208-c245e7d4e`. At 18:58 each box and guest kiosk service was active. Both local print queues were empty. Till 1 was listening for Entrance and Exit on port 8790. The old POS remained in service throughout the visit.

## Whole-visit record

This report covers the 8 December work and the 7 December setup carried into it. The earlier field notes, the park's observations in the session, deployment records, payroll verification summaries and receipt readbacks provide different kinds of evidence. The closing printer run is documented below.

### Staff access and payroll

| Work | Result | Remaining review |
|---|---|---|
| Accountant access for Susu (SCRUM-1179) | The account's Accountant role was confirmed in staging and production. The HR fix permits employee payroll profile edits, including pay and bank details. A signed-in Accountant saved and reopened a synthetic profile, and staging enforced the save reason. | Company-wide payroll configuration has its own write permissions. |
| Accountant access for Air (SCRUM-1179) | The confirmed production Advisor account retained its existing access and received the additional Accountant grant. A separate staging account with the same role combination opened all eight payroll setup tabs and reached employee-profile save validation. | Production evidence covers the grant readback. The eight-tab interaction was exercised in staging. |
| Bank accounts from the two branch PDFs | The import reviewed 67 rows. After the park approved replacing differences, 41 staging profiles were updated and checked against the PDFs. All 43 approved production profiles were verified against the source. Newly created production payroll profiles retained their Needs review status. | 26 staging rows and 24 production rows require identity, branch, employment-status or shared-account review. Keep the restricted row list with payroll. |
| Staff profiles and tax IDs from the later all-staff PDF | The apply logs recorded changes on 60 matched production profiles and 57 staging profiles. The verification pass found all 58 available matched production tax IDs and all 56 staging tax IDs as expected, with zero further changes proposed. | Of the 67 source rows, five complete IDs lacked a confirmed employee match in production and seven in staging. Two entries were incomplete and two blank. The restricted payroll review lists the PDF rows. |

[Accountant profile evidence](../../../qa/jira-comments/attachments/SCRUM-1179/accountant-profile-write-staging.png). Personal bank details and tax IDs are kept out of GitHub and Jira.

### Admissions, wristbands and gates

- The December wristband design was installed on both park Pis. For an arriving child, payment queues the receipt and wristband. The first accepted Entrance scan starts the stay. A future drop-off stays booked and gets its band at arrival. The staging service test covered both paths. SCRUM-1183 and SCRUM-1192.
- Time sold on a wristband starts at its wearer's first confirmed entry. A repeat entry preserves the first timestamp. A missed event remains visible to staff until confirmed by the Pi. The five one-hour bands covered an adult-only sale (PI2-000009), an adult and child (PI2-000010), and two drop-off siblings (PI2-000011). Gate history and the box's deadlines placed three ends exactly one hour after entry. Two siblings still had no recorded start. Physical delayed admission and child-only Exit remain floor checks.
- The operator corrected the Entrance reader's server destination and scans reached Till 1 again. Child Entrance is enabled, and a child band alone is refused at Exit. Till 1 makes the admission decision. The supplier's BingdieGateMac app controls the gate. A subsequent listener check alone could not establish either reader's saved address after reboot.
- The previous visit identified Android 7.1.2 on the Exit reader. The supplier's HX-X1 remote-control feature covers the barrier controller. We found no verified way in this session to administer the reader's Android settings remotely or to keep BingdieGateMac scanning behind a custom full-screen app. Testing its background behavior and whether the server address survives a restart remain open. [Reader visit record](../../../qa/proof-2026-11-23/SCRUM-68/gate-visit.md)

### Reception, drop-off, pickup and staffing

- **Reception and shared devices.** Som's staging Reception login could create sales and check-ins and select either Central Pi. Each cashier uses its own station, with the shared Epson and adult and child band printers. Staging offered Card and PromptPay on both tills. Physical card acceptance and reversal await the EDC.
- **Camera, keyboard and payment validation.** Till 1 received staging-specific camera permission, the direct USB capture setting and a basic password store after the recurring guest-display keyring prompt. A real Fantech frame was captured. Till 2 had no detected USB camera at the field check. An invalid guardian mobile or an incomplete extra child can block payment. Staff and guest validation now identify the invalid mobile and allow correction. Paired-browser checks covered the second child's name and country-code search. Fresh physical capture through checkout remains open. SCRUM-1182 and SCRUM-1185.
- **Pickup QR and photo.** A child-only drop-off now gets the pickup QR at the bottom of the main receipt with a single cut. The first receipt gives estimated pickup time and booked duration. A reprint after confirmed entry can use the actual start. Admission and wallet codes stay on the wristband. Pickup shows the saved photo, entry, total time, elapsed and remaining time, with an explicit missing-photo state. PI2-000011 showed a photo for one sibling and the missing-photo message for the other. PI1-000044 had a saved image, 120 booked minutes and no recorded Entrance at inspection. SCRUM-1184.
- **Cashier hand-back and wristband scan.** Staff can return the same child review or consent form to the guest after the guest chooses staff help. The paired-browser test passed the review back twice. Scanning a band on Tickets opens the wearer and photo when available. F&B and Shop receive the scanned band, and History opens with that band as its filter. SCRUM-1184 and SCRUM-1188.
- **Edit order and collection.** PI2-000008 was a one-hour child drop-off plus porridge and orange juice, paid in staging cash for 1,355 baht. Food and drink notes were edited before payment and both final edits survived on the paid order. The park confirmed paper from the initial kitchen and bar test slips. For the sale itself the Pi reported the receipt, band and both prep tickets printed. A simulated pickup scan resolved the correct child and guardian-verification prompt. The revised receipt was reprinted against the same sale.
- **Live nanny shifts.** A manual sync initially restored two active Central nannies. After the update, two signed-in POS sessions received both an HR shift addition and its removal without a refresh. The test verified delivery. The clocks differed, so exact latency remains unknown. SCRUM-1186. [Field record and keyboard, gate and roster evidence](CENTRAL_ADMISSION_AND_PICKUP.md)

### Radar, vouchers, messaging and events

| Work | Verified outcome |
|---|---|
| Radar revenue (SCRUM-1189) | Four 7 December Central receipts totalled 866 baht. Dashboard and Calendar both reconciled to that amount. Both now show a retryable warning when the revenue read fails. The original interruption was not identified. |
| Booth vouchers (SCRUM-1190) | The booth issued a shared 100-baht voucher and a unique 100-baht voucher with a simulated booth printer. Each reduced a 700-baht Till 2 sale to 600 baht. PI2-000013 linked the unique redemption to its exact spin. PI2-000012 proved the shared discount but could not identify an individual slip. Radar showed both under Central on 8 December and excluded them for Chalong or 7 December. |
| Outside vouchers and F&B layout (SCRUM-1193) | Scanning an outside workshop link now opens a warning and returns staff to the sale. An automated test preserved the previously applied voucher. The F&B cart displays the short wristband reference alongside its credit. Staging browser checks exercised History and Switch with a 350-baht test wallet at two widths. |
| Guardian messages (SCRUM-1191) | Inbox now labels a locally recorded check-in notice accurately. The account check found that staging WhatsApp and production OTP Verify used the paid account, with only a WhatsApp sandbox for this flow. Later that day the Twilio API created the OTO Park transactional SMS Messaging Service and verified the alphanumeric sender **OTO** in its sender pool. No form was submitted or handset SMS sent. Ordinary SMS selection, Thai handset delivery and a registered WhatsApp sender remain open. A Thai number entered in the form did not itself select SMS. |
| Birthday event hosts (SCRUM-1181) | A later main deployment had replaced the earlier staging-only fix. The fix is now on main and was released on top of the existing production HR changes. The legacy editor retained five hosts on save and reopen; the other staging editor retained three per role, including after an unrelated edit. The production legacy control and existing Accountant grant were checked. A real production party edit remains untested. |

### Opening cleanup and hardware findings

The prior evening's staging preparation archived six idle test stations and two unused boxes and cancelled five unpaid waiting child records. One paid test booking and six older in-park care records were retained for review. Twelve historic cloud print records were distinguished from the physical queues. Later, SCRUM-1187 removed the four expired receipt dispatches from the waiting indicator and preserved their history. Reconnecting Till 1's Ethernet cable restored its path to the shared Epson. The kitchen and bar are on a separate park Wi-Fi route. Their intermittent port timeouts are tracked in SCRUM-1195. [Preparation and retained records](PARK_CHECKPOINT_2026-12-07.md)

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

## Resume at the next staffed visit

1. Check both box heartbeats and Till 1's gate listener. Reuse the staging tills and their existing assignments.
2. Start SCRUM-1195 with one ordinary full-price cash order containing a dish and drink. Record payment, pickup code and the physical arrival of both prep slips. Match each with its box journal. If the port is unavailable, check the independent three-second attempts and whether the queue drains once without duplicate paper. Keep the old POS running unless the park explicitly authorizes an isolation window.
3. Sell a fresh one-hour child admission, wait before Entrance and check the recorded start and deadline. Check child-only Exit protection, reopen the pickup QR and compare photo and timer on the staff display. Verify the second-child keyboard and guest-to-staff hand-back at the physical till.
4. Continue the outstanding guardian handset delivery and EDC checks when the sender and terminal are available.
5. Payroll can resume from the restricted bank and staff-PDF exception lists. The gate reader destination after reboot and scanner operation with another app in front need an idle-lane check. Owner acceptance remains outstanding for the physical park checks.

The active follow-up is SCRUM-1195. The box code is on main at `c245e7d4e3626ab17ef2cfe25af5a098337919fb`. Read this checkpoint with the [previous floor record](CENTRAL_ADMISSION_AND_PICKUP.md) and [live test phase](../../LIVE_TEST_PHASE.md).
