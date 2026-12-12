# 12 December release

## Drop-off release decision

The release source is `80f28b23a6ad71af150b845055548580683519ef` on `lane/dropoff-first-20261212`. It contains the drop-off and care form, staff Customer screen, guest contact and photo handling, light and dark themes, translations and optional LINE ID. It branches from the recorded production till source. The wider evening fixes are preserved separately. The nanny-time extension remains paused.

| Staging service | Exact deploy |
| --- | --- |
| API | `dep-dcelstgn74is738rhupg` |
| POS | `dep-dcelvnt9fdbs73fiatkg` |
| POS-web | `dep-dcelvo7f3r2c73d576k0` |

Only three automated test files changed after the drop-off runtime was verified at `847d234bc`. On that revision, GitHub passed all 12 till smoke journeys and the four online-paid drop-off cases. Two subsequent food-and-drink handover tests stopped before reaching payment because the pickup dialog labels used different capitalisation. The final test revision uses the actual labels. All five payment handover checks passed on the dedicated local simulator, including both previously failing cases and verification of one sale or receipt. The partly-paid food order also passed. Four local smoke cases that timed out in the first run subsequently passed on the same release assets. [Earlier hosted run](https://github.com/vickyydev/oto-platform/actions/runs/48984555142) | [Final exact-source workflow](https://github.com/vickyydev/oto-platform/actions/runs/48987453124)

The correction for slow guest typing kept retries and acknowledgement identity intact. In a repeatable browser case with the counter acknowledgement arriving just after a poll, three measurements improved from 1,349 to 1,361 ms to 163 to 169 ms. The 99 focused checks, POS typechecks and affected-file lint passed. On the 600 px Russian form, Language cleared the decorative wordmark by 166 px and both controls cleared the outage warning by 64 px. During an outage the background of the warning covers the top 7 px of the decorative wordmark. The controls and warning stay readable. [Dark form](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-847d234-staging-dark.png) | [Simulated outage on staged assets](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-847d234-staging-outage.png)

### Final staging decision at 22:01 Bangkok

All three services reported the source above as live. API health and readiness returned HTTP 200. The sign-in page loaded in both till browsers and both sites served identical JavaScript and CSS. The shared staging services now run this isolated release. GitHub main remains at `8086b0e6dc69b0e2e22e717415850dd58e249c3f`. Deploying main would select a different set of changes.

| Staging walkthrough | Result |
| --- | --- |
| First visit | Guest and counter edits appeared on both sides. After the guest agreed to all four items, the screen said "Thank you. The team will complete the staff checks." When staff took the synthetic photo, the form closed automatically and the API recorded exactly one registration. [Guest form](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-80f28b2-guest.png), [waiting for staff](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-80f28b2-photo-wait.png), [staff view](../../../qa/jira-comments/attachments/SCRUM-1293/20261212-80f28b2-staff.png) |
| Returning family | The guest could review a saved dietary note and change it. The change reached the counter and survived reopening. The optional LINE ID also passed save and reopen. [Returning guest review](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-80f28b2-returning.png) |
| Old till on the new API | The archived production staff and guest applications at `09576cd73` signed in, paired, obtained a real staging price quote and reopened the old form with the saved contact. [Old guest screen](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-80f28b2-old-till.png) |
| Speed of guest edits on the counter | 336, 179 and 243 ms with the event stream. With that stream disabled, the fallback took 439, 452 and 627 ms. All six met the one-second target. |

The staged browsers used a fictitious station and a simulated camera. Physical counter-box and camera behaviour remains unverified. The test registrations were cancelled, temporary families and stations archived, and guest credentials revoked. No payment or print was triggered on staging. The dark and outage pictures above came from the previous source revision with matching shipped assets.

The three order-line browser cases passed individually, covering card recovery, QR payment and fractional cash pricing. An earlier combined local payment run encountered overlapping station fixtures before payment. Dedicated runs on fresh test data passed. As of 22:01 the exact-source GitHub run was pending. Staging is ready. Hold production for a green result, Close Day on both tills and the owner's separate release approval.

Allow 15 to 25 minutes after approval for the API, both till sites and browser verification. Recheck the recorded production deploy IDs at the authorised preflight. Roll back POS to `dep-dcdvmm8u01pc73bs6t60` and POS-web to `dep-dcdvmmd6e07s73ahhsa0`, then API to `dep-dcdvjvek1f9s73a2ming`. Their recorded source is `09576cd73a242b110eb2cf5b1c3331b9f0e7ea41`. Migrations 0164 and 0165 add nullable columns that stay in place on rollback. No Pi, printer or box update is required. Production was untouched.

## Earlier drop-off candidate

The release candidate is based on the recorded production till revision `09576cd73`. It carries the three-step guest form, light and dark themes, the staff window, guest photo and contact corrections, translated confirmations and optional LINE ID. The proposed services are API, POS and POS-web. The split excludes the HR app, vouchers, refunds, History additions, paid receipt timer, printer and box package.

The existing migrations 0164 and 0165 add nullable columns for the confirmation translations and the guardian LINE ID. Their SQL and journal match the versions already applied on staging. Under a rollback, the extra columns stay in place. The previous till opened paid children, prevented a second charge and checked in a paid child without payment against the isolated API in three local browser journeys.

On `2e0f4f2e6`, all 621 checks in the 43 affected till suites passed together without skips. The separate built browser smoke passed all 12, including the staff photo handoff, automatic completion, two consecutive requests for staff help, lost replies and receipt checks. The scoped API passed 95 registration-related checks and 61 route checks. All 35 shared supervision checks passed.

The release is pinned on GitHub at `d0307c598ca50d5340960e9e836a4e2cbb139150` on `lane/dropoff-first-20261212`. The wider evening work remains on its own branch. Main was `8086b0e6d` at readback. The three earlier daytime fixes were reconciled on main at `e2d1d5223` as recorded in section 0e.

The Linux run for the earlier revision exposed a real overlap between the Russian reconnect notice and the language control at 600 px. The correction preserved the positions of both controls across 30 combinations of width, language and theme. The local phone suite passed 22/22, split view 87/87 and neighbouring form geometry 63/63. The Saturday pricing fixture now uses its recorded weekday when comparing screenshots. The test harness waits for the initial screen and the payment panel to finish rendering before measuring them.

### Final staging walkthrough, 12 December at 21:01 Bangkok

| Service | Live source | Render deploy |
| --- | --- | --- |
| API | `d0307c598ca50d5340960e9e836a4e2cbb139150` | `dep-dcel0kegekts73c7sn60` |
| POS | same | `dep-dcel3qifngtc73df8q2g` |
| POS-web | same | `dep-dcel3qon74is738pfe7g` |

The API deployed first. Health and readiness returned HTTP 200 before either till deploy started. Both till URLs loaded staff sign-in in Chromium and served identical JavaScript with SHA-256 `24743d4aab0d9150166a758e4f144f3fbb5cd89771bd22b942443b7fc76ae556`. The release is available for owner review on shared staging. The previously staged wider build is preserved at `1d454c426f2450b01e4836730f7b5f702c6a52a0`.

| Walkthrough | What was observed |
| --- | --- |
| First-time family and counter | The staff mirror received the guest?s child, age and guardian details. Reception corrected the guardian in Customer screen, closed it and the guest saw the correction. [Guest](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-dropoff-first-staging-guest.png) ? [Staff](../../../qa/jira-comments/attachments/SCRUM-1293/20261212-dropoff-first-staging-staff.png) |
| First-time child missing a photo | The guest ticked all four agreements and saw ?Thank you. The team will complete the staff checks.? After reception captured a synthetic photo, the guest form closed on its own. The staging API recorded exactly one registration. [Waiting screen](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-dropoff-first-staging-photo-wait.png) |
| Returning family | The guest reviewed their saved care note, changed it and saw the new wording in the review. The same edit appeared at the counter. A separate staging API save and reopen preserved the optional LINE ID. [Returning family](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-dropoff-first-staging-returning.png) |
| Older till during rollout or rollback | Archived staff and guest assets from `09576cd73` signed in, paired, obtained a live price quote and opened the old form with the saved family contact against the final shared staging API. Three local old-till payment checks also passed. [Old guest screen on the new API](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-dropoff-first-staging-old-till.png) |
| Theme and connection loss | On both deployed till sites the guest switched from light to dark with the simulated counter. At 600 px the Russian reconnect message had 64 px clearance and the language menu opened during the outage. The message cleared on recovery. The Russian language button overlaps the end of the decorative English wordmark by 21 px on this size when connected. [Dark form](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-dropoff-first-staging-dark.png) ? [Russian reconnect notice](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-dropoff-first-staging-russian.png) |

The first-time, returning-family and old-till journeys each used two browsers and the real shared staging API. Each test station had an unclaimed logical box and no devices. The theme and outage pictures used the deployed page with simulated display transport. Each new registration was cancelled and checked, the synthetic families and stations were archived, and the display credentials were revoked. No sale or print was requested. A physical counter box and camera were outside the walkthrough.

The paired-staging measurements for three typed guardian names were 996 ms, 538 ms and 979 ms from the last keystroke to the full name at the counter. A separate local release-browser run forced the fallback transport and exceeded its one-second target, showing only part of the name at that instant. The real staging walkthrough verified delivery. The release decision is held while the fallback timing is checked. [Exact GitHub checks](https://github.com/vickyydev/oto-platform/actions/runs/48981481567)

The staging rollout took about 11 minutes. Allow 15?25 minutes for a production rollout and browser verification after Close Day on both tills and the owner?s separate approval. At the authorised preflight, reconcile the three currently live deploy IDs with the recorded rollback targets in this report. Deploy API first, verify health and readiness, then deploy POS and POS-web. This split requires no Pi or printer update.

## Evening till repair verification

Production is on hold. At the last Render readback, the staging API and both till sites served `1d454c426f2450b01e4836730f7b5f702c6a52a0`. Reception checked the designated test till during the evening walkthrough. Another session held it. Reception signed out without taking the station.

| Check | Result |
| --- | --- |
| Till regressions | Every one of the 43 test files that previously failed was run together on the integrated repairs. All 620 checks passed, with zero skips. |
| Refunds and check-in | All 30 API refund and credit checks passed. The 20 supervision and pay-later API checks and 30 drop-off addition and pay-later till checks passed. |
| Payment journeys | All 12 built Chromium journeys passed together against a disposable database, including online-paid drop-off and nanny check-in, refusal of a second charge on a cash-paid child, and food and shop payment recovery. An exact family-name match in the browser test prevents two similarly named synthetic families sharing a result. |
| Contracts and build | Generated API types matched the server. All ten route contract checks passed. The POS app, server and test typechecks passed and the deployable till bundle built. |
| Theme and submission | The guest form follows the till theme. The earlier simulated counter-box walk showed one completion after staff recorded the first-time child's photo. A separate local regression verified Retry after reception misses the final acknowledgement. [Light](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-local-care-light.png) and [dark](../../../qa/jira-comments/attachments/SCRUM-1292/20261212-local-care-dark.png) pictures show a synthetic family on the care step. |
| Old till compatibility | The archived till screens from `09576cd73` ran against the repaired API with a fresh local database. All three browser checks passed. Staff saw the cash-paid child in the picker, a second sale was refused before payment, and the board could check the child in without payment. |
| Shared staging walkthrough | The repaired build still needs the paired guest and counter edit, returning-family sale, and paid-order child addition through extra-time settlement. |

The prior hosted build failed the POS test job and the typecheck job. Two test diagnostics passed a nullable button label to the assertion library. The corrected diagnostics keep the touch-target checks. The staged source and the repaired source have identical API runtime, migration and box files. Relative to main, the redesigned form carries forward staging's migration 0165, which adds the optional guardian LINE ID. The four approved form languages are English, Thai, Chinese and Russian. Selecting French shows English for the new form text.


### Whole-release alignment

The fetched GitHub main tip was `8086b0e6d`. The original production till source `09576cd73` and the morning guest changes are ancestors of both main and the combined candidate. The new drop-off screens, staff window and adult ticket addition reached shared staging before the later repairs. The staging build and the combined repairs are ahead of main.

- The production HR branch named in section 5 (`5ac0def61`) is absent from the history of both main and this candidate. The prescribed two-way HR comparison and staging OTO App walkthrough remain outstanding. A platform-wide rollout risks replacing HR changes.
- The pending payment slip, two paid receipt originals, and automatic return to New sale are on the separate receipt integration branch (`17a9aaf78`). Its handover requires updated box software for the full offline behaviour. It is outside the drop-off-first release.
- The voucher tickets SCRUM-1286, SCRUM-1287 and SCRUM-1288 showed To Do on Jira. SCRUM-1295, extending paid nanny time, remains paused by the owner.
- Relative to the production baseline, the wider till branch includes box changes for nanny wristbands. A drop-off-first branch based on the production till revision is being verified separately. Its only proposed services are API, POS and POS-web. Its two existing additive migrations are confirmation translations and the optional guardian LINE ID.

## Section 0e handoff to Agent C

**12 December 2026, section 0e. Daytime release held.** The applicable parts of `e640b70c3`, `b9e447f91` and `ca3c23271` landed on main at `e2d1d52231b920df6dd14bf99e9a02dec213f542`. The till gives its guest screen back before the next till page takes it. Agent C owns SCRUM-1292 and SCRUM-1293 and received the protected-file handoff on SCRUM-1292. The two local browser journeys and 161 API tests passed. Sixteen display reconnect tests and three saved-photo contract tests still fail on main. No deployment.

| Daytime commit | On main | In Agent C's scope |
| --- | --- | --- |
| `e640b70c3` | API checks for settlement identifiers, authenticated writes, band credit and free socks. The contract checker recognises the guest-display transport. Weekend pricing fixtures and independent guest-display expectations were corrected. | The customer page must show the reconnecting and paused messages. The saved-photo calls need generated API types and readable station paths. Tests tied to the rejected form were left on the original branch. |
| `b9e447f91` | The sign-out and cart-edit browser checks verify the current Welcome screen and station binding. Manager setup preserves the cashier's station. | The paid F&B pickup code and Shop payment breakdown still need the customer page's receipt selection fix. The automatic form-submission checks belong to the superseded layout. |
| `ca3c23271` | Browser-side station handoff and both regression checks, including leaving a page while its claim is in flight. | The returning-child photo test and its dedicated fixture hook stay with the form work. |

The scoped POS run passed 157 of 173. All 16 failures concern the protected page's reconnecting or paused state. The contract suite passed seven of ten. It still flags the dynamic staff photo path, its missing route match and hand-typed photo responses. Lint and the POS typecheck passed. [Source landing](https://github.com/vickyydev/oto-platform/commit/e2d1d52231b920df6dd14bf99e9a02dec213f542) · [Agent C handoff](https://oto-suite-dev.atlassian.net/browse/SCRUM-1292)

## Daytime CI corrections after the staging walkthrough

Shared staging API, POS and POS-web still serve `e0a56f3fb88c24dd02c9c1b88aa1407956c279ce`. The original eight fixes and Agent B's two guest-form fixes are in that build. The staging ticket results, pictures, old till compatibility check and rollback identifiers are in the walkthrough below. Hold production.

| Version tested | Result |
| --- | --- |
| Named staging build `e0a56f3fb` | The final hosted result had 63 failing POS tests, three failing route-contract tests and six failing API tests. The missing guest connection warning reproduced on staging. [Each failure and its reason](DAYTIME_TEST_FAILURES.md) |
| First correction `e640b70c3` | The disconnected guest again saw the connection warning. Hosted API, POS unit and OTO App jobs passed. Eleven of twelve browser smoke cases failed. Investigation exposed a real regression in the paid guest receipt, outdated form expectations and failures following a busy test station. [Hosted run](https://github.com/vickyydev/oto-platform/actions/runs/48932647610) |
| Receipt correction `b9e447f91` | A local simulated cash payment showed the food pickup code and the Shop payment breakdown. Two complete local browser runs each passed eleven of twelve. The guest could be left on the wrong screen when staff switched from Tickets to F&B. The hosted POS job also timed out waiting for the returning child's photo in one test. Both photo choices passed on an isolated rerun. [Hosted run](https://github.com/vickyydev/oto-platform/actions/runs/48941323699) |
| Latest correction `ca3c23271f57af0c492c7b60eeb883617da28d98` | The next till page now waits for the outgoing page to give back the guest screen, including a claim still in flight. The photo test prepares both responses before opening the form and waits for the image to load. Two new regression tests cover the page switch. Both photo choices, the payment layout, contact, confirmation, staff-photo and connection checks passed in 163 focused local tests. POS typecheck and lint passed. [Exact-version hosted run](https://github.com/vickyydev/oto-platform/actions/runs/48942380564) |

All 12 compiled-browser journeys passed together in 4.8 minutes at 13:38 Bangkok. They covered food pickup, the Shop receipt, returning the display to reception, disconnect and reconnect, and a lost form-save reply with one audit entry. The harness removed its disposable database. The shared staging walkthrough still uses the owner's named build. A staging walkthrough of the corrected version and a passing hosted run are needed before recommending production. The changes are in the till browser and tests. There is no Pi, printer or database update in the correction.

## Daytime walkthrough at 11:59 Bangkok

The three staging services ran `e0a56f3fb88c24dd02c9c1b88aa1407956c279ce`. API deploy `dep-dcecsf49v7es73al2u40` returned HTTP 200 on health and readiness. POS used `dep-dcecv1s9v7es73ald1l0` and POS-web used `dep-dcecv259el5s73aajt20`.

### Final display interruption and CI evidence

The named build remained on all three shared staging services. After 17.5 seconds offline, the isolated staging browser still showed Welcome. A browser loading the compiled correction `e640b70c38c404332269fdaa3332385ff933b250` against the same staging API showed "Connection paused, your order is safe" and recovered after reconnecting. Production remains on its prior release. [Named build during disconnect](../../../qa/jira-comments/attachments/SCRUM-1285/20261212-daytime-staging-offline.png), [corrected display](../../../qa/jira-comments/attachments/SCRUM-1285/20261212-daytime-corrected-offline.png)

Hosted checks on the named release reported 63 till failures and three contract failures. The OTO App job passed. Six API failures reproduced locally, and their corrected checks passed. The three hosted API shards had not finished at report time. [Every observed failed test and its reason](DAYTIME_TEST_FAILURES.md)

| Ticket | Result on the named build | Evidence |
| --- | --- | --- |
| SCRUM-1262 | Passed. The extra-time note explains when time starts for both payment choices. | [Cash receipt's Add time note](../../../qa/jira-comments/attachments/SCRUM-1262/20261212-daytime-add-time.png) |
| SCRUM-1271 | Passed. Tapping the words toggled the checkbox on both screens. | [Reception](../../../qa/jira-comments/attachments/SCRUM-1271/20261212-daytime-staff-checkbox.png), [guest](../../../qa/jira-comments/attachments/SCRUM-1271/20261212-daytime-guest-checkbox.png) |
| SCRUM-1272 | Passed. After the photo choice was acknowledged, the last tap advanced in 1 ms. Two further guest runs advanced in 4 and 5 ms. | [Guest confirmation](../../../qa/jira-comments/attachments/SCRUM-1272/20261212-daytime-auto-completion.png) |
| SCRUM-1273 | Passed. Returning guests kept or replaced their photo. Reception could override the guest choice. | [Guest choice](../../../qa/jira-comments/attachments/SCRUM-1273/20261212-daytime-same-photo.png), [staff override](../../../qa/jira-comments/attachments/SCRUM-1273/20261212-daytime-staff-photo-choice.png) |
| SCRUM-1274 | Passed. History showed F&B tabs beside Waiting for pickup at 390 and 1024 pixels. | [Phone](../../../qa/jira-comments/attachments/SCRUM-1274/20261212-daytime-phone-history.png), [tablet](../../../qa/jira-comments/attachments/SCRUM-1274/20261212-daytime-tablet-history.png) |
| SCRUM-1279 | Not provable on staging under the park's print restrictions. Reaching the payment screen requires F&B Charge. Isolated WebKit measured the credit row above Cash, Card and PromptPay at 390, 768 and 1024 pixels. | [Isolated tablet payment screen](../../../qa/jira-comments/attachments/SCRUM-1279/20261212-daytime-local-payment-layout.png) |
| SCRUM-1280 | Passed. A unique contact correction persisted. A number belonging to another synthetic member applied to this visit only. The older till submitted its original form against the new API. | [Guest edit](../../../qa/jira-comments/attachments/SCRUM-1280/20261212-daytime-guest-edit.png), [visit-only notice](../../../qa/jira-comments/attachments/SCRUM-1280/20261212-daytime-visit-only.png), [older till](../../../qa/jira-comments/attachments/SCRUM-1280/20261212-daytime-old-till.png) |
| SCRUM-1283 | Passed. Confirm scrolled to the next unanswered required field and highlighted it. | [Next required answer](../../../qa/jira-comments/attachments/SCRUM-1283/20261212-daytime-required-field.png) |
| SCRUM-1284 | Partially proved on staging. The numeric input accepted 15 and showed the baht sign. The isolated WebKit window also stayed above a simulated keyboard. A physical iPad keyboard remains unverified. | [Staging input](../../../qa/jira-comments/attachments/SCRUM-1284/20261212-daytime-staging-typed-baht.png), [isolated tablet](../../../qa/jira-comments/attachments/SCRUM-1284/20261212-daytime-local-discount.png) |
| SCRUM-1285 | Failed during disconnection. The named build can show Welcome while the screen has lost its order feed. The normal flow passed on staging, including language selection and a 5,002 ms thank-you after an actual cash ticket sale before English Welcome. | [Languages](../../../qa/jira-comments/attachments/SCRUM-1285/20261212-daytime-language.png), [thank-you](../../../qa/jira-comments/attachments/SCRUM-1285/20261212-daytime-paid-thanks.png), [waiting](../../../qa/jira-comments/attachments/SCRUM-1285/20261212-daytime-waiting.png) |

For a first-time child at a box-connected counter, staff take the photo. With all guest answers complete, the guest sees “The team is checking the photo — there is nothing more for you to do.” An isolated browser stayed on that message until it received simulated staff photo confirmation, then finished automatically. The walkthrough used a browser fixture. It issued no device command. [Waiting message](../../../qa/jira-comments/attachments/SCRUM-1273/20261212-daytime-local-first-visit-wait.png)

The guest-edit walkthrough created and retired its own fixtures. Readback confirmed three archived test profiles, five cancelled registrations, three voided unpaid test sales and four retired browser displays. The separate paid staging ticket remains available in History for reconciliation. No food or shop charge, kitchen order, reprint or test print was sent.

### Automated checks and correction

The named release passed 69 focused tests, five isolated browser walkthroughs and both package typechecks. Its hosted till job failed. Nine checks depended on weekend pricing. Other affected tests expected the previous guest contact, photo, checkbox, language, form completion and welcome behaviour. Outage checks identified a real guest display defect. The contract job failed because the saved-photo calls were missing from the checked route list. Targeted API tests also needed to cover the band-credit and free-socks correction routes, settlement identifier and authenticated guest photo calls. [Named build CI](https://github.com/vickyydev/oto-platform/actions/runs/48931224750)

Correction `e640b70c38c404332269fdaa3332385ff933b250` restores the connection warning. Locally the affected till, API and contract checks passed after correcting the weekend fixtures and expectations. Both package typechecks and lint on all 28 changed TypeScript files passed. Its hosted run is queued. [CI for the correction](https://github.com/vickyydev/oto-platform/actions/runs/48932647610)

### Production and rollback

Production remains at `09576cd73a242b110eb2cf5b1c3331b9f0e7ea41`. The approved rollback order is POS `dep-dcdvmm8u01pc73bs6t60` and POS-web `dep-dcdvmmd6e07s73ahhsa0`, then API `dep-dcdvjvek1f9s73a2ming`. A production release requires a separate named go. The ten-ticket change requires no migration, Pi update, restart or printer update.

**12 December 2026, 11:50 Bangkok. Section 0c names `e0a56f3fb88c24dd02c9c1b88aa1407956c279ce` for the ten-ticket release.** All three staging services run that revision. Agent A cancelled the separate CI-correction API build before it went live. Its changes remain on the release branch at `e640b70c3` for review. Use the exact SHA named here for the section 0c report. The older `09576cd73` till and display submitted a registration against the staged daytime API.

The Render deployment record confirms that all three production services currently serve `09576cd73a242b110eb2cf5b1c3331b9f0e7ea41`. The rollback targets are POS `dep-dcdvmm8u01pc73bs6t60` and POS web `dep-dcdvmmd6e07s73ahhsa0`, followed by API `dep-dcdvjvek1f9s73a2ming`. These IDs came from Render control-plane metadata. No production deployment, park device command or production database query occurred.

**12 December 2026, 11:47 Bangkok. The ten daytime tickets have an isolated staging release.** The owner asked to keep these changes on staging, address CI and prepare production. All three staging services reached `e0a56f3fb`. API deploy `dep-dcecsf49v7es73al2u40` returned 200 on health and readiness, followed by POS `dep-dcecv1s9v7es73ald1l0` and POS web `dep-dcecv259el5s73aajt20`. These ten tickets require API, POS and POS web. There is no migration or Pi update.

Candidate `e640b70c38c404332269fdaa3332385ff933b250` restores the connection warning during an outage and keeps the English welcome while idle. The corrected release branch includes focused CI updates for guest and staff form behavior and checks the saved-photo calls against the generated API contract. The unchanged API and till types passed. The earlier candidate passed 69 focused checks, five isolated browser walkthroughs and the WebKit payment and discount checks at 390, 768 and 1024 pixels. Staging History and the Add time note passed. On web staging the returning guest saved the contact correction and completed the form in 5 ms. The native iPad keyboard remains an owner check. Final staging walkthrough, hosted CI and production approval remain open. [Candidate CI](https://github.com/vickyydev/oto-platform/actions/runs/48932647610)

**12 December 2026, 11:19 Bangkok. Six of eight morning fixes passed their staging walkthroughs.** Both staging tills serve `b67f19dbdb5a5010ae32df3bb2d081adbe519f55`. The staging API serves `d493d34379acaeddc81d2916e73e67180dcc698a` on Render deploy `dep-dcecc359fdbs73ekicv0`. Both API health checks returned 200. These revisions include evening work. Agent A made no morning production deployment.

SCRUM-1262, 1271, 1272, 1274, 1283 and 1285 passed on staging. Tapping the agreement wording worked on both staff and guest screens. The language choices retained the English heading. A cash ticket sale showed the English thank-you for 5.006 seconds and then the English waiting screen. SCRUM-1279 has focused phone and tablet layout coverage. The staging payment screen requires F&B Charge, which the park prohibited. SCRUM-1284 accepted typed digits in the staging discount field. The owner checks the native park iPad keyboard and window placement after release.

Agent B staged SCRUM-1273 and 1280 at `127f5a3a7` and checked the older till against its API. That revision predates the corrected phone History layout and SCRUM-1285. Today's later staging source also contains refunds, nanny care and migration 0164. The ten morning and guest-form fixes alone require API, POS and POS web, with no migration or Pi update. Their combined daytime production release has no verified, isolated staging revision.

Section 6 staging proof now includes the corrected SCRUM-1276 receipt and stock movements: one pair of grip socks sold, refunded once for THB 80 including THB 5.23 VAT, and restored to the same stock item. SCRUM-1275 grouped the family's receipts and opened the correct order. SCRUM-1281 opened Add time from the test band's code on phone History and at the reception till. SCRUM-1278 rejected age 18 and opened the nanny form for age 12. The no-child case has focused local coverage. SCRUM-1277 preserved the three custom translations through a staging configuration save and reopen; the temporary item was removed and earlier wording verified. The central Admin editing screen still needs proof. SCRUM-1282 had no on-shift ZZ TEST nanny for a staging assignment. Its band was verified through the template renderer. No actual reprint was requested.

Agent B recorded the guest photo and guest contact staging results on its two tickets. The 18:00 cut, ten-service staging alignment and final release scope are pending. [Staging evidence and deployment record](../../STATUS.md)

## Schema, boxes and data

- The till lane adds migration `0164_confirmation_translations.sql`. It adds one nullable JSON column to `pos.confirmation_item`, with no index or backfill. Old confirmation wording stays usable.
- SCRUM-1282 requires the matching box package at G3 if included. The rendered template shows a long nickname clipped inside the band window. No box was installed and no physical reprint was requested. [Template proof](../../../qa/jira-comments/attachments/SCRUM-1282/2026-12-12-nanny-band-template.png)
- The till lane requires no production data update. Agent B records the HR migration-ledger conditions and voucher mapping before the cut. Voucher data work is assigned to G4.
- Production rollback deploy IDs remain unverified pending G0 after Close Day on both tills and a release-specific owner go. Agent A has made no daytime production lookup for this record. The morning till rollback source was `09576cd73`.

## Cut and final walk

Record the full main commit, its CI outcome, the ten staging service revisions, the included and held tickets, and the ticket walkthrough results here at the cut. Record production deploy IDs and the exact approvals in the gate record when the owner opens those gates. [Release order](../../../handover/CODEX_RELEASE_PLAN_2026-12-12.md)
