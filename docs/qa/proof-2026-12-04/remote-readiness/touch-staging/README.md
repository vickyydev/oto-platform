# Touching Back after a shop payment refusal

On staging POS `c88c9156e`, the visible centre of Back hit the overlapping refusal panel at 1280×760, 1024×768 and 390×844. It reached the button at 1440×900. On POS `4f06a375f748b8da5fb6192eff0591ca9bea24a6`, an actual Chromium touch at the centre worked at all four sizes. The backend remained `c88c9156e6b01cb9d6b16397f3f367d648d615db`. These checks used emulated touch and simulated printers.

| Viewport | Receipt at the winning till | Losing cashier |
| --- | --- | --- |
| 1280×760 | XSE-000002 | Returned to basket and removed the strap |
| 1024×768 | XSE-000003 | Returned to basket and removed the strap |
| 390×844 | XSW-000001 | Returned to basket and removed the strap |
| 1440×900 | XSE-000004 | Returned to basket and removed the strap |

Each race began with one unit for sale and ended with zero. Each winner collected ฿120. All four losing tills had zero payment attempts, receipts and print jobs. The tests used two independent sessions for one scoped reception identity. Jira confirmed SCRUM-1172 at Deployed with comment 15800 and an inspected staging screenshot. [Native screenshot](four-sizes.png) · [Four receipts and hit tests](touch-results.json) · [Jira readback](jira.json)

## Display handover

An immediate repeat exposed a difference between the fixture and the cashier workflow. Ending a fixture session by posting directly to the sign-out endpoint omitted the display lease. In the timed repeat, the cashier’s item appeared on the new paired guest screen after 59.639 seconds. The holder’s lease lasts 60 seconds. The second till’s item appeared in 511 milliseconds during the same run.

On the same software, the first cashier entered and removed a shop item. The guest saw the updates in 765 and 227 milliseconds. The cashier used **Lock → Sign out and hand over the till**. The server received the current lease and ended that session. A new reception browser took over the same station with the same paired guest screen. The guest saw its item in 418 milliseconds and its removal in 222 milliseconds. The replacement also handed the lease back. No sale, tender or stock change was made in this control. Timings are individual observations at this virtual park. [Measured handover](display-handover.json)

The two virtual tills, both boxes and their 14 emulated devices were archived. Zero guest display credentials remained active. The temporary reception assignment was removed and the existing assignments were verified. [Fleet cleanup](fleet-cleanup.json) · [Grant cleanup](grant-cleanup.json)
