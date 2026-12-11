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
