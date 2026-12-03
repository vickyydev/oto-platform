# Park operating-day audit — 3 December 2026

**Hold the POS go-live.** A child could select alcohol on a child-care booking, a terminal approval could lose its receipt, both tills could charge for the last item, and counting the day’s actual cash produced a false overage. Each has a reproducible staging case. The earlier eight fixes remain a baseline. This rehearsal uncovered additional defects. [Fix and retest order](release-review.md)

The rehearsal opened at **20:34:29 Bangkok**. The final ordinary sale was served before 22:23. The audit then followed the signed close, post-close controls and reporting through 22:34 Bangkok. It used two cashiers with independently paired guest screens, a money counter, a separate forms counter, a kitchen queue, a staffed HR session, an owner and a branch manager. All families and orders were synthetic.

| Measure | Observed result |
| --- | --- |
| Three counters at the dedicated rehearsal park | 430 numbered receipts totalling ฿463,224.00 before reversals. All three numbering series reconciled. |
| Central’s dedicated Forms counter | Three additional receipts totalling ฿3,435. Four children went through checkout and authorised pickup. These receipts belong to Central’s drawer. |
| All staging counters | 433 numbered receipts with gross ฿466,659.00. Receipt count includes food, retail and birthday settlements. |
| Simulated peak demand | 44 receipts in the busiest rolling five minutes, ending 20:49:12 Bangkok. Travel time, language assistance and physical queueing need an onsite trial. |
| Cash and close | ฿468,564 counted. The signed record showed a false +฿2,995 party-cash overage. |
| Report arithmetic | Gross and tax on stored receipts reconciled to satang. The bulk VAT export mislabeled the tax base on 430 rows. |

## What the park team saw

- A cashier could watch care fields as a parent typed and respond to the right family during simultaneous calls. On the first identification step the cashier lacked the same visibility. Refresh could lose the draft or help acknowledgement. A held drop-off hid the ฿225 care fee from the guest’s itemisation. Existing prototype prices were preserved. [Forms matrix and screenshots](forms/FORM-MATRIX.md)
- The two main tills issued 425 receipts across 279 admission families, 144 food purchases and two shop sales. The admission receipts covered 420 children and 279 adults. There were 257 overlapping transactions. At the stop, 127 paid food orders were still waiting and 62 of those were outside the staff list. One paid family subsequently collected their food after signing. [Closing kitchen register](rush/staging/closing-kitchen-at-trading-stop.json)
- Two cashiers contesting one held family produced one receipt. The manual kitchen-number warning allowed a staffed override. Later, an uncollected order disappeared from the cashier’s searchable history after more than 200 branch sales. [Rush report](rush/README.md)
- A birthday deposit of ฿2,900 and final ฿8,000 settled the ฿10,900 party. HR showed the same receipt and zero outstanding about 38 seconds later. Direct staff reminders, assigned tasks and separate guest Inbox conversations worked. A late-starting missing employee and interrupted message drafts both exposed failures. [HR and back-office evidence](backoffice/report.md)
- Staff could return a full single-item cash purchase and an issued receipt could not be refunded twice. Returning only one of two units required an amount refund and a separate stock correction. Two tills then charged ฿120 each for the same last unit. [Stock and receipts](finance/last-unit-transfer.json)
- The witnessed ฿200 safe drop, revoked staff benefit, mixed cash/card payment and ticket wallet all left traceable records. The tax report, physical party-cash count and a terminal approval interrupted by refresh require fixes. [Financial reconciliation](finance/README.md)

## Evidence and acceptance

The high-volume till pair used separate sessions of a training owner account. Additional staging journeys used an ordinary receptionist, a branch manager and an administrator. Two distinct reception-only accounts repeated the contested sale on a disposable park. All queue and browser timings describe automated service. [Role and timing evidence](rush/README.md)

The staging park was archived after its two-hour observation window. All four dedicated stations and virtual controllers were retired, and their signed receipts and inventory movements remain auditable. The test accounts were deactivated. [Park archive](finance/branch-retired.json) · [Device retirement](finance/retired-fleet.json) · [Signed cash screenshot](finance/signed-drawer-count.png)

Both temporary employees clocked out, their role grants were removed and fresh sign-ins failed. Their historical HR employee profiles still carry an active employment label. The native offboarding form records a resignation or termination, so the rehearsal preserved those attendance records. Both test parties are archived and the test merchandise SKU is retired. [HR cleanup and retained records](backoffice/report.md)

The [issue register](jira-register.md) records 28 linked or independently verified Jira findings, their priorities, statuses and screenshot counts as read back. The [workflow table](coverage.md) gives per-feature outcomes, the [two-hour plan](plan.md) sets the observation windows, and the [local screen checks](local-screen-checks.md) identify the original regression suite’s remaining failure. The [closing record](finance/run-close-conclusions.json) identifies the controller, operator access and signed-day outcomes. [Parent audit on Jira](https://oto-suite-dev.atlassian.net/browse/SCRUM-1117)

At opening the staging POS, API and Admin were on 29bf0a100376fc5002d00ac7f8a0b9a837824ee9. An independent birthday-form release rolled out during the rehearsal. By close, all five observed services were on 7dd9ae89388ec3d253bb7b051939dcd4357e9ed0. The POS, API, Admin and shared package trees were identical between those commits. Both exact-source CI runs passed six jobs. [Deployment timestamps](finance/release-baseline.json)

Real printers, upgraded Pi SSD performance, cash-drawer hardware, physical gates, live bank settlement and guest comprehension in park lighting remain onsite checks. Actual online acquiring was cancelled before payment on staging. Successful public payment and duplicate kiosk rejection were tested separately with a disposable payment simulator. Outbound guest messaging used simulated conversations. [Fix and retest order](release-review.md)
