# The BEO feedback of 30 November 2026: what it says

The feedback reader's notes. They cover understanding only. Nothing here is a
design, and nothing was built, changed, deployed or driven. Code was read on
`origin/main` at `b5c6af872` in the worktree
`C:/oto-lanes/beo-redesign-20261130`, only where a reading needed settling.
Jira could not be read: the Atlassian connector refused every call because
its old transport has been withdrawn. So no ticket after 20 November was
consulted.

**Sources**

- Three messages from the operations lead, forwarded by the owner on 30
  November. Message 2 carries the sales team's points, which the operations
  lead says she reviewed and confirmed with them.
- Picture 48: a real Staff BEO print (its timeline and Kitchen part) with the
  operations lead's red marks. The child's name in its footer is not copied
  anywhere in this file.
- Picture 49: an illustration of the editor that she made with an AI tool. It
  is not a screenshot of the app. Its party, people and amounts were invented
  by her tool and are not copied here either.
- The earlier decisions: `../dropoff-beo-20261119/ANSWERS.md` (the owner's
  answers of 19 November, cited below as "ANSWERS line n"),
  `BEO_COMPARISON.md`, `PLAN.md` and `SLIPS_SERVING_TIMES.md`.

**Names.** Staff are named by role: the operations lead, the sales team, a
sales team member. The one staff name in message 1 is replaced with "[a sales
team member]" in the quotes below.

---

## 0. The reading in brief

1. **The kitchen paper is the sharpest complaint.** For each dish she wants
   one line with the dish name and how many, and nothing else. That means no
   "(Pizza 1)" group labels, no brackets, no badges and no repeated lines for
   the same dish. This reverses the owner's ruling R13 of 19 November (the
   group label "comes back", ANSWERS lines 242-243), and it also touches R24
   (the "*" mark) and the rule that prices stay on the print (ANSWERS lines
   136-137). All three are owner decisions (section 6).
2. **Picture 48 shows eight different ways a kitchen line is written today**
   (section 3.2). Some are code, for example the group label and "1x" in
   front of every line. Others are data in the set-menu settings: "Chicken"
   is held under a group called "Fried Rice", "Sweets x2" is a group name, and
   "French fries x3" carries its count inside the dish name. A clean kitchen
   list needs both kinds fixed.
3. **The Staff BEO layout reference she says she attached is not here.**
   Picture 48 is our own print and picture 49 is the editor, so neither can be
   that reference. It is most likely the right-hand half of her 12 November
   picture ("STAFF BEO, Birthday Party", described in `BEO_COMPARISON.md`
   lines 25-27). That file is not available to this reader. It must be asked
   for again, in full size (section 5).
4. **"The printable BEO in live is much closer than staging".** Since 21
   November, live and staging have run the same print code: the commits were
   compared and the files are identical. The difference she saw is therefore
   either the data on the two parties she compared, or the date she compared
   them. Before 21 November, live still ran the old one-column print. This
   must be asked before any design is based on it (P26).
5. **Picture 49 asks for arrangement, not for new fields.** She says this
   herself: "the inputs are essentially the same". Its differences from
   today's editor are:
   - **Layout:** short summaries instead of open lists, a few compact rows,
     coloured header bands, and section tabs with ticks.
   - **What it leaves out:** the Billing section, Parent Experience, the POS
     line items, the contact fields, socks, cake details, Kitchen Notes, the
     "no food" tick and the time the slips print. The owner kept most of these
     on 19 November, so whatever the picture omits needs a place or a ruling.
   - **What it adds:** an "Open in POS" button. That was part of the plan's
     step 4, which the owner chose not to build.
6. **Several "reported facts" are confirmed by the code:**
   - Food & Drinks opens with all four of its lines closed.
   - The adults' menu shows a copy of the kids' menu unless staff switch it
     off.
   - The POS box's "+ EXTRA" line has no price box.
   - Creating a birthday in the HR app's calendar hides the deposit fields
     (they only show when editing) and has no notes field.
   - The timeline counts two steps as the same only when the words match
     exactly.
   - AI Fill writes a show's time only for a show matched to the park's
     entertainment list.
7. **Two of her ideas assume the till is not yet linked to the HR app.** In
   fact the till already reads the BEO's kitchen and bar lines with their
   prices, settles the party, and feeds the BEO's money boxes. Advice must
   start from what is already linked (P15, P21).
8. **The sales team is the real user.** The operations lead says she does not
   fill BEOs daily (P25), so the demo needs the sales team's approval as well
   as hers and the owner's.

---

## 1. The three messages: order and dates

The messages carry no dates. Their wording suggests this order:

- **Message 3 reads as the earliest.** She writes "I've checked it" and asks
  the sales team to test further.
- **Message 1 comes next.** She says she will "collect more specific feedback
  from them", and she quotes a sales team member about "the latest birthday".
- **Message 2 is the sales team's result**, "reviewed and confirmed
  together".

Message 1 says the PDF "still" shows set and item numbers, and picture 48 is a
party of 29 November printed on live, which has run `6cd1569d7` since 28
November. So message 1 is from 29 or 30 November. When message 3 was written
matters for P26 and is unknown.

---

## 2. Every point

Each point gives:

- **Source:** which message, and whether the operations lead (OL) or the
  sales team (ST) is speaking.
- **Quote:** her exact words.
- **Area:** print, form, ai_fill, timeline, pos, inbox, booking or overall.
- **Means:** what she means, in plain words.
- **Fact or wish:** whether it reports something to check or asks for
  something new.
- **Readings:** possible readings where the words are ambiguous.
- **Conflict:** any earlier owner decision it contradicts.
- **Open question:** what still needs asking.

### Message 1 (operations lead)

**P1. Set and item numbers still on the print**
- Source: message 1, OL.
- Quote: "The PDF still shows set and item numbers."
- Area: print.
- Means: the Staff BEO's kitchen part still prints the set menu's numbered
  group labels next to each dish.
- Fact or wish: reported fact. **Confirmed.** `server/pdf.ts` `foodRow`
  (lines 898-921) prints a set-menu choice with its group label in brackets,
  as "Margharita (Pizza 1)". This came back on 20 November under SCRUM-1050
  (R13). Picture 48 shows it.
- Readings:
  - "Set and item numbers" most likely means the numbered labels: Pizza 1,
    Pizza 2, Pizza 3, Mains 1 and Mains 2.
  - It could also cover the "SET" badges and the set's name line ("Set
    Central — Received 22 Nov").
  - The sentences after it ("without brackets or additional labels") support
    the wider reading.
- Conflict: R13 (ANSWERS lines 242-243), "the label comes back: 'Margherita
  (Pizza 2)'". See D1.
- Open question: none on the fact itself.

**P2. Dish names and quantities only**
- Source: message 1, OL.
- Quote: "We only need dish names and quantities, without brackets or
  additional labels."
- Area: print.
- Means: every kitchen line is just "dish, how many".
- Fact or wish: wish.
- Readings. "Additional labels" can mean any of the following, in growing
  order:
  - (a) the group labels only;
  - (b) also the SET and EXTRA badges;
  - (c) also the green set box with its set name and "Received" date;
  - (d) also the "*" mark for an extra the till does not price, with its
    footnote;
  - (e) also any price words on extra lines ("120฿ each", "not charged");
  - (f) also a dish's own note in brackets, and the serving-time tag beside a
    dish.

  Her closing sentence ("the kitchen only needs to know what to prepare and
  how many") supports (a) to (e). For (f), a note like "no onions", or a dish
  served at another time, is kitchen information, so it most likely stays,
  but not in brackets.
- Conflict:
  - R13 (D1).
  - R24, the mark and its footnote (ANSWERS lines 247-248; D2).
  - "Prices stay on the print" (ANSWERS lines 136-137; D3).
- Open question: Q6.

**P3. Her example list**
- Source: message 1, OL.
- Quote: "For example: Chicken Fried Rice × 3 · Margherita × 2 · Hawaiian ×
  1"
- Area: print.
- Means: three things at once.
  - (i) The count is written after the name with "×". Today the print puts
    "1x" in front.
  - (ii) The same dish chosen in two slots is one summed line. In picture 48,
    "Margharita (Pizza 1)" and "Margharita (Pizza 3)" would become
    "Margherita × 2".
  - (iii) Where the group label is part of the dish's real name, it is joined
    into the name. In picture 48, "Chicken (Fried Rice)" would become "Chicken
    Fried Rice".
- Fact or wish: wish.
- Readings:
  - The "×" form may be illustration only, not a format rule.
  - The counts (3, 2, 1) are made up and do not match picture 48, where every
    choice is "1x".
  - (ii) and (iii) are the substance.
- Conflict: none beyond D1. "Adult Waffles" stays a name (ANSWERS lines
  142-147).
- Open questions: Q3, Q4 and Q5. Spelling also differs: the data has
  "Margharita" and "Hawaii", her example has "Margherita" and "Hawaiian".
  Those are names in the park's set-menu settings, not code.

**P4. No numbered slots**
- Source: message 1, OL.
- Quote: "No Pizza 1, Pizza 2, etc."
- Area: print.
- Means: the numbered slot labels must go.
- Fact or wish: wish, and unambiguous.
- Conflict: R13 (D1).
- Open question: none.

**P5. The kitchen only needs what and how many**
- Source: message 1, OL.
- Quote: "The kitchen only needs to know what to prepare and how many. Extra
  information makes it confusing for the team."
- Area: print.
- Means: this is the rule for the whole Kitchen part. It is a principle, not
  one item.
- Fact or wish: wish, and the reason behind P1 to P4.
- Readings: it may also explain the red line through the kids' service time
  in picture 48 (P27).
- Conflict: D1, D2 and D3.
- Open question: Q6.

**P6. Copy her Staff BEO layout reference**
- Source: message 1, OL.
- Quote: "I'm attaching my reference again. Could you replicate it as closely
  as possible, including the colour scheme, visual organisation and separate
  blocks for the timeline, event details, etc.? The team really liked this
  layout."
- Area: print.
- Means: she wants the Staff BEO to look like her reference: its colours, and
  separate boxed blocks for the timeline, the event details and the other
  parts.
- Fact or wish: wish. **The reference is not attached** (section 5).
- Readings:
  - Today's print already follows the brief's block order: a header, one
    timeline, Kitchen on the left, then Setup, Bar, Entertainment, Cake and
    Notes on the right (SCRUM-1028, `server/pdf.ts` lines 1240-1274).
  - What it does not copy is the look: black-and-grey type, thin rules, no
    coloured blocks.
  - So "replicate" most likely means the visual style and boxed blocks more
    than the order.
- Conflict:
  - None with a ruling. ANSWERS line 16 only said the build would not wait
    for a layout example.
  - In tension with P26, where she says the live print is "much closer".
- Open questions: Q1 and Q17.

**P7. AI Fill puts times in the wrong fields**
- Source: message 1, OL, quoting a sales team member.
- Quote: "Feedback from [a sales team member]: the timings from AI Fill are
  still not assigned to the correct fields. For the latest birthday, she had
  to enter the bar and entertainment timings manually."
- Area: ai_fill.
- Means: after AI Fill, the bar's service time and the activities' times were
  empty, or somewhere else, and she typed them by hand.
- Fact or wish: reported fact, to be checked against that party's stored rows.
  The code shows these likely causes:
  - (a) An act's time is written only when the show is matched to the park's
    entertainment list. A show from an outside company, or one named
    differently, is never written as an act. The AI is also told not to put a
    show's time on the timeline, so the time is lost (`server/lib/
    beoAiApprove.ts` line 804; prompt rule `server/lib/beoCatalogueFill.ts`
    line 571).
  - (b) An act already on the BEO keeps its own time. The chat's time is used
    only when the act has none (`beoAiApprove.ts` lines 847-853).
  - (c) The bar time is written only when the AI proposes it as the bar's
    time (`beoAiApprove.ts` lines 763-768 and 793-800). A chat saying "food
    and drinks at 15:30" can end up as a typed timeline step instead.
  - (d) The rule against writing an unanswered question (SCRUM-1035, approved
    by the owner) leaves out any time the team proposed and the family did not
    clearly answer.
  - (e) A park group's saved instructions can override the built-in ones
    (`aiFill.ts`, comment above `BEO_QUESTION_NOT_AGREED`).

  Picture 48's timeline fits (a) to (c): typed steps such as "Food and
  drinks" and "Birthday cake and celebration" sit at the same minutes as the
  steps the system makes.
- Readings: "entertainment timings" means the activities' start times, not the
  Entertainment Host.
- Conflict: SCRUM-1035 must stay (ANSWERS lines 172-173).
- Open question: Q7.

**P8. Make the form look like her editor reference**
- Source: message 1, OL.
- Quote: "I'd also like to bring the BEO form closer to my previous design
  reference, which I'll attach separately. The inputs are essentially the
  same, but the visual organisation makes a big difference in how easily the
  information can be processed."
- Area: form.
- Means: keep the fields, but change how they are arranged and shown, as in
  picture 49.
- Fact or wish: wish. Picture 49 is that reference (section 4).
- Readings:
  - "Essentially the same" leaves room for the fields picture 49 omits. She
    does not ask for them to be removed.
  - The owner's own word is "simplify without losing control", which agrees.
- Conflict: D5 (Billing, and "Open in POS"); D6 (kept fields); D11 (socks);
  D14 (the Food & Drinks fields the owner built).
- Open questions: Q19 and Q20.

**P9. The sales team finds the current layout harder**
- Source: message 1, OL.
- Quote: "The Sales Department gave negative feedback on the current layout,
  as they find it more difficult to work with. I'll collect more specific
  feedback from them and share it with you for further optimisation."
- Area: overall.
- Means: the sales team finds today's editor harder to use. The specifics
  follow in message 2.
- Fact or wish: reported opinion.
- Readings: "more difficult" may compare the new editor (four sections, built
  20 November) with the one before 19 November. That points the same way as
  P26.
- Conflict: none.
- Open question: none beyond message 2.

### Message 2 (sales team, confirmed by the operations lead)

**P10. Open every menu section at once**
- Source: message 2, ST.
- Quote: "When expanding Food & Drinks, all menu sections should open
  automatically to reduce the number of clicks."
- Area: form.
- Means: opening Food & Drinks should show the inside of each part straight
  away.
- Fact or wish: reported fact plus a wish. **Confirmed.** All four lines
  (Setup / Table, Kids Menu, Adults Menu, Bar) start closed
  (`beo-event-editor.tsx` line 761, `openFoodLines` starts empty). Only Event
  Info is open when the editor opens (line 758).
- Readings:
  - (a) Open only the two menus. The heading says "Kids & Adults Menu".
  - (b) Open all four lines.
  - (c) Picture 49's way: each line shows a short summary that can be read
    without opening it.

  The heading supports (a). Picture 49 supports (c).
- Conflict: none.
- Open question: Q11.

**P11. The adults' menu should not copy the kids' menu**
- Source: message 2, ST.
- Quote: "Kids Menu should not automatically duplicate into Adults Menu. Both
  menus should be filled in independently."
- Area: form, and also ai_fill and print.
- Means: the adults' list should start empty and be filled on its own.
- Fact or wish: reported fact plus a wish. **Confirmed.**
  - By default the adults' part shows the kids' list as theirs ("Same as the
    kids' menu").
  - Switching "Different for adults" on starts the adults' list as a copy of
    the kids' list (`beo-event-editor.tsx` lines 793-795 and 3432-3433).
  - AI Fill puts every dish in the kids' menu unless the chat says the adults
    differ (`aiFill.ts` line 98).
  - The print then says "Adults: same as kids".
- Readings:
  - (a) Default to independent: start empty, with no copy.
  - (b) Remove the "same as kids" option entirely.
  - (c) Keep it as an option that is off by default.

  Picture 48 shows why: the adults had their own à la carte extras. Picture
  49 calls their list "Adults Menu (preorder)". Both support (a).
- Conflict: ANSWERS lines 161-162 ("The 'Same as kids' switch stays") and
  question 4 answer A. See D4. The till's view of the party also folds adult
  lines into the kids' lines when they are the same dish
  (`SLIPS_SERVING_TIMES.md`, step 2). The slips depend on this.
- Open question: Q10.

**P12. The timeline shows duplicates**
- Source: message 2, ST.
- Quote: "Duplicate items appear when manually adding or editing timeline
  entries."
- Area: timeline.
- Means: after staff add or change a timeline step, the same moment appears
  twice.
- Fact or wish: reported fact, to reproduce. Three mechanisms are possible:
  - (a) **Known by design.** Two steps count as the same only with the same
    minute and the same words (`shared/beoTimeline.ts` lines 44-47). So "Cake
    moment" and "Birthday cake and celebration" at 18:00 both print. Picture 48
    shows three such pairs: guests arriving at the start, food and drinks at
    the first service time, and the cake.
  - (b) **The likely edit path.** The steps the system makes cannot be edited
    where they are shown ("The timeline as saved" is read-only). To "edit" one,
    staff add an "Other timed step", which then stands beside the system's
    step.
  - (c) **A possible double save** in the "Other timed steps" control
    (`beo-timeline-editor.tsx`, the save-on-change and save-on-close paths).
    This is not confirmed and needs a test.
- Conflict:
  - R23, "both show; nothing is hidden" for older rows (ANSWERS lines
    245-246).
  - The rule "anything less [than identical] is shown twice rather than
    dropped".
  - See D9.
- Open question: Q8.

**P13. Build the timeline from the BEO but let staff adjust it**
- Source: message 2, ST.
- Quote: "Ideally, the Timeline should be automatically populated using
  information from the BEO, while managers should be able to manually add,
  edit or remove individual items, such as entertainment provided by an
  external company."
- Area: timeline.
- Means: the timeline fills itself, and each single step can still be added,
  changed or removed by hand.
- Fact or wish: wish. **Half already true.** The timeline is built by the
  system (SCRUM-1027). What is missing is editing or removing one of the
  system's steps in place.
  - An outside company's show can already be added as an Entertainment Act
    with any name, and that puts it on the timeline. The team may not know
    this.
  - Three places hold timed things: Entertainment Acts, "Other timed steps",
    and the free-text "Activities". This invites mistakes (`beo-event-
    editor.tsx` lines 3830-3921).
  - The server can already hide an automatic step: it has "suppressions" and
    a "Restore auto items" button (`beo-timeline-editor.tsx` lines 90-103 and
    209-223).
- Readings:
  - "Managers" could mean (a) the people who fill the BEO (the sales team's
    birthday managers), or (b) only users with a manager permission. The text
    supports (a): the sales team is speaking about its own work.
  - "Remove" could mean removing steps typed by hand (possible today), or
    also hiding a step the system makes.
- Conflict: SCRUM-1027, one timeline made by the system (ANSWERS lines
  151-153); R14 (food steps short); R23. See D9.
- Open question: Q9.

**P14. Type a price on a POS extra**
- Source: message 2, ST.
- Quote: "When adding an Extra, we need to be able to enter its price
  manually."
- Area: pos (the "POS" part of Event Info).
- Means: an EXTRA line in the POS box's Line Items needs a price box.
- Fact or wish: reported fact plus a wish. **Confirmed.** The POS box's line
  items have no price ("The prices are the till's", `beo-event-editor.tsx`
  lines 2692-2731, SCRUM-822). Kitchen and bar EXTRA lines do have a price
  box, and the till charges it (SCRUM-949, `beo-extra-price.tsx`).
- Readings:
  - (a) The till should charge the typed price at settlement, as it does for
    kitchen extras.
  - (b) The price is information for reception only.
- Conflict: SCRUM-822, and question 6 answer A ("add-ons are handled at the
  till", ANSWERS lines 159-160). See D7.
- Open question: Q12.

**P15. She assumes the till link is still to come**
- Source: message 2, ST.
- Quote: "This process might work differently once the HR App is integrated
  with the POS, but let's keep it in mind for now."
- Area: pos.
- Means: she thinks the HR app and the till are not linked yet.
- Fact or wish: a belief, and **partly wrong**. The till already:
  - reads the BEO's kitchen and bar lines with their prices and times;
  - settles the party as one sale (SCRUM-804, SCRUM-906, SCRUM-949,
    SCRUM-1051);
  - feeds the BEO's money ("From the till").

  What is not linked: the POS box's line items, and an "Open in POS" button.
- Readings: "integrated" may mean one place to enter a booking that both apps
  share (P19), not the money link.
- Conflict: none.
- Open question: answer this in the advice. Nothing to ask.

**P16. The inbox AI does not handle Russian**
- Source: message 2, ST.
- Quote: "AI doesn't recognise messages and instructions in Russian. Please
  check the language recognition functionality and Russian language support."
- Area: inbox. This is outside the BEO.
- Means: the inbox assistant fails on Russian.
- Fact or wish: reported fact, to check. Russian is supported in many places:
  - the inbox detects Cyrillic (`apps/api/src/services/inbox/transcription.ts`
    lines 340-353);
  - there are Russian templates (`party-messages.ts`);
  - the BEO AI Fill prompt names Russian (`aiFill.ts` line 87).

  One known limit: a rule saved in the Teach tab must be written "in plain
  English" (`apps/api/src/services/inbox/ai-teach.ts` line 195).
- Readings:
  - (a) Customer messages in Russian are misread, or answered wrongly.
  - (b) Staff "instructions" typed in Russian (the Teach tab, "Correct the
    assistant") are not understood.
  - (c) AI Fill misses requests written in Russian in a birthday chat.

  "Messages and instructions" supports (a) plus (b).
- Conflict: none known.
- Open question: Q18. Not for the BEO demo.

**P17. Enter the deposit when creating a booking**
- Source: message 2, ST.
- Quote: "It would be helpful to enter the deposit amount and deposit date
  when creating a new booking."
- Area: booking.
- Means: record the deposit at the moment the booking is created.
- Fact or wish: reported fact plus a wish. **Confirmed for the HR app.**
  - The calendar's "Create Event", for a birthday, hides Payment Details until
    the event is edited (`client/src/pages/studio/events.tsx` line 2620).
  - The Inbox's "Book the date" works differently: it needs a deposit paid
    through the payment link first (SCRUM-987), and it shows that deposit
    (SCRUM-996).
- Readings:
  - (a) The HR app calendar, for a deposit paid in cash or by bank transfer.
  - (b) The Inbox's "Book the date", to type a deposit not paid by the link.
- Conflict:
  - A deposit typed by hand is for managers only (SCRUM-1034, ANSWERS lines
    170-171).
  - Inbox bookings need a gateway-confirmed deposit (SCRUM-987).
  - See D8.
- Open question: Q13.

**P18. A notes field when creating a booking**
- Source: message 2, ST.
- Quote: "Add a Notes field for additional information, such as customer
  requests, entertainment or decoration."
- Area: booking.
- Means: a free-text box at booking creation.
- Fact or wish: reported fact plus a wish. **Confirmed.** The birthday "Create
  Event" dialog has only Branch, Title, Date, Child, Parent, WhatsApp,
  Children and Adults (`events.tsx` lines 2533-2617).
- Readings: where the note should land later is not said. It could be the
  BEO's Special Requests, Internal Notes, Decoration, or several of them.
- Conflict: none.
- Open question: Q14.

**P19. Enter booking information once**
- Source: message 2, ST.
- Quote: "Ideally, we should review the entire booking creation flow,
  considering the future POS integration, so that information is entered only
  once and automatically passed to the relevant sections."
- Area: booking and overall.
- Means: one entry at booking, then reused in the BEO, the calendar and the
  till.
- Fact or wish: wish. There are two creation paths today: the HR app calendar
  and the Inbox's "Book the date". The Inbox path already pre-fills the BEO
  from the chat.
- Conflict: none.
- Open question: Q13.

**P20. Fewer clicks overall**
- Source: message 2, ST.
- Quote: "The current BEO requires too many clicks, individually expanding
  sections and entering information manually. We'd like to further review the
  design and simplify the overall user experience. The main goal is to
  minimise clicks, repeated data entry and manual actions while keeping all
  the necessary functionality."
- Area: overall.
- Means: fewer clicks, no typing the same thing twice, and nothing lost.
- Fact or wish: wish. **Consistent with the code.** The editor has six
  folding sections plus folding lines inside Food & Drinks. Each time box,
  picker and row is its own control.
- Readings: "keeping all the necessary functionality" agrees with the owner's
  "without losing control" and with the fields he kept (D6).
- Conflict: none.
- Open question: none.

**P21. Advise what the till could do instead**
- Source: message 2, ST and OL.
- Quote: "Let me know what you think, especially if there are things we could
  simplify or automate through the POS integration. I'd rather avoid building
  unnecessary functionality now if the integration can provide a cleaner
  solution later."
- Area: overall.
- Means: she asks for advice, and prefers not to build what the till link
  could do later.
- Fact or wish: a request for advice.
- Readings: the advice must say what the till link already does (P15), and
  where money and add-ons belong.
- Conflict: none.
- Open question: none. The advice answers this.

### Message 3 (operations lead)

**P22. "From the till" and "Deposit from the family chat" are confusing**
- Source: message 3, OL.
- Quote: "I've checked it, but some fields are still confusing, like 'From
  the till' and 'Deposit from the family chat'. Shouldn't this information
  come from the Inbox?"
- Area: form (the Billing section).
- Means: two money panels have unclear titles, and she expects the deposit to
  come from the Inbox by itself.
- Fact or wish: reported fact plus a question.
  - These are the titles of the two panels in the Billing section
    (`beo-till-billing.tsx` line 271, "From the till", and line 532,
    "Deposit from the family's chat").
  - **The deposit panel already reads the Inbox.** It shows the payment link
    the inbox assistant posted in the family's chat, and whether it was paid.
    It also lets staff ask for a deposit from inside the BEO.
  - "From the till" shows the till's quote or sale. Before the party reaches
    the till it can only say "No quote from the till" or "Till not
    reachable".
- Readings:
  - (a) The titles are the problem: they read as instructions, or as places
    that money comes from.
  - (b) The BEO should not ask for the deposit at all. Booking in the Inbox
    already took it, so the BEO should just show it.
  - (c) Both.

  "Shouldn't this information come from the Inbox?" supports (b).
- Conflict: "the Billing section stays as it is" (ANSWERS lines 134-135); the
  money clean-up step was not built. See D5.
- Open question: Q15.

**P23. AI Fill still misses details**
- Source: message 3, OL.
- Quote: "AI Fill still misses details."
- Area: ai_fill.
- Means: some things in the chat do not reach the BEO.
- Fact or wish: reported fact. Too vague to check.
- Readings: it could be the times (P7), or things left out on purpose by
  SCRUM-1035 (a question nobody answered), or shows and dishes not matched to
  the park's lists.
- Conflict: SCRUM-1035 stays.
- Open question: Q16.

**P24. The layout is overwhelming**
- Source: message 3, OL.
- Quote: "The layout feels overwhelming, with too much manual input and
  unclear fields."
- Area: overall.
- Means: too much on screen, too much typing, and labels nobody understands.
- Fact or wish: opinion plus a wish. Overlaps P20 and P22.
- Conflict: none.
- Open question: Q15 covers "unclear fields".

**P25. The sales team should test it**
- Source: message 3, OL.
- Quote: "Since I don't work with BEOs daily, I'd like the sales team to test
  it further to be more specific."
- Area: overall (process).
- Means: the sales team is the daily user and should judge.
- Fact or wish: process. Message 2 is the result.
- Readings: the demo's approval needs the sales team, not only the operations
  lead and the owner.
- Conflict: none.
- Open question: none.

**P26. The live print is closer to what she wanted**
- Source: message 3, OL.
- Quote: "Also, the printable BEO in live is much closer to what I had in mind
  than the staging version."
- Area: print.
- Means: she prefers what she saw printed on live.
- Fact or wish: reported comparison.
  - **Same code since 21 November.** Live moved to `2cdd670bd` on 21 November,
    then to `8870cabab` and on 28 November to `6cd1569d7`. Staging runs
    `9ad2418f7`. The print code (`server/pdf.ts`) and the timeline and kitchen
    helpers it uses are the same in all of them.
  - **Old print before that.** Before 21 November, live ran `14a7bcdf1` of 12
    November, which still had the old one-column print.
- Readings:
  - (a) Written before 21 November. She then prefers the old print to the
    rebuilt one, which would undo part of SCRUM-1028.
  - (b) Written later. The difference is the data on the two parties she
    compared. Staging's test parties carry odd test data: extra typed steps,
    sets still "Awaiting parent selections", unpriced extras.
  - (c) "Live" means the app the park used before the go-live.

  Message 1's "still" fits (b). The wording alone does not settle it.
- Conflict: possible tension with P6 (copy the reference) and with SCRUM-1028.
- Open question: Q17.

### From picture 48 (no words)

**P27. A red line through the kids' service time**
- Source: picture 48, OL.
- What it shows: a red line through the kids' service time.
- Area: print.
- Means: unclear (section 3.1).
- Readings:
  - (a) Remove the service time from the kids' heading. The timeline already
    says "Kids' menu served", or the time was wrong.
  - (b) It is only the start of the bracket stroke.
- Conflict: none. The kitchen's service time was asked for in the 12 November
  brief.
- Open question: Q2.

---

## 3. Picture 48: the real Staff BEO with red marks

A phone screenshot of the PDF. It shows the timeline table (columns TIME and
ACTIVITY), then KITCHEN, cropped to the kitchen column. The footer reads
"Staff BEO • [package name holding the child's name] • 29 November '26 15:00 –
18:45". It was printed on live after the 28 November release, so this is the
print as it is today.

### 3.1 The red marks

1. **A line through the kids' service time.** A short red stroke runs across
   the kids' heading, starting under "Service:" and covering the clock time
   ("Kids Menu (N kids) — Service: [time]"). The time stays faintly readable
   under it. This is either a strike-through (remove or wrong) or the start of
   mark 2. The two strokes almost touch at the top right. A finger drawing in
   one movement would look the same. See P27 and Q2.
2. **A large right-hand bracket around the set menu's numbered lines.** The
   bracket starts at the top right of the green set box and covers the end of
   its title "SET MENU Set Central — Received 22 Nov". It runs down the right
   side of the dish names, to the left of the blue SET badges, and turns left
   at the level of "French fries x3". It encloses every line that carries a
   label in brackets:
   - Margharita (Pizza 1)
   - Hawaii (Pizza 2)
   - Margharita (Pizza 3)
   - Chicken (Fried Rice)
   - Mini Pancakes (Sweets x2)
   - Chicken schnitzel (Mains 1)
   - Fish Fingers (Sea Bass) (Mains 2)

   It most likely means "these labels and numbers": the lines message 1
   complains about.

   The bottom stroke sits level with "French fries x3", so the bracket may
   also take in that first line with the count inside the name (Q2). It does
   not reach "Fruit skewers x2" or "Vegetable sticks x2", which are written
   the same way, so including French fries is probably unintended.
3. **No mark** on the timeline, the Adults Menu, the EXTRA badges or the "*"
   marks. Message 1's words cover them anyway ("without brackets or
   additional labels").

### 3.2 Every way a kitchen line is written today (picture 48 and `server/pdf.ts`)

| # | Pattern | Example in picture 48 | Where it comes from |
|---|---|---|---|
| 1 | "1x Dish (Group N)": a set-menu choice with its numbered group label in brackets and "1x" before it | 1x Margharita (Pizza 1) | Code: `foodRow` prints the choice's note (its group label) in brackets (R13, SCRUM-1050); a missing count prints as 1 |
| 2 | "1x Dish (Group)" where the group is part of the dish's real name | 1x Chicken (Fried Rice) | Data: the set menu holds "Chicken" as a choice in a group called "Fried Rice"; the kitchen means "Chicken Fried Rice" |
| 3 | A count hidden in the label while the line says 1 | 1x Mini Pancakes (Sweets x2) | Data: the group is named "Sweets x2"; the kitchen cannot tell whether to make 1 or 2 |
| 4 | Two pairs of brackets, wrapping over two lines | 1x Fish Fingers (Sea Bass) (Mains 2) | Data plus code: the dish's own name has brackets, then the group label is added |
| 5 | "Dish xN" with the count at the end and no count in front | French fries x3, Fruit skewers x2, Vegetable sticks x2 | Data plus code: the set's fixed items carry their count in the name; SCRUM-1050 prints no "1x" for them (`COUNT_IN_NAME`, `pdf.ts` line 893) |
| 6 | The same dish twice under two labels, not summed | Margharita (Pizza 1) and Margharita (Pizza 3) | Code: one line per choice |
| 7 | A SET badge on every set line, inside a green box titled with the set's name and "Received [date]" | SET MENU Set Central — Received 22 Nov | Code: `setMenuBlock`, `SET_BADGE` |
| 8 | "Nx Dish" with an EXTRA badge and a "*" mark (an extra the till does not price), with the footnote under the list | 2x Sweet potato fries EXTRA * | Code: R24 (SCRUM-1050); `extraBadgeOf` |
| 9 | Not in the picture but in the code: an extra with its price words ("120฿ each", "not charged") | — | Code: `beoExtraPrintWordsOf` (ANSWERS lines 136-137) |
| 10 | Not in the picture but in the code: a dish note in grey italic brackets, and a serving-time tag ("13:00", "Dessert · 13:00") | — | Code: `foodRow`, SCRUM-1033 |
| 11 | Not in the picture but in the code: the heading "Additional Items" for extras on a set-menu party, "Adults: same as the kids' menu — Service: [time]" when the adults eat the same, and "Adult Waffles" in place of "Mini Waffles" | — | Code: `kidsMenuHtml`, `adultsHtml`, SCRUM-1042 |

Also visible: dish spellings come from the park's settings ("Margharita",
"Hawaii"). The count goes before the name ("1x"), while her example puts it
after ("× 3").

### 3.3 Not marked, but visible

The timeline has same-moment pairs:

- guests arriving at the start, next to a longer typed arrival step;
- the food and drinks served, as three steps the system makes, next to a
  typed "Food and drinks";
- the cake moment, next to a typed "Birthday cake and celebration".

These are the duplicates of P12 (pattern (a)). They also fit P7: chat times
written as typed steps instead of in their fields.

---

## 4. Picture 49: the editor as she imagines it

A narrow panel, about phone or side-panel width. It has a close "X", so it is
still a panel or dialog, not a page. The owner's "page view" goes further than
the picture, though the two do not conflict. Its values are invented by her
tool.

### 4.1 Layout, from top to bottom

- **Header.**
  - First row: a cake icon, the title "Edit BEO", a green "✓ AI Filled" chip,
    a three-dot menu and a close "X".
  - Second row: the event name in large type, then a park chip with a drop-down
    ("OTO Central Floresta").
- **Tabs.** "Event ✓", "Food & Drinks ✓", "Entertainment ✓", and "Notes"
  with no tick. "Event" is underlined as the current tab. All four cards are
  visible below in one scroll. So the tabs read as jump links that also show
  which sections are complete, not as separate pages.
- **Event Info card.** A pink header band, a calendar icon and a pink left
  border.
  - Row 1: Event Name *, Date * (with a calendar icon), and Time * as one
    range field ("11:00 – 14:00").
  - Row 2: Birthday Child *; Age (empty, shown as "–"); Guests (planned) as
    one compact field with a people icon ("11 kids · 10 adults"); Party Host *
    as a person picker.
  - Row 3: Package * as a drop-down that names its allowance ("Weekend
    Birthday (10 kids, 4 adults)"), and beside it a blue information chip
    ("ⓘ Included: play, basic program, cake (ice cream)").
  - Row 4: an amber box, "Expected extra (add to POS on arrival)", with the
    summary "+1 child · +6 adults".
- **Food & Drinks card.** A blue header band and a fork-and-knife icon.
  - Top row: Kids Menu * as a set-menu picker ("Set Central"); Service Time
    (clock icon, one time); Adults Menu as a drop-down showing a grey chip "8
    items".
  - Then four summary rows, each one line and closed:
    - "✓ Kids Menu (10 kids)", with a one-line list of dishes (pizzas counted
      as "Pizza (3)", then the other dishes by short name, ending "Mini
      Waffles");
    - "✓ Adults Menu (preorder)", with dishes and counts ("… ×2, … ×1 …",
      "(8 items)");
    - "Bar", with a glass icon, the summary "Mors ×2 · Service: 11:30" and a
      pencil;
    - "Setup / Table", with a layers icon, "Ready by: 10:00 · Setup and table
      service" and a pencil.
- **Entertainment & Program card.** A purple header band, a star icon and a
  purple left border. One row per activity: a drag handle, the activity's
  name, a time chip, one person (an icon, then a name or "1 host"), a pencil
  and a red bin. At the bottom, "+ Add Activity".
- **Notes (Internal) card.** An amber header band and a note icon. One box of
  short notes separated by dots: decoration (balloons and colours),
  "Preordered food ([an amount])", extra guests, "No table reservation
  needed", and the cake ("Our cake, Mix flavour").
- **Footer.** On the left, "Print BEO (PDF)" (printer icon) and "Open in POS"
  (open-outside icon). On the right, "Cancel" and a blue "Save".

**Shown as chips or summaries instead of inputs:**

- AI Filled, the park, Guests (planned), Included, Expected extra;
- the Adults Menu "8 items";
- the Kids and Adults summaries, Bar, Setup / Table;
- each activity's time and person;
- the whole Notes box.

Inputs are visible only for the event's own facts and the kids' set and
service time.

### 4.2 Differences from today's editor

Today's editor is described in `BEO_COMPARISON.md` and was changed by
SCRUM-1029 to 1035 (`beo-event-editor.tsx`).

| Topic | Picture 49 | Today |
|---|---|---|
| Container | A panel with tabs and four cards | A right-hand side sheet (`events.tsx` line 3821) with six folding sections: Event Info, Food & Drinks, Entertainment & Program, Internal Notes, Billing, Parent Experience. Only Event Info is open at start |
| Section status | Ticks on the tabs, one "AI Filled" chip | A status icon on each section and part, and a "from the chat" mark on each field AI Fill wrote |
| Time | One range field | Two time boxes, Start and End |
| Guests | One compact field | Two number boxes, Expected Kids and Expected Adults |
| Event Info contents | Name, date, time, child, age, guests, host, package with an included chip, expected extra | Also Location, Parent / Booking Name, WhatsApp, a Calendar Color for studio events, a separate Party Host part, a Package part, an "Extra guests and socks" part (socks choice included), and a "POS" part (POS Name, Line Items INCL/EXTRA with no price, the till's money boxes, the deposit managers may type) |
| Socks | Not shown | Shown (SCRUM-1031) |
| Food & Drinks order | Pickers row, Kids, Adults, Bar, Setup / Table last | Setup / Table first, then Kids, Adults, Bar (the 12 November brief's order), all closed |
| Food & Drinks inside | Summaries; one service time beside the Kids Menu | Opened lines with full row controls; a time per menu and per dish or group (SCRUM-1033); "No food for this party"; the time the slips print; Kitchen Notes; the Cake after the menus |
| Adults | "Adults Menu (preorder)", its own list | Same as kids by default; "Different for adults" copies the kids' list |
| Entertainment | Activity rows with one person | Rows with several people and a note (SCRUM-1032), plus the free-text "Activities", "Entertainment Host (Optional)", and "Other timed steps" with "The timeline as saved" |
| Notes | One summary box | Three multi-line boxes: Special Requests, POS Notes, Final Message to Parent |
| Money | No money shown; "Open in POS" button | A Billing section ("From the till", "Deposit from the family's chat", the app's own invoice rows); no "Open in POS" |
| Parent Experience | Not shown | Its own section |
| Buttons | Print BEO (PDF), Open in POS, Cancel, Save | At the top: AI Fill, Fetch from chat, Print, Download PDF. At the bottom: Archive, Cancel, Save |

### 4.3 Differences from her 12 November picture

These rely on the description in `BEO_COMPARISON.md` lines 15-23, since the
file itself is not available:

- That picture had a "Socks (payment)" row with a "Pay at reception" picker.
  Picture 49 has none.
- That picture listed Food & Drinks as Setup / Table, Kids Menu, Adults Menu,
  Bar. Picture 49 puts Setup / Table last and adds the top row of three
  pickers and the two summary rows.
- Everything else matches the description: the colours, the tabs with ticks,
  the Expected extra box, the activity rows, the notes line and the footer.

So picture 49 is either a newer version of the same illustration or a
different crop of it. Picture 49's kids summary says "Mini Waffles", while her
12 November brief asked for "Adult Waffles", which the owner put on the BEO
and print only (ANSWERS lines 142-147). That is probably her tool's wording.

---

## 5. What is not attached

- **The Staff BEO layout reference** (message 1, point 2, "I'm attaching my
  reference again"). Neither picture can be it: picture 48 is our own print,
  and picture 49 is the editor. The best candidate is the right-hand half of
  her 12 November picture ("STAFF BEO, Birthday Party", with the logo, header
  boxes, a TIMELINE table, KITCHEN on the left, SETUP, BAR, ENTERTAINMENT,
  CAKE and NOTES on the right; `BEO_COMPARISON.md` line 25). Its colour scheme
  is not recorded anywhere this reader can see. **Ask for it again, as the
  original full-size file.** Also ask whether anything in it has changed since
  12 November.
- **The editor reference** promised "separately". Picture 49 is very likely
  that, but it is a small, low-resolution image. Ask for the original.
- **The examples behind the reports:** which party had the AI Fill times
  wrong (P7), which timeline steps were duplicated (P12), a Russian
  conversation (P16), and which two parties were compared live against
  staging (P26).

---

## 6. Decisions for the owner (new feedback against his earlier rulings)

None of these is overridden here. Each is the owner's to make.

| # | Earlier ruling | New feedback | The choice |
|---|---|---|---|
| D1 | R13: the set menu's group label is printed beside the dish, "Margherita (Pizza 2)" (ANSWERS lines 242-243, SCRUM-1050) | P1 to P4: no labels, no brackets, same dish summed | Drop the label from the Kitchen part (and from the editor's summary), or keep it |
| D2 | R24: a small "*" on an extra the till does not price, with the words once under the list (ANSWERS lines 247-248) | P2, P5: no extra labels for the kitchen | Drop the mark from the kitchen paper only (keeping the editor's warning), or keep it |
| D3 | Prices stay on the print (ANSWERS lines 136-137) | P2, P5: the kitchen needs dish and count only | No prices in the Kitchen and Bar parts (the brief's own ask in E12), prices only elsewhere, or keep |
| D4 | The "Same as kids" switch stays (ANSWERS lines 161-162; question 4 answer A) | P11: the two menus filled independently, no automatic copy | Start the adults' list empty by default, remove the switch, or keep. Note: the till's slips fold matching adult lines (`SLIPS_SERVING_TIMES.md`, step 2) |
| D5 | The Billing section stays as it is (ANSWERS lines 134-135); the money clean-up step, which had "Open in POS", is not built | P22 (labels confusing, the deposit should come from the Inbox); picture 49 (no Billing, an "Open in POS" button) | Keep Billing as is, rename its panels, show money read-only with "Open in POS", or another arrangement |
| D6 | Fields not in the brief are kept: booking name, WhatsApp number, room, final message to the parent (ANSWERS lines 138-140) | Picture 49 shows none of them | Where they live in the new layout (for example a folded "more details" area), never removed |
| D7 | POS line items carry no price; add-ons are handled at the till (SCRUM-822; ANSWERS lines 159-160) | P14: a price box on a POS EXTRA | A price the till charges, a price as information only, or no change |
| D8 | A deposit typed by hand is for managers only (SCRUM-1034, ANSWERS lines 170-171); Inbox bookings need a gateway-paid deposit (SCRUM-987) | P17: deposit amount and date at booking creation | Who may type it at creation, and on which screen |
| D9 | One timeline made by the system, with an "Other timed steps" list (ANSWERS lines 151-153); R14; R23 "nothing is hidden" (ANSWERS lines 245-246) | P12, P13: no duplicates; add, edit or remove any single step | Whether a step the system makes may be edited or hidden by hand, and by whom; how near-duplicates are treated |
| D10 | "Adult Waffles" on the BEO and print only (ANSWERS lines 142-147) | Not contradicted; picture 49 says "Mini Waffles" | Confirm it stays |
| D11 | The Socks choice and expected extra guests on the BEO and print (ANSWERS lines 164-165, SCRUM-1031) | Picture 49 keeps the extras box but drops socks | Keep socks (the expected reading) |
| D12 | AI Fill never writes an unanswered question as agreed (SCRUM-1035) | P7, P23: AI Fill misses details | Any AI Fill fix must keep this rule |
| D13 | Kitchen Notes, "No food for this party", the time the slips print, the Cake, and a time per dish (SCRUM-1029, 1030, 1033) | Picture 49 shows none of them | Where they sit in the new Food & Drinks |

---

## 7. Questions to ask

For the operations lead and the sales team:

- **Q1.** Please send the Staff BEO layout reference again, as the original
  file. Is it the right-hand half of your 12 November picture, or a newer
  one? Please also send the original of the editor picture.
- **Q2.** Picture 48:
  - Does the red line over the kids' service time mean "remove the time
    here", "the time is wrong", or is it only where the bracket starts?
  - Does the bracket include "French fries x3"?
- **Q3.** When the same dish is chosen twice (two pizza slots both
  Margherita), should the kitchen see one line, "Margherita × 2"?
- **Q4.** For "Chicken (Fried Rice)", should the kitchen read "Chicken Fried
  Rice"? For "Mini Pancakes (Sweets x2)", does "x2" mean two portions? May
  the set menu's names be tidied in the settings so the paper needs no
  labels?
- **Q5.** Should the count go after the name ("Margherita × 2") or before it
  ("2 × Margherita")? Should "French fries x3" read "French fries × 3"?
- **Q6.** Besides the group labels, should the kitchen paper also drop the
  SET and EXTRA badges, the green set box with "Received [date]", the "*"
  mark and any prices? Does anyone else use those on the paper (the party
  host, reception)?
- **Q7.** "The latest birthday" with wrong times:
  - Which party (date and park)?
  - Was AI Fill run from the chat (Create BEO or Fetch from chat), or by
    pasting a message?
  - Was the show from the park's entertainment list, or from an outside
    company?
- **Q8.** Duplicates on the timeline:
  - Which party, and which steps?
  - What was done: a step added under "Other timed steps", an act's time
    changed, or the cake or bar time changed?
  - A screenshot, please.
- **Q9.** Editing the timeline:
  - May anyone on the birthday team add, change or remove steps, or only
    managers?
  - Should removing a step the system makes ("Adults' menu served", for
    example) be possible?
- **Q10.** Should the adults' menu always start empty, with no "same as kids"
  choice? Or keep that choice, switched off by default?
- **Q11.** "Open automatically": all four parts of Food & Drinks, or only the
  two menus? Or is a readable one-line summary on each part enough, as in
  your picture?
- **Q12.** The POS extras with a price:
  - What are they (decoration, an outside show, a photo zone, a cake)?
  - Should the till charge the typed price at payment, or is the price only
    for reception to know?
- **Q13.** Creating a booking:
  - On which screen: the HR app's calendar or the Inbox's "Book the date"?
  - How was the deposit paid (cash, transfer or the payment link)?
  - Who should be allowed to type it?
- **Q14.** The notes field at booking: what goes in it, and where should it
  appear later (BEO notes, special requests, the print)?
- **Q15.** "From the till" and "Deposit from the family chat": is the problem
  the wording, or that the BEO shows or asks for this at all? What money, if
  any, should the BEO show? For example, only "deposit paid" and "balance due",
  read-only.
- **Q16.** "AI Fill still misses details": which details, on which party?
- **Q17.** "The printable BEO in live is much closer":
  - When did you compare, and which party on each?
  - What exactly was closer?
- **Q18.** Russian:
  - Is it the inbox assistant's replies to customers, the instructions staff
    type to it (the Teach tab), or AI Fill on a birthday chat?
  - One example conversation, please.
- **Q19.** Your editor picture leaves out the contact fields, location, socks,
  cake details, Kitchen Notes, "no food", the slips time, the final message,
  Billing and Parent Experience. Should these sit in a folded "more" area, or
  in places of your choosing? (Partly an owner decision: D5, D6, D11, D13.)
- **Q20.** The single "Service Time" beside the Kids Menu in your picture: one
  time for kids and adults together, or each list its own, as today?

For the owner: D1 to D13 in section 6.

---

## 8. Code facts used (read only)

- **The print** (`server/pdf.ts`):
  - lines 893-921: `COUNT_IN_NAME`, `foodRow` (label in brackets, "1x", the
    SET, EXTRA and "*" marks);
  - lines 946-982: the set box and "Received";
  - lines 984-993: the adults' list or "same as kids";
  - lines 835-865: the timeline;
  - lines 1240-1274: page order.
- **The timeline:** `shared/beoTimeline.ts` lines 44-47 ("the same step" means
  the same minute and the same words). `client/src/components/beo/beo-
  timeline-editor.tsx`: "Other timed steps", "The timeline as saved",
  "Restore auto items".
- **The editor:** `client/src/components/beo/beo-event-editor.tsx`:
  - line 758: only Event Info open;
  - line 761: the Food & Drinks lines start closed;
  - lines 793-795 and 3432-3433: the adults copy the kids;
  - lines 2659-2780: the POS part, line items with no price, the deposit
    managers may type;
  - lines 3830-3921: Entertainment Acts, Activities text, Entertainment Host,
    Other timed steps;
  - lines 3971-3994: Billing.
- **Billing panels:** `client/src/components/beo/beo-till-billing.tsx` line
  271 ("From the till") and line 532 ("Deposit from the family's chat").
- **Where the editor opens:** `client/src/pages/studio/events.tsx` line 3821,
  a right-hand side sheet up to about 670 px wide.
- **Creating a birthday:** `events.tsx` line 2620, payment only when editing;
  the dialog's fields are at lines 2533-2617.
- **AI Fill writing the BEO:** `server/lib/beoAiApprove.ts`:
  - line 804: acts only for matched shows;
  - lines 847-853: an existing act keeps its time;
  - lines 763-768: the bar time;
  - lines 941-957: timeline steps.
- **AI Fill instructions:** `server/lib/beoCatalogueFill.ts` line 571 (a
  show's time goes in its entry, never as a step) and lines 1462-1500
  (`timedElsewhere`, which drops a step only when it "says nothing but" that
  moment). `server/lib/aiFill.ts` line 87 (Thai, English or Russian), line 98
  (adults eat the kids' menu unless told), line 101 (the timeline rule).
- **The inbox:** `apps/api/src/services/inbox/transcription.ts` lines 340-353
  (script detection); `apps/api/src/services/inbox/ai-teach.ts` line 195
  (rules in plain English).
- **What each server ran:**
  - Live HR app: `14a7bcdf1` from 12 November (old print), `2cdd670bd` from
    21 November, `8870cabab` from 26 November, and `6cd1569d7` from 28
    November.
  - Staging: `9ad2418f7`.
  - `git diff` shows no change to `server/pdf.ts` or the BEO print helpers
    between `2cdd670bd` and `9ad2418f7`.
  - The rebuilt print is commit `43da58713` of 19 November. The labels came
    back with SCRUM-1050, before `2cdd670bd`.
