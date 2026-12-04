# Cashier messaging on staging

On 4 December 2026 the POS web, API and Inbox all served `c88c9156e6b01cb9d6b16397f3f367d648d615db` before the test began. Render deployments were `dep-dc9526u7bikc739o9r20`, `dep-dc9526vlk1mc73dqvsqg` and `dep-dc9526uq1p3s73cha2o0`, respectively.

The test used a dedicated virtual station at **ZZ TEST Inbox 733 rehearsal**. An unpaid drop-off registration supplied the native family card. All seven configured device routes were simulated.

| Person and workflow | Native result |
| --- | --- |
| Seeded Reception without Inbox entitlement | The top Messages button and both 1440 px and 390 px direct bookmarks returned 403 with an access explanation. **Message** on the synthetic family also returned 403. The till kept the family's card in view. [Family access refusal](../../../jira-comments/attachments/SCRUM-733/733-stage-context.png) |
| New cashier with branch-scoped Reception and Inbox Agent | The Launcher opened POS. The top Messages button opened the real signed-in Inbox in a second tab and preserved the till. Both direct bookmarks opened Inbox in the current tab. All three handoffs returned 200. [Observed entries](../../../jira-comments/attachments/SCRUM-733/733-stage-cashier-inbox-entry.png) |
| Same cashier, own family's **Message** button | The request contained only the new park and registration identifiers and source kind. The platform returned 409 `CUSTOMER_SENDER_UNAVAILABLE`. The cashier saw that the park needed a connected WhatsApp number. The current screen offered a retry and opened no unrelated conversation. [Park sender refusal](../../../jira-comments/attachments/SCRUM-733/733-stage-cashier-configured-access-context.png) |
| Same cashier, direct read of its permitted Inbox | The team list returned one conversation, belonging to this synthetic family in the cashier's only park. The stored message was a read-only check-in notice from the platform's console notice adapter. The native thread identified it as a notice and offered no Send button. It contained zero guardian messages and zero staff replies. [Scoped notice](../../../jira-comments/attachments/SCRUM-733/733-stage-scoped-notice.png) |
| Seeded admin at the isolated station | Top Messages and both direct bookmarks also returned 200. The same family's contextual lookup returned the same 409 because the test park had no customer sender. |

The dedicated cashier was created using HR suite provisioning and a reserved fictional sign-in. Its initial operator-wide HR app grant was removed before login. Effective permission readback showed only the new park's `reception` and `inbox_agent` assignments. Inbox Agent provided app access, conversation read, reply and handle, dashboard read, and assistant-question access. The park can choose staff for this role.

The registered-customer-thread path, including both Drop-Off and a birthday organizer, was verified on the [local two-app workflow](../local/README.md). Staging did not have a registered park customer sender. The hosted test did not send an external message, enroll a real contact or charge a guest.

Cleanup readback confirmed the unpaid registration was cancelled, the seeded Reception user's temporary park grant was removed, the new HR and suite identities were inactive, and the new account had zero role assignments and its sessions revoked. The fixture controller was stopped and the station, box and park were archived. The box's print history was empty.

## Customer WhatsApp settings on staging

On 4 December 2026 the API, Inbox and POS web served `b8c189b3ed1160d1540f312908669e7ba023c19b`. Render recorded `dep-dc95brmq1p3s73ci76sg` for the API, `dep-dc95brnavr4c73c4a74g` for Inbox and `dep-dc95brgjo6nc73bia640` for POS web.

- An authorized staging administrator opened Inbox from the Launcher, chose **Customer WhatsApp** in the account menu and selected a newly created QA park. The browser marked the blank form invalid. The admin entered a test display name and a deliberately unconfigured credential reference. [Completed test form](../../../jira-comments/attachments/SCRUM-733/733-stage-sender-settings-form.png)
- **Connect sender** returned HTTP 409 with `CUSTOMER_SENDER_UNAVAILABLE`. The page kept the inputs available for correction. It showed no success message or webhook path. The park had zero sender accounts before submission, after refusal and before archival. The browser made zero requests to send a customer message. The refusal directed the signed-in administrator back to Inbox settings. [Inline refusal](../../../jira-comments/attachments/SCRUM-733/733-stage-sender-settings-refusal.png)
- The seeded Reception user saw only POS and OTO App in the native Launcher. Its app list offered no Inbox entry. Locally, the 31-case Inbox settings suite also verified that an Inbox team member without sender-management rights cannot see the setup page. The branch-scoped cashier from the earlier run stayed retired. [Reception app list](../../../jira-comments/attachments/SCRUM-733/733-stage-sender-settings-reception-entry.png)

The newly created test park was archived and its archived state read back. This test used no live WhatsApp credentials and did not exercise provider delivery.
