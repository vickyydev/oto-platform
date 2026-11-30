# BEO redesign: the UX brief for the full-screen BEO

30 November 2026. This brief is for the canvas boards. Nothing has been built, changed or deployed.
The repository was only read.

**Read in full:** `FEEDBACK_READING.md`, `CURRENT_FORM.md`, `AI_FILL_AND_PRINT.md`,
`FLOW_AND_ADJACENT.md`, `DESIGN.md` and `DECISIONS.md` (worktree
`C:/oto-lanes/beo-redesign-20261130`, folder `docs/progress/plans/beo-redesign-20261130`).

**Pictures read:**
- the operations lead's drawing of the editor (`her-drawing.png`);
- the real print she marked in red (`marked-print.png`; it shows a child's name, which is
  never copied);
- the seven screens of today (`before-*.png`).

**Brand read:** the HR app's theme (`apps/oto-app/client/src/index.css`) and its logo
(`apps/oto-app/client/public/oto-logo.png`).

**Rules for every board:**
- Use only the invented party in section 8.
- Name staff by role. The operations lead's name never appears on a board.
- Use short, plain English labels.
- On screens and on paper, the till is called **the POS**.

**Where data comes from.** Each piece of information in section 2 carries one or more of
these marks:

| Mark | Meaning |
|---|---|
| **TYPED** | Typed or picked by staff |
| **AI** | Filled by AI Fill, for a person to check |
| **INBOX** | Read-only, from the Inbox: the chat, its contact, its payment link, the family's menu link |
| **POS** | Read-only, from the POS |
| **PACKAGE** | From the chosen package |
| **SYSTEM** | Worked out by the system |

---

## 0. The idea

The BEO opens as a **full-screen modal** over the Events page. It covers the whole window,
with **"← Calendar"** at the top left. Inside is one workspace with three zones under a
sticky header:

1. **Overview rail** (left). This is her drawing: one line per part, kept up to date as
   staff type. Each part has a tick or a count, and a tap jumps to that part.
2. **Workspace** (centre). Her four coloured sections, in her order: Event & guests, Food
   & drinks, Programme, Notes. Then a read-only Money card and a folded Family links panel.
   - **Every working part is open.** Nothing has to be opened before it can be read or
     changed.
   - **Values show as calm text.** A tap turns a value into an input right where it is.
3. **Programme rail** (right, on wide screens). The day's plan, built from the BEO's times
   as staff type. People add, edit and hide moments here. It is one list, so the same
   moment cannot appear twice.

**The header** carries:
- the party's name, date, time, room and park;
- the status chips: deposit, still to pay, allergy, AI values to check, saved or not.

**AI Fill** turns the same screen into a review mode. It no longer opens a second window.
**There is one Save.** A draft is kept on the device until Save.

**What is new compared with `DESIGN.md`.** The owner found the earlier proposal not
ambitious enough. Its findings, controls and decisions D1 to D39 still stand. These things
change:

| Topic | `DESIGN.md` | This brief |
|---|---|---|
| Container | A page at its own address | A full-screen modal over Events, as the owner asked on 30 November |
| Layout | Two layouts to try (Summary view, All open) | One layout that does both: the overview rail gives her one-line summary, and the workspace has every part open. D1 is reframed in section 6 |
| Visual design | Thin colour bands | A real visual system: brand colours, tinted section headers with icon tiles, chips, quiet inputs and clear type (section 7) |
| AI review | Highlights in the page | A review mode with the chat's evidence beside each value, and "Next to check" (4.10) |
| Programme | One list inside the form | One list, shown live in a rail on wide screens beside the fields that feed it (4.9) |

**Why a modal, and not a page.** These are build facts from `CURRENT_FORM.md` section 1. The
build confirms them.
- **Back keeps the view.** The Events page stays loaded underneath, so its view, park filter
  and search survive with no extra work. A separate page would lose them unless they moved
  into the address.
- **Old links keep working.** The Inbox link (`?beo=<id>&fill=inbox`) works as it does today.
  The platform's `beoPathOf` does not change, and links in messages already sent still open.
- **The browser's Back button closes the modal.** One history entry is added when the modal
  opens. Back closes it, through the unsaved-changes question.
- **No lost typing.** There is no "outside" to click, so typing can no longer be lost by a
  stray click. Today a click outside the side sheet closes it with no warning.

**Design principles**

1. **Know the party at a glance.** The header and the overview rail answer "where does this
   party stand?" without scrolling.
2. **Nothing to open.** Working parts have no folds. Rare panels may fold: Family links,
   older invoice rows, the POS breakdown.
3. **One home per value.** Times live in their fields, and the programme is built from them.
   Each kind of note has one box.
4. **The POS owns money.** The page shows the POS's figures. It never adds up money itself.
5. **AI proposes, a person checks.** The check happens where the value lives.
6. **Calm by default, loud only when it matters.** Red is for allergies and for a menu choice
   not yet made.
7. **Built for a tablet first.** Touch targets are 44 px. Typing is short. The keyboard never
   covers Save.
8. **Nothing is lost.** The device keeps a draft, the page asks before leaving, and older
   parties open and print as before.

**The layout at 1440 px.** The modal sits 16 px in from each edge, over the dimmed calendar.

```
┌ ← Calendar │ ZZ TEST Mila turns 6                               AI Fill   Print ▾   ⋯   [ Save ] ┐
│            │ Sat 12 Dec 2026 · 14:00–17:00 · Party Room A · OTO Central Floresta       Saved 15:42  │
├────────────┴────────────────────────────────────────────────────────────────────────────────────┤
│ Confirmed · Deposit ฿3,000 paid 23 Nov · Still to pay ฿9,850 · [Allergy: peanuts] · From WhatsApp│
├──────────────────┬──────────────────────────────────────────────┬────────────────────────────────┤
│ OVERVIEW  (256)  │ WORKSPACE  (about 800, scrolls)              │ PROGRAMME  (352, sticky)       │
│ Event & guests ✓ │ [rose]   Event & guests                      │ [time][ Add to the programme ] │
│  Sat 12 Dec …    │ [blue]   Food & drinks                       │ 13:30 Setup ready        auto  │
│ Food & drinks ✓  │          Allergy · Kitchen notes             │ 14:00 Guests arrive · photo …  │
│  Allergy: peanuts│          Kids' menu    │ Adults' food        │ 14:30 Drinks             auto  │
│  Kids' 12 · 14:45│          Bar           │ Setup & table       │ 14:45 Kids' menu served  auto  │
│  …               │          Cake                                │ 15:00 Magician · Outside co.   │
│ Programme ✓      │ [yellow] Notes                               │ 15:45 Bubble Show · POS bill   │
│ Notes ✓          │ [slate]  Money (read-only, from the POS)     │ …                              │
│ Money            │ ▸ Family links                               │ 17:00 Party ends         auto  │
└──────────────────┴──────────────────────────────────────────────┴────────────────────────────────┘
```

---

## 1. Who uses the BEO, where, on what, and for what

### 1.1 People

| Who | Where | Device | What they do with the BEO |
|---|---|---|---|
| **Sales team** (the birthday managers): the daily users who must approve the design (P25) | At a desk, between family chats on WhatsApp and in the Inbox, often interrupted | Mostly a tablet, sometimes a computer. The model, the way it is held and whether it has a keyboard are not yet confirmed (F1, Q11) | Build and change BEOs from the families' chats. The chats are in English, Thai and Russian; the screen is in English |
| **Operations lead** (Maria) | Office | Computer | Sets the standard for the BEO and its print, and approves them. Does not fill BEOs every day (P25) |
| **Managers and the owner** | Office | Computer | Check money, take deposits paid outside the link, archive parties |
| **Kitchen** | Kitchen | Paper: the Staff BEO (Kitchen and Bar blocks), and the POS kitchen slips printed at the slips time (11:00 for this package) | Cook what is listed, in the amounts listed. The printer may be black and white |
| **Party hosts** (ZZ TEST Host A, ZZ TEST Host B) | Party floor | The printed Staff BEO, and the Day-of view on a phone | Run the day: timeline, setup, notes, allergies. Tick moments on the day |
| **Setup team** | Party room | The printed Setup block | Have the room ready by 13:30 |
| **Reception** | Counter | The POS party page | Settle the party and charge extra guests and socks on arrival. Read "On arrival" from the print. Does not use the BEO editor: non-managers see the read-only Party Details page |
| **The family** | WhatsApp | Phone | Get the payment link, the menu link and the final message. Never sees the BEO |

### 1.2 Their jobs, most frequent first

Frequency is estimated from the booking flow. The sales team should confirm it.

| # | Job | Who | How often | What hurts today |
|---|---|---|---|---|
| J1 | **Check where a party stands:** paid? still to pay? allergy? menu choices in? anything missing? | Sales team, managers | Many short looks per party | Money appears in four places under four different words. Sections must be opened one by one |
| J2 | **Change it during the week** as the chat goes on: guest counts, a dish, the adults' menu, a time, a show, a note | Sales team | 3 to 6 times per party | Folds. The adults' menu copies the kids' menu. Timeline steps appear twice. Cancel loses typing without asking |
| J3 | **Build the BEO from the family's chat after the deposit:** Inbox → Create BEO → AI Fill → check → Save | Sales team | Once per party; the longest job | Bar and show times land in the wrong place. An outside company's show turns into text. The review is a separate window. About 8 values are typed again |
| J4 | **Give the kitchen, hosts and setup a clear print** | Sales team, operations lead | 1 to 2 times per party | Kitchen lines carry slot labels, brackets, badges and prices. Timeline steps repeat. There are no coloured blocks |
| J5 | **Change things on the day:** extra guests, an allergy note, a moment moved | Hosts (Day-of view), sales team | 0 to 2 times per party | It happens on a phone. The Day-of view is a separate panel |
| J6 | **Manager money actions:** ask for another payment by link, record a deposit paid outside the link, archive | Managers | Rare | The panels are confusing. "Managers only" does not actually restrict anyone today (D32) |

**What each job decides in the design:**
- **J3** decides the structure: it has the most taps and the most complaints.
- **J1** decides the header and the overview rail: it is the most frequent reason to open a
  BEO.
- **J2** decides how editing works: in place, with no folds.
- **J4** decides the print board.

**Limits the design must respect:**
- **Interruptions.** Staff switch to WhatsApp mid-field, and tablets reload tabs left in the
  background. So the device keeps a draft.
- **The on-screen keyboard** takes about half the height of a landscape tablet. So the
  header shrinks to one row while it is open, and Save stays visible.
- **English is often a second language.** So labels are short and plain.
- **The print may come out in black and white.** So colour never carries meaning on its own.

---

## 2. Everything the BEO holds, grouped the way staff think

Nothing is dropped. Each row gives its source and its new home. "Today" names the current
place where that helps. **"Awaiting the owner"** marks anything that depends on a decision
(section 6).

### 2.1 The party: who, when, where (Event & guests, rose)

| Information | Source | New home | Note |
|---|---|---|---|
| Party name ("ZZ TEST Mila turns 6") | SYSTEM (made from child and age) + INBOX + AI; TYPED to rename | Header, large. "Rename" in ⋯ | Today: the header and the Event Info "Title" |
| Date | INBOX + AI; TYPED | Event card; header second line | Already checked by staff in "Book the date", so no second tick |
| Start and end | INBOX (start) + AI (end); TYPED. With no end: start + 3 h (SYSTEM) | Event card, one time-range control showing "3 h"; header second line | Changing the start offers to move the whole plan (D25) |
| Park | INBOX ("Book the date"); TYPED | Header second line. Changed from ⋯, with a warning: "Menus and package will be checked again" | Today it saves the moment it changes; new: waits for Save |
| Room | AI; TYPED | Event card, "Room" | Today: "Location" |
| Status (Tentative or Confirmed) | SYSTEM | Header chip | |
| Booked from the chat | INBOX | Header chip "From WhatsApp · 22 Nov", which opens the chat | Today: the "From the inbox" badge |
| Birthday child | INBOX + AI; TYPED | Event card, "Birthday child" | Today: "Child / Guest of Honor Name" |
| Age turning | INBOX + AI; TYPED | Event card, "Turns" | Today: "Kid Turning Age". If missing, also flagged in Family links |
| Booking name and WhatsApp number | INBOX (chat contact) + AI; TYPED | One "Family contact" line with a pencil and "Open chat" (D4) | Kept; only shown more compactly |
| Party host | AI (ticked); TYPED | Event card, person picker | Today: a separate "Party Host" part |
| Second host | AI (ticked); TYPED | Event card, person picker | Today: "Entertainment Host (Optional)"; printed as "Backup" |
| Calendar colour | TYPED | ⋯, studio events only | Not shown on birthdays |

### 2.2 Guests and package (Event & guests)

| Information | Source | New home | Note |
|---|---|---|---|
| Guests planned: kids and adults | INBOX + AI; TYPED | Event card: two steppers in one group, "Kids 12 · Adults 10" | |
| Guests beyond the package | SYSTEM (a count only: 10 adults − 4 included = 6) | A helper line under the steppers: "6 adults beyond the package · the POS prices them" | New. A count, never money |
| Package | AI (matched to the catalogue); TYPED | Event card picker. Picking applies it; replacing one asks first | Today: an "Apply Package" button that saves at once |
| What the package includes | PACKAGE | Chip beside the picker: "12 kids + 4 adults included". ⓘ gives the full list | |
| Package add-ons (quantity, price, billable, note) | PACKAGE; TYPED (D11, awaiting the owner) | A short list under the package | The POS charges billable add-ons |
| "Other extra (type its price)" | A PACKAGE line; name and price TYPED (D10, awaiting the owner) | In the add-ons list | New. The only way to price a non-food extra now |
| Expected extra guests (+ kids, + adults) | AI (only a count the family writes); TYPED | "On arrival at the POS" box in the Event card | Printed only; never sent to the POS (owner ruling) |
| Socks | AI; TYPED | Same box: a segmented control of today's choices. "Other" opens a note | |
| Package base price (stored) | SYSTEM (kept, never typed) | Not shown | The POS prices the party |

### 2.3 Food (Food & drinks, blue)

| Information | Source | New home | Note |
|---|---|---|---|
| Allergies | TYPED + AI. Today it has three homes: Special Requests lines, the Day-of "Allergies & Dietary" box, and the Day-of "Dietary Notes" | Top of Food & drinks, in a red-outlined box. Also a header chip, the first line of the overview rail and the top of the print's Kitchen block | Reads every source until D8 picks one home (awaiting the owner). Never shows "all clear" |
| No food for this party | TYPED (AI never sets it) | Switch in the Food & drinks header. When on, the menus shrink to one line | |
| Kitchen notes | AI; TYPED (the Day-of view can edit it too) | Under Allergies. Hint: "Printed for the kitchen" | |
| Kitchen slips print at | PACKAGE (11:00); TYPED by managers | Food & drinks header, small: "Kitchen slips print 11:00 · from the package" | Today it saves the moment it changes; new: waits for Save |
| Kids' menu: serving time | AI (in its own field); TYPED | Kids' menu header, time field "Served 14:45" | Makes "Kids' menu served" on the programme |
| Kids' menu: set menu on or off, and which set | PACKAGE; TYPED | Kids' menu header picker. "No set menu" is one of its choices | |
| The family's choices (slot → dish) | INBOX (the family's menu link) + AI ("chosen in the chat"); TYPED | Kids' menu rows. The slot ("Pizza 1") shows as small grey text in the editor only | The stored lines and their slots stay as they are today |
| Menu link: send, state, copy, reset | INBOX (posted by the assistant) | Chip in the Kids' menu header: "Family's choices in", or "Waiting for the family · Send the menu link". Copy and Reset sit in the menu's ⋯ | Today split between the Kids Menu part and Billing |
| Always-included dishes and portions | PACKAGE | Kids' menu rows tagged "Included" | |
| Added dishes: name, count, POS item, Set or Extra, price for an extra, own serving time, note | AI; TYPED. The price comes from the POS menu or is TYPED | Dish rows with a stepper, and an "Add a dish" box. Code, own time, note and price sit in the row's ⋯; once set they also show under the dish | The price typed is what the POS charges. Internal billing flags are kept as today |
| A dish not on the POS menu | TYPED (creates a POS party item) | "Not on the menu? Add it" at the end of the "Add a dish" results. It asks food or drink first | Reaches the POS, so it asks "Save first?" |
| Paid at the POS | POS | Lock icon on the row. The count cannot go below what is already paid | Rules of SCRUM-1001, 1002 and 1006 |
| Adults' food: Own menu, Same as kids, No adults' food, or Not chosen yet | TYPED. AI chooses only when the chat says so (D6, awaiting the owner) | Adults' food header, segmented control. Shows "Not chosen yet" until someone picks | Today: a switch that copies the kids' menu |
| Adults' serving time | AI; TYPED | Adults' food header, "Served 15:30" | |
| Adults' dishes | AI; TYPED | Adults' rows, built like the kids' rows | |
| Adults' preorder count and total | SYSTEM (count) + POS (total) (D7, awaiting the owner) | Under the adults' list: "3 dishes · 7 portions". The total comes from the POS | The example party has no figure for this, so the boards show counts only |
| Kitchen extras total | POS | Money, inside the POS breakdown | Today: a line under the adults' menu |
| Cake: none, ours or own; how many; included or extra; time; notes | AI; TYPED | Cake part: a segmented control, a count, a time and a note | Makes "Cake moment" on the programme |
| Cake price | TYPED today, but never charged | Hidden (D12, awaiting the owner). A cake to charge is added as a dish | |
| The event's own cake notes (older field) | TYPED earlier, on the Day-of view | Cake part, read-only, under "From the earlier form". Still printed | |

### 2.4 Drinks (Food & drinks)

| Information | Source | New home | Note |
|---|---|---|---|
| Bar serving time | AI (in its own field, D29); TYPED | Bar header, "Served 14:30" | Makes "Drinks" on the programme |
| Drinks: name, count, POS item, Set or Extra, price for an extra, own time, note | AI; TYPED | Bar rows with steppers, and an "Add a drink" box | Today: "+ CUSTOM DISH / + SET / + EXTRA" |

### 2.5 Room and setup (Food & drinks, "Setup & table")

| Information | Source | New home | Note |
|---|---|---|---|
| Ready by | AI; TYPED | Setup & table, "Ready by 13:30" | Makes "Setup ready" on the programme |
| Who sets up | AI (ticked); TYPED | Person or team picker | |
| Decoration | AI; TYPED | Setup & table. Hint: "Printed for setup" | |
| Setup tasks, each with a note | AI; TYPED | Chips with × and "+ Add task". A tap on a chip shows its note | |
| General setup notes | TYPED | Setup & table, always open | Today hidden inside a fold |

### 2.6 The day's programme (Programme, indigo)

| Information | Source | New home | Note |
|---|---|---|---|
| Setup ready | SYSTEM (from "ready by") | Automatic row | |
| Guests arrive | SYSTEM (from the start); extra words TYPED or AI ("photo zone, free play") | Automatic row, with the extra words beside it (D23) | |
| Drinks | SYSTEM (the bar time, or a drink's own time) | Automatic row | |
| Kids' menu served, Adults' menu served | SYSTEM (the serving times, or a dish's own time) | Automatic rows. Food and drinks at the same minute join into one row | |
| Cake moment | SYSTEM (the cake time and cake words) | Automatic row | |
| Party ends | SYSTEM (from the end) | Automatic row | |
| A park show on the POS bill (ZZ TEST Bubble Show) | AI (written when the review is approved); its price from the POS | A row tagged "On the POS bill ฿1,500" | A show picked by hand: D26, awaiting the owner |
| An activity: name, time, people, note; run by staff or an outside company | TYPED; AI for an outside show (D28, awaiting the owner) | A row. An outside show is tagged "Outside company · not on the POS bill" | Today: Entertainment Acts |
| Hidden automatic rows | TYPED (D23, awaiting the owner) | "Hidden (n) · Show again" at the foot of the list | Today: "Restore auto items" |
| Older typed steps ("Other timed steps") | TYPED or AI earlier | Rows. A likely repeat is flagged: "Looks like a repeat of 'Cake moment' · Keep both · Remove this one" (D24) | |
| "Activities" free text | TYPED or AI earlier | Removed (D36, awaiting the owner). Older text stays read-only in Programme and is still printed. The calendar preview reads the rows instead | |
| Programme name and details (older fields) | TYPED earlier | Read-only, under "From the earlier form". Still printed | |
| "The timeline as saved" | SYSTEM | Gone: the list itself is the timeline | |
| Ticks on the day | TYPED (Day-of view) | Day-of view, unchanged | |

### 2.7 Notes and messages (Notes, yellow)

| Information | Source | New home | Note |
|---|---|---|---|
| Notes for the team (today two boxes: Special Requests and POS Notes) | AI; TYPED | One box. Hint: "Printed for the host and the team" (D5) | Lines AI could not place land here only after a person accepts them |
| Extras to remember (today: the POS part's line items with INCL or EXTRA, words and a note) | AI; TYPED | A short list. Hint: "Printed on the Staff BEO only · not on the POS bill" | |
| Final message to the family | AI (the team's last message); TYPED | One line with a pencil. Hint: "Not printed" | |
| POS Name (a second package name) | AI; TYPED | Removed (D36, awaiting the owner). Older values still print | |
| Notes on a dish, drink, task or activity | TYPED | On their row, shown under it once set | |

### 2.8 Money (Money, slate; read-only except for manager actions)

| Information | Source | New home | Note |
|---|---|---|---|
| Deposit paid: amount, date, how | INBOX (payment link) | Header chip "Deposit ฿3,000 paid 23 Nov", and the Money card | The party's one deposit |
| Still to pay | POS | Header chip "Still to pay ฿9,850", and the Money card with "POS figure at 15:42 · Refresh" | |
| The bill in detail: package, guests beyond it, add-ons, shows on the bill, extra dishes and drinks, deposit | POS | Money card → "See the POS breakdown". Opens in place, read-only | |
| Quote PDF. After settlement: receipt, station, payments, additional bills | POS | Inside the breakdown | |
| Refresh | SYSTEM (every minute) and a manual link | "Refresh" beside the figure's time | Today: "Refresh from the till" |
| Ask for another payment by link: amount, state, resend, cancel | INBOX; amount TYPED; managers (D33, awaiting the owner) | A Money card action | Today: "Deposit from the family's chat" |
| The deposit asked for in the chat (amount) | AI | Pre-fills the amount of the payment request | |
| "Payment claimed in chat" | AI (never recorded) | A note in the AI review only | |
| Deposit paid outside the link (cash or transfer) | TYPED, managers (D32, awaiting the owner) | Recommended: not on the BEO. The card says "Cash deposit? Take it at the POS as a party payment". The other option is a manager button, "Record a deposit paid outside the link" | Today: two typed boxes |
| The app's own invoice rows: Financial Summary, Line Items, Add Manual, POS Entry Checklist | TYPED earlier | "Older invoice rows · not the bill": read-only, shown only on parties that have them (D31) | |
| "Save the BEO to send the new deposit to the POS" | SYSTEM | Replaced by "Unsaved changes". The figures refresh after Save | |
| Edit Event dialog: Total Value, prepayment amount, date and method (a separate screen) | TYPED, managers | Read-only for birthdays: "Change it in the BEO" (D31, D32) | Outside the modal |

### 2.9 Family links (folded, last)

| Information | Source | New home | Note |
|---|---|---|---|
| Message language; Copy WhatsApp message | TYPED; SYSTEM | Family links panel | Today: Parent Experience |
| Parent portal link, RSVP link, RSVP summary | SYSTEM | Family links panel | |

### 2.10 Page controls and states

| Today | New home | Note |
|---|---|---|
| AI Fill, Fetch from chat, Load into Editor, the separate review window | One **AI Fill** button. The review happens on the page (4.10) | D27 and D30, awaiting the owner |
| Print, Download PDF | Header **Print ▾**: "Print the Staff BEO", "Download PDF". With unsaved changes it asks first | |
| Day-of view, Archive | Header ⋯ | Archive asks first |
| Save, Cancel (footer) | **Save** in the header, always visible. Cancel becomes **← Calendar**, which asks about unsaved changes | |
| Section marks (Event, Food & Drinks, Entertainment, Notes) | Ticks and counts in the overview rail | |
| Saved time, unsaved changes, AI values to check, changed by someone else | Header chips and banners | |

---

## 3. What the operations lead and the sales team asked for, and what follows

The ids are those of `FEEDBACK_READING.md`. "OL" is the operations lead, "ST" the sales
team, "drawing" her picture of the editor.

| # | Asked by | The ask | Design consequence |
|---|---|---|---|
| 1 | OL, drawing (P8) | A one-screen overview, one line per part | The overview rail shows one line per part, kept up to date. The whole party reads without scrolling at 1440 and 1024 px |
| 2 | Drawing | Tabs with ticks | The section index shows a tick, "n to check" or "n missing". A tap jumps there, and the current section is highlighted as staff scroll |
| 3 | Drawing | Section colours: pink Event Info, blue Food & Drinks, purple Entertainment, yellow Notes | Kept as the section colour system: a tinted header and an icon tile per section. Colour is never the only signal |
| 4 | OL (P8) | "The inputs are essentially the same" | No field is dropped. Rare fields sit behind a summary line with a pencil, and are never removed |
| 5 | ST (P10) | All menu parts open at once | Food & drinks has no folds. Kids and Adults sit side by side, then Bar and Setup & table. An empty Cake part is one line |
| 6 | ST (P11) | Kids' and adults' menus filled separately | Adults' food is a segmented control: Own menu, Same as kids, No adults' food. It starts "Not chosen yet". Own menu starts empty. Nothing is copied (D6) |
| 7 | ST (P13) | The timeline fills itself from the BEO; managers add, edit or remove single items, including outside companies' shows | One Programme list. Automatic rows come from the fields and say so. Rows people add are activities. Any row can be edited in place. Hiding a row asks first. An outside company is a kind of activity |
| 8 | ST (P12) | No duplicates when adding or editing | One list. The add box spots the same moment ("This is already 'Cake moment' at 16:00 · Add your words to it"). Each row gets its id when created. No separate "Other timed steps" |
| 9 | OL, ST (P7) | AI Fill puts the bar and show times in their own fields | In review mode the kids', adults', bar and cake times are always listed, and an empty one reads "Not found in the chat". A show's time goes on its activity. An outside show becomes an activity (D28, D29) |
| 10 | OL (P23) | "AI Fill still misses details" | The review lists chat lines it could not place under "Not placed (n)", so nothing disappears into Special Requests unseen |
| 11 | OL (P22) | "From the till" and "Deposit from the family chat" are confusing; this should come from the Inbox | Two header chips, "Deposit ฿3,000 paid 23 Nov" and "Still to pay ฿9,850". One Money card in plain words. The deposit reads as paid by payment link (D31) |
| 12 | ST (P20) | Fewer clicks, no typing things twice | No folds. Counts are typed. "Add" boxes complete as staff type. One Save. "Move the whole plan". Read-only values replace boxes people used to retype |
| 13 | OL (P24) | Overwhelming, too much input, unclear fields | Values look like text until tapped, so the screen shows fewer boxes. Plain labels. A hint under each note box says who reads it. Sources sit behind ⓘ, not in sentences |
| 14 | ST (P14) | Type the price of an extra | Food and drink extras keep a price the POS charges, shown as "฿ each at the POS". Other extras use an "Other extra (type its price)" add-on (D10) |
| 15 | ST (P15) | Assumes the POS is not linked yet | The page shows the link: "On the POS bill" tags, POS figures with their time, and "Saved · the POS uses this plan now" after Save |
| 16 | Drawing | An "Open in POS" button | Not now: the POS breakdown is shown in place (D35). Nothing disabled is drawn |
| 17 | OL (P1–P5) | Print dish × quantity only; no brackets, slot labels, badges or prices | The print's Kitchen block reads "Margherita × 2", with names left and counts right. No tags, prices or "*" (D13, D16, D19). The editor keeps the slots |
| 18 | OL (P6) | A print with separate coloured blocks, like her reference | The print board puts each part in its own block with a tinted header. The colours are placeholders until her 12 November reference arrives (D21, Q1) |
| 19 | OL (P27) | Red stroke over the kids' serving time | The time stays in the heading until she says what the stroke meant (D18, Q10) |
| 20 | OL (P26) | "Live prints closer than staging" | The print program is the same on both. Ask for the two prints (Q3). The design does not depend on the answer |
| 21 | ST (P17–P19) | Deposit, date and notes at booking; enter things once | Outside this modal: it is the booking-flow step (D38). The modal shows "From WhatsApp · 22 Nov" and the deposit read-only. Notes taken at booking would land in "Notes for the team" |
| 22 | ST (P16) | Russian is not recognised | An Inbox matter, not the BEO (D39) |
| 23 | OL (P25) | The sales team must test it | Boards at tablet size, built from the five tasks in section 5 |
| 24 | Drawing | An "Expected extra (add to POS on arrival)" box | Box "On arrival at the POS": "+2 kids · +3 adults expected · Socks: paid at reception" |
| 25 | Drawing | A package picker with an "Included" chip | Package picker with the chip "12 kids + 4 adults included" and ⓘ |
| 26 | Drawing | One time-range field; a compact guests field | Start and end in one control showing "3 h". Kids and adults steppers in one group |
| 27 | Drawing | Activity rows with a drag handle, time chip, person, pencil and bin | Rows with a time chip, people chips and ⋯ (edit, hide, remove). **No drag handle:** the list is in time order, so a moment's place is its time |
| 28 | Drawing | Notes as one line separated by dots | The overview rail gives that one line. In the workspace each kind of note keeps its own home |
| 29 | Drawing | "AI Filled" chip | Header chip "AI filled · 12 to check", then "AI checked" |
| 30 | Drawing | Footer: Print BEO, Open in POS, Cancel, Save | Print and Save in the header, which stays visible above the keyboard. Cancel becomes "← Calendar" with the unsaved question |
| 31 | Owner, 30 Nov | A full-width modal popup instead of a side panel | A full-screen modal over Events with "← Calendar". The calendar stays underneath |
| 32 | Owner, 30 Nov | Modern, staff-friendly, good colours, on brand | Colours from the OTO logo and the HR app's blue; Roboto; 44 px targets; calm cards; strong colour only for safety (section 7) |

### 3.1 Labels: old → new

| Today | New |
|---|---|
| From the till | Bill (from the POS) · Still to pay |
| Deposit from the family's chat | Deposit (paid by payment link) · Ask for another payment by link |
| Child / Guest of Honor Name · Kid Turning Age | Birthday child · Turns |
| Expected Kids · Expected Adults | Guests planned: Kids · Adults |
| Location | Room |
| Entertainment Host (Optional) | Second host |
| Entertainment & Program · Entertainment Acts · Other timed steps · The timeline as saved | Programme (one list) |
| Add Act · Add Step | Add to the programme |
| Restore auto items | Hidden (n) · Show again |
| Different for adults | Adults' food: Own menu · Same as kids · No adults' food |
| + EXTRA · + NEW ITEM (not in the menu) · + CUSTOM DISH | Add a dish · Add a drink · Not on the menu? Add it |
| Get Parent Link · Send the menu choice link | Send the menu link |
| Kitchen & bar slips at | Kitchen slips print at |
| Special Requests · POS Notes | Notes for the team |
| POS Line Items (INCL / EXTRA) | Extras to remember (not on the POS bill) |
| Final Message to Parent | Final message to the family (not printed) |
| Parent Experience | Family links |
| Cancel | ← Calendar |

---

## 4. Modern patterns that fit, and why

### 4.1 Full-screen modal sheet
- **What it is:**
  - It opens from every way in: a kanban or list card, the calendar preview's "Open BEO",
    Recent updates, and the Inbox's "Create BEO".
  - It slides up and fades in over 200 ms. With reduced motion it simply fades.
  - On a computer (1280 px and wider) it sits 16 px from each edge, with 16 px rounded
    corners, over the calendar dimmed by a dark layer at 48 %. That shows staff they are
    still "inside" Events.
  - Below 1280 px it fills the screen edge to edge.
- **The way back:** "← Calendar" at the top left. It is named after where staff came from:
  "← Kanban", "← List". From the Inbox, it goes to the party's month in the calendar.
  - Esc and the browser's Back button do the same.
  - With unsaved changes, all three ask first: **Save and close · Close without saving ·
    Stay**.
- **Why:** the owner asked for it. It is bigger than the 672 px side panel, keeps the
  calendar's place, and keeps the deep links working (section 0).

### 4.2 Sticky header with the party's identity and status chips
- **What it is:**
  - **Row 1 (64 px):** Back · party name (20 px) and a second line (date, time, room,
    park) · **AI Fill** · **Print ▾** · ⋯ · **Save**.
  - **Row 2 (40 px):** the status chips, in a fixed order:
    1. Status ("Confirmed")
    2. Deposit (green "Deposit ฿3,000 paid 23 Nov", or amber "No deposit yet")
    3. Bill ("Still to pay ฿9,850", "Paid at the POS", "Extra bill open", or grey "No price
       yet: no package")
    4. Allergy (solid red "Allergy: peanuts", or amber "No allergy recorded · ask the
       family")
    5. Menu choice (red "1 menu choice not made", only when one is open)
    6. AI (teal "AI filled · 12 to check", then "AI checked")
    7. Source ("From WhatsApp · 22 Nov")
  - The save state sits beside Save: grey "Saved 15:42", or blue dot "Unsaved changes".
  - Each chip is a button that jumps to its detail.
- **On a tablet with the keyboard open,** row 2 hides. Row 1 keeps Back, the name and Save.
- **Why:** it answers J1 without scrolling. It removes the four money places and the jargon
  (asks 11 and 15).

### 4.3 Overview rail and section index
- **What it is:**
  - 256 px wide on a computer, 232 px on a landscape tablet.
  - One block per section: a coloured dot, the name, then a tick, "n to check" or
    "n missing".
  - Under each, one grey line per part (the example lines are in section 8).
  - A tap scrolls to that part and briefly highlights it. The section in view is marked.
  - Below 1024 px it becomes a sticky tab strip under the header, with ticks, as in her
    drawing. The strip scrolls sideways.
- **What "missing" means:** only today's required marks: date, start, child, age, room,
  guests, booking name, party host. They are marks, never blocks: a half-filled BEO still
  saves.
- **Why:** this is her drawing's one-screen view (asks 1 and 2) without folding the
  workspace.

### 4.4 Cards that show values and edit in place
- **Quiet inputs:**
  - A value looks like text: 15 px, with its label above in grey 13 px.
  - It shows a 1 px border when hovered and a 2 px blue focus ring when tapped.
  - One tap goes straight into editing. There is no pencil step for common fields.
  - A changed value carries a small blue dot until Save.
- **Summary lines with a pencil, for rarely changed groups only:** family contact, final
  message, package add-ons when none are set. The pencil opens the inputs in place, not a
  dialog.
- **Card anatomy:**
  - White, 12 px corners, 1 px border.
  - A 48 px header strip tinted with the section colour, holding a 32 px icon tile, the
    section name, a one-line summary on the right and the section's actions.
  - **No coloured left borders** (the canvas rules forbid them).
- **Why:** it keeps everything open (asks 5 and 12) yet looks calm (ask 13). It matches the
  drawing's "summary instead of open lists".

### 4.5 Steppers for counts
- **What it is:**
  - "−" (44 × 44) · a box staff can type in (56 px wide, number keypad) · "+" (44 × 44).
  - Holding "+" repeats. The number uses fixed-width figures.
  - On a paid row, "−" stops at the paid count and says "3 paid at the POS".
  - Used for: guests, every dish and drink, the cake count, a role's head count.
- **Why:** today twelve pizzas take eleven presses of "+", and food counts cannot be typed
  (CURRENT_FORM 5c).

### 4.6 Segmented controls for choices
- **What it is:** a 40 to 44 px track with equal segments and one selected.
- **Used for:**
  - Adults' food: Own menu · Same as kids · No adults' food.
  - Cake: No cake · Our cake · Own cake.
  - Socks.
  - Set or Extra on a dish row.
  - Use or Keep on an AI suggestion that differs from the current value.
- **Starting state:** where no choice exists yet, nothing is selected, and an amber chip
  reads "Not chosen yet".
- **Why:** each choice takes one tap and can be seen at once. No switch hides what it does.
  It answers ask 6.

### 4.7 Chips for tasks and people
- **What it is:**
  - Setup tasks: "Balloon arch ×", "Table cloths ×", "+ Add task". A tap shows the task's
    note.
  - People on an activity: initials with a name, then "×".
  - A role with a count: "2 × Entertainer".
- **Why:** it is shorter than rows of inputs (ask 13), and adding one is one box.

### 4.8 "Add" boxes that complete as staff type
- **Where:** "Add a dish", "Add a drink" and "Add to the programme" at the end of each list.
- **How it works:**
  1. Staff type a few letters.
  2. Matches come from the POS menu, the park's shows, or the BEO's own moments.
  3. **A tap picks.** Enter never picks "the best match": it could pick Chicken Schnitzel for
     "chick".
  4. After picking, the count box takes focus. Enter adds the line and returns to "Add".
  5. The last result is always "Not on the menu? Add it".
- **Why:** there is no "+ EXTRA" press first, and no search step for each line (ask 12).

### 4.9 Live programme rail
- **What it is:** the Programme list, sticky in the right rail at 1360 px and wider.
- **The add row** stays at the top: a time box, then a name box. Typing four digits
  ("1500") moves to the name. Then optional people. Enter adds.
- **Row anatomy (52 px):**
  - a time chip (fixed-width figures);
  - a kind mark: automatic rows show a small link icon and "from the bar time"; activities
    show a star;
  - the title, and any added words in grey;
  - tags: "Outside company · not on the POS bill", or "On the POS bill ฿1,500";
  - people chips;
  - ⋯ (Edit, Hide, Remove).
- **Live behaviour:**
  - Changing a time anywhere moves its row to its new place, with a short highlight.
  - Changed rows carry the blue unsaved dot.
  - Editing an automatic row's time edits the field it comes from, with a line saying which
    field.
  - Start and end are changed in Event & guests.
- **No duplicates:**
  - When the name entered is the same kind of moment at the same minute (arrival, food,
    drinks, cake), the box offers: **Add your words to "Cake moment"** (chosen by default)
    · **Keep as its own activity**.
  - Each row gets its id when it is created.
- **Hiding a row whose time is still in use asks:** "The drinks are still planned for 14:30 ·
  Remove the time · Hide from the programme only · Cancel".
- **Moving the start time asks:** "Move the whole plan by +60 min? · Move all · Only the
  start". The rail shows every row moving before Save.
- **On screens under 1360 px,** Programme is a normal section in the workspace, between Food
  & drinks and Notes. When a field changes a row that is off screen, a small toast says
  "Programme updated: 14:30 Drinks · See".
- **Why:** asks 7 and 8. It makes the existing link visible: the timeline is built from the
  BEO.

### 4.10 AI Fill review mode, on the same screen
- **How it starts:** it runs by itself when the BEO opens from "Create BEO", or when staff
  press **AI Fill**.
  - A party with no chat asks staff to paste the family's message.
  - While it reads, the header shows "Reading the chat…" and the sections show placeholder
    blocks.
- **What it shows:**
  - A teal bar under the header: "AI Fill read the chat · 24 values placed · 12 to check ·
    1 not placed", with **Next to check** · **Accept all notes here (n)** · **Undo AI Fill**.
  - Each proposed value sits in its own field with a teal dashed outline, an "AI" tag and ⓘ.
    The ⓘ opens the chat line it came from ("ZZ TEST family, 22 Nov: 'drinks at half past
    two please'").
  - **A tick is one tap on ✓ Use; ✕ Clear empties the field.**
  - On wide screens the right rail gets a second tab, **"Check (12)"**. It lists the values
    to check in order, each with its chat line and ✓ / ✕, and a tap scrolls to the field.
    The Programme tab returns when the review is done.
- **Checked one by one** (D27, awaiting the owner): end time, package, hosts, allergies,
  every time (ready-by, menus, bar, cake, each activity), the adults' food choice, every
  dish or drink with a price, and shows.
- **Not ticked again:** values staff already checked in "Book the date" (date, start, park,
  guests, child, age, contact). They arrive as INBOX values.
- **One press may accept** only notes, decoration, setup tasks and words added to an
  automatic row. It works per section, and only once that section has been on screen.
- **AI never overwrites without asking.** A different current value shows "AI: 15:00 (now
  14:30) · Use · Keep".
  - In lists, a changed line shows "AI: 8 (now 6)", a new line is marked "new", and a line
    the chat no longer mentions shows "Not in the chat any more". AI never removes lines.
- **Rules that stay:**
  - AI never records money received. "Family says they paid" is information only.
  - It never sets "No food", the calendar colour or the people on an activity.
  - A question the family did not answer leaves the field empty with grey "Asked in the
    chat, no answer yet" (SCRUM-1035).
- **Saving with values left to check asks:** "4 AI values are not checked · Show me · Save
  without them".
- **Why:** asks 9, 10 and 29. Each check happens where the value lives, instead of in a
  second window that is approved in one press.

### 4.11 One Save, a draft on the device, and guards
- **One Save** (D2, awaiting the owner): Ctrl or Cmd + S, or the header button.
  - The button is disabled and reads "Saved 15:42" when nothing has changed.
  - After saving, a toast says "Saved · the POS uses this plan now".
- **The draft** is kept in the device's browser on every change. After a reload: "Restore
  your unsaved changes from 15:42? · Restore · Discard".
- **Actions that reach another system** (send the menu link, ask for a payment, add a dish to
  the POS menu) ask "Save first? · Save and continue · Cancel".
- **Print with unsaved changes** asks: "Save and print · Print the saved version".
- **Changed by someone else:** if the Day-of view, the POS or another tab saved first, a
  banner reads "Changed by the Day-of view at 15:40 · Reload". Staff's own changes are
  listed to enter again.
- **Every Save keeps two money rules:**
  - it asks before putting newly priced items on an additional bill;
  - it refuses to remove or lower a line already paid at the POS.
- **Why:** today part of the form saves the moment it changes and part waits for Save, and
  Cancel loses typing without a word.

### 4.12 Keyboard and touch sizes
- **Touch:** 44 px targets on tablet and phone, 36 to 40 px with a mouse, and at least 8 px
  between targets.
- **Typing:** time boxes are typed ("1430" becomes 14:30) with a number keypad, never scroll
  wheels.
- **Keyboard:** the order of the Tab key follows reading order. The focus ring is 2 px blue
  with a 2 px gap. Enter adds in an "Add" box. Esc closes a popover, then the modal (through
  the guard).
- **Contrast:** at least 4.5 to 1 for all text, including small grey labels.
- **Why:** tablet-first sales work, and staff who switch between keyboard and touch.

### 4.13 Sizes

| Width | Layout |
|---|---|
| 1360 px and wider | Three zones: overview 256 · workspace · programme 352. Kids and Adults side by side when the workspace is at least 720 px |
| 1024 to 1359 px (landscape tablet, the likely main device) | Overview 232 · workspace. Programme is a section in the workspace. Kids and Adults stacked, unless a dish row fits on one line at about 470 px (to prove on the board) |
| 768 to 1023 px (upright tablet) | One column. The tab strip with ticks scrolls sideways under the header |
| Under 600 px (phone) | Stacked and read-mostly. Notes and allergies can be edited; menus and money are edited on a tablet or computer, and a small banner says so (D3, awaiting the owner) |

### 4.14 Empty, loading and error states (each needs a board or a corner of one)

| State | What the page says and offers |
|---|---|
| New BEO with no data | "Start from the family's chat" with **AI Fill** as the main button, and "or fill it in by hand" |
| No package | Event card: "Choose a package to see what is included. The POS prices the party from it." Bill chip in grey: "No price yet" |
| Family's menu choices not in | Kids' menu chip: "Waiting for the family · Send the menu link". An open slot shows in red: "Pizza 2: not chosen yet" |
| Adults' food not chosen | Amber chip "Not chosen yet" on the segmented control. The POS and the print say the same |
| No allergy recorded | Amber, never green: "No allergy recorded · ask the family" |
| Programme empty | "The programme fills itself from the times above. Add an activity." |
| POS not reachable | Money and chips: "POS figures not available right now · last figure ฿9,850 at 15:42 · Try again" |
| AI Fill failed | Teal bar: "AI Fill could not read the chat · Try again · Fill in by hand" |
| Save failed (offline) | Red banner: "Not saved · your changes are kept on this device · Try again" |
| Changed by someone else | As in 4.11 |
| Party not available (another park's party, or deleted) | One message for both: "This party is not available to you · ← Calendar" |
| A field's own error | Shown in place: "End must be after the start", "3 paid at the POS: cannot go lower" |
| Loading | Placeholder blocks in each card. The chips say "Checking the POS…" |

### 4.15 Feedback and motion
- **Undo toast** after removing a line or task: "Removed Spring Rolls · Undo" for 5 s.
- **Short highlight** (600 ms) on a row the programme moved, and on a part reached from the
  index.
- **Motion** lasts 150 to 200 ms. "Reduced motion" turns slides and highlights into fades.

---

## 5. Clicks and typing: five tasks, before and after

**How the figures were counted:**
- "Before" comes from `CURRENT_FORM.md` section 5 for tasks (a) to (d), counted from the code
  on a comparable party, and from `DESIGN.md` 4.5 for task (e).
- "After" is a target for the invented party (section 8).
- A "tap" includes every tick of an AI value. "Typed" counts the fields typed into.
- Every figure is to be checked again on the sales team's real device (F1).

| Task | Before | Target after | How the design gets there |
|---|---|---|---|
| **(a) Build the BEO from the chat with AI Fill, and check it** (Inbox steps included) | **≈ 20 taps · ≈ 8 typed**, plus a 9-part review window approved in one press. Four corrections: retype the bar time, delete 2 repeated steps, add the magician by hand, clean Special Requests | **≈ 26 taps** (about 18 of them single ticks on values, where they sit) · **≈ 2 typed** (both in the Inbox) · **0 corrections · 0 sections to open** | Times land in their fields, the magician arrives as an outside activity, and lines AI could not place are listed. **Honest trade-off:** taps go up because each important value is ticked on its own (D27 A). If the owner allows "accept the whole card" for times and counts, the target drops to about 16 taps, with less control. The owner decides |
| **(b) Add an outside activity (Magician, 15:00, ZZ TEST Host A and ZZ TEST Host B)**, starting from the calendar | **10 to 11 taps · 4 typed** (9 to 10 from the kanban) | **≤ 8 taps · 4 typed** (≤ 7 from the kanban) | The programme add row is always visible. The time moves on to the name by itself. Enter adds. One Save. Nothing half-stored |
| **(c) Kids' menu plus an own adults' menu, with counts and times** | **≈ 30 to 33 taps · ≈ 7 to 10 typed**, with about 6 copied lines to delete | **≈ 8 to 11 taps · ≈ 7 to 10 typed** (the extra 3 only when the POS has no price) | No folds. "Own menu" starts empty. Counts are typed ("4"), and Enter adds and returns to "Add a dish" |
| **(d) Check what the family still owes** | **2 to 4 taps**, with several different figures | **1 tap** (open the BEO; the header chip answers). 0 if the calendar preview shows "Still to pay". 1 more for the breakdown | One figure, named "from the POS", with its time |
| **(e) Move the party one hour later** | **≈ 9 taps · ≈ 8 typed** (start, setup, two menus, bar, cake, two activities, Save) | **3 taps · 1 typed** (start, "Move all", Save) | The programme rail shows every row move before Save |

---

## 6. What must stay under control, and the defaults the boards show

### 6.1 Controls the design keeps

- **Money comes only from the POS.**
  - The page shows the POS's figures, with their time. It never adds up money itself.
  - The only typed amounts are three prices, which are what the POS charges: an extra dish
    or drink, a package add-on (D11), and "Other extra" (D10).
  - A deposit amount is typed only if D32 B is chosen.
  - Older invoice rows are read-only and say "not the bill".
- **Deposits.** A deposit paid by link is read-only and comes from the Inbox payment.
  - Another payment by link, and a deposit paid outside the link, are manager actions.
  - Today every role that may edit a BEO also passes the "manager" check (D32). So the
    boards show these actions only in a manager's view, and the recommended default is to
    take cash at the POS.
  - The POS's "Edit party" deposit box is closed at the server (D34). Nothing about it is
    drawn.
- **Allergies are never hidden.** They appear in four places:
  - a solid red header chip;
  - the first line of the overview rail;
  - a red-outlined box at the top of Food & drinks;
  - the top of the print's Kitchen block, repeated on page 2.

  With nothing recorded, the page says "No allergy recorded · ask the family" in amber,
  never green. The allergy is never folded away, and stays visible in AI review mode.
- **Older parties still open.**
  - Parties saved before the redesign open in the same modal.
  - Values from removed boxes show read-only under "From the earlier form", and still print:
    Activities text, POS Name, programme name and details, the event's cake notes, older
    invoice rows.
  - Older typed steps that repeat an automatic row print until a person removes one (D24).
  - Old `?beo=` links still open.
- **The kitchen plan and the POS slips keep their meaning.**
  - Dish lines, counts, slots, serving times and the slips time are stored and read by the
    POS as today.
  - The adults' choice is stored explicitly, and the POS warns on "Not chosen yet" (D6).
  - The editor keeps the set-menu slots. Only the print drops them (D13).
  - The slips keep their own wording unless D15 says otherwise.
  - "Adult Waffles" stays on the BEO and its print only (D20).
- **The money checks run on every save route:** the additional-bill question, and the
  refusal to remove or lower a paid line.
- **AI is checked by a person:**
  - no money is recorded from the chat;
  - no unanswered question is written in;
  - nothing is overwritten without "Use · Keep";
  - one press accepts only notes.
- **Who may use it is as today:** the modal is for the roles that edit BEOs, and the same park
  checks apply. Everyone else keeps the read-only Party Details page.
- **A record of who did what** (new, to build): each Save (who, when, which sections), a
  deposit paid outside the link, AI values accepted or undone, and a programme row hidden,
  shown again or reworded.
- **Nothing changes silently.** Changing the park, replacing the package after the menu
  choices are in, hiding an automatic row, and archiving all ask first.

### 6.2 Defaults from `DECISIONS.md` the boards show

Every row is **awaiting the owner**, even where the operations lead or the sales team also
answer. On the boards, mark each with a small annotation tag such as "D6 · awaiting the
owner". Draw the tag in a dashed grey style outside the screen's colours, or use a canvas
sticky note. "Yes" in the last column marks the 13 decisions that would change an earlier
owner ruling.

| D | Recommended default | What the boards show | Changes an earlier ruling |
|---|---|---|---|
| D1 | Reframed by the owner's 30 November request: one layout (overview rail + every part open); the sales team confirms it on their tablet | The layout itself | No |
| D2 | One Save, a draft on the device, "Save first?" before outside actions | Save in the header, "Unsaved changes", the restore banner | No |
| D3 | On a phone, only notes and allergies can be edited | Phone board with a banner "Menus and money: edit on a tablet or computer" | No |
| D4 | Booking name, WhatsApp, slips time, final message and calendar colour as summary lines with a pencil | The "Family contact" line; the slips time in the Food header | No |
| D5 | A "who reads it" hint under each note box; POS Notes merged into "Notes for the team" | The hints, and one notes box | No |
| D6 | Adults' food: Own menu, Same as kids or No adults' food; starts "Not chosen yet"; never copied | Segmented control set to "Own menu" with its own three dishes | **Yes** |
| D7 | Adults' preorder line, with the total from the POS | "3 dishes · 7 portions" (the example has no POS figure) | No |
| D8 | One Allergies box everywhere | The red box, the chip and the print line | **Yes** |
| D9 | Allergy line on the POS kitchen slip (if the kitchen cooks from the slip) | Not on the editor boards | No |
| D10 | "Other extra (type its price)" add-on now | A line in the add-ons list (empty in the example) | **Yes** |
| D11 | Package add-ons editable on the BEO | A compact add-ons list under the package | **Yes** |
| D12 | Cake price box hidden | The Cake part with no price | No |
| D13 | Print "Dish × how many", with no slot labels | Print board | **Yes** |
| D14 | A kitchen name and portions per set-menu choice in Settings, used by the print only | Print shows "Chicken Fried Rice"; Settings not drawn | No |
| D15 | Slips follow the same rule, if the kitchen cooks from them | Not drawn | **Yes** |
| D16 | No money on the Staff BEO | Print board with no money | **Yes** |
| D17 | The same dish in the set and as an extra makes one line | Not in the example | No |
| D18 | The serving time stays in the menu heading | Print: "served 14:45" | No |
| D19 | Name on the left, a bold "× 3" on the right | Print and editor rows | No |
| D20 | "Adult Waffles" stays on the BEO and print only | Not in the example | No |
| D21 | Coloured blocks, matched to her reference once it arrives | Print board in blocks, colours marked "placeholder" | **Yes** |
| D22 | One Programme list | The programme rail | **Yes** |
| D23 | Anyone who may edit the BEO can re-time, add words to or hide a row; each change is recorded | ⋯ on an automatic row; the hide question | No |
| D24 | Older repeats still print; the owner gets a one-time list | The "Looks like a repeat" flag (states board) | No |
| D25 | "Move the whole plan?" when the start changes | The move question (programme board) | No |
| D26 | A park show is charged only when written by the AI review; a show picked by hand is not charged | The Bubble Show row "On the POS bill ฿1,500", read-only | No |
| D27 | AI review on the page; ticks one by one; one press accepts notes only | The AI review board | No |
| D28 | An outside company's show becomes an activity with its time | Magician row "Outside company" | **Yes** |
| D29 | A time that only names drinks, food, cake or a show goes into that field | Bar 14:30 filled by AI, with its chat line | **Yes** |
| D30 | On a filled BEO, AI lists package, set menu and show changes instead of applying them | "AI suggests" list (AI board, second state) | No |
| D31 | Two header chips and one Money card; older invoice rows read-only | Header chips and the Money card | **Yes** |
| D32 | A cash deposit is taken at the POS as a party payment | Money card line "Cash deposit? Take it at the POS as a party payment" | **Yes** |
| D33 | Keep "Ask for another payment by link" | A Money card action (manager view) | No |
| D34 | The POS's Edit party deposit accepted only from a manager, checked at the server | Nothing drawn | No |
| D35 | No "Open in POS" for now; the breakdown in place | "See the POS breakdown" | No |
| D36 | Remove the "Activities" text and "POS Name" | Absent; older values under "From the earlier form" | No |
| D37 | New Event asks for the start time, has no pre-filled 10 and 5, and opens the BEO modal after Create | Optional small board | No |
| D38 | Booking-flow review later (notes and package at booking) | Not drawn | No |
| D39 | Russian: an Inbox fix | Not drawn | No |

---

## 7. Visual direction for the boards

### 7.1 Brand facts
- **HR app:** font **Roboto**. Primary colour `hsl(210 85% 42%)`, about **#1063C6**. Danger
  `hsl(0 72% 45%)`, about #C52020. Corner radius 8 px.
- **OTO logo:** three colours, read by eye from the image. Take exact values from the file
  before building.
  - **orange** about #F4A259 (the "O")
  - **indigo** about #7878B8 (the "t")
  - **teal** about #4FB9B3 (the "o")
- **Font for the boards:** Roboto, through the Google Fonts `css2` link, so the boards look
  like the HR app. The canvas template shows Inter; if the lead keeps Inter, use it on every
  board.
- **Tone:** a children's park, but a working tool. Soft tints, round corners and the logo's
  three colours as accents. No cartoon art, no gradient washes, no emoji (canvas rules).

### 7.2 Colour roles
Every text pair below passes 4.5 to 1.

| Role | Background | Text and icon | Used for |
|---|---|---|---|
| Ink | — | #101828 (values), #344054 (secondary), #475467 (labels), #667085 (hints, 13 px or larger) | All text |
| Surfaces | Modal canvas #F4F6FA · cards #FFFFFF · borders #E4E7EC · dimmed calendar #0B1220 at 48 % | — | Layout |
| Primary action | #1063C6 (hover #0B4F9F), tint #E8F1FC | White on primary | Save, focus ring, links, unsaved dot |
| **Event & guests** (her pink) | #FDF2F8 | #BE185D | Header strip, icon tile, index dot |
| **Food & drinks** (her blue) | #EFF6FF | #1D4ED8 | Same |
| **Programme** (her purple, the logo's indigo) | #F3F2FB | #4F46A5 | Same, and the activity star |
| **Notes** (her yellow) | #FEFCE8 | #854D0E | Same |
| **Money** (read-only) | #F8FAFC | #334155 | Same |
| On arrival at the POS (the logo's orange) | #FFF4E8 | #9C4A00 | The arrival box only, with a door icon |
| AI to check (the logo's teal) | #F0FDFA, with a 1.5 px dashed #14B8A6 outline | #0F766E | AI values, the AI chip, the review bar |
| Done or paid | #ECFDF3 | #067647 | Deposit paid, ticks |
| Warning | #FFFAEB | #B54708, always with a "!" icon | "Not chosen yet", "No allergy recorded", "n missing". Chips only, never a large area |
| **Allergy and blocking** | Solid #B42318 with white text (chip); #FEF3F2 with a 2 px #B42318 border (box) | #B42318 | Allergy, an unmade menu choice. Nothing else is red |

**Rules:**
- Section colours appear only in header strips, icon tiles and index dots, never as full card
  backgrounds.
- Status always pairs a colour with an icon and words.
- Pink (Event) and red (allergy) are told apart by lightness and fill: a pale tint against a
  solid chip.

### 7.3 Type, spacing, shape

| Element | Size and weight |
|---|---|
| Party name | 20/28, weight 600 |
| Header second line | 14/20, weight 400, #475467 |
| Section title | 16/24, weight 600 |
| Part title | 14/20, weight 600 |
| Label | 13/18, weight 500, #475467, sentence case |
| Value | 15/22, weight 400 |
| Chip | 13/18, weight 500 |
| Button | 14/20, weight 600 |

- **Figures:** times, counts and money use fixed-width figures.
- **Spacing:** an 8 px grid. Card padding 20 px (computer) or 16 px (tablet). 16 px between
  cards. Rows are 44 px tall on tablet and 40 px on a computer.
- **Corners:** modal 16 px, cards 12 px, inputs 8 px, chips fully round.
- **Shadows:** modal `0 24px 48px rgba(16,24,40,.18)`; cards `0 1px 2px rgba(16,24,40,.06)`
  plus a border.
- **Icons:** inline line icons, 20 px, stroke 1.75: cake, calendar, users, utensils, glass,
  sparkles (AI), star (activity), note, wallet, printer, chevron-left, more, check, alert,
  lock (paid), clock, door (arrival), message (chat).

### 7.4 The Staff BEO print (for an A4 board)
- **The block order approved on 19 November stays** (SCRUM-1028):
  1. a header (party, date and time, room, park);
  2. facts and package side by side;
  3. the timeline (Time · Moment · Who);
  4. Kitchen on the left; Setup, Bar, Programme, Cake and Notes on the right;
  5. a footer on every page.
- **Each part is its own block:** a 1 px #98A2B3 border, a tinted header band in the section
  colour, and the heading in bold black capitals. Tints stay pale, so they print as light
  grey on a black-and-white printer.
- **The colours are placeholders** until her 12 November reference arrives (D21, Q1). Say so
  in a corner of the board.
- **Kitchen block rules:**
  - the full allergy text at the top, in a 2 px red box with the word "ALLERGY";
  - kitchen notes;
  - one line per dish: the name on the left and a bold "× n" on the right;
  - no brackets, slot labels, tags, prices or "*";
  - serving time in the heading;
  - the heading and the allergy repeated at the top of page 2.
- **No money on the Staff BEO** (D16 A).

---

## 8. The invented party, mapped to the screen

Use these exact strings on every board. The phone number is a clearly fake placeholder.

**Header**
- Name: "ZZ TEST Mila turns 6".
- Second line: "Sat 12 Dec 2026 · 14:00–17:00 · Party Room A · OTO Central Floresta".
- Chips: "Confirmed" · "Deposit ฿3,000 paid 23 Nov" · "Still to pay ฿9,850" · "Allergy:
  peanuts" · "From WhatsApp · 22 Nov".
- Save state: "Saved 15:42".

**Overview rail**

| Section | Line |
|---|---|
| Event & guests ✓ | "Sat 12 Dec · 14:00–17:00 · Room A" / "12 kids + 10 adults · Gold Birthday" / "Host A · Host B" |
| Food & drinks ✓ | "Allergy: peanuts" (red) / "Kids' menu · 12 portions · 14:45" / "Adults' food · own · 7 portions · 15:30" / "Bar · 10 drinks · 14:30" / "Setup · ready 13:30 · 2 tasks" / "Cake · own cake · 16:00" |
| Programme ✓ | "9 moments · Magician 15:00 · Bubble Show 15:45" |
| Notes ✓ | "1 note for the team" |
| Money | "฿3,000 paid · ฿9,850 to pay" |
| Family links | "Menu choices in" |

**Event & guests**
- Birthday child "ZZ TEST Mila" · Turns "6" · Date "Sat 12 Dec 2026" · Time "14:00–17:00 ·
  3 h" · Room "Party Room A".
- Guests planned: Kids 12 · Adults 10 · "6 adults beyond the package · the POS prices them".
- Package "ZZ TEST Gold Birthday" with the chip "12 kids + 4 adults included". No add-ons.
- Party host "ZZ TEST Host A" · Second host "ZZ TEST Host B".
- On arrival at the POS: "+2 kids · +3 adults expected · pay at the POS on arrival · Socks:
  paid at reception".
- Family contact: "ZZ TEST Family · +66 00 000 0000 · Open chat".

**Food & drinks**
- Header: "Kitchen slips print 11:00 · from the package". No-food switch off.
- Allergy box: "One child allergic to peanuts · no nuts at the kids' table".
- Kitchen notes: "Cut the grapes in half · No chilli in the kids' food".

| Part | Content |
|---|---|
| Kids' menu | "Served 14:45" · Set menu from the package · chip "Family's choices in" · "12 portions for 12 kids". Dishes: Margherita × 2 · Hawaiian × 1 · Chicken Fried Rice × 3 · Fish Fingers × 2 · Chicken Schnitzel × 2 · Mini Pancakes × 2. Included: French Fries × 3 · Fruit Skewers × 2 · Vegetable Sticks × 2 |
| Adults' food | **Own menu** · "Served 15:30" · Pad Thai × 4 · Spring Rolls × 2 · Fruit Platter × 1, each tagged "Extra · POS price" with no figure · "3 dishes · 7 portions" |
| Bar | "Served 14:30" · Lemonade × 6 · Orange Juice × 4 |
| Setup & table | "Ready by 13:30" · Who: not set · Decoration "20 blue and silver balloons" · Tasks: Balloon arch · Table cloths |
| Cake | Own cake · 16:00 · "Candles" |

**Programme**, in time order:

| Time | Moment | Kind |
|---|---|---|
| 13:30 | Setup ready | auto, from "ready by" |
| 14:00 | Guests arrive · photo zone, free play | auto, with added words |
| 14:30 | Drinks | auto, from the bar time |
| 14:45 | Kids' menu served | auto |
| 15:00 | Magician | Outside company · not on the POS bill |
| 15:30 | Adults' menu served | auto |
| 15:45 | ZZ TEST Bubble Show | On the POS bill ฿1,500 |
| 16:00 | Cake moment · own cake, candles | auto |
| 17:00 | Party ends | auto |

**Notes:** Notes for the team "The family asks for a photo with the magician." · Extras to
remember: none · Final message to the family: "Not written yet".

**Money:**
- "Deposit ฿3,000 · paid 23 Nov by payment link".
- "Still to pay ฿9,850 · POS figure at 15:42 · Refresh".
- "ZZ TEST Bubble Show ฿1,500 is on the POS bill".
- "See the POS breakdown".
- Manager view: "Ask for another payment by link", and "Cash deposit? Take it at the POS as a
  party payment".

**AI review example** (one board):
- Teal bar: "24 values placed · 12 to check · 1 not placed".
- Bar time 14:30, with the chat line "ZZ TEST family, 22 Nov: 'drinks at half past two
  please'".
- Magician 15:00, "Outside company", with the chat line "ZZ TEST family, 22 Nov: 'we booked a
  magician for 3pm'".
- Not placed: "the family asks for a photo with the magician", with **Add to Notes for the
  team**.

**Suggested boards** (the lead decides):
1. `Main.dc.html`, 1440 × 1000: the full-screen BEO on a computer, normal state, working index
   and controls.
2. Landscape tablet, 1024 × 768: the same state, with Programme as a section.
3. AI review mode, 1440 × 1000.
4. Programme interactions: the add row with the duplicate guard, the hide question, and
   "Move the whole plan".
5. Upright tablet, 768 × 1024.
6. Phone, 390 × 844: read-mostly, notes and allergy editable (D3).
7. States: the empty and error states of 4.14.
8. The Staff BEO print, A4.
9. Optional: the "before" screen beside the "after" one, using today's screens.
