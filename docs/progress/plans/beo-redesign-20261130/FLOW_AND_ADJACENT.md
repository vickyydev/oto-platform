# The birthday flow from chat to End of Day, and the sales team's points next to the BEO

30 November 2026. Read-only. Nothing was built, changed, driven on staging or sent to Jira. No model was called.

- Code read in the worktree `C:/oto-lanes/beo-redesign-20261130` (branch `docs/beo-redesign-20261130`, a clean copy of origin/main at `b5c6af872`).
- Live HR app commit `6cd1569d7`, staging HR app commit `9ad2418f7`. **Between these two commits and main, no file of the BEO changed**: `git diff 6cd1569d7 9ad2418f7` and `git diff 9ad2418f7 HEAD` over `apps/oto-app/server/pdf.ts`, `server/beo-routes.ts`, `server/lib/`, `shared/`, `client/src/components/beo/` and the HR app migrations show payroll files only. The Staff BEO print and the editor are the same program on live and on staging. When the operations lead finds the live print "much closer" to her idea, the difference comes from the parties printed (their data: for example rows written by AI Fill), not from a different layout. This matters for message 3 and is a question to ask her (section 10).
- Paths are from the repository root. Examples are invented and named "ZZ TEST".

---

## 0. The short answers, in plain words

1. **The till and the HR app are already joined.** The till reads each party's plan from the BEO: package, guest counts, add-ons, priced entertainment, every dish and drink with its serving time, the cake and the deposit. It charges them as one sale. The BEO reads the till's money every minute: total, deposit, what is still owed, and any additional bill. "The POS integration" the team waits for is mostly built. What is missing is small: an "Open in POS" button, and a few fields that stop at the HR app.
2. **Most details are typed once when a party is booked from the Inbox.** The Inbox's "Book the date" fills itself from the chat. The family pays the deposit by a link in the chat, and the payment writes the amount and the date into the party by itself. The repeated typing starts in the BEO: the deposit has six boxes, the package has three name boxes, notes have nine boxes, entertainment has three homes, and timeline steps written by AI Fill repeat steps the system already makes.
3. **A price on an extra.** For food and drinks it already works: every EXTRA dish or drink in the BEO has a "Price ฿" box, and the till charges that price. The till has no box anywhere to type a price. For any other extra (an outside entertainer, extra decoration) there is no box anywhere that reaches the bill. The "+ EXTRA" line in the BEO's POS part has no price and never reaches the till.
4. **Russian.** The assistant, the Book Date reading, AI Fill and voice notes are all written for Russian. The likely fault is the language a conversation is *labelled* with. It is decided from the first message and is almost never corrected. A Russian family whose first line is "Здравствуйте" is labelled English. The deposit link and the other party messages then go out in English, and staff see "English" on the chat.
5. **Booking creation.** Booking from the Inbox already takes the deposit amount, but the family must pay it online before the date can be booked. The deposit date is the day the payment arrives. It has no notes field. The HR app's own "New Event → Birthday Party" has no deposit, no notes and **no start time**: it saves 14:00 without asking.

---

## 1. The birthday flow, step by step

| # | Step | Where (screen) | Who | What is entered or read | Code |
|---|---|---|---|---|---|
| 1 | The family writes | Inbox, a WhatsApp or other chat | family | the first message decides the queue (Birthdays & Events) and the conversation's language | `apps/api/src/services/inbox/ingest.ts:609-656`, `packages/assistant/src/first-message.ts` |
| 2 | The assistant answers (if switched on live) | Inbox | assistant | replies in Thai, English or Russian; hands birthdays to the birthday manager | `packages/assistant/src/persona/rules.ts:171-196` |
| 3 | The team agrees the party in the chat | Inbox | sales team | date, time, guests, package, food, programme, all as chat text | none (chat text) |
| 4 | **Book the date** | Inbox, "Book the date" window | birthdays team or anyone who may assign the conversation | park, date, start time, children, adults, birthday child, age, booking name, phone: **filled from the chat** (a reading of the chat, then a model reading of the whole chat), staff check each one | `apps/inbox/src/components/BookDateDialog.tsx:642-768`, `apps/inbox/src/lib/beo.ts:250-266`, `apps/api/src/services/inbox/book-date.ts` |
| 5 | **Deposit request** inside Book Date | same window, "Agreed deposit (฿)" then "Request deposit" | only a person who may assign conversations (a manager) | the agreed amount, typed once; the platform makes a 2C2P payment link and the assistant posts it in the chat | `BookDateDialog.tsx:402-429, 529-551`; `apps/inbox/src/components/ChatPanel.tsx:1352`; `apps/api/src/services/inbox/prebooking.ts:57-59` |
| 6 | The family pays (2C2P) | payment page | family | the gateway confirms the payment; nothing typed by staff | `apps/api/src/services/inbox/prebooking.ts` (`verifiedPrebookingAttempt`) |
| 7 | Save books the party | Book the date | as step 4 | Save stays locked until the gateway confirms the full deposit (SCRUM-987). The party is created in the HR app calendar as **tentative**, with the deposit amount and the payment day written in by the system | `BookDateDialog.tsx:430-436, 486`; `apps/oto-app/server/directory/eventWrites.ts:1160-1188` |
| 8 | **Create BEO** | Inbox button, opens the HR app | birthday manager | AI Fill reads the whole chat and the team's final confirmation message. It proposes every BEO field with the chat's words beside it, and staff accept or decline each one | `apps/api/src/services/inbox/beo-confirmation.ts:13-55`; `apps/oto-app/server/ai-routes.ts`; `apps/oto-app/client/src/components/beo/beo-ai-review.tsx` |
| 9 | **The BEO editor** | HR app, Events, "Edit BEO" (a side sheet today) | birthday manager | Event Info (with host, package, extra guests and socks, POS box), Food & Drinks (setup and table, kids, adults, bar, cake), Entertainment & Program, Internal Notes, Billing, Parent Experience | `apps/oto-app/client/src/components/beo/beo-event-editor.tsx:2441-4013` |
| 10 | Parent's menu choice | the BEO's Billing part, "Send the menu choice link" | manager | the assistant posts the set-menu link in the chat; the parent's choices come back into the BEO | `beo-till-billing.tsx:648-661` |
| 11 | **Staff BEO print** and the Day-of view | HR app | team | read from the stored BEO; the Day-of view can also edit Allergies & Dietary and Kitchen Notes | `apps/oto-app/server/pdf.ts`, `client/src/components/beo/beo-day-of-view.tsx:1773-1786` |
| 12 | **The till reads the plan** | till, Parties | (automatic) | package, counts, add-ons, priced entertainment, set menu, kids' and adults' dishes, bar, serving times, slips time, cake, deposit | `apps/oto-app/migrations/0060_beo_adult_serving_time.sql` (the view `otoapp_v.event_packages`); `packages/shared/src/party-settlement.ts:113-275` |
| 13 | Kitchen and bar slips | till printers | (automatic, at the package's slips time) | from the plan | `packages/shared/src/party-slips.ts` |
| 14 | **Settle party** | till, party page | reception | the real number of children and adults, socks given. One sale: package at its day price, extra children and adults at the **package's own** extra prices, socks beyond the package, add-ons, entertainment, the BEO's EXTRA dishes and drinks at the price typed in the BEO, the deposit recorded as "Deposit (paid in advance)" | `apps/api/src/services/party-settlement.ts:62-100`; `apps/pos/src/components/parties/PartySettleModal.tsx` |
| 15 | Things added on the day | till, party page: Tickets, F&B | reception | extra tickets at the till's ticket prices, food from the till menu at menu prices; a manual **discount** is possible, a manual price is not | `apps/pos/src/components/parties/PartyTicketModal.tsx`, `PartyFnbModal.tsx` |
| 16 | Changes after settlement | BEO Save, or the till's Edit party (managers, kitchen part) | manager | newly priced items go on an **additional bill** with its own receipt; paid items stay (SCRUM-1002, 1006) | `PartyEditForm.tsx:228-238`; `beo-till-billing.tsx:85-101` |
| 17 | Balance and End of Day | till | reception | the balance is taken like any sale; party money has its own End of Day line; the online deposit has no till and is never counted as the drawer's cash | `apps/api/src/services/end-of-day.ts:144-150, 217-219, 374`; `packages/shared/src/party-settlement.ts:36-50` |

**The second way in: the HR app's own "New Event → Birthday Party"** (`apps/oto-app/client/src/pages/studio/events.tsx:2840-2858` and `2461-2618`). It asks for the park, a title, the date, the child's name, the parent's name, a WhatsApp number, and children and adults (these start at 10 and 5: `events.tsx:145-146`). It has **no start or end time**: 14:00 is saved without asking (`events.tsx:138`). It has no package, no deposit and no notes. Payment Details (total value, prepayment amount, date and method) appear only when the event is edited later (`events.tsx:2620-2675`). Only managers may create (`apps/oto-app/server/routes.ts:18341`). No deposit is required on this route: the online-deposit rule of SCRUM-987 applies to the Inbox only.

---

## 2. Every piece of information: where it is first entered, and every place it is entered or copied again

"Copied" means the system carries it with no typing. "AI" means AI Fill or the Book Date reading proposes it and a person accepts it. "Typed" means a person types it.

| Information | First entered | Copied by the system to | Can also be typed or re-proposed in | Count of boxes where a person can type it |
|---|---|---|---|---|
| Birthday child | Book Date (AI from the chat, checked) | party (HR app), BEO Event Info, print, Day-of, till party page | Create BEO's AI Fill (again, if it reads differently); BEO "Child / Guest of Honor Name"; till Edit party "Child name" (saved back); HR app New Event "Child Name" | 4 |
| Age the child turns | Book Date "Turning" (AI) | party, BEO, print | BEO "Kid Turning Age"; till Edit party "Child age" (saved back) | 3 |
| Date and start time | Book Date (AI) | party, BEO, calendar, till, slips | BEO Event Info date and start; till Edit party date and start; HR app New Event (date only, start silently 14:00) | 4 |
| End time | BEO Event Info (typed or AI) | print, till | till Edit party | 2 |
| Park | Book Date | party, BEO, till | BEO header park picker; HR app New Event "Branch" | 3 |
| Planned children and adults | Book Date (AI) | party, BEO "Expected Kids / Adults" (same field), till's Settle form starts from them | BEO; till Edit party; HR app New Event | 4 |
| Expected extra guests and socks (SCRUM-1031) | BEO Event Info (typed or AI) | print only (owner: not the till) | none | 1 |
| Actual guests | till Settle party (real count on the day) | sale, bands | none | 1 (a different fact from the plan, correctly separate) |
| Booking name and phone | the chat's contact (no typing) | Book Date, party, BEO, till | BEO "Parent / Booking Name", "WhatsApp Number"; till Edit party; HR app New Event | 4 |
| Package | **not in Book Date**: BEO Event Info, Package picker, or Create BEO's review (AI matches the catalogue) | till (package, prices, included items, add-ons) | BEO POS box "POS Name" (a second, free-typed package name: `beo-event-editor.tsx:2678-2688`); till Edit party "Package name" (**not saved**: `apps/pos/src/api/parties.ts:419-430`) | 3 (one of them does nothing) |
| Deposit amount | Book Date "Agreed deposit" (manager) then the gateway | party (amount and day), BEO tiles, BEO billing, till quote, till sale as "Deposit (paid in advance)" | (a) BEO Billing "Deposit from the family's chat", Deposit to ask (manager, a second online request); (b) BEO POS box "Deposit" (managers, SCRUM-1034: `beo-event-editor.tsx:2741-2778`); (c) BEO Billing "The app's own invoice rows", Deposit Paid (managers: `beo-billing-module.tsx:375-386`); (d) HR app Edit Event, Prepayment Amount (managers: `events.tsx:2636-2645`); (e) till Edit party "Deposit paid (฿)" (**reception too**: `apps/pos/src/components/parties/PartyEditForm.tsx:407-414`, `packages/shared/src/permissions.ts:659`) | 6 |
| Deposit date | the gateway's payment day (no typing) | as above | BEO POS box date; BEO app invoice rows; HR app Edit Event "Prepayment Date"; till Edit party "Deposit date" | 5 |
| Notes and requests | the chat; **no notes box at booking** (neither Book Date nor HR app New Event) | none | BEO: Special Requests, POS Notes, Final Message to Parent, Kitchen Notes, General Setup Notes, a note per setup task, per dish, per drink, cake notes, a note per activity; Day-of: Allergies & Dietary, Kitchen Notes; till Edit party "POS notes" and "Staff note" (**not saved**) | 9 or more |
| Decoration | BEO Food & Drinks, Setup / Table "Decoration" (typed or AI) | print, calendar preview, till party page | till Edit party "Decoration" (saved back); often repeated as a setup task ("balloons") | 2 to 3 |
| Entertainment | BEO Entertainment Acts (name, time, people, note; typed or AI) | timeline, print, Day-of | BEO "Activities" free text (a second home for the same thing, also on the calendar preview and the till's Edit party); priced entertainment from the catalogue (a third home, which the till charges; added only through Create BEO's review, not by hand in the editor); "Other timed steps" written by AI Fill | 3 to 4 |
| Cake | BEO Food & Drinks, cake (our or own, quantity, included or extra, time, price, notes) | timeline "Cake moment", print, till plan, slips | the event's own cake notes; an AI-written "other timed step" for the cake at the same time with other words (both print: see the operations lead's marked print) | 2 to 3 |
| Allergies | Special Requests (owner, 12 November: no allergy field of its own: `apps/oto-app/shared/beoAiFill.ts:405-406`) | print under Notes | Day-of "Allergies & Dietary" (its own field, printed as its own block: `server/pdf.ts:1120`); Kitchen Notes; the till's family record of the child (drop-off, a separate system) | 3 |
| Extras: food and drink | BEO EXTRA line with its price (typed, AI, or the till menu's price) | till plan, Settle charges it, after settlement an additional bill | till Edit party, kitchen part (managers; till menu price only). The cake's EXTRA price is typed in the BEO but never charged (section 8) | 2 |
| Extras: anything else | BEO POS box "+ EXTRA" line (a description, **no price**, never sent to the till) | nothing | BEO Billing "The app's own invoice rows" (has a price, never sent to the till); till Edit party "Add-on line items" (has a price, **not saved**) | 3, and none of them bills |
| Serving, bar and setup times | BEO fields (typed or AI) | timeline, print, slips | AI Fill sometimes writes them as "Other timed steps" instead of the field (the sales team re-typed bar and entertainment times by hand: message 1, point 3) | 2 |

---

## 3. Entered once, twice, three times or more: what to automate

Counted on the usual path (booked from the Inbox). A field is "once" when one person types or checks it once and the system carries it everywhere after.

| Entered once (keep) | Entered twice (automate or remove one box) | Entered three times or more (the main cost) |
|---|---|---|
| Park; booking name and phone; planned children and adults; age; date and start time when the chat is clear; deposit amount and day when paid online; the actual guest count at the till; extra guests and socks | Birthday child and date when Create BEO's AI Fill proposes them again after Book Date (a second review, not a second typing); end time; decoration (field plus a setup task); serving, bar and entertainment times (field plus an AI-written timeline step); food and drink extras (BEO plus till kitchen edit) | **Deposit** (6 boxes, 5 for the day); **notes** (9 or more boxes, none at booking); **package** (picker, "POS Name", the till's dead "Package name"); **entertainment** (acts, Activities text, catalogue, AI timeline steps); **allergies** (Special Requests, Day-of field, Kitchen Notes); **non-food extras** (3 boxes, none bills) |

What would remove the repetition, smallest first:

1. **One deposit, shown, never typed in the BEO.** Show the deposit as one read-only line ("Deposit ฿2,000 paid by link on ZZ TEST date"). Keep exactly one hand box, managers only, for cash (SCRUM-1034). The others go or become read-only: the second request box, the app's own invoice rows, the HR app Edit Event prepayment, and the till's Edit party box. That last one is also a way around the managers-only rule today (section 8).
2. **Package once.** Remove "POS Name" (the package's name is the package) and the till's dead "Package name" box. Optionally let Book Date take the package, so the BEO opens with it.
3. **One notes box at booking**, saved into Special Requests (section 6). One Notes section in the BEO. Allergies in one place, chosen by the owner (section 9).
4. **Entertainment in one home**: the acts. "Activities" free text goes, and the calendar preview reads the acts (BEO_COMPARISON (f) 10, still open).
5. **AI Fill writes times into their fields, never as a duplicate timeline step.** The timeline already treats "the same step" as the same minute *and the same words* (`apps/oto-app/shared/beoTimeline.ts:44-48`). "Cake moment" and "Birthday cake and celebration" at the same minute therefore both print. The marked print shows three such pairs.
6. **"Open in POS"** (not built: nothing in `apps/oto-app` links to the till's party page `apps/pos` `/parties?party=<id>`, `apps/pos/src/lib/leftBehindSale.ts:86`).

---

## 4. Sales point 3: "When adding an Extra, we need to be able to enter its price manually"

The point sits under "POS: Line Items & Extras". That is the BEO's POS part inside Event Info, whose "+ EXTRA" button adds a line with **no price** (`beo-event-editor.tsx:2690-2735`; SCRUM-822 took the price out: "no price is typed here: the package's price … and every charge are the till's").

**What the HR app's BEO offers today**

| Kind of extra | Price typed by hand? | Does the till charge it? | Code |
|---|---|---|---|
| An EXTRA dish (kids or adults) or an EXTRA drink | **Yes**, "Price ฿" box per item on every EXTRA line | **Yes**, at the typed price (or the till menu's price when none is typed); after settlement, Save asks to put it on an additional bill | `client/src/components/beo/beo-extra-price.tsx:14-66`; `shared/beoExtras.ts:4-35`; `apps/api/src/services/party-settlement.ts:89-93` |
| A dish or drink that is not on the menu ("+ NEW ITEM") | **Yes**: name, station, price, or "free / included" | **Yes**: the till makes a BEO-only product at that price | `client/src/components/beo/beo-party-menu-item.tsx:17-28, 193-195` |
| The cake marked EXTRA | **Yes**, a price box | **No**: the till's plan carries the cake's type, quantity, time and notes only, never its price (view `0060…sql:726-733`; `packages/shared/src/party-settlement.ts`, `PartyPlanCakeSchema`). A park cake to charge must be made as a "+ NEW ITEM" with its price | `beo-event-editor.tsx:809-810, 1347-1348` |
| An add-on of the package (from the package's template) | **Yes**, quantity, unit price and "billable" in Event Info, Package, Add-ons | **Yes**, as an add-on at that price | `client/src/components/beo/beo-package-module.tsx:1095-1110`; view `0060…sql:32-44` |
| Priced entertainment (catalogue) | price from the catalogue | **Yes** | view `0060…sql:45-64`; added only through Create BEO's review |
| Any other extra: an outside entertainer, extra decoration, a photographer | **No**. The POS part's "+ EXTRA" line has no price, and the Billing section's "app's own invoice rows" have a price but **never reach the till** (the view publishes neither: `0060…sql` holds no `partyDetails` and no invoice rows) | **No** | `beo-event-editor.tsx:2692-2735`; `beo-till-billing.tsx:756-764` |

**What the till offers today**

- No open-price line and no manager price override, on a party or on any sale. A manual **discount** lowers a price; nothing raises it or sets it (`apps/pos/src/components/shared/ManualDiscountModal.tsx`; search for open-price or price-override features found none).
- Extra children and adults: at the **package's own** extra-child and extra-adult prices for the day, never a typed price and never the tier rate (owner, 9 November: `packages/shared/src/party-settlement.ts:13-28`; kept on 19 November, ANSWERS section 6: "the package's own extra price, as today").
- Extra tickets and food on the party's tab: at the till's catalogue and menu prices (`PartyTicketModal.tsx`, `PartyFnbModal.tsx`).
- The till's "Edit party" shows "Add-on line items" with a price box. **These are not saved**: the till lists "line items" among the fields the HR app does not hold and tells staff so (`apps/pos/src/api/parties.ts:413-430`). It is a leftover of the first design.
- The till's kitchen edit (managers): a dish from the till menu at the menu price. A typed dish reads "Selling price unresolved" and is not charged (`PartyKitchenPlanEditor.tsx:76-104, 183`).

**So:** for food and drinks, yes, from the BEO today, and the till charges it. For anything else, no, from nowhere. The cleanest fix keeps the till as the only bill. Give the BEO's POS "+ EXTRA" line the same price box the dish lines have, publish those lines in the till's view, and let Settle charge them as it charges an EXTRA dish. That needs an HR app migration replacing `otoapp_v.event_packages`, a new line role in the settlement, and the till's preview. The other way is a till-side open-price line for managers. Either way it is a decision for the owner (section 9). The "+ EXTRA" line without a price was a deliberate choice (SCRUM-822, 10 November).

---

## 5. Sales point 4: "AI doesn't recognise messages and instructions in Russian"

**What is built for Russian (from the code)**

- The customer assistant replies in Thai, English or Russian, chosen per turn from what the customer wrote (`packages/assistant/src/persona/rules.ts:171-174`; `packages/assistant/src/decision.ts:17-19, 53`), with a Russian persona (`packages/assistant/src/persona/ru.ts`).
- The first-message reader routes Russian birthday and complaint words (`packages/assistant/src/first-message.ts:10-44`).
- Book Date's reading of the chat, AI Fill and Create BEO read Russian, typos included (`packages/assistant/src/book-date.ts:132`; `apps/oto-app/server/lib/aiFill.ts:36, 87`; `apps/oto-app/server/lib/beoCatalogueFill.ts:1965, 1997`).
- Voice notes are transcribed with Russian as a hint (`apps/api/src/services/inbox/transcription.ts:39, 340-354`).
- Teach: the curator answers in Russian when staff write in Russian. A rule's ask-first question can carry a Russian version (`packages/assistant/src/persona/teach.ts:36, 48`; `apps/api/src/services/inbox/ai-teach.ts:150-156`).
- Party messages (the deposit link, the reminder, the confirmation, the menu link) have Thai and Russian templates (`apps/api/src/services/inbox/party-messages.ts:33-37, 56-63`).

**The likely cause: the conversation's language label is set once and almost never corrected**

1. A new conversation's language is set at its first message, in this order: the channel's hint, then the contact's stored language, then the language of a birthday or complaint *cue word* in that first message, otherwise **English** (`apps/api/src/services/inbox/ingest.ts:621-627`). Real WhatsApp and Telegram messages carry no language hint; only the simulator sends one (`apps/api/src/services/inbox/simulator.ts:272-275`). A Russian family whose first line is a greeting ("Здравствуйте!") or a plain question has no cue word, so the conversation is labelled English.
2. The label is corrected only when the assistant answers **live** and classifies a turn (`apps/api/src/services/inbox/ai-engine.ts:2147-2156`). In shadow mode the code keeps the conversation's "routing, intent, language … as they are" (`ai-engine.ts:2084-2089`), and a silent turn changes nothing either. If the park's numbers run the assistant in shadow or off, a Russian thread labelled English stays English.
3. The contact keeps the first language ever written for it (`coalesce(contact.language, …)`: `ingest.ts:572`, `ai-engine.ts:2155`). A new thread then takes the contact's stored language *before* the first message's own language (`ingest.ts:627`). A family once labelled English starts every later conversation as English.
4. What the label drives:
   - the party messages: the deposit link, the reminder, the paid confirmation and the menu link go out in the label's language (`party-messages.ts:60-63`), so they reach a Russian family in English;
   - the team the conversation is seated with, when routing rules name a language (`apps/api/src/services/inbox/router.ts:151-171`);
   - what staff see as the chat's language.

   To the team this reads as "the AI does not recognise Russian".
5. Two smaller causes with the same look:
   - A Teach rule's ask-first question is asked only in the customer's language. With no Russian version it is skipped for a Russian customer without a word (`packages/assistant/src/operator-rules.ts:462-464`), and the Rules screen marks Russian "optional" (`apps/inbox/src/components/RulesPanel.tsx:368`).
   - A Russian template still marked "needs translation" falls back to English (`party-messages.ts:33-37`). Which Russian templates are still marked so is data, not code. I could not tell from the code.

**Not known from the code:** which mode (live, shadow, off) each live number runs, and which message or screen the sales team means by "instructions". One real example (de-identified as ZZ TEST) would decide it (section 10). The repair would be to read the language again from each customer message's script. The script reader already exists (`scriptLanguage`, `transcription.ts:340-354`). Then let the newest customer message's language win over the stored label, and keep a staff override. Small to medium, Inbox only.

---

## 6. Sales point 5: deposit amount, deposit date and notes when creating a booking

| | Inbox "Book the date" | HR app "New Event → Birthday Party" |
|---|---|---|
| Deposit amount at creation | **Yes**: "Agreed deposit (฿)". Only a person who may assign conversations (a manager) can request it. A request makes a 2C2P link in the chat (`BookDateDialog.tsx:529-569`, `ChatPanel.tsx:1352`) | **No**. Only later, when editing the event: Prepayment Amount, Date and Method, managers (`events.tsx:2620-2675`, `routes.ts:18385`) |
| Deposit date at creation | Set by the system: the day the gateway confirms the payment (`eventWrites.ts:1160-1188`). It cannot be typed | **No** (only on edit) |
| A cash or bank-transfer deposit | **Cannot book**: Save stays locked until an online payment is confirmed ("A payment slip or staff receipt does not unlock booking", `BookDateDialog.tsx:533-539`; SCRUM-987) | Can book with no deposit at all. A manager then types the deposit in the BEO (SCRUM-1034) or in Edit Event |
| Notes field | **No** | **No** (Title only; Description exists on other event types, not on birthdays) |
| Start time | Yes | **No**: saved as 14:00 without asking (`events.tsx:138`); children 10 and adults 5 are filled in (`events.tsx:145-146`) |
| Package | No | No |
| Who | birthdays team, or anyone with `inbox:conversation:assign` (`book-date.ts:56-62, 131-143`) | managers only (`routes.ts:18341`) |

**How such data would flow if added (no new link needed for most of it):**

- **Notes**: the party's own field `core_events.special_requests`. The BEO shows it as Internal Notes, Special Requests, and the Staff BEO prints it under Notes. Adding a notes box to Book Date means one more field on the Inbox's book-date body (`InboxEventInput`, `eventWrites.ts:960-979`) and one column in the insert. The till does not read special requests today (`apps/api/src/services/otoapp-events.ts:40-75`). If the counter should see them too, that is one more field on the seam.
- **Deposit amount and date at booking**: an online deposit already lands in both places by itself. A cash deposit at booking would be the "deposit typed by hand, managers only" of SCRUM-1034, moved to the booking window, and it would loosen SCRUM-987 (a decision: section 9). The till reads the deposit through `otoapp_v.events` and `event_packages` (`deposit_satang`, `0060…sql:283-284`). Whatever is saved on the party reaches the till's quote and its "Deposit (paid in advance)" line with no further work.
- **Package at booking**: the package is a separate record (a package snapshot). Book Date would have to apply it, as the BEO's Apply does (`beo-package-module.tsx:906-917`). After that the till and the BEO read it with no further work.
- **"Information entered only once" with the till**: the till already holds no booking data of its own for a party. It reads the HR app's party and writes back only through the HR app (`apps/api/src/services/parties.ts:930-950`). So the one-entry rule needs no new link: it needs fewer boxes in the HR app (section 3) and the till's dead edit fields removed (section 8).

---

## 7. Already handled by the HR app and till connection, and what really needs new work

| The team's wish | Already handled? | What exists / what is missing |
|---|---|---|
| Money only from the till | **Yes** | The BEO's header badge, the POS tiles, the Billing panel, the Day-of view and the print read the till's figures. Screens open in the BEO re-read them every minute (`beo-till-billing.tsx:33-68`). "Nothing here is typed twice" |
| The till knows the BEO's food, drinks, times, cake, package, add-ons and entertainment | **Yes** | the view `otoapp_v.event_packages` (`0060…sql`); slips print at the slips time; Settle charges it (section 1, steps 12 to 14) |
| Extra guests added at the counter | **Yes** | Settle party asks for the real children, adults and socks and charges the package's extra prices |
| Items added after the party is paid | **Yes** | additional bills with their own receipts (SCRUM-1001, 1002, 1006) |
| Deposit by payment link from the chat, written into the party by itself | **Yes** | Inbox Book Date, and the BEO's "Deposit from the family's chat" (SCRUM-825, 987) |
| Price typed for an extra dish or drink | **Yes** | BEO EXTRA lines and "+ NEW ITEM" (section 4) |
| Timeline made from the BEO, with hand-added steps | **Yes, partly** | made by the system (SCRUM-1027). "Other timed steps" and acts are the hand-added part. Missing: AI-written steps that repeat a system step in other words are not folded |
| "Open in POS" | **No** | a button linking to the till's party page |
| Price for a non-food extra | **No** | section 4 |
| Notes, deposit and start time at booking | **Partly** | section 6 |
| Russian recognised | **Partly** | built for Russian; the conversation's language label is the likely fault (section 5) |
| All Food & Drinks parts open when the section opens | **No** (small) | they are folded on purpose today (`beo-event-editor.tsx:760-761`); one line to change |
| Adults' menu not copied from the kids' | **No, by an owner ruling** | the "Different for adults" switch copies the kids' list (`beo-event-editor.tsx:3395-3420`), kept on 19 November (section 9) |
| Fewer clicks, a page instead of a side sheet | **No** | the editor opens in a sheet from Events (`apps/oto-app/client/src/pages/studio/events.tsx`); the subject of the page-view design |

---

## 8. Concerns found on the way (doors that lead nowhere, or around a rule)

1. **Reception can change a party's deposit from the till.** The till's "Edit party" sends "Deposit paid" and "Deposit date" to the HR app (`apps/pos/src/api/parties.ts:461-463`; `apps/api/src/services/parties.ts:944-946`). The HR app writes them with no role check (`apps/oto-app/server/directory/eventWrites.ts:804-911`). The till's permission for it, `pos:party:update`, is held by reception (`packages/shared/src/permissions.ts:659`). In the BEO the same change is for managers only (SCRUM-1034, `apps/oto-app/shared/beoDepositManager.ts:1-20`). This was read from the code, not tried on staging.
2. **Dead boxes on the till's "Edit party"**: package name, add-on line items (with prices), POS notes, staff note, party host, entertainment host and run of show are shown and editable, but not saved (`apps/pos/src/api/parties.ts:413-430`). The till says so after Save. Staff still type into them.
3. **The HR app's New Event saves a birthday at 14:00** without asking, and with 10 children and 5 adults filled in (`events.tsx:138, 145-146`). A party booked there and never opened in the BEO keeps those values, and the till reads them.
4. **"POS Name"** in the BEO is a second, free-typed package name (`beo-event-editor.tsx:2678-2688`). BEO_COMPARISON (E2) proposed removing it. It is still there.
5. **The app's own invoice rows** in the Billing section take prices and "Add from Templates", but never reach the till. The section says "What the party pays is the till's, above", but a reader looking for where to price an extra may still use them.
6. **Allergies have two homes** despite the owner's 12 November rule (no allergy field of its own): Special Requests, and the Day-of view's "Allergies & Dietary", which prints as its own block.
7. **The till's party page shows "POS notes" and "Staff note"**, but for a party from the HR app they are always empty: the seam does not carry them (`apps/pos/src/components/parties/PartyDetail.tsx:639-646`; `otoapp-events.ts:40-75`).
8. **The cake's EXTRA price box in the BEO is never charged by the till.** The till's plan publishes the cake without a price (`apps/oto-app/migrations/0060_beo_adult_serving_time.sql:726-733`). A staff member who types a cake price expects it on the bill.

---

## 9. Decisions for the owner (the new feedback against earlier rulings)

| # | New wish | Earlier ruling (approved behaviour) | Options |
|---|---|---|---|
| D1 | Kids' menu never copied into the adults' menu; both filled independently | 19 Nov, SCRUM-1029: the "Same as kids" switch stays (ANSWERS section 5) | A) keep the switch, but the adults' list starts empty when it is turned on; B) remove the switch, two independent lists, AI Fill fills each from the chat; C) as today |
| D2 | Price typed on any extra in the BEO's POS part | 10 Nov, SCRUM-822: the POS part has no prices, the till prices everything; 12 Nov: EXTRA dishes and drinks charged at the typed price | A) a price box on the POS part's EXTRA lines, charged at Settle like an EXTRA dish; B) a manager's open-price line on the till; C) catalogue items only, as today |
| D3 | Deposit amount and date at booking, including cash | SCRUM-987: an Inbox booking needs a gateway-confirmed deposit; SCRUM-1034: a hand-typed deposit is a manager's | A) a manager may book with a cash deposit typed at booking, marked as such; B) cash deposits are taken at the till as a party payment, never typed; C) as today |
| D4 | One money line instead of "From the till" and "Deposit from the family's chat" | 19 Nov: the Billing section stays as it is (ANSWERS section 5, Money) | A) one read-only money line plus "Open in POS", with the request button beside it; B) keep the Billing section, rename its two panels; C) as today |
| D5 | Food on the print as dish name and quantity only, no "(Pizza 1)" and no labels | 19 Nov, R13 (SCRUM-1050): the set-menu label comes back, "Margherita (Pizza 2)"; prices stay on the print | A) names and quantities only, no labels, no prices; B) as ruled |
| D6 | The till's Edit party deposit box (section 8.1) | SCRUM-1034: managers only | A) read-only at the till; B) managers only at the till too (`pos:party:kitchen_update`-style permission) |
| D7 | Allergies | 12 Nov: no allergy field, Special Requests | A) one Allergies field (BEO, print, Day-of, kitchen); B) Special Requests only, the Day-of field removed |

---

## 10. Questions to make the sales team's points specific (before any build)

1. Russian: which screen and which message? A de-identified ZZ TEST copy of one chat, and whether the assistant answered it live, in shadow or not at all.
2. "POS: Line Items & Extras": which extras do you price by hand? (An outside entertainer, decoration, a photographer, a dish?) Each kind decides between D2 A and B.
3. New Booking: do you mean the Inbox's "Book the date" or the HR app's "New Event"? How often is a deposit paid in cash or by bank transfer instead of the link?
4. The print: which live party's print looked right? The code is the same on live and staging (see the top of this file). The difference is the party's data, so we need the example to see which rows made the staging print look worse.
5. Timeline duplicates: did they appear after AI Fill, or after typing a step by hand? The print marked by the operations lead shows AI-style pairs at one time ("Cake moment" and a cake step in other words).
