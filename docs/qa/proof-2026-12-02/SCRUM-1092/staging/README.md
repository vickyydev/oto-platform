# SCRUM-1092 staging proof, 2 December 2026

Today's BEO editor makes no duplicate timeline rows. Proved on oto-app-staging running
`e1b8434e5b0ff36276bfaa28b10f2bb0598695f1` (the app's own runtime answer, read before any
step; it contains the story's four commits).

How: `driver.mjs` signed in through the launcher as the staging admin (credentials only
through `need()`), opened the HR app in Chrome (Playwright) and took the steps in `steps/`
one at a time, each looked at before the next. Every request the page made to the party's
timeline route was logged (method and status only) in `attempt-01/receipt.json`. Pictures
mask the signed-in account's names and the person named on any timeline row.

The party: the plan's invented party did not exist on staging, so it was made for this proof
(`steps/01d-create.js`): "ZZ TEST Mila turns 6", Saturday 12 December 2026, 14:00 to 17:00,
Central Floresta, ZZ TEST names only, no money, no phone number, no message. It stays on
staging for the later stories.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 0 | BEO opened from Events, Entertainment & Program, Other timed steps | no typed steps; the saved timeline holds only "Guests arrive" | `p0-before-other-steps.png` |
| 1 | Add Step, typed "ZZ TEST Bubble show 1092", pressed Enter | one row with those words, one empty row for the next step; 1 POST; 1 stored row | `p1-enter-one-row.png` |
| 2 | Changed that row with Enter, then again by clicking away | still one row ("… edited again"); 2 PATCH, 0 POST; 1 stored row | `p2-edit-same-row.png` |
| 3 | AI Fill on a pasted ZZ TEST message with two timed steps; the review's "Load into Editor instead"; Load into Editor pressed twice fast | the two steps stored once each: 2 POST (not 4); 3 stored rows | `p3a-load-1-preview.png`, `p3b-after-load-1.png` |
| 4 | The same message again, AI Fill gave the same two steps; Load into Editor | 0 POST; still 3 stored rows; no new row on screen | `p4a-load-2-preview.png`, `p4b-after-load-2.png` |
| 5 | Editor closed with no Save; the three test rows deleted; BEO opened again | no typed steps, as at step 0; the party's own fields unchanged | `p5-after-cleanup.png` |

Seen beside the story, not changed by it: the "0 steps" count beside "Other timed steps"
stayed at 0 while rows were added in the open editor (it counts the BEO as the editor loaded
it, `beo-event-editor.tsx`, the `badge-other-steps` chip). Noted for story D's programme work.
