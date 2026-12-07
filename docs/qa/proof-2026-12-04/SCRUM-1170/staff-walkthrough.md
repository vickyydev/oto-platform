# Staff walkthrough staging proof

7 December 2026. The team’s walkthrough was replayed with invented Central
Floresta parties. The BEO used the event’s branch catalogue, preserved included
portions and paid extras, and saved the timed preparation in Programme.

## Saved draft

| Check | Verified result |
| --- | --- |
| Event and serving times | After School Birthday Package, 7 children and 11 adults. Set up by 16:00, bar at 16:30, adults at 16:45, children at 17:00. |
| Children’s package portions | Two Margherita pizzas and one fruit skewer saved in the set. The review showed the package defaults beside the confirmed amounts. |
| Adults and bar | The included fruit skewer and the separate paid one both saved. Cheese platter remained unpriced. The three included drinks stayed on the bar list with the no-ice instruction. |
| Programme | The 17:30 catalogue show kept its characters and after-show instructions. The 18:05 room prep was saved as an unbilled activity. Neon party was a catalogue show at 18:15, followed by honey cake at 19:00 with its timing note. |
| Staff BEO | The generated document showed those service times, activities, staff instructions, food and pending platter. |

The three fresh reads each passed the same 30 checks and saved the same values.
The first draft was reopened and the same confirmation applied again. Its saved
entries and amounts stayed the same. The review took 9.8, 6.7 and 7.1 seconds.

[Review](../../jira-comments/attachments/SCRUM-1170/1170-walkthrough-review.png) ·
[Saved Food & Drinks](../../jira-comments/attachments/SCRUM-1170/1170-walkthrough-food.png) ·
[Saved Programme](../../jira-comments/attachments/SCRUM-1170/1170-walkthrough-programme.png) ·
[Staff BEO](../../jira-comments/attachments/SCRUM-1170/1170-walkthrough-staff-beo.png)

## Quote

The 11-adult draft retained 11 guests. The POS asked for an extra-adult
price because the package includes 10 adults. A separate 10-adult copy
exercised the quote without changing branch settings. It passed 36 of 36
checks. Its unpaid quote was ฿23,882 and contained one charge for each show,
one for the cake, and the agreed paid food. It excluded the pending platter,
included portions and unselected room charge. The reported deposit stayed a
claim for staff to check at the POS. The POS showed zero received on the test.

[Unpaid POS quote](../../jira-comments/attachments/SCRUM-1170/1170-walkthrough-quote.png)

## Release

Render reported revision `da4a165b0bcff6ec86ef0aba4890d04688f800d0` live at
15:48 Bangkok on deployment `dep-dcb743u8bjmc73cek3hg`. The local app
build, 40 reader checks and 15 approval checks passed. The app migration
applied on a fresh local database and a second run reported it up to date.
The staging deploy was triggered directly after those local checks.

The confirmation was silent about Fish & Chips. Review labels it as a
package default. Some foods and drinks use typed entries where the review
found no catalogue code. The Staff BEO can repeat the quoted figures in
Notes when the message gives the total, balance and deposit together.


The nine English, Russian and Thai confirmations passed 84 review checks.
Two invented conversations pasted into AI Fill passed five further review
checks, including leaving an unanswered drinks time blank. The linked inbox
route was exercised locally. Staging cleanup deleted all nine invented
parties and each read back as 404. The proof used the read-only quote and
downloaded the staff document for inspection. No payment, message or print
job was created. [Saved check results](staff-walkthrough.json)
