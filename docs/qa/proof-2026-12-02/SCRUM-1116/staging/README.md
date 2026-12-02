# SCRUM-1116 staging proof, 2 December 2026

The BEO record: ask before anything is sent to a family, and light colour on the important details.
Proved on oto-api-staging and oto-app-staging both running `443485f98699d68551eac8f34fb0a6d181c60c0d`
(the HR app's own runtime answer, read before any step; the head of main with the 14 commits of
this ticket). Releases: oto-api-staging `dep-dc81oduq1p3s73f0vfe0`, live 13:30 UTC; then
oto-app-staging `dep-dc81r7brjlhs73debfk0`, live 13:34 UTC (the platform first: the window reads its
preview there). No migration.

**How.** `driver.mjs` signed in through the launcher with the staging admin (credentials only
through `need()`) and drove the HR app in Chrome (Playwright) at Central Floresta, where the record
view is on. Steps are in `steps/`, sent one at a time and looked at before the next;
`attempt-01/receipt.json` holds what each step read and every request the pages made.

**Nothing was sent and nothing was written.** Every send window was opened, pictured and closed
with Cancel; Send was never pressed. On top of that, the harness aborted, before it left the browser,
any request of the page that was not a read (the sign-in hand-off excepted) and logged it: over the
whole run it caught none. The pages made 219 requests; the only one that was not a read was the
sign-in hand-off; no request went to a send path (`/beo/menu-link`, `/beo/deposit-request` and its
resend and cancel). The deposit state of all five parties with a chat and of the Mila party was read
before and after: unchanged, no request made, no link that did not exist before. The windows were
opened only on parties where opening them makes nothing (a menu link that already stands for the
saved set menu; an RSVP link the party already holds). Pictures mask the "To" line whole, every link
in a message, and every name met that is not an invented ZZ TEST one.

| Step | What was done | What was seen | Picture |
|---|---|---|---|
| 01 | Read the Mila party, the record switch and the five parties with a family's chat | switch on for Central Floresta only; Mila has no chat; the five chat parties are all at Central Floresta | |
| 02 | The Mila party's record at 1440: as it opens, then Money, then Family links | header "Birthday party [Upcoming]" with the status a green chip; When and Guests on the calm tint with their values in strong ink; Allergy amber "Not recorded · Ask the family" (never green); Deposit and Still to pay grey "No quote from the POS · Why: see Money", not cut; "1 open" amber pills on Event and Food & Drinks, green ticks on Programme and Notes; each part's heading a light band in its dot colour; Party host "Not set" an amber chip. Money: the two rows grey chips and the POS's reason whole in a note box. Family links: "Copy · nothing is sent" over the three copy buttons, "Send to the family's chat" over Send the menu link (off: no chat) | `p01-record-1440.png`, `p02-money-1440.png`, `p03-family-links-1440.png` |
| 03 | The party of 28 Nov booked from the inbox ("ZZ Test Child's 7th Birthday"): Family links, Copy the WhatsApp message; Close | the window "Copy the WhatsApp message", "Nothing is sent. Copy it and paste it in the family's chat.", the language, the message, Close and Copy; Copy not pressed; the focus back on the button | `p04-copy-whatsapp-window.png` |
| 03b | The same party's Money, read only | its last payment link expired: "Link expired · ฿5,000" an amber chip; the status "Tentative" an amber chip | `p05-money-link-expired-1440.png` |
| 04 | The Mila record at 820 and 390 | 820: the strip of parts with the amber pills, the five tinted facts with their short lines; 390: the phone's overview, the allergy amber line, the four facts; no page scrolls sideways at either width | `p05-record-820.png`, `p05-record-390.png`, `p06-record-390-money.png` |
| 05 | A party with a chat (12 Nov, booked from the inbox): Family links, Send the menu link; Cancel | "Send to the family?", "The assistant posts this in the family's chat. It shows in the Inbox.", the To line (the chat's channel and the ending of its handle), the message in English with the menu link; Cancel closed it and gave the focus back to the button. While it was open: the link read and the preview read, nothing else | `p07-send-menu-link-window.png` |
| 06 | The same party's Money: Ask for the deposit by link, ฿1,000, Continue; Cancel | the amount typed first, then the window: Amount ฿1,000 (an amber chip), the message with "Payment link · made when you press Send" and its valid-until time marked, "The marked part is made when you press Send."; Cancel. The party's deposit state read again: no request, as before | `p08-ask-deposit-amount.png`, `p09-ask-deposit-window.png` |
| 07 | The same party, More, "Edit in the older BEO form", Billing, Send the menu choice link; Cancel; the editor closed unsaved | the same window over today's editor | `p10-older-editor-send-window.png` |
| 07b | The same party, Food & Drinks, Edit, "Send the menu link" in the window (story C's button); Cancel; the window closed unsaved | the same send window over the Food & Drinks window; nothing typed, nothing saved, nothing made; the focus back on the button | `p11-food-window-send-window.png` |
| 08 | Everything read again | deposit states unchanged on all six parties; 0 sends, 0 writes caught | |

**What a Send does** is proved by the local checks, not here: `apps/oto-app/tests/beo-send-window-ui.check.ts`,
`beo-record-actions-ui.check.ts`, `party-deposit-ui.check.ts` (Send posts once with the preview's
fingerprint, Cancel and Escape post nothing, a double click sends once, a changed preview is refused
and shown again), `party-send-preview.check.ts` (the relay and its fences) and
`apps/api/test/party-send-preview.test.ts` (each preview equals what its send then posts, and writes
nothing).

**Noted, not changed.** On the 28 Nov party the Deposit cell reads grey "No quote from the POS" while
Money shows its expired link in amber: the cell says what the POS can quote, and the expired link is
said in Money. Its words "Press Request deposit to send a fresh one" are the older panel's; on the
record the button is "Ask for the deposit by link".
