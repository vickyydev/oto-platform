# New park walk-in on staging

On 4 December 2026 a Reception user took a fresh family from identification through payment and guardian pickup at **ZZ TEST 1168 new park Forms cashier**. An independent Chromium session acted as the family on its paired customer display.

Both Render services were live on `7e00cdbe99aa163eea26ad0b38b17e8b0bd985db` before the fixture was created. The API deployment was `dep-dc8uuteq1p3s73dnrev0` and the POS web deployment was `dep-dc8uutuq1p3s73dnrh10`.

| Native operation | Staging observation | Inspected evidence |
| --- | --- | --- |
| Enter one child aged seven and complete care agreements | Separate guest display uploaded a synthetic camera frame, offered the new park's three required agreements and kept Done disabled until acknowledgment. | [One of the agreements](../../../jira-comments/attachments/SCRUM-1168/1168-stage-guest-agreement.png) |
| Check the child's requirement | Reception saw **Drop-off required**. Completing the guest form created one registration with the correct service and all three configured confirmation IDs. The platform returned 200. | [Staff checks](../../../jira-comments/attachments/SCRUM-1168/1168-stage-cashier-supervision.png) |
| Review the charge and settle | The guest saw one THB 225 drop-off service. One one-hour admission and care totalled THB 915. Cash receipt **ZCG-000001** recorded the payment. | [Guest fee](../../../jira-comments/attachments/SCRUM-1168/1168-stage-guest-fee.png) and [paid door choice](../../../jira-comments/attachments/SCRUM-1168/1168-stage-paid-door-choice.png) |
| Check in and collect | **Check in now** succeeded and returned one child band. The board showed one child in the park. Selecting the recorded guardian, capturing a simulated pickup image and confirming release returned 200 and moved the child to Out. | [Completed pickup](../../../jira-comments/attachments/SCRUM-1168/1168-stage-pickup.png) |

The virtual box had seven verified simulated routes and served only this dedicated counter. Its completed print history contained one receipt and one drop-off child wristband, one copy apiece, with no error or reprint. No park printer, bank or personal camera participated.

The guest display was revoked. The temporary receptionist branch grant was removed and its absence checked. The controller was stopped. The station, box and test park were archived after pickup. The cash receipt remains in the staging ledger for reconciliation.

Jira readback confirmed **Deployed** for SCRUM-1168. Evidence comment 15783 names the five attached screens, attachment IDs 14559 through 14563. The owner retains final acceptance.
