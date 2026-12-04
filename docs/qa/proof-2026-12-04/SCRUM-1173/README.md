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
