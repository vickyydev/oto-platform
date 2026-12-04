# Two-till POS and Radar reconciliation

On 4 December 2026, two virtual tills recorded 13 simulated cash sales for the isolated Chalong reporting fixture. Every sale used a simulated device route. The API, POS, Admin and Inbox ran `753352af5dab8707d9e94ca770fa6a651d50d9e8`. Radar ran `2696de697ef09bb0a75ff4e55435f7ef6c4d29c0`. The seeded manager had a temporary grant to the test park. The Radar branch readback confirmed the fixture ID before taking the opening figures. The native dashboard then showed Chalong alone.

| Check | Observed amount | Evidence |
| --- | ---: | --- |
| Opening Radar balance | 0.00 baht | [Opening figures](radar-opening.json) |
| 12 ordinary cash sales | 1,390.00 baht | [East receipts](cash-East.json) · [West receipts](cash-West.json) |
| 13th sale after a 10 baht discount | 85.00 baht | [XCW-000007](discount.json) |
| Admin Sales and CSV, after the discount and before refunds | 1,475.00 baht | [Admin Sales](admin-reconciled.png) · [CSV](admin-categories.csv) |
| Partial refund from a 150 baht sale | −55.00 baht | [XCE-R-000001](partial-refund.json) |
| Voided order | 0.00 baht | [Void of a 55 baht draft with no payment or receipt](void.json) |
| Radar POS net sales, 13 orders | 1,420.00 baht | [Chalong dashboard](radar-reconciled.png) · [Rollup and provenance](radar-final-reconciled.json) |
| Signed End of Day | 1,420.00 baht net and 0.00 baht variance | [XCE-EOD-000001](signed-close.json) |

The refund and discount landed just after the 15:16 Bangkok rollup. The next rollup at 15:21:47 reflected both, approximately 4 minutes 56 seconds later. Admin labels its sales total Gross. Radar labels its total POS net sales. The difference is the 55 baht refund. The cashier counted 7,420 baht, including the 6,000 baht opening float. Signing initially waited for the virtual counters to acknowledge the stop. The signed receipt was read back and reconciled.

All 51 checks passed locally and on the exact staging API image against disposable PostgreSQL. The checks covered party deposit and balance without double counting, and correction of a late box sale on its original day and hour. A guest-facing birthday followed through payment into the hosted Radar screen and a real disconnected till replay remain to be demonstrated on the park day. [Hosted test receipt](hosted-rollup.json)

The temporary manager grant and Radar tile were removed. Both test parks and their four virtual tills were archived. The four till sign-outs returned 200. [Trading fixture cleanup](chalong-cleanup.json) · [Unused setup fixture cleanup](unused-fixture-cleanup.json)

[Admin recovery and role evidence](../admin-close-recovery/README.md) · [Two-till Inbox proof](../../SCRUM-733/two-till-retest/inbox-two-tills-staging.png)
