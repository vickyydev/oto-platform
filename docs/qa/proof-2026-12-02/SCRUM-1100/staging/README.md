# SCRUM-1100 part 1 staging proof, 2 December 2026

Story H of the BEO redesign, part 1: H1 a deposit taken at the POS, H2 the party's base price,
deposit and deposit date kept to managers on Edit party, H4 the billing answer's line sources and
the batch read. Proved on staging at main `4bb42c30411bee2448a2bef8946c7c0cda9a2e07` (oto-app-staging
`dep-dc826p15efls73a41nf0`, oto-api-staging `dep-dc828jd9fdbs73cni420`) with the tills at
`1d2fcbebbf8ecaea1ac75ee5d3012e9ee9f1cc81` (oto-pos-staging `dep-dc82fmp5efls73a4on00`,
oto-pos-web-staging `dep-dc82fn49v7es73fugda0`), the fix this proof found (below). The HR app's
runtime answered `4bb42c30…` before the first step. Platform migration **0144_party_payment_deposit
applied** in the api's release (`release-log-api.txt`: 145 migrations recorded, the journal's last
`when` equal; the two new columns read back); the role sync gave `pos:party:deposit_update` to
branch_manager, operator_admin and platform_admin, not to reception, and no custom role holds
either party right. The HR app had no migration (`release-log-hr-app.txt`).

**How.** `driver.mjs` (built on the SCRUM-1094 harness) signed the staging admin into the HR app
through the launcher, and the staging reception, manager and admin logins into the till on its own
origin, each in its own browser context, every one at the invented till **"ZZ TEST SCRUM-718 path"**
(a virtual box, never claimed, no devices: no receipt, band or slip reached paper, and the drawer
kick had nowhere to go). Credentials only through `need()`. Steps in `steps/`, sent one at a time and
looked at before the next; `attempt-01/receipt.json` holds every read, every write the pages made
and the money. Every staff name met is masked on the pictures and replaced in the receipt.

**The two parties** were made through the HR app's own routes at Central Floresta with the park's
"Birthday package, Central Floresta" (10 kids, 6 adults, ฿17,600 on a weekday), **dated 1 December
(yesterday)** on purpose: the platform's party-slip job prints a party's kitchen and bar slips at
the park's real printers on the party's own day, so a party of today or later would reach the real
kitchen. Money is counted on the day it is taken, whatever the party's date.

| Step | What was done | What was seen | Pictures |
|---|---|---|---|
| a | Reception, POS party page of "ZZ TEST SCRUM-1100 deposit": Take a deposit, 3000, Cash, Deposit received | 200, write-back to the HR app `synced`; the deposit under POS activity. **Found:** the page kept "Deposit paid −฿0, Outstanding ฿17600, Take balance ฿17600" until the party was opened again (the bill's quote was not asked again when only the deposit moved). Fixed in `1d2fcbebb` (test first, two page checks), tills redeployed; step e shows the page right away | `p01`, `p02a`, `p02b`, `p03` (the stale page, before the fix) |
| b | The BEO record of that party beside the POS page, the same minute | Deposit cell "฿3,000 paid · 2 Dec · at the POS"; Still to pay **฿14,600** = POS Outstanding ฿14,600, down ฿3,000 from ฿17,600 | `p04`, `p04b` |
| c | End of Day of 2 Dec, Central Floresta, read only (Close Day never pressed) | Party prepayments ฿0 → **฿3,000**; cash line unchanged (฿24,620) | `p05` |
| f | Edit party as reception and as the branch manager; then PATCH /parties/:id straight from each session | reception: base price, deposit, deposit date read-only with "A manager changes the base price and the deposit. Take a deposit on the party page."; the PATCH naming the deposit (฿3,000, the figure it has) **403 PARTY_DEPOSIT_EDIT_FORBIDDEN** "Only a manager changes a party's base price, deposit or deposit date. Nothing was changed…"; the manager: the three fields open, the same PATCH **200** (write-back synced, deposit stays ฿3,000), and ฿2,000 **409 PARTY_DEPOSIT_BELOW_PAID** "฿3,000 was paid at the POS, so the deposit cannot be lower than that. Nothing was changed." | `p06a`, `p06b`, `p06c` |
| d | Settle party (reception): the form shows Deposit paid −฿3,000, balance ฿14,600; Confirm; Cash ฿14,600; Settled, receipt **Z718-000009** | the payment screen lists "Recorded payments: Party deposit ฿3000.00"; the sale's tenders: deposit paid in advance ฿3,000 (no counter) and cash ฿14,600; the BEO record's POS breakdown: "Deposit paid in advance −฿3,000", "Cash −฿14,600", still to pay ฿0; End of Day: cash **+฿14,600**, party prepayments **still ฿3,000** (not counted again) | `p07a`, `p07b`, `p07c`, `p10`, `p10b`, `p09` |
| g, e | "ZZ TEST SCRUM-1100 refund": reception takes ฿500 cash through the page; the till's request then sent **again exactly** (same deposit id, Idempotency-Key and action id) | the page shows −฿500 / ฿17,100 at once, no reload (the fix live); the second answer `x-oto-replay: true`, the same deposit id, one deposit; End of Day party prepayments **+฿500 once**, cash unchanged | `p08a`, `p08b` |
| e | Settled in cash (Z718-000010, ฿17,100), then refunded whole the same day by the manager (a refund needs pos:refund:approve) | refund 200, ฿17,100 handed back in cash, **฿500 retained with the party** (the SCRUM-910 ruling: a deposit stays with its party); afterwards the party page (Deposit paid −฿500, Outstanding ฿17,100), the BEO record (฿500 at the POS, Still to pay ฿17,100) and End of Day (party prepayments ฿3,500 = 3,000 + 500; cash back to ฿39,220) agree | `p11`, `p12`, `p13` |
| H4 | A read-only job on oto-api-staging called the billing answer and the batch read | every quote line names its source (package, included, guests, extra_adults, socks); the batch read gives the deposit party ฿3,000 / ฿14,600 and the refund party ฿0 / ฿17,600 at that moment, equal to the record and the POS | `h4-billing-read.txt` |

**There is no "return the deposit to the family" button.** The deposit's refund path built here is
the settlement's refund, which keeps the deposit with the party for its next settlement (SCRUM-910
ruling, `party-deposit-balance.ts`). Handing a counter deposit back is not in the plan; it waits
for the owner.

**Two refusals on the way, nothing saved:** Settle party was refused twice `STOCK_SHORT` ("Regular
Socks is out of stock") because staging holds no Regular Socks at Central Floresta (the till's
"4 out of stock" banner); both settlements were then made with 0 socks handed out (the socks are
free in the package: the money is the same, no stock was touched). One read-only preview call of
mine was malformed (400).

**Money recorded on staging, all CASH, all at "ZZ TEST SCRUM-718 path", 2 Dec 2026:**

| Party | What | Amount |
|---|---|---|
| ZZ TEST SCRUM-1100 deposit | deposit taken at the POS | ฿3,000 |
| ZZ TEST SCRUM-1100 deposit | settlement Z718-000009, the rest | ฿14,600 |
| ZZ TEST SCRUM-1100 refund | deposit taken at the POS (sent twice, recorded once) | ฿500 |
| ZZ TEST SCRUM-1100 refund | settlement Z718-000010, the rest | ฿17,100 |
| ZZ TEST SCRUM-1100 refund | settlement refunded whole, cash handed back | −฿17,100 |

Net ฿18,100 recorded in cash: End of Day 2 Dec at Central Floresta shows cash +฿14,600 and party
prepayments +฿3,500 from this proof. **What stays on staging:** both parties (dated 1 Dec) —
"ZZ TEST SCRUM-1100 deposit" settled (Z718-000009), "ZZ TEST SCRUM-1100 refund" not settled and
holding its ฿500 deposit; the manager's Edit party of the deposit party (deposit ฿3,000, unchanged)
and the audited refusal. No card, QR or payment link; no message; Close Day not pressed; nothing
printed; the four sessions signed out (receipt `signout`).

**Gates at landing** (unpiped, on the rebased tree): see the Jira comment and `docs/progress/STATUS.md`.
