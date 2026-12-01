# Band design, 1 December 2026 (SCRUM-1109)

The owner, at the park after the first real bands printed: "we should have customer
name or some reference for Adults and kids bands like K or A along with the timings
and QR, a customer name, ticket plan, time, more details in a formatted way would
look great." The lead's decisions D1-D9 are in the ticket.

The same evening, after seeing the previews: **"remove the name and nanny name an tel
number."** That replaces D2 and part of D5: no band prints a name, a reference in a
name's place, the nanny's name or the adult's phone number. This is how it is built.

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

Kids band, typical                      Adult band (member or walk-in alike)
```
+-------------------------+             +-------------------------+
|#########################|             |#########################|
|##########  K  ##########|  mark       |##########  A  ##########|
|#########################|  (80 bold)  |#########################|
|                         |             |                         |
|      2 Hours Play       |  plan 20    |      2 Hours Play       |
|          1 Dec          |  date 20    |          1 Dec          |
|     14:05 – 16:05       |  time 28 b  |     14:05 – 16:05       |
|                         |             |                         |
|       [DROP-OFF]        |  badge      |                         |
| +---------------------+ |             |                         |
| |/!\ ALLERGY: Peanuts | |  allergy    |                         |
| +---------------------+ |             |                         |
|     Jungle Birthday     |  party      |                         |
|       Vegetarian        |  diet       |                         |
|                         |             |                         |
|       ##########        |             |       ##########        |
|       ## QR  ###        |  QR 4 dots  |       ## QR  ###        |
|       ##########        |  a module   |       ##########        |
|       ##########        |  (116 dots) |       ##########        |
|        T1-D4DQD2        |  short code |        T1-D4DQD3        |
|          SCAN           |             |          SCAN           |
|                         |             |                         |
|   (white to 640 dots)   |             |                         |
+-------------------------+             +-------------------------+
```

Order (D5, as changed): mark, plan, date and time, then the safety lines (badge,
allergy, party and diet), then the QR, the short code and SCAN. No name line of any
kind: the K or A block is followed directly by the plan, and the short code under the
QR is the band's only reference. Everything is centred so the text lines up with the
QR under it; the allergy box keeps its frame and warning triangle. No logo, no rule,
no decoration (D9).

## No name, no nanny's name, no number (the owner, 1 December, evening)

- **No name on any band**, kids or adult: not the child's, the member's or the
  booking's, not an event band's child or parent, and no "Ref PI1-000039" in a name's
  place (the receipt-number line built earlier the same day is gone).
- **No nanny's name** ("Nanny: ..."). The care badge (NANNY, DROP-OFF) stays: he named
  the nanny's name, not the badge.
- **No phone line** ("Tel ...") on the kids band. This reverses SCRUM-762 (the adult's
  number on the kids band, asked by the park on 30 October) on the owner's word.

How it holds everywhere:

- **The renderer** (`buildBand`, `@oto/print`) draws none of them, whatever a document
  or a template says. A document queued on a box's disk before this still carries
  `holderName`, `assignedNannyName` or `guardianPhone`; they are read by nothing.
- **The composers** (`saleBandDocument` and `eventBandDocument`, `@oto/shared`) no longer
  send them, so every band the platform composes (till sale, kiosk, booking, drop-off and
  check-in, extension, reprint, event and party) reaches a box without them. Nothing else
  reads them from a band document: the gate reads the bands copy, the food counter and the
  kitchen read the band holder from the database (`bandHolderOfSale`, the wallet scan),
  and a reprint composes the document again.
- **The template editor** offers no "Holder name" or "Assigned nanny name" toggle on a band
  any more (both removed from the band types' applicable fields in `@oto/shared`,
  `@oto/print` and the Console's list); kitchen and bar tickets keep "Holder name". No
  template key was added or removed from the schema, so an older box's strict parse is
  unaffected.
- **Saved templates**: migration 0143 takes the `holderName` and `assignedNannyName` keys
  off every live kids and adult band template and bumps its version, so every box pulls
  it. Every release reads a missing key as off. The renderer's seed, the db seed and a new
  branch's default rows carry neither key. (0143 replaces, before it left the branch, an
  earlier 0143 that had turned the adult band's name on.)
- Still carried, read by nothing on paper: `customerPhone` and each band's `nannyName` and
  `childName` in the sale's print snapshot, and the event check-in's child and parent
  names. Kept so the box and the platform keep writing the same snapshot, and so a
  reversal would be one line.

## Old boxes keep today's layout, without the name, the nanny's name and the number

The bitmap is drawn on the BOX: the platform answers `GET /box/v1/print-jobs/:id/document`
with `{ kind, data }` and the box's own `@oto/print` renders it (the virtual box inside
the api and the Console preview render on the platform). So the park's counter Pis print
the new design only after a box release is installed on them.

Until then they keep printing today's layout (the time still wraps after "valid until"),
and from the staging deploy on:

- **every band the platform composes** reaches them with no name, no nanny's name and no
  number, so their old renderer prints none of them: kids bands lose the child's name
  and the "Tel" line, nanny bands the "Nanny:" line, and an adult band loses the
  member's name wherever its template had "Holder name" on (the park's seeded rows had
  it off, so most adult bands print as before);
- **a band a box composes itself while its internet is down** still has the old composer
  behind it. Its name and nanny lines go once the box pulls the templates 0143 changed
  (at its next heartbeat); the adult's number on such an offline kids band is not a
  template toggle on an old box and goes only with the box release;
- the new fields (`plan`, `date`, `timeRange`) are ignored by an old renderer
  (`readPlatformPrintDocument` passes `data` through unchecked); the old fields
  (`duration`, `startEndTime`, `partyName`, ...) keep exactly today's content.

The new lines ride existing toggles, because the box parses templates with a STRICT
schema (`PrintTemplateFieldsSchema.strict()`, `adoptTemplates`) and a new key in a saved
row would make an old box drop the whole template: plan on "Ticket plan / duration", date
and time on "Date and start–end time". Every saved row already has those on (D8).

A new box given an old document (a job queued on its disk before the update) draws the
old fields in the new layout: `startEndTime` as the time line and `duration` split at
" · " onto lines of its own, so nothing wraps there either. Any name, nanny or number in
it is not drawn.

## The data, line by line

| Line | BandData field | Till sale, drop-off check-in, extension, reprint (`saleBandDocument`) | Event or party (`eventBandDocument`) |
|---|---|---|---|
| K / A | none: the printout's kind | `kids_wristband` / `adult_wristband` | same |
| plan | `plan` (new) | the ticket package's name as sold (`SalePrintLine.packageName`, new), else the stay label; "+ 1 hour" after an Add time | the event's title |
| date | `date` (new) | "1 Dec": the sale's day in the branch's zone | the attendance day |
| time | `timeRange` (new) | "14:05 – 16:05": sale close to valid-until (with paid extra time); "From 14:05" when the ticket has no stay hours | the event's start – end |
| safety | unchanged | badge, allergy, diet | allergy, diet |
| party | `partyName` | unchanged | the event title is already the plan, so it is not printed twice |
| name, nanny, phone | `holderName`, `assignedNannyName`, `guardianPhone` | not sent, not printed | not sent, not printed |

`packageName` is read from `catalog.ticket_package` by the platform (`salePrintSnapshotOf`)
and from the box's cached catalogue offline (`offlineLedgerLines`), so a band printed by
a counter with no internet reads the same.

## Fit (D6)

`buildBand` lays the band out against the window before handing it over. If it is too
tall it gives up one thing at a time, only as far as it has to, and says so in the job's
overflow notes:

1. the party and diet lines;
2. the ticket plan;
3. the date line;
4. the mark's size: a 48-dot letter with 4/2 pads instead of 80 with 8/6, still a K or an
   A in a black block across the band (about 35 dots);
5. the white between the groups: 4 dots instead of 8 and 10.

Never the mark itself, the time, the safety lines or the QR; the QR stays at 4 dots a
module. Anything still too tall is reported by the layout as today.

Headroom, measured at 200 x 640 with the same allergy text through both builders: today's
band (main) fits 174 characters of allergy and medical text with the adult's number, 161
with a DROP-OFF badge; this band fits 161 and 153. The review's floor (140 with the
number in the document, 130 with DROP-OFF) is pinned by tests. Typical bands use about
330 to 390 dots of the 640.

## Tests

- `packages/print`: the order on the band; the K or A block, full and compact; a document
  carrying a name, nanny, number and receipt number printing none of them, with the seed,
  with no template and with a row saved with the old toggles on; the care badge kept; the
  time line never wrapping; a long plan shortened on one line; old documents; an event
  band; the fullest kids band fitting with the QR intact at 4 dots and reading back; each
  of the five fit steps at the length that needs it, in order; 140 / 130 characters of
  allergy at the park's window; saved templates without new keys; fixtures re-recorded and
  looked at.
- `packages/shared`: the composer sends no name, nanny, number or reference for a sale, a
  nanny child, a walk-in, a member, an extension or an event; the plan, day and window;
  `bandDayLabel`.
- `apps/api`: the platform document of a sale, drop-off, nanny, check-in, event and reprint
  band carries no name, nanny or number; the box's and the platform's band documents for
  one offline sale are equal; existing band and print tests.
- `packages/box-agent`: the offline sale's band documents carry no number or name.
- `packages/db`: migration 0143 takes both keys off live band rows, bumps their version,
  leaves tickets and archived rows alone, and is a no-op when run again.

Previews: `docs/qa/proof-2026-12-01/SCRUM-1109/`, rendered by the renderer's own path
(build, layout, render: the bitmap the TSPL emitter sends), placed in the 200 x 640 window
with a 1-dot outline marking the window's edge (the outline is the picture's, not the
band's), scaled 3x. Synthetic names, numbers and codes only (codes minted with a made-up
preview key).

- `kids-typical.png`, `adult-member.png`, `adult-walkin.png`: the shared composer's own
  output (`saleBandDocument`) for a synthetic sale at 14:05 on 1 Dec of a "2 Hours Play"
  ticket, with and without a member, with a synthetic number typed at the counter. The two
  adult bands are now the same paper: neither prints a name or the receipt number;
- `kids-full.png`: the ceiling, every safety line at once (NANNY badge, allergy, party,
  diet) with a long plan, from a document that also carries a long name, a nanny's name
  and a number, none of which prints: 568 of 640 dots, nothing given up, the QR at 4
  dots a module;
- `before-kids.png`, `before-adult.png`: what the park's current Pis print from the same
  sale's documents after the staging deploy and before the box release: today's builder,
  the templates as 0143 leaves them. Today's layout, the time still breaking after
  "valid until", and no name, nanny or number.
