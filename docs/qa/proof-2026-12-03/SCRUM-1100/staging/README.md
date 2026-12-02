# SCRUM-1100 part 2 staging proof, 3 December 2026

Story H of the BEO redesign, part 2: H3 the POS's Edit party sends no activities and the POS party
page lists the programme; H5 no screen of the HR app types a party's deposit, Edit Event's money is
read-only for a birthday, and the Events page's cards and month totals come from the POS (or say
"app estimate"). Contract: `PART_ROUTES.md` section 24.

**What staging ran for the final proof (attempt-06):** oto-app-staging at
`a23f35ed8ee89852b1752339df672f981bea46ae` (deploy `dep-dc8ah9uk1f9s7384qaig`; the app's runtime
answered this commit before the first step), oto-api-staging at `ac0730934` (`dep-dc8a1415efls73dli2h0`),
the tills (oto-pos-staging `dep-dc89667lk1mc73bit10g`, oto-pos-web-staging
`dep-dc8966bm8hqs73bcj78g`) at `4f6a48f1b`. No migration in part 2 (neither the platform's nor the
HR app's).

**How.** `driver.mjs` (the part 1 harness) signs the staging admin into the HR app through the
launcher and reception into the till on its own origin, always at the invented till **"ZZ TEST
SCRUM-718 path"**; credentials only through `need()`. Steps in `steps/`, one at a time, each looked
at before the next; every `attempt-NN/receipt.json` and `before/before.json` holds what was read,
with every name met replaced. Pictures mask every staff name; a party of the park's own is
photographed only on its summary bar and Money part, every key fact but the two money cells masked.

## Before the release (read on the HR app at `7f5086733`)

- No party of the park's own with a deposit holds a POS quote: 76 parties at Central Floresta carry
  a deposit, every one "no quote" at the POS (no package in the OTO App). The newest, 8 Dec, ฿4,000
  (paid through the chat), was read: both cells "No quote from the POS", its Money part
  "Deposit paid · ฿4,000" (`before/b01-older-party-before-release.png`).
- So the case "a deposit typed in the BEO beside a POS quote" was made on an invented party before
  the release, through the manager door this release removes: **"ZZ TEST SCRUM-1100 typed"**
  (Central Floresta, the park's "Birthday package, Central Floresta", dated 2 Dec so the party-slip
  job never prints it; its new-party steps finished), deposit **฿2,000 typed** ("Record a deposit
  paid"). Read: Deposit "฿2,000 paid 3 Dec · recorded in the BEO", Still to pay **฿15,600** from the
  POS (`before/b02-typed-party-before-release.png`).

## After the release

| Point | What was seen | Pictures (attempt-06) |
|---|---|---|
| a | The record of "ZZ TEST SCRUM-1100 deposit" (฿3,000 taken at the POS in part 1): no box or button to type a deposit, no "From the till" or "Deposit from the family chat" card; the Money part says "Take it at the POS with “Take a deposit” on the party's page…". Today's editor (More, "Edit in the older BEO form"): Event info shows the deposit ฿3,000 read-only with "Cash or bank deposit? Take it at the POS with “Take a deposit”"; the Billing section shows "Deposit Paid: ฿3,000 · 2 Dec 2026" read-only (no Deposit Paid or Date Paid box). Closed without Save; no write | `p01-deposit-party-record-money.png`, `p03c-older-form-billing-deposit.png` |
| b | The deposit party still says "฿3,000 paid 2 Dec · at the POS". The typed party: "฿2,000 paid 3 Dec · recorded in the BEO", Still to pay **฿15,600**, the POS quote 1,760,000 / 200,000 / 1,560,000 satang, all equal to before. The park's older party (names masked): both cells "No quote from the POS" as before, its ฿4,000 still in its Money part | `p02b-typed-party-record-after.png`, `p02-older-party-record-after.png` |
| c | Events, calendar, Central Floresta, December 2026: Total Events 14, **Total Revenue ฿70,400 · app estimate**, **Deposits Collected ฿9,501 · app estimate**, Confirmed 5. Each of the 12 December parties asked of the POS alone (the record's own read) equals the page's batch figure; the totals worked out from those single reads equal the page's (the 4 parties the POS prices: ฿17,600 each, deposits ฿500 + ฿2,000 + ฿0 + the settled party's ฿3,000; the 9 the POS cannot price add the app's own deposits ฿4,001, marked "app estimate"). Three cards beside their POS party pages: refund ฿17,600 (POS Total ฿17,600, Deposit −฿500, Outstanding ฿17,100), typed ฿17,600 (฿17,600, −฿2,000, ฿15,600), cards ฿17,600 (฿17,600, −฿0, ฿17,600) | `p04-events-december-totals.png`, `p05-card-beside-pos-1.png` to `-3.png` |
| d | "ZZ TEST SCRUM-1100 cards" given one programme activity in the HR app ("ZZ TEST Magician", 11:00, outside company: never on the POS bill). The POS party page lists it under Programme ("11:00 · ZZ TEST Magician · Outside company"). Edit party has no Activities box; its Decoration was changed and saved, then put back (two PATCHes, each naming only `decoration` with its ids: no `activities`); the programme in the HR app read before, between and after: the same rows, the same Programme version | `p07-pos-party-programme.png`, `p08-pos-edit-party-no-activities.png` |
| e | Edit Event on the cards party: Payment Details read-only with "A party's price and deposit are the POS's. The deposit is paid by payment link or taken at the POS with “Take a deposit”…" (closed with Cancel). The page's own Save sent with Total Value +1,000 and Prepayment +1,000: 200 with `moneyKept` ("The Total Value was not changed: a party's price and deposit are the POS's…") and `depositSave` ("The deposit was not changed (it stays none)…"); read back, the event and the POS quote are unchanged | `p09-edit-event-money-read-only.png` |

## What the proof found, and what was fixed on the way (each with its test first)

1. **attempt-01: the older form's Billing section said "Deposit Paid: ฿0"** for the deposit party
   while the same form's Event info, the record and the POS said ฿3,000. Its billing record was made
   after the deposit (by the settlement's additional bill) and holds no deposit of its own; the
   server reads the one deposit past it. Fixed in `4fcc30152` (the summary reads the one deposit in
   the server's order); attempt-02 onward show ฿3,000.
2. **attempt-02: every Events card and the month's revenue said "POS not reachable".** The platform
   prices each party as the till's Settle preview, about a second each (most of it the HR app view's
   whole kitchen plan, 0.5 to 1.3 s a row, measured by a read-only job); 12 parties took 13 s, and
   the page's two reads at once both passed the HR app's 30 s wait. A first try, three parties at a
   time on the platform (`90fcd651e`, attempt-04), made no difference alone (14.8 s) and with two
   batches the platform's view reads were cancelled ("database error"); it was **reverted at once**
   (`ac0730934`) and the platform redeployed. The fix is the HR app's (`a0e3f7b57`): reads of at
   most 8 parties, one platform read at a time. attempt-05/06: two reads at once both answer (23 s
   and 28 s) with the POS's figures.
3. **attempt-05: the HR app stopped once** (23:12 UTC): the database closed an idle connection
   ("Connection terminated unexpectedly") and the app's pool had no 'error' listener, so the process
   exited and Render restarted it (the only such line in 72 hours of its log). Fixed in `a23f35ed8`
   (said in the log, the app carries on, as the platform's pool does).

Attempts 03 and 04 hold only timing reads. Two harness slips of mine, no effect on staging: a shell
line waiting on input stopped attempt-02's session, and the first Edit party try changed the POS
notes, which the till keeps in the OTO App ("Not saved here"), so nothing was sent.

## Money on staging

**No money was taken in this proof: ฿0 at any till, no tender, no payment link, no card, no QR,
Close Day not pressed, nothing printed, no message.** Recorded figures, all on invented parties at
Central Floresta: the ฿2,000 deposit TYPED in the BEO on "ZZ TEST SCRUM-1100 typed" before the
release (a figure on the party, not money in a drawer; it is not in End of Day). The Edit Event
Save of +1,000 was kept, not written.

**What stays on staging:** "ZZ TEST SCRUM-1100 typed" (2 Dec, package, ฿2,000 typed deposit, steps
finished) and "ZZ TEST SCRUM-1100 cards" (2 Dec, package, no deposit, steps finished, the activity
"ZZ TEST Magician" 11:00 outside company, Decoration back as it was), both unsettled; part 1's two
parties as part 1 left them. The sessions were signed out.
