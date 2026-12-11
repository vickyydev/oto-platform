# POS session checkpoint, 11 December 2026

Central Floresta’s production catalogue and the two named receipt corrections are recorded below. The software release is paused for the owner’s after-closing decision. The staging payment screens use a dedicated test station. Test money, refunds and printer jobs used disposable databases and simulated equipment.

## Production changes made during this session

| Request | Verified result |
| --- | --- |
| Free socks on ticket PI1-000014 · SCRUM-1248 | An audited correction removed the two free pairs from the corrected sale record. Production History still shows the original free line. Its stock movement references the line, so the attempted deletion rolled back. The two paid pairs worth ฿120, four bracelets and original ฿960 payment were verified. There was no refund or stock return for this correction. |
| Regular Socks stock | Stock rose from 1 to 1,000 pairs through an adjustment of 999. That was the count immediately after the change. Regular Socks and Free Socks draw from the same stock. |
| Regular Socks in Shop | One active ฿60 item in Shop → Merchandise on both production and staging. Weekdays and weekends use the same price. Shop and ticket sales draw from the same stock. |
| Free Kids Pizza | Added to the Central production POS under Mains. The till catalogue returned ฿0 on weekdays and weekends. |
| Missing nanny sale on PI2-000019 | The backend recorded one hour at ฿330, already paid by card, under cashier Frame. Linked receipt PI2-000023 and the original ฿1,650 receipt point to one another. Together they account for ฿1,980. The correction recorded the existing payment and issued no terminal charge or print command. |
| Milk and Thai dish options · SCRUM-1256 | On both menus, 21 milk drinks offer standard milk at ฿0 or almond or coconut milk at +฿20. The price also applies to complimentary milk drinks. Americanos and the three smoothies were excluded. Pad Thai, Pad Krapao and fried rice accept an order with all choices blank. Protein and extras can still be selected. |
| Prep slips · SCRUM-1256 | Plain croissant, chocolate croissant and Cake selection route to the bar. The four pancake and waffle labels identify Kids or Adult on the kitchen slip. Catalogue reads and staging quotes verified the setup. The production verification used no live sale or paper. |
| Pad Thai refusal on a till with an open cart | The menu change broke pricing for carts holding the earlier Mild spice choice. The photographed two-dish order quoted at ฿280 + ฿240 = ฿520 with a refreshed menu, including with no Pad Thai choices. The photographed order was left unpaid. The compatibility fix for an already-open cart passed locally at `ef6cbc08a` and awaits staging. |

## Production guest-count investigation and mobile layout

At 15:34 Bangkok, Radar’s **115** represented that day’s issued admissions. The 52 completed ticket orders comprised 64 children and 51 adults. Fifty positive-value orders accounted for 112 admissions. One zero-baht order explicitly marked as a test accounted for two. One other zero-baht admission had insufficient evidence to classify it as a test.

The gate calculation estimated **44 inside** at 15:34, with 25 children and 19 adults. It recorded 50 accepted exit passages across 27 adult bands, and 25 refused exit attempts. A family exit at 15:38 reduced the estimate to 42. Thirty-two of the 115 admissions had no accepted entrance passage on that person’s band. The daily badge cannot establish who is physically present.

At 15:45, all five childcare stays still lacked a staff checkout and four had passed their booked pickup time. Gate exit and verified childcare handover are separate records. Reception can reconcile those stays with the handover record. The timestamped production investigation is saved at `C:/oto-data/golive/radar-occupancy-20261211/Central-Floresta-guest-and-gate-report.pdf`.

**SCRUM-1257** fixes the mobile count arrow opening a panel outside the visible layout. The total, children and adults were visible at 320, 390 and 430 px and on desktop in the local browser checks. The source is on `lane/radar-count-ci-staging-20261211` at `0a1e0f584`. Hosted verification of this fix is pending.

## Receipts, wristbands and nanny care

| Jira | Staff workflow and proof | Release position |
| --- | --- | --- |
| SCRUM-1248 | Edit order can remove only the complimentary socks from a paid ticket. Corrected History and reprints use the adjustment. Tested locally at `e6e096014`, branch `lane/paid-sale-socks-20261211`. | Deployment deferred at the owner’s request. |
| SCRUM-1250 | An unused wristband prints the slip time and an estimated end. Reprinting before entry moves the estimate and keeps the same QR. After check-in, reprints keep the actual play period. The approved one-hour preview and printer simulator covered first print, late reprint and reprint after check-in. | Source `b1a06f16a`. The physical printer and hosted staging design remain to be verified. |
| SCRUM-1252 | The main customer receipt and reprint show each play duration alongside its child and adult details. Mixed packages and a free adult passed locally. | Platform source `ca742e12f`. Print-only Pi candidate `release/wristband-pi-20261211` at `ef39ab08b` keeps these print changes available separately. |
| SCRUM-1251 | Staff can select one to eight hours of nanny care within the play ticket. Four hours on a full-day pass cost ฿1,320 at ฿330/hour. A two-hour ticket refuses three hours. Both new-sale and paid-order paths were exercised locally. | Source `f2400f698`. Hosted staging walkthrough pending. The owner requires separate production approval. |
| SCRUM-1264 | Edit order → Add nanny lets staff choose the child and hours. A new nanny receipt and a reprint of the original ticket carry a guardian pickup QR. In the two-child test, each QR opened only the child booked for 60 minutes. The scan opened the record. Staff verified the guardian before recording checkout. The print simulator and 23 guardian-release checks passed locally. | Combined local branch `lane/nanny-pickup-ci-integration-20261211` at `89f5f8bb9`. Hosted staging walkthrough pending. For an existing registered nanny stay without a QR, staff can use Check-in → In park → Check Out and complete guardian verification. |

The test sale the owner asked about ran on the laptop in temporary PostgreSQL. No test sale was entered on a production till. The staging release for guest tabs and wristband payments does not include the above local feature branches.

## Morning rehearsal branches · SCRUM-1242

- **HR join.** Pushed `codex/hr-join-20261211` at `5ac0def61b7654a14f6c1c5777f31a520e193f2c`. It includes live HR `1162242e4` and main `5677791fa`. The timestamp-based migrator could skip prerequisites. Following the corrected brief, the production backup applied eight prerequisites and five normal migrations. The staging backup applied zero. Historical journal records survived and the resulting app schemas matched. Both copies started. The 38 scoped HR check files and 179 API tests passed on their intended fixtures. TypeScript matched main’s 404 existing diagnostics. An optional offboarding index was absent in both backups. Restricted managers retain the live payslip rule. Payroll incentive and booth bonus have no separate visibility switch. The production face-clock guard remains. The branch awaits the lead’s full-data and hosted rehearsal. [HR join report](https://github.com/vickyydev/oto-platform/blob/5ac0def61b7654a14f6c1c5777f31a520e193f2c/docs/progress/plans/till-on-production/reports/hr-join.md)
- **Old vouchers.** Pushed `codex/old-vouchers-20261211` at `a91b921ffdd5981b473c925bb85e317be0ba11eb`. The page captions mapped 12 printed promotions to 11 definitions. The private spec stayed on the laptop. The guarded tool defaults to a dry run. In `prodtoday_oldv`, the dry run rolled back 11 definitions and 11 audit rows. Apply added 11 of each. The second apply changed zero. The till lookup found 11 of 11 and the nine existing booth definitions matched. Physical redemption, restaurant eligibility, one-child and voucher combination rules, shared rewards, the included adult on the Thai package, four additional booth offers and Chalong scope remain documented. [Voucher rehearsal report](https://github.com/vickyydev/oto-platform/blob/a91b921ffdd5981b473c925bb85e317be0ba11eb/docs/progress/plans/till-on-production/reports/old-vouchers.md)

## CI and F&B Pay later

**SCRUM-1201.** Reproduced and corrected API contracts and schema checks, station ownership and release in payment tests, till browser handoffs, and stale screen expectations. The complete hosted CI run passed on `82452275f1ddd3da4624c02f1dd0266ae288fb83`. That run covers the repair revision. The release candidate has its own CI run. [Verified CI repair](https://github.com/vickyydev/oto-platform/actions/runs/48771367222)

**SCRUM-1266.** Any cashier can open a numbered tab during a normal F&B order, including for a café walk-in. Each order goes to the bar or kitchen immediately. The family can pay once at departure. The staffed exit shows the amount due and records an unpaid departure for manager review at close. A ฿120 croissant and an ฿80 kids’ waffle produced one ฿200 settlement and one itemised receipt, with each prep slip and stock movement recorded once. Central staging has the tab feature enabled. All 15 checks passed on its disposable API database, including tenders, refunds, routing and unpaid departure. Desktop and phone evidence is on Jira, status **Deployed**. Park activation is pending. Sale storage and prep-slip reconciliation use platform migrations `0162` and `0163`. [Staging report and screenshots](../progress/plans/fnb-guest-tabs/PLAN.md#staging-verification-11-december-2026)

## Release candidate and resume point

**SCRUM-1268.** Cashiers can add wristbands in scan order on F&B, Shop, the phone, guest tabs and party guest orders. The original guest keeps their name and allergy details. The cashier sees each contributing balance and can remove a band. Two ฿350 bands paid one ฿700 order. Refunding returned ฿350 to each. A child can share play credit and keep their prepaid food. Offline, each band obeys its cap. A corrected reconnect test recorded a ฿300 payment on each of two bands and assigned the ฿120 meal portion only to the order guest. Repeating the upload posted the two spends once.

All 60 tests in seven suites passed on the final staging API in `job-dcdum2l6e07s73aedu0g`. The deployed Shop, phone F&B and tab screens showed both bands and the exact amount the cashier would use. Five staging images were inspected and attached to Jira. The station signed out before taking money or printing. [Staging results and screenshots](../progress/plans/stacked-band-credits/PLAN.md#7-staging-verification-11-december-2026)

The staging API and both staging POS services ran `e98b8e26eed3f253fa7681599a16d5c4d3539025`. The owner waived the CI wait for staging. The production gate still requires green CI on the release revision. The candidate’s hosted run was pending at the checkpoint. [Candidate CI](https://github.com/vickyydev/oto-platform/actions/runs/48780844378)

The working branch is `lane/stacked-band-credits-20261211` in `C:/oto-lanes/stacked-band-credits-20261211`. Our rehearsal build of the box reported the correct revision. All 1,125 box tests passed. The POS suite passed 5,526 tests, with 14 skipped. The park’s physical Pi, card terminal and printers were outside this rehearsal.

The **park release archive** is the tills agent’s independently checked file at `C:/oto-lanes/aa-pickup-options-20261211/packages/box-agent/dist/oto-box-0.1.0-20261211-e98b8e26e.tgz`. The 2,121,138-byte file matched SHA-256 `76a89f2eab69c962edc6a963ace97ff8ae320dce3388872308d47ce3533fb386`. Its extracted runner completed 13 simulated print jobs. Our separately packed rehearsal archive has the same source revision and its own digest, `19a36350f27a0167059f14d753b634e4b28dc6eb20826feb6eb2a77e1d128b90`. [Tills release checkpoint](RELEASE_PAUSE_2026-12-11.md)

1. On resumption, fetch main, compare it with the tested revision and inspect exact-revision CI. Agree the production release contents with the owner after closing. The tills agent’s Takeaway and No Serve work landed before the shared wristband changes. Its Radar and box results are recorded separately. [Tills agent’s release record](TILLS_STAGING_RESULTS_2026-12-11.md)
2. G1 covers production applications. G2 covers production database writes, including automatic pre-deploy migrations. Confirm the backup and compare the actual journal with `0160` through `0163`. Bring up the compatible API before tills and boxes. Enable guest tabs only for the approved park. Keeping new tabs closed allows already-open tabs to be collected. Multiple-band credit itself adds no migration. [Production runbook](../progress/plans/till-on-production/PLAN.md)
3. With G3 approval, use the park release archive for a Till 2 pilot after closing. Verify the build and offline sync. Till 1 follows a clean day on Till 2. The held socks, print, nanny, Radar mobile and open-cart spice fixes have their own source revisions and still need their staging checks. The two morning rehearsal branches remain separate.

## Jira at the pause

| Status | Tickets from this conversation |
| --- | --- |
| Deployed (3) | SCRUM-1256 Central F&B menu (production and staging), SCRUM-1266 F&B tabs (staging), SCRUM-1268 multiple-band credit (staging). |
| In Progress (8) | SCRUM-1201 CI, SCRUM-1242 HR and voucher rehearsals under the launch ticket, SCRUM-1248 free socks, SCRUM-1250 wristband print times, SCRUM-1251 nanny hours, SCRUM-1252 receipt duration, SCRUM-1257 Radar mobile, SCRUM-1264 paid-ticket nanny and pickup. |
