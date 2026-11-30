# The BEO redesign: a proposal to approve before anything is built

30 November 2026, revised the same day after two reviews (one from the users' side, one
from the control side; the "Review" section at the end lists every point and what was
done). Design only: nothing was built, changed or deployed. Based on the four reports in
this folder (`FEEDBACK_READING.md`, `CURRENT_FORM.md`, `AI_FILL_AND_PRINT.md`,
`FLOW_AND_ADJACENT.md`), the "before" pictures taken on staging today, the operations
lead's two pictures (the marked kitchen print and her drawing of the editor) and the
owner's rulings of 19 November (`../dropoff-beo-20261119/ANSWERS.md`). Code facts were
read on `origin/main` `b5c6af872`; the BEO is the same program on live, staging and main.

Every example below is invented and named "ZZ TEST". Staff are named by role. Where the
new feedback goes against an earlier owner ruling, this file does not decide it: it is a
numbered decision in `DECISIONS.md` (D1 to D39). Questions of fact are Q1 to Q18 in
section 10.

**Words.** On every screen and paper the till is called **the POS**, as the team says it.
"Till" stays only in code references.

**The idea in one paragraph.** The BEO becomes a page of its own, not a panel over the
calendar. It keeps the operations lead's four coloured sections. The sales team tries two
layouts on their own tablet and picks one: her **Summary view** (each part one line, a tap
opens it in place) or **All open**. Programme and timeline become one list, so a moment
can only be entered once. AI Fill puts every value in its own field and a person ticks
the ones that matter (times, counts, prices, allergies) one by one. Money is never added
up in the HR app: prices typed here are what the POS charges, and the page shows the
POS's figures in one strip under the four sections. The kitchen print says only "dish ×
how many", and the kitchen slips are brought into line with it (or the BEO says which
paper is the order). Nothing the owner kept is lost; several stored shapes change, and
section 8 lists them.

---

## 0. Before the demo: facts to check

These change the design, so they come first. None needs a build.

| # | Check | Why it matters | Who |
|---|---|---|---|
| F1 | Which device and screen the sales team uses for BEOs, and whether it has a hardware keyboard (Q11) | The layout, the header height with the on-screen keyboard open, and every click count | Sales team |
| F2 | Who on the sales team has a POS sign-in (Q16) | "Open in POS" opens a sign-in wall for anyone without one | Owner |
| F3 | Which HR app role the sales team holds (Q16) | Every role that may edit a BEO also counts as "manager" for the typed deposit (`server/auth-middleware.ts:150-151`, `shared/beoDepositManager.ts:12`) | Owner |
| F4 | Which paper the kitchen cooks from: the 11:00 kitchen slip, or the Staff BEO (Q13) | Decides whether the slips must follow the new kitchen rule (D15) | Operations lead |
| F5 | The 12 November picture with her print reference (images/31.jpg of the earlier session), full size (Q1) | The print's colours and blocks are drawn from it, not guessed (D21) | Owner |

---

## 1. What we heard, and what we propose

Ids are those of `FEEDBACK_READING.md`. "D" points to `DECISIONS.md`; "Q" to section 10.

| Id | What we heard | What we propose, or what we must ask |
|---|---|---|
| P1 | The kitchen print still shows set-menu slot labels ("Pizza 1"). | The kitchen prints the dish name and how many, nothing else (D13), from a kitchen name per set-menu choice (D14). |
| P2 | Only dish names and counts: no brackets, no extra labels. | No brackets, badges, prices or "*" in the Kitchen and Bar blocks (D16). A dish's own note goes on its own indented line ("3 of them: no chilli"). |
| P3 | Her example: count after the name, the same dish added up, "Chicken Fried Rice". | Dish name on the left, a bold "× 3" on the right (D19, Q5); the same dish is added up within a menu and time; "Chicken" prints "Chicken Fried Rice" from its kitchen name (D14). |
| P4 | No "Pizza 1, Pizza 2". | Covered by P1. |
| P5 | The kitchen only needs what to make and how many. | The rule for the whole Kitchen block. A choice the parent has not made prints as its own bold warning line, never silently dropped. |
| P6 | Copy her print reference: colours and separate blocks. | Two prints of the same party side by side in the demo: the layout approved on 19 November (SCRUM-1028), and the same order in coloured blocks (D21). Colours are matched to her 12 November picture once we have it (F5, Q1); until then they are marked as placeholders. |
| P7 | AI Fill did not put the bar and entertainment times in their fields. | Causes found in code. AI Fill puts every time in its own field; an outside company's show becomes an activity with its time (D28, D29). We need that party to confirm (Q4). |
| P8 | Make the editor look like her drawing; "the inputs are essentially the same". | Her drawing is a one-screen overview of one-line summaries. The demo offers it as the **Summary view** beside **All open**; the sales team picks on their own device (D1). |
| P9 | The sales team finds the current layout harder. | The demo is built for the sales team to try; five everyday tasks are counted before and after (section 4.5). |
| P10 | Opening Food & Drinks should open all its parts. | Summary view: one tap opens all four Food & Drinks parts together. All open: nothing to open. Empty parts shrink to one line ("No cake · Change"). |
| P11 | The kids' menu should not copy itself into the adults' menu. | The adults' part asks Own menu / Same as kids / No adults' food. Nothing is copied by the editor; the server's copy points are listed and each needs a decision (D6). |
| P12 | Adding or editing a timeline step makes duplicates. | Programme and timeline become one list (D22). Two bugs fixed. Same-minute food and drink steps join in one row. |
| P13 | Build the timeline from the BEO, but let managers add, edit or remove single steps. | Automatic rows come from the BEO's times and show what made them; everything people add is an activity. Re-timing, rewording and hiding are possible without a copy (D23); this needs a change to how steps are stored (section 8). |
| P14 | Type a price on an extra. | Food and drink extras already take a price the POS charges. For anything else, one interim path now: an "Other extra (type its price)" add-on on each package, which the POS already charges (D10). Proper extra lines later with the POS work. |
| P15 | She assumes the HR app and the POS are not linked yet. | They are: the POS reads the BEO's package, food, drinks, times and deposit, and the BEO shows the POS's bill. |
| P16 | The inbox AI does not recognise Russian. | Not a BEO matter. Likely cause found (the chat's language is decided from the first message only). A small Inbox fix of its own after one example (D39, Q7). |
| P17 | Enter the deposit amount and date when creating a booking. | Booking from the Inbox already takes the deposit by payment link and records its date. A deposit paid another way is D32; the booking flow is mapped in the demo and reviewed in step 3 (D38). |
| P18 | A notes field when creating a booking. | Step 3, landing in "Requests and notes for the team" (D38, Q17). |
| P19 | Enter booking information once and reuse it. | Already true on the Inbox path for most facts. The repetition is inside the BEO: repeat boxes are removed (D36), and the demo shows a "typed once here, shown there" map. |
| P20 | Fewer clicks, less retyping, nothing lost. | Summary or all-open layout, typed counts, "Add a dish…" boxes, moving the whole plan when the start changes, a draft kept on the device. Counted honestly in section 4.5, reading included. |
| P21 | Advise what the POS link could do instead of building now. | Section 6: what is built now, what the POS already gives, what waits for POS work. |
| P22 | "From the till" and "Deposit from the family chat" are confusing; shouldn't it come from the Inbox? | It already comes from the Inbox. Both titles go. Two chips in the header and one money strip under the four sections, in plain words (D31). |
| P23 | AI Fill still misses details. | Too vague to fix blind: we ask for examples (Q4) and keep a manual check on ZZ TEST chats before each AI Fill release (section 4.3). |
| P24 | The layout is overwhelming, too much typing, unclear fields. | Summary view, fewer boxes, a few grey words under each note box saying who reads it, sources behind a small ⓘ instead of sentences on every value. |
| P25 | The sales team should test it. | The demo needs the sales team's approval as well as the operations lead's and the owner's. |
| P26 | The live print is "much closer" than staging. | Same print program on both since 21 November: the difference is the parties' data (the live party carried fewer AI rows and less POS money) or the date she looked. We ask for the two prints (Q3). |
| P27 | A red stroke through the kids' service time on the print. | We ask what it means (Q10). We propose keeping the time in the heading (D18). |

---

## 2. The BEO as a page

### 2.1 Address and ways in

- **Address:** `/events/<party id>/beo`. One address, used from both places that show
  Events today. Who may edit: as today (the manager roles; see F3).
- **Calendar:** party chip → the small party details preview → **Open BEO**. The
  preview also shows "Still to pay ฿X" from the POS, so a money check stops there.
- **Kanban or list card:** one press opens the page.
- **Party Details (the read-only page for others):** unchanged; editors see an **Edit
  BEO** button that opens the page.
- **Inbox chat:** **Create BEO** / **Open BEO** opens the page; when AI Fill should run,
  it runs once and the address forgets it, so a reload does not run it again. Links
  already sent in older messages keep working (the Events page forwards them).
- **Another park's party, or a deleted one:** one message for both, "This party is not
  available to you", with a Back button. The server answers 404 for both on purpose
  (`verifyEventAccess`, `beo-routes.ts:486-492`); telling them apart would reveal that
  another park's party exists.

### 2.2 Back, saving and leaving

- **Back** ("← Events") returns to where the person came from: the same month, kanban
  or list, park filter and search. This needs the Events page's view, park filter and
  search moved into the address (its own build item, section 6).
- **One Save for the whole form** (D2). Today some parts save at once and others wait
  for Save, and Cancel silently loses typing. On the page everything the form holds
  waits for **Save**.
- **A draft is kept on the device.** The sales team switches to WhatsApp or the Inbox
  between fields, and a tablet browser often reloads a background tab. Every change is
  kept in the device's browser until Save. After a reload the page offers "Restore your
  unsaved changes from 15:42?" with **Restore** / **Discard**.
- **Actions that reach another system** say so on the button and work from the
  **saved** BEO: Send the menu link, Ask for another payment by link, Add a new dish to
  the POS menu. With unsaved changes they first ask "Save first?" (**Save and
  continue** / **Cancel**), so the family never gets an old set menu.
- **A deposit paid outside the link** (if D32 keeps it on the BEO) is its own action: it
  saves at once, on its own, and shows a confirmation with the amount, method, who and
  when. It never waits for Save.
- **Leaving with unsaved changes** (Back, the menu, closing the tab) asks: **Save and
  leave** / **Leave without saving** / **Stay**. The browser's own Back and tab closing
  can only be warned through the browser's generic question; the device draft covers
  them.
- **Print with unsaved changes** asks: **Save and print** / **Print the saved
  version**.
- **Money controls on every Save route.** Save, Save and leave, Save and print, Save and
  continue, and accepting AI values all go through the same two checks of SCRUM-1001,
  1002 and 1006:
  - when the main receipt is already paid and the Save adds priced items, it asks first
    whether to put them on an additional bill (`mayBillAtSave`,
    `beo-event-editor.tsx:1324-1326`); no route bills silently;
  - a line already paid at the POS cannot be removed or lowered
    (`paidLinesOf`, `beo-event-editor.tsx:3405-3410`). This covers the new ways to drop
    lines: switching Own menu to Same as kids or No adults' food, Undo AI, accepting an
    AI list, and typing a count below the paid quantity. The message is today's.
- **Changed elsewhere.** The Day-of view, the POS's kitchen edit, the POS's Edit party
  and another tab can change the same party while the page is open. Scope, kept small:
  - one version number per BEO, raised by every writer, including the POS and the
    Day-of view;
  - Save refuses on a mismatch and says "Changed by someone else at 15:40";
  - **Reload**: the page reloads, and the person's own changes are listed beside it to
    re-enter. No field-by-field merge screen.

### 2.3 The header and the status line

**Header (one line, sticky):** **← Events** · party title · **AI Fill** · **Save** · ⋯
(Print, Download PDF, Day-of view, Archive, managers' settings). While the on-screen
keyboard is open the header shrinks to Back and Save, so the typing area keeps its room.

**Status line (under the header, scrolls away):** chips, always in this order, each a
tap to jump to the detail:

| Chip | Examples (plain words) | Source |
|---|---|---|
| Status | "Tentative", "Confirmed" | the party |
| Deposit | green "Deposit ฿3,000 paid 23 Nov" / amber "No deposit yet" | the Inbox payment, or a deposit recorded outside the link |
| Bill | "Still to pay ฿9,850" / green "Paid at the POS" / amber "Extra bill open ฿420" / grey "No price yet: no package" | the POS |
| Allergies | red "Allergies: peanuts" / amber "No allergy recorded: check Requests" | every allergy source (section 4.7) |
| Menu choices | red "1 menu choice not made" (only when one is open) | the set menu |
| AI | yellow "AI filled · 6 to check" / grey "AI checked" | the page |
| Saved | grey "Saved 15:42" / yellow "Unsaved changes" | the page |

Below the chips, a row of section links with their state: "Event ✓ · Food & Drinks · 2
missing · Programme ✓ · Notes". A tap jumps there. Marks, not blocks: a half-filled BEO
can still be saved, as today.

### 2.4 Two layouts to try, sections and colours

The four sections of her drawing, in her order: **Event Info**, **Food & Drinks**,
**Programme & timeline**, **Notes**. Then one **money strip**, then **Parent
Experience** (folded, as today) and, only on parties that already have rows, **Older
invoice rows** (read-only, labelled "not the bill").

The demo offers two layouts of the same fields. The sales team chooses by trying both
on their own device (D1); we do not claim to follow her drawing until they have.

| | **A. Summary view** (her drawing) | **B. All open** |
|---|---|---|
| Event Info | Date, time, child, guests, host and package as inputs; contact, socks, slips time and final message as one summary line with a pencil | Every field an input |
| Food & Drinks | Kids menu, Adults menu, Bar, Setup / Table and Cake as one line each ("Kids menu · 14:45 · Margherita × 2, Hawaiian, …"). A tap on any of them opens all four menu parts together, in place | Every part open, every dish a row |
| Programme & timeline | One row per moment (time · name · people), as in her drawing; a tap edits it in place | The same list, with the note and people visible on every row |
| Notes | One dot-separated line with a pencil | Every note box open |
| Fits on one screen | About 1 to 1.5 screens of a landscape tablet | About 4 screens for a full party (to prove in the demo) |

**Colours.** Her section colours stay, but only as a thin coloured band on each section
heading and a thin left border: pink (Event Info), blue (Food & Drinks), purple
(Programme & timeline), amber (Notes). Everything read-only is grey. **One** colour means
"needs your attention": the yellow AI highlight, also used for "Unsaved changes". Red is
only for allergies and a menu choice not made.

### 2.5 Screen sizes

The main device is confirmed first (F1, Q11); the click counts of 4.5 are then redone on
that device with its on-screen keyboard.

| Width | Layout |
|---|---|
| **1366 px** and wider | Sections in two columns where it helps: Kids next to Adults, Bar next to Setup / Table. |
| **1024 px** (landscape tablet) | Kids and Adults side by side **only if** a dish row fits on one line in about 470 px (name, count, ⋯). The demo proves it; if it does not fit, they stack. |
| **768 px** (upright tablet) | One column. The section links scroll sideways. |
| **Phone** (below 600 px) | The same page stacked in one column (D3). Notes and allergies can be edited on a phone, because the floor may need them on the day; menus and money are edited on a tablet or computer, and a small banner says so. Editing on a phone works today in the side sheet, so this is the owner's decision as well as the sales team's. |

**Typing on a tablet.** Every match in an "Add…" box is tap-to-choose: Enter never picks
"the best match" (it could pick Chicken schnitzel for "chick…"). Times are typed boxes
("15:30") with a number keypad, not scroll wheels. Counts are typed boxes with − and +.

### 2.6 What each section holds

A small **ⓘ** beside a read-only value gives its source on tap ("From the package ZZ TEST
Gold", "Paid by link in the chat on 23 Nov"). Full sentences appear only where someone
must act ("Waiting for the parent · Send the menu link").

**Event Info (pink)**
- Date · Start–End · Room · Party host · Second host (optional).
- Birthday child · Turns · Guests planned: kids and adults · "Expected extra (add to the
  POS on arrival): + children / + adults" · Socks.
- Package picker, with ⓘ for what it includes. Its add-ons as a short list under it
  (as today, edited in place: D11), including the "Other extra (type its price)" line of
  D10.
- One summary line with a pencil (D4): "ZZ TEST Family · +66 00 000 0000 · slips print
  11:00 · final message saved". The pencil opens booking name, WhatsApp number, the slips
  time (shown in the line only when it differs from the package's), the calendar colour
  (studio events only) and the final message to the family (not printed).
- **No money in Event Info.** Money is in the header chips and the money strip.

**Food & Drinks (blue)**
- **Allergies** (red box, full width; under it: "Printed in red for the kitchen and the
  host") and the **No food for this party** tick.
- **Kitchen notes** ("Printed for the kitchen": food preferences, "no chilli at the
  kids' table", how to cut the fruit).
- **Kids menu**, served at [time]: the set-menu picker ("No set menu" is one of its
  choices); the parent's choices with a chip "Parent chose · 22 Nov" or "Waiting for the
  parent · Send the menu link"; one line per choice ("Pizza 1: Margherita ▾"; the slot
  stays in the editor, where it matters for the set); a choice not made shows red; the
  always-included dishes as one line; added dishes; an **Add a dish…** box.
- **Adults menu**: Own menu / Same as kids / No adults' food (D6), shown as "not chosen
  yet" in red until someone picks. Own menu: served at [time], its dishes, an **Add a
  dish…** box, and the line "Adults' preorder: 3 dishes, 7 portions · ฿1,190 (POS
  prices)" (D7; the figure comes from the POS, nothing is added up in the HR app).
- **Bar**, served at [time]: drinks; an **Add a drink…** box.
- **Setup / Table**: ready by, who, decoration ("Printed for setup"), tasks.
- **Cake**: no cake / our cake / own cake, how many, time, notes. No price box (D12).
  "No cake" is one line.

**Programme & timeline (purple)**: one list, section 4.2.

**Notes (amber)**
- **Requests and notes for the team** ("Printed for the host and the team"). Today's
  "POS Notes" box merges into it: the link to the POS never carried it, so a separate
  "note for reception" was a field leading nowhere (D5).
- On older parties only, read-only: values from boxes that no longer exist (D36).

**Money strip (under the four sections, grey)**: "Deposit ฿3,000 paid by link · 23 Nov ·
Still to pay ฿9,850 · POS figure at 15:42" with **See the POS breakdown** (read-only, in
place), **Ask for another payment by link** (if D33 keeps it) and **Record a deposit
paid outside the link** (if D32 keeps it on the BEO). **Open in POS** waits for D35.

---

## 3. Every current field: where it goes and how it is filled

How it is filled: **Typed** (a person types or picks it), **AI** (AI Fill proposes it,
highlighted until a person accepts it), **Inbox** (read-only, from the chat or its
payment), **POS** (read-only, from the POS), **Package** (from the chosen package),
**Gone** (removed or merged, with the reason).

| Today (where) | New place | How it is filled |
|---|---|---|
| Title (header and Event Info) | Header | Typed / AI / Inbox |
| Park picker (saves at once) | Header ⋯; changes with Save, asks first ("menus and package will be checked again") | Typed |
| "From the inbox" badge | Header ⓘ: "Booked from the chat" + Open chat | Inbox |
| Money badge ("฿X Due", "No Deposit", "Paid") | Header chips Deposit and Bill | Inbox / POS |
| AI Fill, Fetch from chat | One **AI Fill** button (section 4.3); on a filled BEO it keeps Fetch's "listed, not applied" rule for package, set menu and entertainment (D30) | n/a |
| Print, Download PDF | Header ⋯ | n/a |
| Section marks | Section links with ticks or "n missing" | n/a |
| Date, Start, End | Event Info | Typed / AI / Inbox |
| Child / Guest of Honor Name, Kid Turning Age | Event Info | Typed / AI / Inbox |
| Location | "Room", Event Info | Typed / AI |
| Expected Kids, Expected Adults | "Guests planned", one pair | Typed / AI / Inbox |
| Parent / Booking Name, WhatsApp Number | Summary line with pencil (D4) | Inbox (chat contact) / Typed / AI |
| Calendar Color (studio events) | Summary line, studio events only | Typed |
| Party Host, Entertainment Host | Event Info: "Party host", "Second host (optional)" | Typed / AI (applied only when ticked) |
| Package picker + Apply / Change / Remove | Event Info; choosing a package applies it (asks first when one is already applied) | Typed / AI |
| "Included: …" | ⓘ beside the package | Package |
| Package add-ons (qty, price, billable, notes) | Short list under the package, edited in place, as today (D11); plus "Other extra (type its price)" (D10) | Package / Typed |
| Expected extra + children, + adults; Socks | Event Info | Typed / AI |
| POS Name | **Gone** (D36). Older values print as before. Readers to change in the same build: the kanban's "package" progress mark (`routes.ts` `sectionProgress`, `partyDetails.packageName`) reads the package instead; AI approval stops writing it | n/a |
| POS Line Items (+ INCL / + EXTRA words, no price) | "Extras to remember: printed on the Staff BEO only, not on the POS bill". Priced extras go through D10 | Typed / AI |
| "Total · from the till" tile | Money strip | POS |
| Deposit + Deposit date (typed, managers) | D32: either the POS takes it as a party payment, or **Record a deposit paid outside the link** in the money strip | Typed / Inbox |
| Outstanding tile | Money strip, "Still to pay" | POS |
| Setup Ready by, Who, Decoration, Setup tasks, General Setup Notes | Setup / Table, no fold | Typed / AI |
| No food for this party | Food & Drinks top | Typed (AI never) |
| Kitchen & bar slips at | Summary line in Event Info (shown when it differs from the package's); managers change it | Package / Typed |
| Kitchen Notes | Food & Drinks | Typed / AI |
| Allergies & Dietary (Day-of view and the core admin events page; also written by New Event's AI assistant) and the Day-of "Dietary Notes" (`beo_kitchen_plans.dietary_notes`) | One **Allergies** box (D8, section 4.7) | Typed / AI |
| Kids service time, set menu, choices, Get Parent Link, Reset | Kids menu; Reset in ⋯ | Package / Inbox (parent link) / AI / Typed |
| "Send the menu choice link" (Billing) | Next to the set menu it belongs to | n/a |
| Dish row: SET/EXTRA badge | Kept small in the editor (it matters for the bill) | Package / Typed |
| Dish row: − count + (no typing) | Count box you can type in, with − and + | Typed / AI |
| Dish row: price box (EXTRA) | "฿120 each on the POS", pencil to change; this is what the POS charges | POS / Typed |
| Dish row: name, POS menu pick, POS code | One name box that searches the POS menu, tap to choose; the code in the row's ⋯ | Typed / AI |
| Dish row: note, own serving time | Small icons that show their value when set | Typed |
| + EXTRA, + NEW ITEM | One **Add a dish…** box; "Not on the menu? Add it" at the bottom, for food or drink only (anything else is pointed to D10's line) | Typed |
| Adults service time, "Different for adults" switch, adults' rows | Adults menu: Own / Same as kids / No adults' food (D6) | Typed / AI |
| Kitchen extras total | Adults' preorder line (D7) and the POS breakdown | POS |
| Cake (type, qty, included or extra, time, notes) | Cake part | Typed / AI |
| Cake price (EXTRA, never charged) | **Hidden** (D12). A cake to charge is added as a dish | n/a |
| Bar service time, bar rows, + CUSTOM DISH / + SET / + EXTRA | Bar; one **Add a drink…** box | Typed / AI |
| Entertainment Acts (name, time, people, note) | Programme & timeline rows | Typed / AI (people: Typed only) |
| Billed shows (only AI approval writes them) | Their own read-only rows in Programme & timeline: "on the POS bill ฿1,500" (D26) | AI |
| Activities (free text) | **Gone** (D36). Readers to change in the same build: the calendar preview and the POS's party page show the programme rows (names and times); the POS's Edit party stops sending "activities" (`apps/pos/src/api/parties.ts:452`); older text shown read-only and still printed | n/a |
| Other timed steps + "The timeline as saved" + Restore auto items | One **Programme & timeline** list (section 4.2) | Automatic / Typed / AI |
| Special Requests, POS Notes | "Requests and notes for the team" (D5) | Typed / AI |
| Final Message to Parent | Summary line in Event Info (not printed) | AI / Typed |
| Billing: "From the till" card | Money strip, "See the POS breakdown" | POS |
| Billing: "Deposit from the family's chat" | Money strip: the request's state in one line ("Link sent 23 Nov, not paid yet · Resend · Cancel"); after payment, D33 | Inbox |
| Billing: Financial Summary, Line Items, POS Entry Checklist | **Older invoice rows**: read-only, shown only on parties that already have rows, totals hidden, labelled "not the bill" (D31) | n/a |
| Parent Experience | Below the money strip, folded, unchanged | as today |
| Archive, Cancel, Save (footer) | Save in the header; Archive in ⋯; Cancel becomes Back with the unsaved-changes question | n/a |
| Event cake notes, Program name / details | Older parties: read-only | n/a |
| Edit Event dialog: Total Value, Prepayment amount, date, method | For birthdays read-only, "Change the deposit in the BEO" (D31, D32). Total Value is also the POS's base price for the party-tab bill (`party-tab.ts:347`): read-only for birthdays | Inbox / manager |
| Events kanban and list card, calendar month stats (sum of the app's own invoice rows, `routes.ts:18237-18250`) | Show the POS's figure, or say "app estimate" (D31) | POS |

Net effect: the deposit has one place; the package one name; entertainment one home;
notes three boxes with who reads each; the money told once, from the POS.

---

## 4. Interaction rules

### 4.1 Kids' and adults' menus are filled independently

- **Stored shape changes.** Today `menus.adultsDiffer` is a yes/no (`shared/
  kitchenAdults.ts:96-102`), "own menu, still empty" and "no adults' food" are the same
  stored state, and every reader treats a missing or "no" value as "same as kids". So the
  BEO stores an explicit **adults' mode**: own / same / none / not chosen.
- **Readers changed in the same build:** the POS's view of the party (a new HR app
  migration replacing the view of `0060`), the kitchen slips (`party-slips.ts`), the
  print (`pdf.ts:939`), the Day-of view, the POS's kitchen edit
  (`tillKitchenEdit.ts:150-153`), `beoPaidLines.ts:56`, `beoBillingSource.ts:20` and the
  kitchen plan's body schema. Older parties are read as today (no value = same as kids;
  a stored list = own).
- **"Not chosen" on the POS** is a warning, never a silent "same as kids": the POS's
  party page and the slips say "Adults' food not chosen yet: ask the birthday manager".
- **Nothing is copied by the editor.** Own menu starts empty. The copy points that exist
  today each get a line in D6:
  - the parent's set-menu submission writes the kids' choices into an adults' own list
    (`beo-routes.ts:146-185`);
  - AI approval does the same (`beoAiApprove.ts:655-717`);
  - the POS's kitchen edit (`tillKitchenEdit.ts:284, 315`);
  - the Day-of switch (`beo-day-of-view.tsx:503-509`).
  We recommend that the set menu stays the kids' menu, and an own adults' list is never
  filled from it.
- **Same as kids** shows one line in the editor, "Adults eat the kids' menu".
- **AI Fill** fills each list from what the chat says for kids and for adults. It
  chooses "Same as kids" only when the chat says so; otherwise it leaves "not chosen" for
  a person. This reverses AI Fill's default today ("the adults eat what the kids eat
  unless the message says otherwise", `aiFill.ts:99`) and SCRUM-829 ("the adults' section
  starts from the kids'"); both are listed in D6.
- **On the print:** "Kids menu · 12 kids, 2 more may come"; for Same as kids, "Adults eat
  the kids' menu: the quantities above are for 12 kids and 10 adults" (wording to confirm
  with the operations lead, Q14).

### 4.2 Programme & timeline: one list, built from the BEO, no duplicates

**One list** (D22). The separate "Other timed steps" and the separate Activities list go.

- **Automatic rows**, in grey, with ⓘ naming what made them: setup ready (ready by),
  guests arrive (start), food served (each menu's time and each dish with its own time),
  drinks (bar time), cake, and the end. Food and drink rows at the same minute join into
  one row: "15:30 Food and drinks: kids' menu, adults' menu, bar" (fits R14, food steps
  kept short).
- **Every row people add is an activity**, from a single **Add to the programme…** box:
  time, name (from the park's list, or typed), optional people, optional note. An
  outside company's show is an activity with the mark "Outside company" (no price).
  There is no bare "typed step" any more.
- **Billed shows** (from the park's list, today written only by AI approval) are their
  own rows with a read-only "on the POS bill ฿1,500". Until D26 is decided, an activity
  added by hand is never charged.
- **Change an automatic row's time** = change its source field (editing "Drinks" from
  14:30 to 15:00 changes the bar time). Not for "Guests arrive" and "End": those are the
  party's start and end, changed in Event Info, because they move the POS, the calendar
  and the slips. A joined food row is re-timed per dish or menu, in Food & Drinks.
- **Add words to an automatic row** (D23): "Guests arrive: photos at the photo zone,
  free play". The words stay with that row through later time changes and Save. When AI
  Fill finds extra words for an automatic row, it adds them here instead of making a
  second row.
- **Remove an automatic row** asks first, because its time may still be in use: "The
  drinks are still planned for 14:30. **Remove the time** / **Hide from the timeline
  only** / **Cancel**". Hiding keeps the time for the bar and the kitchen; the row goes
  to "Hidden (1) · Show again", one row at a time.
- **No second row for the same moment.** When a new activity's name reads like an
  automatic row of the same kind at the same minute (arrival, food, drinks, cake; a word
  list in English, Thai and Russian), the page says "This is already 'Cake moment' at
  16:00" with **Add these words to 'Cake moment'** (the default) and **Keep as its own
  activity**. The second button stays because a word list can be wrong ("Cake
  decorating workshop" is a real activity); it makes a full activity with people and a
  place in the Entertainment block, never a bare step.
- **A new row gets its own id the moment it is created**, so a double press, Enter plus
  a click, or a retry cannot store it twice.
- **Two bugs fixed:** Enter on a new step leaves the saved step on screen and editing it
  stores it again; "Load into Editor" stores every AI step again on each run.
- **Moving the party.** When the start time changes, the page asks "Move the whole plan
  by +60 min? (setup, menus, bar, cake, activities)" with **Move all** / **Only the
  start** (D25). Today typed steps move with the start (they are stored as minutes after
  it, `shared/beoTimeline.ts:405-413`) but the bar, menu, cake and activity times do not,
  so the run sheet scrambles.
- **Older parties** (D24): their typed rows that repeat an automatic one still print
  (R23) until someone removes them. The owner gets a one-time list of upcoming parties
  with likely repeats, so they can be cleaned before the day; the editor marks each
  "Looks like a repeat of 'Cake moment'" with **Keep both** / **Remove this one**.
- **Stored shape changes** (section 8): stable ids for automatic rows (today food rows
  are keyed by their time, `kids_food::13:00`, and setup and service rows by their
  position, `beoTimeline.ts:222-224`, so a hidden or reworded row would come back when
  its time changes); a per-row wording table (today every Save rewrites the stored
  automatic rows from their sources, `beo-routes.ts:444-450`); a per-row "show again"
  route (only "show all again" exists); and checked request bodies on the timeline
  routes (today PATCH and PUT spread the body unchecked, `beo-routes.ts:1585-1622`, so a
  typed row could overwrite `isSystemGenerated` or `sourceKey`).
- **Who may change it:** anyone who may edit the BEO (D23). Each change is recorded
  (section 7).

### 4.3 AI Fill on the page, checked by a person

- **One button, AI Fill.** On a party booked from a chat it reads the whole chat; on
  another party it asks for pasted text. The separate review window goes (D27).
- **Proposals sit in their own fields**, yellow, with a small "AI" tag. A tap on ⓘ shows
  the chat line ("Family, 23 Nov 14:05: 'drinks at half past three please'"). The header
  chip says "AI filled · 12 to check".
- **What a person must tick one by one:** the date and the park; start and end; guest
  counts; the package; allergies; every time (menus, bar, cake, each activity); every
  dish or drink with a price; the party host. A tick is one tap on the value.
- **What one press may accept:** low-risk text only: notes, decoration, setup tasks, and
  words added to an automatic row. The button reads **Accept all notes here (4)** and
  is offered per section, only once that section has been on screen.
- **Never offered for one press:** package and set-menu choices once the parent has
  submitted, billed shows, any price.
- **Never overwrite silently.** Where a field already holds a different value: "AI
  suggests 16:00 (now 15:00)" with **Use** / **Keep**. For lists: a row with the same
  dish, drink or activity shows "AI suggests 8 (now 6)"; a new row is marked "new"; a
  row the chat no longer mentions is flagged "not in the chat any more" but never
  removed by AI.
- **Saving with values still yellow** asks once: "4 AI values are not checked yet":
  **Show me** / **Save without them** (the unchecked values are not saved). There is no
  "Accept and save", and accepting never bills new priced items without the
  additional-bill question of 2.2.
- **One writer of AI values: today's server approval** (`beoAiApprove.ts`). It writes
  the package, the set-menu choices (keeping a parent's own choice for groups the AI did
  not approve, `:541-579`), billed shows, activities, setup, host and the deposit asked,
  in one transaction; it holds paid lines and refuses to record a chat payment claim
  (`:970-983`); and it writes the `beo_ai_fill` approval record (`:987`). The page sends
  it only the accepted fields. This is its own build step with its own approval
  (section 6), because Save (`PUT /beo`) carries none of package, set-menu choices,
  billed shows, activities or timeline.
- **Times go into their fields** (bar, menus, cake, each activity); a range "15:30–17:00"
  gives the start (D29). An outside company's show becomes an activity "Outside
  company" with its time (D28). AI Fill never writes a timeline row for something that
  has a field.
- **Kept rules:** AI Fill never records money received; never fills the "No food" tick,
  the calendar colour or the people on an activity; and never writes a question the
  family did not answer (SCRUM-1035): such a field stays empty with a grey "Asked in the
  chat, no answer yet".
- **One home per kind of note:** allergies → Allergies; food preferences → Kitchen notes;
  decoration → Decoration; everything else for the team → Requests and notes. AI Fill
  stops writing allergies into Special Requests if D8 chooses one Allergies box.
- **Checking AI Fill before each release:** a manual check, not a gate in CI. About ten
  ZZ TEST chats (English, Thai and Russian; an outside show; a bar time as a range; an
  adults' own menu) are run against the real model with a key put in place for the run
  only and removed after. Each field has a pass mark; the results are recorded in the
  repository. Today every AI Fill test scripts the model's answer, so real misses go
  unseen.
- **Later, wide screens:** a fold-out chat panel beside the page for parties booked from
  a chat, so the checker reads the chat and the values side by side. Not in the first
  build.

### 4.4 Fewer clicks by design

- Summary view (one-line parts that open in place) or All open, chosen by the team.
- **Add a dish…**, **Add a drink…**, **Add to the programme…** at the end of each list:
  type, tap the match, type the count. No "+" button first.
- Counts and times are typed.
- One Save; the package applies on choosing it; moving the start moves the plan.
- Read-only values replace boxes people used to retype (deposit, package name, contact).

### 4.5 Clicks before and after (counted from the code and the design; to redo on the real device)

"Taps" include every press of a value to tick it. "Read" counts the values a person must
actually look at.

| Task | Before: taps / typed | After: taps / typed | What changes |
|---|---|---|---|
| (a) New BEO from the chat with AI Fill, checked | ≈ 20 / ≈ 8, plus reading a 9-part review | **≈ 25 / ≈ 4**, about 16 values read and ticked where they sit | About the same number of taps, but each important value is ticked where it lives and recorded. No correction typing: no bar time to retype, no duplicate rows to delete, no Special Requests to clean, the magician arrives as an activity with its time. Inbox steps unchanged (4 / 2). |
| (b) Add an activity with a time and two staff (from the calendar) | 10–11 / 4 | **≈ 10 / 4** (≈ 9 from kanban) | Same effort; it now goes through Save (no lost or half-stored rows) and the timeline shows it at once. |
| (c) Kids' menu plus a separate adults' menu, with counts and times | ≈ 30–33 / ≈ 7–10 | **≈ 18 / ≈ 10** (Summary view; 17 All open) | No copy of six kids' lines and six deletes; counts typed (twelve pizzas is "12"). |
| (d) Check what the family still owes | 2–4, with several different figures | **1** (the calendar preview) or 2 (the page's chip) | One figure, the POS's, named as such. |
| (e) Move the party one hour later | ≈ 9 / ≈ 8 (start, setup, two menus, bar, cake, two activities, Save) | **3 / 1** (start, Move all, Save) | The whole plan moves together. |

### 4.6 Extras: one path now, one later

An "extra" can be typed in too many places today. On the page:

| Kind | Where | Charged? |
|---|---|---|
| Food or drink | Kids, Adults or Bar, with its price (as today) | Yes, at the typed price |
| Not on the POS menu, food or drink | "Not on the menu? Add it" (asks "food or drink?" first) | Yes |
| Anything else (outside entertainer, decoration, photographer) | **Now:** the package's "Other extra (type its price)" add-on line, name and price typed on the party (D10). **Later, with the POS work:** proper extra lines | Yes (the POS already charges add-ons, view `0060` lines 32-44) |
| A reminder with no price | "Extras to remember: printed on the Staff BEO only, not on the POS bill" | No |
| The cake | No price box (D12) | No; add a charged cake as a dish |
| Older invoice rows | Read-only, only on parties that have them | No |

Nothing made through "Not on the menu? Add it" reaches the kitchen or bar unless it is
food or drink, so "Magician × 1" never prints in the Kitchen block.

### 4.7 Allergies

- **One place, every source.** The header chip, the red box and the print read every
  allergy source until D8 settles one home: `core_events.allergies_notes` (also written by
  the core admin events page and New Event's AI assistant), the Day-of view's
  `beo_kitchen_plans.dietary_notes` (edited on the day and never printed today), and the
  lines of Special Requests that AI Fill marked as allergies (the owner's 12 November rule,
  `shared/beoAiFill.ts:403-406`).
- **Never an "all clear".** When nothing is recorded, the chip says "No allergy recorded:
  check Requests", not nothing.
- **If D8 chooses one Allergies box:** a one-time move of upcoming parties' allergy lines
  into it, AI Fill writes there, and the Day-of "Dietary Notes" box merges into it.
- **The POS's kitchen and bar slips carry no allergies, kitchen notes or requests**
  today (neither the view of `0060` nor `party-slips.ts`). Whether the kitchen slip
  should print the allergy line is D9.

---

## 5. The Staff BEO print

### 5.1 Two prints of the same party, for the approvers

The 19 November layout (SCRUM-1028, approved) stays the base: header; a band of two
boxes (the party's facts left, the package right); the one timeline as a TIME / ACTIVITY
/ WHO table; then Kitchen on the left and Setup, Bar, Entertainment, Cake, Notes on the
right; a footer naming the party on every page.

The demo shows the same ZZ TEST party printed two ways (D21):

- **A. As approved on 19 November**, plain, with the new kitchen rules.
- **B. The same order in coloured blocks**: each part a bordered box with a tinted
  heading band. The colours shown are placeholders taken from the editor's sections
  until her 12 November picture arrives (F5); then they are matched to it, and every
  difference from her picture becomes a numbered question.

Nothing is added to the order of A: no separate allergy block above the timeline, no
reception band. Allergies sit at the top of the Kitchen block and in Notes, where the
approved layout already prints them.

### 5.2 The Kitchen block, as it will print (ZZ TEST party)

```
KITCHEN
┌──────────────────────────────────────────────┐
│ ALLERGIES  ZZ TEST: one child allergic to     │   red border, full text,
│            peanuts; no nuts at the kids' table│   repeated on page 2
└──────────────────────────────────────────────┘
Kitchen notes: ZZ TEST cut the grapes in half

Kids menu · 12 kids, 2 more may come · served 14:45
  Margherita                                   × 2
  Hawaiian                                     × 1
  Chicken Fried Rice                           × 4
      3 of them: no chilli
  Mini Pancakes                                × 2
  French Fries                                 × 3
  Vegetable Sticks                             × 2
  At 16:00
  Fruit Skewers                                × 2

Adults menu · 10 adults, 3 more may come · served 15:30
  Pad Thai                                     × 4
  Spring Rolls                                 × 2
  At 16:00
  Fruit Platter                                × 1
```

When a choice is still open, its line reads in bold: "**1 pizza: not chosen yet, ask the
birthday manager**". Bar: "Served 14:30", then "Lemonade × 6", "Orange Juice × 4", one per
line. When the Kitchen block continues on page 2, the menu heading and the allergy line
are printed again at the top.

### 5.3 The Kitchen block's rules

1. One line per dish: the dish name on the left, a bold "× 3" on the right (D19). No
   "1x" in front. No brackets. No slot labels (D13). No SET/EXTRA badges, prices or "*"
   (D16). No set-menu box or "Received" date.
2. **Added up:** the same dish in the same menu at the same time is one line, its count
   the total. A dish split by a note prints its total, then the split on an indented
   line ("3 of them: no chilli"). A set and an extra of the same dish join if D17 says so.
3. **A dish with its own time** goes under a sub-heading "At 16:00", the same in both
   menus.
4. **Adults** print as their own list with their own count and time; or one line, "Adults
   eat the kids' menu: the quantities above are for 12 kids and 10 adults"; or "No
   adults' food". A party whose adults' food is not chosen prints "Adults' food not
   chosen yet: ask the birthday manager" in bold.
5. **A choice not made** prints as its own bold line, never dropped (above). The editor
   shows the same as a red chip.
6. **The serving time stays in each menu's heading** unless she tells us her red stroke
   meant "remove it" (D18, Q10).
7. **"Adult Waffles"** stays the name of the package's waffles on the BEO and print only
   (SCRUM-1042; D20). Where it is served, kids' table or adults', is asked first (Q15)
   before it is printed under a heading.
8. **Kitchen names and portions** come from Settings (D14 and 5.6).
9. The full allergy text is repeated at the top of the Kitchen block, never "see above".
10. "No food for this party" prints one line in place of the menus.

### 5.4 Money on the print

The 12 November reference showed no deposit or outstanding figure, and the live print she
found calmer carried less POS money. The options are D16:

- **A. No money on the Staff BEO** (recommended): the package box says what is included;
  reception reads the bill on the POS, where it is always up to date.
- **B. A small reception box**, totals only, with the time it was printed: "Extras on
  the POS bill ฿960 · 1 extra without a price: Fruit platter · Deposit ฿3,000 paid ·
  printed 15:42". Never "dish × how many" again, so a cook cannot read the order twice.
- **C. As ruled on 19 November:** prices on the lines and the "*" (R24).

Whatever is chosen, the Kitchen and Bar blocks carry no money.

### 5.5 The kitchen slips

The POS's kitchen and bar slips are a second paper for the same food. Today a set-menu
choice prints as "group: option" (`partyChoiceName`, `packages/shared/src/party-slips.ts:
111`: "Pizza 1: Margharita", "Fried Rice: Chicken"), one line per slot, and the
package's waffles as "Mini Waffles" (owner ruling, SCRUM-1042). After this design the
Staff BEO says "Margherita × 2" and "Chicken Fried Rice" while the 11:00 slip says
something else for the same food. So:

- we ask which paper the kitchen cooks from (F4, Q13);
- D15 decides: the slips follow the same "dish × how many" rule and the same kitchen
  names (POS work, step 2), or the Staff BEO says "The kitchen slip is the order" and the
  two papers keep their own formats. "Adult Waffles" against "Mini Waffles" is part of
  the same decision.

### 5.6 Kitchen names for set-menu choices: a program change, done safely

Renaming set-menu options in Settings is not "data only":

- a choice's POS code is looked up by the option's name (`optionProductCodes ->>
  itemName`, view `0060` lines 78 and 349), so renaming "Chicken" loses the POS code
  (and the slip's printer) on every booked party whose stored line still says "Chicken";
- a choice's POS name and its group come from the group label (view `0060` lines 81 and
  352), and the slip prints "label: option";
- a stored note "(Old label)" counts as the group mark only while it equals the current
  label, so after a rename every booked party's slips print "(Fried Rice)" as a real
  note;
- older lines without a group id are matched to their group by that same note
  (`setMenuResolve.ts:83-109`), which the print-time label strip needs too.

So D14 recommends a **kitchen name and portions per option**, kept beside the option in
Settings and used only by the print (and the slips if D15 says so). Nothing is renamed;
POS codes, the parent's menu link and booked parties are untouched. Then:

- the print uses a set menu's kitchen names only once all its options have one; until
  then that set menu prints as today, and the editor says "Kitchen names missing for ZZ
  TEST Set";
- until portions are filled, the print reads a count written in a label or name ("x2",
  "x3"), as `COUNT_IN_NAME` already does for names, so "Mini Pancakes (Sweets x2)" becomes
  "Mini Pancakes × 2", never × 1;
- the operations lead fills kitchen names and portions with us, set menu by set menu
  (Q18), and checks one upcoming party's print per set menu on staging.

If the owner prefers renaming (D14 A), it needs its own plan: rekey the POS codes,
rewrite the notes of booked parties, keep old names as aliases, no label renames while
parties are booked on that set menu, and a check of the parent's menu link on an upcoming
party after the rename.

---

## 6. Build now, and what waits

Sizes are rough: S (a day or two), M (about a week), L (more).

| Step | What | Size | Why now or why later |
|---|---|---|---|
| **0. Before the demo** | F1 to F5 (section 0) | none | They change the design. |
| **1a. HR app** | The page: address, Back, one Save, device draft, "Save first?", header and status line, section links, Summary or All open (D1) | M | The main complaint, HR app only. |
| 1a | Events filters (view, park, search) in the address, so Back returns to the same place | S | Needed for Back. |
| 1a | One version number per BEO, raised by every writer (HR app, Day-of, the POS's kitchen edit and Edit party), Save refuses on a mismatch | M | No lost work, no silent overwrite. Touches the POS's writes. |
| 1a | Fields regrouped, summary line, who-reads hints, POS wording, one Allergies box reading every source | M | Same. |
| 1a | Records of who did what (section 7) | S | Control. |
| 1b. HR app and the POS's view | Adults' mode stored; every reader changed; "not chosen" warning on the POS and slips (4.1) | M | Changes what the POS reads, so it ships with a POS check. |
| 1c. HR app | Programme & timeline: one list, stable row ids, wording table, per-row show again, checked route bodies, move-the-plan, the two bug fixes (4.2) | M–L | The duplicates the team reported. |
| 1d. HR app | Staff BEO print: kitchen rules, two-column counts, open choices shown, money per D16, layout per D21 | M | Waits for D13 to D21 and the 12 November picture. |
| 1d | Kitchen names and portions per set-menu option, filled with the operations lead | S + data | Waits for D14. |
| 1e. HR app, own approval | AI Fill on the page through the server approval, ticks, list matching, the manual check on ZZ TEST chats | L | The largest rewrite of the plan; costed and approved on its own. |
| 1f. Server, small, now | The POS's Edit party: deposit, deposit date and base price accepted only from manager-level permission at the platform route; the HR app's event write refuses a deposit change that does not come from a manager; the screen becomes read-only after | S | Reception can change a deposit today, around the managers-only rule (D34). |
| 1g. HR app | Calendar preview shows "Still to pay" and the programme rows; Events cards show the POS figure; New Event asks the start time, no 10 and 5, opens the page (D37) | S | Stops wrong data. |
| 1h. Settings data | "Other extra (type its price)" add-on on each package (D10) | data | The sales team's price on an extra, without POS work. |
| **2. With the POS** | Slips follow the kitchen rule (D15), allergy line on the kitchen slip (D9), proper non-food extra lines, Open in POS as a read-only party view (D35), Activities removed from the POS's Edit party (D36) | M each | The POS's reading and settlement change together. |
| **3. Booking flow** | One review of Inbox "Book the date" and the HR app's New Event: notes at booking, package at booking, a deposit paid another way per D32 (D38) | M | Done once for both ways in. The demo shows the map. |
| **Separate: Inbox** | Russian: read each customer message's language from its script, the newest wins over the stored label, staff can override (D39) | S | One real example confirms it first (Q7). |

What the existing link with the POS already gives, so nothing is built for it: the POS
reads the BEO's package, guests, add-ons, food, drinks, times, cake and deposit; extra
guests are counted at settlement; additional bills have their own receipts; a deposit
paid by link is written in automatically; extra dishes and drinks take the price typed in
the BEO.

---

## 7. Control kept

- **Money is never added up in the HR app; prices typed here are what the POS charges.**
  The page shows the POS's figures; "Still to pay" is the same figure the POS's party page
  shows (the settlement bill with tab charges and payments, `partySettlementBill.ts:
  105-113`), not the earlier quote. The Events cards and month stats show the POS's
  figure or say "app estimate". Older invoice rows are read-only and say "not the bill".
- **Every Save route keeps the two money checks** of SCRUM-1001/1002/1006 (2.2).
- **A deposit paid outside the link** (D32): today every role that may edit a BEO also
  passes the "manager" check for the typed deposit, so "managers only" restricts nothing
  on this page; and a deposit recorded in the HR app has no cash-drawer record at the
  POS, so it never reconciles at End of Day. The options in D32 say how to keep control:
  take it at the POS as a party payment, or a narrower permission. Either way: it adds
  to an online deposit (or replaces the figure; D32 says which), it is never lowered
  below the amount paid through the gateway (SCRUM-840), and the method (cash or
  transfer), who and when are stored.
- **The POS's back door is closed at the server** (step 1f, D34), then on screen.
- **Allergies are prominent and never falsely clear** (4.7).
- **Permissions as today.** The page is for the roles that edit BEOs; others keep the
  read-only Party Details. The same park checks apply.
- **A record of who did what.** What exists today: only `beo_ai_fill` activity rows, on
  the fill run (`ai-routes.ts:532`) and on the server approval (`beoAiApprove.ts:987`,
  with counts and sources). A BEO Save writes no activity record; the timeline routes
  write none; a typed deposit only stamps the last writer on the party
  (`partyDeposit.ts:132`). New records to build (step 1a):
  - every Save: who, when, which sections changed;
  - a deposit paid outside the link: who, when, amount, method, before and after;
  - AI values accepted or undone: which fields and how many, never chat words;
  - hiding, showing and rewording a timeline row;
  - the server approval's `beo_ai_fill` row stays.
- **AI is checked by a person:** times, counts, prices, allergies and the host are ticked
  one by one; one press accepts only notes; AI never overwrites without showing both;
  never writes an unanswered question; never records money.
- **Older parties keep working.** They are read as today wherever a stored shape
  changes; values from removed boxes still show read-only and still print; old links
  keep working.
- **No silent defaults.** Adults' food must be chosen; the POS warns when it is not; a
  choice not made prints; New Event asks the start time.
- **No lost work.** A draft on the device, "Save first?" before outside actions, the
  version check on Save.

---

## 8. What changes shape in storage

Said plainly, because "nothing stored changes" was wrong:

| Change | Why | Readers to change with it |
|---|---|---|
| Adults' mode (own / same / none / not chosen) | 4.1 | POS view (new migration replacing `0060`'s), slips, print, Day-of, POS kitchen edit, paid lines, billing source, kitchen plan schema |
| Stable ids for automatic timeline rows; wording per row; per-row hide and show | 4.2 | Timeline builder, Day-of, print; existing hidden rows migrated |
| Kitchen name and portions per set-menu option (if D14 C) | 5.6 | Print (slips if D15 A) |
| Method, who and when on a deposit paid outside the link (if D32 keeps it in the HR app) | 7 | Money strip, records |
| One version number per BEO | 2.2 | Every writer, including the POS |
| A link between an activity and its billed show (only if D26 A) | 4.2 | POS view, settlement |
| One Allergies home (if D8 A), with a one-time move | 4.7 | Header, Food & Drinks, print, Day-of, AI Fill |

---

## 9. Decisions

The final list, with options, recommendations and who answers, is `DECISIONS.md` (D1 to
D39). Any option that goes against an owner ruling is marked "waiting for the owner's
decision" in the demo.

---

## 10. What we must ask for

From the operations lead and the sales team:

1. **Q1. Her Staff BEO print reference**, as the original full-size file (the 12
   November picture, or newer).
2. **Q2. The original of her editor drawing** (the copy we have is small).
3. **Q3. The two prints she compared** ("live closer than staging"), and roughly when.
4. **Q4. The party where the bar and entertainment times were typed by hand**: date,
   park, and how AI Fill was run. Any other "AI missed this" example.
5. **Q5. Count before or after the dish name** ("Margherita × 2" or "2 × Margherita"),
   and the same on the kitchen slip? (Her 12 November reference put it in front for the
   adults.) Our proposal is D19.
6. **Q6. One timeline duplicate:** the party, the steps, what was done, a screenshot.
7. **Q7. One Russian conversation**, de-identified, and which screen failed. From the
   owner: whether that number runs the assistant live or in shadow.
8. **Q8. Which extras need a typed price** (outside entertainer, decoration,
   photographer, cake?), and how often.
9. **Q9. Where bookings start** (Inbox or New Event), and how often a deposit is paid in
   cash or by transfer.
10. **Q10. The red stroke over "Service: 15:30"**: remove the time, wrong time, or just
    where the bracket starts?
11. **Q11. The device:** who on the sales team tests the demo, on which device and screen
    size, with or without a keyboard. Is a one-line summary of each part enough, as in
    her drawing, or do they want every list open? (D1.)
12. **Q12. One serving time or two:** her drawing has one time beside the Kids menu. One
    time for kids and adults together, or each menu its own, as today?
13. **Q13. Which paper the kitchen cooks from:** the 11:00 kitchen slip or the Staff BEO?
14. **Q14. "Adults eat the kids' menu":** are the kids' quantities meant to feed the
    adults too, or does the kitchen add portions for them?
15. **Q15. Where "Adult Waffles" are served:** the kids' table or the adults'?
16. **Q16. POS sign-ins and roles:** who on the sales team has a POS sign-in, and which
    HR app role they hold (owner).
17. **Q17. Notes at booking:** what goes in them, and where they should show later.
18. **Q18. Kitchen names and portions:** the kitchen's own name for each set-menu choice,
    and whether "Sweets x2" means two portions.

---

## Appendix: one ZZ TEST party for the demo page

Used everywhere in the demo, so the before and after match. Each dish appears once.

- **Party:** ZZ TEST Birthday, Saturday 12 Dec 2026, 14:00–17:00, Central Floresta,
  Party Room A, Confirmed, booked from a chat.
- **Child:** ZZ TEST Mila, turns 6.
- **Guests:** 12 kids + 10 adults planned. Expected extra: +2 children, +3 adults.
  Socks: paid at reception on arrival.
- **Hosts:** party host ZZ TEST Host A; second host ZZ TEST Host B.
- **Package:** ZZ TEST Gold: 10 kids + 4 adults included, play, programme, cake. Slips
  print at 11:00 (the package's time).
- **Money (invented):** deposit ฿3,000 paid by link in the chat on 23 Nov; still to pay
  ฿9,850 (the POS's figure).
- **Allergies:** ZZ TEST: one child allergic to peanuts; no nuts at the kids' table.
- **Kids' menu:** set menu ZZ TEST Set, chosen by the parent through the link on 22 Nov,
  served 14:45: Pizza 1 and Pizza 3 Margherita, Pizza 2 Hawaiian, Fried Rice: Chicken
  (kitchen name Chicken Fried Rice), Sweets ×2: Mini Pancakes; always included French
  Fries × 3, Vegetable Sticks × 2, and Fruit Skewers × 2 at 16:00. Added (from the chat):
  Chicken Fried Rice × 3, no chilli, ฿120 each on the POS.
- **Adults' menu:** own menu, served 15:30: Pad Thai × 4, Spring Rolls × 2, and Fruit
  Platter × 1 at 16:00. Adults' preorder ฿1,190 at POS prices (invented).
- **Bar:** served 14:30: Lemonade × 6, Orange Juice × 4.
- **Cake:** own cake, 16:00, candles.
- **Programme:** 15:00 Magician (outside company), ZZ TEST Staff A and ZZ TEST Staff B;
  15:45 ZZ TEST Bubble show (park list, on the POS bill ฿1,500).
- **Setup:** ready 13:30, ZZ TEST Setup team, Balloon arch, Table cloths; decoration ZZ
  TEST 20 blue and silver balloons.
- **Notes:** "ZZ TEST: a quiet corner for the grandparents"; kitchen notes "ZZ TEST cut
  the grapes in half".

The demo lets people try the five tasks of 4.5 and shows: both layouts; the AI highlight
with per-value ticks and "Accept the notes"; adding, editing and removing programme rows
without a duplicate; the "This is already 'Cake moment'" message; moving the start time;
a choice not made; the unsaved-changes state; both prints of the same party.

---

## Review

Two reviews of the first version: **U** = the users' side, **C** = the control side.
"Changed" means the design above now does what is described; "Partly" means part is
taken and part is not, with the reason; "Rejected" gives the reason.

| # | Issue (short) | What was done |
|---|---|---|
| U1 | Her drawing is a one-screen summary; "all open" is the opposite; Q11 and Q20 dropped | **Changed.** Two layouts in the demo, Summary view (hers) and All open, for the sales team to choose on their own device (2.4, D1). Q11 (summary enough?) and Q20 (one serving time or two) are back as Q11 and Q12. We no longer claim to follow her drawing until it has been tried. |
| U2 | Programme and Timeline are two lists; "Add anyway" lets duplicates through | **Changed.** One list, "Programme & timeline"; automatic rows grey with their source; every added row is an activity from one "Add to the programme…" box; the bare typed step is gone (4.2, D22). "Add anyway" is gone; the second button is now "Keep as its own activity", which makes a full activity, because C11 shows a word list can misfire (see C11). |
| U3 | The kitchen gets two papers: slips still say "Pizza 1: Margharita" and "Mini Waffles" | **Changed.** We ask which paper the kitchen cooks from (F4, Q13); D15 decides whether the slips follow the same rule or the BEO says the slip is the order; "Adult Waffles" against "Mini Waffles" is inside D15 (5.5). |
| U4 | Removing slot labels before the set-menu tidy prints wrong food; renaming loses POS codes | **Changed.** D14 now recommends a kitchen name and portions per option, print-only, with no rename; a set menu prints the new way only once all its options have kitchen names; until portions are filled the print reads "x2" from labels and names. The rename option keeps its own safety plan (5.6). |
| U5 | An unchosen choice drops off the kitchen list | **Changed.** It prints as a bold line ("1 pizza: not chosen yet, ask the birthday manager") and shows as a red chip in the header (5.3 rule 5, 2.3). |
| U6 | The print mock-up broke her rules (brackets, two dishes a line, two time formats, "see above", run-on timeline) | **Changed.** The mock-up (5.2) and the demo print: one dish per line, no brackets in Kitchen and Bar, one "At 16:00" sub-heading for both menus, the full allergy text in the Kitchen block, the timeline as a TIME / ACTIVITY / WHO table, headings and allergies repeated on page 2. |
| U7 | "Till" in about ten labels beside "Open in POS"; reception labels lead nowhere | **Changed.** "POS" everywhere on screen and paper. The words-only list is "Extras to remember: printed on the Staff BEO only, not on the POS bill"; the reception note merges into "Requests and notes for the team" (D5). |
| U8 | "Accept all" makes every AI value "checked" in one press, and "Accept and save" can bill | **Changed.** One press accepts only notes, decoration, setup tasks and row wording, per section and only once shown; the date, times, counts, package, allergies, host and priced items each need their own tick; "Accept and save" is removed; accepting never bills without the additional-bill question. Task (a) recounted with reading (4.3, 4.5). |
| U9 | Invented print colours and a money box her reference never had | **Partly.** The money box is gone; D16 offers "no money on the Staff BEO" first, and a totals-only box with a printed-at time as the alternative. The print keeps the approved block order (5.1). We could not get the 12 November picture inside this workflow, so the demo print shows placeholder colours clearly marked as such; the colours are matched to her picture before anything is built (F5, D21). |
| U10 | Header too tall for a tablet with the keyboard open; "Enter takes the best match" | **Changed.** One-line sticky header, chips in a status line that scrolls away, header shrinks while the keyboard is open; every match is tap-to-choose; times are typed boxes; the device is confirmed first and the counts redone on it (2.3, 2.5, F1). |
| U11 | Lost work on reload; outside actions act on the old saved BEO; cash deposit unclear | **Changed.** Device draft with "Restore your unsaved changes?"; "Save first?" before outside actions; the deposit outside the link saves at once on its own with a confirmation (2.2). |
| U12 | Seven places to type an extra; no interim price for non-food extras | **Changed.** One interim path: "Other extra (type its price)" add-on on each package (D10); price boxes that do not charge are hidden (cake) or read-only (older invoice rows); "Not on the menu? Add it" only for food or drink (4.6). |
| U13 | About ten note boxes with unclear readers | **Changed.** Grey "who reads it" under each box; reception note merged; "Allergies & dietary" renamed "Allergies" with food preferences in Kitchen notes; one home per kind of note for AI Fill (2.6, 4.3, D5). |
| U14 | Source sentences on every value add text | **Changed.** Values in plain words with a small ⓘ for the source; full sentences only where someone must act (2.6). |
| U15 | Timeline rules hurt the host's run sheet | **Changed.** Removing a row whose field holds a time asks first (Remove the time / Hide only / Cancel); AI's extra words join the automatic row; same-minute food and drink rows join; the owner gets a one-time list of upcoming parties with likely repeats (4.2, D24). |
| U16 | Moving the start time scrambles the plan | **Changed.** "Move the whole plan by +60 min?" with Move all / Only the start; task (e) added (4.2, 4.5, D25). |
| U17 | "Not chosen" and "No adults' food" do not exist in storage; print wording unclear | **Changed.** Stored adults' mode; the POS warns on "not chosen"; print wording "quantities above are for 12 kids and 10 adults" and "2 more may come", to confirm (4.1, Q14). |
| U18 | Adults' preorder count and total missing | **Changed.** "Adults' preorder: 3 dishes, 7 portions · ฿1,190 (POS prices)" on the Adults menu line, from the POS (D7). |
| U19 | Money four times on one page, first section a money screen | **Changed.** Two header chips and one strip under the four sections; no money in Event Info; older invoice rows read-only, only where they exist, totals hidden, "not the bill" (2.6, D31). |
| U20 | "Managers only" restricts nothing; HR-app cash never reconciles | **Changed.** Both facts are in D32 and section 7; "take it at the POS as a party payment" is offered as the option that keeps control; the button is named "Record a deposit paid outside the link". |
| U21 | Removing Activities empties the calendar preview and the POS party page | **Changed.** Both read the programme rows in the same build; every reader of Activities and POS Name is listed (section 3, D36). |
| U22 | D9 should recommend a summary line for auto-filled fields | **Changed.** D4 recommends one read-only summary line with a pencil for booking name, WhatsApp, slips time, socks, final message and calendar colour. Socks stays an input in the Summary view's Event Info row because it is asked on most parties. |
| U23 | Count after the name is hard to scan; Q5 dropped | **Changed.** Two columns, name left and a bold "× 3" right (D19); Q5 is back. |
| U24 | Nobody checked whether the sales team can open the POS | **Changed.** F2; until D35, the page shows the POS breakdown in place, read-only, instead of linking out. |
| U25 | The booking flow is deferred with no picture | **Changed.** The demo has a "typed once here, shown there" map for Inbox Book the date, New Event, the BEO and the POS, today and after step 3 (D38). |
| U26 | Slips time on every BEO; empty parts take full space | **Changed.** Slips time only in the summary line, shown when it differs from the package's; empty parts shrink to one line (2.6). |
| U27 | Amber and yellow carry four meanings | **Changed.** Section colours only as thin heading bands; one attention colour (the AI yellow, also for unsaved changes); grey for read-only; red only for allergies and an open choice (2.4). |
| U28 | Demo party contradicts itself | **Changed.** Each dish appears once; the split dish prints its total with the split; "Adult Waffles" left out of the demo until Q15 is answered (Appendix). |
| U29 | AI Fill run again can duplicate list rows | **Changed.** List matching: same row "AI suggests 8 (now 6)", new rows marked new, rows no longer in the chat flagged, never removed by AI (4.3). |
| U30 | A fold-out chat panel on wide screens | **Partly.** Accepted as a later item for wide screens; not in the first build or the demo, to keep step 1e's size known (4.3). |
| C1 | The red chip reads one allergy field; most parties keep allergies in Special Requests; "today only on Day-of" was wrong | **Changed.** Chip, box and print read every source; never an "all clear"; one-time move and AI change only if D8 A; Day-of "Dietary Notes" merged; the slips carry no allergies, now D9 (4.7, section 3). |
| C2 | Adults' choices cannot be stored today; every reader treats "missing" as same; the server copies in four places | **Changed.** Stored adults' mode with every reader listed; "not chosen" is a warning on the POS; each copy point is listed in D6 with a recommendation; SCRUM-829 and AI Fill's default are named as earlier rulings in D6 (4.1, section 8). |
| C3 | Renaming set-menu options breaks POS codes, slip names and notes; the slips keep their own format | **Changed.** D14 recommends a print-only kitchen name; the rename option carries its own plan and a ban on label renames while parties are booked; D15 decides the slips (5.5, 5.6). |
| C4 | The "record of who did what" claims are not in the code | **Changed.** Section 7 says what exists and lists the new records as build items; the server approval row stays. |
| C5 | AI writing into fields means re-plumbing the server approval; Accept all removes controls; Fetch's "listed, not applied" rule | **Changed.** The server approval stays the only writer; the page sends it the accepted fields; exclusions as listed; Fetch's rule kept for catalogue parts on a filled BEO (D30); AI Fill is its own step with its own approval (4.3, step 1e). |
| C6 | New Save routes skip the additional-bill question and the paid-line refusal | **Changed.** Every Save route asks the question; Own/Same/None, Undo AI, accepting AI lists and typed counts refuse to remove or lower a paid line (2.2); both are on the demo checklist. |
| C7 | Billed shows from the editor are a new way to put money on the bill | **Changed.** It is now D26. Until decided, billed shows are read-only rows "on the POS bill" and hand-added activities stay uncharged; if approved, an explicit activity-to-charge link, and deleting an activity asks about its charge. |
| C8 | "Money is shown, never typed" and "one figure everywhere" were false | **Changed.** Headline reworded; Events cards and month stats get the POS figure or "app estimate"; Total Value and the POS base price added to the clean-up; "Still to pay" named as the POS party page's figure (section 3, section 7, D31). |
| C9 | Making the POS deposit box read-only on screen leaves the door open | **Changed.** Step 1f fixes it at the platform route and in the HR app's event write first, the screen second (D34). |
| C10 | The POS keeps writing Activities; POS Name has other readers | **Changed.** The POS's Edit party stops sending activities (step 2, D36); POS Name's kanban reader and AI approval's write are changed in the same build (section 3). |
| C11 | The timeline rules conflict with how rows are stored | **Changed.** Stable ids, a wording table, per-row show again, checked route bodies listed as stored-shape changes; start and end excluded from re-timing; joined food rows re-timed per dish or menu; the same-kind check uses an English, Thai and Russian word list and never blocks ("Keep as its own activity"); see U2 for how this meets the users' review (4.2, section 8). |
| C12 | "Changed elsewhere" was understated | **Changed.** Scoped to one version number per BEO, a refusing Save, and "Reload, your typing is listed to re-enter"; estimated separately with the filters-in-the-address work (2.2, section 6). |
| C13 | "Open in POS" needs a POS sign-in and a station | **Changed.** Not a link in step 1; D35 offers a read-only party view by sign-in hand-off (no station, no payments) in step 2, or the breakdown in place only. |
| C14 | The block print silently changed the approved SCRUM-1028 layout | **Changed.** The block print keeps the approved order; D21 asks "as approved, or in coloured blocks", and the demo shows both prints of the same party (5.1). |
| C15 | Deposit meanings undefined (adds or replaces, method, second request, who) | **Changed.** D32 asks adds-to or replaces, keeps the gateway floor, stores method, who and when; the second online request is D33; the sales team's roles are checked first (F3). |
| C16 | Add-ons kept editable against the 19 November ruling | **Changed.** It is now D11, recommending "as today" because D10's interim path needs it. |
| C17 | Phone read-only removes something that works | **Changed.** D3 is now the owner's as well; phone editing kept for notes and allergies (2.5). |
| C18 | Two messages reveal that another park's party exists | **Changed.** One message, "This party is not available to you" (2.1). |
| C19 | The real-model quality check read like a CI gate | **Changed.** A manual check before release, key in place only for the run, pass mark per field, results in the repository (4.3). |
| C20 | One-line dish rows at 1024 px are assumed | **Changed.** The demo proves it at 1024 px; if a row does not fit, the menus stack (2.5). |
