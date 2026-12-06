# SCRUM-1170 · BEO AI Fill on staging

## 6 December 2026 · Park review checkpoint

The staged feature is available for a walkthrough. The owner reported that the park review still had concerns and will share a video showing how staff expect the BEO to be filled. Acceptance of that workflow is pending. The specific gaps and expected fields are awaiting the video. Jira remains **Deployed** for the version already tested and released.

Render showed `oto-app-staging` live on `61c590bd81a3dacf22e162fef16f393bb42c4c19` (deployment `dep-dc9tjuqvcj2c73d8vomg`, 5 December at 16:35 Bangkok time). This build contains the verified AI Fill revision. The source comparison found no changes to the AI Fill reader, approval or BEO components between the two revisions. The newer build contains HR changes.

Two fresh parties went through paste, review, apply and reopen on the exact build serving staging:

| Test fixture | Expected checks passed | Review time | Saved result |
| --- | ---: | ---: | --- |
| English weekend package at Central Floresta | 37/37 | 8.3 s | The included T-Rex opened in Programme at 12:30 as an editable park activity. |
| Russian workshop at Robinson Chalong | 73/73 | 7.4 s | The branch workshop saved at 18:00 for 14 children with its quoted total. Food and drinks filled their own sections. |

Both parties were removed and returned 404 on readback. The full 450 checks, three repeat runs of each original and two inbox scenarios were run on `ff2841d91dafa26ec746b2f93123c664f617b55f`. The 6 December check covered the two pasted confirmations above. [Full test results and screenshots](native-fields.md) · [Full staging receipt](native-final.json)

### Resume after the video

1. Review the video privately. Record each expected action or value by BEO section and field, with a timestamp and an anonymised example.
2. Recreate the workflow on an invented staging party at the relevant branch. Compare what AI Fill proposes and what the reopened BEO saves with the expected result. Check the pasted confirmation or linked inbox path shown in the review.
3. Capture verified gaps on the ticket, fix the reproduced cases and verify them on staging before asking the park to repeat acceptance. Keep the raw video and identifying details out of the repository and Jira.

## Original staging release

SCRUM-1170 is **Deployed** on staging. All nine confirmations passed all 450 checks, including the saved fields. Every original matched across three runs. The included T-Rex opened in Programme at 12:30 as an editable park activity. The two test conversations saved only what was agreed. All test records were removed. [Final timings, field counts and screenshots](native-fields.md) · [Staging receipts](native-final.json)

## Earlier staging checks

On 4 December 2026 all nine confirmations placed every source line. Managers could approve each review, and the saved BEOs passed all 450 checks. Two English originals varied the wording of one saved line each over three runs. The ticket was kept in Testing for those two labels at that point.

## AI Fill directly on the BEO record

The new panel went live on staging at 19:53 Bangkok on 4 December. The source revision was `7cebcc507c027a21f5fd0936661fc7b4b6098e34`. All six CI jobs passed. The manager used **More → AI Fill** on two invented parties. In each case the empty text box opened immediately, the older editor stayed closed and there was no AI request until the manager chose an action. [Source CI](https://github.com/vickyydev/oto-platform/actions/runs/47330980150) · [Staging receipt](record-panel.json)

- **Pasted confirmation.** On an unlinked workshop party the manager pasted the Russian confirmation and chose **Review fill**. **Back** returned to the complete original text in the same panel. The saved party versions were identical before and after Back. The second review placed all 43 lines in 8.5 seconds. **Apply to this BEO** updated the open party, and the saved record passed 73/73 checks.
- **Linked chat.** The same blank input also offered **Read linked chat**. The manager chose it explicitly. The C09 simulated conversation opened for review in 3.3 seconds. Apply saved the agreed 15:00 bubble show and kept the unanswered drinks time empty.
- **Cleanup.** Both invented parties were deleted and each returned 404 on readback. The simulated conversation and its history were removed. The ticket was still in Testing at this stage.

[Paste box](../../jira-comments/attachments/SCRUM-1170/1170-record-paste.png) · [Linked chat choice](../../jira-comments/attachments/SCRUM-1170/1170-record-linked-chat.png) · [Back and Apply](../../jira-comments/attachments/SCRUM-1170/1170-record-apply.png)

## Confirmations

Seconds are measured from pressing AI Fill until the review opened. Right/expected counts cover the proposed and saved values, including fields the fixture requires to stay empty. Every review opened with “Everything in the message was placed.” Each approval succeeded with every proposed section applied.

| Party and branch | Language | Right / expected | Wrong | Lines unplaced | Seconds |
| --- | --- | ---: | ---: | ---: | ---: |
| M1 workshop · Robinson Chalong | Russian (original) | 73 / 73 | 0 | 0 | 9.9 |
| M1 workshop · Robinson Chalong | English | 73 / 73 | 0 | 0 | 8.6 |
| M1 workshop · Robinson Chalong | Thai | 73 / 73 | 0 | 0 | 6.6 |
| M2 weekend package · Central Floresta | Russian | 37 / 37 | 0 | 0 | 4.8 |
| M2 weekend package · Central Floresta | English (original) | 37 / 37 | 0 | 0 | 5.5 |
| M2 weekend package · Central Floresta | Thai | 37 / 37 | 0 | 0 | 3.9 |
| M3 ticket party · Robinson Chalong | Russian | 40 / 40 | 0 | 0 | 4.6 |
| M3 ticket party · Robinson Chalong | English (original) | 40 / 40 | 0 | 0 | 4.6 |
| M3 ticket party · Robinson Chalong | Thai | 40 / 40 | 0 | 0 | 5.1 |

- **M1, 43 source lines.** The BEO recorded 14 children and 11 adults, 17 food and drink lines with the quoted quantities and prices, the 17:00 start, the 18:00 workshop for all 14 at ฿1,400 total and the family's cake at 19:20. It kept both admission charges (฿2,750 and ฿7,700), the ฿3,000 table and ฿500 cake fee, the tea and credit notes, and the ฿3,000 deposit dated 31 August 2026. The two menu subtotals were ฿3,311 and ฿3,823, the four charges added to ฿15,350, and the stated final total was ฿16,734.
- **M2, 24 source lines.** The BEO recorded 10 children and four adults, the 11:00 start, the ฿20,900 weekend birthday package and included set menu, the 11:45 food and drinks, the 12:30 T-Rex activity, the 13:00 cake and the decorations. The adults' day-of order stayed in the kitchen note with their menu unselected. The 5 September deposit stayed a note. Each party started on a Saturday. Approving the date in this fixture moved it to Sunday 12 September 2027, also a weekend.
- **M3, 32 source lines.** The BEO recorded six children and five adults, a 17:00 start, six dishes, two juice decanters, the ฿4,000 zombie game and the family's cake. Prices absent from the message stayed blank. Entry for five at ฿432 came to ฿2,160, the extra child was ฿550, the table ฿3,000 and cake service ฿500. The BEO kept the ฿5,160 food and drink credit and the ฿10,210 final total.

## Three approvals of each original

| Original | Seconds for runs 1 / 2 / 3 | Saved result |
| --- | --- | --- |
| M1 Russian | 9.9 / 9.0 / 8.8 | All compared fields and notes matched exactly. |
| M2 English | 5.5 / 4.9 / 3.2 | Run 1 saved “T-Rex entertainment”. Runs 2 and 3 saved “T-Rex character entertainment”. All recorded the same park activity at 12:30. |
| M3 English | 4.6 / 4.5 / 4.5 | Run 1 saved “+1 child”. Runs 2 and 3 saved “additional child”. All recorded one extra child at ฿550. |

The two wording differences are the outstanding acceptance items. No expected amount, time, guest count or source line was missing. The earlier shortened birthday name and duplicate table-credit note were corrected before this retest. [First pass](first-pass.json) · [Final staging receipt](staging.json)

## Parties without a package and inbox chats

A party can now carry its own priced lines for admission, a promotion, a table or cake service. Each line belongs to that party's BEO and appears under Add-ons and extras in the record, older form and applicable staff papers. Staff papers omit prices. The staging approvals saved the charges on the BEO without collecting money or creating a till charge.

Both invented inbox chats were approved and checked on the saved BEO. C01 took 3.6 seconds and kept the agreed 14:30 drinks, 15:00 outside magician, peanut allergy and family cake. C09 took 2.2 seconds and kept the accepted 15:00 bubble show. The family had never agreed to the proposed 14:30 drinks, and that field stayed empty.

## Staging evidence and cleanup

The retest ran on `oto-app-staging`, revision `3b04fab575b89b36ca436c934bd35527fddc4288`, deployed at 17:55 Bangkok under `dep-dc99me5g1s2s73ad07r0`. All six source CI jobs passed. All 37 test party IDs from setup and both passes returned 404 after removal. The simulator conversations, contacts and history were removed. The tests sent no customer messages, collected no money and printed nothing. [Source CI](https://github.com/vickyydev/oto-platform/actions/runs/47313255296)

Five staging pictures are attached to SCRUM-1170. [Confirmation review](../../jira-comments/attachments/SCRUM-1170/1170-confirmation-review.png) · [Russian workshop](../../jira-comments/attachments/SCRUM-1170/1170-workshop-party-ru.png) · [English weekend package](../../jira-comments/attachments/SCRUM-1170/1170-weekend-package-en.png) · [English ticket party](../../jira-comments/attachments/SCRUM-1170/1170-ticket-party-en.png) · [Thai table credit](../../jira-comments/attachments/SCRUM-1170/1170-table-credit-th.png)

## Owner decisions

1. The owner chose fast mode for AI Fill on 4 December. In the engine comparison the long message took about 7 seconds in fast mode and 22 seconds in standard mode. Fast mode doubles the token price. Either costs a few cents per fill.
2. Keep the two branches' staging menu price lists in the public test fixtures or replace them with invented prices? They contain menu prices and no customer details.

A separate staging run after the decision used the existing fast-first configuration. The Russian workshop review opened in 9.3 seconds, placed every line, and its approved record passed 73/73 checks. Deleting the test party returned 204 and reading it back returned 404. The app retries at standard speed if the provider refuses the fast request. The saved response does not identify which speed served an individual fill.
