# Opening-week POS staging retest, 3 December 2026

## Final staging check for close and pickup

The API, both till services and Admin ran `a09a7d71affdc9dccea9f3d06ec2fa152433484b` after all six main jobs passed. A separate full run passed all six jobs on the same source. [Main CI](https://github.com/vickyydev/oto-platform/actions/runs/47099076077). [Full run](https://github.com/vickyydev/oto-platform/actions/runs/47099174078). [Four Render deployment receipts and staging results](final-staging-retest.json).

On the previous live API an invalid closing counter returned HTTP 404 and left the test branch closing. The owner cancelled that stop in Admin. On the repaired API the identical request returned HTTP 404 and the branch stayed open with zero tills waiting. Admin displayed the open day. Receipt ZV1-EOD-000001 retained its signed time, drawer and tender lines. The four authorised payments after close totalled THB 380 separately. Repeating a collection on ZV2-000004 kept the original timestamp. The additional branch was archived and disappeared from the active list. [Close screenshots](https://oto-suite-dev.atlassian.net/browse/SCRUM-513?focusedCommentId=15614). [Kitchen receipt](https://oto-suite-dev.atlassian.net/browse/SCRUM-1134?focusedCommentId=15613).

Eleven additional native cashier and guest-display checks passed across disposable local runs. They covered online drop-off and nanny, a mixed paid/unpaid sibling booking, a party left open, refunding a part-paid sale, editing a ticket and the paired display. The revised cashier test follows automatic member creation and checks the void when staff press Back. History showed the original THB 870 order voided and one THB 1,390 receipt. [Local receipt record](local-corrected-order.json). [History screenshot](https://oto-suite-dev.atlassian.net/browse/SCRUM-1117?focusedCommentId=15612).

The original eight fixes have individual staging screenshots below. The two operational follow-ups are Deployed for owner acceptance. The parent remains in Testing. Opening checks still include terminal settlement, gate and headcount, delivery to a designated messaging device and a rush at the park’s measured arrival rate. The park previously verified printing.

## Close checks before the tills stop

The original three API shards failed across nine files. An embedded PostgreSQL run reproduced all 43 failures at the failing source. The 239 checks in those files and 17 close-day checks passed across the corrected reruns. The 46 pickup, close and idempotency regression checks passed. All 16 workspace typechecks, lint of the touched code and the generated contract check passed. The finance tests use the normal controller heartbeat and manager payment exception. The tests for a disconnected controller still require its own acknowledgement. [Original failed run](https://github.com/vickyydev/oto-platform/actions/runs/47088989887).

The previous main failure came from the HR payroll check. Its corrected full-SHA run passed all six jobs. The next release `cf883e7aed6191f9a5be9390373c7ad1407f8adf` reached all five staging services. A receptionist used a dedicated virtual counter and simulator. A separately paired browser acted as the guest, while HR and Admin worked in other sessions. All records in the test figures below are staging data. [Previous green CI](https://github.com/vickyydev/oto-platform/actions/runs/47059448087) · [Release CI](https://github.com/vickyydev/oto-platform/actions/runs/47065031815)

| Park operation | What staff and guests observed | Staging screenshots |
| --- | --- | --- |
| Public ticket extras | Inventory marked Regular Socks out. The mobile booking page offered only available Grip Socks sizes. Selecting L added ฿80. | [SCRUM-1118](https://oto-suite-dev.atlassian.net/browse/SCRUM-1118?focusedCommentId=15561) |
| Wristband purchase history | A reception scan returned one admission receipt and both F&B receipts, including the sale split between band credit and another tender. | [SCRUM-1119](https://oto-suite-dev.atlassian.net/browse/SCRUM-1119?focusedCommentId=15564) |
| Workshop door | HR registered a child. Reception found the child's name and guardian and checked them in. Reopening HR showed one of one arrived. The historical workshop previously showing zero at the till also showed the guests. | [SCRUM-1120](https://oto-suite-dev.atlassian.net/browse/SCRUM-1120?focusedCommentId=15563) |
| Complimentary booking | HR saved a zero-cost, zero-deposit booking with the tender blank. Reopening the event showed the group. A positive deposit in Edit Booking requested a tender. | [SCRUM-1121](https://oto-suite-dev.atlassian.net/browse/SCRUM-1121?focusedCommentId=15555) |
| Drop-off reporting | For Central Floresta on 2 December, Performance showed ฿915 for the whole sale. Admin showed ฿225 for care. The prototype's charging calculation is preserved. | [SCRUM-1122](https://oto-suite-dev.atlassian.net/browse/SCRUM-1122?focusedCommentId=15560) |
| Shop timeout and reload | The dedicated simulated terminal timed out. Inquiry found no payment. Reload preserved the ฿100 due. Cash receipt VN-000002 showed one uncollected card attempt and one approved cash payment in History. | [SCRUM-1123](https://oto-suite-dev.atlassian.net/browse/SCRUM-1123?focusedCommentId=15565) |
| Cash reconciliation | On the same date and branch, ฿39,515 originally collected in cash less ฿295 of other-tender refunds handed back in cash reconciled exactly to the drawer's ฿39,220 expected cash. | [SCRUM-1124](https://oto-suite-dev.atlassian.net/browse/SCRUM-1124?focusedCommentId=15562) |
| Offline Hold and reconnect | A family used the guest screen to enter reception. At payment the browser lost connectivity. Hold and Take Payment were both disabled. The cashier reconnected, collected ฿1,040 once and saw VN-000001. The guest saw the same amount and the thank-you screen. | [SCRUM-1125](https://oto-suite-dev.atlassian.net/browse/SCRUM-1125?focusedCommentId=15559) |
| Empty cash count | The summary showed Awaiting count on a blank drawer. An explicitly entered zero showed ฿0 as a subtotal. Clearing it restored the blank state. The test left the day open. | [SCRUM-1135](https://oto-suite-dev.atlassian.net/browse/SCRUM-1135?focusedCommentId=15557) |

The staff browser held its previous installed build across a refresh during trading. Locking the idle till let it activate the waiting update. Verification of the new drawer summary used the new asset. This rehearsal used simulated payment and a browser guest display. Physical terminal settlement, printer output, actual operator devices, external message delivery and sustained peak throughput are separate checks.

The pickup warning (SCRUM-1134) and the post-close payment control (SCRUM-513) have independent approval and release checks. A disconnected till continues selling until it receives the stop and acknowledges it after reconnecting. A manager must wait to sign the close until outstanding sales arrive. A signed close keeps its original amounts.

The built Shop app reproduced the release CI failure on the first PromptPay selection while the new sale was being saved. Shop now shows that small wait before offering tenders. All ten production-build browser scenarios passed across two runs, including approval, cancellation to cash and terminal timeout recovery. The POS typecheck and lint passed. The hosted repair run and its live staging check are pending. [Paired guest and cashier screenshots](https://oto-suite-dev.atlassian.net/browse/SCRUM-1117?focusedCommentId=15566)

Shop History also showed one approved THB 100 QR on simulated receipt VN-000003. [Staging tender screenshot](https://oto-suite-dev.atlassian.net/browse/SCRUM-1123?focusedCommentId=15567)

The local POS sweep passed 325 of 326 files with two workers. Chromium reported insufficient resources in the consent browser fixture. All eleven of that file's checks passed when run alone with the original timeouts.

## Disconnected counter rehearsal

Three registered controllers serve the dedicated staging branch. Till B issued `ZV2-000001` for a THB 95 cash snack and the manager's End of Day showed THB 95. Till C authenticated a staging staff session against the box's offline staff cache. With its network disconnected it issued `ZV3-000001` for a second THB 95 snack and retained one sale in SQLite for upload. The controller ran the same box software on a workstation. The staged waiting, upload, review and signature checks follow the release gate. [Screenshots and controller result](https://oto-suite-dev.atlassian.net/browse/SCRUM-513?focusedCommentId=15574)

The Shop repair passed [all six CI jobs](https://github.com/vickyydev/oto-platform/actions/runs/47073312248). The live web till ran source `402dff6e8c8287473bd5fd294f6e19dfde8d53af`. The cashier selected PromptPay on the first press and paid one THB 100 sale on the simulator. History showed one approved tender on VN-000004. [Shop proof](https://oto-suite-dev.atlassian.net/browse/SCRUM-1123?focusedCommentId=15578)

On `1f277506eabf2a4a79b7e25cb281cfc755d023e6` the previously disconnected till received the stop, refused a fresh sale and retained its signed cash receipt until the upload. With an empty upload queue it acknowledged. The manager had to review the increase from THB 95 to THB 190. The THB 6,190 count was preserved and the THB 6,000 float gave a zero difference. Receipt ZV1-EOD-000001 signed on the next press. The closed-day cashier was refused a new payment and received a direct link to the setting. The cashier's permission check returned 403. [Close Day proof](https://oto-suite-dev.atlassian.net/browse/SCRUM-513?focusedCommentId=15579)

### Three-counter rehearsal on 3 December

One connected counter had recorded THB 95. A disconnected controller issued ZV3-000001 for another THB 95. The manager started Close Day. The other two controllers stopped while the disconnected counter remained named in Admin. After reconnecting it received the stop, refused another sale during a second outage, uploaded exactly one receipt and confirmed its queue was empty. When the manager next pressed Sign, the till requested review of the changed drawer. The submitted cash count stayed THB 6,190 including a THB 6,000 float. ZV1-EOD-000001 signed at THB 190, zero variance. [Waiting, upload and signed close](https://oto-suite-dev.atlassian.net/browse/SCRUM-513?focusedCommentId=15579).

A cashier was blocked after closing and could follow the link to the access screen. The branch manager allowed late sales with a reason. The owner blocked payments again and saw four late cash receipts totalling THB 380. The next cashier payment was refused. A readback matched the original signature time, cash count and tender lines. [Cashier, manager and owner screens](https://oto-suite-dev.atlassian.net/browse/SCRUM-513?focusedCommentId=15585).

Two tills shared one kitchen across separate controller registrations. Pickup 71 on ZV1-000001 triggered a warning on the second till. The cashier changed to 72 on ZV2-000002 and explicitly kept 71 on ZV2-000003. After the first 71 was collected, the second order still triggered the warning. After both were collected, the next cashier used 71 on ZV2-000004. Staff and guest saw the same code, and Sales History retained the collection. The original cart could be retried after its earlier closed-day refusal. [Kitchen receipts and collection](https://oto-suite-dev.atlassian.net/browse/SCRUM-1134?focusedCommentId=15586).

Two till browser sessions and three instances of the box software used staging with a dedicated synthetic branch. The rehearsal exercised real local durable storage and real staging receipt and close records. The kitchen output, bank settlement and physical devices still require park hardware for end-to-end acceptance.

### Final staging readback

The API, both till services and Admin ran `2efde1a49267e1aa5d4011ee9d1865c67399ba17` on staging. The cashier selected both kitchen choices at 1280 by 760 and 820 by 600. The final two screenshots show each complete label with the warning. Three controllers acknowledged the owner's stop with an empty queue. A fresh Admin sign-in confirmed the test branch was archived, with zero live tills, zero live boxes and two inactive test accounts with zero grants at the branch. The signed close still matched. [Cashier screenshots](https://oto-suite-dev.atlassian.net/browse/SCRUM-1134?focusedCommentId=15591). [Owner screenshot](https://oto-suite-dev.atlassian.net/browse/SCRUM-513?focusedCommentId=15590). [Parent audit](https://oto-suite-dev.atlassian.net/browse/SCRUM-1117?focusedCommentId=15592).

| Staging service | Render deployment |
| --- | --- |
| oto-api-staging | dep-dc8khdifngtc739b1dr0 |
| oto-pos-web-staging | dep-dc8kfuqfngtc739atb60 |
| oto-pos-staging | dep-dc8kfv6tlv9c73d78tr0 |
| oto-console-staging | dep-dc8khdvlot8c73b2i4tg |

The final payment-handover browser check initially stopped because its two waiting food orders both requested pickup 1. The second order correctly displayed a kitchen warning. Independent numbers for the two orders preserve every settlement, handover and single-charge assertion. All six relevant browser checks passed on a rebuilt till. [Staging cleanup readback](staging-cleanup.json).

### Audit log, opening float and queue checks

The manager's permission change and the owner's reversal both appear in Admin Activity with their actor, time, reason and before-and-after values. The following trading date preview opened with THB 6,000 carried from the signed close, and cash income was blank. [Activity entries](https://oto-suite-dev.atlassian.net/browse/SCRUM-513?focusedCommentId=15596). [Opening float readback](https://oto-suite-dev.atlassian.net/browse/SCRUM-513?focusedCommentId=15597).

Six consecutive food orders on a disposable local till alternated THB 90 and THB 115. A separately paired guest screen showed each family's own note and pickup. History retained one receipt per family totalling THB 615. An independent run sent pickup 51 at the same instant from two staff browsers, each with its own paired guest screen. One cashier got 51, the other saw the collision and chose 52. Both receipts could be collected in History. The timing files record automated screen interactions. Actual staff service times at the park's peak remain to be measured. [Six-order timings](local-six-family-queue.json). [Simultaneous receipts](local-simultaneous-kitchen.json). [Four screens and History](https://oto-suite-dev.atlassian.net/browse/SCRUM-1117?focusedCommentId=15598).

### Hosted build repair

The hosted workspace job on `2efde1a49267e1aa5d4011ee9d1865c67399ba17` caught two omissions. The new till and Admin calls had locally written response types, and the tenancy inventory needed the existing foreign key from the payment exception to its operator-scoped signed close. Both failures reproduced on a clean checkout of that exact commit. Five routes now declare their response shapes and the screens use generated API types. The database check verifies the actual foreign key. The original tests passed on the correction, alongside the 21 close and pickup scenarios and all 16 workspace typechecks.
