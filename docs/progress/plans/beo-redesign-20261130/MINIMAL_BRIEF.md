# BEO, minimal: the design brief for three clean directions

30 November 2026. This brief is for the people drawing the minimal boards. Nothing has been
built or deployed.

**Why it exists.** The owner's verdict on today's boards: "it's still looking so much messy.
Can we clean it up, use minimal style and easy to navigate between things?"

**What it keeps:**
- the same content;
- the same invented party;
- the same full-screen modal over the Events calendar (never a side sheet).

**What it changes:** the look and the way people move between parts.

**Read for this brief:**
- `project/Main.dc.html` and `project/FoodDrinks.dc.html` (counted line by line);
- `DESIGN_SPEC.md`, `UX_BRIEF.md` and `BRAND.md`;
- `FORMAT_NOTES.md`, which every board must follow exactly.

**Rules for every board (as before):**
- Use only the invented party (section 2.15).
- Name staff by role.
- The operations lead's name never appears on a board.
- The till is "the POS".
- No emoji, no gradients, no left-border accent cards, no images.
- Icons are inline lucide stroke SVG.

---

## 1. Why today's boards feel messy

### 1.1 Counted on `Main.dc.html`

Counted in the default state: nothing open for editing, programme rail open, 1440 × 1000.

| What | Count | Where |
|---|---|---|
| Distinct colour values in the file | **47** hex values | 9 hue families are on screen at once: coral, pink, blue, purple, amber, slate, green, teal and red. On top of that sit two neutral families: the warm page #F6F3EF and the cool calendar greys #F4F5F7, #E2E5EA and #C9CED6 |
| Tinted icon tiles | **13** | 6 in the overview, 5 in the card bands, 1 coral cake tile beside the title, 1 purple clock tile in the rail |
| Tinted full-width bands | **5** | Event pink, Food blue, Programme purple, Notes amber, Money slate |
| Chips and pills | **≈ 22** | 7 header chips in 4 colour treatments: "Birthday party", "Confirmed", "Deposit ฿3,000 paid 23 Nov", "Still to pay ฿9,850 · from the POS", "Allergy: peanuts", "AI checked", "From WhatsApp · 22 Nov"<br>Also: the park pill, "9 moments", 2 activity chips with a chip inside each, and 9 time chips in 2 styles in the rail |
| Visible controls | **39 buttons + 2 inputs** | Header row 1: 7 (5 of them outlined)<br>4 clickable chips<br>6 overview items<br>**5 "Edit" buttons**: one per card, and the rail repeats Programme's<br>"Kitchen slips 11:00 ✎", "Open chat"<br>3 Money actions, the Family links toggle<br>Rail: fold, the add row (2 inputs and +), **9 "⋯" buttons** |
| Outlined buttons competing with the one coral Save | **12** | The park pill, AI Fill, Print ▾, Open in POS, ⋯, 5 × Edit, "See the POS breakdown", the rail's + |
| Font families loaded | **3** | Prompt, Inter, Noto Sans Thai |
| Font sizes | **8** | 12, 13, 14, 15, 16, 18, 20 and 24 px. The 13 px size is written 168 times |
| Corner radii | **9** | 6, 8, 9, 10, 12, 14, 16, 20 and 999 px |
| Shadows | **24** `box-shadow` declarations | Cards, icon tiles, the header, the edited card's ring, the toast, the dialogs |
| Scroll columns | **3**, each with its own heading and its own Edit | 248 px overview, the workspace, the 360 px rail |

**The same fact is drawn three times on one screen:**
- the allergy: header chip, overview line and red band on the Food card;
- the money: 2 header chips, the overview line and the Money card;
- the programme: overview lines, the Programme card's chips and the rail. Magician and Bubble
  Show each appear **3 times**;
- the date and time: header meta, overview line and Event fields;
- the serving times: overview, Food rows and rail.

### 1.2 Counted on `FoodDrinks.dc.html`

Counted with Food & Drinks open, the rail folded, and the Fruit Platter's details open.

**98 controls on one screen. 79 of them are inside the Food card:**
- 11 dish and drink rows, each with a clock button and a three-part stepper: 44 controls;
- 5 time boxes (Served × 3, Ready by, At);
- 6 segmented options;
- 3 add inputs and 3 "Not on the menu?" links;
- the set-menu picker and "Reset the family's choices";
- 2 note boxes;
- 6 setup controls and the cake note;
- the open row's 4 controls;
- the band's "Kitchen slips", "No food" switch and "Done".

The parts sit in a three-column grid (`'allergy allergy kitchen' / 'kids adults bar' /
'kids cake setup'`), so the eye reads them in a zig-zag.

### 1.3 The patterns that add noise (each named, with its cure)

| # | Pattern | Where it shows on Main | The cure in this brief |
|---|---|---|---|
| N1 | **Tinted bands**: section colour as a background | 5 card bands, overview tiles, the "On arrival" slate box | Colour only as an 8 px dot beside a section name (2.1) |
| N2 | **Icon tiles**: an icon in a coloured square, as decoration | 13 tiles | Icons only where they carry meaning, plain ink, no tile (2.5) |
| N3 | **A wall of chips**: status as many little coloured pills | 7 header chips in 4 colour treatments, chips inside chips | **One status line** of plain words (2.7) |
| N4 | **A wall of buttons**: every action visible at once | Header row 1 has AI Fill, Print, Open in POS, ⋯, the park pill and Save | One primary button. Print as a quiet text button. The rest go in "More" (2.7, 2.12) |
| N5 | **Each fact shown three times** | Allergy, money, programme, dates, times (1.1) | Each fact has one home on screen, plus at most one compact mention in the header |
| N6 | **Three columns, each with its own Edit** | Overview, workspace and rail | One navigation column and one content area (section 3) |
| N7 | **Boxes inside boxes** | Bands, then sub-boxes (Package, On arrival, Family contact), then cards in the edit grid, then dish details | No cards. Sections are separated by white space and one 1 px rule |
| N8 | **A helper line under everything** | "From the POS · read-only", "Printed for…" and a source line on every rail row ("From the bar time"): about 20 on the first screen | Hints only under note boxes, saying who reads them. Sources go one tap deeper |
| N9 | **One colour, many meanings** | Coral means Save, a selected option, links, "Editing" and the move banner. Green means a tick, "Complete", portions and deposit. Purple means Programme, hand-added time chips and activity chips | Coral means only "act here": the one primary button, accent text, the attention dot and focus. Red means only the allergy |
| N10 | **Duplicate done marks** | A tick in the overview plus "Complete" on the card band, and an "Editing" pill too | One marker per section, in the navigation only (2.9) |
| N11 | **Controls always showing** | Every dish row shows a clock button and a −/count/+ stepper | The count is one box. The − and + appear on the row in focus. Time and note sit one tap deeper |
| N12 | **Too many type sizes, radii and shadows** | 8 sizes, 2 display faces, 9 radii, 24 shadows | 4 sizes, 1 family, 2 radii, a shadow only on floating layers (2.2 to 2.4) |

---

## 2. The minimal rules, made exact

### 2.1 Palette

Every value comes from `BRAND.md`. Ratios are those computed there. In total there are
**18 values**, against 47 today.

| Token | Hex | Use, and only this use | Contrast |
|---|---|---|---|
| `surface` | **#FFFFFF** | The modal, header, navigation, content, inputs, dialogs | |
| `subtle` | **#F6F3EF** | The current navigation item, the segmented track, the hover on quiet buttons and rows, an opened row's details area | Ink 15.26, accent text 5.94 |
| `line` | **#E6E0D9** | Every divider, the section rules, the summary-bar rules, the dialog and popover edges | Decorative |
| `control` | **#8C8279** | Input borders, the outline button, the selected segment's border | 3.76 on white (meets 3:1 for controls) |
| `ink` | **#1D1D1B** | Values, titles, counts, button text | 16.88 |
| `ink-2` | **#4A433D** | Field labels, the status line, icons | 9.72 |
| `muted` | **#6B6259** | Hints, sub-lines, "Not set", placeholders | 5.97 |
| `disabled` | #A39A91 | Disabled text only | 2.77 (exempt) |
| **`accent`** | **#C04F15** | Fill of the **one** primary button, the focus ring, the attention dot, the "unsaved" dot | White on it 4.80 |
| `accent-text` | **#9E4011** | Every accent **text**: Edit, Change, Done, "+ Add a dish", links, "1 open". Also the primary button's hover | 6.57 on white |
| `accent-pressed` | #84350E | The primary button pressed | White 8.41 |
| `dot-event` | **#C23E82** | The 8 px Event dot only | 4.88 on white |
| `dot-food` | **#2C78C2** | The 8 px Food & Drinks dot only | 4.59 |
| `dot-programme` | **#7A5CC8** | The 8 px Programme dot only | 5.01 |
| `dot-notes` | **#A87800** | The 8 px Notes dot only | 3.92 |
| `allergy` | **#9B1B12** | The allergy icon, and the allergy box's border in edit | 8.21 |
| `allergy-text` | **#7A1209** | The allergy words | 9.95 on its fill |
| `allergy-fill` | **#FFF1EF** | Behind the allergy line, nowhere else | |
| `scrim` | rgba(29,29,27,.48) | Over the calendar, behind the modal | |
| `scrim-2` | rgba(29,29,27,.32) | Over the record, behind a dialog inside the modal (Direction C, the leave question) | |

**Retired on these boards:**
- the four section tints (#FCEEF5, #EAF3FC, #F2EEFB, #FFF6D6);
- success green;
- warning orange;
- info slate;
- the AI teal;
- `primary-tint` #FFF0E8;
- `sunken` #FAF8F5;
- the danger red #B42318;
- every chip fill.

**What replaces each:**
- **"Deposit paid"** is said in words, never in green.
- **An error message** is ink text with a `circle-alert` icon in `accent`, and a 2 px `accent`
  border on the field.
- **A delete action** is a quiet text button. A confirmation is asked in a dialog.
- **AI values to check** get a 1 px **dashed** `control` border, an "AI" label (13/18, 600,
  ink) with the `sparkles` icon in ink, and the attention marker in the navigation. This is a
  change from `BRAND.md` 3.5 (teal), noted for the owner in section 4.

The four section colours are the operations lead's four colours. They only ever appear as an
8 px dot. Never use them as a fill, a band, text or a border.

### 2.2 Type: one family, four sizes

**Font.** Inter only. Use this link in `<helmet>`:
`https://fonts.googleapis.com/css2?family=Inter:wght@400;600&display=swap`

Use this stack: `Inter, "Noto Sans Thai", system-ui, sans-serif`. Noto Sans Thai is still the
product's Thai fallback. It is not loaded on the boards, because no Thai text shows on them.

| Token | Size / line height | Weights | Use |
|---|---|---|---|
| `title` | **24 / 32** | 600 | The party name. Nothing else |
| `heading` | **18 / 26** | 600 | Section titles, step titles, the dialog title |
| `body` | **16 / 24** | 400 for values and text. 600 for group titles, counts, buttons and the current navigation item | Everything read or typed. 16 px also stops an iPad zooming into a field |
| `small` | **13 / 18** | 400 for the status line, hints, sub-lines and meta. 600 for field labels and markers ("1 open") | Labels and meta |

**Rules:**
- Two weights only: 400 and 600.
- Nothing under 13 px.
- No capitals for emphasis, no letter-spacing.
- Times, counts and money use `font-variant-numeric: tabular-nums`.
- Counts are right-aligned in their own column.
- A line holds at most about 80 characters.

### 2.3 Spacing: the 8 px grid

**Tokens:** 8 · 16 · 24 · 32 · 48 · 64. The value 4 is allowed only inside a control: the
gap between an icon and its text, and the padding of the segmented track.

| Where | Value |
|---|---|
| Modal gutters (header, content, footers) | 32 |
| Between sections | 48, with a 1 px `line` rule in the middle (24 above, 24 below) |
| Section title to its first row | 8 |
| Label to field | 8 |
| Between fields | 24 |
| Read row (label and value) | 40 tall |
| Read dish row (name and count) | 32 tall |
| Edit row (a dish with its count box) | 56 tall: a 44 control and 6 above and below (rounded to the grid as 56) |
| Navigation item | 48 tall, 4 apart |
| Controls | **44 tall** everywhere (48 in Direction B's large fields). Icon buttons are 44 × 44 |

### 2.4 Borders, radius, elevation

- **Borders:**
  - 1 px everywhere: `line` for structure, `control` for inputs and the outline button.
  - 2 px only for the focus ring (`accent`, offset 2 px) and the error state.
- **Radius:** 8 px on controls, popovers, the allergy line and the current navigation item.
  16 px on the modal and dialogs. Dots are round. **No other radius.**
- **Elevation:**
  - The modal: `0 24px 64px -16px rgba(29,29,27,.35)`.
  - Direction C's edit dialog and the leave question: the same shadow.
  - Popovers (More, pickers): `0 8px 24px -8px rgba(29,29,27,.18)` with a 1 px `line` border.
  - **Nothing else casts a shadow.** Sticky headers and footers are separated by a 1 px `line`.

### 2.5 Icons

- lucide 0.453 style: 24 viewBox, stroke 1.75, round caps.
- 20 px in the header and navigation, 16 px inline.
- Colour is `ink-2`. The only exceptions are the allergy icon (`allergy`) and the alert icon in
  an error (`accent`).

**The allowed set:**

| Icon | Use |
|---|---|
| `x` | Close |
| `ellipsis` | More |
| `printer` | Print |
| `octagon-alert` | Allergy |
| `check` | Done mark |
| `chevron-down` | Pickers, a row's details |
| `plus` | Add |
| `minus` | Stepper |
| `pencil` | Direction C's Edit |
| `sparkles` | AI only, in AI review |
| `circle-alert` | Errors |
| `refresh-cw` | Refresh |

**Not used:**
- section icons;
- tiles;
- a lock for POS values (the words "from the POS" say it).

### 2.6 The modal frame

- **The board root** is 1440 × 1000, `overflow:hidden`.
- **The calendar underneath:**
  - Copy `Main.dc.html` lines 29 to 57 (the Events top bar and month grid) and its `cells`
    logic as they are.
  - It sits under `scrim`.
  - Our party's pill on 12 Dec keeps its colours there: that is the calendar's look, not the
    BEO's.
- **The modal:**
  - `position:absolute; left:16px; top:16px; width:1408px; height:968px`;
  - background `surface`, radius 16, the modal shadow, `overflow:hidden`;
  - `role="dialog" aria-modal="true" aria-label="BEO for ZZ TEST Mila turns 6"`.
- **Positions** in section 3 are given inside the modal, where (0, 0) is its top-left corner.
  Add 16 to get board coordinates.

### 2.7 The header (all three directions)

- 96 px tall, padding 0 32, a 1 px `line` underneath, background `surface`.
- Two lines on the left, one cluster of actions on the right.

```
y 20  ZZ TEST Mila turns 6   Sat 12 Dec 2026, 14:00–17:00                   [Print] [⋯] ([Save]) [×]
y 60  Birthday party · Confirmed · Deposit ฿3,000 paid 23 Nov · ฿9,850 to pay at the POS · ⬣ Allergy: peanuts · Saved 15:42
```

**Line 1 (y 20 to 52):**
- the party name in `title` ink: **"ZZ TEST Mila turns 6"**;
- 16 px after it, on the same baseline, `body` 400 `ink-2`: **"Sat 12 Dec 2026, 14:00–17:00"**.

**Line 2, the status line (y 60 to 78), `small` 400 `ink-2`, parts joined by " · ":**

| Direction | Status line, exact |
|---|---|
| A Document | "Birthday party · Confirmed · Deposit ฿3,000 paid 23 Nov · ฿9,850 to pay at the POS · **Allergy: peanuts** · Saved 15:42" |
| B Steps, C Record | "Birthday party · Confirmed · Booked from WhatsApp, 22 Nov · Saved 15:42". The money and the allergy live in B's right summary and C's summary bar, which are always visible, so they are not repeated here |

**The status line's details:**
- "Allergy: peanuts" is the compact allergy mention: the `octagon-alert` icon 16 in `allergy`,
  then the words in 600 `allergy-text`, with no fill. It is the only red in the header.
- Its last part is the save state:
  - "Saved 15:42" in `muted`;
  - "Unsaved changes" in 600 `ink-2`, after an 8 px `accent` dot;
  - "Editing Food & Drinks" in `muted`, while a section is open in Direction A.

**The right cluster.** It is centred vertically, with 8 between items, in this order:
1. **Print**: a quiet button. The `printer` icon 20, then "Print" in `body` 600 ink, 44 tall,
   padding 0 12, no border, `subtle` on hover.
   - One tap prints the Staff BEO.
   - With unsaved changes it asks "Save first?".
   - Direction B has no Print here: it lives on the Review step and in More.
2. **More**: an icon button 44 × 44, `ellipsis`, `aria-label="More"`.
3. **Save**: the primary button, shown only when the direction's state table says so
   (section 3).
   - 44 tall, padding 0 24, `accent` fill, white `body` 600, radius 8.
   - Hover `accent-text`, pressed `accent-pressed`.
   - In Direction B it is a quiet text button instead, because B's primary is in its footer.
4. **Close**: an icon button 44 × 44, `x`, `aria-label="Close the BEO and go back to the
   calendar"`.
   - With unsaved changes it asks first.
   - Esc and the browser's Back button do the same.

**The More menu.**
- A popover 296 wide, right-aligned under ⋯.
- Items are 44 tall, `body` 400 ink, padding 0 16.
- Groups are split by a 1 px `line`.
- Exact copy:
  1. "Fill from the chat (AI Fill)" · "Open the chat · WhatsApp, 22 Nov" · "Open in POS"
  2. "Print the kitchen sheet" · "Download PDF" · "Day-of view"
  3. "Rename" · "Change park · OTO Central Floresta" · "Archive…"

**The leave question.**
- A dialog 456 wide over `scrim-2`, radius 16, padding 32.
- Title in `heading`: "Leave with unsaved changes?"
- Body in `body` `ink-2`: "Your changes are kept on this device until you save them or
  close without saving."
- Buttons, right-aligned: "Stay" (quiet), "Close without saving" (quiet), then
  **"Save and close"** (primary).

### 2.8 The navigation element

**Used as:** Direction A's table of contents, Direction B's stepper (its own variant in 3.B),
and Direction C's section list.

- `<nav aria-label="Parts of the BEO">`, padding 32 16.
- No background or border of its own. In Direction C a 1 px `line` separates it from the pane.
- **Item:** a `<button>` 48 tall, radius 8, padding 0 12, gap 12, full width. From left to
  right:
  - the 8 px section dot;
  - the label in `body` 400 ink;
  - a flexible space;
  - the marker (2.9).
- **The current item:**
  - background `subtle`, label 600, `aria-current="true"`;
  - in A it is the section in view; in C it is the chosen section; B's current step is in 3.B.
- **The order:** Event, Food & Drinks, Programme, Notes. Then a 1 px `line` with 16 above and
  below. Then Money and Family links.
  - Money has the 8 px dot in `ink-2`: it is not one of the four colours.
  - Family links has no dot.
- Labels are exactly: "Event", "Food & Drinks", "Programme", "Notes", "Money",
  "Family links".

### 2.9 The markers: done, needs attention, editing, changed

There is one marker per item, on the item's right. Nothing else on the screen repeats it.

| State | Looks like | Copy | Accessible name |
|---|---|---|---|
| **Done** | `check` 16, stroke 2, `ink-2` | none | "Complete" |
| **Needs attention** | An 8 px `accent` dot, then `small` 600 `accent-text` | "1 open" or "2 to check" (AI) | "1 open item" |
| **Editing** (A, while the section is open) | `small` 400 `muted` | "Editing" | |
| **Changed, not saved** | `small` 400 `muted` | "Changed" | |
| **Read-only part** (Money, Family links) | none | | |

**What counts as "needs attention"** (from `UX_BRIEF.md` 4.3 and 6.1). These are marks; they
never block Save:
- a required value missing: date, start, birthday child, age, room, guests, booking name or
  party host;
- AI values not yet checked;
- a family menu choice not made;
- no allergy recorded ("Allergy not asked yet");
- portions that do not match the kids.

**In the invented party everything required is done.** To show the marker, the boards use the
party's one empty printed field, **"Who sets up: Not set"**. It makes Food & Drinks read
"1 open". Whether an empty printed field should count is a question for the sales team
(section 4). It is drawn as the proposal.

**At the field itself:**
- the attention dot (8 px `accent`) sits after the field's label;
- an empty value reads "Not set" in `muted`.

### 2.10 A read-only section

- **No card, no tint, no shadow.**
- **Heading row** (48 tall): the 8 px dot, 8 gap, the title in `heading` ink, a flexible
  space, then the way in. In A that is the text button "Edit"; in B "Change"; in C the outline
  button "Edit".
- **Rows:** `display:grid; grid-template-columns: 176px minmax(0,1fr) 96px; column-gap:16px`.
  - The label in `small` 600 `ink-2`, with `padding-top:3px` so it sits on the value's first
    line.
  - The value in `body` 400 ink.
  - The right column holds a count or money only: `body` 600 ink, tabular, right-aligned.
  - Rows are 40 tall, with no line between them.
- **Dish rows:** `grid-template-columns: minmax(0,1fr) 96px`, 32 tall. The name in `body`
  400; the count as **"× 2"** in `body` 600, tabular, right-aligned.
- **Group title** (inside a section, such as "Kids' set menu"): `body` 600 ink, then in the
  same line `body` 400 `muted` ", served 14:45". 40 tall.
- **An empty value** reads "Not set" or "None" in `muted`. It never reads "All clear".
- **Between sections:** a 1 px `line` rule with 24 above and 24 below.

### 2.11 A section being edited, and a changed section

**Being edited:**
- The section stays where it is.
- Its rows turn into labelled fields:
  - the label above in `small` 600 `ink-2`;
  - 8 gap;
  - the field.
- The heading row's way in becomes the way out:
  - in A: "Done", an `accent-text` text button, with the section's ⋯ before it;
  - in C: the dialog's Cancel and Save.
- Nothing else on the page changes colour.
- In A, only one section is open at a time. Opening another keeps the first one's draft.

**Changed, not saved:**
- There is no mark on the field.
- The navigation marker reads "Changed".
- The status line ends with "Unsaved changes" after the `accent` dot.
- The draft is kept on the device (D2).

### 2.12 Controls

- **Input:**
  - 44 tall, white, 1 px `control`, radius 8, padding 0 12;
  - the value in `body` 400 ink;
  - placeholder in `muted`;
  - focus: a 2 px `accent` ring.
- **Time input:** 88 × 44, centred, tabular, value "14:45".
- **Note box (textarea):** 2 lines, 80 tall, padding 12 16. The hint below it in `small`
  `muted` says who reads it.
- **Count box:**
  - 72 × 44, the digits right-aligned and tabular.
  - The row in focus also shows "−" and "+" icon buttons, 44 × 44 and quiet, left of the box.
  - `aria-label` "Margherita count", "One fewer Margherita", "One more Margherita".
- **Segmented control:**
  - The track is `subtle`, radius 8, padding 4, 44 tall.
  - Each option is 36 tall.
  - Selected: white, 1 px `control`, `body` 600 ink.
  - Not selected: `body` 400 `ink-2`.
  - No accent colour.
- **Picker:** looks like an input, with `chevron-down` 16 at the right.
- **Text button:** 44 tall, padding 0 8, no border, `body` 600 `accent-text`, `subtle` on
  hover, never underlined. Examples: "Edit", "Change", "Done", "+ Add a dish". Inside a
  sentence, a link is underlined and keeps its sentence's size.
- **Quiet button:** the same, in ink: "Print", "Back", "Cancel", and Save in Direction B.
- **Outline button:** 44 tall, padding 0 16, 1 px `control`, radius 8, white, `body` 600 ink.
  Only Direction C's "Edit".
- **Primary button:** as in 2.7. **One visible at a time.** Coral means "this moves the BEO
  forward".
- **A row's details (one tap deeper):**
  - The dish name is a full-height button, with `chevron-down` 16 `muted` before the count
    column and `aria-expanded`.
  - It opens an area under the row: `subtle`, radius 8, padding 16, gap 16.
  - Fields: "Serve at" (time, placeholder the menu's time), "Note for the kitchen" ("Note for
    the bar" on drinks), and the segmented "In the set · Extra".
  - "Price ฿" appears only for a dish that is not on the POS menu, with the hint "Not on the
    POS menu: this price goes on the POS bill".
- **Inline questions** use one sentence and a pair of text buttons, never a second filled
  button. For example: "The start moved from 14:00 to 15:00. Move the whole plan by +60 min?"
  · "Move all" · "Only the start".

### 2.13 The allergy line (the only red)

**Read:**
- full width of its column, at least 48 tall, `allergy-fill`, radius 8, padding 12 16;
- the `octagon-alert` icon 16 in `allergy`, 8 gap, then `body` 600 `allergy-text`:
  **"Allergy · One child is allergic to peanuts. No nuts at the kids' table."**
- `role="note"`.

**Edit:**
- the label is `octagon-alert` and "Allergy" in `small` 600 `allergy-text`;
- the note box has an `allergy-fill` background, a 1 px `allergy` border and `body` 600
  `allergy-text`;
- the hint reads "Shown in the header and printed at the top of the kitchen block".

**Nothing recorded:**
- the same shape in `subtle`, with the icon in `ink-2` and `body` 600 ink: "No allergy
  recorded. Ask the family.";
- Food & Drinks gets the attention marker "Allergy not asked yet";
- it never shows green and never reads "all clear".

**Where it appears.** On any one screen the allergy appears once in full (this line) and, at
most, once compact: in A's status line, B's right summary or C's summary bar.

### 2.14 Copy rules

- Sentence case everywhere.
- Short, plain English.
- " · " joins parts of a line.
- An en dash for time ranges: "14:00–17:00".
- Money is written "฿3,000", as the POS shows it.
- Counts are written "× 2" in read mode and "2" inside a count box.
- One verb per button.
- Never "Click here".

### 2.15 The invented party (the only data)

Taken from `DESIGN_SPEC.md` 6 and `Main.dc.html` `defaults()`.

**The party:**
- **Event:** ZZ TEST Mila turns 6.
- **Type and status:** birthday party, confirmed, booked from WhatsApp on 22 Nov.
- **When:** Sat 12 Dec 2026, 14:00–17:00 (3 h).
- **Where:** Party Room A, OTO Central Floresta.
- **Guests:** 12 kids and 10 adults, so 6 adults beyond the package (the POS prices them).
- **Package:** ZZ TEST Gold Birthday, 12 kids + 4 adults included. No add-ons.
- **Hosts:** party host ZZ TEST Host A, second host ZZ TEST Host B.
- **Family contact:** ZZ TEST Family, +66 00 000 0000 (a fake number).
- **On arrival at the POS:** +2 kids, +3 adults expected; socks: guests pay at reception.
  Printed, not sent to the POS.

**Money (from the POS):**
- Deposit ฿3,000, paid 23 Nov by payment link.
- Still to pay ฿9,850, the POS figure at 15:42.
- Show on the POS bill: ZZ TEST Bubble Show, ฿1,500.

**Food & Drinks:**
- **Allergy:** "One child is allergic to peanuts. No nuts at the kids' table."
- **Kitchen notes:** "Cut the grapes in half. No chilli in the kids' food."
- **Kitchen slips** print at 11:00, from the package.
- **Kids' set menu**, served 14:45, set menu from the package, the family's choices are in:
  - Margherita × 2 and Hawaiian × 1 (Pizza);
  - Chicken Fried Rice × 3, Fish Fingers × 2 and Chicken Schnitzel × 2 (Mains);
  - Mini Pancakes × 2 (Sweets);
  - always included: French Fries × 3, Fruit Skewers × 2, Vegetable Sticks × 2;
  - 12 portions for 12 kids.
- **Adults' food:** own menu, served 15:30. Pad Thai × 4, Spring Rolls × 2, Fruit Platter × 1,
  each "Extra · POS price". That makes 3 dishes and 7 portions, priced at the POS.
- **Bar**, served 14:30: Lemonade × 6 and Orange Juice × 4, both in the package. 10 drinks.
- **Setup & table**, ready by 13:30:
  - who sets up: Not set;
  - decoration: 20 blue and silver balloons;
  - tasks: Balloon arch, Table cloths;
  - setup notes: none.
- **Cake:** own cake at 16:00, note "Candles".

**Programme** (9 moments, in time order):

| Time | Moment | Note |
|---|---|---|
| 13:30 | Setup ready | |
| 14:00 | Guests arrive · photo zone, free play | Who: ZZ TEST Host A |
| 14:30 | Drinks | |
| 14:45 | Kids' menu served | |
| 15:00 | Magician | Outside company · not on the POS bill |
| 15:30 | Adults' menu served | |
| 15:45 | ZZ TEST Bubble Show | On the POS bill ฿1,500 |
| 16:00 | Cake moment · own cake, candles | |
| 17:00 | Party ends | |

**Notes:**
- Notes for the team: "The family asks for a photo with the magician."
- Reminders (not billed): None.
- Final message to the family: Not written yet (not printed).

**Family links:**
- menu choices in;
- message language English;
- RSVP: no replies yet;
- links: Copy the WhatsApp message, Send the menu link, Parent portal link, RSVP link.

**State:** saved at 15:42, AI checked.

---

## 3. Three directions

**What all three share:**
- the frame (2.6) and the header (2.7);
- the tokens, the markers and the controls (2.1 to 2.14).

Each direction is a known pattern and is fully specified for two boards at 1440 × 1000:
- **overview**;
- **editing Food & Drinks**.

**Budget:** at most 7 groups compete on any board. The count is given per board.

**Suggested file names and places.** The lead's own names win.
- File names: `MinA-Overview.dc.html`, `MinA-Food.dc.html`, `MinB-Overview.dc.html`,
  `MinB-Food.dc.html`, `MinC-Overview.dc.html`, `MinC-Food.dc.html`.
- Canvas rows below the print row, one row per direction:

| Row | Title note at y | Boards at y | Boards at x |
|---|---|---|---|
| A | 4109 | 4332 | 0 and 1520 |
| B | 5452 | 5675 | 0 and 1520 |
| C | 6795 | 7018 | 0 and 1520 |

- Boards may be static. If interactive, keep it to navigation clicks and Edit or Done.

### 3.A "Document": one calm column, like the printed order sheet

**The pattern:**
- a long-form document with a sticky table of contents, like a documentation page or a
  banquet event order on paper;
- read top to bottom;
- each section edits in place.

**Why:**
- It looks like the Staff BEO the team already prints.
- A party reads in one scroll.
- There is nothing to open in order to read.

**Geometry (inside the modal):**

| Part | Position and size |
|---|---|
| Header | 0 to 96 |
| Table of contents | x 0 to 264, padding 32 16, sticky. Items from y 128 |
| Document column | x 328, width **760**: 64 after the table of contents, leaving 320 of white space on the right. Padding-top 40, so the first section starts at y 136. It scrolls |

#### Board A1: overview (read, saved)

**Table of contents** (y from 128, 48 per item, 4 apart):

| Item | Marker |
|---|---|
| Event | ✓ |
| Food & Drinks | ● 1 open |
| Programme | ✓ |
| Notes | ✓ |
| (rule) | |
| Money | none |
| Family links | none |

"Event" is current (`subtle`, 600), because it is in view.

**Document (y in the modal):**

- **136 to 184, Event heading:** the pink dot, "Event", and at the right the text button
  "Edit".
- **184 to 464, seven rows:**

  | Label | Value |
  |---|---|
  | Birthday child | ZZ TEST Mila, turns 6 |
  | When | Sat 12 Dec 2026, 14:00–17:00 (3 h) |
  | Where | Party Room A, OTO Central Floresta |
  | Guests | 12 kids, 10 adults · 6 adults beyond the package |
  | Package | ZZ TEST Gold Birthday · 12 kids + 4 adults included |
  | Party host | ZZ TEST Host A |
  | Second host | ZZ TEST Host B |

- **464 to 508:** the text button **"Show 3 more (family contact, on arrival, add-ons)"**.
- **Rule** at 532.
- **557 to 605, Food & Drinks heading:** the blue dot, "Food & Drinks", "Edit".
- **613 to 661:** the allergy line (2.13).
- **677 to 717, row:** "Kitchen notes" with "Cut the grapes in half. No chilli in the kids'
  food."
- **741 to 781, group title:** **"Kids' set menu"** + ", served 14:45".
- **781 onwards, dish rows of 32 px**, cut by the board's edge after Mini Pancakes:
  "Margherita × 2", "Hawaiian × 1", "Chicken Fried Rice × 3", "Fish Fingers × 2",
  "Chicken Schnitzel × 2", "Mini Pancakes × 2".

**Further down the document** (reached by scrolling or from the table of contents; draw it
only if the board shows it):

- **Food & Drinks, continued:**
  - "Always included" as a `small` 600 `muted` label, then French Fries × 3, Fruit Skewers
    × 2, Vegetable Sticks × 2.
  - Right-aligned `small` `muted`: "12 portions for 12 kids".
  - **"Adults' food"** + ", own menu, served 15:30": Pad Thai × 4, Spring Rolls × 2, Fruit
    Platter × 1. Then "3 dishes · 7 portions · priced at the POS".
  - **"Bar"** + ", served 14:30": Lemonade × 6, Orange Juice × 4. Then "10 drinks".
  - **"Setup & table"** + ", ready by 13:30". Rows:
    - "Who sets up | Not set" with the attention dot after the label;
    - "Decoration | 20 blue and silver balloons";
    - "Tasks | Balloon arch, Table cloths";
    - "Setup notes | None".
  - **"Cake"** + ", 16:00": "Own cake · candles".
  - Row "Kitchen slips | Print at 11:00 · from the package".
- **Programme:**
  - Rows in a 64 / 1fr / 224 grid: the time (`body` 600, tabular), the moment, and the kind
    right-aligned in `small` `muted`.
  - The nine rows of 2.15. The kinds read "Outside company" and "On the POS bill ฿1,500".
- **Notes:** three rows:
  - "Notes for the team | The family asks for a photo with the magician.";
  - "Reminders (not billed) | None";
  - "Final message to the family | Not written yet".
- **Money**, with "from the POS" in `small` `muted` after the title, and no Edit:
  - "Deposit | paid 23 Nov by payment link | ฿3,000";
  - "Still to pay | POS figure at 15:42 · Refresh | ฿9,850";
  - "Show on the POS bill | ZZ TEST Bubble Show | ฿1,500".
  - Then the text button "See the POS breakdown".
  - Managers only: "Ask for another payment by link". Then in `muted`: "Cash deposit? Take it
    at the POS as a party payment."
- **Family links:**
  - "Menu choices | In", "Message language | English", "RSVP | No replies yet";
  - then a wrapped row of text buttons: "Copy the WhatsApp message", "Send the menu link",
    "Parent portal link", "RSVP link".

**What competes on A1 (6 groups):**
1. the name and date;
2. the status line;
3. the header actions (Print, ⋯, ×);
4. the table of contents;
5. Event;
6. Food & Drinks.

#### Board A2: editing Food & Drinks

**The state:**
- The reader pressed Edit on Food & Drinks. The document scrolled so its heading sits at the
  top.
- Nothing has been changed yet.
- The status line ends "Editing Food & Drinks".
- **Save** shows in the header.

**Table of contents:**
- Event ✓.
- **Food & Drinks** (current) with "Editing". Under it, six sub-items, 44 tall, indented 32,
  `body` 400 `ink-2`, no dot:

  | Sub-item | State |
  |---|---|
  | Allergy and kitchen notes | in view: 600 ink |
  | Kids' set menu | |
  | Adults' food | |
  | Bar | |
  | Setup & table | ● 1 open |
  | Cake | |

- Then Programme ✓, Notes ✓, the rule, Money, Family links.

**Document (y in the modal):**

- **136 to 184, heading:** the blue dot, "Food & Drinks". At the right: ⋯ (44 × 44,
  `aria-label="Food and Drinks options"`), then the text button "Done".
- **200 to 332, Allergy:**
  - the label "Allergy";
  - a note box (2.13 Edit) holding "One child is allergic to peanuts. No nuts at the kids'
    table.";
  - the hint "Shown in the header and printed at the top of the kitchen block".
- **356 to 488, Kitchen notes:**
  - a note box holding "Cut the grapes in half. No chilli in the kids' food.";
  - the hint "Printed for the kitchen".
- **520 to 564, group row:**
  - **"Kids' set menu"** (`body` 600);
  - at the right, "Served" (`small` 600 `ink-2`) and a time input "14:45".
- **572 to 590, sub-line** (`small` `muted`): "Set menu from the package · Family's choices
  in · 12 portions for 12 kids".
- **606 onwards, edit rows of 56 px.** Each row is the name (`body` 400) with a sub-line
  (`small` `muted`), the `chevron-down`, then the count box:

  | Dish | Sub-line | Count |
  |---|---|---|
  | Margherita | In the set · Pizza | 2 |
  | Hawaiian | In the set · Pizza | 1 |
  | Chicken Fried Rice | In the set · Mains | 3 |
  | Fish Fingers | In the set · Mains | 2 |
  | Chicken Schnitzel | In the set · Mains | 2 |
  | Mini Pancakes | In the set · Sweets | 2 |

  The board's edge cuts after Mini Pancakes.

**Below, in the same column** (reached by scrolling or by a sub-item):
- **Always included:** French Fries "× 3", Fruit Skewers "× 2", Vegetable Sticks "× 2". These
  are fixed counts from the package, shown as text with no box, plus "Included" in `muted`.
- Text button **"+ Add a dish"**. It turns into a search input, placeholder "Type a dish from
  the POS menu". The results end with "Not on the menu? Add it with its price".
- **Adults' food:**
  - the group row with "Served" and 15:30;
  - the segmented control **"Own menu · Same as kids · No adults' food"**, with Own menu
    selected;
  - three rows: Pad Thai 4, Spring Rolls 2, Fruit Platter 1, each with the sub-line "Extra ·
    POS price";
  - the `muted` line "3 dishes · 7 portions · priced at the POS";
  - "+ Add a dish".
- **Bar:**
  - the group row with "Served" and 14:30;
  - Lemonade 6 and Orange Juice 4, each "In the package";
  - "10 drinks";
  - "+ Add a drink".
- **Setup & table:**
  - the group row with "Ready by" and 13:30;
  - "Who sets up" (with the attention dot): a picker showing "Not set";
  - "Decoration": an input "20 blue and silver balloons";
  - "Tasks": two rows, "Balloon arch" and "Table cloths", each with a quiet `x` icon button
    (`aria-label="Remove Balloon arch"`), then "+ Add a task";
  - "Setup notes": a note box, placeholder "Anything the setup team should know", hint
    "Printed for setup".
- **Cake:**
  - the group row with "At" and 16:00;
  - the segmented control "No cake · Our cake · Own cake", with Own cake selected;
  - "Cake note": an input "Candles".

**The Food & Drinks ⋯ menu** (one tap deeper): "No food for this party" (a switch row), "Set
menu: from the package", "Reset the family's choices", "Kitchen slips print at 11:00".

**What competes on A2 (6 groups):**
1. the header with Save;
2. the table of contents with its sub-items;
3. the section heading (⋯, Done);
4. Allergy;
5. Kitchen notes;
6. Kids' set menu.

**Visible controls:** about 33, against 98 on today's Food & Drinks board.

#### A: one tap deeper

- Event's "Show 3 more":
  - "Family contact | ZZ TEST Family, +66 00 000 0000 · Open chat";
  - "On arrival at the POS | +2 kids, +3 adults expected · socks: guests pay at reception",
    with the hint "Printed, not sent to the POS";
  - "Add-ons and extras | None in this package · + Add an extra with its price".
- A dish's time, note, In the set or Extra, and price: tap the dish name.
- The ⋯ menu of Food & Drinks.
- A programme row's Who, its note, where its time comes from, and Hide or Remove: tap the row,
  in Programme's Edit.
- The POS breakdown and Refresh.
- Everything in the header's More menu.

#### A: the one primary action in each state

| State | Primary (filled) | Everything else (quiet) |
|---|---|---|
| Read, saved (A1) | **none**. The status line says "Saved 15:42" | Print, ⋯, ×, and each section's "Edit" |
| A section open (A2) | **Save** (header) | "Done" and ⋯ (section), Print, ⋯, × |
| Section closed, changes not saved | **Save** (header) | Each section's "Edit" |
| Leaving with changes | **Save and close** (the question) | "Close without saving", "Stay" |

**A's trade-off:**
- It is the calmest and closest to the print.
- Food & Drinks is about 2,100 px tall when open, so its parts are reached by scrolling or by
  the six sub-items.

### 3.B "Steps": a guided form with a vertical stepper

**The pattern:**
- a checkout or onboarding wizard with a vertical stepper;
- a final "check your answers" page, the GOV.UK pattern, with a Change link per part;
- one thing per screen, with large fields.

**How a party opens:**
- **A new BEO** opens on Event.
- **An existing BEO**, like this one, opens on **Review**, which is its overview.

**Why:**
- New staff can't get lost.
- Building a BEO from the chat (J3) becomes a straight path.
- Review is a clean one-page check.

**Geometry (inside the modal):**

| Part | Position and size |
|---|---|
| Header | 0 to 96. No Print. **Save is a quiet text button** ("Save"), then ⋯, × |
| Stepper | x 0 to 280, padding 32 24 |
| Right summary | x 1120 to 1408 (288), a 1 px `line` on its left, padding 32 24 |
| Centre | x 280 to 1120. Content **640 wide**, centred (x 380 to 1020), padding-top 40, scrolls |
| Footer | y 888 to 968 (80), x 280 to 1120, a 1 px `line` on top. "Back" (quiet) at x 380, the primary right-aligned to x 1020 |

**The stepper:**
- **Top:** "3 of 4 parts complete" (`small` 600 `ink-2`). Under it, a 4 px bar 232 wide: track
  `line`, fill `ink` at 75 %, radius 2.
- **Steps** from y 182. Each is a button 64 tall with 8 between. Each step has:
  - the 8 px section dot (Review: an `ink` dot);
  - the label (`body`);
  - one sub-line under it (`small` `muted`): her drawing's one line per part;
  - the marker at the right.
- A 1 px `line` joins the dots vertically.
- **The current step** is `subtle` and its label is 600.
- **Inside the current step,** the sub-steps show indented 32. Each is 44 tall, `body` 400
  `ink-2`, with its own marker.

**The right summary** (on every step, y from 128). Each block has a `small` 600 `muted` label,
then `body` ink values, with 24 between blocks:
- **"When":** "Sat 12 Dec 2026". Then in `small` `muted`: "14:00–17:00 · Party Room A".
- **"Guests":** "12 kids · 10 adults". Then in `small` `muted`: "6 adults beyond the package".
- **"Allergy":**
  - the allergy line, compact form: `allergy-fill`, radius 8, padding 12;
  - the `octagon-alert` icon, then "Peanuts: one child" in `body` 600 `allergy-text`;
  - then in `small` `allergy-text`: "No nuts at the kids' table".
- **"Money · from the POS":**
  - "Deposit ฿3,000 paid 23 Nov";
  - "฿9,850 to pay" (`body` 600, tabular);
  - in `small` `muted`: "POS figure at 15:42";
  - then the text button "See the POS breakdown".

#### Board B1: overview, which is the Review step (saved)

**Stepper:**

| Step | Sub-line | Marker |
|---|---|---|
| Event | Sat 12 Dec · 12 kids + 10 adults | ✓ |
| Food & Drinks | Who sets up is not set | ● 1 open |
| Programme | 9 moments, 13:30 to 17:00 | ✓ |
| Notes | 1 note for the team | ✓ |
| **Review** (current) | Check, then print | none |

**Centre (y in the modal):**

- **136 to 162:** "Review" (`heading`).
- **170 to 188** (`small` `muted`): "Everything for this party on one page. Change any part
  with its Change link."
- **220 to 264, group heading:** the pink dot, **"Event"** (`heading`), and at the right the
  text button "Change".
- **264 to 624, nine rows** (176 label column):

  | Label | Value |
  |---|---|
  | Birthday child | ZZ TEST Mila, turns 6 |
  | When | Sat 12 Dec 2026, 14:00–17:00 (3 h) |
  | Where | Party Room A, OTO Central Floresta |
  | Guests | 12 kids, 10 adults · 6 adults beyond the package |
  | Package | ZZ TEST Gold Birthday · 12 kids + 4 adults included |
  | Party host | ZZ TEST Host A |
  | Second host | ZZ TEST Host B |
  | Family contact | ZZ TEST Family, +66 00 000 0000 |
  | On arrival | +2 kids, +3 adults expected · socks: guests pay at reception |

- **656 to 700:** the blue dot, **"Food & Drinks"**, "Change".
- **708 to 756:** the allergy line, in full.
- **772 onwards, rows** with the count column. The footer cuts the list at y 888:

  | Label | Value | Count column |
  |---|---|---|
  | Kitchen notes | Cut the grapes in half. No chilli in the kids' food. | |
  | Kids' set menu | 14:45 · 6 dishes + 3 always included | 12 portions |
  | Adults' food | 15:30 · own menu: Pad Thai, Spring Rolls, Fruit Platter | 7 portions |
  | Bar | 14:30 · Lemonade, Orange Juice | 10 drinks |
  | Setup & table | 13:30 · Balloon arch, Table cloths, 20 blue and silver balloons · Who sets up: Not set ● | |
  | Cake | 16:00 · Own cake, candles | |

  In this table the count column is 120 wide.
- **Below:**
  - **Programme:** "Moments | 9, from 13:30 to 17:00". Then "Shows | Magician 15:00, outside
    company · ZZ TEST Bubble Show 15:45, on the POS bill ฿1,500".
  - **Notes:** the three rows of 2.15.
  - **Family links:** "Menu choices in · English · RSVP: no replies yet", with "Change".

**Footer:** "Back" (quiet), then **"Print the Staff BEO"** (primary).

**What competes on B1 (5 groups):** the header, the stepper, the Review list, the right summary
and the footer.

#### Board B2: editing Food & Drinks, sub-step "Kids' set menu"

**Stepper:**
- Event ✓.
- **Food & Drinks** with "1 open". Under it the sub-steps:
  - "Allergy and kitchen notes" ✓;
  - **"Kids' set menu"** (current, `subtle`, 600);
  - "Adults' food" ✓;
  - "Bar and cake" ✓;
  - "Setup & table" ● 1 open.
- Programme ✓, Notes ✓, Review.

**Centre (y in the modal):**

- **136 to 154** (`small` 600 `muted`): "Food & Drinks · part 2 of 5".
- **162 to 188:** **"Kids' set menu"** (`heading`).
- **196 to 214** (`small` `muted`): "Set menu from the package · Family's choices in".
- **238 to 286:** "Served" and a time input, **48 tall** (large fields), value "14:45". At the
  right, in `small` 600 `ink-2` with a `check` 16: "12 portions for 12 kids".
- **310 to 646, six rows of 56 px.** The controls are 48 tall, and the count box is 80 × 48:

  | Dish | Sub-line | Count |
  |---|---|---|
  | Margherita | In the set · Pizza | 2 |
  | Hawaiian | In the set · Pizza | 1 |
  | Chicken Fried Rice | In the set · Mains | 3 |
  | Fish Fingers | In the set · Mains | 2 |
  | Chicken Schnitzel | In the set · Mains | 2 |
  | Mini Pancakes | In the set · Sweets | 2 |

- **646 to 690:** "+ Add a dish".
- **714 to 732:** "Always included" (`small` 600 `muted`).
- **740 to 860:** French Fries × 3, Fruit Skewers × 2, Vegetable Sticks × 2 (40 rows),
  each with "Included" in `muted`.

**Footer:** "Back" (quiet), then **"Next: Adults' food"** (primary).

**The other Food & Drinks sub-steps** have the same build:
- **Allergy and kitchen notes:** the two note boxes.
- **Adults' food:** the segmented choice, Served 15:30, and the three rows.
- **Bar and cake:** Bar served 14:30 with two rows, then Cake at 16:00 with its segmented
  choice and note.
- **Setup & table:** Ready by 13:30, Who sets up, Decoration, Tasks, Setup notes.

**What competes on B2 (6 groups):**
1. the header;
2. the stepper;
3. the step heading and Served;
4. the dish list;
5. the right summary;
6. the footer.

#### B: one tap deeper

- A dish's time, note, In the set or Extra, and price: tap its name.
- "+ Add a dish", and "Not on the menu?".
- The Food & Drinks options in the header's ⋯: "No food for this party", "Set menu", "Reset
  the family's choices" and "Kitchen slips".
- The POS breakdown, from the right summary.
- In More: Print, AI Fill and the rest.

#### B: the one primary action in each state

| State | Primary (filled, in the footer) | Quiet |
|---|---|---|
| Any step or sub-step | **"Next: \<next part\>"** | "Back", and "Save" in the header (keeps everything so far) |
| A step reached from Review's "Change" | **"Back to Review"** | "Back" |
| Review with unsaved changes | **"Save"** | "Back" |
| Review, saved (B1) | **"Print the Staff BEO"** | "Back" |

**B's trade-off:**
- It is the clearest path for a new BEO.
- It is slower for the frequent small changes during the week (J2): tap a step, change the
  value, then Save. That is 3 taps, like A and C, but the screen is a long way from the rest
  of the party.

### 3.C "Record": a summary bar, a section list and a read pane

**The pattern:** a CRM record page. Key facts sit in a highlights bar, a master list of
sections on the left, the chosen section read-only on the right, and Edit opens a focused
dialog with only that section's fields and Save or Cancel.

**Why:**
- The five facts staff look up most (J1) are always visible.
- Moving between parts is one tap.
- Reading and editing are clearly separate.
- Food & Drinks reads on one screen with no scrolling.

**Geometry (inside the modal):**

| Part | Position and size |
|---|---|
| Header | 0 to 96. No Save: the dialogs save |
| Summary bar | y 96 to 184 (88), a 1 px `line` under it |
| Section list | x 0 to 264, padding 24 16, a 1 px `line` on its right |
| Read pane | x 264 to 1408, padding 32 48, content **1048 wide**, y 184 to 968, scrolls if needed |

**The summary bar.**
- Five equal cells. Each is a `<button>` that jumps to its section.
- Cells are 1 px `line` apart, with padding 16 24.
- Each cell has a label (`small` 600 `muted`), a value (`body` 600 ink, tabular) and a sub-line
  (`small` 400 `muted`).

| Label | Value | Sub-line | Jumps to |
|---|---|---|---|
| When | Sat 12 Dec, 14:00–17:00 | Party Room A · 3 h | Event |
| Guests | 12 kids · 10 adults | ZZ TEST Gold Birthday | Event |
| Allergy | Peanuts, one child | No nuts at the kids' table | Food & Drinks |
| Deposit | ฿3,000 paid | 23 Nov · payment link | Money |
| Still to pay | ฿9,850 | From the POS at 15:42 | Money |

**The Allergy cell:**
- It is the compact allergy mention: an inner `allergy-fill` area inset 8, radius 8.
- The `octagon-alert` icon sits beside the label.
- The label, value and sub-line are in `allergy-text`.

**Which section opens first.** The record opens on the first section with an open item, or
on Event when there is none.

#### Board C1: overview (Food & Drinks chosen, read-only, saved)

**Section list** (y from 208):

| Item | Marker |
|---|---|
| Event | ✓ |
| **Food & Drinks** (current) | ● 1 open |
| Programme | ✓ |
| Notes | ✓ |
| (rule) | |
| Money | none |
| Family links | none |

**Read pane (y in the modal):**

- **216 to 260, heading:** the blue dot and **"Food & Drinks"** (`heading`). At the right, the
  outline button **"Edit"** with a `pencil` 16 (`aria-label="Edit Food and Drinks"`).
- **264 to 282** (`small` `muted`): "Kitchen slips print at 11:00 · from the package".
- **306 to 354:** the allergy line, the full width of 1048.
- **378 onwards, two columns**, each 500 wide with 48 between them. The columns keep the same
  places in read and in edit.

**Left column:**

| y | Content |
|---|---|
| 378 to 418 | **"Kids' set menu"**, served 14:45 |
| 418 to 610 | Margherita × 2, Hawaiian × 1, Chicken Fried Rice × 3, Fish Fingers × 2, Chicken Schnitzel × 2, Mini Pancakes × 2 (32 rows) |
| 618 to 636 | "Always included" (`small` 600 `muted`) |
| 640 to 736 | French Fries × 3, Fruit Skewers × 2, Vegetable Sticks × 2 |
| 744 to 762 | Right-aligned `small` `muted`: "12 portions for 12 kids" |
| 786 to 826 | **"Kitchen notes"** |
| 826 to 874 | "Cut the grapes in half. No chilli in the kids' food." |

**Right column:**

| y | Content |
|---|---|
| 378 to 418 | **"Adults' food"**, own menu, served 15:30 |
| 418 to 514 | Pad Thai × 4, Spring Rolls × 2, Fruit Platter × 1 |
| 538 to 578 | **"Bar"**, served 14:30 |
| 578 to 642 | Lemonade × 6, Orange Juice × 4 |
| 666 to 706 | **"Setup & table"**, ready by 13:30 |
| 706 to 802 | Label rows (120 label column): "Who sets up" ● "Not set" · "Decoration" "20 blue and silver balloons" · "Tasks" "Balloon arch, Table cloths" |
| 826 to 866 | **"Cake"**, 16:00 |
| 866 to 898 | "Own cake · candles" |

**What competes on C1 (5 groups):**
1. the header;
2. the summary bar;
3. the section list;
4. the pane heading with Edit;
5. the pane content (the allergy line and two quiet columns).

All of Food & Drinks is readable without scrolling, which the sales team asked for (all menu
parts open at once).

#### Board C2: editing Food & Drinks (the dialog)

**The scrim.** C1 stays underneath, covered by `scrim-2` inside the modal (radius 16).

**The dialog:**
- x 160 to 1248 (1088 wide), y 32 to 936 (904 tall);
- white, radius 16, the modal shadow;
- `role="dialog" aria-modal="true" aria-label="Edit Food and Drinks"`.

**Dialog header** (72 tall, padding 0 32, a 1 px `line` under it):
- the blue dot and **"Edit Food & Drinks"** (`heading`);
- at the right, ⋯ (`aria-label="Food and Drinks options"`) and `x` (`aria-label="Cancel"`).

**Dialog body** (y 104 to 856, padding 32, scrolls). Two columns of 488 with 48 between them,
in the same places as the read pane.

**Left column:**

| y | Content |
|---|---|
| 136 to 276 | **Allergy** (2.13 Edit) |
| 300 to 440 | **Kitchen notes** (note box), hint "Printed for the kitchen" |
| 472 to 516 | **"Kids' set menu"**, with "Served" and a time input "14:45" |
| 524 to 542 | `small` `muted`: "Set menu from the package · Family's choices in · 12 portions for 12 kids" |
| 558 onwards | Edit rows of 56 px: name, sub-line, `chevron-down`, count box. Margherita 2, Hawaiian 1, Chicken Fried Rice 3, Fish Fingers 2, Chicken Schnitzel 2, Mini Pancakes 2 |

Below the fold come Always included and "+ Add a dish".

**Right column:**

| y | Content |
|---|---|
| 136 to 180 | **"Adults' food"**, with "Served" and 15:30 |
| 188 to 232 | The segmented control "Own menu · Same as kids · No adults' food" |
| 248 to 416 | Pad Thai 4, Spring Rolls 2, Fruit Platter 1 |
| 424 to 442 | "3 dishes · 7 portions · priced at the POS" |
| 446 to 490 | "+ Add a dish" |
| 522 to 566 | **"Bar"**, with "Served" and 14:30 |
| 574 to 686 | Lemonade 6, Orange Juice 4 |
| 694 to 712 | "10 drinks" |
| 716 to 760 | "+ Add a drink" |
| 792 to 836 | **"Setup & table"**, with "Ready by" and 13:30 |

Below the fold:
- Who sets up (picker "Not set", with the attention dot), Decoration, Tasks, Setup notes;
- **Cake** with "At" 16:00, the segmented choice and "Cake note".

**Dialog footer** (y 856 to 936, a 1 px `line` on top, padding 0 32):
- at the left, in `small` `muted`: "Saving updates the kitchen plan the POS uses.";
- at the right, "Cancel" (quiet), then **"Save"** (primary).

**What competes on C2 (4 groups):** the dialog header, the left column, the right column and
the footer. The record underneath is dimmed and does not count.

**Visible controls:** about 30.

#### C: one tap deeper

- A dish's details: tap its name, inside the dialog.
- The dialog's ⋯: "No food for this party", "Set menu: from the package", "Reset the family's
  choices", "Kitchen slips print at 11:00".
- Event's family contact, on arrival and add-ons: read in the Event pane, edited in its dialog.
- The Money pane: the breakdown, Refresh, and the managers' actions.
- The Family links pane: its four links.
- Everything in the header's More menu.

#### C: the one primary action in each state

| State | Primary (filled) | Quiet |
|---|---|---|
| Read (C1) | **none**. The pane's outline "Edit" is the way in | Print, ⋯, ×, the summary cells, the list |
| Edit dialog (C2) | **Save** (dialog footer) | "Cancel", ⋯, × |
| After Save | **none**. The status line reads "Saved 15:44" and the toast says "Saved. The POS uses this plan now." | |

**C's trade-offs:**
- Each dialog saves its own section, so D2 ("one Save and a draft on the device") becomes "one
  Save per section". A draft is still kept while a dialog is open.
- The Food & Drinks dialog is large and scrolls.

### 3.4 The three side by side

| | A Document | B Steps | C Record |
|---|---|---|---|
| Known pattern | A documentation page or printed order sheet with a sticky table of contents | A wizard with a vertical stepper, ending in "check your answers" | A CRM record: highlights bar, section list, detail pane, edit dialog |
| Navigation | Table of contents with dots and markers; sub-items while a section is open | Stepper with progress, sub-steps and markers | Section list with markers; the summary cells also jump |
| Where the allergy is | Status line, plus the line in Food & Drinks | Right summary, on every step | Summary bar, plus the line in the pane |
| Edits | Inline, one section at a time, one Save | One part per screen, Next, then Save on Review | A dialog per section, saved there |
| Best for | Reading the whole party and matching the print (J1, J4) | Building a new BEO from the chat (J3) | Many short checks and changes during the week (J1, J2) |
| Weakest at | A long Food & Drinks when open | Small changes to an existing party | Very large sections (Food & Drinks scrolls inside the dialog) |
| Controls visible on the Food board | About 33 | About 30 | About 30 |
| Groups competing | 6 / 6 | 5 / 6 | 5 / 4 |

**Recommendation, for the owner to accept or not:**
- **C "Record"** fits the daily work best: the five facts are always on top, any part is one
  tap away, and edits are explicit.
- **B's Review page** could later become C's way of building a new BEO.

---

## 4. Points for the owner (each drawn as the default shown)

1. **Choose a direction:** A Document, B Steps or C Record.
2. **One accent colour** means the AI teal is retired. AI values to check use a dashed grey
   border and an "AI" label (2.1). The green "paid" and the amber warnings also become words.
3. **Close is an × at the top right**, replacing "← Calendar". Esc and Back do the same.
4. **"Who sets up: Not set" shows as "1 open".** This is the drawn example. Should an empty
   field that prints count as open? The sales team decides. It never blocks Save.
5. **Direction C only:** saving per section replaces the one Save (D2).
6. **Moved one tap deeper:** AI Fill, Open in POS, Day-of view, Rename, Change park and
   Archive, all in More. Nothing is removed.
