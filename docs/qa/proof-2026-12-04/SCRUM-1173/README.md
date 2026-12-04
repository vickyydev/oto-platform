# SCRUM-1173 priced BEO lines

On 4 December a production party billing GET reached the platform and returned HTTP 400 BAD_REQUEST. A read-only repeat returned "This branch has no tax configuration, so nothing can be priced (SCRUM-37)". HR passes the message through with status `not_reachable`. Both services logged the refusal. Other reads returned 200. The same party could have successful and refused reads, and some refusals were already present on 2 December. A party without a package can receive a successful `no_quote` response before pricing. Staff see "No quote from the till" for that response.

Render identified HR production as `5a19e0803fb884ca162bd5aa926e008ab66efc7c` and platform production as `5b9bf5b9a3d0a8bac2e1ca25e1b7fa7a105fc123`. The December 4 BEO release cut was absent from both. The single-party billing client, status mapping and paid-quantity reader were identical on production and the staging baseline. The platform releases differed. Both environments had the HR settings `PLATFORM_API_URL` and `OTOAPP_PROVISION_KEY` and the platform setting `OTOAPP_PROVISION_KEYS`.

## Verification

The incident branch passed [all six CI jobs](https://github.com/vickyydev/oto-platform/actions/runs/47311533777). The route matrix exercised the five readings with each deposit setting through all four editing doors. Each assertion read the stored quantity. The directory route retained its existing refusal for a non-party. The stored plan remained intact after each refusal. The app ratchet counted 404 against its ceiling of 409. ESLint passed with zero warnings. The 106 API review assertions passed with forks.

Render deployed only the requested HR staging service for the incident, deployment `dep-dc99f9c9v7es739lo8n0`. The app reported `0ea380c26302e191737745da1976ca150c6dcc7b` before and after the screen checks, 17:40 Bangkok.

| Staging check | Observed result |
| --- | --- |
| Robinson Chalong, record on, POS deposits off | The till read succeeded. The older Billing screen created a priced invoice extra (201), updated it (200), and saved the BEO (200). Reopening showed three at 45 baht. |
| Robinson Chalong, Food & Drinks | The new dish saved (200). A second save changed it to three at 65 baht (200). The database-backed BEO read and reopened window agreed. |
| Central Floresta, POS deposits on | The existing paid dish refused a cut below the paid quantity. The window kept its quantity and displayed the three-paid refusal. The browser made no business write during this check. |
| Cleanup | The invented party was deleted (204) and read back as missing (404). The app and launcher signed out (200). Nothing was paid, sent or printed. |

The staging billing read at Robinson Chalong was healthy. The unresponsive till and the exact refusal were exercised in the real local route checks. The older form's manual invoice rows use a separate write from its BEO Save.

The three cropped staging pictures are [older Billing](../../jira-comments/attachments/SCRUM-1173/older-billing.png), [Food & Drinks](../../jira-comments/attachments/SCRUM-1173/food-window.png) and [the Central refusal](../../jira-comments/attachments/SCRUM-1173/central-refusal.png).

## Production release checks

The [main landing](https://github.com/vickyydev/oto-platform/actions/runs/47318778131) passed all six jobs. Production HR runs an earlier release that predates the Food & Drinks window. The release branch starts at the live revision. Its complete difference is the paid-quantity reader and its regression test. The HR migration tree is identical at both revisions.

All six jobs failed on the [unchanged production source](https://github.com/vickyydev/oto-platform/actions/runs/47320349735). Comparing the [first candidate](https://github.com/vickyydev/oto-platform/actions/runs/47319019468) exposed two additional failures. Both checked that branch settings are read through the existing storage helper. The revised candidate uses that helper and accepts only the party's own park group's row. All 65 assertions in those two suites now pass locally. Its 19 paid-line and 18 till-billing checks, production build, lint and HR typecheck ratchet also passed. The ratchet counted 410 against a ceiling of 411.

Candidate `800bd4000e4fadb6e7feb72b215338379ce47012` is on `release/beo-paid-lines-1173-20261204`. The [candidate workflow](https://github.com/vickyydev/oto-platform/actions/runs/47326284205) runs the same jobs as the production control.

All six candidate jobs finished red. Every failing step and named failure matched the live control. The POS suite had seven, the HR suite had two, the workspace typecheck had three, and the three API jobs had five, eight and 24 respectively. The guarded HR child suites also matched on their pass counts. The release used this comparison and the passing HR-specific checks following the owner's direction to deploy HR only.

## Production deployment

Render marked HR deployment `dep-dc9aojflk1mc73ebggm0` live on 4 December 2026 at 19:08:19 Bangkok, at revision `800bd4000e4fadb6e7feb72b215338379ce47012`. The production health endpoint returned HTTP 200 and reported ok. The release log showed startup and a current migration state. No migration was added. The deployment targeted only `oto-app-production`. The platform's missing branch tax configuration remains a separate pricing issue. Rollback is a redeploy of `5a19e0803fb884ca162bd5aa926e008ab66efc7c` to the same service.

The first post-release log check contained no BEO save. The owner has been asked to retry the original priced edit.
