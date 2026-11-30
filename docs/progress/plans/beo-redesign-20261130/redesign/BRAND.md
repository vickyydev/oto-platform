# BEO redesign: brand and look

Read-only survey of the code on `C:/oto-lanes/beo-redesign-20261130` (30 Nov 2026), and the
palette, type and shapes every artboard of the full-screen BEO uses. All hex values below are
final for the boards. Ratios are WCAG 2.x contrast, computed (not estimated).

Paths are relative to `C:/oto-lanes/beo-redesign-20261130/apps/`.

---

## 1. What the brand and the apps look like today

### 1.1 The logo and the park's identity

| What | Value | Where |
|---|---|---|
| Wordmark "Oto", the O | orange **#F6A056** | `oto-app/client/public/oto-logo.png` (pixels sampled); the same file is `launcher/src/assets/logo-oto.png`, `pos/src/assets/logo-oto.png`, `console/...`, `inbox/...` |
| Wordmark, the t | indigo **#7378B7** | same files |
| Wordmark, the o | teal **#51B9B5** | same files |
| App icon background | dark **#16181D** | `oto-app/client/public/icon-512.png`; `oto-app/client/index.html:9` (`theme-color`) |
| Play-park shapes (posters, booth) | orange #F28E5F, pink #EEC5DE, lime #C1CE47, yellow #FAE55C, sky #89B4E1, mint #7FC7B3, ink **#1D1D1B** | `oto-app/client/public/oto-assets/shape-*.png` (sampled) |
| Booth wordmark (text) | #F38E60 / #E18FBD / #C2CE48, ink #141110; faces Benzin and Montserrat | `booth/src/components/OtoWordmark.tsx:14-17`, `:39`, `:55` |

The brand is warm and playful: a soft orange, a periwinkle indigo and a teal on the logo, and a
pastel family (pink, yellow, sky, lime, mint) with a near-black ink on the park's materials.

### 1.2 The till and the launcher (one shared look)

`launcher/src/index.css:11-15` says its tokens are the till's, copied verbatim, so staff moving
from the launcher into the till "should not see the brand change under them".

| Token | Value | Where |
|---|---|---|
| Page | cream hsl(32 56% 96%) = #FBF5EF | `pos/src/index.css:79`; `pos/index.html` theme-color |
| Text | warm brown-ink hsl(24 35% 17%) | `pos/src/index.css:80` |
| Primary (buttons, ring) | coral hsl(16 88% 55%) = **#F15D27** | `pos/src/index.css:91`, `:107` |
| Secondary | mint hsl(172 42% 88%) | `pos/src/index.css:94` |
| Muted text | hsl(26 16% 40%) | `pos/src/index.css:98` |
| Danger | hsl(0 72% 47%) | `pos/src/index.css:103` |
| Radius | 1rem (16 px) | `pos/src/index.css:121` |
| Type | Inter + 'Till Thai' (= Noto Sans Thai, from `packages/print/fonts`) | `pos/src/index.css:118`; `pos/src/fonts.css:149-170` |
| Favicon | solid #FF3C00 | `pos/public/favicon.svg:2` |

### 1.3 The HR app (where the BEO editor lives)

| Token | Value | Where |
|---|---|---|
| Kit | shadcn "new-york", Tailwind 3, CSS variables | `oto-app/components.json:3`; `oto-app/tailwind.config.ts` |
| Page | cool grey hsl(210 5% 98%) | `oto-app/client/src/index.css:58` |
| Text | hsl(210 6% 12%) | `index.css:59` |
| Primary | blue hsl(210 85% 42%) = **#1069C7** | `index.css:75` |
| Muted text | hsl(210 6% 35%) | `index.css:80` |
| Input border | hsl(210 5% 75%) | `index.css:85` |
| Danger | hsl(0 72% 45%) | `index.css:83` |
| Type | **Roboto** / Roboto Mono | `index.css:92-94`; `client/index.html:12` |
| Radius | .5rem; Tailwind lg 9 px, md 6 px, sm 3 px | `index.css:95`; `tailwind.config.ts:8-12` |
| Shadows | every shadow token at alpha 0 (fully flat) | `index.css:96-103` |
| Spacing | 4 px base | `index.css:105` |
| Dark mode | full `.dark` set; follows the account / device | `index.css:136-212`; `components/theme-provider.tsx:29-50`; `lib/platformTheme.ts` |
| A second token set in the same app | Inter + blue hsl(217 91% 48%) | `client/src_imports/oto-core/index.css:29`, `:46` |

Components (`oto-app/client/src/components/ui/`):
- **Button** `button.tsx:8-33`: radius md (6 px), 14 px / 500, default 36 px tall (`min-h-9`), small 32 px, icon 36 px; hover is a 3 % black overlay (`index.css:352-382`).
- **Input** `input.tsx:12`: 36 px tall (`h-9`), 1 px `--input` border, 16 px on phones and 14 px from `md` up.
- **Badge** `badge.tsx:8`: radius 6 px, 12 px / 600.
- **Dialog** `dialog.tsx:24`, `:55`: black 80 % scrim, `max-w-lg`, padding 24, radius 9 px.
- **Sheet** `sheet.tsx:24`, `:34`, `:42-43`: black 80 % scrim, slides from the right.
- **The BEO editor** opens in that sheet at `w-full sm:max-w-2xl` (672 px): `oto-app/client/src/pages/studio/events.tsx:3821`.
- **Icons**: lucide-react (`components/beo/beo-event-editor.tsx:79`).

The BEO editor's own look (`components/beo/beo-event-editor.tsx`):
- Four accordion sections, each a card with a 4 px coloured **left border** and a 5 % tint:
  pink Event Info (`:2442`), blue Food & Drinks (`:2786`), violet Entertainment & Program
  (`:3820`), amber Internal Notes (`:3927`).
- Section icons: CalendarDays pink-500 (`:2445`), UtensilsCrossed blue-500 (`:2789`),
  **Sparkles** violet-500 (`:3823`), MessageSquare amber-500 (`:3930`). Sparkles is also the
  AI Fill icon (`:2337`, `:4067`, `:4101`).
- The AI mark "From the chat" is an emerald pill at 10 px (`:165`).
- Footer: sticky, Archive icon, Cancel outline, Save in the blue primary (`:4020-4040`).
- In `components/beo/` the colour classes spread over amber, emerald, green, blue, sky, violet,
  purple, pink, orange, red, yellow, teal and indigo; `beo-event-editor.tsx` alone has 28 uses
  of `text-[10px]` and 83 of `text-xs`.

---

## 2. What to keep, what is weak

**Keep (recognisable):**
1. The **coral** the till and the launcher already use for actions. Staff see it every day on the
   till, and the BEO is where the party is later paid. It is the brand's own warm colour (logo O).
2. **Maria's four section colours**: pink, blue, purple, amber. They are already in the code as
   accents and she drew them as tinted, headed blocks (her drawing).
3. The **wordmark trio** (orange, indigo, teal) as the source of every accent below.
4. **Inter + Noto Sans Thai**: the till's faces, already shipped for the till and the printers.
5. **lucide** icons and the **4 px** spacing grid.

**Weak:**
1. **Two looks in one suite.** The HR app is cool grey, blue and Roboto; the till and launcher are
   cream, coral and Inter. The same party looks like two products in the BEO and at the till. The
   HR app even carries a second token set (`src_imports/oto-core/index.css`).
2. **Contrast.** Today's small chips fail: amber-600 on white 3.19:1, emerald-600 on its 10 %
   tint about 3.35:1, both at 10 px. The till's coral #F15D27 with white text is 3.31:1, which
   fails for button labels under 18.7 px bold.
3. **Field affordance.** On the pink tint, some fields are borderless (title, child, location)
   and others bordered (times), so typed values and labels look alike
   (`pics/before-editor-opened.png`).
4. **One colour, many meanings.** Amber = the Notes section, "Awaiting parent" and "+ EXTRA";
   emerald = the AI mark, "Always", "Set menu" and success; violet = Programme and "+ Add"
   chips; Sparkles = Programme and AI.
5. **Density for a tablet.** 36 px controls (under the 44 px touch target), 10 px labels, and a
   672 px sheet that leaves half a landscape tablet unused and forces a long scroll.
6. **Flat and heavy.** No elevation between sticky bars, sections and fields (all shadows
   alpha 0), while the scrim is a heavy black at 80 %. Left-border accent cards read as dated.

---

## 3. The palette for the redesign

Principle: **warm paper, white cards, ink text, one coral action.** Colour is spent on meaning:
four section tints, AI, allergy, status. Colour is never the only cue: every coloured thing also
has a label and an icon.

### 3.1 Neutrals

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `page` | **#F6F3EF** | the modal's backdrop behind cards (the till's cream, quieter so tints stay clean) | white on it 1.11 (cards lift by shadow, not by contrast) |
| `surface` | **#FFFFFF** | cards, inputs, header, footer | |
| `sunken` | **#FAF8F5** | read-only values ("From the POS"), table stripes | |
| `line` | **#E6E0D9** | dividers, card edges (decorative) | |
| `line-strong` | **#8C8279** | input and outline-button borders | 3.76 on white, 3.40 on page (meets 3:1 for controls) |
| `text` | **#1D1D1B** | values, titles (the park's ink) | 16.88 on white, 15.26 on page |
| `text-2` | **#4A433D** | field labels | 9.72 on white, 8.78 on page |
| `muted` | **#6B6259** | helper lines, sources, placeholders | 5.97 on white, 5.40 on page, 5.63 on sunken, 5.23 to 5.52 on every tint below |
| `disabled` | #A39A91 | disabled text only (exempt) | 2.77 |
| `scrim` | rgba(29, 29, 27, 0.48) | behind the full-width modal (today black 80 %) | |

### 3.2 Primary action: Oto coral, deepened

From the till's coral #F15D27 and the logo's O #F6A056, darkened until white text passes.

| Token | Hex | Use | Contrast |
|---|---|---|---|
| `primary` | **#C04F15** | Save, the one main button per view; focus ring | white on it **4.80** |
| `primary-hover` | **#9E4011** | hover; also coral **text** links and text buttons | white 6.57; as text 6.57 on white, 5.94 on page |
| `primary-pressed` | **#84350E** | pressed | white 8.41 |
| `primary-tint` | **#FFF0E8** | selected rows, chosen options | |
| `on-primary-tint` | **#84350E** | text on the tint | **7.56** |

Do not put `primary` #C04F15 as small text on the page (4.34); use `primary-hover` for text.
Focus: 2 px `primary` ring with a 2 px white gap (4.80 against white).

### 3.3 Semantic

| Role | Tint (background) | Mid (icon, border) | Text on tint | Ratios |
|---|---|---|---|---|
| Success ("Deposit paid", ticks) | **#E8F6EE** | **#2E9A5C** | **#146C3E** | text 5.81 on tint, 6.47 on white; mid 3.56 on white |
| Warning ("Unsaved changes", "Choice not made yet") | **#FFF0E0** | **#D47410** | **#8A3F00** | text 6.73 on tint, 7.52 on white; mid 3.33 |
| Danger (errors, delete) | **#FEF3F2** | **#B42318** | **#B42318** | text 6.05 on tint, 6.57 on white |
| Info ("From the POS", read-only notes) | **#EEF2F8** | **#64799A** | **#34496A** | text 8.10 on tint, 8.59 on sunken; mid 4.43 |

Warning is orange (hue 27), the Notes section is yellow-amber (hue 44 to 47): different hue and
always with a triangle icon. Delete buttons are outline (danger text and border on white), never
a solid red fill: solid red belongs to the allergy alone.

### 3.4 Section accents (Maria's four, harmonised)

Each section has a **tint** (header band and section-tab background), a **mid** (the icon, the
active tab's underline, the border of the section's chips) and a **dark** (title and any text on
the tint).

| Section | Tint | Mid | Dark | Dark on tint | Dark on white | Mid on tint / white | Muted on tint |
|---|---|---|---|---|---|---|---|
| **Event Info** (pink, from the park's pink #E18FBD) | **#FCEEF5** | **#C23E82** | **#7A1D4E** | **8.84** | 9.94 | 4.34 / 4.88 | 5.31 |
| **Food & Drinks** (blue, from the park's sky #89B4E1) | **#EAF3FC** | **#2C78C2** | **#0E3F6E** | **9.58** | 10.74 | 4.09 / 4.59 | 5.32 |
| **Programme** (purple, from the logo's indigo #7378B7, moved to violet so it never meets the blue) | **#F2EEFB** | **#7A5CC8** | **#43287E** | **9.98** | 11.39 | 4.39 / 5.01 | 5.23 |
| **Notes** (amber, from the park's yellow #FAE55C) | **#FFF6D6** | **#A87800** | **#5C4300** | **8.59** | 9.30 | 3.63 / 3.92 | 5.52 |

Ink #1D1D1B on any tint is 15 or more. Every mid passes 3:1 for icons and borders.

How a section shows its colour (no left-border accents):
- A **header band** in the tint, 56 px, with a white rounded-square icon tile (the icon in the
  mid) and the title in the dark.
- The card body is **white**; fields sit on white, so the tint never lowers input contrast.
- The **section tab** in the modal header: active = tint fill, dark text, 3 px mid underline.

The four tints are close in lightness (relative luminance 0.870 to 0.920), so sections are told
apart by title, icon and position first, colour second.

### 3.5 AI suggested (the wordmark's teal, used only for AI)

| Part | Hex | Ratio |
|---|---|---|
| Field fill | **#E4F5F3** | |
| Field border: **1.5 px dashed** | **#1A8A84** | 3.72 on the fill, 4.19 on white |
| Text on the fill | **#0B524E** | **8.00** on the fill, 9.01 on white |
| "AI" tag: white text on a solid pill, with the Sparkles icon | **#0F6B66** | white **6.33** |

Rules:
- The **dashed border** is used for AI and nothing else. Once a person checks the value it turns
  into the normal solid input and the tag goes away.
- **Sparkles** is reserved for AI. Programme gets its own icon (section 5).
- Teal is in none of the four sections. It is close in hue to success green, but success is never
  dashed and always has a check icon.

### 3.6 Allergy alert (cannot be mistaken for a section)

| Part | Hex | Ratio |
|---|---|---|
| Band: white text on a **solid** fill, OctagonAlert icon, the word "Allergy" | **#9B1B12** | white **8.21** |
| Body | **#FFF1EF** | |
| Text in the body | **#7A1209** | **9.95** |
| Border: 2 px solid | **#9B1B12** | 8.21 against white |

Rules:
- Only three things in the product are solid colour with white text: the **coral** primary
  button, the teal **AI** tag and the **red allergy band**. A section is never a solid fill.
- The allergy band against the coral: different hue (4 against 20), darker (luminance ratio
  1.71), and always with the octagon icon and the word "Allergy".
- The allergy band against the pink Event Info: pink only ever appears pale (tint) or as a small
  icon; red appears solid and full width.
- Example (invented party): "Allergy · Peanuts: one child. No nuts at the kids' table."

### 3.7 Quick token list (for the artboards)

```
page #F6F3EF  surface #FFFFFF  sunken #FAF8F5  line #E6E0D9  line-strong #8C8279
text #1D1D1B  text-2 #4A433D  muted #6B6259  disabled #A39A91  scrim rgba(29,29,27,.48)
primary #C04F15  primary-hover #9E4011  primary-pressed #84350E  primary-tint #FFF0E8  on-primary-tint #84350E
success #E8F6EE / #2E9A5C / #146C3E   warning #FFF0E0 / #D47410 / #8A3F00
danger  #FEF3F2 / #B42318 / #B42318   info    #EEF2F8 / #64799A / #34496A
event   #FCEEF5 / #C23E82 / #7A1D4E   food    #EAF3FC / #2C78C2 / #0E3F6E
program #F2EEFB / #7A5CC8 / #43287E   notes   #FFF6D6 / #A87800 / #5C4300
ai      fill #E4F5F3, dashed #1A8A84, text #0B524E, tag #0F6B66
allergy band #9B1B12, body #FFF1EF, text #7A1209, border #9B1B12
```

Dark mode: the HR app follows the account's theme. The tokens above are named by role so a dark
set can be drawn after the light design is approved; it is not part of this proposal.

---

## 4. Type

**Pairing (Google Fonts, Thai-ready):**
- **Prompt** 500 / 600 for the modal title, section titles and the big figures' labels only. It
  is a geometric sans with Thai and Latin, round like the wordmark's O and o, and common in Thai
  interfaces, so Thai titles keep the same voice later.
- **Inter** 400 to 700 for everything else: the suite's face (till, launcher), very legible at
  13 to 16 px, with tabular figures for times, counts and money
  (`font-variant-numeric: tabular-nums`).
- **Noto Sans Thai** as Inter's Thai fallback: the till already draws Thai with it, and the
  printers carry it (`packages/print/fonts`). Stack: `Inter, "Noto Sans Thai", system-ui, sans-serif`.

Artboard link:
`https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Prompt:wght@500;600&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap`

**Scale (tablet first; desktop uses the same values):**

| Token | Face | Size / line height | Weight | Use |
|---|---|---|---|---|
| `title-xl` | Prompt | 24 / 32 | 600 | modal header: "ZZ TEST Mila turns 6" |
| `title-l` | Prompt | 20 / 28 | 600 | section titles: "Food & Drinks" |
| `title-m` | Inter | 16 / 24 | 600 | part titles: "Kids' set menu", "Bar" |
| `figure` | Inter | 20 / 26 | 600, tabular | summary strip: "12 kids", "9,850 baht" |
| `body` | Inter | 15 / 22 | 400 | text and read-only values |
| `input` | Inter | 16 / 24 | 500 | typed values (16 px stops an iPad zooming on focus) |
| `time` | Inter | 15 / 20 | 600, tabular | times in programme and menu rows: "14:45" |
| `label` | Inter | 13 / 18 | 600 | field labels, sentence case, in `text-2` |
| `meta` | Inter | 13 / 18 | 400 | helper lines and sources ("From the POS"), in `muted` |
| `chip` | Inter | 12 / 16 | 600 | status chips, the AI tag; the smallest size anywhere |

Rules:
- Nothing under 12 px (today: 10 px in 28 places).
- No all-caps labels. If an overline is needed, 12 / 16 600 with +0.04 em, once per section.
- Counts and times right-aligned in tabular figures, so "× 3" and "14:45" line up.
- Thai lines get +4 px line height (`:lang(th)`) for stacked vowels and tone marks.

---

## 5. Shape, elevation, spacing, icons

- **Radius:** modal 20 px (desktop; full screen on a tablet, no radius); section cards 16 px (the
  till's 1 rem); buttons 12 px; inputs 10 px; chips fully round.
- **Elevation** (replacing today's alpha-0 shadows):
  - cards: 1 px `line` and `0 1px 2px rgba(29,29,27,.06)`;
  - sticky header and footer once the body scrolls: `0 4px 12px -6px rgba(29,29,27,.14)` and a
    1 px `line`;
  - the modal: `0 24px 64px -16px rgba(29,29,27,.35)`.
- **Spacing:** 4 px grid; 8 / 12 / 16 / 24 / 32. Section padding 20 px on a tablet, 24 px on a
  desktop; 16 px between sections; 12 px between fields in a row; 16 px between rows.
- **Touch:** every control 44 px tall on tablet boards (today 36 px); icon buttons 44 × 44;
  count steppers with 44 px minus and plus.
- **Icons:** lucide style: 24 viewBox, 1.75 stroke, round caps and joins; 20 px in headers,
  16 to 18 px inline; drawn as inline stroke SVG on the boards.

  | Meaning | lucide icon |
  |---|---|
  | Event Info | `calendar-heart` |
  | Food & Drinks | `utensils-crossed` (kept) |
  | Programme | `party-popper` (Sparkles leaves this section) |
  | Notes | `sticky-note` |
  | AI suggested | `sparkles` (AI only) |
  | Allergy | `octagon-alert` |
  | From the POS (read-only) | `lock` |
  | Print | `printer` |
  | Done | `circle-check` |

## 6. How the parts look (for the boards)

- **Primary button:** coral fill, white Inter 15 / 600, 44 px, radius 12. One per view.
- **Secondary button:** white, 1 px `line-strong`, ink text. **Ghost:** `text-2`, no border.
  **Delete:** white, danger text and 1 px danger border.
- **Input:** white, 1 px `line-strong`, radius 10, 44 px, value 16 / 500 ink, label above in
  `label`. Focus: 2 px coral ring. **Read-only from the POS:** `sunken` fill, no border, lock
  icon and "From the POS" in `meta`.
- **Chips:** round, 12 / 600, 28 px tall; semantic tint with its text colour and an icon. Money
  chips: "Deposit 3,000 baht paid 23 Nov" (success), "Still to pay 9,850 baht" (ink on
  `sunken`, from the POS).
- **Section card:** white, radius 16, the tinted 56 px header band (icon tile, title, right side:
  "2 to check" with the AI tag, or a success tick).
- **Modal header:** white; the party name in `title-xl`; one line of meta ("Sat 12 Dec 2026 ·
  14:00 to 17:00 · Party Room A · OTO Central Floresta"); the key chips (allergy, deposit,
  still to pay, AI to check); the section tabs; Print and More on the right; Close (44 px).
- **Footer:** sticky white bar; "Saved 15:42" or the warning chip "Unsaved changes" on the left;
  Cancel and Save on the right.
- **Staff BEO print:** the print's colours wait for Maria's reference picture. Until then the
  boards use the section darks for block titles and the tints for title bands, and print the
  allergy as a black-bordered box with the word "Allergy", so it reads on a mono printer too.
