# SCRUM-1139 on staging: the POS party page for a party with no price, and for a settled party

4 December 2026, 02:12 to 02:20 Bangkok (19:12 to 19:20 UTC on 3 December), the park closed.
oto-pos-staging and oto-pos-web-staging live at `ceafa46b6` (the live bundle carries the new
words). oto-api-staging was not deployed: no file under `apps/api` or `packages` changed.

The till: reception, at the invented till "ZZ TEST SCRUM-718 path" only (read back by name), each
in a fresh browser after the release went live; the HR app as the staging administrator. The
harness is `driver.mjs` with `steps/` (posted one at a time; every picture looked at before it was
kept); what it read is in `receipt.json` (names and numbers masked).

## What the pages showed

| | Case | The POS party page | The BEO record |
|---|---|---|---|
| p01, p02 | (a) "ZZ TEST SCRUM-1139 no package", made for this proof, 18 Dec, no package, no money | Party bill: Base package "—", Total "No price yet", Deposit paid "−฿0", Outstanding "—" in grey. Under it: "This party has no package in the OTO App, so it cannot be settled here" and "Take a deposit opens once the party has a price." Buttons: "Take a deposit" (disabled, same words on hover) and "Cannot be settled yet" (disabled), the reason under the action row. The same at 1440 and 1024 wide. No "Fully paid", no ฿0 owed, no green. | Deposit and Still to pay "No quote from the POS"; Money part: "This party has no package in the OTO App, so it cannot be settled here" (`PARTY_NO_PACKAGE`): the same words. |
| p03 | (b) "ZZ TEST SCRUM-1100 deposit", settled 2 Dec, read only | "Party settled · Receipt Z718-000009", Total ฿17600, Deposit paid −฿3000, Cash −฿14600, Outstanding ฿0 in green, "Fully paid" (disabled). | POS breakdown: on the POS bill ฿17,600, deposit paid in advance −฿3,000, Cash −฿14,600, Still to pay ฿0. Equal. |
| p04 | (c) "ZZ TEST SCRUM-1100 refund", settled and refunded the same day (2 Dec), read only | "Settlement refunded · Receipt Z718-000010", package ฿16900, add-ons ฿700, Total ฿17600, Deposit paid −฿500, Outstanding ฿17100; "Refund Z718-R-000001: ฿17100 given back. The deposit of ฿500 stays with the party." | On the POS bill ฿17,600, deposit −฿500, Still to pay ฿17,100. Equal. |
| p05 | (d) "ZZ TEST SCRUM-1100 typed", priced, not settled, read only | As before: package ฿16900, add-ons ฿700, Total ฿17600, Deposit paid −฿2000 (typed in the BEO), Outstanding ฿15600 in amber, "Take balance ฿15600". | Still to pay ฿15,600. Equal. |
| p06 | (e) the phone till (390 wide) for (a) and (b) | (a) Total "No price yet", Outstanding "—", Due "—", the reason in the bill and under "Cannot be settled yet" (disabled). (b) Receipt Z718-000009, Total ฿17600, Deposit paid −฿3000, Cash −฿14600, Outstanding ฿0, "Fully paid". | |

"ZZ TEST VERIFY C party 1" (the verification's own party, archived) is not listed on the till's day
list, so its page could not be opened; (c) used the non-archived refunded party instead.

## Money and clean-up

- No payment of any kind was taken: no cash, card, QR or link. Close Day was not pressed. Nothing was
  sent or printed. Money recorded in this proof: none.
- Writes: the HR app made and then deleted "ZZ TEST SCRUM-1139 no package" (201, 200, 200; DELETE
  204, read back 404). The till signed in, picked the invented till, and asked the platform for the
  party's price (`POST .../settle/preview`, which writes nothing). Its other startup calls for that
  virtual box ran as on every sign-in.
- Harness changes during the run, as `receipt.json` records them:
  - the first find step turned read-only before the till sign-in, which blocked the station pick. That
    till context was signed out (200) and the step reran;
  - the till's own repeat of the station pick on each page load was refused while read-only, and the
    page read normally;
  - the record pictures were taken again with the POS breakdown's last rows in view.
- The till sessions signed out (200 each). The HR app's own logout was refused by the harness's
  read-only guard at STOP, so the administrator's HR app and launcher sessions were left to expire.
  The guard now lets STOP sign out (`driver.mjs`).
