# SCRUM-1096 D5: the Day-of view, the print and the calendar preview read the one list, looked at locally

2 December 2026. Not a staging proof. The pictures show the HR app's own Events page, the BEO record
and the Day-of view, built for the browser (esbuild) with the app's own style sheet (Tailwind) and the
record's fonts, shown in Chrome. Every answer was local and invented: the ZZ TEST Mila party, made by
the server's own builder of the one list (`buildBeoProgramme`). Nothing was sent anywhere. The Staff
BEO was made by the server's own paper (`beoPdfHtml`) for the same invented party and drawn in Chrome.
See PART_ROUTES.md section 18.

The party in every picture has these rows: 13:30 Setup ready (ticked), 14:00 Guests arrive with the
words "photo zone, free play" (ticked), 14:30 Drinks, 14:45 Kids' menu served, 15:00 Magician (Outside
company, ZZ Host A), 15:30 Adults' menu served, 15:45 ZZ TEST Bubble Show (on the POS bill, ZZ Host B),
16:00 Cake moment (Own cake: Candles), 16:00 "Birthday cake" (an older typed row that repeats the
cake moment) and 17:00 Party ends. It also has an older Activities text.

| Picture | What it shows |
|---|---|
| `wide-1-programme-part.png` | 1440 × 900: the record's Programme part, ten moments in time order |
| `wide-2-programme-window.png` | The Programme window (1088 × 868) on the same list |
| `wide-3-day-of.png` | More, then "Day-of view": the sheet (448 wide) over the record. The header has no Activities line |
| `wide-4-day-of-timeline.png` | The Day-of timeline: the record's ten rows in the record's order. The words on Guests arrive, the Magician's note, outside company and person. The ticks of before kept (Setup ready, Guests arrive). Hide (an eye) on rows the BEO makes and on activities, but not on the start. Remove (a bin) only on the typed row, which is marked "Looks like a repeat of "Cake moment"". Party ends has no tick |
| `wide-5-day-of-timeline-end.png` | The end of the timeline: Add Step, then the older Activities text read-only under "From older boxes" ("Still printed") |
| `wide-6-calendar-preview.png` | The calendar's chip opens the preview. It lists the programme's rows where the Activities text was |
| `upright-1-programme-part.png`, `upright-2-programme-window.png`, `upright-4-day-of-timeline.png` | 820 × 1180: the part, the window (788 × 1148) and the Day-of timeline |
| `phone-1-programme-part.png`, `phone-4-day-of-timeline.png`, `phone-5-day-of-timeline-end.png`, `phone-6-calendar-preview.png` | 390 × 844: the phone's Programme part, the Day-of view at full width and the calendar preview |
| `print-staff-beo.png` | The Staff BEO for the same party. Its Programme has one row per moment, the same ten rows. The older Activities text is still printed under Entertainment (D36 A) |

Fixed after looking: on the Day-of view, the tick of a row that cannot be hidden there (Guests arrive,
whose time is the party's start) kept its own column, in line with the others.

Seen and left as they were (these were here before this change): a typed row's time on the Day-of view
shows as "16:00" in its time box, where the other rows show "4:00 PM". "NOW" marks the row nearest the
laptop's clock, whatever the party's date. At 390 wide, the Setup Plan's "Ready by" badge touches its
"Mark Done".
