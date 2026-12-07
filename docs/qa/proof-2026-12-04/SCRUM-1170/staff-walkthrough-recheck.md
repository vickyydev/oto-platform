# Staff walkthrough replay, 7 December

The live staging revision was `3ca5a5c9991be2603cf76417bc52a695fbf51459`
in Render deployment `dep-dcb8lk7iu5ks73879340`. The test used the invented
Central Floresta confirmation based on the staff walkthrough. It opened
the BEO, pasted it in AI Fill, reviewed, applied, reopened and checked the
saved tabs and Staff BEO.

| Check | First walkthrough build | Current staging |
| --- | --- | --- |
| Shared saved-field checks | 22 of 26 | 26 of 26 |
| Guest counts, two paid chicken rolls, included water without ice and park cake | Four checks failed | All four saved in their own fields |
| Programme | The two shows were recognized in the earlier review | The saved Programme holds the two catalogue shows at 17:30 and 18:15, the unbilled room-prep step at 18:05 and the cake at 19:00 |
| Reapplying the confirmation | Separate from the first baseline | Both approvals passed the same 30 saved-field checks |

The first current review took 8.2 seconds and the review-to-save run took
12.1 seconds. Reapplying took 10.4 seconds through save. The Staff BEO
showed the adult dishes, water instruction, pending platter, both shows,
timed room prep and cake. The temporary parties were deleted and read back
as absent.

## Remaining differences from the walkthrough

- The original case has 11 adults and the package includes 10. The POS
  returned `PARTY_EXTRA_ADULT_NOT_PRICED` because the extra adult has no
  configured price. Changing the headcount to 10 for a separate test
  produced the expected THB 23,882 unpaid quote. It had one cake charge,
  one charge per show, and the four priced adult extras. The reported
  deposit amount stayed in the review. Neither test recorded a payment.
- Fish & Chips still appeared from the set-menu default even though the
  confirmation did not list it. The record also kept the family-choice
  pending status. Additional Fruit Skewers saved and appeared on the quote
  as a typed item. The adults' saved view did not visibly distinguish the
  included portions from the priced ones.
- This replay used the pasted invented confirmation. The exact input and
  entry point used for the latest staff report are separate from these
  results.

[Food & Drinks](../../jira-comments/attachments/SCRUM-1170/1170-current-walkthrough-food.png)
· [Programme](../../jira-comments/attachments/SCRUM-1170/1170-current-walkthrough-programme.png)
· [Quote at the included headcount](../../jira-comments/attachments/SCRUM-1170/1170-current-walkthrough-quote.png)
