# The BEO redesign's production release (SCRUM-1086, gate G3)

3 December 2026: a read-only survey. 4 December 2026: the pre-flight (read only on production:
Render's service, deploy, setting-name and database-instance information; the release rehearsed
on a local database with invented rows) and the release sheet for the night of 4 December. Nothing
on production was changed by either.

## Settled

- **The cut** is main at `846c027e93abd032aa82b6c708b7f413f1a5b9d0` for both the HR app and the
  platform. The launcher is not released (it stays at `56dcca9bb`). Everything production runs today
  is inside the cut; commits landed on main after it are not part of this release.
- **"BEO record" goes on at both parks** straight after the release (the owner, 3 Dec: "roll out for
  both branches"). **"The POS takes deposits here" stays off** at both: deposits stay typed by a
  manager (the owner: "Keep typing for now"; SCRUM-1137).
- **Story K:** its dry run at the release and its counts to the owner; the move itself only on his
  word (K_RUNBOOK section 4).

## What production runs today

Re-read on 4 December 2026 through Render's API: unchanged since the survey.

| Service | Commit and branch | Live since (Bangkok) | Against main |
|---|---|---|---|
| `oto-app-production` (HR app) | `5a19e0803`, `release/manager-hr-access-20261202` | 2 Dec 13:17 | main `6cd1569d7` (26 Nov) plus 15 picked commits: signed documents (SCRUM-1057, SCRUM-1090), the password and directory fix, and **the manager HR access limit (SCRUM-1115), which is live** |
| `oto-api-production` (platform) | `5b9bf5b9a`, `lane/admin-recovery-production-20261125` | 25 Nov 13:25 | main `669e1c00f` (22 Nov) plus the administrator recovery fix |
| `oto-launcher-production` | `56dcca9bb`, `production/launcher-manager-password-20261201` | 1 Dec 17:00 | main `669e1c00f` plus the temporary password page |
| `oto-db-production` | Postgres 16, plan `1c-2g`, 15 GB | | allow list empty |

Auto-deploy is off on all three. The HR app's release step runs `npm run db:migrate`, and the
platform's runs `pnpm db:migrate && pnpm db:platform-sync`. Production has no till, no Inbox and no
box. Its platform has no `PGW_ENV` (the code's default is the sandbox) and still uses the go-live
placeholder merchant details, so no payment link can be paid for real.

**Nothing is lost by the cut (4 Dec).** Each of the 15 picked HR app commits has its counterpart on
main (12 by patch, the other three by a three-way comparison of every file they touch:
`751bb0410`, `4842e0497`, `e072c2155`); the platform's picked commit is `57ea81a91` on main; the
live launcher's page is on main as `751bb0410` and `be4c8be9a` (a typing change only). No pull
request is open.

## What the release carries

The survey of 3 December (at `723038ce7`) stands for what it lists:

**HR app.** 191 commits past production's base: 158 BEO, 13 already live, 20 other.
- The offboarding confirmation (SCRUM-1091, 6 commits). Its branch
  `production/oto-app-offboarding-confirm` was prepared on 1 Dec and never deployed.
- Payroll: the approved incentive clause decisions (SCRUM-1075) and the booth voucher bonus
  (SCRUM-1076). Both show in Payroll. Payroll is not set up on production's data, and the bonus
  counts till receipts that production does not have.
- Face clock-in (SCRUM-1056, 4 commits). The code switches itself on only on the service named
  `oto-app-staging`, so it stays off on production.
- Repairs to main's checks (SCRUM-1082, SCRUM-1113): tests, and one fix that reads Bangkok's date
  when a last working day moves.

**Platform.** 164 commits past production's base: 95 BEO, about 11 already live in another form,
and about 58 other: the band design (SCRUM-1109), the display camera (SCRUM-1088), the gate
(SCRUM-68, 1077, 1078), the POS drop-off (SCRUM-1069), Inbox bells and access (SCRUM-1087, 1089),
payment routing (SCRUM-709, 1082), payroll (SCRUM-1073, 1075, 1076), retired shifts (SCRUM-1068)
and the party fixes of 23 Nov. Each acts only through a till, a box, the Inbox or a live gateway.
The party slip composer is 7 (SCRUM-1132).

**What changes in every park at release** (PART_ROUTES 21.7 and 24.2):
- the Day-of view, Party Details, the side sheet's preview, the calendar preview and the Staff BEO
  read the one programme list: Party ends is a row, food and drinks at the same minute are one row,
  rows are hidden instead of deleted, and the Day-of header has no Activities line;
- every send to a family asks first, and important details are lightly coloured;
- AI Fill puts times and outside shows in their fields;
- the adults' menu is no longer copied from the kids' menu; a dish on both lists is two lines, each
  with its own count, both charged (SCRUM-1132);
- the new Kitchen sheet;
- the deposit, Total Value and payment method are typed by a manager in the BEO and on the Events
  page, as before story H part 2 (the setting "The POS takes deposits here" is off);
- the Events page's cards and totals show the platform's figures, marked "app estimate" where the
  platform gives none.

## The pre-flight of 4 December

**1. The cut and CI.** Hosted CI for `846c027e9` (run 47197668583): all six jobs passed (pos-tests,
oto-app, api-tests 1 to 3, ci). Staging ran the cut: the HR app at `846c027e9` (live 3 Dec 20:39
UTC), the platform at `ceafa46b6`, whose runtime code equals the cut's (between them only
`ci.yml` and three `apps/api` test files differ). Since 04:15 Bangkok on 4 Dec staging runs a later
main (`3836b159b`, the till rehearsal repairs and SCRUM-1160); that adds no migration, and none of it
is in this release.

**2. Beyond the 3 December survey** (`723038ce7..846c027e9`).
- BEO: the time picker (SCRUM-1136); deposits typed where the POS takes none (SCRUM-1137); the
  papers' fixes: a set's always-included dishes, a changed set menu, reminders (SCRUM-1138); the
  typed deposit's words with no quote and the Events month totals' words (SCRUM-1167); AI Fill's
  short names (SCRUM-1131); the same dish on both lists (SCRUM-1132, app migration 0068); the POS
  party page (SCRUM-1139, the till only: not on production).
- Other work, read from the code:
  - **HR screens staff use:** a manager opens their own payslips again (SCRUM-1128); a manager
    sees the Branches page's guest check-in QR and kiosk code for their own branches (SCRUM-1133);
    a workshop booking with a deposit typed needs its payment method, on the page and on the server
    (the workshop roster, SCRUM-1120, app migration 0067).
  - **The live launcher's "Set up account" and "Forgot password":** the platform now says why no
    code goes out (no account, switched off, already set up, phone not confirmed) instead of
    "a code will arrive" (SCRUM-1061, the owner's ruling of 21 Nov). The live launcher shows the
    platform's words; nothing else of sign-in changed.
  - **Counter closing, pickups, drawer counts and shop payment recovery** (SCRUM-513, 1134, 1135,
    platform migrations 0145 and 0146): till, box and Console only.
  - **Scheduled work:** the platform's housekeeping job also deletes customer displays' photo
    copies, and the Inbox job also sends Inbox bells; production has neither. The HR app has no new
    timer. Neither service has a new start-up requirement.

**3. Migrations production has not applied** (both migrators run all pending migrations in one
transaction; every journal date is later than production's last, so none is skipped).

| HR app (60 to 67) | Ticket | What it does | Older builds |
|---|---|---|---|
| 0062 | SCRUM-1076 | booth bonus: 3 tables, 1 view | adds |
| 0063 | SCRUM-1056 | face clock: 3 tables | adds |
| 0064 | SCRUM-1093 | BEO: 1 table, 3 columns with defaults, a steps stamp on every party | adds |
| 0065 | SCRUM-1097 | the POS's party view: a new last column `programme`; `adults_mode` in every party's kitchen plan | replaces a view, adds |
| 0066 | SCRUM-1101 | the steps stamp on parties made since 0064 | data stamped |
| 0067 | SCRUM-1120 | workshop roster: functions; **triggers on `studio_event_bookings` and `event_attendee_checkins`**; **a roster row in `event_attendees` for every guest of every workshop booking, past ones included**, and check-ins for arrived bookings | **not purely additive** |
| 0068 | SCRUM-1132 | the view again: a dish on both lists is two lines | replaces a view; those parties' plans change |

| Platform (139 to 147) | Ticket | What it does | Older builds |
|---|---|---|---|
| 0139 | party fixes of 23 Nov | two Inbox key checks dropped and re-made with three more keys | widens a check |
| 0140 | SCRUM-1078 | gate wording: 2 tables | adds |
| 0141 | SCRUM-1077 | the guest's language on a sale: a nullable column | adds |
| 0142 | SCRUM-1089 | Inbox bells: 1 table, a unique key on `inbox.assignment` | adds |
| 0143 | SCRUM-1109 | the name and nanny toggles off every band template | **changes data** (no till reads it here) |
| 0144 | SCRUM-1100 | a POS deposit: 2 columns (one with a default), checks | adds |
| 0145 | SCRUM-1134, 513 | food pickups, closed-day access: 2 tables | adds |
| 0146 | SCRUM-513 | the counter stop: 1 table, filled from `end_of_day` | adds |

**4. Settings production lacks (names only).** Neither service refuses to start, and neither
release step fails: the HR app's start-up checks are the same as production's, and the
platform's gained three optional names only.
- Platform: `OTOAPP_DIRECTORY_KEY` (the till's and the Inbox's calls into the HR app: off, neither
  is live); `PGW_ENV` (sandbox); `PGW_BACKEND_RETURN_URL`, `PGW_FRONTEND_RETURN_URL`,
  `PGW_MERCHANT_BRANCH_ID`, `PGW_QR_CHILD_MERCHANT_ID`, `PGW_CARD_CHILD_MERCHANT_ID` (payment links
  and the live gateway: nothing on production); `INBOX_SIMULATOR_SECRET` and five `INBOX_TWILIO_*`
  (the Inbox's channels: off). Effect of each: a feature stays off.
- HR app: `AWS_ROLE_ARN` and three `OTO_FACE_CLOCK_*` (face clock: off), `VITE_CONSOLE_URL` (the
  "Open the Console" buttons open `/console`, as today). Effect: nothing.

**5. The way back, rehearsed.** On a local embedded Postgres 16 (UTF8, C locale, UTC), with invented
ZZ TEST rows only:
- built to production's schema with the migrators at `5b9bf5b9a` (platform, 139) and `5a19e0803`
  (HR app, 60) and the platform sync, then two parks, a typed deposit, a party with the same dish on
  both lists, a ticked Day-of row and two workshop bookings made through the **older** HR app's own
  routes;
- the release in miniature, twice on two databases: the HR app's migrator at the cut applied 0062 to
  0068 ("otoapp now at 67 of 67", 1.0 s), the platform's 0139 to 0146 (1.4 s) and its sync; a second
  run of each changed nothing;
- **then the older builds on the migrated database:** the older platform's `/ready` 200 and its read
  of the party view (`/otoapp/parties/:id/billing`) 200 with the same quote and deposit; the older HR
  app's sign-in, the older BEO form, the Kitchen plan, the Day-of view (its tick kept), the Billing
  read, its till billing read, the Events page and the workshop bookings, all 200; its writes too: a
  BEO Save, a Day-of tick, a typed deposit change, a workshop booking edit (the 0067 triggers wrote
  the roster) and New Event. The older release steps on the migrated database: "otoapp is up to date
  — 67 migration(s) already applied", the platform's migrator no change, its sync clean (by the code
  it takes back the three permissions new in the cut, which nothing on production uses).
- So **redeploying the older commits is a real way back**, once story K's move (if it ran) is undone.
  Two differences remain on the older build: a serving-time row ticked after the release under its
  new key (seen: a dessert time) reads unticked on the older Day-of view; and a party made on the
  older build has no steps stamp, so if the release is made again it opens in Steps.
- Found on the way: SCRUM-1132's `print-snapshot` fingerprints move for **every** party on
  production, because 0065 adds `adults_mode` to every party's plan; the sheet uses a fingerprint
  without that key (`release-reads.mjs run snapshot`), which moved only the party with the same dish
  on both lists.

**6. The backup.** The database has point-in-time recovery (Render: available, from 25 Nov 22:42
UTC at the 4 Dec reading; a recovery makes a new database) and two managed exports of 28 Nov. One
more is taken before the HR app's deploy with Render's own export, through the API, as on 28 Nov:
no allow-list change and no connection from the laptop. The tool is the 28 Nov one with its folder
and the expected live HR build changed: `C:/oto-data/work/beo-release-20261204/fresh-live-backup.mjs`
(prepared, not run; its folder `private/` is the operator's alone). Render has a database maintenance
scheduled for 8 Dec 19:30 UTC, not tonight.

## Release sheet: the night of 4 December

Run from `C:/oto-lanes/beo-release-preflight-20261204` (or any checkout of main at or after this
sheet; the helpers read the main checkout's `.env`). Git Bash. `R=docs/progress/plans/beo-redesign-20261130/release-reads.mjs`,
`D=C:/oto-data/golive/scripts/deploy.mjs`, `W=C:/oto-data/work/beo-release-20261204`.

**Before (after closing, no party running or about to start):**
1. `node $R run reads --service oto-api-production --production`: ledgers app **60**, platform
   **139** (other numbers: stop and look); `park` lines: both parks linked, `tax_config` true (if false, that park's parties read
   "No quote from the POS": tell the owner, not a stop); `party` lines: pick the hour; `money`:
   `settled_at_pos` 0; note `workshops.guests` (0067 writes that many roster rows).
2. `node $R run gates --service oto-api-production --production`: **`settled_parties_folded_billed`
   must be 0**, else stop and put each such party to the owner. `today_parties_shared` is for the
   record only here (no box prints slips on production).
3. `node $R run snapshot --service oto-api-production --production > $W/snap-before.txt`
4. The backup: `node $W/fresh-live-backup.mjs` prints the archive, its bytes and its sha256 (it
   refuses if the live HR app is no longer `5a19e0803`). Keep the line; the archive never leaves
   `$W/private`.

**The HR app** (about 4 minutes):
5. `node $D oto-app-production 846c027e93abd032aa82b6c708b7f413f1a5b9d0`, then `node $D wait oto-app-production`
   (exit 0 = live).
6. `node $D logs oto-app-production 20 migrate`: seven lines "migrate: applied 0062_payroll_booth_bonus"
   to "migrate: applied 0068_otoapp_v_event_packages_same_dish_two_lines", then "otoapp now at 67 of
   67 migration(s)". A failed release step changed nothing (one transaction) and the old build stays
   live: stop.
7. `curl -s -o /dev/null -w '%{http_code}\n' https://oto-app-production.onrender.com/api/status` gives
   200; `node $R run reads …` gives app **67**, `view_programme` true, `steps.not_stamped` 0,
   `workshops.roster_rows` about the guests of step 1 (fewer where a guest was already on the list
   by name). Until step 9 the Events page has no figures (its one read for a month is new in the
   platform).

**The platform** (about 5 minutes):
8. `node $D oto-api-production 846c027e93abd032aa82b6c708b7f413f1a5b9d0`, then `node $D wait oto-api-production`.
9. `node $D logs oto-api-production 20`: "[✓] migrations applied successfully!" and "Pre-deploy
   complete"; no "Refusing to start". `curl … https://oto-api-production.onrender.com/ready` gives 200;
   `node $R run reads …` gives platform **147**; `node $R run gates …` gives the counts of step 2.
10. `node $R run snapshot --service oto-api-production --production > $W/snap-after.txt` and
    `diff $W/snap-before.txt $W/snap-after.txt`: besides the job line, only parties counted
    `parties_folded` or `parties_shared_name_only` in step 2 may differ.
11. https://otoplay.org opens its sign-in page (the launcher is not deployed).

**The two switches** (an administrator of the live HR app; under a minute):
12. Events → Event Settings → tab **BEO record**. Card "BEO record": **"Open parties in the new BEO
    record" on** for Central Floresta and for Robinson Chalong. Card "Deposits at the POS": **"The
    POS takes deposits here" stays off** for both. Then `node $R run reads …` shows
    `REL switch {"key":"beo_record_view","on_at":` with both parks, and `beo_pos_deposits` on at no
    park (no line, or an empty one).
    **Who:** the owner, or an administrator he names. The lead has no sign-in of his own on the live
    app: the administrator login kept in `C:/oto-data/golive` is the owner's own, used only for the
    go-live proofs of 12 and 21 Nov under that brief, and may be used tonight only on his word.
13. The same person opens one upcoming party: it opens in the record; the Money part shows the typed
    deposit; the Events page shows figures, "app estimate" or "No quote from the POS".

**Story K, the read only** (K_RUNBOOK section 4, from this worktree, which has the HR app's
`node_modules`; `BEO_K_PRODUCTION_GO` is Bangkok's date, 2026-12-05 after midnight):
14. `BEO_K_PRODUCTION_GO=2026-12-04 node --env-file=C:/Users/waqar/OneDrive/Desktop/Projects/oto-pos/.env tools/data/beo-older-parties.mjs dry-run --service oto-app-production --db oto-db-production --production`
    and the same with `repeats`. The counts (counts only) go on SCRUM-1103 and to the owner; the
    list stays in `C:/oto-data/beo-k/`. `apply`, `verify` and the second dry run wait for his word.

**The birthday team** (for the owner to forward): "From tonight a party opens in the new BEO record
at both parks. A manager still types the deposit, the Total Value and the payment method, in the BEO
and on the Events page, as before. Times are picked with a clock. The Day-of view shows one
programme list. Every send to a family shows who and what before it goes. The adults' menu is its
own list: a dish on both lists is two lines, both charged. The Kitchen sheet is on the record. The
Events page shows the POS's price, or says 'app estimate' or 'No quote from the POS'. A workshop
booking with a deposit needs its payment method. Please send one ticket per difference: the screen,
what you expected, what you saw."

**The next day:** in the logs, the first ordinary BEO Save and Day-of tick (as on 28 Nov); the K move
when the owner says.

## Going back

- **A release step failed:** nothing to undo for that service. If the platform's fails after the
  HR app is live, the HR app works with the older platform except the Events page's figures, the
  send previews and the payroll booth figures; deploy the platform once more, and if it fails again
  take both back.
- **Both back, in this order** (each pair in between works: the older HR app calls only platform
  routes both builds have):
  1. if story K applied: `undo <run id>` (same options as step 14);
  2. `node $D oto-app-production 5a19e0803fb884ca162bd5aa926e008ab66efc7c`, `wait`; its log says
     "otoapp is up to date — 67 migration(s) already applied";
  3. `node $D oto-api-production 5b9bf5b9a3d0a8bac2e1ca25e1b7fa7a105fc123`, `wait`; `/ready` 200.
- **The HR app alone back:** step 2 only; the platform may stay at the cut.
- **What stays:** the migrations (rehearsed above), the two switch rows (the older HR app does not
  read them), the 0067 triggers (they keep the workshop roster under the older build too). The two
  differences of point 5 apply.
- **Restoring the export, or a point-in-time recovery:** discards the park's work since; a separate
  decision of the owner.
