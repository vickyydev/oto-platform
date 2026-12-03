# Operating-day rehearsal — 3 December 2026

The earlier eight fixes and the three-counter close are baselines. This run asks whether a first-day cashier can follow the guest's work and whether concurrent tills, the kitchen, HR, Inbox and Admin agree about what happened.

| Observer | During the shift | Evidence required |
| --- | --- | --- |
| Reception and guest | Use a separately paired screen, enter partial forms, pause, make mistakes, return, refresh and submit. | Timestamp what is visible before submission, which side can correct it, what persists and what is appropriately private. |
| Rush tills A and B | Serve a target of 50–60 guests with overlapping arrivals, independent paired screens and a mix of purchases. | Distinct family/order identifiers, guest and receipt counts separately, tender, observed waiting and interaction timings, discrepancies and retry outcomes. |
| Back office | Operate birthday preparation, simulated messages, HR and stock. | Verify each handoff on its receiving screen. Trace stock changes and reservations, arrival tracking, message ownership and print triggers. |
| Duty manager | Inspect the opening drawer, make recoverable operator mistakes, compare History and print jobs to independent receipts and tender reports, then review the close. | Capture starting balance, completed and abandoned actions, expected and actual amounts, signed or open status, and audit and cleanup receipts. |

Staging has a dedicated rehearsal branch for money and the rush, with separate A, B and manager counters. The dedicated forms counter at staging Central uses that branch's configured admission flows. Controllers and printers are simulated. Disposable local runs are identified separately. Measured browser times include test automation and network delay. Customer data and pairing credentials are excluded from evidence.


## Two-hour run

All times below are Bangkok time on 3 December. The first native baseline was recorded at 20:34. A and B serve overlapping arrivals. A third counter is reserved for finance and recovery and a fourth for inspecting customer forms. A completed sale is counted only when its receipt or final ledger state exists. Family groups, individual guests, orders, payments, refunds and print jobs are counted separately.

| Time window | Operations and planned mistakes | What must agree |
| --- | --- | --- |
| 20:34–20:49 | Open stations, confirm branch and simulated devices, record opening float, start families and booking handoffs. Abandon a cash expense and refresh an unsigned count. | Correct branch and tender baseline, no phantom expense, observed draft retention. |
| 20:49–21:14 | First rush with overlapping admissions and food. Pair each customer screen to its own cashier. Pause mid-form, correct typos, ask for help and change quantities before paying. | Staff visibility before submission, arrival-to-receipt timing, matching carts and payment receipts, no cross-till drafts or help. |
| 21:14–21:34 | Birthday arrival and staff/kitchen handoffs, Inbox replies, supervised refund and inventory movements. Return to interrupted work. | Same booking, conversations, receipts and quantities on the receiving side. |
| 21:34–22:04 | Second rush, rotate operators or simulate lock and unlock, refresh during forms or payments, compare History, print queue and stock as the queue grows. | Correct station ownership, one payment per receipt, matching displays, explicit recovery and print states. |
| 22:04–22:24 | Last sales, settle or void abandoned orders, inspect exceptions, simulate staff errors, compare POS reports, exported payment data and independent transaction manifest. | Money reconciles in satang per tender. Voids and refunds are identified separately. Every unexplained discrepancy remains open. |
| 22:24–22:34 | Stop admissions, finish active customers, review actual counted cash and sign only after all controllers acknowledge. Inspect next business date, then retire dedicated QA devices and records. | Matching signed close and opening float, status of every till, preserved receipts/audit history and evidence of cleanup. |

The report distinguishes rehearsed controls from tests applicable only to physical devices, live providers or another department. A fail, an interrupted test and a confirmed pass have separate dispositions. Simulated throughput describes these browser/operator timings. Real peak capacity requires measured arrival demand and onsite response times.
