# SCRUM-1097 staging proof, 3 December 2026 (park time)

Story E of the BEO redesign: the adults' menu of their own on the BEO and the POS (Own menu · Same
as kids · No adults' food, never copied from the kids'; "not chosen" until someone picks; the POS
reads the choice; the record's adults' preorder line carries the POS's figure).

**What runs.** Landed on main as `824062013` (the story's 14 commits) and `24071b83c` (one fix found
by this proof, below). Released in the plan's order, outside party hours (01:11 to 01:38 at the
park):

| Service | Deploy | Commit | Live (UTC) |
|---|---|---|---|
| oto-app-staging (HR app) | `dep-dc85uluc6qcc7391cbjg` | `824062013` | 2 Dec 18:14 |
| oto-api-staging (platform) | `dep-dc862hvlk1mc73ba6290` | `824062013` | 2 Dec 18:25 |
| oto-pos-web-staging, oto-pos-staging (the till) | `dep-dc865ctg1s2s738rr2f0`, `dep-dc865d67bikc738iskcg` | `824062013` | 18:29, 18:26 |
| the till again, with the fix | `dep-dc8696u7bikc738j9pa0`, `dep-dc869768bjmc73cj31pg` | `24071b83c` | 18:38, 18:35 |

The HR app's release applied the view migration (`release-log-hr-app.txt`: "migrate: applied
0065_otoapp_v_event_packages_adults_mode", "otoapp now at 64 of 64"). The platform's release had no
migration of this story (`release-log-api.txt`). Right after the HR app's release, two read-only
jobs read the view on the staging database (`view-check.txt`): all 217 parties read one of the four
modes (own 81, same 133, unset 3), the full programme column read without an error, the server
encoding is UTF8, and the three "not chosen" parties are invented ZZ TEST parties made on 2 December
after story A stamped every party of before; no party stored before then reads "not chosen".

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only through
`need()`) and drove the HR app in Chrome (Playwright); the till was signed in on its own website at
the invented till **"ZZ TEST SCRUM-718 path"** (the session's station read back and checked by name
before any step). Steps are in `steps/`, sent one at a time and looked at before the next;
`attempt-01/receipt.json` is the reading taken before the release, `attempt-02/receipt.json` the
proof after it (every read and write; names replaced). **Slips are previews:** drawn on the laptop
by the platform's own slip composer (`composePartySlips`, composer 6) and the printers' own renderer
from the plan exactly as the POS read it, with each till code's station from the park's till menu
(`slip-preview.mts`); **nothing was sent to a printer**. Every name met is masked in the pictures;
the invented parties hold only ZZ TEST data.

**Money.** No payment of any kind was taken, at any station: no cash, no transfer, no card, no QR, no
link. The till only read the party page (its `settle/preview` quote writes nothing). **฿0 recorded on
staging.** No message was sent to anyone; Close Day was not touched.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| Before | An older party of the park, stored before today (Central Floresta, 8 Dec, a set menu of 13 lines; names masked), read on the POS party page before the release | Its Kitchen plan card and the plan the POS read (no adults' mode key) recorded by fingerprint | (in p09) |
| 1 | The invented party "ZZ TEST SCRUM-1097 adults" made at Central Floresta on 12 Dec, 14:00–17:00, with "Birthday package, Central Floresta" (10 kids, 4 adults included) and the kids' set menu "Birthday set menu, Central Floresta" for the family to answer; the adults' food not sent | The BEO stores "not chosen" (`unset`), no steps stamp | |
| 2 | **Not chosen**: the POS party page and the kitchen slip | The amber note "Adults' food not chosen yet: ask the birthday manager" on the Kitchen plan card; the same words under Room and Children on the kitchen slip; no adults' time | `p01-not-chosen-pos-and-slip.png` |
| 3 | **Own**: the record's Food & Drinks window, Own menu, Pad Thai picked from the park's POS menu (CF-42, ฿280), count 4, served 15:30, one Save | Saved 200: mode Own, the switch on, the adults' list holds Pad Thai × 4 only | `p02-food-window-own-pad-thai.png` |
| 4 | The POS party page and the kitchen slip, Own | "Pad Thai · adults ×4" and the adults' food time 15:30 on the card; "4× Pad Thai, adults only" on the slip; no warning | `p03-own-pad-thai-pos-and-slip.png` |
| 5 | The record's Food & Drinks part beside the POS party page's bill | Record: "Adults' preorder · 1 dish, 4 portions · ฿1,120 (POS prices)"; the POS billing answer `adultsPreorder` {1 line, 4 portions, 112000 satang}; the POS party page: package ฿20,900, **Add-ons and extras ฿1,120**, total ฿22,020. The record's figure is the POS's, and the only extra on the bill | `p04-own-preorder-pos-total.png` |
| 6 | **The family answers** the kids' set menu on its own page (the menu link opened with no sign-in; invented choices: Margherita, Chicken schnitzel, Waffles, Veggie, Juice), while the adults' food is Own with Pad Thai × 4 (the plan's D7 case) | "Selections Received!"; the kids' list holds the eight set-menu lines; **the adults' list is exactly what it was** (Pad Thai × 4, the same line id; no set-menu line in it); the POS marks the set dishes "kids only" and Pad Thai "adults"; the slip the same | `p05-family-answered-adults-unchanged.png` |
| 7 | **Same as kids** (window, one Save) | The card lists the kids' dishes without "kids only" marks, with the adults' food time 15:30; no Pad Thai; the slip prints the kids' dishes for everyone and nothing of the adults' own | `p06-same-as-kids-pos-and-slip.png` |
| 8 | **No adults' food** (window, one Save) | The card says "Adults' food · No adults' food" where the time was; the slip prints nothing for the adults | `p07-no-adults-food-pos-and-slip.png` |
| 9 | The review's third finding: a second invented party "ZZ TEST SCRUM-1097 no food" with "Kitchen required" off and only an own cake (stored "not chosen") | The POS reads `same`: no warning on the card or the slip (cake only) | `p08-kitchen-off-no-warning-pos-and-slip.png` |
| 10 | The older party again, after the release | The plan the POS reads is the same as before key for key (it now also says `adultsMode: same`); the Kitchen plan card's text is identical (fingerprint `b1510a10af858b35` before and after); its slips draw the same (`3b8eb8697d119610`, see the note on 08b) | `p09-older-party-before-after.png` |
| 11 | Clean-up | Both invented parties deleted (204, read back 404); nothing named for this proof left; the record switch at Central Floresta as found | |

**Found by this proof and fixed (go round again).** The party page's "not chosen" note was pale
amber (`text-amber-300`) on the light theme the staff account uses on staging, hard to read on the
cream card. Fixed on the lane with a test that failed first (`apps/pos/test/s1097-adults-food.test.ts`
pins `text-amber-800` for the light theme and `dark:text-amber-300` for the dark, on the party page's
note and on the edit form's line, as the till's other amber notes for staff); commit `24071b83c`;
the till released again; step 2 read again on the new release in a fresh browser (the first browser
still ran the previous release from its service worker's cache: `steps/00f-till-fresh.js`). `p01` is
the reading after the fix.

**Harness changes made during the run** (each a step file, recorded in the receipt): `00e` waits for
the Kitchen plan card to show the plan before reading it (the first reading caught the card while
the page was still reading the plan); `06b` draws a three-part picture on a wider page; `08b` draws
the older party's two slip previews again with the same station map (the "before" preview was drawn
in attempt-01 before the till menu was read, so its one line with a till code on the menu, "7
balloons", was marked "not on the till menu" for that reason alone; drawn with the same map, before
and after are identical). The "before" picture of the older party masks more than the "after" one
(the package line and the Included box): each session masks every word of every name it has met,
and the first had met more.

**Noted, not changed (by the plan).** On the kitchen slip, Same as kids and No adults' food read
alike (the kids' dishes, nothing of the adults'); the party page tells them apart ("Adults' food
15:30" or "No adults' food"), and the Staff BEO and Kitchen sheet print "Same as kids" in one line
(story F). The slips' wording waits on the operations lead (story L, D15).
