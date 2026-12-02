# SCRUM-1101, the new party's steps, looked at locally (not staging)

2 December 2026, on the lane `lane/beo-i-steps-1101-20261202`. The BEO record built for the browser
from the lane's own source, every answer local and invented (`look.mjs`: an invented ZZ TEST party
whose steps are open, no package, the record's own fonts), taken in Chrome and set beside
`docs/progress/plans/beo-redesign-20261130/boards/B-NewParty.dc.html`. Nothing here is from staging,
and no real name, phone number or email is in any picture.

| Picture | What it shows |
|---|---|
| `1440-event.png` … `1440-review.png` | every step at the board's own size (1440 × 1000): Event, Food & Drinks' five parts, Programme, Notes, Review |
| `1180-event.png`, `1180-food-kids.png` | a landscape tablet: the stepper 256, the step, the summary 240 |
| `820-event.png`, `820-food-kids.png`, `820-review.png` | an upright tablet: the steps a strip, the facts a row, the step in one column |
| `390-phone.png` | a phone opens the record, never the steps (D3) |
| `boxes.json` | the measured boxes of each picture |

Measured at 1440 against the board: the frame 16 in from each edge (1408 wide), the header 96 high, the
stepper 280, the step's column 840 with its fields 640 wide from x 396, the footer 80 high at y 904, the
summary 288. No page sideways scroll at any width; no error on any page.

Run again: `node look.mjs <worktree> <out folder>` (esbuild from the HR app, Playwright from `apps/pos`,
the local Chrome).
