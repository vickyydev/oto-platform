# AI Fill in the saved BEO

The nine confirmations passed all 450 checks on staging. Each source line was placed. Three runs of each original agreed on the saved fields and notes. Both invented inbox conversations filled only their agreed details. All 17 test parties were deleted and returned 404 when opened again. The two conversation histories were removed.

On the staging Events page, open a BEO and choose **More (…) → AI Fill**. Paste a confirmed message, choose **Review fill**, check the entries, then choose **Apply to this BEO**. On a linked party, **Read linked chat** reads the conversation instead. [Paste box](../../jira-comments/attachments/SCRUM-1170/1170-native-paste.png) · [Review of the included activity](../../jira-comments/attachments/SCRUM-1170/1170-native-review.png)

| Confirmation and branch | Language | Expected checks | Right | Wrong | Unplaced lines | Seconds to review |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Workshop · Robinson Chalong | Russian | 73 | 73 | 0 | 0 | 9.5 |
| Workshop · Robinson Chalong | English | 73 | 73 | 0 | 0 | 8.5 |
| Workshop · Robinson Chalong | Thai | 73 | 73 | 0 | 0 | 9.4 |
| Package with T-Rex · Central Floresta | Russian | 37 | 37 | 0 | 0 | 5.1 |
| Package with T-Rex · Central Floresta | English | 37 | 37 | 0 | 0 | 6.2 |
| Package with T-Rex · Central Floresta | Thai | 37 | 37 | 0 | 0 | 5.3 |
| Tickets and Zombie game · Robinson Chalong | Russian | 40 | 40 | 0 | 0 | 4.7 |
| Tickets and Zombie game · Robinson Chalong | English | 40 | 40 | 0 | 0 | 5.1 |
| Tickets and Zombie game · Robinson Chalong | Thai | 40 | 40 | 0 | 0 | 5.3 |

Counts cover the review and the reopened BEO, including fields expected to stay empty. Time runs from choosing Review fill until the review appears. All nine reviews said “Everything in the message was placed.”

## What staff can open and edit

- **Weekend package.** Event held the ฿20,900 weekend package for ten children and four adults. Programme showed food and drinks at 11:45, the included T-Rex at 12:30 and cake at 13:00. The edit window opened the T-Rex name with the outside-provider switch clear. Central Floresta had no T-Rex catalogue item. The BEO used its custom activity field and added no separately priced show. [Saved Programme](../../jira-comments/attachments/SCRUM-1170/1170-native-programme.png) · [Activity editor](../../jira-comments/attachments/SCRUM-1170/1170-native-edit.png)
- **Workshop party.** Food & Drinks had five children’s dishes, seven adults’ dishes and five bar orders. Eleven of the 17 entries matched a branch menu code. The remaining six used the form’s typed-item fields. Programme held the branch’s Make & Take Workshop at 18:00 for 14 children, ฿1,400 total. The family’s cake was set for 19:20 and the ฿3,000 deposit was recorded in the branch’s typed deposit field. [Food & Drinks](../../jira-comments/attachments/SCRUM-1170/1170-native-food.png) · [Workshop in Programme](../../jira-comments/attachments/SCRUM-1170/1170-native-workshop.png)
- **Ticket party.** Food & Drinks held six dishes and one bar order for two one-litre juice decanters. The branch’s Zombie game saved at ฿4,000. The confirmation supplied no time, so Programme showed “Time not set.” [Zombie game in Programme](../../jira-comments/attachments/SCRUM-1170/1170-native-zombie.png)
- **Without a package.** Event → Add-ons and extras holds separate priced entries for tickets, extra admission, table reservations and cake service. Applying the ticket confirmation twice kept the same charges, dishes, drinks and game. Applying the package confirmation twice kept a single T-Rex activity.

## Repeat readings and inbox

| Original | Seconds on three fresh parties | Result |
| --- | --- | --- |
| Workshop · Robinson Chalong | 9.5 / 8.7 / 8.6 | Same saved fields and notes |
| Package with T-Rex · Central Floresta | 6.2 / 5.2 / 5.2 | Same saved fields and notes |
| Tickets and Zombie game · Robinson Chalong | 5.1 / 4.9 / 4.7 | Same saved fields and notes |

The C01 conversation saved the agreed magician as an outside activity and kept the allergy. The C09 conversation saved the agreed 15:00 bubble show and left the unanswered drinks time blank. They took 2.6 and 2.4 seconds respectively.

## Release and open decision

All six CI jobs passed for `ff2841d91dafa26ec746b2f93123c664f617b55f`. Render reported deployment `dep-dc9f95hsrm7s73b56md0` live on `oto-app-staging` at 2026-12-04T17:16:28.034879Z. Each proof session verified the running source before opening a test party. [Source CI](https://github.com/vickyydev/oto-platform/actions/runs/47379198949) · [Final staging receipts](native-final.json) · [Earlier saved-field proof](saved-fields.json) · [Workshop wording and staging interruption](workshop-repeat.json) · [Earlier activity and duplicate-order failures](native-first-pass.json)

An earlier staging server interruption stopped one approval and its immediate cleanup. Two test batches had overlapped. The affected staging parties were identified by branch, title and creation time and removed. A separate inventory found zero remaining test parties and zero simulator histories from the interruption. The complete final run above took place after that recovery.

Fast mode was the owner’s choice and remains the first request. It costs twice the standard token price, a few cents per fill in the engine comparison. The remaining owner decision is whether the public test fixtures should retain the branches’ staging menu prices or use invented prices.
