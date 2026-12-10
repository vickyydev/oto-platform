# The owner's answers of 11 December 2026: what is built from them

Nineteen questions were answered on the questions page just before 01:00 on
11 Dec 2026, with the word to plan and build them in parallel. This is the
reading of each answer and the lane that builds it. **State (01:10): lanes starting.**

## Rules for every lane

- Scoped checks only: typecheck, eslint on the changed files, the test files that touch the change. Nobody waits for CI or runs a whole suite.
- Lanes do not push. The lead merges one lane at a time, deploys the test system by name and checks each change by hand at the test till before the next.
- Only the Pay later lane may add a database migration. Any other lane that finds it needs one stops that item and says so.
- A locked control always says what is missing and what to do. No staff or customer names in code, tests or pictures.
- What is not checked by hand before the park opens does not reach the tills that morning.

## The answers that are built

| # | Answer, as read | Ticket | Lane |
|---|---|---|---|
| 1 | **Pay later on extra drop-off time.** Any reception staff may give it; the giver and time are recorded and shown at pick-up. Offered on drop-off and nanny care only. More than one may wait on the same child; all are paid together at pick-up. At pick-up the child cannot be released while an amount is owed; a manager can release anyway with a reason. End of Day shows a line "Owed, Pay later"; a manager marks an amount "not collected" with a reason so the day can close. | SCRUM-1223 | pay-later |
| 2 | **Card payment reference.** A required field "Reference number from payment receipt" before the card payment is confirmed: any letters or numbers, at least 2 characters, no sale until it is filled, with a line saying so. The press sequence stays as built. | SCRUM-1238 | card-reference |
| 3 | **End of Day card line.** "Card · NO-TERMINAL" reads "Card · confirmed by staff", and each such payment shows its reference number. | SCRUM-1238 | card-reference |
| 4 | **Adult's wristband, locked Add Drop-Off.** The reason reads "Drop-Off is for a child's wristband. Scan the child's wristband." | SCRUM-1229 | small-fixes |
| 5 | **Cancelled party.** "Edit party" and "Message parent" are not offered on a cancelled party. | SCRUM-1200 | small-fixes |
| 6 | **F&B stations.** A station set as an F&B station opens on F&B and has no Tickets tab; Shop, Events, History, Today and Inbox stay. Counter tills unchanged. | SCRUM-1239 | small-fixes |
| 7 | **Drop-off photo on the staff iPad.** The back camera opens first. The family's screen keeps its front camera and the 3-2-1 count. | SCRUM-1240 | small-fixes |
| 8 | **Custom party, Shop item that is a menu product.** It is stored as a shop line, not a food line: it stays off the kitchen plan and can be changed after booking. | SCRUM-1218 | build-screens |
| 9 | **Custom party screens.** "Build the party" (Programs, Shop, Other, Food & Drinks) follows the four new screens of the design page; layout only. | SCRUM-1236 | build-screens |
| 10 | **BEO for a party of children with no adult.** The BEO shows its quote instead of "No quote". | SCRUM-1218 | hr-app |
| 11 | **OTO App check-ins.** A scanned child's wristband shows the nanny, drop-off and ticket details the till shows. Plan first in this folder, then the build. | SCRUM-1221 | hr-app |
| 12 | **F&B order from a wristband with no credit.** The order shows the child's allergy notes, and reads the family's member credit when the wristband belongs to a member. | SCRUM-1226 | fnb-band |
| 13 | **Printers on the wire.** The watcher that returns printing to Wi-Fi when the cable is pulled goes on both counter boxes now, the second counter first. | SCRUM-1235 | lead, by hand |

## The answers that change nothing

- Credit pays for food and shop items only; not for tickets, extra time or Drop-Off.
- "The family has finished the form" stays on the Tickets screen only.
- A pick-up number used again leaves the earlier order waiting until staff mark it collected.
- The card payment keeps its presses as built.
- The gate-test sale on the first counter is kept, not refunded; its 1,040 baht of cash is allowed for at End of Day.
- The drop-off photo keeps the 3-2-1 count after the press.

## Order of landing

small-fixes, card-reference and build-screens first (small, each seen by hand);
then fnb-band and hr-app; pay-later last, because it adds a money rule, a
release rule and an End of Day line and needs the longest hand check.
