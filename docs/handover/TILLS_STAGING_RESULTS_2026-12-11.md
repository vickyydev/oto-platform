# Till and box verification, 11 December 2026

## SCRUM-1253, One screen per till

Migration 0160 keeps the most recently seen eligible session when several screens already stand at one till. Ties use session creation time and then session ID. The other screens stay signed in and are sent back to the picker. The migration writes production data when applied, so the production release needs G2 as well as G1. The minimum production API revision remains `c4c8598a7`.

An active session owns the station. Locking, sleeping or losing the network preserves it. Changing station, signing out, expiry or revocation frees it. A second iPad using the same login counts as another screen. On a locked iPad **Sign in as another person** presents the existing authenticated, locked session cookie when the next person signs in. The server verifies that session still holds the seat and checks the incoming person's eligibility. A manager or admin on another screen must confirm the takeover. Both operators are recorded. A login with the staff role cannot force a takeover. Shared manager logins retain the manager permission.

For a displaced screen, an eligible saved ticket sale uses Held sales. Ticket drafts use the existing draft recovery where available. Shop and F&B orders distinguish an unsaved basket from a saved order or an uncertain payment. For an unsaved order the notice lists items to re-enter. An unanswered station recheck on the current screen keeps its sale mounted.

The ten API review cases cover competing screens, revocation, expiry, same-screen sign-in, sale submission after displacement, and rehearsal of the migration with two sessions at one till. Combined station and network POS tests passed 239 checks.

The code on staging is `45103987a0cf1475f9b95bb9db2cd31a6410a65d` on the API and both till services. The focused totals after integrating A, B and C were 80 API tests, 239 POS tests and 69 box tests, plus six package typechecks and changed-file lint. At the designated virtual station a reception session was refused, and the manager saw the holder named in the confirmation dialog. Cancel kept that holder's seat. An existing staging demo session was still sending heartbeats. The confirmed takeover, same-screen sale handoff and eligible ticket hold were pending when these two pictures were captured. [Occupied test station](../qa/jira-comments/attachments/SCRUM-1253/staging-station-occupied.png) · [Manager confirmation](../qa/jira-comments/attachments/SCRUM-1253/staging-manager-confirm.png)

Staging API job `job-dcdrsaff3r2c73ecccj0` ran the ten station and migration cases against a disposable database at the same deployed revision. All ten passed. [Staging station and migration results](../qa/jira-comments/attachments/SCRUM-1253/staging-isolated-station-checks.png)

On the deployed normal till at `b6dc33136b0683e5d03d5c64cba4fac0365fa08b`, a browser-only walkthrough kept the unsaved Shop item and quantity when another member of staff signed in on the locked screen. After manager confirmation the displaced screen returned to the picker. Its notice named the unsaved item, or it sent exactly one hold for the eligible saved ticket. The browser supplied station and sale replies. This complements the live refusal and isolated API checks. At the time of the browser-only walkthrough, the shared station was occupied. [Staff handoff and displaced sale](../qa/jira-comments/attachments/SCRUM-1253/staging-pos-browser-fixture-handoff.png)

The owner approved taking over the active demo screen on **ZZ TEST SCRUM-718 path**. The deployed POS was `5f6d26481d0afceb3a41b39ee1223013b13634c8` and the API was `115c792c0e302da88c6b9e012bce1d822d99e522`. A second session using the same login got 409. A staff takeover got 403. A manager cancelled, confirmed and released the station. On a locked screen, another staff member signed in and continued the same Shop basket. After a separate takeover the displaced screen identified the unsubmitted Shop item for re-entry. For a saved unpaid ticket, the screen sent one hold when a manager took over. The shared Held sales list returned the exact ticket ID with the reason **Till taken over**. The audit contained both accounts, names and different sessions across three manager takeovers and two same-screen handoffs.

The first ticket check sampled Hold before the payment-state read finished. The repeat waited for Hold to become available. Both synthetic tickets were verified voided, absent from Held sales and associated with zero payment attempts and print jobs. All walkthrough sessions signed out and the station was free. [Live handoff and held ticket](../qa/jira-comments/attachments/SCRUM-1253/staging-live-till-handoff-and-held-sale.png) · [Displaced screen](../qa/jira-comments/attachments/SCRUM-1253/staging-displaced-screen.png)

## SCRUM-1254, Till never freezes on a network stall

| Calls | Deadline and behavior |
| --- | --- |
| Ordinary platform and box JSON reads, including member lookup and tender status | Eight seconds for each response, including the body. The payment's own waiting period continues across individual status reads. |
| Pick or leave a station, heartbeat, lock, unlock, box lease, renew, release and display publication | Eight seconds. A missed response follows the existing disconnected path. Background box unlock retains its two-second deadline. |
| Quotes and keyed member creation | Eight seconds. Quotes only read prices. Member creation reuses the same identity if its existing fallback is needed. |
| Sale and stock writes, terminal sale and settlement, QR, print submissions, other edits, uploads, downloads, reports and analytics | Five minutes. A timed-out submission can already have reached the server. This change adds no automatic retry to a money or stock write. |
| Scan polling, event streams and paired display intents | Existing opening, heartbeat and polling deadlines apply. A paired display intent has eight seconds. |

The held-sales list returns to its 20-second poll, and a failed unpaid-sale list read retries after 20 seconds. An ordinary unlock refreshes permissions in place. A missing-permission refusal can trigger a refresh once a minute. The customer-number step offers manual entry on the till. Void, Resume and their related controls give the reason when unavailable.

Local evidence includes 251 passing checks across 16 files, the POS app, test and server typechecks, and ESLint for the touched files.

Both staging till services ran `8e7851ed826ef69a54ab85faf337c45cb8b7ec85`. At **ZZ TEST SCRUM-718 path**, one held-sales read was deliberately stalled in the browser. The deployed client aborted it at 8,004 ms and its next scheduled read succeeded against staging. The disconnected display state used live presence data. Manual number entry advanced to Select Customer Type with a failed lookup supplied in the browser.

An invented unpaid-sale response showed Resume disabled with its reason. A simulated missing-permission refusal triggered one real permissions read. Removing the Void permission from that response in the browser disabled Void without losing the current step. Unlock read the real permissions again and restored the button. The test session signed out successfully. No staging account grant, member, sale or payment was created or changed by the walkthrough.

[Disconnected display](../qa/jira-comments/attachments/SCRUM-1254/staging-customer-display.png) · [Unpaid-sale controls](../qa/jira-comments/attachments/SCRUM-1254/staging-unpaid-sale-controls.png) · [Permission refresh](../qa/jira-comments/attachments/SCRUM-1254/staging-permission-refresh.png)

## SCRUM-1255, Box prints with one line per printer, so wristbands never hold a kitchen slip

Five wristbands on one simulated printer kept their order while a sixth command reached a second printer. The kitchen slip finished while the first band was still waiting. The five waiting or in-flight jobs had the expected disk states. The box fetched the next batch immediately and reported each result once. Terminal commands stayed serial. Receipts with a safe pre-write connection failure get their first three retries three seconds apart. The existing 20-attempt cap still applies.

The box package passed 146 focused tests, both package typechecks and touched-file lint. The archive extracted on a Windows bench completed six simulated jobs in two polls with outbound sockets blocked. The staging API embeds the virtual box agent. On revision `97eac6feef4e1a30cc27d9c3a69a3cf83880bb55`, Render job `job-dcdrh9tg1s2s73f6f75g` passed the three independent-printer, terminal and receipt checks using simulated devices. A physical Pi and paper were outside these checks. [Staging job results](../qa/jira-comments/attachments/SCRUM-1255/box-printer-staging-checks.png)

The combined A–C archive `oto-box-0.1.0-20261211-45103987a.tgz` is 2,110,851 bytes. SHA-256 is `8dd06ac43aaeaa95d1e4db33f8d5436b4e88368518f0b74dea40d48d63db1245`. The freshly extracted executable matched the manifest and passed the same six-job bench. The owner subsequently approved D and E. E1, E2 and E9 add box work for the final G3 candidate. Physical installation awaits separate approval after closing, Till 2 first.


## Stream D, launch fixes

The API, both POS services and the launcher were deployed by name at `eb6d52c6285dfd7649cc2c5cefe4e241691fb513`.

| Ticket | Change and focused verification |
| --- | --- |
| SCRUM-1243, Receipt-number note refused after an online sale | A virtual box or trusted direct connection can receive the note. For a Pi without a trusted direct route the till skips the unsupported call. The Pi reads the platform receipt-series high-water mark on its next successful sync. A disconnection before that sync still leaves a gap in the Pi's knowledge of online sales. 22 API, 27 till and 47 simulated box checks passed locally. |
| SCRUM-1244, Customer display looks frozen | The display tells a guest to ask at the counter after 15 seconds without a response. One simulated restart rolled the sequence from 8 back to 2. The deployed display read the prompt again, used the same action ID exactly once, and kept the entered digits. The walkthrough supplied station responses in the browser. The USB hardware was outside this check. 43 focused checks passed locally. [Customer display](../qa/jira-comments/attachments/SCRUM-1244/staging-display-wait.png) |
| SCRUM-1258, Reprinting an F&B receipt also sends a kitchen ticket | Receipt-only selection on desktop and mobile creates a receipt job. Staff must select the kitchen or bar ticket to make another copy. Tests include the staff check printer and an earlier failed kitchen slip. 7 API and 61 till checks passed locally. |
| SCRUM-1259, Staff are offered Admin and Inbox doors they cannot open | The active park's app permission controls access to the launcher and till doors. On staging, synthetic grants for a different park hid the launcher doors. The Admin bookmark and till Messages page explained who could give access. The walkthrough made zero handoff attempts and no requests to a station, Inbox or printer backend. 77 till, 29 launcher and 33 shared checks passed locally. [Launcher](../qa/jira-comments/attachments/SCRUM-1259/staging-launcher-access.png) · [Admin](../qa/jira-comments/attachments/SCRUM-1259/staging-admin-access.png) · [Till messages](../qa/jira-comments/attachments/SCRUM-1259/staging-till-messages.png) |

Staging API job `job-dcds0s7f3r2c73ecpipg` passed the four receipt-routing and reprint suites on that revision. The reprint created exactly one receipt job and one command in a disposable database. No device or payment was involved. [Receipt number routing](../qa/jira-comments/attachments/SCRUM-1243/staging-receipt-number-routing.png) · [Receipt-only reprint](../qa/jira-comments/attachments/SCRUM-1258/staging-receipt-only-reprint.png)


## Stream E

### SCRUM-1234, Receipt printer goes silent after an interrupted receipt

The box keeps a per-printer recovery marker before retiring a receipt that broke partway through. Before using that printer again, it finishes a possible raster fragment with blank data and sends a reset. The interrupted receipt stays failed so the box cannot issue a duplicate. The marker survives a box restart and clears after a successful reset. Printers that have never returned status keep their existing write-only behavior. After three unanswered status reads on a printer known to answer, the till asks staff to switch the printer off and on. Local simulation covered partial writes, restart, write-only printers, silence and recovery. Hardware confirmation belongs to G3.

The staging API and both tills ran `b6dc33136b0683e5d03d5c64cba4fac0365fa08b`. Job `job-dcds84lg1s2s73f8nbcg` passed the box queue and till health checks with simulated equipment. [Interrupted receipt recovery](../qa/jira-comments/attachments/SCRUM-1234/staging-cut-off-receipt.png)

### Earlier box CI

The [CI run on the initial box landing](https://github.com/vickyydev/oto-platform/actions/runs/48747159823) failed. It ran at `97eac6feef4e1a30cc27d9c3a69a3cf83880bb55`. The box integration check still expected a second manual poll after reconnect. Its other failing jobs include generated API types, POS layout checks and API checks in sales, benefits and drop-off. The generated API type check passes locally at stream D's deployed source. Stream A and B CI runs were cancelled.


### SCRUM-1235, Counter printers fall back to Wi-Fi on cable loss

The installer includes a three-second timer for a box with the existing printer-link profile. The watcher reads its host routes and checks whether any printer answers over the cable. After three misses it can remove the matching wired routes. It verifies that each printer's ordinary traffic would use connected Wi-Fi and rolls back if another path wins. It reinstates its recorded routes after one minute of successful wired probes. It checks for an established print connection before each route change, preserves foreign routes and records partial changes for recovery. NetworkManager can briefly re-add a route before the next timer tick, and the watcher defers changes during an active print.

Lead source review covered profile ownership, gateway and directly attached routes, actual loss of carrier, a wrong fallback path, the installer and rollback. Nine simulations forbade all real subprocesses and passed independently. Seven neighboring installer and watchdog checks and shell syntax passed. The park's profile, routes, equipment and physical failover require the separate G3 walkthrough on Till 2 after closing. Till 1 follows a clean day.


On `756146cf9a88c1eb732bfbb7b62aff45fa3601a1`, staging API job `job-dcdsama9lscs7380djag` passed all nine tests with real system commands disabled. [Staging fallback simulation](../qa/jira-comments/attachments/SCRUM-1235/staging-wired-printer-fallback.png)

### SCRUM-1261, Company details in the receipt tax block

The branch editor stores the legal name, branch number and tax ID as separate, optional text fields. Leading zeroes survive a save and reopen. An empty field is omitted from the receipt. Migration 0161 adds three nullable columns and seeds no values. New sale, refund, party and end-of-day receipt documents use the branch details. A stored original party deposit slip retains the text of the original on reprint. A box needs a refreshed catalogue and the new package to include those fields on an offline receipt. The tests used invented values and in-memory printers.

Local checks passed for 32 API cases, 27 receipt cases, 47 simulated offline box cases, six Console tests and an editor walkthrough. The migrated embedded database matched the generated schema and the generated API contract passed. The Console typecheck also caught the till deadline helper's missing string default under strict indexed access. The corrected helper preserves the deadline class of supported paths.

The staging API, Console and both tills ran `7b27664d8f1d06a5bfa4c770d6564c5a675ca884`. The Console walkthrough intercepted the branch read and write in the browser and verified exactly three fields on save and reopen. Staging job `job-dcdsdn0u01pc73bi9ut0` verified the actual branch routes and generated receipt using a disposable database. [Admin editor](../qa/jira-comments/attachments/SCRUM-1261/staging-admin-receipt-fields.png) · [Receipt content](../qa/jira-comments/attachments/SCRUM-1261/staging-receipt-company-details.png)

A signed-in live staging read of `/api/branches` also confirmed that the legal name, branch number and tax ID fields were present in the actual API response. The check recorded field presence only. The session signed out with HTTP 200.

### SCRUM-1245, HR Events list and migration verification

The Events page now distinguishes an unreadable list from a successful empty list. Retry repeats the failed read. The app migrator verifies the multiset of SQL hashes in the ledger against the committed journal, including duplicate hashes, and refuses an unreadable ledger. `npm run db:verify-migrations` uses a read-only transaction. No new HR migration was added. Locally all 77 migrations passed on a disposable database, and a missing ledger and equal-count wrong hash were refused. The scoped checks comprised 84 API review cases, 16 HR UI cases, two ledger cases and a browser failure/recovery walkthrough. The app typecheck recorded 404 diagnostics against its ceiling of 409 and added none.

The first HR staging deployment, `dep-dcdscri9lscs7380jkp0`, stopped at pre-deploy. Read-only staging job `job-dcdsge7f3r2c73ee81pg` found all 77 current migrations plus two historical rows. Each row's SQL fingerprint and timestamp matched the historical cake-view or supporting-hosts migration. Current migrations 0077 and 0073 contain their replacements. The revised verifier permits one copy of each exact historical pair. Removing either replacement, changing a timestamp or adding an unknown or duplicate row still fails. The staging ledger was left intact.

HR staging deployed `0522a6531cb6eff7da33dee6570d7b764d640d28` in `dep-dcdsjh3ncjis73dlm5ag`. With a signed-in demo session, the Events page showed Retry after a simulated 503. Retry reached the real staging list with HTTP 200. App and launcher sign-out both returned 200. Staging job `job-dcdsmjugekts73bjd600` verified the ledger in a read-only transaction: all 77 current migrations and exactly two historical rows, 79 in total. The follow-up passed 89 API review cases, 16 Events view checks and three ledger tests. [Events retry](../qa/jira-comments/attachments/SCRUM-1245/staging-events-read-failed.png) · [Read-only ledger check](../qa/jira-comments/attachments/SCRUM-1245/staging-hr-migration-ledger.png)

### SCRUM-1211, A paid late guest still blocks Settle party after a refund

The guest charge label and discard action now share the same balance calculation. A charge covered by Take balance or an oversized deposit reads as already paid and discarding the wristband removes no charge. A pending payment is identified separately. Eight arrival/refund cases, eight discard cases and four shared label cases passed. At this first landing the settlement guard remained in place pending the owner's rule.

On staging revision `5f6d26481d0afceb3a41b39ee1223013b13634c8`, job `job-dcdsiae7bikc73feqj00` passed the shared labels and the API guest-charge checks using a disposable database. It also passed all three existing till feature suites for the cancelled party, adult band and camera choice. [Paid guest label and discard result](../qa/jira-comments/attachments/SCRUM-1211/staging-paid-guest-labels.png)

The owner approved a replacement settlement that keeps the late guest's existing separate payment. The API checks that the late arrival belongs to an originally refunded settlement and that a completed main-tab payment covered the guest. It excludes the already paid guest from replacement pricing, retains the band and rechecks the charge when saving the settlement. The till shows the retained guest and the replacement package amounts separately. A partial or reversed payment, a deposit by itself and payment on a separate additional bill cannot clear a guest for replacement. All 81 API, 52 POS and four shared tests passed locally. The four touched packages passed typechecks, authored files passed lint, and the generated OpenAPI contract matched the integrated API. Main-tab payments lack line-by-line allocation, so the API recognizes a guest's payment when all posted main-tab charges were covered. A later unrelated charge does not undo that proof.

The API and both till services deployed `32533b2468ed402e0bbb3c2d0e50a52505cc458b`. With synthetic records in the deployed till, one late guest's separate ฿300 remained paid. The form showed two package children, one adult, two free pairs of socks and ฿5,000 to pay. An unpaid guest kept Confirm disabled. The browser submitted no settlement or payment. In a separate disposable database, staging job `job-dcdt10jncjis73dmu190` ran the real API refund and replacement sequence with simulated cash. It verified one replacement for competing requests, idempotent retry, one retained guest payment and refusal of partial, reversed and unrelated tenders. [Guest after the refund](../qa/jira-comments/attachments/SCRUM-1211/staging-late-guest-summary.png) · [Till settlement](../qa/jira-comments/attachments/SCRUM-1211/staging-late-guest-settlement.png) · [Staging job](../qa/jira-comments/attachments/SCRUM-1211/staging-paid-guest-resettlement.png)

### Existing till changes verified in stream E

All three source fixes were already on main. The normal staging till at `7b27664d8f1d06a5bfa4c770d6564c5a675ca884` was exercised in a browser with a synthetic session, records and camera.

| Ticket | Result |
| --- | --- |
| SCRUM-1212, A cancelled party still offers Edit party | The cancellation reason remained visible. Both Edit party and Message parent were absent. The unrelated bill read was outside the fixture. Eleven focused cases passed. [Cancelled party](../qa/jira-comments/attachments/SCRUM-1212/staging-cancelled-party.png) |
| SCRUM-1229, Adult wristband gives the wrong reason for locked Add Drop-Off | A synthetic adult band opened the wristband window. Add Drop-Off was disabled and the approved wording asked staff to scan the child's wristband. Seventeen focused cases passed. [Adult wristband](../qa/jira-comments/attachments/SCRUM-1229/staging-adult-wristband.png) |
| SCRUM-1240, Drop-off photo on the staff iPad opens the back camera | From the booked child's screen, the first camera request preferred the rear camera and the native preview rendered a synthetic feed. Three focused cases passed. The physical camera, check-in and upload were outside the walkthrough. [Staff camera](../qa/jira-comments/attachments/SCRUM-1240/staging-staff-camera.png) |

### SCRUM-1246, Staff check copies of kitchen and bar slips

The staff copy carries CHECK COPY at the top, including on voided and updated slips. Offline sales use the configured check printer, producing one staff copy for each routed original. Replaying the same payment produces no further slip. Seventy-nine simulated box checks, 27 template and receipt checks and seven embedded API checks passed, with box and print typechecks and touched-file lint. No park printer was involved.

The final Pi archive is `oto-box-0.1.0-20261211-115c792c0.tgz`, built from clean main revision `115c792c0e302da88c6b9e012bce1d822d99e522`. It is 2,116,079 bytes with SHA-256 `5afea52c4dc5d4e816d5b71b1324bc3257ba9f8d8bf40cc7d62d69dfcd22ac22`. The extracted package matched its release manifest and installer, watcher and systemd source files. With outbound sockets blocked, one bench completed six simulated jobs in two polls and the second completed seven in two polls, including one original and one CHECK COPY verified against separately rendered rasters. This package is the G3 candidate. No park box, network route or physical printer received it.

Staging API job `job-dcdsmhmgekts73bjd0gg` ran the box and slip-template checks at the exact packaged revision. It verified one staff copy for each routed offline original and CHECK COPY above the kitchen, bar and change headings. [Offline staff copy](../qa/jira-comments/attachments/SCRUM-1246/staging-offline-staff-copy.png)

## Staging services at 17:08 Bangkok

| Service | Running revision |
| --- | --- |
| oto-api-staging | `115c792c0e302da88c6b9e012bce1d822d99e522` |
| oto-pos-web-staging and oto-pos-staging | `5f6d26481d0afceb3a41b39ee1223013b13634c8` |
| oto-console-staging | `7b27664d8f1d06a5bfa4c770d6564c5a675ca884` |
| oto-launcher-staging | `eb6d52c6285dfd7649cc2c5cefe4e241691fb513` |
| oto-app-staging | `0522a6531cb6eff7da33dee6570d7b764d640d28` |

The focused reconnect integration check passed all 11 cases after its polling expectation was updated. The earlier box CI failure remains recorded above. At 17:09 the [HR revision's CI](https://github.com/vickyydev/oto-platform/actions/runs/48759413004) was pending.

## Owner decisions and release gates

1. **SCRUM-1253, One screen per till.** The owner approved displacing the demo screen on the designated staging station. The live walkthrough verified takeover, basket handoff and the saved ticket in Held sales. The station was released.
2. **SCRUM-1211, Paid late guest blocks Settle party after refund.** The owner ruled that settlement can proceed while preserving the late guest's existing payment. The guest must never be charged twice. The replacement settlement rule is implemented; see SCRUM-1211 above.

G1 covers a production API or till release after closing. Verify the production API revision before release and maintain the floor `c4c8598a7`. G2 separately covers production database writes, including migrations 0160 and 0161. G3 covers the Pi package after closing, Till 2 first and Till 1 after a clean day. Physical printer, camera and network behavior still need park verification under the applicable gates.

## Final staging handover

The owner's two G4 decisions were implemented and checked on staging. The latest named deployments for `oto-api-staging`, `oto-pos-web-staging` and `oto-pos-staging` run `32533b2468ed402e0bbb3c2d0e50a52505cc458b`. The Console, launcher and HR revisions are listed above. The settlement change introduced no database migration or box changes. The approved-for-staging software has been checked with targeted tests. The [CI run on the final application revision](https://github.com/vickyydev/oto-platform/actions/runs/48763255819) was pending at 17:29 Bangkok. Park tills, production data, boxes and physical printers were outside the staging walkthroughs.

## 11 December follow-up on pick-up options and Radar

The staging API, Radar and both till services ran `761869ae0ee1a418be049bf20f84790f26fd84b9`. Neither feature needs a migration.

**SCRUM-1265, Pick-up code screen: Takeaway and No Serve options.** In a browser-only synthetic order on the deployed mobile till, both options started off. The till required pick-up number 5, showed the Takeaway badge and warned that No Serve suppresses kitchen and bar slips. After visiting payment and returning, both options, the number and the 230-baht price were preserved. The walkthrough ended with Cancel. No sale, payment or print request left the browser. [Mobile checkout](../qa/jira-comments/attachments/SCRUM-1265/staging-mobile-pickup-options.png)

The box archive `oto-box-0.1.0-20261211-761869ae0.tgz` is 2,116,699 bytes, SHA-256 `3c2139ca2052e733521ae7eb9b72ef3c18649b0cede978e1cf378c973cb5e8b9`. The extracted package passed simulated queues with external connections blocked. Physical installation requires G3 after closing, Till 2 first.

**SCRUM-1267, Radar on production: Sales Insights is empty (no payment split, no top products).** The OTO POS summary now groups net payments by method and ranks products by net revenue, with quantities. An item refund removes its units. An amount-only refund reduces revenue without guessing which items came back. Combined respects the operator's permitted parks. Voucher use stays labelled as already included in revenue.

The OTO POS source currently lacks customer types (now in scope under SCRUM-1267), individual orders and guest records, discount detail, category item lists, source variants, daily cash report totals, multi-day hourly grids and staffing counts. Child/adult revenue and average stay are also unavailable. Guest counts and single-day hourly totals have their own data.

CI for the earlier release `32533b246` failed. The combined repair includes returning the disposable till between paid Drop-Off scenarios. All four affected browser cases passed locally with their assertions intact. [Hosted CI for the staged revision](https://github.com/vickyydev/oto-platform/actions/runs/48771455344)

Production and all park devices remain behind the owner's after-closing gates.

The isolated API staging job `job-dcdtpjugekts73bmbpgg` passed on this revision. Disposable orders covered saving, editing and offline replay. The takeaway preview matched the staging renderer byte for byte. A separate set of receipts verified mixed methods, partial refunds, quantities, Combined and a genuinely empty date. [Pick-up checks](../qa/jira-comments/attachments/SCRUM-1265/staging-pickup-options-routing.png) · [Takeaway slip](../qa/jira-comments/attachments/SCRUM-1265/staging-takeaway-slip.png) · [Refund checks](../qa/jira-comments/attachments/SCRUM-1267/staging-sales-insights-net-refunds.png)

For 7–11 December, the single-park and Combined screens matched all four tender amounts and all ten ranked products. The second park had zero orders. On 1 November the Combined view showed “No sales yet for this period”. A browser fixture separately verified the panel message for activity with zero net details. Catalogue labels were masked in the screenshots where needed. [One park](../qa/jira-comments/attachments/SCRUM-1267/staging-sales-insights-one-park.png) · [Combined](../qa/jira-comments/attachments/SCRUM-1267/staging-sales-insights-combined.png) · [Quiet date](../qa/jira-comments/attachments/SCRUM-1267/staging-sales-insights-empty.png)

## 11 December, Guest Overview customer types and Sales Insights

**SCRUM-1267, Radar on production: Sales Insights is empty (no payment split, no top products).** The owner added the missing Guest Overview customer types to this ticket. The API and Radar staging revision is `feb61dbdd5c5fad6914b446ecac0eb5adb8ceace`. Each admission uses its recorded tier, or Eat & Play when the receipt's food-credit record establishes the pass. A missing tier is shown as Unclassified. Each line contributes its own guests, paid/free counts and net admission revenue. The screen distinguishes an empty day from a period without sufficient historical detail. A customer-type filter shows period totals. Hourly and daily counts by tier and precise partial-day comparisons are unavailable. Independent refunds, grant scope, bundled/free admissions and mixed tickets passed the focused API checks. No migration was required.

Sales Insights continues to show payment methods, net product revenue and quantities. Its existing voucher note identifies value already included in revenue. The source still lacks individual order and discount drilldowns, guest records, category product and source-variant detail, daily cash report totals, multi-day hourly grids, staff counts and average stay duration.

The new G3 archive is `oto-box-0.1.0-20261211-feb61dbdd.tgz`, 2,120,053 bytes, SHA-256 `3bac7854076d8a98bc3a32d191e4a670e98b97037eb09f87c6358b6a20ef0b00`. Its extracted runner completed six- and seven-job rehearsals with outbound connections blocked. The original and staff-copy takeaway renderings passed. Installation awaits G3 after closing, starting with Till 2.

For 7–11 December the Floresta screen showed 61 children and 44 adults, including 14 free adults. Recorded admission revenue was ฿37,942.52. Eat & Play accounted for 16%, Expat for 28% and Tourist for 56%. The Combined view matched because Chalong had zero orders for this range. The browser checked each amount and headcount, the graph filter and the four payment methods. The date range contained no Thai admissions. Thai pricing and free accompanying adults were checked separately with disposable records. [Floresta cards](../qa/jira-comments/attachments/SCRUM-1267/staging-customer-types-one-park.png) · [Combined cards](../qa/jira-comments/attachments/SCRUM-1267/staging-customer-types-combined.png) · [Guest totals](../qa/jira-comments/attachments/SCRUM-1267/staging-guest-overview-combined.png)

The isolated staging API check `job-dcdu4ui9lscs7385k2m0` ran the receipt, refund and branch-access checks on the same revision. [Staging check](../qa/jira-comments/attachments/SCRUM-1267/staging-customer-types-admissions.png)

CI for `32533b246` failed. The CI run for the first staging revision `761869ae0` was cancelled while queued. Staging proceeded on the owner's instruction. Production requires a green release commit and the owner's go after closing. [Full CI for the staged revision](https://github.com/vickyydev/oto-platform/actions/runs/48775279229)
