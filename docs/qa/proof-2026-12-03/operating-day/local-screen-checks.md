# Supplemental customer and cashier screen checks

Each file below ran against its own disposable local park. The live rehearsal uses independent staging screens. The first shared-fixture run ended with 18 passes, 38 failures and seven unrun cases. Reusing station and session state made that run unsuitable for acceptance. The fresh-fixture results below supersede it only for the listed files.

| Existing browser suite | Recorded result |
| --- | --- |
| corrected-order | 1 passed (33.2s) |
| credit-follows-platform | 1 passed (33.7s) |
| display-camera | 1 passed (29.4s) |
| display-language-button | 4 passed (50.6s) |
| display-order-hold | 1 passed (31.1s) |
| dropoff-cancel-waiting | 2 passed (23.3s) |
| dropoff-connection-drop | 3 passed (1.6m) |
| dropoff-paid-at-till | 3 passed (27.2s) |
| dropoff-paid-online | 4 passed (32.3s) |
| dropoff-picker-fits | 3 passed (37.2s) |
| family-paid-and-to-pay | 3 passed (17.2s) |
| payment-order-lines | 1 failed, 2 did not run |
| refund-void-slip-note | 1 passed (13.8s) |
| sale-ledger | 3 passed (36.8s) |
| session-end | 5 passed (59.9s) |
| smoke | 11 passed (4.4m) |
| ticket-free-items | 1 passed (37.0s) |
| ticket-free-socks | 1 passed (24.2s) |

48 checks passed in the fresh-fixture files. One original amount-format assertion remained red and prevented two later checks. It expected ฿1730.00 where both screens displayed ฿1730. On another disposable park, changing only the expected whole-baht presentation in a temporary copy allowed all three ticket, food and phone-size scenarios to complete. This included the position and legibility checks on the guest QR screen. The checked-in test still needs repair. [SCRUM-1159](https://oto-suite-dev.atlassian.net/browse/SCRUM-1159)

Fourteen additional native cases covered vouchers, tier and role behavior, birthday sales, QR timeouts and phone interactions. The adjacent-business-date receipt evidence is in [the two-date register](finance/local-two-trading-dates.json).
