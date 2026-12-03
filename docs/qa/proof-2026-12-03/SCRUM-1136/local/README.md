# SCRUM-1136, the time picker on the BEO windows and steps, looked at locally (not staging)

3 December 2026, on the lane `lane/beo-time-picker-1136-20261203`. The HR app's own BEO record, built
for the browser from the lane's source (`look.mjs`: esbuild from the HR app, the record's own style
sheet and fonts, Playwright from `apps/pos`, the local Chrome), every answer local and invented: the
"ZZ TEST Mila turns 6" party at 14:00 to 17:00 with a kids' menu at 14:45, adults' at 15:30, the bar at
14:30, setup ready by 13:30, a cake at 16:00, and two invented activities. Nothing was sent anywhere,
nothing was paid, sent or printed, and no real name, phone number or email is in any picture.

| Picture | What it shows |
|---|---|
| `1440-food-served.png` | Edit Food & Drinks at 1440 × 900: the kids' Served box (88 × 44, its clock button inside at the right, open), the panel under it inside the window and over the column beside it: Hour and Minute, 24-hour, the value 14:45 marked and scrolled into view, Clear (a served time may stay empty) |
| `1440-food-cake-at-foot.png` | The cake's box brought to the foot of the window's scrolling body: the panel flips above the box, shifted left to stay 8 px inside the window; not cut by the body |
| `1440-event-start-keyboard.png` | Edit Event, from the keyboard: Tab from the Start box to its clock button, Enter, ArrowDown twice: the focus ring on 16, the value's 14 still marked; no Clear (the start is required) |
| `1440-programme-row.png` | Edit Programme: the Cake moment's time box (a row the BEO makes, so no Clear) open over the rows below it; every row still 50 high |
| `1440-step-event-end.png` | A new party's Event step at 1440 × 1000: the End box's panel drawn inside the record, over the step's own scrolling column, with Clear (the end may stay empty) |
| `820-food-served.png` | An upright tablet (820 × 1180): the adults' Served box's panel inside the window, aligned to the box and shifted to stay inside the window's edge |
| `1440-food-scrolled-away.png` | The kids' Served panel open, then the window's body scrolled: by 40 px, and the panel followed its box (498 → 458); then to the end, the box out of the body's view, and the panel closed with the time unchanged (14:45) |
| `boxes.json` | The measured boxes of all 15 shots the harness takes (9 more than kept here: 1440 the new moment's time and a wrong time typed; 1024 the setup's Ready by at the foot and the Event step; 820 the Event window's end, an activity's time and the Event step; 390 the phone), and `replays` (below) |

Measured in every shot: the time box 88 × 44 before and after the panel opened (as the typed box was);
the panel wholly inside its window (`layerIs`: `beo-window-food`, `-event`, `-programme`; in a step
`beo-record`) and the screen, and drawn on top (`onTop`: the point near each corner of the panel is the
panel, not the body, the footer or the scrim); the marked hour inside its
column's visible part; the focus on the marked hour as it opens (the hour moved to from the keyboard);
the Programme window's rows 50 high; no page wider than its screen; no error on any page. The panel
flipped above its box at the foot of a body (the cake at 1440, the Ready by at 1024, the new moment's time
at 1440, which sits near the window's foot) and opened below everywhere else.

At 390 (a phone) there is no time box to pick: a phone opens only the allergy's and the kitchen notes'
sheets (D3), and a new party's steps never open on a phone, so the phone layout is unchanged.

**Looked at and left:** the box's digits sit centred in the room left of the button (4 px from the left
edge, the button 28 px wide inside the border); "14:45" and "25:00" (a wrong time, the window's 2 px mark)
fit with room to spare. An empty box opens at the party's start with that hour marked, setting nothing
until a minute (or an hour, then a minute) is chosen; the new moment's box keeps its placeholder "15:00".

**The review's pass (same day).** The first `boxes.json` measured "inside its window" against the panel
itself (the panel is a dialog too, so `closest('[role="dialog"]')` found the panel); the harness now
measures against the window holding the panel's wrapper, and every shot is inside it and on top. It also
replays, on this build in Chrome, the earlier staging proofs' steps that type into these boxes
(`replays` in `boxes.json`): SCRUM-1095's start filled and left asks "The start moved from 14:00 to
15:00. Move the whole plan by +60 min?" once; SCRUM-1101's end filled reads 17:30 and its Ready by filled
then Tab reads 14:30; SCRUM-1132's adults' time filled and left reads 15:45 and the part says "Changed";
SCRUM-1096's new moment at 16:00 makes the same-moment offer; "1745" typed then Tab reads 17:45. Each box
keeps its tag, id, aria-label, placeholder, inputmode and class, and no picker opens. One difference: Tab
from a box now reaches its clock button before the next field (the keyboard's way to the picker). On an
upright touch tablet (820 × 1180, touch): a tap on the box opens the picker with the focus on its hour,
not in the box (no keypad); a choice by touch sets 16:10, closes it and leaves the focus on the clock
button; a tap on the box while it is open types (the box has the focus).

Run again: `node look.mjs <worktree> <out folder>`.
