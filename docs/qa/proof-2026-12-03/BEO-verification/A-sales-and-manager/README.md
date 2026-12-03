# BEO verification A: the HR app's BEO as the sales team and a manager use it (3 December 2026)

A test pass on staging, one continuous story the way a birthday manager's week goes. Nothing was
built, fixed or landed but this report. Every answer below is from what was done and seen on staging
in this pass (11:47 to 12:27 UTC), never from an earlier proof.

**Staging commits, read at the start and again at the end (unchanged):**

| Service | Start | End |
|---|---|---|
| oto-app-staging (the HR app's own runtime answer, read in the app at start and end) | `09729957ab4e3f3dcc13cbac606f5b2d3e553c67` | `09729957ab4e3f3dcc13cbac606f5b2d3e553c67` |
| oto-api-staging | `09729957ab4e3f3dcc13cbac606f5b2d3e553c67` | same |
| oto-launcher-staging | `a021fc6690907fd038556e9a6ec3499ae787a757` | same |
| oto-pos-web-staging, oto-pos-staging, oto-console-staging | `2efde1a49267e1aa5d4011ee9d1865c67399ba17` | same |

**How.** `driver.mjs` holds one Chrome (Playwright); the steps in `steps/` were sent one at a time and
each answer read before the next. The administrator signed in by typing on the launcher's sign-in page
(credentials only through `need()`). Safety nets on every browser context: a request to any send path
(menu link, deposit request, resend, inbox sends, messages, print jobs) is aborted before it leaves;
during the read-only steps every request that is not a read is aborted too. Over the whole pass one
request was aborted (the message log a Copy writes, on the invented 28 Nov party, step 21) and no send
path was ever requested. The POS was never opened. Pictures mask every staff name the app knows, every
"To" line and every message of a real family.

**Checklist.** Built from `TRACEABILITY.md`'s request rows that name a built story, `BUILD_PLAN.md`,
`PART_ROUTES.md` sections 14 to 25 and the rulings SCRUM-1116, 1127, 1128, 1129, 1131, 1132, 1133 and
1061. Parks: Central Floresta (record switch on), Robinson Chalong (switch off; the switch was read
before and after and never touched).

**Counts:** 75 WORKS · 1 BROKEN · 5 NOT BUILT · 5 could not test (86 items).

| # | What the user does | Where (screen, park, width, role) | Plan reference | Answer | Picture |
|---|---|---|---|---|---|
| 1 | Asks for a set-up code for an invented number with no account: refused in words ("We can't find an account for this number…"), stays on the phone step, no code box | Launcher sign-in, 1440, signed out | SCRUM-1061 | WORKS | w01 |
| 2 | Asks for a reset code for the same number: the same words, phone step | Launcher sign-in, 1440 | SCRUM-1061 | WORKS | |
| 3 | The same set-up and reset on the till's lock screen: the same words, phone step, no "Code sent" | Web till lock screen, 1280 | SCRUM-1061 (till) | WORKS | |
| 4 | Signs in by typing phone and password; the OTO App tile opens the app signed in | Launcher, 1440, administrator | task step 1 | WORKS | |
| 5 | New Event asks the start time (empty), the kids and adults boxes empty, no deposit box | Events, Central Floresta, 1440, administrator | P19, P17, D37, PART_ROUTES 23.2 | WORKS | |
| 6 | Create with no start: "A party needs a start time", nothing sent | New Event, Central Floresta | PART_ROUTES 23.2 | WORKS | |
| 7 | Create "ZZ TEST VERIFY party A", Sat 19 Dec, 14:00: the steps open on "Step 1 of 4, Event" | New Event, Central Floresta | P18, P19, 23.1 to 23.3 | WORKS | |
| 8 | Event step: child and age, end, 12 kids 10 adults, the park's package ("10 kids + 4 adults", "2 kids and 6 adults beyond the package, priced at the POS"), room, booking name, expected +1 child +2 adults, socks; Next saves the Event part only | Steps, Central Floresta, 1440 | B03 to B08, R-04, 23.3 | WORKS | |
| 9 | Food step 1: allergy and kitchen notes; the summary's Allergy turns red with the words | Steps | B40, D8, BUILD_PLAN 4.6 | WORKS | |
| 10 | Food step 2: the package's set menu with its open choices, the served time, Pad Thai added from the POS menu × 3 | Steps | B11, M3b | WORKS | |
| 11 | Leaves for the Events list half way and comes back: the steps resume at the first step not done (Adults' food) | Steps | 23.3, BUILD_PLAN 4.7 | WORKS | |
| 12 | Reloads with unsaved typing (Own menu, Pad Thai × 4, served 15:30): "Restore your unsaved changes from 18:52?"; Restore puts it all back; the reload sent nothing | Steps, 1440 | P20, BUILD_PLAN 4.4 | WORKS | |
| 13 | Adults' Own menu starts empty: "nothing is copied from the kids'" | Steps | P11, B17, D6 | WORKS | |
| 14 | Bar 14:30 with Orange × 6 from the POS menu; Own cake 16:00 with a note; no cake price box | Steps | B19, B38, D12 | WORKS | |
| 15 | Setup: ready by 13:30, who sets up (a department), decoration, a task, setup notes; "Setup ready" becomes the programme's first row | Steps | B10, R-23 | WORKS | |
| 16 | Programme step: an outside company's show at 15:00 with a note: "Outside company · not on the POS bill" | Steps | P13, B22, D28, PART_ROUTES 18.4 | WORKS | |
| 17 | Types "Birthday cake" at 16:00, the cake's minute: "This is already "Cake moment" at 16:00. Add your words to it?" (amber); accepted: words on the Cake moment, no second row | Steps | B35, P12, D23 | WORKS | w02 |
| 18 | Notes step: requests, reminders, final message, each with who reads it | Steps | B26, P18, D5 | WORKS | |
| 19 | Review: every part with Change; Change on Notes opens it with "Back to Review" and saves Notes once; Finish (one POST) opens the record; opened again it is the record | Steps, Review | 23.3 | WORKS | |
| 20 | The record's header: name, date and times, "Birthday party [Upcoming]" green chip, Saved time; Print, More and ×, no Save | Record, Central Floresta, 1440 | BUILD_PLAN 4.2, PART_ROUTES 18.2, SCRUM-1116 | WORKS | w03 |
| 21 | The five facts: When and Guests neutral, Allergy red with its words, Deposit grey "No deposit · None taken yet", Still to pay amber ฿29,160 "From the POS at 18:56" | Record, 1440 | B03, B28, D31, SCRUM-1116 | WORKS | w03 |
| 22 | The part list: Event "1 open" (no party host, an amber "Not set"), Food & Drinks "5 open" until the set menu's choices were made then a tick, Programme and Notes ticks, Money, Family links | Record, 1440 | B01, PART_ROUTES 18.2 | WORKS | w03 |
| 23 | Reads every part: Event (allowance, guests beyond, "On arrival at the POS: +1 child · +2 adults expected · socks", "Printed, not sent to the POS"), Food & Drinks all on one screen with the adults' POS preorder ฿1,120, Programme in time order with grey rows naming their source and no Activities box, Notes with who reads each box, Money ("The POS holds the bill", "Take a deposit" at the POS), Family links | Record, 1440 | B04 to B10, B23, B26, B32, B44, P10, P22 | WORKS | |
| 24 | Event window: start 14:00 to 15:00 asks "Move the whole plan by +60 min? Setup, both menus, the bar, the cake, the shows and the end move with it."; Move all; one Save of Event: every time moved +60 (setup 14:30 … end 18:00) | Record, Event window, 1440 | D25, P20, PART_ROUTES 16.4 | WORKS | |
| 25 | Food & Drinks window: + twice (Pad Thai 3 to 5), the set menu's five open choices chosen for the family; one Save; "Saved. The POS uses this plan now." | Record, Food window, 1440 | B11, PART_ROUTES 16.7 | WORKS | |
| 26 | The bill question, read only, on the settled invented party "ZZ TEST SCRUM-1100 deposit": a priced dish added, Save asks "Save the BEO and bill newly added priced items…" before sending; Cancel; nothing sent, versions unchanged | Record, Food window, Central Floresta, 1440 | BUILD_PLAN 4.4 (`mayBillAtSave`), PART_ROUTES 16.7 | WORKS | w04 |
| 27 | Adds a dish not on the POS menu with its typed price (ZZ TEST unicorn cupcakes ฿120 × 12): "Extra · ฿120 each on the POS"; the POS breakdown charges ฿1,440 | Food window | P14, D10 | WORKS | |
| 28 | A dish's own serving time and kitchen note (Pad Thai at 16:15, "2 of them: no peanuts"): the Staff BEO prints it under "At 16:15" with the note indented | Food window, Staff BEO | B15, B18 | WORKS | |
| 29 | ⋯ "No food for this party": "Off: no food for this party. The kitchen gets no slip for it. The dishes are kept if you switch it back."; switched back before Save | Food window | R-15 | WORKS | |
| 30 | ⋯ Set menu changed to the ZZ TEST set that has kitchen names: both papers print kitchen names and portions with no slot labels (Hawaiian × 3, Chicken Fried Rice × 1, Adult Waffles × 2, Chicken Schnitzel × 2, Apple Juice × 2); the park's own set (no kitchen names yet) printed with its group labels, as R6 says | Food window, both papers | B12, B16, P1 to P4, D13, D14, R6 | WORKS (see observation O1) | |
| 31 | A likely repeat: an older-style typed "Drinks" at the bar's minute is marked amber "Looks like a repeat of "Drinks"" in the part; the window offers Keep both / Remove this one; removed, one Save | Record, Programme part and window | R-26, D24, PART_ROUTES 18.4 | WORKS | |
| 32 | Programme window: "Cake" at 17:00 offered as words on the Cake moment (amber); accepted; one PUT; "Birthday cake, Cake" on the Cake moment | Programme window | B35, P12, 18.4 | WORKS | |
| 33 | Notes window: a note with an amount shows "This note holds an amount. Whether an amount in a note prints on the Staff BEO is waiting for the owner's decision…"; Save | Notes window | B27, R-10 (built as waiting; the owner's decision is still open) | WORKS | |
| 34 | Two sessions on Notes: session B's Save refused "Changed by [name] at 19:03. Nothing was saved; your changes are still here.", Load the newest; A's note stored, B's not | Record, Notes window, two contexts, 1440 | P20, A3, PART_ROUTES 3 | WORKS | w05 |
| 35 | A second throwaway party by New Event: the steps' More has "Open as a record"; it opens as the record | Steps, More | BUILD_PLAN 4.7 | WORKS | |
| 36 | More → Rename: one Save through the Event part; the header shows the new name | Record, More | PART_ROUTES 16.11 | WORKS | |
| 37 | More → Change park: the parks with "(now)"; Robinson Chalong picked; Cancel: nothing sent, the party stays at Central Floresta | Record, More | 16.11, B45 | WORKS | |
| 38 | More → Archive…: "Archive this party? It leaves the Events calendar and board…"; Archive (one POST); the record closes, the party leaves the list; "Show archived events" lists it again | Record, More; Events list | 16.11 | WORKS | |
| 39 | More → AI Fill with invented chat C01 (English): Kids' food 14:45, Adults' food 16:30, Bar service 14:30 in their own fields; "Magician" (capital) 15:00 an Outside company activity with the rest in its note; the peanut allergy to the Allergies box; no other moments; not approved, parts unchanged | Record, More, AI Fill review, 1440 | P7, P23, B41, B43, PART_ROUTES 19 and 21.5, SCRUM-1127, SCRUM-1131 | WORKS | |
| 40 | AI Fill with invented chat C08 (Russian): "Фокусник" (capital) 16:00 outside; "Pinata" 16:30; the adults' own menu offered, not applied; not approved | AI Fill review | SCRUM-1131, P11 | WORKS | |
| 41 | Print (header), the Staff BEO: header facts, Party block, allergy band, Programme in time order (Time · Moment · Who · Note), Kitchen left with the kids' and adults' lists apart, "× n" on the right, no prices or badges, Setup / Bar / Entertainment / Cake / Notes on the right, kitchen notes under the allergy, placeholder-colours footer, one page | Staff BEO PDF (turned into a picture, never printed) | B13, B21, B29, B30, B34 to B38, B40, B47, P2, P5, D16, D19, PART_ROUTES 15.6 | WORKS | |
| 42 | The same dish in both sections: Pad Thai kids × 5 and adults × 4, two lines, on the Staff BEO, the Kitchen sheet and the record; the POS breakdown charges all 9 (฿2,520) | Both papers, record, Money | SCRUM-1132 | WORKS | w07 |
| 43 | The Staff BEO's Party block prints the Notes' reminders under "Extras on the bill:" | Staff BEO PDF | D5, B26; PART_ROUTES 16.15 (open LOW finding) | **BROKEN** | b01 |
| 44 | More → Print the kitchen sheet: large type, allergy band, kitchen notes, the kids', adults' and cake times, the two menus, no money, no bar (decision 15.8.3) | Kitchen sheet PDF | P5, V3, PART_ROUTES 15.7 | WORKS | w07 |
| 45 | Money → See the POS breakdown: the package, extra children and adults, the BEO's dishes and drinks at the POS's prices; Still to pay moves with the plan (฿29,160 to ฿31,160) | Record, Money | B33, P15, H4 | WORKS | |
| 46 | Money → Ask for the deposit by link, ฿1,000: "Send to the family?" with To, the amount chip and the message ("Payment link · made when you press Send" marked); Cancel; nothing sent | Invented 28 Nov party with a chat, read only, 1440 | SCRUM-1116 | WORKS | w06 |
| 47 | Family links → Send the menu link where the link is for another set menu: "Send a new menu link? … the choices they sent and the set-menu dishes on this BEO are cleared."; Cancel; nothing | Invented 28 Nov party, read only | PART_ROUTES 16.10 | WORKS | |
| 48 | Send the menu link where the link stands: "Send to the family?" with To and message (masked), Send and Cancel; Cancel; nothing sent | A park party of 12 Nov, read only | SCRUM-1116 | WORKS | |
| 49 | Copy the WhatsApp message: the message under "Nothing is sent. Copy it and paste it in the family's chat."; Copy copies it (party A); Copy the parent portal link and Copy the RSVP link copy their links | Family links | SCRUM-1116, B44 | WORKS | |
| 50 | Money with an expired link: "Link expired · ฿5,000" amber; "Press "Ask for the deposit by link" to send a fresh one" (the record's own button) | Invented 28 Nov party | SCRUM-1127 part 2, SCRUM-1129 point 2 | WORKS | |
| 51 | "Save first?": the Food window with a change, its Send the menu link asks "Save first? The menu link works from the saved BEO, so the family never gets an old plan…" Cancel · Save and continue; Cancel | Invented 28 Nov party, read only | C4, PART_ROUTES 16.10, P20 | WORKS | |
| 52 | While every window was open nothing left the page: 0 writes; versions, menu links and deposit states unchanged | Both chat parties | SCRUM-1116 | WORKS | |
| 53 | Day-of view (More): the same rows, words and order as the record's Programme | Day-of view, 1440 | D5, PART_ROUTES 21.1, R-07 | WORKS | |
| 54 | Day-of Add Step: typed, Enter, a click away: one POST, one stored row | Day-of view | P12, SCRUM-1092, 21.1 | WORKS | |
| 55 | Day-of tick on Setup ready: one complete call, ticked | Day-of view | 21.1 | WORKS | |
| 56 | Party Details, its "BEO" section: the record read only, the same 9 programme rows, no Edit, no Family links | /core/events/<id>, 1440 | B7, PART_ROUTES 14.8, 21.2 | WORKS | |
| 57 | Calendar preview: the same 9 rows with their words (no Activities text), "Deposit: No deposit yet · Still to pay: ฿29,720", as the record | Events calendar, December | B42, H5, 21.2 | WORKS | |
| 58 | The record at 1024: five facts whole, part list, Food & Drinks part and window, no sideways scroll | Record, 1024 | BUILD_PLAN 4.9, PART_ROUTES 16.13 | WORKS | |
| 59 | The record at 820: the same, facts at equal width, no sideways scroll | Record, 820 | 16.13 | WORKS | |
| 60 | A phone at 390: overview (facts, the allergy line with its pencil, "On a phone you can change the notes and the allergy. Menus and money are changed on a tablet or computer."), part pages (Food: allergy and kitchen notes editable; Notes: "Edit the notes"), the allergy editor opened, typed, cancelled; no sideways scroll | Record, 390 | D3, PART_ROUTES 14.8 | WORKS | w08 |
| 61 | Events calendar, December: the month totals show 2.6 s after opening (0.7 s after choosing the park); two batch reads (18 and 16 parties) answered by 2.4 s | Events, Central Floresta, 1440 | SCRUM-1129 | WORKS | |
| 62 | The month totals say "app estimate" where the POS cannot price a party | Events calendar | H5, R5 | WORKS | |
| 63 | Party A's card shows ฿29,720, the record's POS figure | Events list | H5 | WORKS | |
| 64 | New Event at Robinson Chalong as before: no start box, 10 children and 5 adults preset, no deposit box; Create makes the party and nothing of the record or the steps opens | Events, Robinson Chalong, 1440 | PART_ROUTES 23.2 (switch off) | WORKS | |
| 65 | The Chalong party opens in the older side sheet, never the record; its Party Details has no BEO record section | Events, Party Details | B7 switch | WORKS | |
| 66 | Older form's Billing: no typed deposit: "Cash or bank deposit? Take it at the POS with "Take a deposit". It shows here after." | Older form, Robinson Chalong | H5, P17, R-20 | WORKS | |
| 67 | Older form's AI Fill (C01): Magician 15:00 Outside company, times in their fields; not approved | Older form, Robinson Chalong | story G in every park | WORKS | |
| 68 | The programme there reads the one list (Party Details' timeline and the programme route agree) | Robinson Chalong | D5 | WORKS | |
| 69 | The older form's send window: Billing → Send the menu choice link opens the same "Send to the family?"; Cancel; nothing sent | Older form opened from a Central Floresta park party, read only | SCRUM-1116 ("every park") | WORKS | |
| 70 | The manager's menu: Daily Operations (Dashboard, Needs action, Today's attendance, Scheduling), Payroll → My Payslips only, Configuration → Branches | HR app, ZZ TEST manager, 1440 | SCRUM-1128, SCRUM-1133 | WORKS | w09 |
| 71 | My Payslips opens: its own empty list, "No locked payslips yet" | /payroll/me/payslips, manager | SCRUM-1128 | WORKS | w09 |
| 72 | Another payroll page by address (/payroll, /payroll/history): Access Denied | Manager | SCRUM-1128 | WORKS | |
| 73 | Branches: the one assigned branch with Kiosk URL (copied: that branch's kiosk address), QR and Staff Kiosk Setup; no Add Branch, edit, logo, delete or "Set up time clock" | /branches, manager | SCRUM-1133 | WORKS | w10 |
| 74 | A page the access limit closed (/contracts): Access Denied | Manager | SCRUM-1115, SCRUM-1133 | WORKS | |
| 75 | Events at the manager's branch: only that branch's parties; New Event there (switch off there: as before); the party's BEO (older form) opens and saves | Events, ZZ TEST branch, manager | SCRUM-1133 | WORKS | |
| 76 | A Central Floresta party by its link: "This party is not available to you" with Back (the read 404) | Record link, manager | BUILD_PLAN 4.1 | WORKS | |
| 77 | AI values "ticked in their fields": AI Fill is today's review; no values wait in the steps or windows | Steps, AI Fill | story J, SCRUM-1102 | NOT BUILT (parked) | |
| 78 | The operations lead's reference print layout: the papers say "Block colours are placeholders until the 12 Nov reference" | Both papers | story L, SCRUM-1104 | NOT BUILT (parked) | |
| 79 | The Inbox reading Russian | Inbox | story M, SCRUM-1105 | NOT BUILT (parked) | |
| 80 | "Discard this new party" in the steps' More: absent | Steps, More | BUILD_PLAN 4.7 (not built, as the code says) | NOT BUILT | |
| 81 | "Who drinks it" on a drink: the row reads "for everyone"; no paper or POS line carries it | Food window, Staff BEO | B20 (waits for the owner) | NOT BUILT | |
| 82 | Resend of a payment link | Money | SCRUM-1116 | could not test | |
| 83 | A long order running onto a second page | Both papers | B39 | could not test | |
| 84 | "Included: …" under the package | Event part | B06 | could not test | |
| 85 | A show charged at the POS as a read-only "On the POS bill" row | Programme part | M3d, D26 B | could not test | |
| 86 | The send window on the older form at Robinson Chalong itself | Older form, Robinson Chalong | SCRUM-1116 | could not test (covered by 69) | |

## BROKEN, in detail

**43. The Staff BEO prints the reminders as "Extras on the bill".** Picture `pictures/b01-staff-beo-reminders-as-extras-on-the-bill.png`.

- Steps: a party at Central Floresta; Notes, Edit; under "Reminders (not billed)" type two lines
  ("ZZ TEST give the family the goodie bags at the end", "ZZ TEST ask for a review card"); Save;
  Print (the header).
- Expected: the Notes window says under the box "For the team. Nothing here goes on the POS bill"
  (D5, B26); the Staff BEO's Party block's "Extras on the bill" is for the extra lines and the shows on
  the POS bill (PART_ROUTES 15.6).
- Seen: the Party block reads "Extras on the bill: ZZ TEST give the family the goodie bags at the end
  (invented) · ZZ TEST ask for a review card (invented) · deposit and bill on the POS, no money on this
  sheet". The POS does not charge them (its breakdown has no such line): only the paper's label is
  wrong. PART_ROUTES 16.15 already lists this as a LOW finding for "story F or L"; story F landed
  without it and story L is parked, so it is still open.

## Could not test

- **82 Resend of a payment link.** No party on staging shows a Resend: the only invented party with a
  chat has an expired link, and the park's parties' links are paid or absent. Making a live link sends a
  real message.
- **83 A long order onto a second page.** The invented party's papers fit one page even with 17 kitchen
  lines; a longer order was not built.
- **84 "Included: …" under the package.** The park's birthday package has no included summary typed on
  staging, so no line shows; typing one would change the park's package.
- **85 A show on the POS bill.** Needs a show charged at the POS on the party (a sale); no money was
  taken in this pass.
- **86 The send window at Robinson Chalong.** No party there has a chat; the same older form was
  checked at Central Floresta (item 69).

## Seen outside the checklist (for the lead to judge)

- **O1. A set-menu change keeps the previous set's chosen dishes.** Party A had the park's set menu
  with its five choices chosen; Food & Drinks, Edit, ⋯, Set menu: "ZZ TEST Set Central (kitchen
  names)", its choices chosen, Save. The kids' list then holds both sets' dishes (the old ones "In the
  set" with no group), and both papers print both (Margherita (Pizza) × 1, Chicken schnitzel (Hot
  dish) × 1 … beside Hawaiian × 3, Chicken Schnitzel × 2 …), so the kitchen would cook two set menus.
  The plan does not say what a set-menu change does to choices already made (the menu link and the
  reset say they clear "the set-menu dishes"). To see it: the steps above, then Print the kitchen sheet.
- **O2. Socks in two wordings.** The Event window's button says "Guests pay at reception"; the record
  and the Staff BEO say "Guests Pay Individually" (the operations lead's brief words, kept on purpose by
  PART_ROUTES 15.8 decision 1).
- **O3. The Day-of view of a future party** marks its last row "NOW", and shows a typed row's time as
  "17:15" among "2:30 PM" rows (the view as before; not in the plan).

## Money, and what is left on staging

- **Money: none.** No baht recorded anywhere; the POS and the till station were never opened; no card,
  QR or payment link; nothing printed; no message sent (Send never pressed; send paths blocked).
- **Made and removed:** ZZ TEST VERIFY party A (Central Floresta, 19 Dec), ZZ TEST VERIFY party B
  (renamed, archived; 26 Dec), ZZ TEST VERIFY Chalong party (20 Dec) and ZZ TEST VERIFY manager party
  (the manager's ZZ TEST branch, 21 Dec): each deleted through the app (204) and read back 404.
- **The manager:** the ZZ TEST manager login made by SCRUM-1133's proof was switched back on
  (12:21 UTC), given a temporary password, used, and switched off again (12:26 UTC); a sign-in with its
  password is refused. Its ZZ TEST employee and ZZ TEST branch stay as SCRUM-1133 left them. If another
  verifier used that login between 12:21 and 12:26 UTC, the temporary password ended its sessions.
- **Read only, unchanged (versions compared):** the invented parties "ZZ TEST SCRUM-1100 deposit" and
  "ZZ Test Child's 7th Birthday", and one park party of 12 Nov (its windows opened and cancelled).
- **Left by the app's own records:** activity-log rows of this pass's saves and two AI Fill parse logs,
  on parties now deleted. The record switch is as found (Central Floresta only).
- **Not mine:** two parties "ZZ TEST VERIFY party B" and "ZZ TEST VERIFY party C" appeared on staging
  during this pass, made by another verifier; not touched.

## Files

- `driver.mjs` and `steps/` (run in order 01 to 32, with the harness patches `00-patch-shot.js` and
  `00b-names.js`; steps 23b, 24b, 26b and 26c follow their numbers).
- `pictures/`: `b01` (the BROKEN item) and ten key screens `w01` to `w10`, each looked at before it was
  kept, names masked.
