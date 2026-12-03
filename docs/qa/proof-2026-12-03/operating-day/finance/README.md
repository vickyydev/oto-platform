# Operating-day financial reconciliation

Every value below is in Thai baht. The downloadable register stores integer satang. It includes the unreceipted voids so the original payment and its reversal can be traced. The separate Forms park adds three receipts totalling ฿3,435 and has a separate drawer.

| Rehearsal station | Numbered receipts | First–last | Gross |
| --- | ---: | --- | ---: |
| ZDA | 179 | ZDA-000001 to ZDA-000179 | ฿196,835.00 |
| ZDB | 246 | ZDB-000001 to ZDB-000246 | ฿254,885.00 |
| ZDM | 5 | ZDM-000001 to ZDM-000005 | ฿11,504.00 |

All 430 receipt numbers were unique and every station series was consecutive. Gross ฿463,224.00. A completed refund preserves the original numbered receipt. The sale thresholds, activity and refunds can be traced in the [receipt register](receipt-register-public.json).

| Tender or movement | From transactions | Expected by Close Day | Difference |
| --- | ---: | ---: | ---: |
| cash | ฿459,569.00 | ฿459,569.00 | ฿0.00 |
| promptpay | ฿135.00 | ฿135.00 | ฿0.00 |
| card:NO-TERMINAL | ฿150.00 | ฿150.00 | ฿0.00 |
| ewallet | ฿0.00 | ฿0.00 | ฿0.00 |
| bank_transfer | ฿0.00 | ฿0.00 | ฿0.00 |
| party_prepay | ฿2,995.00 | ฿2,995.00 | ฿0.00 |
| credit | ฿95.00 | ฿95.00 | ฿0.00 |

## What the closer counted

The till opened with ฿6,000.00. Ordinary approved cash less cash refunds was ฿459,769.00. The priced party deposited ฿2,900 in cash, and the unpriced party paid ฿95 cash for an extra. One witnessed ฿200.00 safe drop left the drawer. Adding those cash movements gives a physical count of **฿468,564.00**. The native tender report classified the ฿2,995 separately as party prepayments. Its cashier cash row therefore understates actual banknotes by ฿2,995. The counted amount came directly from tender and cash movement records. [SCRUM-1150](https://oto-suite-dev.atlassian.net/browse/SCRUM-1150)

ZDM-EOD-000001 was signed at 22:24:51. The signed report shows ฿462,944 expected across all channels and ฿465,939 actual, with the explained +฿2,995 cash variance. The actual drawer held ฿468,564. The signed record remained unchanged after the late food handout and the manager exception check.

The 4 December branch report opened at ฿6,000 and explicitly named 3 December as its source. The prior day retained its time, counts, tender amounts and signed receipt.

## Reports and settlement

The native Sales report showed Revenue by category — ฿463,224.00 total. Compared with the finalised receipt register, the category gross difference was ฿0.00 and VAT difference was ฿0.00. Read timestamps are in the [matched comparison](financial-comparison.json).

The native tax export had 430 rows, 0 duplicate transaction references, and 430 matched receipt references. For 430 rows, the displayed Net subtotal plus VAT and service did not equal the grand total. The underlying receipts passed that arithmetic. [Tax export results](tax-final.json) · [SCRUM-1155](https://oto-suite-dev.atlassian.net/browse/SCRUM-1155)

The card and QR file records original approvals. The terminal simulator matched three lines. The ฿135 approved card whose sale was interrupted still appeared as an unmatched approval. Its separate terminal reversal made its net zero. The ฿95 card, ฿55 split-card leg and ฿135 PromptPay are distinguished in the file. [Terminal reconciliation](terminal-final.json)

The branch print sampler recorded 1,293 distinct jobs. Its final state by document type is in the [finance snapshot](finance-final.json). The six deliberately skipped jobs were sent to a then-unconfigured bar route. For paper-out or reconnect tests, the original queued job identifiers were retained. [Simulator timing](volume-final.json)

The [two-business-date test](local-two-trading-dates.json) recorded a ฿90 sale on 2 December and a ฿180 sale on 3 December using a disposable branch’s trading cutoff. Separate native reports showed the respective amounts. The shared staging clock and existing transaction dates were preserved.
