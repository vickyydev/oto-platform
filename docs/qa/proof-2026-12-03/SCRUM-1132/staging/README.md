# SCRUM-1132 staging proof, 3 December 2026 (park time)

The owner's ruling of 3 December 2026, on "The same dish for kids and adults prints once and is
charged once: is that right?": "print according to right quantity in right sections". With the
adults' own menu, a dish on both lists is two lines, the kids' line with the kids' count in the
kids' section and the adults' line with the adults' count in the adults' section, everywhere the
food is shown or printed, and the bill charges both. Contract: `PART_ROUTES.md` section 25.

**What runs.** Landed on main as `cc320b51d` to `09729957a` (8 commits). Main had taken HR app
migration 0067 for the workshop booking roster while this waited, so the view change is **app
migration 0068** (SQL unchanged, snapshot chained to main's 0067). Released in the plan's order
(25.7), platform first, at 18:09 to 18:22 park time:

| Service | Deploy | Commit | Live (UTC) |
|---|---|---|---|
| oto-api-staging (platform, slip composer 7) | `dep-dc8krrmq1p3s738e5340` | `09729957a` | 3 Dec 11:14 |
| oto-app-staging (HR app, view 0068) | `dep-dc8l0b6q1p3s738eht4g` | `09729957a` | 3 Dec 11:22 |

The tills were not released: no file under `apps/pos` changed, and the till does not use the
changed parts of `packages/shared` (the slip composer runs in the platform). `release-log-hr-app.txt`:
"migrate: applied 0068_otoapp_v_event_packages_same_dish_two_lines", "otoapp now at 67 of 67";
`release-log-api.txt`: no platform migration of this change.

**The two release gates** (`older-parties.mjs staging`, read only), counted before the platform's
deploy (`job-dc8knnff3r2c73f754n0`) and again right before the HR app's (`job-dc8kv4ijnfac73e6in0g`),
the same both times: 5 upcoming parties (not archived, not cancelled), 1 with the adults' own menu,
1 party (invented, ZZ TEST) holding 12 adults' lines of the same name, count and till code as a
kids' line, none of them charged; 0 parties with a shared name only; 0 newly charged set lines;
**gate 1, today's parties with a dish on both lists: 0**; **gate 2, settled parties with a folded
line approved for charging: 0**.

## (a) Every party compared, read only

Two one-off jobs on the api image (`job/plan-read.ts`, run by `job/runjob.mjs`, compared by
`job/compare.mjs`), every transaction read only (`default_transaction_read_only = on`, checked
first). For every party of today or later at both parks (72: Central Floresta 70, Robinson
Chalong 2; archived and cancelled ones included), each read as the POS reads it: the view's
`kitchen_plan` (md5), the plan the POS reads (`readPartyPlan`), the kitchen and bar slips the
platform composes from it (`composePartySlips`, each till code's station as the slips job resolves
it), and the bill (`partyBillingForOtoApp`: state, deposit, still to pay, total, the adults'
preorder, and a hash of the whole answer). Before: `job-dc8kl1ff3r2c73f6ulp0`, right before the
release (platform `2efde1a4`, HR app `4198f73a`). After: `job-dc8l2mnf3r2c73f81c30`, right after it.
The park's readings were kept on the proving computer outside the repository and deleted after
the comparison; here are counts only.

| Comparison | Compared | Different |
|---|---|---|
| **Parties with no dish name on both lists**: view, plan, slips, bill figures, the bill's whole answer, preorder | **51** | **0** |
| Bill states before and after (38 no package, 30 quote, 2 extra child not priced, 2 settled) | 72 | 0 |

**Parties with a dish name on both lists: 21.** One is live (the invented ZZ TEST party the gates
count); 20 are archived (2 of them ZZ TEST). All 21 now read their adults' lines beside the kids'
(the POS's plan 213 lines before, 307 after; their kitchen slips 214 lines before, 315 after).
**Their totals moved by 0 satang in all, and their adults' preorder by 0**: no folded line among
them was one the POS charges (each a set-menu dish in the package, or one with no till code and no
price). For 6 of the 20 archived ones every figure is the same while the hash of the whole billing
answer moved; the answer's line sources name the lines, and the view now marks the kids' line of a
shared dish as the kids' (it marks a kids' line "kids" whenever the adults have their own menu).

Before and after the HR app's deploy, `older-parties.mjs snapshot` (`job-dc8kvl0m7kps73dmr1vg`,
`job-dc8l24mi0phs73d1hjjg`): of the 5 upcoming parties, 4 have the same fingerprint; the one that
moved is the invented ZZ TEST party, 21 lines to 33 (the 12 counted lines).

## (b) and (c) In the browser

`driver.mjs` (the SCRUM-1097 harness with its paths changed, its till reader waiting for the plan
on the card, and the SCRUM-1098 paper reader) signed the staging admin into the HR app through the
launcher, and into the till on its own website at the invented till **"ZZ TEST SCRUM-718 path"**
(read back by name). Steps in `steps/`, one at a time, each looked at before the next;
`attempt-01/receipt.json` records every read and write. **Slips are previews**: drawn on the laptop
by the platform's own composer (composer 7) and the printers' own renderer from the plan the POS
read (`slip-preview.mts`). **The papers** are the PDFs the record's own buttons open, turned into
pictures on the laptop with the HR app's own pdf.js. **Nothing was sent to a printer.**

The invented party "ZZ TEST SCRUM-1132 same dish": Central Floresta, 12 Dec 2026, 14:00 to 17:00,
the park's birthday package (10 kids and 4 adults included, its kids' set menu waiting for the
family), invented child and booking names, no phone.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 1 | Food & Drinks window: Pad Thai from the park's POS menu (CF-42, ฿280) on the kids' menu, count 3; Own menu for the adults with Pad Thai, count 4, served 15:30; one Save | Saved 200: the kids' list holds Pad Thai × 3, the adults' Pad Thai × 4, both with the POS code | `p01-food-window-kids-3-adults-4.png` |
| 2 | The POS party page and the kitchen slip | Card: "Pad Thai · kids only ×3" and "Pad Thai · adults ×4"; slip: "3× Pad Thai, kids only" and "4× Pad Thai, adults only" | `p02-pos-card-and-kitchen-slip-3-and-4.png` |
| 3 | The record's Food & Drinks part beside the POS party page's bill | Record: kids "Pad Thai · extra × 3", adults "Pad Thai × 4", "Adults' preorder · 1 dish, 4 portions · ฿1,120 (POS prices)"; POS: package ฿20,900, **Add-ons and extras ฿1,960** (7 × ฿280: both lists charged), total ฿22,860; the billing answer's preorder is 112000 satang, the record's figure | `p03-record-food-and-pos-bill-3-and-4.png` |
| 4 | The Staff BEO and the Kitchen sheet | Both: the kids' menu "Pad Thai × 3", the adults' menu "Pad Thai × 4" | `p04-staff-beo-and-kitchen-sheet-3-and-4.png` |
| 5 | The same count on both lists: the kids' Pad Thai set to 4 (the same name, count and POS code as the adults': the case the fold printed once and charged once) | Card "×4" and "×4" on two lines; slip "4× Pad Thai, kids only" and "4× Pad Thai, adults only"; both papers "Pad Thai × 4" in each section | `p05-pos-card-and-kitchen-slip-4-and-4.png` |
| 6 | The record beside the POS bill, 4 and 4 | POS: **Add-ons and extras ฿2,240** (8 × ฿280), total ฿23,140; the record's preorder ฿1,120, the POS's figure (under the fold this case was one line and one charge of 4 × ฿280, PART_ROUTES 25.1) | `p06-record-food-and-pos-bill-4-and-4.png` |
| 7 | **Same as kids** (window, one Save) | As in the SCRUM-1097 proof: the card lists the kids' dishes without "kids only", with the adults' food time 15:30; one Pad Thai line ×4; the slip "4× Pad Thai" with no mark and nothing of the adults' own | `p07-same-as-kids-pos-and-slip.png` |
| 8 | **No adults' food** (window, one Save) | The card says "Adults' food · No adults' food"; the slip prints the kids' Pad Thai ×4 and nothing for the adults | `p08-no-adults-food-pos-and-slip.png` |
| 9 | Clean-up | The invented party deleted (204, read back 404); nothing named for this proof left; Central Floresta's record switch as found | |

**Harness changes made during the run** (each a step file, recorded in the receipt): `02b` finishes
the invented party's new-party steps through the app's own route (since SCRUM-1101 a party made by
hand opens in the steps), as the SCRUM-1131 proof did; `04b` pictures the saved window again with
both sections in view (the first picture had the adults' column scrolled past its Pad Thai) and
closes it with Cancel; `04c` looked at the window when the Same as kids Save answered nothing for
two minutes: the window's existing question "Save the BEO and bill newly added priced items to this
same party if its main receipt is already paid?" (SCRUM-1001, asked while the POS's billing reading
of the party had not come back); `04d` answered it "Save and bill" on the invented party, which has
no main receipt: its billing read "quote" before and after, with 0 additional bills.

**Money.** No payment of any kind, at any station: no cash, no transfer, no card, no QR, no link.
The till only read the party page (its Settle preview on load writes nothing). **฿0 recorded on
staging.** No message was sent; Close Day was not touched; nothing was printed.
