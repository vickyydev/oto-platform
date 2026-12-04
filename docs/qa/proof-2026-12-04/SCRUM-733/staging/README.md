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
