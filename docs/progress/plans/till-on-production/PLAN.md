# The till on production: what stands between today and the two counters selling there

Read on 11 Dec 2026, about 00:50, without changing anything (service list and
commits read from the host, the code and migrations from git, SCRUM-925 and
SCRUM-110 from Jira). The production database itself was not read.
**State: a finding and a proposal. Nothing is decided; every production step waits for the owner's word.**

## What production runs now

| Service | Commit | Note |
|---|---|---|
| api | 5b9bf5b9a (25 Nov) | 1,344 commits and 19 platform migrations (0139 to 0157) behind the api the tills run |
| HR app | 1162242e4 (10 Dec) | its own release line; lacks the party-booking, approval-request and custom-line routes and app migrations 0074 to 0078 |
| launcher | 56dcca9bb (1 Dec) | no till or console address set |
| database | Postgres 16 | per the records: two parks, 301 menu and shop items from 12 Nov; no ticket packages, day prices, tax, print templates, stations, boxes or devices |

No till, till web or console service exists on production. The tills run on
the test system: api 5074b8390, till and till web 210553e48, console 2d1b30a67.

## The steps, in order

1. The owner's yes to: the api deploy, two new paid services, the live payment merchant moving to production, opening without Birthday Sale on production, and the names of the counter staff.
2. Back up the production database (20 min).
3. Deploy the production api at the commit the tills run (20 min, then 30 min proving HR sign-in, hand-off and clocking). The 19 migrations only add; 0143 also rewrites the band templates. Undo: redeploy 5b9bf5b9a. This api has never run beside HR app 1162242e4.
4. Create the till web and console services, set their settings, deploy, add their addresses to the api's allowed origins and the launcher (45 to 60 min).
5. Payment settings on the production api: live environment switch, merchant and child merchants, branch id, return addresses, an invoice prefix of its own; ends with a real 1-baht QR (30 to 45 min).
6. The till's catalogue on production: ticket packages and day prices, campaign tickets, drop-off and nanny prices, tax, holidays, discounts, receipt and band templates, the changed menu. No tool copies it from the test system: 4 to 6 hours by hand with the owner checking prices, or about a day to build and test an export and import.
7. Till access for the counter staff (30 to 60 min).
8. The two counter boxes: empty their upload queues and close the day on the test system; re-run the installer with the production address and claim each box there (no new box release); register boxes, printers, scanner, stations and gate stations; pair both customer displays again (2 to 3 hours, part at the park).
9. At the park: a cash sale per till, a band through the gate, an F&B order in kitchen and bar, a card payment, End of Day (1 to 1.5 hours).

About 10 to 14 hours, with the owner needed at several steps.

## What cannot safely be done in one night

- The api upgrade under the live HR app, unrehearsed.
- Prices typed in overnight for real sales.
- Birthday Sale on production (needs a production HR release first).
- One live merchant serving two systems: which address the gateway sends its payment messages to is an open question.
- Re-claiming the boxes: the displays pair again and the gate scan needs a person at the gate.

## Proposal

Open on the system both tills ran and were tested on, with the old POS beside
it; move to production on a named day after close, after a rehearsal on a copy
and with a built catalogue copy.

- Before opening: no deploy reaches the tills' services during trading hours without the owner's word; the test switches on those services are checked.
- The cost: the first days' sales, cash, End of Day, members, credits, vouchers and deposits sit in the test system's database beside test data, to be carried across or closed off there.
- To check before opening: whether parties booked at the till land in the test system's HR copy or the live HR app.

## Not found out

What the production database really holds; the values of the role and invoice-prefix settings; the gateway's message address; each box's install options.

## 11 December, 07:25: the move starts today

The owner asked at about 07:12 for the move to start now, with the till opening on production on its first day. What was read from the hosting account at 07:20, without changing anything:

- Production holds three services: the launcher, the HR app at `1162242e4` and the api at `5b9bf5b9a`. No till, console, Radar, Inbox or booth service exists there, and no address other than the launcher's and the HR app's is attached. DNS has no record yet for the pos, admin, inbox, booth, booking or radar names.
- The live HR commit is not on main. Since their common point on 26 November the live line gained 18 changes main lacks and main gained 305 HR-app commits the live line lacks. A trial join reports 24 files in conflict, and both lines numbered different app migrations 0069 to 0073. The join is its own piece of work: [HR_JOIN_BRIEF.md](HR_JOIN_BRIEF.md).
- Production's company, parks, categories and products were made in November by the bootstrap script and the catalogue seed with their own ids, so the copy from staging matches rows by their natural key and never deletes and re-creates.

The order put to the owner, each production step on his word:

1. Back up the production database and rehearse the api upgrade and the catalogue copy on a local copy.
2. Deploy the production api at the commit staging runs.
3. Create the till's two services, the console and Radar on production, with their addresses.
4. Copy the till's catalogue and the company details from staging. No sale, member or party comes across.
5. Payment settings; QR stays off on production until a one-baht payment is proven.
6. At the park: Till 2 first, then Till 1.
7. Not today: Inbox, booth, booking site, and party payments at the till, which wait for the joined HR release.

The HR app is left as it is for the morning's clock-in. Estimated finish, if every step passes first time: 12:30 to 13:30.

## 11 December, 08:30: what is on production

The owner gave the go at 07:45 and set the opening on production for 10:00, with the tills on the test system working unchanged until production is proven. He added at 08:03 that the lucky wheel booth has been live on the test system's links all along, so its vouchers, spins and duty records move too and stay redeemable at the production till.

Done and read back, in this order:

- Backups: the production database exported at 07:45 and the test system's at 07:34; both restored locally and every step below rehearsed on the production copy first.
- The production api runs the commit staging runs (`fdec23aec`); its database took platform migrations 0139 to 0158. The launcher was rebuilt with the new links.
- New production services: the till (web and static), the Admin console and Radar. Radar has its own limited database login, made as `render.yaml` documents.
- Payment settings are live on production with QR on; the first real payment is the owner's one-baht scan.
- `tools/data/till-config-copy.mjs` put the menu, prices, ticket packages, tax, receipts, discounts and voucher types on production (08:11); the POS and Admin tiles are open. A second run changes nothing.
- `tools/data/till-stations-copy.mjs` put Till 1, Till 2, both F&B stations, the gate stations, printers and routing on production (08:12), boxes unclaimed, card set to manual entry, no simulated terminal. The booth's box and station followed at 08:22.
- `tools/data/booth-data-copy.mjs` put the booth's history on production (08:22): 12,193 vouchers, 12,193 spins, 12,215 print records, 21 published wheel versions, 10 prizes, the duty roster and each slip's staff label. Every voucher arrives as issued; none was redeemed. A later run tops up what the booth issued since and never touches a voucher production has changed.

Found on the way:

- Three free-item voucher types (bracelet workshop, kids pizza, mystery box; 4,706 vouchers) point at products archived on the test system. They are kept; the till refuses them until a live product is linked to each type in Admin, as the test system does today.
- About 6,500 of the booth's vouchers are past their own expiry date.
- A box that registers again under the same id onto a new store waits for a new journal epoch when the platform has never seen it registered. The move therefore sets the old store and credential aside by hand and makes a first claim.
- The HR join by Codex (`codex/hr-join-20261211`) dropped the rule that a manager keeps their own payslips (SCRUM-1128); that goes back in before release.

Still to do: the three addresses at the domain host (the owner), the Pis and the booth box at the park, staff access for reception, the company's tax details on the receipt, the HR release after the morning clock-in, Radar's first sign-in.

## 11 December, 09:00: since 08:30

- **HR app on production: released 08:50** at the version proven on staging at
  08:41 (the joined line). The release step applied the eight missing
  migrations and finished; no error-level line in its log; the status address
  answers 200. Way back: redeploy the previous production build, which was
  rehearsed to start on the migrated data. Both services' release steps are
  back to the normal migrate command. Not yet proven: a real sign-in and one
  clock-in by a staff member on production. One ruling still to restore on
  that line: a manager keeps their own payslips.
- **Old flyer and QR discounts:** the owner's knowledge base (10 pages) was read
  at 08:57. All twelve promotion QR codes are 16-character codes that fit the
  till's existing fixed-code voucher types, so this is a data task. Work brief:
  `OLD_VOUCHERS_BRIEF.md` in this folder. The codes stay in the private
  go-live folder, never in this repository.
- **Booth slips:** every slip prints its voucher code in text under the QR, so
  slips already handed out are redeemable at the new till by typing the code.
  Five booth voucher types still print the old till's QR content; to be cleared
  when the booth box moves, so new slips carry the code the new till scans.
- **Addresses:** pos, admin and radar are not in DNS yet at 08:58 (the owner
  adds three CNAME records). Until then the tills use the service addresses.
- **Still the owner's:** claim codes for Till 2, Till 1 and the booth box,
  pairing the two customer displays, the reception role for the counter staff.

## 11 December, 10:45: the park is selling on production

- 09:12: the three park addresses (till, admin, radar) answer on their own
  names with certificates; the launcher points at them.
- 10:01 and 10:02: Till 2, then Till 1, moved to production with
  `move-to-production.sh`. Each registered with a fresh claim code, kept its
  printer and gate set-up, store ok, nothing waiting to send. The way back is
  `back-to-staging.sh` with the stamp printed by the move. Both customer
  displays were paired from Admin (Devices, "Paired screens"). The booth box
  is still switched off and has not moved.
- Printers, checked by connection only: every station printer answers from
  its box in a few milliseconds. Counter 2's receipt printer reported no
  paper at 10:08.
- Staff accounts could not sell at first: only managers held the counter
  permissions. At 10:27 the reception bundle was given at the branch to every
  active account with a staff record (49 accounts, audit request ids
  `tool:grant-reception` and `tool:grant-reception-all`). The HR app does not
  read this role; its only link to platform roles is manager and admin
  (`roleFor`). Open question for the owner: a separately named selling role
  for people who are not reception.
- Stock: Regular Socks and Grip Socks received as 30 each at the front shelf
  through the server's own receive function (audit request id
  `tool:stock-receive`). The other four stock items have no count yet.
- Today's figures: `90d318ddb` adds the day up when somebody opens the
  summary (`ANALYTICS_READ_REFRESH_S`, 20 seconds on Render). Staging first,
  then production.
- F&B: both F&B stations already exist on production as on staging (own
  receipt printer each, kitchen and bar slips), all printers reachable; they
  only need opening on the F&B tablets.
- Not done, waiting for the owner: which of the morning's sales are tests to
  clear (eight sales by one account, one of them paid by QR), the test
  accounts found by the audit, the receipt heading, the old flyer codes.

## 11 December, 13:15: since 10:45

The park has traded on production all morning. Three matters came up; each has a ticket.

- **HR app Events page empty (SCRUM-1245).** Cause: the 08:50 release of the HR app ran the join
  preparation and never the ordinary migrator after it, so five migrations (0074 to 0078) were
  missing and the Events list and the approvals list answered 500. Staging's ledger was already
  complete, so the staging check before the release could not show it. Fixed at 12:32 on the owner's
  word by running the app's own migrator as a one-off job (77 of 77); the first page load after it
  answered 200 at 12:35. Follow-ups: the Events page says when the list could not be read instead of
  drawing an empty board; every HR release compares the ledger count with the journal before it is
  called done.
- **A staff sign-in at Till 2 (SCRUM-1247).** Read from the server's log only, nothing done on the
  till. A guest's number reached the server and was looked up in 0.3 s, but the till page showed the
  next screen 24 s and then 6 min later. Every sale on both tills today was written by one admin
  sign-in; the staff sign-in on Till 2 wrote none. Cause NOT found. Next: the same steps on staging
  with a reception-only sign-in and a paired display.
- **The staff check printer (SCRUM-1246).** The owner asked for a copy of every kitchen and bar slip,
  from every till, on one general staff printer, to tick orders off as they go out. His answers: one
  copy per slip, party and void slips included, build now and ask before deploying. Built and on main
  (c4c8598a7): a new printer job a till can carry, `order_check`; a till that has it prints one more
  copy of each kitchen and bar slip there; a till without it prints as before; the copy is never
  counted as the kitchen's or the bar's own ticket. Migration 0159 widens two role lists. No box
  release and no till release are needed. Live on STAGING since 13:12 (api and Admin; the database
  change applied, 160 migrations). NOT on production: waits for the owner's approval of the server
  release and of giving the printer to Till 1, Till 2, F&B 1 and F&B 2.
  Not in this step: the words CHECK COPY on the paper (a box release), and sales a box makes offline.
  Undo order, if ever needed: take the job off the four tills first, and only then an older server;
  the older server cannot read a station that carries a job it does not know.

## 11 December, 14:35: since 13:15

- **The staff check printer is on (SCRUM-1246).** On the owner's word ("switch on the staff check
  printer for all f&b orders") the server release c4c8598a7 went to production (live 14:18, healthy,
  migration 0159 applied), then the printer was registered on both till boxes and given to Till 1,
  Till 2, F&B 1 and F&B 2 (14:20). Both boxes read their new settings at 14:21; gates, scanners and
  till screens did not restart. First real order: a drink at F&B 1 at 14:21:31; the box delivered the
  bar slip and, under a second later, the copy. Still to confirm by eye: the paper, and the 80 mm
  width. From now on production must not run a server older than c4c8598a7 while a till carries the
  job; to undo, take the job off the four tills first.
- **Slow slips at the F&B stations (SCRUM-1249), four causes, read only.** (1) A kitchen or bar slip
  is written only when the whole order is paid; an order paid in two parts waited about nine minutes.
  The owner's decision, not asked for a build. (2) A box prints one job at a time for all its tills
  and printers; a kitchen slip waited 23 s behind three wristbands. Fix proposed and explained to the
  owner: one line per printer in the box, receipts retried as fast as kitchen and bar slips, the box
  asking for work again straight after it gets some; box software only, Till 2's box first, on his
  word, after closing. (3) The two F&B receipt printers and the staff printer are reached over Wi-Fi:
  the cable path set up on 10 Dec carries six printers, and these three were set up later and never
  added to it. Adding them is proposed and waits for his yes. (4) The box that serves Till 2 and the
  F&B stations lost the server at times. Found at 14:25: its Wi-Fi never disconnected, but the access
  point it is attached to stopped passing traffic in about 30 separate minutes since the morning
  start, with two bursts of about 45 s at 11:40 and 12:47, the two moments Till 2 froze. Till 1's box
  is on another access point and had seven short ones. Proposed for after closing: the boxes' own
  internet by cable first, Wi-Fi as stand-by.
- **Till 2 under a staff sign-in (SCRUM-1247): the cause is not the role.** A reception-only sign-in
  finalised a sale at Till 2 at 13:36. What the code and the logs show instead: the till's requests
  have no time limit, so a network stall hangs the page; after each come-back the page asks its
  station question again, tears the till down while it asks, and the sale in progress is gone; and
  any number of people can stand at one station (at 14:29 three different sign-ins at F&B 1, two of
  them working it in the same five minutes from two screens).
- **The owner's rulings at 14:05, building since 14:30 in two parts.** A: one person per till. A till
  in use cannot be picked by another staff account; an admin or manager can take it over on purpose,
  recorded with both names (the existing `pos:station:takeover`); the person keeps the till through a
  lock, a sleeping iPad, a reload and a network stall; the till never drops its sale when it re-checks
  its station. B: time limits on the till's requests, a visible state when the customer display is
  not connected, Void and Resume shown with their reason instead of vanishing, a role given during
  the shift taking effect without a reload. Branches `lane/station-hold-20261211` and
  `lane/till-resilience-20261211`. Staging first; the park's tills only on his word, after closing.

## 11 December, 15:10: since 14:35

- **Every printer of both counter boxes now goes by cable.** On the owner's word the two F&B receipt
  printers and the staff check printer were added to the cable path at 14:42 (each checked to answer
  by cable before it was kept, and saved so it survives a restart). Under 1 ms against 5 to 70 ms on
  Wi-Fi. The boxes' own internet is still on Wi-Fi; by cable with Wi-Fi as stand-by is proposed for
  after closing.
- **Two backup F&B stations** (owner: "for extra people who want to test and check things"):
  F&B 3 backup and F&B 4 backup, made at 15:00 as copies of F&B 1 and F&B 2 (same box, same kitchen,
  bar, staff check and receipt printers, same payment settings, receipt prefixes FB3 and FB4). Till
  2's box took them at 15:01 without restarting gates or scanners. F&B 1 and F&B 2 stay with the
  people on them; the lock that enforces it is stream A below.
- **Who stands at the F&B stations** (15:00, counts only): one person working each, plus one older
  idle sign-in at each. Every F&B sign-in is a manager login, and one manager login was active on
  Till 1 and F&B 2 at once. So the lock is per screen, not per account.
- **Handed to Codex** on the owner's word ("prepare a plan complete guide and handover for codex"):
  SCRUM-1253 one screen per till, SCRUM-1254 the till never freezes, SCRUM-1255 one print line per
  printer in the box. Work order `docs/handover/CODEX_WORK_ORDER_TILLS_2026-12-11.md`, prompt
  `docs/handover/CODEX_PROMPT_TILLS_2026-12-11.md`. The two builds started here at 14:31 were stopped
  at 14:41; their unfinished drafts stay on their branches and are not to be landed as they are.
