# Customer WhatsApp verification

On 4 December 2026 the staging POS, API and Inbox ran revision `c88c9156e6b01cb9d6b16397f3f367d648d615db`. The main Messages button already opened Inbox. This repair replaced the demo conversations behind party and drop-off actions and the direct Messages bookmarks.

The final staging release `b8c189b3ed1160d1540f312908669e7ba023c19b` adds the operator's Customer WhatsApp settings screen. An administrator tested a missing credential reference on the hosted screen. The form retained the inputs, and the park still had zero sender accounts afterward. All five isolated provider and consent tests passed again on that API image. [Final Render job](hosted-review-final.json), [staging browser proofs](staging/README.md), [Jira evidence](https://oto-suite-dev.atlassian.net/browse/SCRUM-733).

The staging API then ran `753352af5dab8707d9e94ca770fa6a651d50d9e8` with the same application code. Its isolated hosted run passed all 80 checks for sender setup, operator scope, retries, guardian consent and callback handling. Twilio traffic was simulated. [Staging test receipt](hosted-ci-review.json), [staging test-run card](../../jira-comments/attachments/SCRUM-733/733-staging-release-checks.png) and [full source CI](https://github.com/vickyydev/oto-platform/actions/runs/47279476885).

| Check | Evidence |
| --- | --- |
| Cashier on the hosted staging sites | A receptionist with Inbox Agent at the test park opened Inbox from the till and both bookmarks. Reception alone was denied. The missing sender had a visible explanation, and a check-in notice remained read-only. [Browser evidence, role grants and cleanup](staging/README.md) |
| Two native applications, party and drop-off | The cashier opened the correct guardian thread and read the synthetic guardian's question. Both applications and the signed handoff ran locally. [Screenshots and method](local/README.md) |
| Messaging on the hosted staging API image | Five checks passed with disposable PostgreSQL and simulated Twilio HTTP. Coverage included a consented first contact, approval of the specific care template, repeated send, signed inbound, opt-out, early delivery receipt and recovery after a lost response. [Render job](hosted-review.json) and [test-run card](../../jira-comments/attachments/SCRUM-733/733-staging-provider-review.png) |
| Production provider readiness | The platform and HR credentials authenticated successfully to the same active Full Twilio account. Its WhatsApp sender list contained one shared sandbox and zero park senders. Its Content and Approvals list was empty. [Read-only inventory](production-sender-inventory.json) |

Live activation and the first authorized handset round trip remain on [SCRUM-908](https://oto-suite-dev.atlassian.net/browse/SCRUM-908). The existing account can be used. Register the park number, connect it to its branch and configure an approved child-care utility template for staff-initiated care messages. [Park setup instructions](../../../ops/INBOX_CUSTOMER_WHATSAPP.md) and [Twilio sender registration](https://www.twilio.com/docs/whatsapp/self-sign-up).
