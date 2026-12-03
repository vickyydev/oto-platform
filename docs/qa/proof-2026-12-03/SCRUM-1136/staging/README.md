# SCRUM-1136, the time picker on the BEO windows and steps, on staging

3 December 2026, 21:58 to 22:05 Bangkok. oto-app-staging ran `7dd9ae89388ec3d253bb7b051939dcd4357e9ed0`
(deploy `dep-dc8nr6vavr4c73c9snn0`, live 14:36 UTC; the HR app's own runtime answered that commit when the
harness signed in, and it holds every commit of the ticket). Signed in through the launcher as the staging
administrator; the till read at the invented till "ZZ TEST SCRUM-718 path". One invented party, "ZZ TEST
SCRUM-1136 times", at Central Floresta on Thursday 17 December 2026, made for this proof and deleted at the
end (read back 404). **Nothing was paid, sent or printed.** The till's party page makes its own settle
preview read (`POST /api/parties/:id/settle/preview`); nothing was settled. No real name, phone number or
email is in any picture (every name met is masked; the party's names are invented).

`driver.mjs` is the harness (the SCRUM-1132 one, its paper and slip readers left out, Playwright's own
headless browser because the laptop was short of memory); `steps/` are the steps it ran, in order;
`attempt-01/receipt.json` holds every read and every write, with the status each answered.

| Picture | What it shows |
|---|---|
| `attempt-01/p01-step-event-end-picker.png` | A new party's Event step (1440 × 1000): the End box's clock button opened the picker inside the record. It shows Hour 00 to 23 and Minute in 5-minute steps, 24-hour with no AM/PM, the end's 17:00 marked and Clear (the end may stay empty). 17 then 30 set 17:30; **Next saved the Event part and the BEO then held end 17:30.** |
| `attempt-01/p02-food-kids-served-picker.png` | Edit Food & Drinks (1440): the kids' Served box was empty, so the picker opened at the party's start hour (14 marked, no minute). Hour 14 is chosen and the panel stays open for the minute. The panel sits inside the window, over the column beside it, with Clear. |
| `attempt-01/p03-food-picked-cleared-typed.png` | The same window before Save. The kids' Served time 14:45 (14 then 45) and Ready by 13:30 were picked. The cake's 16:00 was **typed the old way**: "1600" then Tab reads 16:00, no panel opened, and Tab went on to the cake's clock button. The header says "Unsaved changes". The bar's 14:30 was cleared with the panel's Clear (above, out of this view). The slips time (in the window's ⋯) has **no Clear**; Escape closed its panel with 11:00 unchanged, and the window stayed open. |
| `attempt-01/p08-record-and-pos-read-back.png` | Read only, after that one Save. The record's Food & Drinks part shows kids served 14:45, setup ready by 13:30, cake 16:00 and the bar with no time. **The POS's Kitchen plan card for 17 Dec shows Kids' food 14:45 and the own cake at 16:00.** The POS plan carries no setup ready-by, so 13:30 appears only in the record. |
| `attempt-01/p04-programme-row-picker.png` | Edit Programme (1440), after a first Save. "Add to the programme" was given a picked time: its panel has **no Clear**, 16 then 20, named "ZZ TEST Bubble show", Add, Save, read back "16:20 ZZ TEST Bubble show". The window was opened again and that row's own clock button opened its picker over the rows below (16:20 marked, Clear because an activity's time may be emptied). 16 then 35 moved the row; Save read back "16:35 ZZ TEST Bubble show". |
| `attempt-01/p05-event-start-picked-move-question.png` | Edit Event (1440): the Start's picker (no Clear, the start is required), 15 then 00. The window asks **"The start moved from 14:00 to 15:00. Move the whole plan by +60 min?"**. The page counted every time this question was put on the screen: **once**. That count covered the choice, the focus coming back to the box, and the box being left afterwards. Move all, then Save. |
| `attempt-01/p06-820-touch-kids-served-picker.png` | An upright **touch** tablet (820 × 1180, a touch screen): a **tap on the box** opened the picker inside the window with the focus on its hour, not in the box, so no keypad opened. Taps on 15 and 50 set 15:50, closed the panel and left the focus on the clock button. Save sent `kids.foodTime` 15:50 and the BEO held it. |
| `attempt-01/p07-390-phone-record.png` | A phone (390 × 844): the record's phone layout. The Event part reads 15:00 to 18:30 after the move and says "Event is changed on a tablet or computer." Every part was opened on the phone and counted: **0 time boxes, 0 clock buttons**, and no page wider than the screen. A phone has no time to pick, as before. |

**What each Save sent and what the BEO then held** (from `receipt.json`):

- Event step, Next: `PUT …/beo/parts/event` 200, end 17:30.
- Food & Drinks: `PUT …/beo/parts/food` 200, body `{ version, kids: { foodTime: "14:45" }, bar: { serviceTime: null }, setup: { readyBy: "13:30" }, cake: { time: "16:00" } }`. That is the body typing those times gives. The slips time was not sent (unchanged). No bill question was asked.
- Programme: `PUT …/beo/programme` 200 twice (the new moment at 16:20, then its row at 16:35).
- Event: `PUT …/beo/parts/event` 200 with `movePlan`. Afterwards the plan read 15:00 to 18:30, setup ready 14:30, kids served 15:45, cake 17:00, "ZZ TEST Bubble show" 17:35. Every time moved +60. The till's read then gave 15:00 to 18:30, and after the touch Save its card read Kids' food 15:50 and the cake 17:00.
- Touch Food & Drinks: `PUT …/beo/parts/food` 200, `{ version, kids: { foodTime: "15:50" } }`.

**Every panel measured** (`receipt.json`):
- Hours 00 to 23 and minutes 00 to 55 in steps of 5, with no AM/PM (the browser ran in en-GB). 24-hour under a 12-hour device language is pinned by the jsdom check under en-US.
- Each panel was inside the window or record it belongs to (`beo-record` in the step, `beo-window-food`, `-programme`, `-event`).
- The focus was on the marked hour as each panel opened.
- No error on any page.

**Harness change during the run:** the first try of step 04 waited for the slips time on the open window, but it sits in the window's ⋯ options. The step now opens ⋯ first (`receipt.json` keeps the timeout). Nothing had been changed when it stopped.

Run again: `PROOF_WORK=<scratch folder> PROOF_DAY=<yyyy-mm-dd> node driver.mjs attempt-NN <full sha>`, then post each
step with `bash steps/run.sh steps/<step>.js` (05 once with `S.posPic` set), then `curl http://127.0.0.1:48136/STOP`.
