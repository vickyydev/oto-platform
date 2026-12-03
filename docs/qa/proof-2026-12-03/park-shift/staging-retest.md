# Opening-week POS staging retest, 3 December 2026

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
