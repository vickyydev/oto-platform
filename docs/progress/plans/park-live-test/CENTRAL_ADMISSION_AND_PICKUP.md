# Central counter admission and child pickup

The park confirmed these changes during the 7 December 2026 staging floor test.

| At the park | Required behaviour | Field evidence and work |
| --- | --- | --- |
| Drop-off form | When a missing or invalid guardian mobile blocks payment, the cashier sees why beside Continue and can open the contact editor. The guest sees that reception must correct the number. Preserve the photo, agreements and other children when the number changes. | Till 1 reported the form complete while the mobile failed validation. Staging Till 2 showed both warnings for an invalid number and blocked payment. Correcting the number cleared both warnings. SCRUM-1182. |
| Guest camera | Staff or the guest can capture the photo and the cashier can see that it arrived. | Till 1 received a real Fantech frame using direct USB in Chromium. The kiosk uses that driver and has a permission grant limited to the staging origin. Recheck the driver setting after a box installation because the installer replaces the kiosk script. A saved photo through the physical form is pending. |
| Arriving family | A successful admission payment issues the receipt and bands at the counter. The first accepted Entrance scan checks the visitor in. For supervised children it starts the stay timer. A duplicate print, scan or payment retry must not create another stay. | At 19:26 the receipt and one child band printed. The cashier's Check in now action had already set the child in park and started the timer. SCRUM-1183. |
| Future drop-off | Keep Leave as booked. Payment for a future stay keeps the child booked and defers band issue until arrival. | Confirmed by the park on 7 December. SCRUM-1183. |
| Entrance and Exit | A valid paid child band opens Entrance. A child band alone must always refuse Exit. Retain the existing pickup verification. Preserve ticket gate entitlements, expiry, refunds, repeat-scan protection and accurate counts. | The installed gate rule refuses child bands in both directions. Till 1 reported no reader heartbeats at 19:36. Verify the documented reader-to-box destination in the park's test window. SCRUM-1183. |
| Child-only pickup | For a child-only counter ticket, with or without drop-off, print the pickup QR at the bottom of the main receipt. Include all children on the sale in one staff lookup. An accompanying adult ticket, including a free adult ticket, makes it a mixed order. | SCRUM-1184. The QR should carry a lookup reference. Staff see the recorded child details and available visit or supervision status after sign-in. No physical position is inferred from the sale. Scanning for lookup leaves the gate, payment and child release unchanged. |

## Central gate diagnosis on 7 December

Till 1 finalised two one-hour admissions at 19:26 and 19:55 Bangkok. All three bands were active and their jobs reported printed. Both packages allowed gate access. The two child bands had their legacy gate flag off. The adult band from the second sale had its gate flag on. At the initial check all three band histories showed issuance alone. The most recent event then in the Pi journal was on 26 November. Both readers reported no heartbeat to Till 1, including the 19:59 report. Entrance is reader 0, machine 6658. Exit is reader 1, machine 6661. Their documented staging server is `http://192.168.88.12:8790/`. The 19:55 receipt job reported `PRINTER_SILENT_AFTER_JOB` on its first attempt. Confirm paper at the counter before retrying.

At 20:14:05 Bangkok the local journal recorded an Exit authorization for the adult band from the 19:55 sale and staging acknowledged it. The box inferred passage from the reader response and flagged that it had no previous entry for this band. It did not observe physical barrier movement. Neither child band had a matching gate event. At 20:18 the Entrance showed missing heartbeats in both directions. The box configuration expects both directions for each reader. The Exit device reported only a missing entry heartbeat, consistent with the recorded Exit authorization. Later scans identified the Entrance refusal. At 20:18:14 the Exit reader refused the 19:55 child band with KID_BAND. At 20:21:50 Entrance accepted the adult from that sale. At 20:21:57 it refused the child with KID_BAND. Immediate adult re-entry was refused for anti-passback. The park operator confirmed the Entrance previously had a different server destination and corrected it before these scans. Both readers now reach Till 1. Keep the corrected destination in place for staging. The 19:26 child band still had no matching event at 20:22.

The gate change uses an explicit child Entrance entitlement on the paid ticket's band feed. The box setting `OTO_GATE_CHILD_ENTRY=1` enables this behaviour only where the park is testing it. Child entry leaves the adult count unchanged. Exit still refuses a child band. The source tests cover an ineligible ticket, refund or revocation, a repeated scan, expiry and the reader's reply. Physical verification and the sale-to-scan timing change are pending.

The family also reported a missing keyboard when tapping the second child's name (SCRUM-1185). Both physical display URLs enable the screen keyboard. The saved-child review uses a plain text input for the name. Test the second child's name on both the review and the drop-off form.

## Central nanny roster on 7 December

At 20:35 Bangkok staging showed zero current nannies and no shift rows for the day. The last successful import was at 10:01. Reception had since updated the schedule. At 20:36 a manual sync read four shifts from the staff schedule, matched all four and removed none. The POS check-in configuration then returned two on-shift nannies, both scheduled until 21:38. A physical cashier screen already open at the time was not observed refreshing.

The platform checks every five minutes whether an open branch still needs its first import of the trading day. Once that import has happened, a same-day schedule edit reaches the roster through **Admin Console → Care → Today’s nannies → Sync now**. Opening the drop-off workflow fetches the latest roster for the till. Reopening an individual dropdown in an already-open form does not initiate a schedule import.

## Floor acceptance

Use Till 2 for cashier testing. Confirm a missing and an invalid mobile, correct each in Edit details and reach payment with the same form. With Till 1 free, capture a photo through its guest display and verify that reception receives it.

Run one arriving child with drop-off, one child without drop-off, siblings without an adult ticket, a mixed child and adult order and a future booking. Match the receipt, band count and pickup slip to the order. Scan the pickup slip as signed-in staff and compare every child to the order. Check that closing the lookup preserves any sale under way.

During an agreed physical gate test, verify the Entrance and Exit heartbeats before scanning. Check first entry, repeated entry, child-only Exit refusal and the usual supervised collection. Compare the times of payment, first entry and release with the stay and headcount.

## Payment and first Entrance passage

**7 December, supervised admission timing (SCRUM-1183, in development).** A database test rang a child ticket through the counter and completed payment. The receipt run issued a band and linked its print job while the child remained registered. A denied scan and a scan credited to another branch left the timer stopped. A credited Entrance passage started it at the time recorded by the reader. A replay kept the original time. A separate paid future booking had no band or start time. These checks ran against disposable data. This change has yet to be verified on the staging counter, on an offline box and at Central's physical gates.

For a booked arrival, the admission window starts when reception actually issues the band. Once Entrance credits the scan, the purchased play time runs from that scan. Two local database suites passed 18 checks, including a family paying before its band is issued, a denied scan, and a repeat scan. Physical box and offline-sale proof are outstanding.

## Live HR schedule changes

**7 December, live nanny shifts on open tills (SCRUM-1186).** A committed HR schedule edit signals open tills for the affected park. Each till reads its current roster again. A 30-second recovery check covers lost signals and shift boundaries. An off-shift selection returns the cashier to nanny selection before payment. Historical shift start times follow the existing attendance rules. Two subscribers in a local database test followed an edited shift and a removal while a different branch stayed unchanged. Staging deployment and a two-browser staging check are pending.

## Child-only pickup and guest keyboard verification

**7 December, Central child pickup and guest keyboard (SCRUM-1184 and SCRUM-1185).** A child-only sale includes a separate pickup QR on the receipt roll. Scanning it at the cashier opens the children on that sale. The guest keyboard opens for the second child's name and for country-code search. Local browser checks covered a search by country name and by calling code, closing the keyboard, and tapping the search box to reopen it. Park paper, the physical touchscreen and pickup scanning still need a floor check.

**Central gate (SCRUM-1183).** The child-entry build passed hosted CI at d78b35a207c262e3c60dec1dfe1cc4904c77b106. Both park boxes last reported the December 4 wristband-design build. The laptop has left Central. Installation of the child-entry build and a supervised check of child Entrance and Exit are pending.

## Standalone gate reader health

**Central reader health (SCRUM-1183).** Both Central readers sent scans after the reader destination was corrected. A standalone reader without a configured direction was shown offline because it never reported its unused side. The box now tracks the directions that serial has reported. If an observed direction stops answering, or a reader is never heard from after the startup allowance, it reports offline. The staging API serves the child-entry change. The gate-host Pi update and a real child-band scan remain pending at Central.

At 21:38 Bangkok both tills reported the December 4 wristband-design build, one connected guest display and an empty upload queue. Receipt and wristband printers reported no errors. Both gate readers on Till 1 still showed a health warning on that build. Central's two imported nanny shifts ended at 21:38. The till and roster both returned zero on shift at 21:38:41.

**7 December, Central printers at 21:43 Bangkok.** Both staging Pis reported the bar printer, kitchen printer, receipt printer and both wristband printers reachable, with no reported printer fault. Each till had one connected guest display and an empty upload queue. The bar and kitchen still need a paper check from a routed order.

**7 December, Central pickup scan release check (SCRUM-1184).** Hosted API shard 1 on c767dac86 failed because an older station test expected five scan handlers. The result also listed the new child pickup handler. The failure reproduced on that commit. The corrected test pins the full order and sends a pickup receipt through the staff station, checking the stored event fingerprint. All 25 tests in the station suite passed locally. Staging remains on its previous build pending the release checks.

## Paired checkout and first entry

A paired Chromium checkout completed the guest's drop-off form, including a photo captured from a simulated camera, and took a cash payment on the cashier. The paid sale showed one child band and a registered stay. The cashier no longer showed the post-payment check-in choice. The disposable database was removed after the test.

**7 December, paid band awaiting Entrance (SCRUM-1183, local).** A second cashier could send Leave as booked after the first cashier had issued the band. This prevented that band from starting the stay. The paid stay now keeps its issued band and the cashier sees an instruction to scan at Entrance. A disconnected desk that already knows the band also preserves it. The original defect reproduced on the paid sale route. The repaired API and replay suites passed 26 tests and the box suite passed 14. The connected sale, arrival timing and offline sale changes are still a separate release from the initial gate build.

**7 December, disconnected sale and Entrance replay (SCRUM-1183, local).** A virtual counter took cash with its internet cut. It wrote one child band, its print job, and a registered stay in the sale transaction. Reconnection filed its original receipt and band. An Entrance event then started the stay at the reader time. A future admission issued its band at arrival and waited for Entrance. The older checkout without an arrival choice retained its existing timing. The printed band says Starts at entry while the stay is waiting. A reprint after entry uses the recorded start. Untested at Central are the physical paper, the reader, and a gate host receiving a band sold on another box.

## Central staging and Pi installation, 23:27 Bangkok

The park corrected the Entrance reader's server destination earlier in the test. A subsequent scan reached the gate host, where the previous software refused the child's band. After VPN access returned, both park Pis received the 7 December gate update. Till 1 enabled paid child Entrance. Child-only Exit continues to refuse passage.

The arriving-sale release at `a8462bf1823e57cb6d745d3cb43d8a5e90d9e72f` went directly to the staging API and till web while CI ran. Render deployments `dep-dcbdqb59el5s73caueg0` and `dep-dcbdqb2vcj2c73cve1e0` both went live. The HR schedule update was already live at `12b879d15`. Both physical Pis installed the matching `0.1.0-20261207-a8462bf18` archive after checking SHA-256 `ecaa7c5fc2a0544990613f0608a72e03328c362409615633283b7912c3cc6795`. The box and kiosk services were active on both. The running gate host had child entry enabled and its cache held four paid child entitlements. Till 1 retained the staging-only webcam grant. Its running kiosk had the direct USB camera option and basic password store. The second till has no gate role.

Both tills reported one connected guest display, an empty upload queue, two wristband printers and a receipt printer without reported faults. Both gate readers [reported on Till 1](../../../qa/jira-comments/attachments/SCRUM-1183/central-staging-gate-readers.png). Both tills opened a connection to the bar and kitchen print ports after installation. Staff still need to see the paper from each destination.

Hosted Till 2 browser checks covered the [child-only pickup lookup](../../../qa/jira-comments/attachments/SCRUM-1184/central-staging-child-pickup.png), typing in the [second child's name](../../../qa/jira-comments/attachments/SCRUM-1185/central-staging-second-child-keys.png) without changing the first, and [country and dial-code search](../../../qa/jira-comments/attachments/SCRUM-1185/central-staging-country-search.png). The pickup lookup displayed both synthetic siblings and the guardian verification step. Temporary display credentials were revoked and Till 2 returned to guest identification.

Two signed-in [Central POS sessions](../../../qa/jira-comments/attachments/SCRUM-1186/central-staging-roster-updates.png) received both the addition and the removal of an HR test shift without refresh. Both showed the same Bangkok second for each change. The job and browser clocks differed, so the test establishes delivery without an exact latency. The test shift, staff row and mirrored records were retired.

At the next floor test, sell a fresh child-only ticket, match the band and pickup slip to the receipt, scan at Entrance, repeat the scan and try child-only Exit. Compare the first accepted passage with the start of the stay. Verify the printed pickup slip with the counter scanner, take and reopen a saved photo on the physical guest display, and check the kitchen and bar paper. Card and PromptPay appeared on both staging payment screens earlier that day. Physical card processing awaits the EDC.

At 23:33 Bangkok staging API job `job-dcbdup7f3r2c73bjjpeg` exercised the deployed sale and gate services with Central Till 2 settings. Finalising an arriving drop-off queued one receipt and one child band, with the stay still registered. The first credited Entrance event started the stay at its event time. A repeated event preserved that time. Finalising a future drop-off queued only the receipt and left its band unissued. The transaction rolled back before any printer could collect the jobs. The check used a synthetic family and a simulated gate event. Earlier rehearsal attempts identified a test phone that failed validation and a missing signing-key initialisation in the one-off process. The passing run used the API startup setting. The staffed physical scan and paper test are outstanding.

**8 December 2026, child pickup on the counter receipt (SCRUM-1184).** For a paid child-only admission, the counter receipt now ends with a Child pickup heading, collection instructions and the staff lookup QR. The printer cuts once after the QR. Receipt reprints use the same lookup reference. The print tests cover both counter print widths, the drawer pulse and the QR contents. The physical rollout is pending.
