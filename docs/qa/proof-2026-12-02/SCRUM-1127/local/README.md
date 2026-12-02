# SCRUM-1127, parts 1 and 2: the programme's colours and three small fixes, looked at locally

2 December 2026. Not a staging proof. The pictures are the HR app's own BEO record, built for the
browser (esbuild) with the app's own style sheet (Tailwind) and the record's fonts, shown in Chrome
(Playwright). Every answer was local and invented: the "ZZ TEST Mila turns 6" party, its programme
made by the server's own builder of the one list (`buildBeoProgramme`). Nothing was sent anywhere; the
page's only write (the Save in p3) was answered locally with "Changed by ZZ TEST Host B at 15:40".
See PART_ROUTES.md section 18.4.

The invented party: 13:30 Setup ready, 14:00 Guests arrive (with words), 14:45 food and drinks as one
row, 15:00 ZZ TEST Magician (an outside company), 15:30 Adults' menu, 15:45 ZZ TEST Bubble Show (on the
POS bill, ฿1,500), 16:00 Cake moment, 16:00 an older typed "Birthday cake" (a likely repeat), 16:20 ZZ
TEST Treasure hunt (2 × ZZ TEST Animator), 16:40 an activity with no name, 17:00 Party ends, and ZZ TEST
Face painting with no time. Money: the POS's quote ฿1,250,000, no deposit, the newest payment link
expired.

| Picture | What it shows |
|---|---|
| `p1-1440-programme-part.png` | The Programme part at 1440 × 900: "Not on the POS bill" neutral, "On the POS bill ฿1,500" green, "Looks like a repeat of "Cake moment"" amber, "Name not set" and "Time not set" amber, each a chip inside its line; rows the BEO makes quiet with their small icon; times in strong ink, Party ends plain; "2 × ZZ TEST Animator" its count in strong ink |
| `p2-1440-window-repeat-and-same-moment.png` | The Programme window: the row chips (amber "Not set" leading its line), the chosen typed row's "Looks like a repeat … Both are printed until one is removed." as an amber note box with Keep both and Remove this one; "Birthday cake" at 16:00 offered as "This is already "Cake moment" at 16:00. Add your words to it?", an amber note box, its two answers as they are |
| `p3-1440-window-changed-banner.png` | A Save refused "Changed by ZZ TEST Host B at 15:40": the amber banner across the window with Load the newest |
| `p4-1024-window-rows.png` | The window at 1024 × 768: a chip too long for its row cuts its own words and keeps its edge; every row 50 high |
| `p5-820-food-window-set-menu-banner.png` | The Food & Drinks window at 820 × 1180: the set-menu banner amber (waiting for the family's choices) across the whole row, "Send the menu link" inside the tint |
| `p6-390-money-link-expired-large-figure.png` | Money on a phone (390 × 844): "฿1,250,000" whole; the expired link says "Press "Ask for the deposit by link" to send a fresh one.", the name of the button under it |

**Measured** (the harness read each element's box): every window row 50 px high at 1440, 1024 and 820,
the same as main's code with the same party (measured before the change, then after); the window's
body the same height at each width (at 820 it does not scroll, before or after); no chip cut by its box;
no page wider than its screen. In the part, the two activity rows that now carry "Name not set" and
"Time not set" gained that line (36 to 54 px at 1440 and 390); no other row changed. The ฿1,250,000
chip is 112 px wide here; the figure column is now at least 120 px and grows with its figure
(`minmax(120px, max-content)`) where before it stopped at 120.

**Fixed after looking:** at 1024 a chip at the end of a cut row lost its right edge with the line's
ellipsis; a chip in a window row now cuts its own words and keeps its edge.
