# BEO manual walkthrough checkpoint

7 December 2026. The park team's 17-minute 19-second recording shows the new-party steps in HR at Central Floresta. The separate event plan describes the intended party. The recording demonstrates where staff put details, how they handle incomplete fields and what they check in the Staff BEO. The walkthrough itself leaves some sample fields incomplete. It also uses manual workarounds where an exact entry is hard to make.

## Manual workflow and AI Fill acceptance

| Video time | Staff workflow | What the filled BEO must show |
| --- | --- | --- |
| 00:00–01:05 | In Event, pick the After School Birthday Package and enter the party basics. | Keep the booked branch, exact package, child and age, room, guest counts and party times in Event. Distinguish the package capacity from the actual headcount. Keep any staff or contact assignments that the input leaves unspecified. |
| 01:05–04:18 | Work through Allergy and kitchen notes and Kids’ set menu. Set kids’ service to 17:00. Type the three included adult dishes into a kitchen note. | Keep allergy status unknown when it is absent. Use the package dishes and choices in the kids’ section. Show confirmed quantities and flag differences from fixed package defaults. The adult included portions must be visible to the kitchen without becoming billable extras. The approved Food & Drinks model needs a distinct way to show them when the adults also order extras. |
| 04:18–07:59 | Choose Adults’ food → Own menu and set 16:45. Find the POS matches for the four priced extras. Add the cheese platter as a typed line because the price is pending. | Keep adult dishes at 16:45. Select the branch’s exact menu options for confirmed extras and keep the quoted quantities and prices. Give the cheese platter its own pending-price entry and exclude it from the quoted charges until confirmed. Keep the included fruit skewer and the paid fruit skewer as two portions with separate billing treatment. |
| 08:00–10:43 | Set Bar to 16:30 and add water, berry drink and apple juice in the bar list. Select Our cake and enter 19:00 and the honey flavour. | Make three bar entries and keep water without ice. Preserve that the two juice pitchers are included. Keep the park cake, flavour, time and timing caveat. Show a separately priced cake exactly once in the bill breakdown. |
| 10:43–12:48 | In Setup & table, enter 16:00 ready by, decoration colours and the name-display instruction. | Save the ready-by time, decoration and the setup instructions in Setup & table. Carry the prep checklist to the staff-facing output. Use 16:00 or the colours only when supplied or covered by an approved park default. |
| 12:48–16:43 | Programme pulls in setup, arrival, drinks, both food times, cake and end. Staff add Classic Program at 17:30, room prep at 18:05 and Neon Disco at 18:15. | Use the branch’s matching entertainment options with their prices. Keep the characters and the after-show instruction with the first show or the relevant staff step. Keep room preparation as an editable timed step with its equipment and chair instructions, without a charge. Generate the routine rows from the saved fields once. |
| 16:43–17:19 | Inspect the Notes step and open the Staff BEO PDF. | Put each instruction where its team reads it. Reopen the record and check the Staff BEO against the expected Programme, kitchen, bar and setup sections. Check the quoted total, deposit and balance in the correct money view as a separate step. |

## What the replay exposed

Two read-only passes used a synthetic confirmation based on the example, an invented party identity, a different date and the saved Central Floresta catalogue fixture. Both ran at standard speed. The current fill model returned its review in 17.4 seconds. A lower-cost Sonnet 4.6 request returned in about 241 seconds. Each model was sampled once. These are read timings for this case.

- Both found the package and matched the two paid shows to catalogue items with the correct times and prices. Both read the adult extras, drinks, cake and quoted deposit.
- Both flattened the split between included meal portions and extras. The proposal made the adult pepperoni pizza a regular menu line. The writer treats regular adult and bar lines as extras, and can use a catalogue price when the confirmation supplies none. Other included portions did not appear as distinct adult entries in either review.
- The lower-cost review marked every source line accounted for while failing the field-level check. It moved the 18:05 immersive-room preparation to general setup instead of a timed Programme row. The lower-cost request also took longer on this run.
- In the recording, the package's default kids' list shows three Margherita pizzas, two fruit skewers and a fish dish. The event plan calls for two pizzas, one fruit skewer and lists no fish. A repeat test must surface the difference for staff and check the approved list on reopen.
- The manual video creates the shows in Programme. Those manually added time rows do not establish that the two prices made it to the bill. Preserve a single linked price per sale, including the cake, and do not invent pricing for the cheese platter. Where the branch takes deposits at the POS, preserve the text's receipt claim for review and use the POS-backed amount for settlement.

## Resume

The first implementation target is an acceptance fixture for this full workflow. Verify the review, the reopened BEO, and the staff output against each other. Cover included and paid instances of the same dish, package quantity differences, included drinks, pending prices, a reliably unbilled timed task, the two priced shows, the cake charge and the quoted deposit and balance. The fixes need to preserve catalogue identity and billing treatment through approval. A model comparison is meaningful once those fields can represent what staff need.

The video and event plan stay private. The replay did not write a party, open a till order, send anything or change a model setting.


## Proposed implementation

1. Turn the walkthrough into an acceptance fixture. Use an invented booking and
   an expected result for each saved BEO tab and Staff BEO section. Record the
   expected charges separately. Keep the original plan and video private.
2. Make the draft capable of holding each entry staff need. Keep the audience,
   service time and billing treatment on each dish and drink. Allow an included
   portion and a paid portion of one item, a pending-price line, and an editable
   timed Programme task without a sale. Preserve package choices and surface a
   confirmed quantity that differs from a fixed package quantity. Use the same
   draft fields and validation that manual entry uses.
3. Resolve the message against the branch catalogue. Read the source line for
   each requested entry and its meaning, such as included, paid, pending price or
   staff task. Match the actual menu, package and entertainment IDs. Carry that
   meaning through review, approval and the Staff BEO. Show ambiguous matches,
   missing prices and fixed package differences with their source lines so staff
   can decide them. Leave fields alone when the input gives no value. Keep a
   pasted deposit claim available for review when settlement comes from the till.
4. Give staff a paste box and a short review of the proposed entries. Apply
   after approval. Link each paid show and cake to one charge, and make repeated
   approval preserve the same entries and charges. Keep the 18:05 prep in the
   Programme, and generate routine schedule rows once from the saved times.
5. Prove the work on staging with the walkthrough fixture before asking staff
   to retest. Compare the review, reopened draft, Staff BEO and money view.
   Require every supplied value to land in its expected destination or be flagged
   for a specific reason. Require zero wrong entries, duplicate rows or guessed
   prices. Run the walkthrough three times, reapply once, and rerun the nine
   confirmation fixtures and two agreed-only linked chats. Compare the whole
   paste, review and save time with manual entry, including corrections staff
   need to make. Ask the park to repeat the invented workflow after those checks.

Keep the current model for the first pass so the saved-field fixes can be
measured. Revisit model choice and faster processing once the same fixture can
be scored by saved entries, staff corrections, latency and cost.
