# Central Floresta floor test, 7 December 2026

**7 December, Central drop-off and Entrance field check (SCRUM-1085, SCRUM-1182, SCRUM-1183).** Till 1 showed a completed guest form while the guardian mobile check still blocked payment. The targeted cashier and guest warnings are in local verification. The 19:26 sale printed one receipt and one child band. The stay had already started at the counter. Both readers reported no heartbeat at 19:36 and the band history showed only issuance. The park wants arriving guests to receive their bands at payment, with check-in on the first valid Entrance scan. A child band may admit at Entrance and must refuse at Exit. Future drop-offs stay booked until arrival. Till 1 now has staging camera permission and uses direct USB capture. Chromium received a physical 640 × 480 Fantech frame. Saving a photo through the physical form still needs a floor retest.


**Start with the cash counters.** At 18:37 Bangkok both physical Pi controllers were online. The staging shop payment screen offered Cash, Card and PromptPay. The park still needs to open the cashier tablets, restore the prep printers and make the gate readers available for a complete run.

## Till 1 drop-off photo and payment, 19:15 Bangkok

The park reported that the display failed to take and save the picture and the cashier could not reach payment. Till 1 detected the Fantech USB webcam. Two displays were paired to the station. The live station published a photo request, including one at 19:13 addressed to a display that was reporting connected. The form then returned with a photo still needed. The read-only check found zero PI1 display-photo files and no Central registration or PI1 sale in the first attempt window. At 19:15 the audit still showed no new PI1 display upload or sale since 19:00. The camera or browser failure that prevented the upload is unresolved.

The earlier form marker saying a photo was taken only describes the cashier's draft. On a later read at 19:14, the first child's slot carried that marker, the guardian had acknowledged consent and all three required confirmations, and the till reported its photo requirement satisfied. A second child slot had neither name nor age. The form requires both for every child and kept Continue disabled. The extra slot's origin was not established. No guest photo or other personal details were retrieved during this investigation.

The [3 December staging rehearsal](../../../qa/proof-2026-12-03/operating-day/forms/FORM-MATRIX.md) reached three finalised receipts, including the two-child sale, with simulated cameras and printer routes. The [30 November remote shutter test](../../../qa/proof-2026-11-30/SCRUM-1088/staging/README.md) returned a synthetic display photo to the cashier and ended before registration or payment. Physical acceptance still requires a new picture from the intended park display, the saved registration, and a matching receipt for the same test family.

## Kitchen and bar follow-up, 18:47 Bangkok

Both Pis routed kitchen and bar traffic over park Wi-Fi. Each printer's own Ethernet information page confirmed the address on its December field label. The kitchen at 192.168.88.205 and bar at 192.168.88.203 both answered ping and reported online, cover closed, paper present and cutter clear. Staging still showed both print routes unreachable at 18:47. After initial timeouts the bar accepted an empty TCP connection on port 9100 from each Pi. The kitchen timed out from each Pi, including with an eight-second wait. These checks sent no print data. Ask whether the usual POS can currently produce a kitchen slip, then arrange one labelled paper test at each destination. The existing addresses are correct.

## Equipment at the counter

| Equipment | Live check on 7 December | Floor check |
| --- | --- | --- |
| Till 1 and Till 2 | PI1 and PI2 belong to separate online boxes. At 18:36 their heartbeats were 10 and 14 seconds old and both upload queues were empty. Each Pi had one HDMI output connected and its kiosk service running. | On each staff tablet open staging POS and pick **Till 1 (Pi)** or **Till 2 (Pi)**. Both cashier screens aged offline after the remote browser checks. Confirm each guest sees only their cashier’s basket. Two display pairings report online for PI1 and one for PI2. Identify the second PI1 display before changing any pairing. |
| Receipt and wristbands | Both Pis reached the same Epson and the two band printers. PI1 uses USB bridges for kids and adult bands. PI2 uses the printer network. Both reach the Epson over the network. Both banks of physical print jobs were empty. | Sell one adult and one child at each counter in turn. Match each paper receipt to the selling till’s prefix. Check child and adult bands for legibility and scan each. The band printers report reachability with unknown paper status. |
| Kitchen and bar | Both selling tills have separate kitchen and bar jobs pointing to the shared park printers. The kitchen at 192.168.88.205 answered at 18:26 and stopped answering on both tills by 18:37. The bar at 192.168.88.203 did not answer either check. | Check power, cable and the address on each printer’s network slip. Once both report online, place a food and drink order from each till with a distinct note. Match both slips to their order and destination. The separate whole-order service printer at 192.168.88.201 has no assigned job and did not answer. |
| Entrance and Exit | Both stations belong to PI1. Its gate service listens on port 8790. Both assigned readers report no heartbeat. | Agree a test window with the park before changing either reader. Preserve the existing settings. Have the park operator confirm reader identity and heartbeats, then witness entry, repeat-entry refusal, exit and a child-band refusal. Compare headcount against people passing. Restore the operating configuration after the test. |
| Payment | The staged retail payment chooser showed enabled Card and PromptPay controls on both Pi stations. QR routes through production 2C2P. Both physical stations have simulated card terminals assigned. | Start with cash. For an owner-approved QR payment, use the verified ฿1 shop item **ZZ TEST real payment**. Compare the guest display, bank result, one paid POS receipt and Radar. Cancel an abandoned unpaid QR. Defer card payment and reversal until the EDC arrives. |
| Box software | Both Pis report release `0.1.0-20261126-f19b5c496`. The December band layout and newer gate wording still require a park-approved Pi update. | Compare printed bands to the installed version. Keep the kids printer’s existing calibration. |

## Opening figures and cleanup

Central had zero numbered receipts for the day, zero open held sales and zero payment attempts at the check. The two browser walkthroughs each opened a shop checkout and voided their unpaid order. A subsequent branch read returned only those two voids. There was no receipt or money movement.

Six idle proof stations were archived after checking for current sessions, recent display use, open orders, holds and queued prints. These were the two September proof booths, the November voucher-proof booth and till, the SCRUM-710 display station and the November setup-traps station. The two unused, unclaimed test boxes with expired pairings were archived. Five unpaid, explicitly labelled waiting child records were cancelled and read back. The cancellation guard protected one paid test child. Its booking and consent are retained.

Six older check-ins still show children in the park, dating from 23 October to 11 November. Five lack a test marker in the child name. A park review is needed before changing those care records. Central also had 20 earlier tendering sales at the opening read. The protected native payment run, its package, the read-only booth, earlier financial records and the separate EDC setup stay available. The normal selling menu had one active test-labelled product, the ฿1 payment item. The four party-menu proof products are outside the normal till menu.

Till 1’s cloud ledger still showed four receipts, five kids bands and three adult bands queued from 6–21 November. Each is linked to a sale or band. Direct read-only checks of both Pis found zero rows in their physical print spools. The park should identify these 12 cloud items as obsolete before retiring them.

## Floor run

1. Open one staff session at each counter. Check that each guest display mirrors the correct till and returns to its welcome screen when the basket clears.
2. Ring a cash admission on PI1, then PI2. Retain both receipt numbers. Look up each sale from History, reprint one band and verify it keeps the original identity.
3. Run the gate and F&B checks above when the readers and printers report. Check collection, receipt reprint, and a shop sale from each till. Use an invented family for check-in, drop-off and authorised pickup.
4. Exercise a held order across tills, a same-day unpaid void, and an agreed same-day cash refund. Compare stock, receipt history, drawer movement and the same Central trading date in Admin Sales and Radar.
5. Inspect End of Day and reconcile the two drawers. Leave signing the day closed to a separately agreed close exercise. Schedule power and offline recovery with the park after the normal sales run.

[November payment and gate visit](../../PARK_CHECKPOINT_2026-11-25.md) · [1 December physical commissioning](PARK_CHECKPOINT_2026-12-01.md) · [3 December rehearsal](../../../qa/proof-2026-12-03/operating-day/README.md) · [4 December print ledger and terminal review](../../../qa/proof-2026-12-04/remote-readiness/receipt-and-terminal.md) · [Live floor-test ticket](https://oto-suite-dev.atlassian.net/browse/SCRUM-1085)
