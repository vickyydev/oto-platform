# SCRUM-1167 staging proof, 4 December 2026

The BEO record where deposits are typed: the deposit a party holds shows when the platform gives no
quote, the Events month totals say why they have no figure, and the Money part and the Staff BEO say
what is true where a manager types the deposit. Contract: PART_ROUTES 18.2, 24.2 and 24.3. The
faults are B1, W1, W11 and W12 of the
[pre-release check](../../BEO-prerelease-check/README.md).

**What staging ran.** oto-app-staging `dep-dc8t5gui0phs73cbj290`, live at 20:39:47 UTC on 3 December
(03:39 Bangkok, 4 December) at `846c027e93abd032aa82b6c708b7f413f1a5b9d0`. The HR app answered that
commit at sign-in. No other service changed. No migration.

**How.** `driver.mjs` (the pre-release check's harness) signs the staging administrator into the HR
app through the launcher; credentials come only through `need()`. The steps in `steps/` ran one at a
time, each answer read before the next; `receipt.json` holds every write. Every send or print path
was aborted before it left the browser, and the reading steps aborted every write: nothing was
aborted (`blocked: 0`). The papers were read as PDF files (GET only) and turned into pictures on this
laptop. Every picture was looked at before it was kept; they show only invented parties.

**The settings, read first and last.** Robinson Chalong: BEO record on, "The POS takes deposits
here" off (the way both parks of the live app will be). Central Floresta: both on. Not touched.

## The invented parties

| Party | What it was |
|---|---|
| "ZZ TEST SCRUM-1167 no quote" | Robinson Chalong, Wed 2 Dec 2026, 14:00 to 17:00, 10 kids and 4 adults, no package, one invented show on the bill ("ZZ TEST Bubble Show"). Made at 20:40:17 UTC, after the deploy. The platform answered `no_quote` ("This party has no package in the OTO App, so it cannot be settled here") |
| "ZZ TEST SCRUM-1167 on" | Central Floresta, Tue 1 Dec 2026, the same invented show, made only to read its Staff BEO: no invented party there had a show on the bill, and the existing ones were only read |

## What was seen

| | Seen | Picture |
|---|---|---|
| Before any deposit, 1440 | Deposit and Still to pay "No quote from the POS / Why: see Money", grey, as before. Money part: "price from the POS" beside its title, then "The price is the POS's quote of the party's package and extras." / "A manager records the deposit in the BEO.", the reason in the note, "Record a deposit paid" | p01 |
| December totals at Robinson Chalong, before | Total Revenue and Deposits Collected "No quote from the POS" (the pre-release check read "POS not reachable") | p01, p06 |
| ฿2,000 typed in the record's Money part, paid 3 Dec (one `PUT …/beo/billing`, 201) | 1440: Deposit fact "฿2,000 paid / 3 Dec · recorded in the BEO", green; Money row "Paid 3 Dec, recorded in the BEO" with a green ฿2,000; Still to pay "No quote from the POS / Why: see Money", grey, and the reason whole in the note; the button "Change the deposit paid"; the link button "Ask for another payment by link" | p02 |
| The same at 820 (upright tablet) | Deposit "฿2,000 paid / 3 Dec · in the BEO", Still to pay "No POS quote / Why: see Money"; nothing cut, no sideways scroll | p03 |
| The same at 390 (phone) | Overview: Deposit "฿2,000 paid / 3 Dec · in the BEO" (green), Still to pay "No POS quote". Money page: "Price from the POS", "Paid 3 Dec, recorded in the BEO ฿2,000", Still to pay "No quote from the POS" with its reason; no sideways scroll | p04 |
| December totals after ฿2,000 | Deposits Collected "฿2,000 app estimate", Confirmed Events 1, Total Revenue "No quote from the POS" | p06 |
| Changed to ฿2,500 on the Events page's Edit Event (PATCH 200, nothing kept) | The record: "฿2,500 paid · 3 Dec · recorded in the BEO", the Money row ฿2,500; Still to pay still "No quote from the POS". The totals "฿2,500 app estimate" | p05, p06 |
| Staff BEO, Robinson Chalong | "Extras on the bill: ZZ TEST Bubble Show · no money on this sheet"; no "deposit and bill on the POS" | p07 |
| Central Floresta, read only on "ZZ TEST 1028 Staff BEO" | Money part "from the POS · read-only", "The POS holds the bill. These are its figures: nothing here is typed in or added up in the BEO.", "Take it at the POS with “Take a deposit”…", no typing box; Deposit and Still to pay "No quote from the POS". As in the SCRUM-1137 proof of 3 December. Its routes read the same before and after, and nothing was written | p08 |
| Staff BEO, Central Floresta | "Extras on the bill: ZZ TEST Bubble Show · deposit and bill on the POS, no money on this sheet", as before | p07 |

Every home read by route agreed: the event's prepayment, the BEO's one deposit (฿2,000 then ฿2,500,
2026-12-03) and the platform's `no_quote`.

## Money, messages and clean-up

- No money was taken and nothing was sent or printed: no till, no payment link, no Close Day. The
  ฿2,000 and ฿2,500 were figures typed on an invented party.
- Both invented parties were deleted (204 each) and read back 404; their shows go with them (the
  table's rows are deleted with the party). No "ZZ TEST SCRUM-1167" party is left.
- The four settings read back as found. The session was signed out (HR app 200, launcher 200).

## Files

- `p01` to `p08`: the pictures.
- `driver.mjs`, `pdf-pictures.py`, `steps/`: the harness and the steps, in the order run.
- `receipt.json`: every write and every reading as the harness saw it.
