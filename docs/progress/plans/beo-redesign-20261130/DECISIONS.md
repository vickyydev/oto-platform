# BEO redesign: the decisions to approve

30 November 2026. The final list for the approval page. Nothing here is built. Each
decision gives the question in plain words, the options, our recommendation with the
reason, who answers, and the earlier ruling it would change ("none" when it changes
none). Where an option goes against an earlier owner ruling, the owner decides, and the
demo marks it "waiting for the owner's decision".

Who answers: **Owner**, **Operations lead**, **Sales team**. Questions of fact (Q1 to
Q18) are in `DESIGN.md` section 10. Examples are invented ("ZZ TEST").

---

## Page and layout

**D1. Which layout for the BEO page?**
- A) Summary view, as in the operations lead's drawing: each part is one line; one tap
  opens it in place; opening any Food & Drinks part opens all four together.
- B) All open: every part open, every dish a row.

Recommendation: decide by trying both on your own tablet in the demo. Our lean is A,
because it fits about one screen and matches the drawing, but the people who fill BEOs
every day choose.
Who answers: Sales team, Operations lead. Earlier ruling: none.

**D2. How should saving work?**
- A) One Save for the whole page. The page keeps a draft on the device, so a reload loses
  nothing. Buttons that reach another system (menu link, payment link) ask "Save first?".
  A deposit paid outside the link saves at once, on its own.
- B) Every change saves by itself.
- C) As today: some parts save at once, others wait for Save.

Recommendation: A. One rule people can predict. Saving every change by itself would send
half-typed menus to the POS and the kitchen plan.
Who answers: Owner, Sales team. Earlier ruling: none.

**D3. What can be edited on a phone?**
- A) The page stacks on a phone; notes and allergies can be edited there, menus and money
  on a tablet or computer.
- B) Everything can be edited on a phone (it works today in the side sheet).
- C) Read only on a phone.

Recommendation: A. The floor may need to fix a note or an allergy on the day; a menu row
does not fit a phone well.
Who answers: Owner, Sales team. Earlier ruling: none.

**D4. Fields that fill themselves: booking name, WhatsApp number, slips time, final
message, calendar colour.**
- A) One read-only summary line with a pencil ("ZZ TEST Family · +66 00 000 0000 · slips
  11:00"). The pencil opens the boxes.
- B) Always shown as open boxes.

Recommendation: A. They come from the chat contact or the package and are rarely changed;
open boxes make the page heavier. Nothing is removed.
Who answers: Owner confirms, Operations lead. Earlier ruling: 19 Nov, these fields are
kept (they stay; only how they are shown changes).

**D5. Note boxes.**
- A) A few grey words under each box saying who reads it ("Printed for the kitchen",
  "Printed for the host", "Not printed"). "POS Notes" merges into "Requests and notes for
  the team", because the POS never shows it. "Allergies & dietary" becomes "Allergies";
  food preferences go in Kitchen notes.
- B) As today.

Recommendation: A. The team could not tell which box a note belongs in or who reads it.
Who answers: Sales team, Operations lead. Earlier ruling: none.

---

## Food & Drinks

**D6. The adults' menu.**
- A) Each party chooses Own menu, Same as kids or No adults' food, and starts as "not
  chosen yet" (the POS warns until someone picks). The editor never copies the kids'
  dishes. The parent's set-menu choices stay the kids' menu: they are no longer copied
  into an adults' own list (today the server copies them when the parent submits, when AI
  approves, in the POS's kitchen edit and in the Day-of switch). AI Fill chooses "Same as
  kids" only when the chat says so.
- B) Remove "Same as kids"; two lists always.
- C) As today: a switch that copies the kids' list into the adults'.

Recommendation: A. It ends the copying the sales team reported and keeps "Same as kids"
for families who want it. It changes what is stored and what the POS reads, so it ships
with a POS check.
Who answers: Owner, then Sales team. Earlier rulings: 19 Nov, the "Same as kids" switch
stays (SCRUM-1029); SCRUM-829, the adults' section starts from the kids'; AI Fill's
default "the adults eat what the kids eat unless the message says otherwise".

**D7. Show the adults' preorder count and total on the Adults menu line?**
- A) Yes: "Adults' preorder: 3 dishes, 7 portions · ฿1,190 (POS prices)", the figure from
  the POS.
- B) No.

Recommendation: A. The sales team quotes this total to the family; her drawing shows it.
Nothing is added up in the HR app.
Who answers: Sales team. Earlier ruling: none.

**D8. One home for allergies.**
- A) One Allergies box: in the editor, the header chip, the Kitchen print and the Day-of
  view. AI Fill writes there. Upcoming parties' allergy lines are moved into it once. The
  Day-of "Dietary Notes" box merges into it.
- B) Allergies stay in Special Requests; the Day-of allergy box is removed; the header
  chip reads the allergy lines of Special Requests.
- C) As today (two or three places).

Recommendation: A. Safety needs one obvious place. Whatever is chosen, the page never
shows an "all clear": with nothing recorded it says "No allergy recorded: check
Requests".
Who answers: Owner. Earlier ruling: 12 Nov, no allergy field of its own; allergies in
Special Requests (SCRUM-904).

**D9. Print the allergy line on the POS's kitchen slip?**
- A) Yes, on every kitchen slip of that party.
- B) No, as today (the slips carry no allergies, kitchen notes or requests).

Recommendation: A, if the kitchen cooks from the slip (Q13).
Who answers: Owner. Earlier ruling: none.

**D10. A price on an extra that is not food or drink (an outside entertainer,
decoration).**
- A) Now: an "Other extra (type its price)" line among each package's add-ons in
  Settings. On a party, staff type its name and price; the POS already charges add-ons.
  Later, with the POS work: proper extra lines.
- B) Wait for the POS work.
- C) A manager's open-price line on the POS.

Recommendation: A. It answers the sales team now without POS work, and the POS stays the
only bill.
Who answers: Owner; the Sales team says which extras (Q8). Earlier rulings: SCRUM-822,
no price on the POS line items; 19 Nov, add-ons are handled at the till.

**D11. Package add-ons on the BEO.**
- A) As today: quantity, price and "billable" edited on the BEO.
- B) Read-only on the BEO, handled at the POS, as ruled on 19 Nov.

Recommendation: A, because D10's interim path needs it.
Who answers: Owner. Earlier ruling: 19 Nov, add-ons are handled at the till
(SCRUM-1029).

**D12. The cake's price box, which the POS never charges.**
- A) Hide it. A cake to charge is added as a dish with its price. The POS may charge the
  cake itself later.
- B) Keep it and make the POS charge it (POS work).

Recommendation: A. A price box that charges nothing misleads.
Who answers: Owner. Earlier ruling: none.

---

## Kitchen print and slips

**D13. Kitchen lines without set-menu slot labels.**
- A) "Dish × how many" only: "Margherita × 2".
- B) Keep "Margherita (Pizza 2)".
- C) Labels only where the choice is not a dish on its own.

Recommendation: A. The kitchen cooks from dish names; the operations lead asked for it
twice (12 and 30 Nov).
Who answers: Owner. Earlier ruling: R13, 19 Nov, the label comes back (SCRUM-1050).

**D14. Where plain kitchen names and portions come from.**
- A) Rename the set-menu choices in Settings. This needs a careful plan: POS codes are
  looked up by the choice's name, so booked parties must be moved over, old names kept
  working, and labels never renamed while parties are booked.
- B) Use the POS's item names.
- C) A "kitchen name" and portions beside each choice in Settings, used only by the
  print (and the slips if D15 says so). Nothing is renamed.

Recommendation: C. No booked party, POS code or parent link is touched. A set menu prints
the new way once all its choices have kitchen names; until then the print reads "x2" in a
name as two portions.
Who answers: Owner approves; Operations lead fills the names (Q18). Earlier ruling: none.

**D15. Do the POS's kitchen slips follow the same rule?**
- A) Yes: the slips print "dish × how many" with the same kitchen names, so both papers
  match. "Adult Waffles" would then also print on the slip.
- B) No: the slips keep "Pizza 1: Margherita" and "Mini Waffles", and the Staff BEO says
  "The kitchen slip is the order".

Recommendation: A, if the kitchen cooks from the slip (Q13). Two papers that name the
same food differently make dishes twice or not at all.
Who answers: Owner, after the Operations lead answers Q13. Earlier rulings: SCRUM-1042,
"Mini Waffles" on the slips; SCRUM-1051, serving times on the slips.

**D16. Money on the Staff BEO.**
- A) No money on the Staff BEO. The package box says what is included; reception reads
  the bill on the POS.
- B) A small reception box with totals only and the time it was printed ("Extras on the
  POS bill ฿960 · Deposit ฿3,000 paid · printed 15:42").
- C) As ruled: prices on the dish lines and the "*" mark.

Recommendation: A. Her 12 November reference showed no money, the live print she
preferred carried less of it, and a printed figure is out of date by the time the party
starts. In every option the Kitchen and Bar blocks carry no money.
Who answers: Owner. Earlier rulings: 19 Nov, prices stay on the print; R24, the "*"
mark.

**D17. The same dish as part of the set and as an extra: one kitchen line?**
- A) One line, counts added ("Chicken Fried Rice × 4", then "3 of them: no chilli").
- B) Two lines.

Recommendation: A. The kitchen does not care how it is billed.
Who answers: Operations lead. Earlier ruling: none.

**D18. Keep the serving time in the Kids and Adults menu headings?**
- A) Keep it.
- B) Remove it (the timeline has it).

Recommendation: A, unless your red stroke meant "remove" (Q10). The cook reads the
Kitchen block, not the timeline.
Who answers: Operations lead. Earlier ruling: none.

**D19. Where the count goes.**
- A) Dish name on the left, a bold "× 3" on the right, in a column.
- B) Count first: "3 × Margherita".

Recommendation: A. It keeps your example and the counts line up for a quick read.
Who answers: Operations lead. Earlier ruling: none.

**D20. "Adult Waffles" on the BEO and its print only.**
- A) Stays (the POS and slips keep "Mini Waffles" unless D15 A).
- B) Back to "Mini Waffles" everywhere.

Recommendation: A. Your drawing's "Mini Waffles" is probably your tool's wording. We ask
where they are served before printing them under a heading (Q15).
Who answers: Owner confirms. Earlier ruling: SCRUM-1042.

**D21. The print's look.**
- A) The layout approved on 19 November, plain, with the new kitchen rules.
- B) The same order, each part in a coloured block, colours matched to your 12 November
  reference.

Recommendation: B, once we have your reference (Q1). The demo shows both prints of the
same party; the colours shown now are placeholders.
Who answers: Operations lead, Owner. Earlier ruling: SCRUM-1028 layout (19 Nov).

---

## Programme & timeline

**D22. One list for the programme and the timeline.**
- A) One list. Rows the BEO makes (arrival, food, drinks, cake, end) show in grey with
  what made them. Everything people add is an activity with an optional person and note.
  No separate "Other timed steps".
- B) Two lists, as today.

Recommendation: A. A moment can then only be entered once, which stops the duplicates.
Who answers: Sales team, Owner. Earlier ruling: SCRUM-1027, "Other timed steps" as its
own short list.

**D23. Who may re-time, add words to, or hide a row the BEO made.**
- A) Anyone who may edit the BEO; every change recorded. Re-timing changes the field it
  comes from; start and end are changed in Event Info; hiding a row whose time is still
  in use asks first.
- B) Only by changing the fields; no hiding or rewording.
- C) As today.

Recommendation: A. What the sales team asked for, without making copies.
Who answers: Owner, Sales team. Earlier ruling: SCRUM-1027 (one timeline made by the
system: kept).

**D24. Older parties whose typed rows repeat a row the BEO makes.**
- A) Both still print until someone removes one; the owner gets a one-time list of
  upcoming parties with likely repeats to clean before the day.
- B) Stop printing the repeats automatically.
- C) As today.

Recommendation: A. Nothing is hidden without a person, and upcoming parties get cleaned.
Who answers: Owner. Earlier ruling: R23, both show.

**D25. When the party's start time changes.**
- A) Ask "Move the whole plan by +60 min?" with Move all / Only the start.
- B) Only the start moves (today the menu, bar, cake and activity times stay put).

Recommendation: A. One tap instead of retyping five or six times.
Who answers: Sales team. Earlier ruling: none.

**D26. A show from the park's list, picked by hand: does the POS charge it?**
- A) Yes. Needs a link between the activity and its charge; deleting the activity asks
  whether to remove the charge.
- B) Not yet: shows charged today (written by AI approval) appear as read-only rows "on
  the POS bill"; activities added by hand are never charged.

Recommendation: B for now. A is a new way to put money on the bill and needs its own
design.
Who answers: Owner. Earlier ruling: none (only AI approval adds charged shows today).

---

## AI Fill

**D27. AI Fill on the page.**
- A) AI Fill puts each value in its own field, yellow, with the chat line behind ⓘ. Times,
  counts, prices, allergies, the date, the package and the host are ticked one by one.
  One press accepts only notes, decoration and setup tasks. The values are saved through
  today's server approval (one transaction, recorded). Built and approved as its own
  step.
- B) Keep the review window, then highlight in the page.

Recommendation: A. The person checks each value where it lives; the important ones
cannot be waved through in one press.
Who answers: Sales team, Owner. Earlier ruling: none.

**D28. An outside company's show found by AI Fill.**
- A) Becomes an activity with its time, marked "Outside company" (no price).
- B) Stays words in Special Requests, as today.

Recommendation: A. The sales team typed these by hand after every fill.
Who answers: Owner. Earlier ruling: SCRUM-988 (tested rule: no activity for a show not
on the list).

**D29. A chat line that only gives a time for the drinks, food, cake or a show.**
- A) Goes into that field's time when the field is empty; extra words are added to the
  row the BEO makes ("Guests arrive: photos at the photo zone").
- B) Stays a separate timeline row.

Recommendation: A. It removes the "15:30 Drinks Service / 15:30 Food and drinks" pairs on
your print. The rule against writing unanswered questions stays.
Who answers: Owner. Earlier ruling: SCRUM-1035 review rule.

**D30. AI Fill on a BEO that is already filled.**
- A) Package, set menu and entertainment are listed for a person to apply, not filled
  in (as "Fetch from chat" does today).
- B) AI may propose changes to them too, each ticked.

Recommendation: A. A filled BEO may already hold the parent's choices and charged items.
Who answers: Owner. Earlier ruling: none.

---

## Money

**D31. Money on the BEO page.**
- A) Two chips in the header (deposit, still to pay) and one grey strip under the four
  sections with the POS breakdown in place. The "From the till" and "Deposit from the
  family chat" titles go. The app's own invoice rows become read-only, only on parties
  that have them, labelled "not the bill". Events cards and month totals show the POS
  figure.
- B) Keep the Billing section; only rename its two panels.
- C) As today.

Recommendation: A. The operations lead could not tell the panels apart. Nothing is
deleted; the money stays the POS's.
Who answers: Owner. Earlier ruling: 19 Nov, the Billing section stays as it is.

**D32. A deposit paid in cash or by bank transfer.** Two facts first: every role that may
edit a BEO also passes today's "manager" check for the typed deposit, so "managers only"
restricts nothing on this page; and a deposit recorded in the HR app has no cash-drawer
record at the POS, so it never reconciles at End of Day.
- A) Take it at the POS as a party payment (cash drawer, End of Day); the BEO only shows
  it.
- B) Keep a "Record a deposit paid outside the link" button on the BEO, for a narrower
  permission than "manager", storing method, who and when; it adds to an online deposit
  and is never lowered below what was paid through the gateway.
- C) As today (a typed deposit box).

Recommendation: A. The money is counted where the cash is.
Who answers: Owner. Earlier ruling: SCRUM-1034, a deposit typed by hand, managers only.

**D33. Asking for a second payment by link after the deposit is paid.**
- A) Keep it, named "Ask for another payment by link".
- B) Remove it; the rest is paid at the POS.

Recommendation: A. Families sometimes add things before the day and pay ahead.
Who answers: Owner. Earlier ruling: none.

**D34. The POS's "Edit party" can change the deposit, its date and the base price, and
reception can use it.**
- A) Accept these only from manager-level permission, checked at the server (the
  platform and the HR app), then make the boxes read-only on screen.
- B) As today.

Recommendation: A. Today it goes around the managers-only rule.
Who answers: Owner. Earlier ruling: SCRUM-1034.

**D35. "Open in POS" from the BEO.**
- A) Later, with the POS work: a read-only party view on the POS, reached by a sign-in
  hand-off, with no station, payments or printing.
- B) Only on a POS device.
- C) Not needed: the BEO shows the POS breakdown in place.

Recommendation: C now, A later if the team still wants it. The POS needs a sign-in and a
station, and not everyone on the sales team may have one (Q16).
Who answers: Owner. Earlier ruling: none.

**D36. Remove the BEO's "Activities" text box and "POS Name".**
- A) Remove both. The calendar preview and the POS's party page show the programme rows;
  the POS's Edit party stops sending Activities; the kanban reads the package. Older
  values stay readable and printed.
- B) Keep them.

Recommendation: A. Each was a second home for the same thing.
Who answers: Owner, Sales team. Earlier ruling: none (POS Name was proposed for removal
on 19 Nov and kept by default).

---

## Booking and the Inbox

**D37. The HR app's "New Event" for a birthday.**
- A) Asks the start time, no pre-filled 10 children and 5 adults, opens the BEO page
  after Create. Now.
- B) Leave it for the booking review.

Recommendation: A. Today a party is saved at 14:00 without anyone choosing it.
Who answers: Owner. Earlier ruling: none.

**D38. The booking flow.**
- A) Step 3: one review of both ways in (Inbox "Book the date" and New Event): notes at
  booking (saved into "Requests and notes"), the package at booking, a deposit paid
  another way per D32. Each fact typed once.
- B) Add notes and a deposit box now, separately.

Recommendation: A. On the Inbox path the deposit is already taken by link and the chat
already reaches the BEO through AI Fill; doing both ways in at once avoids building
twice. The demo shows the map.
Who answers: Owner, Sales team. Earlier rulings: SCRUM-987 (Inbox bookings need a
deposit paid through the gateway), SCRUM-1034.

**D39. Russian in the Inbox.**
- A) A small Inbox fix now, after one example: read each customer message's language
  from its letters, let the newest message win over the stored label, let staff change
  it.
- B) Later.

Recommendation: A. The likely cause is found: a chat's language is set from its first
message only.
Who answers: Owner. Earlier ruling: none.
