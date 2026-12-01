# Band design, 1 December 2026 (SCRUM-1109)

The owner, at the park after the first real bands printed: "we should have customer
name or some reference for Adults and kids bands like K or A along with the timings
and QR, a customer name, ticket plan, time, more details in a formatted way would
look great." The lead's decisions D1-D9 are in the ticket. This is how they are built.

## The stock

25 mm x 246 mm band, black mark, white window 25 x 80 mm at 203 dpi: 200 dots across,
640 dots along. The band template keeps its 6-dot side padding, so every line has
188 dots. Printer 4B-2082A, TSPL2, `printOffsetMm 50`, `printLengthMm 80`.

## Why the time wrapped (SCRUM-1108 "band time wraps")

The sale composer (`saleBandDocument`, `@oto/shared`) sends one string,
`duration = "2 Hours Play · valid until 16:05"`, and the template drew it on one
18-dot bold line joined to `startEndTime` with " · ". Measured with the renderer's
own shaper, "2 hours · valid until 16:05" is 222 dots at 18 bold, on a 188-dot line,
so the layout broke it at a space: "2 Hours Play · valid" / "until 16:05", or
"2 hours · valid until" / "16:05". Nothing measured the time as a unit.

The fix: the time is its own line, "14:05 – 16:05", drawn by a one-line fitter that
picks the largest size the line fits at (28 bold down to 16) and never hands the
text to the wrapper. "14:05 – 16:05" is 172 dots at 28 bold, so it prints at 28.

## The layout (true proportions: 1 column = 8 dots, 1 row = 16 dots; 25 x 40)

Kids band, typical                      Adult band, member / walk-in
```
+-------------------------+             +-------------------------+
|#########################|             |#########################|
|##########  K  ##########|  mark       |##########  A  ##########|
|#########################|  (80 bold)  |#########################|
|                         |             |                         |
|          Mali           |  name 30    |       Khun Ploy         |  or  "Ref PI1-000039"
|      2 Hours Play       |  plan 20    |      2 Hours Play       |
|          1 Dec          |  date 20    |          1 Dec          |
|     14:05 – 16:05       |  time 28 b  |     14:05 – 16:05       |
|                         |             |                         |
|       [DROP-OFF]        |  badge      |                         |
| +---------------------+ |             |                         |
| |/!\ ALLERGY: Peanuts | |  allergy    |                         |
| +---------------------+ |             |                         |
|   Tel +66 81 234 5678   |  phone      |                         |
|       Nanny: Fon        |  nanny      |                         |
|     Jungle Birthday     |  party      |                         |
|       Vegetarian        |  diet       |                         |
|                         |             |                         |
|       ##########        |             |       ##########        |
|       ## QR  ###        |  QR 4 dots  |       ## QR  ###        |
|       ##########        |  a module   |       ##########        |
|       ##########        |  (116 dots) |       ##########        |
|        T1-A7K3M1        |  short code |        T1-B8N4P2        |
|          SCAN           |             |          SCAN           |
|                         |             |                         |
|   (white to 640 dots)   |             |                         |
+-------------------------+             +-------------------------+
```

Order (D5): mark, name, plan, date and time, then safety lines (badge, allergy,
phone, nanny, party and diet), then the QR, the short code and SCAN. Everything is
centred so the text lines up with the QR under it; the allergy box keeps its frame
and warning triangle. No logo, no rule, no decoration (D9).

## The data, line by line

| Line | BandData field | Till sale, drop-off check-in, extension, reprint (`saleBandDocument`) | Event or party (`eventBandDocument`) |
|---|---|---|---|
| K / A | none: the printout's kind | `kids_wristband` / `adult_wristband` | same |
| name | `holderName` | kid: the child's name; adult: the member's name (`printedMemberName`) | kid: the child; adult: the parent, else "<child> (parent)" |
| reference | `reference` (new) | the receipt number, printed "Ref PI1-000039" only when there is no name | none (an event band always has a name) |
| plan | `plan` (new) | the ticket package's name as sold (`SalePrintLine.packageName`, new), else the stay label; "+ 1 hour" after an Add time | the event's title |
| date | `date` (new) | "1 Dec": the sale's day in the branch's zone | the attendance day |
| time | `timeRange` (new) | "14:05 – 16:05": sale close to valid-until (with paid extra time); "From 14:05" when the ticket has no stay hours | the event's start – end |
| safety | unchanged | badge, nanny, phone (SCRUM-762), allergy, diet | allergy, diet |
| party | `partyName` | unchanged | the event title is already the plan, so it is not printed twice |

`packageName` is read from `catalog.ticket_package` by the platform (`salePrintSnapshotOf`)
and from the box's cached catalogue offline (`offlineLedgerLines`), so a band printed by
a counter with no internet reads the same.

## Old boxes keep printing today's band, to the byte

The bitmap is drawn on the BOX: the platform answers `GET /box/v1/print-jobs/:id/document`
with `{ kind, data }` and the box's own `@oto/print` renders it (the virtual box inside
the api and the Console preview render on the platform). So the park's counter Pis print
the new design only after a box release is installed on them.

Until then nothing an old box prints changes, because:
- the existing fields (`holderName`, `duration`, `startEndTime`, `partyName`...) keep
  exactly today's content; the new design reads new fields (`plan`, `date`,
  `timeRange`, `reference`) that an old box's renderer ignores (`readPlatformPrintDocument`
  passes `data` through unchecked);
- no template field key is added. The box parses templates with a STRICT schema
  (`PrintTemplateFieldsSchema.strict()`, `adoptTemplates`), so a new key in a saved row
  would make an old box drop the whole template. The new lines ride existing toggles:
  name and reference on "Holder name", plan on "Play duration", date and time on
  "Start–end time". Every saved row already has those on, so the new lines are on (D8).

A new box given an old document (a job queued on its disk before the update) draws the
old fields in the new layout: `startEndTime` as the time line and `duration` split at
" · " onto lines of its own, so nothing wraps there either.

## The adult band's name (D2, D8)

The prototype's seed had `holderName: false` on the adult band, and staging's rows
were seeded from it. Turned on by default from now: the renderer's seed, the db seed, the till's
local seed, and a forward-only data migration (0143) that sets `holderName` on every live
`adult_wristband` row that has it off and bumps its version, so the config bundle's
hash moves and every box pulls it. The toggle stays editable.

## Fit (D6)

`buildBand` lays the band out against the window before handing it over. If it is too
tall it drops party and diet first, then the plan, and says so in the job's overflow
notes. Never the mark, the name, the time, the allergy block or the QR; the QR stays at
4 dots a module. Anything still too tall is reported by the layout as today.

## Tests

- `packages/print`: the band at 200 x 640 for a short and a very long name (one line,
  ellipsis), a member and a walk-in adult (reference), an event band, the fullest kids
  band (allergy + phone + nanny + badge + party + diet) fitting with the QR intact at 4
  dots and reading back, the time line never wrapping, the drop order, old documents,
  saved templates without new keys; fixtures re-recorded and looked at.
- `packages/shared`: the composer's new fields for a sale, a walk-in, an extension and
  an event; `bandDayLabel`.
- `apps/api`: the platform document of a sale band carries plan, date, time and
  reference; existing band and print tests.
- `packages/db`: migration 0143 turns the adult name on, leaves other rows alone, is a
  no-op when run again.

Previews: `docs/qa/proof-2026-12-01/SCRUM-1109/`, rendered by the renderer's own
path (`renderJob`: build, layout, render: the bitmap the TSPL emitter sends), placed in
the 200 x 640 window with a 1-dot outline marking the window's edge (the outline is the
picture's, not the band's), scaled 3x. Synthetic names, numbers and codes only (codes
signed with a made-up preview key).

- `kids-typical.png`, `adult-member.png`, `adult-walkin.png`: the data is the shared
  composer's own output (`saleBandDocument`) for a synthetic sale at 14:05 on 1 Dec of a
  "2 Hours Play" ticket, with and without a member;
- `kids-full.png`: the ceiling the layout must fit, every safety line at once (badge,
  allergy, the adult's number, nanny, party, diet) with a long name and a long plan:
  615 of 640 dots, nothing dropped, the QR at 4 dots a module;
- `before-kids.png`, `before-adult.png`: origin/main's band template and seed (adult
  name off) fed the same sale's old fields: the time breaks after "valid until" and the
  adult band has no name.
