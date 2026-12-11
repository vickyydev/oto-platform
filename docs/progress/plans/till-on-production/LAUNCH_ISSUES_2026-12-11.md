# Launch-day issue register — 10 and 11 December 2026

Every issue found while the park tested (10 December) and opened (11 December) on this system,
with its state. Owner's instruction, 11 December about 15:50: "make sure we dont miss any issue that
we found during the live session so far without getting it fixed or without making a fix plan for
it". Every line below is either **fixed**, **being built** (a ticket and a plan in the Codex work
order `docs/handover/CODEX_WORK_ORDER_TILLS_2026-12-11.md`), or **waits for the owner** (the plan is
written; his go or his answer starts it). Read 11 December 2026, 15:55. Keep it current: a line
changes state only with a proof (a picture on the ticket, a log line, a record read).

## 1. Fixed and live on production

| # | Issue | Fixed | Ticket |
|---|---|---|---|
| 1 | Staff could not sell: "Missing permission pos:sale:create" | 10:28, the counter role for 49 staff sign-ins | SCRUM-1242 |
| 2 | The Today figures stayed old | 10:54, server release: added up when opened | SCRUM-1242 |
| 3 | HR app Events page empty for everybody | 12:32, the five missing HR database changes applied | SCRUM-1245 |
| 4 | No staff copy of kitchen and bar slips | 14:20, the staff check printer copies every slip | SCRUM-1246 |
| 5 | F&B receipts and the staff printer reached over Wi-Fi (a receipt 3 minutes late) | 14:42, all nine printers by cable | SCRUM-1249 |
| 6 | Extra people sat on F&B 1 and F&B 2 | 15:00, F&B 3 backup and F&B 4 backup | SCRUM-1253 |
| 7 | Socks at zero stock | 10:36, 30 regular and 30 grip received | SCRUM-1242 |
| 8 | Flags as boxes, English keyboard in Russian, Thai years | in the live till since the morning release | SCRUM-1219 |
| 9 | Card payment asked for terminal ID and approval code | in the live till | SCRUM-1224 |
| 10 | A printed wristband stayed "Sent, not confirmed" | in the live till | SCRUM-1231 |

Tickets 1219, 1224 and 1231 still read "To Do": their state lines are behind; they move to
Deployed with a picture.

## 2. Being built (Codex work order; production only on the owner's go, after closing)

| # | Issue | Ticket | Stream | State at 15:55 |
|---|---|---|---|---|
| 11 | A till re-checks its station and drops the sale; two screens fight over one station (65 refusals today) | SCRUM-1253 (from SCRUM-1247) | A | Live dedicated staging station passed refusal, manager takeover, same-screen handoff, held-ticket and cleanup checks. |
| 12 | The till freezes on a network stall; the display state is not shown; Void and Resume vanish | SCRUM-1254 (from SCRUM-1247) | B | on main and staging, verified on staging |
| 13 | Wristbands hold kitchen slips; receipts retried slowly | SCRUM-1255 (from SCRUM-1249) | C | Per-printer staging simulation and final extracted Pi package passed. Physical installation awaits G3. |
| 14 | The box-lane note after every online sale is refused (86 times today) | SCRUM-1243 | D | Staging verified at eb6d52c62. See the till and box verification report. |
| 15 | A customer display looks frozen and says nothing (touch off, no till behind it, out of step) | SCRUM-1244 | D | Staging verified at eb6d52c62. See the till and box verification report. |
| 16 | Reprinting an F&B receipt also sent the kitchen a second ticket (12:24) | SCRUM-1258 | D | Staging verified at eb6d52c62. See the till and box verification report. |
| 17 | Staff are shown Admin and Inbox doors they cannot open; the refusal is silent (7 today) | SCRUM-1259 | D | Staging verified at eb6d52c62. See the till and box verification report. |
| 18 | A receipt printer goes silent after a receipt is cut off; the box should clear it | SCRUM-1234 | E | Simulated receipt recovery and restart passed on staging at b6dc33136. Physical install awaits G3. |
| 19 | Printers on the cable do not fall back to Wi-Fi if the cable is pulled (now nine printers) | SCRUM-1235 | E | Nine route simulations passed on staging. Lead source review complete. Physical failover awaits G3. |
| 20 | The receipt's legal name, branch number and tax ID need their own fields | SCRUM-1261 | E | Staging editor round trip and disposable receipt tests passed. The live branches response also contained all three fields. Production fields await G1/G2. |
| 21 | HR app: the Events page should say when its list cannot be read; each HR release compares its database steps with the list | SCRUM-1245 | E | HR Events Retry reached the staging list. The read-only ledger check verified 77 current entries and two historical entries. |
| 22 | After a refunded settled party, a late guest already paid blocks Settle party | SCRUM-1211 | E | Verified on staging at 32533b246. The paid guest and original payment stayed on the tab without another charge or band. Unpaid and reversed tenders retained their guard. |
| 23 | A cancelled party still offers Edit party | SCRUM-1212 | E | Existing change verified on the deployed till with an invented cancelled party. |
| 24 | An adult's wristband gives the wrong reason for the locked Add Drop-Off | SCRUM-1229 | E | Existing change verified on the deployed till with an invented adult band. |
| 25 | The drop-off photo on the staff iPad should open the back camera | SCRUM-1240 | E | Rear camera request and synthetic preview verified on the deployed till. Physical iPad pending. |
| 26 | The staff copy does not say "CHECK COPY"; sales a box makes offline get no staff copy | SCRUM-1246 | E | The staging box and header checks and the final extracted Pi package passed with simulated printers. Park installation awaits G3. |

## 3. Waits for the owner (the plan is written; his go or answer starts it)

| # | Issue | Plan | Ticket |
|---|---|---|---|
| 27 | Birthday booking at the till fails on production (10 times, last 14:36) | set the HR app link on the production server after closing, then open the booking screen | SCRUM-1260 |
| 28 | Till 2's box loses the server when its Wi-Fi access point stalls (two 45 s bursts) | the boxes' own internet by cable, Wi-Fi as stand-by, after closing | SCRUM-1249 |
| 29 | A kitchen slip waits until the whole order is paid (9 minutes once) | his decision; recommended: keep pay then print | SCRUM-1249 |
| 30 | Receipt footer: company name, branch, tax ID | tool ready and rehearsed; saves on his go | SCRUM-1261 |
| 31 | Demo discount codes and 13 free drinks at ฿0 copied to production | his decision: archive them or keep | SCRUM-1242 |
| 32 | His test sales of the morning | recommended: Refund or Undo at the till; delete only on his choice, rehearsed first | SCRUM-1242 |
| 33 | Test accounts and test data (inactive test checklist accounts, an active test manager, a test staff entry, three test parties) | his word on each | SCRUM-1242 |
| 34 | 37 staff who are not reception hold the counter role | a "Till seller" role with the same rights, swapped in one step | SCRUM-1242 |
| 35 | Four stock items at zero (glow band, grip socks merch, locker rental, refillable cup) | his counts; never invented | SCRUM-1242 |
| 36 | Old flyer and QR discounts from the previous till | Codex branch ready since 09:31; review, rehearse, run on his go | SCRUM-1242 |
| 37 | The lucky wheel booth's box is still on staging; old QR content on five voucher types; about 2,160 free-item vouchers refused until each type is linked to a product | move it with him at the park; clear the old QR; link the products in Admin | SCRUM-1242 |
| 38 | Staging still takes real money through the live gateway | switch staging to the simulator | SCRUM-1242 |
| 39 | The joined HR app is not on main, and "a manager keeps their own payslips" must go back into it | the HR join stream (Codex) | SCRUM-1128 |
| 40 | The gate readers still call Till 1's box only (the stand-by on Till 2 is ready) | point the readers at the shared gate address at his next visit | SCRUM-1216 |
| 41 | A second bar printer address; the staff printer's paper width | his answer | SCRUM-1246 |
| 42 | F&B staff sell under shared manager logins (a manager login can take any till over) | his rule: staff use their own staff logins | SCRUM-1253 |

## 4. At the counter (hardware; owner or staff, plan written)

| # | Issue | Plan | Ticket |
|---|---|---|---|
| 43 | Till 1's display touch panel dropped off USB (11:01) and its cable network adapter dropped (11:48); both sit on one USB hub, the plug is marginal | after closing: re-seat both, give the touch panel its own port or a powered hub | SCRUM-1228, SCRUM-1244 |
| 44 | Counter 2 receipt printer: no paper at 10:08, did not answer at 11:02 | paper; the box-side cure is line 18 | SCRUM-1234 |
| 45 | Till 2's till page stopped when its iPad went to sleep (11:02) | set Auto-Lock to Never on every counter iPad and keep them charging | SCRUM-1244 |

## 5. Checked, nothing to do

- The HR app's nanny event stream answering after 300 s is a live update stream, by design.
- SCRUM-1215 (kitchen and bar printers did not take the tills' print connection, 10 December): every
  kitchen and bar slip printed today; close after one more clean day.
- SCRUM-1227 (counter tills share the counter printers): done on 10 December by cable; the ticket's
  state line is behind.
- SCRUM-1216 (one box takes over the gates of the other): the stand-by is built; line 40 is what is left.

Also open, in other lanes and not part of this register's work: SCRUM-1200, 1201, 1203, 1206, 1207,
1208, 1248, 1250, 1251, 1252, 1257 (in progress) and SCRUM-1236 (the till redesign).
