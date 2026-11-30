# BEO redesign: the design spec every board follows

30 November 2026. Design lead's contract for the canvas `beo-canvas/project/`. Read this file,
`FORMAT_NOTES.md` (the artboard format, followed exactly) and `project/Main.dc.html` (the
reference build) before writing a board. Values here win over `UX_BRIEF.md` section 7 where they
differ (section 1.3 says why).

Nothing is built in the app. Only the invented party (section 6) appears on a board. Never a real
guest, child, staff name, phone or amount. Labels are short, plain English. The till is called
**the POS** everywhere.

---

## 1. The concept

### 1.1 In five lines
1. The BEO opens as a **full-screen modal** over the dimmed Events calendar (16 px in from the
   edges on a computer, edge to edge on a tablet), with **"← Calendar"** at the top left and one
   **Save** always in view.
2. A **sticky header** answers "where does this party stand?" before any scrolling: the party's
   name, date, time, room and park, then status chips for the deposit, what is still to pay (from
   the POS), the allergy, the AI check and the save state.
3. **Three zones** sit under it. On the left is an **overview** (her drawing's one line per part,
   with ticks), in the centre her **four colour-coded sections** in her order as summary cards
   that open in place, and on the right a **live timeline** built from the BEO's own times.
4. The look is **warm paper, white cards, ink text and one coral action**. Colour is spent only
   on meaning: four pale section tints, teal for AI and nothing else, solid red for the allergy
   and nothing else.
5. **Tablet first:** every control is 44 px, counts use steppers, choices are one tap, the AI
   review happens on the same screen, and the print repeats the same coloured blocks with
   dish × quantity only.

### 1.2 Why this layout (for the sticky notes and the owner)
- **A modal, not a side sheet.** The 672 px sheet used half the screen and lost typing on a stray
  click. The modal uses the whole window, keeps the calendar's place underneath, and closes
  through a question when something is unsaved.
- **Summary first, edit in place.** Each section is a calm card that reads like her drawing. A
  tap on **Edit** (or on the section in the overview) turns that card's values into inputs where
  they sit. Nothing has to be opened to be read.
- **One programme list.** The timeline rail is built from the BEO's times. People add moments,
  re-time them and hide them there. A duplicate is refused with a clear message, so the same
  moment cannot be in the plan twice.
- **Money belongs to the POS.** The header shows two money chips. One Money card explains them
  in plain words, and the page never adds up money itself.
- **Staff-friendly.** Labels are plain, there are no 10 px labels, every target is 44 px on a
  tablet, and the header and Save stay visible above the on-screen keyboard.

### 1.3 Two visual choices for the owner (new, not in `DECISIONS.md`)
- **V1. Action colour.** The boards use the **till's coral** (deepened to #C04F15 so white text
  passes) for the one main button. Staff then see one brand across the launcher, the POS and the
  BEO. The other option is the HR app's blue #1069C7.
- **V2. Type.** The boards use **Prompt** for titles and **Inter** for everything else, with Noto
  Sans Thai as the Thai fallback. These are the till's faces, and all three have Thai. The other
  option is Roboto, the HR app's face today.

`UX_BRIEF.md` section 7 proposed the blue and Roboto. `BRAND.md` (contrast-checked) proposed
the coral and Inter. The boards follow `BRAND.md`, and the owner decides V1 and V2.

---

## 2. Tokens

### 2.1 Colour (from `BRAND.md`, every ratio computed there)

| Token | Hex | Use |
|---|---|---|
| `page` | #F6F3EF | the modal's body behind the cards |
| `surface` | #FFFFFF | cards, header, overview, rail, inputs |
| `sunken` | #FAF8F5 | read-only values, chips, tiles inside cards |
| `line` | #E6E0D9 | dividers, card edges (decorative only) |
| `line-strong` | #8C8279 | borders of inputs, steppers and secondary buttons |
| `text` | #1D1D1B | values and titles |
| `text-2` | #4A433D | field labels, unselected segments |
| `muted` | #6B6259 | helper lines, sources, placeholders (passes 4.5 on every tint) |
| `scrim` | rgba(29,29,27,.48) | over the calendar behind the modal |
| `primary` | #C04F15 | the one main button per view (Save), the focus ring |
| `primary-hover` | #9E4011 | hover; coral **text** (links, the Print link) |
| `primary-pressed` | #84350E | pressed |
| `primary-tint` / `on-primary-tint` | #FFF0E8 / #84350E | selected segment, the "move the plan" question |
| success | #E8F6EE / #2E9A5C / #146C3E | "Deposit paid", ticks, "12 portions for 12 kids" |
| warning | #FFF0E0 / #D47410 / #8A3F00 | "Unsaved changes", "Not chosen yet", a refused duplicate |
| danger | #FEF3F2 / #B42318 / #B42318 | field errors, the outline Delete button |
| info | #EEF2F8 / #64799A / #34496A | "From the POS", "On arrival at the POS", the Money card |
| Event Info (pink) | #FCEEF5 / #C23E82 / #7A1D4E | tint / mid / dark |
| Food & Drinks (blue) | #EAF3FC / #2C78C2 / #0E3F6E | |
| Programme (purple) | #F2EEFB / #7A5CC8 / #43287E | |
| Notes (amber) | #FFF6D6 / #A87800 / #5C4300 | |
| AI | fill #E4F5F3, 1.5 px **dashed** #1A8A84, text #0B524E, tag #0F6B66 | AI only |
| Allergy | band #9B1B12 (white text), body #FFF1EF, text #7A1209, 2 px border #9B1B12 | allergy only |
| Calendar page (under the modal) | page #F4F5F7, cells #FFFFFF, grid lines #E2E5EA | the Events page as it is today, kept neutral |

**Rules**
- **Solid colour with white text** is used for three things only: the coral button, the teal "AI"
  tag and the red allergy band or chip. A section is never a solid fill.
- **Dashed borders mean AI** and nothing else, so search boxes, add boxes and annotations are
  never dashed.
- **Section colour** appears only in the card's header band, the icon tile, the overview tile and
  the edit ring. Card bodies are always white.
- Colour is never the only cue. Every status has an icon and words.

### 2.2 Type

Google Fonts link for every board (inside `<helmet>`):
`https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Prompt:wght@500;600&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap`

Stacks: body `Inter,'Noto Sans Thai',system-ui,sans-serif`; titles `Prompt,Inter,sans-serif`.

| Token | CSS `font:` | Use |
|---|---|---|
| title-xl | `600 24px/32px Prompt,Inter,sans-serif` | the party name in the header |
| title-l | `600 20px/28px Prompt,Inter,sans-serif` | section titles in the bands; dialog titles |
| title-m | `600 16px/24px Inter` | part titles: "Kids' set menu", "Bar"; the rail title uses `600 18px/26px Prompt` |
| figure | `600 20px/26px Inter` + tabular | "฿9,850", "12 kids" |
| body | `400 15px/22px Inter` | text, read values (values in summaries use 500) |
| input | `500 16px/24px Inter` | typed values (16 px stops an iPad zooming) |
| time | `600 15px/20px Inter` + tabular | "14:45" in chips and rows |
| label | `600 13px/18px Inter`, colour `text-2` | field labels, sentence case |
| meta | `400 13px/18px Inter`, colour `muted` | helper lines, sources |
| chip-m | `600 13px/18px Inter` | header status chips, 32 px tall |
| chip-s | `600 12px/16px Inter` | small chips, 24 to 28 px tall; the smallest text anywhere |

Tabular figures: `font-variant-numeric:tabular-nums` on every time, count and amount. No
all-caps in the app. The **print** may use capitals for block headings (13 px, 700, +0.06 em).

### 2.3 Space, radius, elevation, focus, motion
- **Spacing:** a 4 px grid, using 4 · 8 · 12 · 16 · 20 · 24 · 32. Workspace padding is 16 24 32,
  with 12 between cards. A card body has 14 20 16 padding, with 16 between field rows and 12 to 16
  between fields in a row.
- **Radius:** modal 20 (0 when full-bleed on a tablet or phone), cards 16, panels inside cards 14,
  buttons 12, inputs and steppers 10, small buttons 10, time chips 8, chips 999.
- **Elevation:**
  - cards `0 1px 2px rgba(29,29,27,.06)` with a 1 px `line`;
  - the sticky header `0 4px 12px -6px rgba(29,29,27,.14)`;
  - the modal `0 24px 64px -16px rgba(29,29,27,.35)`;
  - popovers, toasts and dialogs `0 12px 32px -8px rgba(29,29,27,.28)`.
  - A card being edited gets a 2 px ring in its section's mid: `0 0 0 2px <mid>, 0 8px 24px -12px rgba(29,29,27,.25)`.
- **Focus:** `:focus-visible{outline:2px solid #C04F15;outline-offset:2px}`. Inputs use offset 0.
- **Touch:** 44 px for every control on the tablet and phone boards. On the 1440 boards, header
  buttons and inputs stay 44, and in-card controls may be 36 to 40 (mouse).
- **Motion (for the build, not drawn):** 150 to 200 ms. The modal slides up and fades in, a moved
  timeline row flashes for 600 ms, and reduced motion uses fades only.

---

## 3. Page basics (copy into every board's `<helmet>`)

```html
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Prompt:wght@500;600&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap">
<style>
body{margin:0}
a{color:#9E4011}a:hover{color:#84350E}
button,input,textarea{font-family:inherit}
button{cursor:pointer}
:focus-visible{outline:2px solid #C04F15;outline-offset:2px}
input:focus-visible,textarea:focus-visible{outline:2px solid #C04F15;outline-offset:0}
input::placeholder,textarea::placeholder{color:#6B6259;opacity:1}
.b-p:hover{background:#9E4011 !important}
.b-p:active{background:#84350E !important}
.b-s:hover{background:#FAF8F5 !important}
.b-g:hover{background:#F6F3EF !important}
.idx:hover{box-shadow:inset 0 0 0 1px #E6E0D9}
</style>
```
Inline styles beat class rules, which is why the hover rules carry `!important`. Put `class="b-p"`
on primary buttons, `b-s` on secondary ones and `b-g` on ghost and icon buttons.

**Markup traps**
- No `<table>`, `<ul>` or `<ol>` around an `<sc-for>`, because the HTML parser moves unknown
  elements out of tables. Use `<div role="list">` and `<div role="listitem">`, with CSS grid for
  columns. This applies to the prints too.
- Attribute bindings are whole values only: `aria-label="{{ d.incLabel }}"`, never
  `aria-label="More {{ d.name }}"`.
- There is no `!` in bindings, so compute both flags: `view` and `edit`, `clean` and `dirty`.

---

## 4. Icons (lucide 0.453, inline stroke SVG)

Wrapper (decorative):
`<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">…</svg>`
Size 20 in bands and headers, 16 to 18 inline, 14 in meta lines. Colour comes from `color:` on
the parent. A meaningful icon gets `role="img" aria-label="…"` in place of `aria-hidden`.

| Name | Inner markup |
|---|---|
| calendar-heart (Event Info) | `<path d="M3 10h18V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h7"/><path d="M8 2v4"/><path d="M16 2v4"/><path d="M21.29 14.7a2.43 2.43 0 0 0-2.65-.52c-.3.12-.57.3-.8.53l-.34.34-.35-.34a2.43 2.43 0 0 0-2.65-.53c-.3.12-.56.3-.79.53-.95.94-1 2.53.2 3.74L17.5 22l3.6-3.55c1.2-1.21 1.14-2.8.19-3.74Z"/>` |
| utensils-crossed (Food & Drinks) | `<path d="m16 2-2.3 2.3a3 3 0 0 0 0 4.2l1.8 1.8a3 3 0 0 0 4.2 0L22 8"/><path d="M15 15 3.3 3.3a4.2 4.2 0 0 0 0 6l7.3 7.3c.7.7 2 .7 2.8 0L15 15Zm0 0 7 7"/><path d="m2.1 21.8 6.4-6.3"/><path d="m19 5-7 7"/>` |
| party-popper (Programme, timeline) | `<path d="M5.8 11.3 2 22l10.7-3.79"/><path d="M4 3h.01"/><path d="M22 8h.01"/><path d="M15 2h.01"/><path d="M22 20h.01"/><path d="m22 2-2.24.75a2.9 2.9 0 0 0-1.96 3.12c.1.86-.57 1.63-1.45 1.63h-.38c-.86 0-1.6.6-1.76 1.44L14 10"/><path d="m22 13-.82-.33c-.86-.34-1.82.2-1.98 1.11c-.11.7-.72 1.22-1.43 1.22H17"/><path d="m11 2 .33.82c.34.86-.2 1.82-1.11 1.98C9.52 4.9 9 5.52 9 6.23V7"/><path d="M11 13c1.93 1.93 2.83 4.17 2 5-.83.83-3.07-.07-5-2-1.93-1.93-2.83-4.17-2-5 .83-.83 3.07.07 5 2Z"/>` |
| sticky-note (Notes) | `<path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/>` |
| sparkles (**AI only**) | `<path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/><path d="M4 17v2"/><path d="M5 18H3"/>` |
| octagon-alert (allergy) | `<path d="M12 16h.01"/><path d="M12 8v4"/><path d="M15.312 2a2 2 0 0 1 1.414.586l4.688 4.688A2 2 0 0 1 22 8.688v6.624a2 2 0 0 1-.586 1.414l-4.688 4.688a2 2 0 0 1-1.414.586H8.688a2 2 0 0 1-1.414-.586l-4.688-4.688A2 2 0 0 1 2 15.312V8.688a2 2 0 0 1 .586-1.414l4.688-4.688A2 2 0 0 1 8.688 2z"/>` |
| lock (from the POS) | `<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>` |
| printer | `<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>` |
| circle-check | `<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>` |
| check | `<path d="M20 6 9 17l-5-5"/>` |
| chevron-left / right / down | `<path d="m15 18-6-6 6-6"/>` / `<path d="m9 18 6-6-6-6"/>` / `<path d="m6 9 6 6 6-6"/>` |
| external-link (Open in POS) | `<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>` |
| ellipsis (More) | `<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>` |
| pencil | `<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/>` |
| plus / minus / x | `<path d="M5 12h14"/><path d="M12 5v14"/>` / `<path d="M5 12h14"/>` / `<path d="M18 6 6 18"/><path d="m6 6 12 12"/>` |
| message-circle (chat) | `<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>` |
| link (row made by the BEO) | `<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>` |
| star (row added by hand) | `<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>` |
| cake (party tile, cake part) | `<path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"/><path d="M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"/><path d="M2 21h20"/><path d="M7 8v3"/><path d="M12 8v3"/><path d="M17 8v3"/><path d="M7 4h.01"/><path d="M12 4h.01"/><path d="M17 4h.01"/>` |
| door-open (on arrival) | `<path d="M13 4h3a2 2 0 0 1 2 2v14"/><path d="M2 20h3"/><path d="M13 20h9"/><path d="M10 12v.01"/><path d="M13 4.562v16.157a1 1 0 0 1-1.242.97L5 20V5.562a2 2 0 0 1 1.515-1.94l4-1A2 2 0 0 1 13 4.561Z"/>` |
| wallet (Money) | `<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>` |
| triangle-alert (warning) | `<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>` |
| eye-off (hide a row) | `<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>` |
| trash-2 (remove) | `<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>` |
| search (add boxes) | `<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>` |
| user (person pickers) | `<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>` |
| package (package picker) | `<path d="M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z"/><path d="M12 22V12"/><path d="m3.3 7 7.703 4.734a2 2 0 0 0 1.994 0L20.7 7"/><path d="m7.5 4.27 9 5.15"/>` |
| info (ⓘ, chat evidence) | `<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>` |
| refresh-cw (POS refresh) | `<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>` |
| calendar (date field) | `<rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>` |
| cup-soda (Bar) | `<path d="m6 8 1.75 12.28a2 2 0 0 0 2 1.72h4.54a2 2 0 0 0 2-1.72L18 8"/><path d="M5 8h14"/><path d="M7 15a6.47 6.47 0 0 1 5 0 6.47 6.47 0 0 0 5 0"/><path d="m12 8 1-6h2"/>` |

---

## 5. Component recipes (inline styles to copy as they are)

Every recipe below is used in `Main.dc.html`. Where this spec and Main differ, Main wins: it is
the drawn reference.

### 5.1 Page backdrop (the Events calendar, dimmed)
```html
<div style="position:relative;width:1440px;height:1000px;overflow:hidden;box-sizing:border-box;font-family:Inter,'Noto Sans Thai',system-ui,sans-serif;color:#1D1D1B;background:#F4F5F7">
  <!-- the Events page: 64 px white top bar (Events · Calendar | Kanban | List · December 2026 · OTO Central Floresta),
       then a 7 × 5 month grid, Mon 30 Nov to Sun 3 Jan, cells #FFFFFF on #E2E5EA 1 px gaps;
       party pills 24 px, radius 6: ours #FCEEF5 / #7A1D4E, others #EEF0F3 / #4A433D, all "ZZ TEST" -->
  <div style="position:absolute;inset:0;background:rgba(29,29,27,.48)"></div>
  <!-- the modal (5.2) -->
</div>
```

### 5.2 Full-screen modal frame
```html
<div role="dialog" aria-modal="true" aria-label="BEO for ZZ TEST Mila turns 6"
  style="position:absolute;left:16px;top:16px;width:1408px;height:968px;background:#F6F3EF;border-radius:20px;box-shadow:0 24px 64px -16px rgba(29,29,27,.35);overflow:hidden;display:flex;flex-direction:column">
  <!-- header (5.3), then the body: <div style="flex:1;min-height:0;display:flex"> overview 248 · workspace · rail 360 </div> -->
</div>
```
On a tablet or phone, the frame is `position:absolute;inset:0;border-radius:0`, with no scrim and
no calendar strip visible.

### 5.3 Sticky header
```html
<header style="flex:none;position:relative;z-index:2;background:#FFFFFF;border-bottom:1px solid #E6E0D9;box-shadow:0 4px 12px -6px rgba(29,29,27,.14)">
  <div style="height:64px;display:flex;align-items:center;gap:12px;padding:0 16px 0 10px">
    <!-- ← Calendar (ghost 44) · 1×32 divider · 44 party tile (#FFF0E8, cake icon #9E4011)
         · name title-xl + meta line · save state · AI Fill · Print · Open in POS · More · Save -->
  </div>
  <div style="height:48px;display:flex;align-items:center;gap:8px;padding:0 20px;border-top:1px solid #E6E0D9">
    <!-- status chips in this order: Confirmed · Deposit · Still to pay · Allergy · AI · From WhatsApp -->
  </div>
</header>
```
- Meta line: `font:400 13px/18px Inter;color:#6B6259`, giving "Sat 12 Dec 2026 · 14:00–17:00 · Party
  Room A · OTO Central Floresta".
- Save state, clean: `CIRCLE-CHECK 16 (#2E9A5C)` and "Saved 15:42" in `500 13px/18px` muted.
- Save state, dirty: a warning chip-m with an 8 px #D47410 dot, reading "Unsaved changes".

### 5.4 Status chips
Base chip-m:
`display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 12px;border:0;border-radius:999px;font:600 13px/18px Inter;white-space:nowrap`.
Add the colour pair, and `cursor:pointer` when the chip is a `<button>` (each chip jumps to its
detail).

| Chip | Colours | Icon | Example |
|---|---|---|---|
| neutral | `background:#FAF8F5;box-shadow:inset 0 0 0 1px #E6E0D9;color:#4A433D` | circle-check or message-circle | "Confirmed", "From WhatsApp · 22 Nov" |
| success | `background:#E8F6EE;color:#146C3E` | check | "Deposit ฿3,000 paid 23 Nov" |
| from the POS | `background:#FAF8F5;box-shadow:inset 0 0 0 1px #E6E0D9;color:#1D1D1B`, lock #64799A | lock | "Still to pay ฿9,850 · from the POS" |
| allergy | `background:#9B1B12;color:#FFFFFF` | octagon-alert | "Allergy: peanuts" |
| no allergy | `background:#FFF0E0;color:#8A3F00`, icon #D47410 | triangle-alert | "No allergy recorded · ask the family" |
| AI checked | `background:#E4F5F3;color:#0B524E` | sparkles + check | "AI checked" |
| AI to check | `background:#E4F5F3;color:#0B524E;outline:1.5px dashed #1A8A84;outline-offset:-1.5px` | sparkles | "AI filled · 4 to check" |
| warning | `background:#FFF0E0;color:#8A3F00` | triangle-alert or dot | "Unsaved changes", "Not chosen yet" |
| info | `background:#EEF2F8;color:#34496A` | lock or door-open | "12 kids + 4 adults included" |

chip-s (inside cards): the same, with `height:24px` (or 28), `padding:0 10px` and `font:600 12px/16px Inter`.

### 5.5 Section index item (overview, left, 248 px)
```html
<nav aria-label="BEO overview" style="flex:none;width:248px;box-sizing:border-box;background:#FFFFFF;border-right:1px solid #E6E0D9;padding:16px 12px;display:flex;flex-direction:column;gap:4px;overflow-y:auto">
  <div style="font:600 12px/16px Inter;letter-spacing:.04em;color:#6B6259;padding:0 10px 6px">Overview</div>
  <button class="idx" aria-pressed="false" style="display:flex;flex-direction:column;align-items:stretch;gap:2px;width:100%;box-sizing:border-box;padding:10px;border:0;border-radius:12px;text-align:left;color:#1D1D1B;background:transparent">
    <span style="display:flex;align-items:center;gap:10px">
      <span style="width:28px;height:28px;flex:none;border-radius:8px;background:#FCEEF5;color:#C23E82;display:flex;align-items:center;justify-content:center">[calendar-heart 16]</span>
      <span style="flex:1;font:600 15px/22px Inter">Event Info</span>
      [circle-check 18 #2E9A5C role=img aria-label="Complete"]   or   [chip-s primary-tint "Editing"]
    </span>
    <span style="display:block;padding-left:38px;font:400 13px/18px Inter;color:#6B6259">Sat 12 Dec · 14:00–17:00 · Room A</span>
  </button>
</nav>
```
- **Active** (being edited): `background:<section tint>`, with the chip "Editing" in
  `background:#FFF0E8;color:#84350E`.
- **Allergy line** under Food & Drinks: `color:#7A1209;font-weight:600`, with octagon-alert 14
  (#9B1B12).
- **Below the four sections:** a 1 px divider, then Money (wallet tile #EEF2F8 / #64799A) and
  Family links (link tile #FAF8F5 / #4A433D).

### 5.6 Section card with its accent
```html
<section aria-label="Event Info" style="flex:none;background:#FFFFFF;border:1px solid #E6E0D9;border-radius:16px;overflow:hidden;box-shadow:0 1px 2px rgba(29,29,27,.06)">
  <div style="display:flex;align-items:center;gap:12px;height:48px;padding:0 12px 0 10px;background:#FCEEF5">
    <span style="width:32px;height:32px;flex:none;border-radius:10px;background:#FFFFFF;color:#C23E82;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 2px rgba(29,29,27,.08)">[calendar-heart 18]</span>
    <h2 style="margin:0;font:600 20px/28px Prompt,Inter,sans-serif;color:#7A1D4E">Event Info</h2>
    <span style="flex:1"></span>
    <span style="display:inline-flex;align-items:center;gap:6px;font:600 13px/18px Inter;color:#146C3E">[circle-check 16] Complete</span>
    <button class="b-s" aria-label="Edit Event Info" style="display:inline-flex;align-items:center;gap:6px;height:36px;padding:0 12px;border-radius:10px;border:1px solid #8C8279;background:#FFFFFF;color:#1D1D1B;font:600 14px/20px Inter">[pencil 16] Edit</button>
  </div>
  <div style="padding:14px 20px 16px"> … summary or edit body … </div>
</section>
```
| Section | band tint | tile icon colour | title colour | icon |
|---|---|---|---|---|
| Event Info | #FCEEF5 | #C23E82 | #7A1D4E | calendar-heart |
| Food & Drinks | #EAF3FC | #2C78C2 | #0E3F6E | utensils-crossed |
| Programme | #F2EEFB | #7A5CC8 | #43287E | party-popper |
| Notes | #FFF6D6 | #A87800 | #5C4300 | sticky-note |
| Money (read-only) | #EEF2F8 | #64799A | #34496A | wallet |

When the card is being edited, the button reads "Done" (check icon), and the card's
`box-shadow` becomes the 2 px ring in its mid (2.3).

### 5.7 Field: label and value (summary) / label and input (edit)
Summary fact:
```html
<div style="min-width:0">
  <div style="font:600 13px/18px Inter;color:#4A433D">Birthday child</div>
  <div style="font:500 15px/22px Inter;color:#1D1D1B;margin-top:2px">ZZ TEST Mila</div>
</div>
```
Input:
```html
<label style="display:flex;flex-direction:column;gap:6px;min-width:0">
  <span style="font:600 13px/18px Inter;color:#4A433D">Birthday child</span>
  <input value="ZZ TEST Mila" style="width:100%;box-sizing:border-box;height:44px;padding:0 12px;border:1px solid #8C8279;border-radius:10px;background:#FFFFFF;font:500 16px/24px Inter;color:#1D1D1B">
</label>
```
- **Time box:** `width:76px;height:40px;padding:0 8px;text-align:center;font:600 16px/24px Inter;font-variant-numeric:tabular-nums`
  with `inputmode="numeric"`. On tablet boards it is 44 tall, 84 wide. The label sits inline before
  it: "Served", "Ready by".
- **Read-only from the POS:** `background:#FAF8F5;border:0`, with lock 14 #64799A and "From the POS"
  in meta.
- **Error:** border `#B42318`, with a meta line in `#B42318` underneath, such as "End must be after the start".
- **Helper line under a note box:** meta, such as "Printed for the kitchen".

### 5.8 Select / picker (a button that looks like a field)
```html
<button class="b-s" aria-label="Room: Party Room A" style="display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;height:44px;padding:0 12px;border:1px solid #8C8279;border-radius:10px;background:#FFFFFF;font:500 16px/24px Inter;color:#1D1D1B;text-align:left">
  <span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Party Room A</span>[chevron-down 18 #4A433D]
</button>
```
Person pickers put user 18 (#6B6259) first. An empty value shows "Not set" in muted.

### 5.9 Stepper (counts: guests, dishes, drinks)
```html
<div style="display:inline-flex;align-items:center;flex:none;height:40px;border:1px solid #8C8279;border-radius:10px;background:#FFFFFF;overflow:hidden">
  <button class="b-g" aria-label="One fewer Margherita" style="width:38px;height:38px;border:0;padding:0;background:transparent;color:#1D1D1B;display:flex;align-items:center;justify-content:center">[minus 18]</button>
  <span aria-label="2 × Margherita" style="min-width:40px;height:38px;display:flex;align-items:center;justify-content:center;border-left:1px solid #E6E0D9;border-right:1px solid #E6E0D9;font:600 16px/24px Inter;font-variant-numeric:tabular-nums">2</span>
  <button class="b-g" aria-label="One more Margherita" style="…same as minus…">[plus 18]</button>
</div>
```
Guests and tablet boards use 44 tall, with 42 × 42 buttons and a 48 px value. In the build, the
value is a typable box with the number keypad. A row already paid at the POS stops "−" at the paid
count and shows a lock with "3 paid at the POS".

### 5.10 Segmented control (one tap choices)
```html
<div role="group" aria-label="Adults' food" style="display:flex;gap:4px;padding:3px;border-radius:12px;background:#F6F3EF;border:1px solid #E6E0D9">
  <button aria-pressed="true"  style="flex:1 1 auto;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:0 10px;border-radius:9px;font:600 13px/18px Inter;white-space:nowrap;border:1px solid #C04F15;background:#FFF0E8;color:#84350E">[check 14] Own menu</button>
  <button aria-pressed="false" style="flex:1 1 auto;display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:36px;padding:0 10px;border-radius:9px;font:600 13px/18px Inter;white-space:nowrap;border:1px solid transparent;background:transparent;color:#4A433D">Same as kids</button>
  <button aria-pressed="false" style="…unselected…">No adults' food</button>
</div>
```
- On tablet boards, segments are `min-height:44px`.
- **No choice yet:** nothing is selected, and a warning chip-s "Not chosen yet" sits beside the
  label.
- Used for: Adults' food, Cake (No cake · Our cake · Own cake), Socks (Parent pays · Guests pay
  at reception · Other), a show's kind (Staff · Outside company · Park show), and AI "Use · Keep".

### 5.11 Small chips: tasks and people
```html
<span style="display:inline-flex;align-items:center;gap:4px;height:32px;padding:0 4px 0 12px;border-radius:999px;background:#FAF8F5;box-shadow:inset 0 0 0 1px #E6E0D9;font:500 14px/20px Inter;color:#1D1D1B">Balloon arch
  <button class="b-g" aria-label="Remove Balloon arch" style="width:28px;height:28px;border:0;border-radius:999px;background:transparent;color:#4A433D;display:flex;align-items:center;justify-content:center;padding:0">[x 14]</button></span>
```
The add chip is a ghost button, "+ Add task" (`color:#9E4011`).

### 5.12 Buttons
| Kind | Style |
|---|---|
| Primary (`class="b-p"`) | `display:inline-flex;align-items:center;justify-content:center;gap:8px;height:44px;padding:0 20px;border:0;border-radius:12px;background:#C04F15;color:#FFFFFF;font:600 15px/20px Inter` |
| Secondary (`b-s`) | `…;height:44px;padding:0 14px;border:1px solid #8C8279;border-radius:12px;background:#FFFFFF;color:#1D1D1B;font:600 15px/20px Inter` |
| Ghost (`b-g`) | `…;height:44px;padding:0 14px;border:0;border-radius:12px;background:transparent;color:#4A433D;font:600 15px/20px Inter` |
| Text link button | `border:0;background:transparent;padding:0;color:#9E4011;font:600 13px/18px Inter;text-decoration:underline` |
| Icon (`b-s` or `b-g`) | `width:44px;height:44px;padding:0;display:inline-flex;align-items:center;justify-content:center;border-radius:12px` with `aria-label` |
| Small (in cards) | the same at `height:36px;padding:0 12px;border-radius:10px;font:600 14px/20px Inter` |
| Delete | secondary with `border-color:#B42318;color:#B42318`; never a solid red fill |
| AI Fill | secondary with sparkles 18 in `#0F6B66` |

There is one primary per view: **Save**. A dialog's main answer may be primary inside the dialog.

### 5.13 AI-suggested field with Use / Clear (and Undo)
```html
<div style="display:flex;flex-direction:column;gap:6px">
  <div style="display:flex;align-items:center;gap:8px">
    <span style="font:600 13px/18px Inter;color:#4A433D">Bar served</span>
    <span style="display:inline-flex;align-items:center;gap:4px;height:20px;padding:0 8px;border-radius:999px;background:#0F6B66;color:#FFFFFF;font:600 12px/16px Inter">[sparkles 12] AI</span>
    <button class="b-g" aria-label="Show the chat line" style="width:28px;height:28px;border:0;border-radius:8px;background:transparent;color:#0B524E;padding:0;display:flex;align-items:center;justify-content:center">[info 16]</button>
  </div>
  <div style="display:flex;align-items:center;gap:8px">
    <input value="14:30" inputmode="numeric" style="width:84px;height:44px;box-sizing:border-box;text-align:center;border:1.5px dashed #1A8A84;border-radius:10px;background:#E4F5F3;color:#0B524E;font:600 16px/24px Inter;font-variant-numeric:tabular-nums">
    <button class="b-s" style="height:36px;padding:0 12px;border-radius:10px;border:1px solid #8C8279;background:#FFFFFF;color:#146C3E;font:600 14px/20px Inter;display:inline-flex;align-items:center;gap:6px">[check 16] Use</button>
    <button class="b-g" style="height:36px;padding:0 10px;border:0;border-radius:10px;background:transparent;color:#4A433D;font:600 14px/20px Inter;display:inline-flex;align-items:center;gap:6px">[x 16] Clear</button>
  </div>
  <div style="display:flex;gap:6px;font:400 13px/18px Inter;color:#0B524E">[message-circle 14] ZZ TEST family, 22 Nov: "Drinks at half past two please"</div>
</div>
```
- **After Use:** the field becomes a normal input (5.7), the AI tag goes, and a ghost "Undo"
  shows for 5 s.
- **A different current value** shows "AI: 15:00 (now 14:30)", with a segmented control
  Use · Keep.
- **Nothing found:** an empty normal input, with the meta line "Not found in the chat".

### 5.14 Allergy alert
Full (the top of Food & Drinks in edit, the phone, AI review):
```html
<div role="alert" style="border:2px solid #9B1B12;border-radius:12px;overflow:hidden;background:#FFF1EF">
  <div style="display:flex;align-items:center;gap:8px;height:36px;padding:0 12px;background:#9B1B12;color:#FFFFFF;font:600 14px/20px Inter">[octagon-alert 18] Allergy
    <span style="flex:1"></span><span style="font:400 13px/18px Inter">On the header, the overview and the kitchen print</span></div>
  <div style="padding:10px 12px;font:600 15px/22px Inter;color:#7A1209">One child is allergic to peanuts. No nuts at the kids' table.</div>
</div>
```
- **Compact** (the Food & Drinks summary): one row 44 px tall. A left block, 112 px wide with a
  solid #9B1B12 fill, holds the icon and "Allergy" in white. The body #FFF1EF holds the text in
  #7A1209 600.
- **Edit:** the body holds a textarea with a white fill, a 1 px #8C8279 border, `600 16px/24px`
  text in #7A1209, and 2 rows.
- **Nothing recorded:** never green. Show the warning style: #FFF0E0 body, a triangle, and "No
  allergy recorded · ask the family".

### 5.15 Timeline row (rail and Programme list)
```html
<div role="listitem" style="padding:10px 8px;border-bottom:1px solid #E6E0D9">
  <div style="display:flex;align-items:flex-start;gap:12px">
    <span style="display:inline-flex;align-items:center;justify-content:center;flex:none;width:58px;height:30px;border-radius:8px;font:600 15px/20px Inter;font-variant-numeric:tabular-nums;background:#FAF8F5;box-shadow:inset 0 0 0 1px #E6E0D9;color:#4A433D">14:30</span>
    <div style="flex:1;min-width:0">
      <div style="font:600 15px/22px Inter;color:#1D1D1B">Drinks<span style="font-weight:400;color:#6B6259"> · added words</span></div>
      <div style="display:flex;align-items:center;gap:6px;margin-top:2px;font:400 13px/18px Inter;color:#6B6259">[link 14] From the bar time</div>
    </div>
    <button class="b-g" aria-label="More for Drinks" style="width:36px;height:36px;border:0;border-radius:10px;background:transparent;color:#4A433D;padding:0;display:flex;align-items:center;justify-content:center">[ellipsis 18]</button>
  </div>
</div>
```
- **Made by the BEO (auto):** a neutral time chip, the link icon, and the meta line
  "From the bar time", "From the start time" and so on. Its time is changed in the field it comes
  from.
- **Added by hand:** the time chip is `background:#F2EEFB;box-shadow:inset 0 0 0 1px #D9CFF3;color:#43287E`,
  with star 14 (#7A5CC8) and a meta tag:
  - "Outside company · not on the POS bill";
  - "Run by staff";
  - for a park show, lock 14 (#64799A) and "On the POS bill ฿1,500".
- **Edit mode:**
  - hand rows show a time box (64 wide, 36 tall) and a name input, plus a trash button;
  - auto rows show an eye-off button;
  - the rail gets `box-shadow:inset 0 0 0 2px #7A5CC8` and the title "Editing the programme".
- **Move preview:** under the title, a chip-s in `#FFF0E8 / #84350E`, such as "→ 15:30".
- **Hide question:** the row turns `#FFF0E0`, with the text "Hide “Drinks” from the programme?
  The bar time 14:30 stays in the BEO." and the buttons Hide from the programme · Cancel (the
  Programme board adds "Remove the time").
- **Add row** (top of the rail), from left to right:
  1. a time box, 72 wide, with the placeholder "15:00";
  2. a name input with the placeholder "Add to the programme";
  3. a 44 secondary icon button with plus.
- **Duplicate refused:** a warning box under the add row reads "“Cake moment” is already at
  16:00. Each moment is in the programme once." Its buttons are a secondary small "Add your words
  to “Cake moment”" and a ghost "Cancel".
  - When the typed text adds nothing new (for example "Cake"), the box adds "Nothing was added."
    and offers only "OK".

### 5.16 Dish row (menus and bar)
```html
<div role="listitem" style="display:flex;align-items:center;gap:10px;min-height:48px;border-top:1px solid #E6E0D9">
  <div style="flex:1;min-width:0">
    <div style="font:500 15px/22px Inter;color:#1D1D1B">Chicken Fried Rice</div>
    <div style="font:400 13px/18px Inter;color:#6B6259">Mains</div>
  </div>
  [stepper 5.9]
</div>
```
- **Always included:** the name in `400`, a bold `× 3` on the right (`600 15px/22px`, tabular),
  and a chip-s neutral "Included". There is no stepper: the package sets it.
- **Adults' dish:** the meta line reads "Extra · POS price".
- **Summary and print:** the name on the left and a bold "× n" on the right, with no brackets,
  slots, badges or prices.

### 5.17 Toast
```html
<div role="status" style="position:absolute;left:50%;bottom:24px;transform:translateX(-50%);z-index:5;display:flex;align-items:center;gap:12px;padding:8px 8px 8px 16px;border-radius:12px;background:#1D1D1B;color:#FFFFFF;font:500 14px/20px Inter;box-shadow:0 12px 32px -8px rgba(29,29,27,.4)">
  Removed “Magician”
  <button style="height:36px;padding:0 10px;border:0;border-radius:8px;background:transparent;color:#F6A056;font:600 14px/20px Inter">Undo</button>
  <button aria-label="Close" style="width:36px;height:36px;border:0;border-radius:8px;background:transparent;color:#FFFFFF;padding:0;display:flex;align-items:center;justify-content:center">[x 16]</button>
</div>
```
The logo orange #F6A056 on ink is 8.2:1.

### 5.18 Sticky save bar (phone; tablet with the keyboard open)
```html
<div style="position:absolute;left:0;right:0;bottom:0;height:76px;box-sizing:border-box;padding:12px 16px 16px;background:#FFFFFF;border-top:1px solid #E6E0D9;box-shadow:0 -4px 12px -6px rgba(29,29,27,.14);display:flex;align-items:center;gap:12px">
  <span style="flex:1;font:500 13px/18px Inter;color:#6B6259">[circle-check 16 #2E9A5C] Saved 15:42</span>
  <button class="b-p" style="height:44px;padding:0 24px;border:0;border-radius:12px;background:#C04F15;color:#FFFFFF;font:600 15px/20px Inter">Save</button>
</div>
```

### 5.19 Banners and questions
- **Move the whole plan:** `background:#FFF0E8;border:1px solid #C04F15;border-radius:12px;padding:12px`,
  with text #84350E: "The start moved from 14:00 to 15:00. Move the whole plan by +60 min?" Its
  buttons are Move all (primary small) and Only the start (secondary small).
- **Info banner** (phone, read-only): `background:#EEF2F8;color:#34496A;border-radius:12px;padding:10px 12px`,
  with lock 16.
- **Dialog** (unsaved changes):
  - an overlay `position:absolute;inset:0;background:rgba(29,29,27,.32)`;
  - a 440 card, radius 16, padding 24, elevation 2.3, with the title-l "Leave with unsaved
    changes?";
  - buttons on the right: Stay (ghost) · Close without saving (secondary) · Save and close
    (primary).

---

## 6. The invented party: the exact strings (every board)

- **Header:**
  - name "ZZ TEST Mila turns 6", chip "Birthday party";
  - meta "Sat 12 Dec 2026 · 14:00–17:00 · Party Room A · OTO Central Floresta";
  - chips: "Confirmed" · "Deposit ฿3,000 paid 23 Nov" · "Still to pay ฿9,850 · from the POS" ·
    "Allergy: peanuts" · "AI checked" · "From WhatsApp · 22 Nov";
  - save state "Saved 15:42".
- **Event Info:**
  - Birthday child "ZZ TEST Mila" · Turns "6" · Date "Sat 12 Dec 2026" · Time "14:00–17:00 · 3 h";
  - Room "Party Room A" · Guests planned "12 kids · 10 adults" · Party host "ZZ TEST Host A" ·
    Second host "ZZ TEST Host B";
  - Package "ZZ TEST Gold Birthday", with "12 kids + 4 adults included · 6 adults beyond the
    package · the POS prices them";
  - On arrival at the POS "+2 kids · +3 adults expected · socks: guests pay at reception", with the
    hint "Paid at the POS on arrival · printed, not sent to the POS";
  - Family contact "ZZ TEST Family · +66 00 000 0000 · Open chat". The number is a fake
    placeholder.
- **Food & Drinks** (band meta "Kitchen slips print 11:00 · from the package"):
  - Allergy "One child is allergic to peanuts. No nuts at the kids' table."
  - Kitchen notes "Cut the grapes in half. No chilli in the kids' food." (hint "Printed for the
    kitchen").
  - **Kids' set menu**, served 14:45, chip "Family's choices in", "Set menu from the package ·
    12 kids". The menu group is in small grey in the editor only:

    | Dish | × | Group |
    |---|---|---|
    | Margherita | 2 | Pizza |
    | Hawaiian | 1 | Pizza |
    | Chicken Fried Rice | 3 | Mains |
    | Fish Fingers | 2 | Mains |
    | Chicken Schnitzel | 2 | Mains |
    | Mini Pancakes | 2 | Sweets |

    Always included: French Fries × 3 · Fruit Skewers × 2 · Vegetable Sticks × 2. Check chip:
    "12 portions for 12 kids".
  - **Adults' food:** Own menu (never copied), served 15:30. Pad Thai × 4 · Spring Rolls × 2 ·
    Fruit Platter × 1, each "Extra · POS price" with no figure. Footer "3 dishes · 7 portions ·
    priced at the POS".
  - **Bar:** served 14:30. Lemonade × 6 · Orange Juice × 4, footer "10 drinks".
  - **Setup & table:** ready by 13:30 · Who sets up "Not set" · Decoration "20 blue and silver
    balloons" · Tasks "Balloon arch", "Table cloths" · hint "Printed for setup".
  - **Cake:** Own cake · 16:00 · note "Candles".
- **Programme** (one list, time order):

  | Time | Moment | Kind |
  |---|---|---|
  | 13:30 | Setup ready | From "Ready by" |
  | 14:00 | Guests arrive · photo zone, free play | From the start time |
  | 14:30 | Drinks | From the bar time |
  | 14:45 | Kids' menu served | From the kids' menu |
  | 15:00 | Magician | Outside company · not on the POS bill |
  | 15:30 | Adults' menu served | From the adults' food |
  | 15:45 | ZZ TEST Bubble Show | On the POS bill ฿1,500 |
  | 16:00 | Cake moment · own cake, candles | From the cake |
  | 17:00 | Party ends | From the end time |
- **Notes:**
  - Notes for the team "The family asks for a photo with the magician." (hint "Printed for the
    host and the team");
  - Extras to remember "None" (hint "Printed on the Staff BEO only · not on the POS bill");
  - Final message to the family "Not written yet" (hint "Not printed").
- **Money** (read-only, from the POS):
  - Deposit ฿3,000, "Paid 23 Nov by payment link";
  - Still to pay ฿9,850, "POS figure at 15:42 · Refresh";
  - Show on the POS bill ฿1,500, "ZZ TEST Bubble Show";
  - "See the POS breakdown";
  - managers' line "Ask for another payment by link" · "Cash deposit? Take it at the POS as a
    party payment."
  - **No other amount appears anywhere.**
- **Overview lines:**

  | Part | Lines |
  |---|---|
  | Event Info | "Sat 12 Dec · 14:00–17:00 · Room A" / "12 kids + 10 adults · Gold Birthday" / "Host A · Host B" |
  | Food & Drinks | "Allergy: peanuts" (red) / "Kids' menu · 12 portions · 14:45" / "Adults' food · own · 7 portions · 15:30" / "Bar · 10 drinks · 14:30" / "Setup · ready 13:30 · 2 tasks" / "Cake · own cake · 16:00" |
  | Programme | "9 moments" / "Magician 15:00 · Bubble Show 15:45" |
  | Notes | "1 note for the team" |
  | Money | "฿3,000 paid · ฿9,850 to pay" |
  | Family links | "Menu choices in" |
- **Calendar under the modal (all invented):**
  - 5 Dec "11:00 ZZ TEST Party B";
  - 12 Dec "14:00 ZZ TEST Mila turns 6" (ours, pink);
  - 13 Dec "10:30 ZZ TEST Party C";
  - 19 Dec "14:00 ZZ TEST Party D";
  - 20 Dec "11:00 ZZ TEST Party E".
- **Chat lines for AI Fill (invented, English):**
  - ZZ TEST family, 22 Nov: "Drinks at half past two please"
  - ZZ TEST family, 22 Nov: "We booked a magician for 3pm, he brings his own things"
  - ZZ TEST family, 22 Nov: "We bring our own cake, candles at 4"
  - ZZ TEST family, 22 Nov: "For the adults: 4 Pad Thai, 2 spring rolls and a fruit platter"
  - ZZ TEST family, 22 Nov: "Can we get a photo with the magician?"

---

## 7. The boards: content and states

The geometry is in `project/canvas.json`, which is written and complete. Each row has a title
note 223 px above it, so rows sit 120 px apart from the previous row to that title.

Every board copies `Main.dc.html`, keeping its header, chips, cards, rail, tokens and logic, and
changes only what is listed here:
- **Interactive boards** keep Main's `renderVals()` and change `defaults()` to set their starting
  state.
- **Loop variables** stay unique across the file (`cell`, `fr`, `kd`, `inc`, `ad`, `dr`, `so`,
  `ao`, `co`, `t`, `a`, `r`, `p`). Never reuse `c`, `v`, `s`, `ix`, `on` or `f` as a loop name,
  because those are the top-level values.

### 7.1 Main.dc.html · 1440 × 1000 · interactive (written by the lead)
- **Layout:** the calendar, the scrim and the modal (5.1, 5.2). Inside the modal:
  - the header: row 1 is 64, row 2 is 48;
  - an overview of 248;
  - a workspace that fills the rest and scrolls;
  - a timeline rail of 360.
- **Workspace,** in her order: Event Info · Food & Drinks · Programme · Notes (summary cards),
  then the Money card and a folded Family links row. All four section headers are visible at
  1000 px.
- **Interactions:**
  - **Edit:** a tap on a section in the overview, or on its card's Edit, switches that card to its
    edit state. Only one card is open at a time. The overview item shows "Editing", and the card
    gets its coloured ring.
  - **Event Info edit:**
    - inputs for the child, turns, date, start and end, with a live "3 h";
    - pickers for the room, package and hosts;
    - Kids and Adults steppers, with a live "beyond the package" line;
    - an arrival box with steppers and the socks segmented control;
    - the family contact line.
  - **Food & Drinks edit:**
    - the allergy box and kitchen notes;
    - the kids' set menu, with steppers and a live portion check;
    - Adults' food: Own menu · Same as kids · No adults' food (never copied);
    - Bar, Setup & table (task chips with Undo), and Cake (segmented control).
    - With the rail open, the panels sit in two columns. With the rail folded, they sit in three.
  - **Programme edit:** puts the rail into edit mode (a purple ring). Hand-added rows can be
    re-timed (the row moves when the field is left), renamed and removed (with Undo). Rows made by
    the BEO can be hidden after a question.
  - **The rail's add row** works in every state: a time, a name, then Add or Enter. "1500" is read
    as 15:00. A duplicate is refused: try 16:00 "Cake" or 14:30 "Drinks".
  - **Times are live:** changing any serving or ready time re-orders the rail. Changing the start
    shows "Move the whole plan by +60 min?" in the rail and in Event Info, and every row previews
    its new time before Move all.
  - **Save** clears "Unsaved changes" and shows the toast "Saved. The POS uses this plan now."
  - **← Calendar** closes the modal if nothing changed. With changes, it asks Stay · Close without
    saving · Save and close. A tap on the 12 Dec party pill opens the BEO again.
  - **The rail folds** to a 64 px tab (chevron) and unfolds again.
  - **Money:** "See the POS breakdown" opens a read-only list in place. The Deposit and Still to
    pay chips also open it.

### 7.2 Tablet.dc.html · 1180 × 820 · interactive (landscape iPad)
- **Frame:** full-bleed (`inset:0`, radius 0), with no calendar or scrim.
- **Header row 1** (64), with 44 px targets: "← Calendar" · the name (title-l 20/28, so it fits)
  · the meta line · the save state · AI Fill (icon and label) · Print (icon only) · Open in POS
  (icon only, `aria-label`) · More · Save.
- **Header row 2** (48): the same chips, scrolling sideways (`overflow-x:auto`; the last chip may
  be cut at the edge).
- **Body:** an overview of 232, and a workspace that fills the rest (948, padding 20). **There is
  no rail:** Programme is a section in the workspace, and its card body is the timeline list itself
  (5.15), with the add row at the top.
- **Controls:** all in-card controls are 44: steppers 44, time boxes 84 × 44, segments 44, Edit
  buttons 44.
- **Starting state:** Event Info in edit (to show touch sizes), the other cards as summaries.
  Food & Drinks panels are in two columns. Programme shows its 9 rows.
- **Interaction:** the same toggles as Main (overview and Edit).

### 7.3 TabletUpright.dc.html · 820 × 1180 (upright iPad)
- **Frame:** full-bleed.
- **Header row 1** (64): the name and meta stack, with the buttons ← · AI Fill (icon) · Print
  (icon) · More · Save.
- **Header row 2** (48): the chips, scrolling.
- **Then a sticky tab strip** (56, white, bottom line) that replaces the overview: Event Info ✓ ·
  Food & Drinks ✓ · Programme ✓ · Notes ✓ · Money. Each tab is 44 tall with its tile icon. The
  active tab (Food & Drinks) has its tint fill, dark text and a 3 px mid underline. The strip
  scrolls sideways.
- **Workspace:** one column, padding 16, with the cards stacked:
  - Event Info summary (2-column facts);
  - Food & Drinks summary (allergy row, then the part rows);
  - Programme with the timeline list inside (the rail moved below);
  - Notes;
  - Money.
- **Static.** Show the top of the stack down to the first rows of the Programme list. 44 px
  targets.

### 7.4 Phone.dc.html · 390 × 844 (static)
- **Full screen** with 16 px gutters.
- **Header** (white):
  - row 1 (56): ← (44 icon) · "ZZ TEST Mila turns 6" (title-l 20/28) · More (44);
  - meta "Sat 12 Dec · 14:00–17:00 · Room A";
  - a chip row that scrolls: Allergy: peanuts · Deposit ฿3,000 paid · Still to pay ฿9,850.
- **Info banner** (5.19): "Menus and money: edit on a tablet or computer" (D3).
- **Stack:**
  1. **Allergy alert,** editable (textarea, 5.14).
  2. **Notes for the team,** editable (textarea, hint "Printed for the host and the team").
  3. **Event Info summary:** the facts in 2 columns.
  4. **Food & Drinks summary:** part rows (Kids' menu 14:45 · 12 portions, Adults' food 15:30 ·
     own · 7 portions, Bar 14:30 · 10 drinks, Setup 13:30, Cake 16:00), each with a lock 14 and
     "Edit on a tablet".
  5. **Timeline,** read-only (time chip and title per row).
  6. **Money,** read-only.
- **Sticky save bar** (5.18) at the bottom. Everything is 44 px.

### 7.5 FoodDrinks.dc.html · 1440 × 1000 · interactive
- **The Main frame** with `edit:"food"` and the rail **folded** (64 px tab), so the workspace is
  about 1096 wide and every part is open at once.
- **Grid of three columns:**

  | Row | Column 1 | Column 2 | Column 3 |
  |---|---|---|---|
  | 1 | Allergy (spans columns 1 and 2) | Allergy | Kitchen notes |
  | 2 | Kids' set menu (spans rows 2 and 3) | Adults' food | Bar |
  | 3 | Kids' set menu | Cake | Setup & table |
- **The Event Info card** collapses above it to its 48 px band only; this is the scrolled-down
  view. The overview has Food & Drinks active.
- **Kids' set menu:**
  - header "Kids' set menu", chip "Family's choices in", "Served 14:45", meta "Set menu from the
    package · 12 kids";
  - the 6 dish rows with steppers and the group in grey;
  - "Always included" rows (× n bold, chip "Included");
  - the success chip "12 portions for 12 kids";
  - the add box "Add a dish: type its name" (search icon, solid border).
- **Adults' food:**
  - the label, then the segmented control **Own menu** (selected) · Same as kids · No adults'
    food;
  - a tag "D6 · awaiting the owner" as a canvas sticky note, not on the screen;
  - "Served 15:30", then three rows with steppers, each "Extra · POS price";
  - the footer "3 dishes · 7 portions · priced at the POS", and the add box.
- **Bar:** "Served 14:30", two rows with steppers, the add box "Add a drink", and "10 drinks".
- **Setup & table:**
  - "Ready by 13:30" and Who sets up "Not set" (picker);
  - Decoration input "20 blue and silver balloons";
  - task chips Balloon arch ×, Table cloths ×, then "+ Add task" and the hint "Printed for setup".
- **Cake:** a segmented control No cake · Our cake · **Own cake**, "16:00", and the note
  "Candles".
- **Band right side:** "Kitchen slips print 11:00 · from the package", and a switch "No food for
  this party" (`role="switch"`, off).
- **Interaction:** the steppers change the counts (the portion chip turns to warning "13 portions
  for 12 kids · check the count"), and the Adults' food segments swap the panel body ("The adults
  get the kids' set menu. Nothing is copied." / "No food for the adults."). The cake segments
  change the cake row.

### 7.6 Programme.dc.html · 1440 × 1000 · interactive
- **Starting state:** the Main frame with
  - `edit:"programme"` (the rail in edit mode, purple ring);
  - `start:"15:00"` and `baseStart:"14:00"` (the start already changed, so "Unsaved changes" is
    on);
  - `addTime:"16:00"`, `addName:"Cake with candles"`, and
    `addMsg:{dup:true,key:"cake",title:"Cake moment",time:"16:00"}`, so the duplicate message
    shows.
- **The rail shows, from top to bottom:**
  1. the move question "The start moved from 14:00 to 15:00. Move the whole plan by +60 min?"
     with Move all · Only the start;
  2. the add row with 16:00 "Cake with candles" and the refusal "“Cake moment” is already at
     16:00. Each moment is in the programme once.", with Add your words to “Cake moment” · Cancel
     (Main's logic shows these buttons because the text adds words; plain "Cake" gets only OK);
  3. the 9 rows, each showing its preview chip "→ 15:30" and so on (Guests arrive already
     reads 15:00).
- **Rows:**
  - rows made by the BEO show eye-off;
  - the Magician row shows a time box 15:00, the name "Magician", the tag "Outside company · not
    on the POS bill" and a trash button;
  - ZZ TEST Bubble Show shows a lock and "On the POS bill ฿1,500". It cannot be removed here:
    "Change it at the POS".
- **The workspace** shows the Event Info card in edit, with the start "15:00" (unsaved), and the
  same move question under the time fields.
- **A popover beside the Drinks row** (to the left of the rail, over the workspace, 320 wide, 5.19
  card style) is open: "Hide “Drinks” from the programme? The bar time 14:30 stays in Food &
  Drinks." Its options are Remove the time · Hide from the programme only · Cancel.
- **Interaction:** Move all shifts every time by +60 min, and Only the start keeps the rest. Add
  your words appends to the Cake moment row. Remove shows the toast "Removed “Magician” · Undo".

### 7.7 AIFill.dc.html · 1440 × 1000 · interactive
- **The Main frame in review mode:**
  - the header AI chip is "AI filled · 4 to check" (dashed, 5.4);
  - a **teal review bar** (48) sits under the header, with `background:#E4F5F3;border-bottom:1px solid #1A8A84`:
    - [sparkles] "AI Fill read the chat · 16 values to check · 12 of 16 checked · 1 not placed";
    - on the right: "Next to check" (secondary), "Accept all notes in Food & Drinks (3)"
      (secondary), "Undo AI Fill" (ghost).
- **The rail becomes a second tab**, "Check (4)", beside "Timeline" (tabs 44 tall, the active one
  underlined 3 px #0F6B66). It lists the four values left, each with its chat line (message-circle)
  and Use / Clear:
  1. Adults' food: Own menu ("For the adults: 4 Pad Thai, 2 spring rolls and a fruit platter");
  2. Bar served 14:30 ("Drinks at half past two please");
  3. Magician 15:00, Outside company ("We booked a magician for 3pm, he brings his own things");
  4. Cake 16:00, Own cake ("We bring our own cake, candles at 4").
  - Under them, **"Not placed (1)":** "Can we get a photo with the magician?", with "Add to Notes
    for the team" · "Dismiss".
- **Workspace:** Food & Drinks in edit (two columns). The four values sit in their own fields,
  each with the dashed teal style, the AI tag, ⓘ and Use / Clear (5.13):
  - the Adults' food segmented control has a dashed outline around it;
  - the Bar "Served" box reads 14:30;
  - the Cake time reads 16:00, with Own cake.
  - Values already checked (kids' 14:45, adults' 15:30, the dishes) are normal inputs.
  - Allergy stays visible at the top.
- **Programme:** the Magician row is in the dashed AI style in the rail list.
- **The 16 values** (12 checked, 4 left), for the counter and the build: end, package, host,
  second host, allergy, ready by, kids' time, adults' choice, adults' time, bar time, cake time,
  Magician, Bubble Show, Pad Thai, Spring Rolls, Fruit Platter.
- **Interaction:**
  - Use on a value turns it into a normal field and counts up ("13 of 16 checked"…). At 16 the bar
    reads "All values checked · Save to keep them", and the chip becomes "AI checked".
  - Clear empties the field.
  - "Accept all notes" ticks only kitchen notes, decoration and setup tasks.
  - "Add to Notes for the team" moves the line into Notes.

### 7.8 Print-StaffBEO.dc.html · 794 × 1123 · A4 (`paper:"a4"`, static)
- **Root:** a white page `width:794px;height:1123px;padding:36px 40px;box-sizing:border-box`, in
  Inter. It must read in black and white.
- **Header:**
  - "Staff BEO" (12/16 600 muted);
  - "ZZ TEST Mila turns 6" (Prompt 26/34 600);
  - "Sat 12 Dec 2026 · 14:00–17:00 · Party Room A";
  - right: "OTO Central Floresta", "Printed 12 Dec 2026, 09:00";
  - a 2 px ink rule.
- **Facts block** (pink band "PARTY"), in 2 columns:
  - Birthday child ZZ TEST Mila · Turns 6 · Guests 12 kids · 10 adults;
  - Package ZZ TEST Gold Birthday (12 kids + 4 adults included);
  - Host ZZ TEST Host A · Second host ZZ TEST Host B;
  - **On arrival at the POS:** +2 kids · +3 adults expected · Socks: guests pay at reception.
- **Allergy band** across the full width: a 2 px ink border, octagon icon, the word "ALLERGY" in
  700, and "One child is allergic to peanuts. No nuts at the kids' table." Body #FFF1EF, which
  prints light grey.
- **Timeline block** (purple band "TIMELINE"): a grid of Time · Moment · Who, with the 9 rows of
  section 6. The Who column reads:
  - Magician "Outside company";
  - Bubble Show "Park show";
  - Guests arrive "ZZ TEST Host A".
- **Two columns, 12 gap:**
  - **Left:** the KITCHEN block (blue band):
    - the allergy line again at the top (2 px ink box), then "Kitchen notes: Cut the grapes in
      half. No chilli in the kids' food.";
    - "Kids' menu · 12 kids · served 14:45": one merged list, name left and bold "× n" right,
      in this order: Margherita × 2, Hawaiian × 1, Chicken Fried Rice × 3, Fish Fingers × 2,
      Chicken Schnitzel × 2, Mini Pancakes × 2, French Fries × 3, Fruit Skewers × 2, Vegetable
      Sticks × 2;
    - "Adults' menu · served 15:30": Pad Thai × 4, Spring Rolls × 2, Fruit Platter × 1;
    - no slot labels, brackets, badges, prices or "*".
  - **Right:**
    - BAR (blue band) "served 14:30": Lemonade × 6, Orange Juice × 4;
    - PROGRAMME (purple band): 15:00 Magician, outside company; 15:45 ZZ TEST Bubble Show, park
      show;
    - SETUP (blue band) "ready 13:30": Balloon arch · 20 blue and silver balloons · Table cloths ·
      Who: not set;
    - CAKE (blue band): Own cake · 16:00 · candles;
    - NOTES (amber band): "The family asks for a photo with the magician."
- **Footer** (absolute, bottom 24): "Staff BEO · ZZ TEST Mila turns 6 · Sat 12 Dec 2026" on the
  left, "Page 1 of 1" on the right, 12/16 muted.
- **Block style:**
  - a 1 px #8C8279 border, radius 8;
  - the band is 28 tall in the section tint, with the heading 12/16 700 +0.06em in ink (not the
    section dark, so it prints black);
  - body rows 13/18, counts 14/20 700, tabular.
- **No money anywhere** (D16).
- The colours are placeholders (D21); say so in a canvas sticky note, not on the paper.

### 7.9 Print-Kitchen.dc.html · 794 × 1123 · A4 (`paper:"a4"`, static)
- **The kitchen's own sheet:**
  - "Kitchen" (13/18 700 +0.06em) and "ZZ TEST Mila turns 6 · Sat 12 Dec · Party Room A ·
    14:00–17:00" (Prompt 22/30);
  - then an **allergy band** 64 tall: a 3 px ink border, octagon 28, "ALLERGY" 18/24 700, and
    "One child is allergic to peanuts. No nuts at the kids' table." 18/26 600.
- **Times strip** (4 boxes, 1 px ink border, time 28/34 700 tabular): Drinks 14:30 · Kids' menu
  14:45 · Adults' menu 15:30 · Cake 16:00 (own cake, candles only).
- **"Kids' menu · 12 kids · served 14:45":** rows 44 tall, the name at 22/28 500 on the left and
  "× n" at 26/32 800 on the right, with a 1 px #8C8279 line between rows. The 9 dishes are as on
  the Staff BEO.
- **"Adults' menu · served 15:30":** the 3 dishes, same rows.
- **"Bar · served 14:30":** the 2 drinks.
- **Kitchen notes box** (18/26): "Cut the grapes in half. No chilli in the kids' food."
- **Footer:** "Kitchen sheet · printed 12 Dec 2026, 09:00 · Page 1 of 1".
- No prices or slot labels. Colours: only the pale blue tint on the section bands. It works in
  black and white.

### 7.10 UIKit.dc.html · 1440 × 1000 (static)
- **Background** #F6F3EF, padding 32. Title "BEO design system" (Prompt 24/32), with the line
  "Warm paper, white cards, ink text, one coral action. Colour is spent on meaning."
- **Three columns:**
  1. **Palette** (about 420):
     - swatches 56 × 40 radius 8, each with its name, hex and one use line: neutrals (page,
       surface, sunken, line, line-strong, text, text-2, muted); primary (primary, hover,
       pressed, tint);
     - semantic (success, warning, danger, info: tint and text);
     - sections (Event Info, Food & Drinks, Programme, Notes: tint, mid, dark);
     - AI (fill, dashed, text, tag), allergy (band, body, text);
     - the rule "Solid colour with white text: only Save, the AI tag and the allergy".
  2. **Type** (about 360): each token drawn with its name, size, line height and weight, from
     "ZZ TEST Mila turns 6" (title-xl) down to "Paid 23 Nov" (chip-s).
  3. **Components** (the rest), each with a one-line "use when":
     - buttons (primary, secondary, ghost, icon, small, delete, AI Fill);
     - input (normal, focus, error, read-only from the POS) and picker;
     - stepper, segmented control (selected and "Not chosen yet");
     - status chips (all of 5.4), task chip;
     - section band ×4, overview item (normal, active);
     - AI field (to check, checked);
     - allergy alert (full and compact);
     - timeline rows (made by the BEO, added by hand, park show on the POS bill, edit mode);
     - dish row (normal, included);
     - toast, move question, save bar.
- **Static, dense, readable,** with nothing under 12 px.

---

## 8. Checklist before handing a board back

Two checks run without rendering anything. They are the lead's scripts in
`scratchpad/beo-canvas-tools/`:
- `node <tools>/check.js <board>` runs the logic with a stub, presses Main's controls, and lists
  every `{{ binding }}` that does not resolve. Its scripted presses are Main's, so on another
  board read only the "initial … missing:" line.
- `python -I <tools>/tags.py <board>` reports unclosed or mismatched tags, unquoted attributes and
  banned patterns. "dashed" may appear only on AI boards.

Then confirm each item:
- `<script src="./support.js"></script>` is in `<head>`, every element is closed and every
  attribute is quoted.
- The root is fixed at exactly the board's w × h, and `$preview` is the same.
- The only URL is the Google Fonts `css2` link. There are no images, no `data:` URIs, no emoji,
  no `<table>` around `sc-for`, and no left-border accents or gradients.
- Only the invented party appears. Nothing is under 12 px, and grey text is #6B6259 or darker.
- Real `<button>`, `<input>`, `<label>` are used; icon-only buttons have an `aria-label`; tablet
  and phone controls are 44 px.
- Dashed borders appear only on AI values. Solid colour with white text appears only on Save,
  the AI tag and the allergy.
- Owner decisions live in canvas sticky notes, not on the screens.
