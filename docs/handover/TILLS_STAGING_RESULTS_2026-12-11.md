# Till and box verification, 11 December 2026

## SCRUM-1254, Till never freezes on a network stall

| Calls | Deadline and behavior |
| --- | --- |
| Ordinary platform and box JSON reads, including member lookup and tender status | Eight seconds for each response, including the body. The payment's own waiting period continues across individual status reads. |
| Pick or leave a station, heartbeat, lock, unlock, box lease, renew, release and display publication | Eight seconds. A missed response follows the existing disconnected path. Background box unlock retains its two-second deadline. |
| Quotes and keyed member creation | Eight seconds. Quotes only read prices. Member creation reuses the same identity if its existing fallback is needed. |
| Sale and stock writes, terminal sale and settlement, QR, print submissions, other edits, uploads, downloads, reports and analytics | Five minutes. A timed-out submission can already have reached the server. This change adds no automatic retry to a money or stock write. |
| Scan polling, event streams and paired display intents | Existing opening, heartbeat and polling deadlines apply. A paired display intent has eight seconds. |

The held-sales list returns to its 20-second poll, and a failed unpaid-sale list read retries after 20 seconds. An ordinary unlock refreshes permissions in place. A missing-permission refusal can trigger a refresh once a minute. The customer-number step offers manual entry on the till. Void, Resume and their related controls give the reason when unavailable.

Local evidence includes 251 passing checks across 16 files, the POS app, test and server typechecks, and ESLint for the touched files.

Both staging till services ran `8e7851ed826ef69a54ab85faf337c45cb8b7ec85`. At **ZZ TEST SCRUM-718 path**, one held-sales read was deliberately stalled in the browser. The deployed client aborted it at 8,004 ms and its next scheduled read succeeded against staging. The disconnected display state used live presence data. Manual number entry advanced to Select Customer Type with a failed lookup supplied in the browser.

An invented unpaid-sale response showed Resume disabled with its reason. A simulated missing-permission refusal triggered one real permissions read. Removing the Void permission from that response in the browser disabled Void without losing the current step. Unlock read the real permissions again and restored the button. The test session signed out successfully. No staging account grant, member, sale or payment was created or changed by the walkthrough.

[Disconnected display](../qa/jira-comments/attachments/SCRUM-1254/staging-customer-display.png) · [Unpaid-sale controls](../qa/jira-comments/attachments/SCRUM-1254/staging-unpaid-sale-controls.png) · [Permission refresh](../qa/jira-comments/attachments/SCRUM-1254/staging-permission-refresh.png)

## SCRUM-1255, Box prints with one line per printer, so wristbands never hold a kitchen slip

Five wristbands on one simulated printer kept their order while a sixth command reached a second printer. The kitchen slip finished while the first band was still waiting. The five waiting or in-flight jobs had the expected disk states. The box fetched the next batch immediately and reported each result once. Terminal commands stayed serial. Receipts with a safe pre-write connection failure get their first three retries three seconds apart. The existing 20-attempt cap still applies.

The box package passed 146 focused tests, both package typechecks and touched-file lint. The archive extracted on a Windows bench completed six simulated jobs in two polls with outbound sockets blocked. The staging API embeds the virtual box agent. On revision `97eac6feef4e1a30cc27d9c3a69a3cf83880bb55`, Render job `job-dcdrh9tg1s2s73f6f75g` passed the three independent-printer, terminal and receipt checks using simulated devices. A physical Pi and paper were outside these checks. [Staging job results](../qa/jira-comments/attachments/SCRUM-1255/box-printer-staging-checks.png)
