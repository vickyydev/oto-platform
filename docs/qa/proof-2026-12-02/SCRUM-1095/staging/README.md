# SCRUM-1095 staging proof, 2 December 2026

Story C of the BEO redesign: each part of the record has its own edit window with one Save (Event,
Food & Drinks, Notes; on a phone the allergy, kitchen notes and notes sheets), a device draft,
"Save first?" before anything leaves the saved BEO, and More's Rename, Change park and Archive.
Proved on oto-app-staging running `8febf4dee247eefb1a88737209ad1419ee8cec58` (the app's own runtime
answer, read before any step; the head of the story's 32 commits on main). Release: deploy
`dep-dc800igm7kps73f87kig`, live at 11:29 UTC (18:29 at the park); no migration in this story.
Central Floresta has the `beo_record_view` switch on (left on since SCRUM-1094).

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only
through `need()`) and drove the HR app in Chrome (Playwright); step (b) opened a second signed-in
session of the same login in its own browser context. The till was signed in on its own origin with
the same admin at the invented till "ZZ TEST SCRUM-718 path" (no devices: read in step 07b, so
nothing it rang up could print anywhere). Steps are in `steps/`, sent one at a time and looked at
before the next; `attempt-01/receipt.json` holds what each step read and every write the pages
made. Every staff or account name met is blacked out where it is written ("Changed by ████ at
18:30") or masked; the events list behind the record and the account corner are hidden. No real
person's name, phone number or email is in a picture or in the receipt. The slip preview is drawn
on the laptop by `slip-preview.mts` with the platform's own slip composer and printer renderer from
the plan the POS read (as SCRUM-1098's proof did): nothing was sent to a printer.

**The party.** An invented party "ZZ TEST SCRUM-1095 windows" at Central Floresta, Sat 12 Dec
2026, 14:00 to 17:00, 10 kids and 6 adults, with the park's "Birthday package, Central Floresta"
and the park's "Birthday set menu, Central Floresta" (its Pizza choice holds Margherita, set to 2),
setup 13:30, bar 14:30, kids' food 14:45, an own cake at 16:00 and one activity, Magician at 15:00
by an outside company (step 02, through the part routes and the programme's route).

| Step | What was done | What was seen | Pictures |
|---|---|---|---|
| a | Food & Drinks' Edit; Margherita's count typed from 2 to 3; Save | The Save sent `{ version, kids }` only and changed the kitchen plan alone; toast "Saved. The POS uses this plan now."; the record reads "Margherita × 3"; the BEO holds 3; the POS party page's Kitchen plan card reads "Pizza · Margherita ×3"; the kitchen slip drawn from the plan the POS read prints "3× Pizza: Margherita" | `p01-food-window-margherita-3.png`, `p02-record-food-after-save.png`, `p03-pos-party-page-a.png`, `p04-slip-preview-a-kitchen.png` |
| b | Food & Drinks open in two sessions; the first typed a kitchen note and saved; the second typed its own and saved | First: 200. Second: 409 `BEO_PART_CHANGED`, the window says "Changed by ████ at 18:30. Nothing was saved; your changes are still here." with Load the newest; the stored note is the first one's; the second's typing still in its box. Load the newest: "The newest Food & Drinks is loaded, with your changes on top: kitchen notes. Check them, then Save."; its Save 200 | `p05-second-window-refused.png`, `p06-second-window-loaded-newest.png` |
| c | Notes' Edit; words typed; the page reloaded with no Save | The record opens with the Notes window again and "Restore your unsaved changes from 18:30?"; Restore puts the words back; Save 200; the device's copy is gone (0 drafts kept) and a second reload offers nothing; the Notes part shows the saved words | `p07-reload-offers-the-draft.png`, `p08-draft-restored.png`, `p09-after-save-and-reload.png` |
| d | Event's Edit; start 14:00 → 15:00 | "The start moved from 14:00 to 15:00. Move the whole plan by +60 min?" (Move all · Only the start); Move all moves the end to 18:00 in the window ("The whole plan moved by +60 min. Save to keep it."); the Save sent `movePlan: { minutes: 60 }`. Read before and after: start 14:00→15:00, end 17:00→18:00, setup 13:30→14:30, bar 14:30→15:30, cake 16:00→17:00, and every programme row +60 (Setup ready, Guests arrive, Drinks, Kids' menu served 14:45→15:45, Magician 15:00→16:00, Cake moment, Party ends). The slips time stays 11:00 (PART_ROUTES 16.4) | `p10-programme-before-move.png`, `p11-event-window-move-question.png`, `p12-event-window-move-all.png`, `p13-programme-after-move.png` |
| e1 | Food & Drinks: "+ Add a dish", "fries", the match "French fries ฿175" tapped, two of it, Save | The dish takes the POS's name, code and price ("Extra · ฿175 each on the POS"); no bill question before the party is settled (the POS answered "Items remain in the plan until the main party is settled."); the POS's quote went from ฿21,900 to ฿22,250 | `p14-food-window-extra-added.png` |
| e2 | The POS, at the invented till: Settle party; socks given set to 0 (so no pairs leave the staging shelf); Confirm · ฿22,250; Cash; Confirm Payment Received | Settled, receipt Z718-000008, cash, no card, QR or payment link. The POS then reads the party as settled (`state: sale`), French fries 2 billed and 2 paid | `p15-pos-settle-party-form.png`, `p15b-pos-settle-party-form-no-socks.png`, `p16-pos-settle-cash-chosen.png`, `p17-pos-party-settled-cash.png` |
| e3 | Food & Drinks on the settled party: French fries typed from 2 to 1 | Under the dish "2 paid at the POS"; the lower count is refused under the row, "Already billed and paid: this item cannot be reduced or removed. French fries: 2 billed and paid at the POS.", and the count goes back to 2 | `p18-food-window-paid-line-refused.png` |
| e4 | One more French fries (food added), Save | The window asks today's question first: "Save the BEO and bill newly added priced items to this same party if its main receipt is already paid? …" (Save and bill · Cancel); Cancel sends nothing ("Save cancelled before billing. Your changes are still here."); the stored count stays 2. The window was then closed with "Close without saving", which drops the device's copy | `p19-food-window-bill-question.png`, `p20-food-window-bill-cancelled.png` |
| f | The Event window at 820 × 1180; the notes sheet at 390 × 844 | 820: the window 16 in from each edge, 788 × 1148, Save in its footer, the settled-party note under the add-ons; 390: "Edit the notes" from 48 to the foot, Save in its footer. Both closed with nothing changed | `p21-event-window-820.png`, `p22-notes-sheet-390.png` |
| g | An invented party "ZZ TEST SCRUM-1095 Chalong side sheet" at Robinson Chalong (switch off) opened with `?beo=<id>` | Today's side sheet, no record, no window, no part route called | `p23-other-park-side-sheet.png` |
| clean-up | | The Chalong party deleted (204, read back 404). The windows party is **archived, not deleted**: it carries the staging cash sale Z718-000008, and the HR app's delete does not ask the POS, so deleting it would leave that sale naming a party that no longer exists; archived, it is off the Events page and the party slip job leaves it alone. The ZZ TEST Mila party read back exactly as found (part versions, steps stamp, allergy); the switch names Central Floresta only, as found | |

**Writes made by this proof.** On the HR app: the two invented parties (made, the windows party's
parts saved through its windows, the Chalong party deleted, the windows party archived). On the
till: the station chosen for the session, heartbeats, settle previews, one settlement and its
finalise in cash (receipt Z718-000008, ฿22,250, at the invented till "ZZ TEST SCRUM-718 path"). No
payment link, card or QR; no message; no Close Day; nothing voided or refunded; nothing printed.

**Seen and left as built.** The tint of a window's banner that carries a button (the refusal with
Load the newest, the bill question) stops short of the window's right edge on a wide screen; the
banner without a button spans it. A look item for the next lane on the same frame (D4).
