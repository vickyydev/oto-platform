# Owner's till review, 12 December 2026 (SCRUM-1271 to SCRUM-1289)

**State:** planned and answered; handed to Codex on 12 Dec with [the release plan](../../../handover/CODEX_RELEASE_PLAN_2026-12-12.md). Points 1–8 were
seen on staging, point 9 on the F&B payment screen. Pictures (personal details blacked out) are
on each Jira ticket.

| # | Ticket | What | Plan in one line | Decisions |
|---|---|---|---|---|
| 1 | SCRUM-1271 | Drop-off form: tapping a tick line's words does not tick it on the customer display | The whole row toggles; the circle only shows the state; browser test taps the words | none |
| 2 | SCRUM-1272 | "Is this still your child?" needs Continue after the last Confirm | Move on by itself after about one second; if anything is missing, scroll to it, outline it, say what to fix in the guest's language | ANSWERED 08:29: 1 second at most |
| 3 | SCRUM-1273 | Staff answer "Still matches / Take a new one"; guest presses Done | Guest sees the saved photo and picks "Same photo" or "Take a new photo"; form finishes by itself when consent, ticks and photos are done; photo wording corrected | ANSWERED 08:29: staff can still change it; pause 1 second at most |
| 4 | SCRUM-1274 | F&B tabs button floats under the logo on History | Move it beside "Waiting for pickup" (iPad and phone) | none |
| 5 | SCRUM-1275 | Every sale is its own History row | One family row with later orders folded under it; family page groups tickets and care, F&B, Shop with today's actions; grouping only, money unchanged. Mock-up on the ticket | ANSWERED 12 Dec: D1 till-linked orders + any sale to the same member phone that day; D2–D5 yes |
| 6 | SCRUM-1276 | Refund by item refunds a whole ticket only (socks, drop-off service come with it) | Each ticket's paid parts refundable alone; child ticket takes its add-ons; included adults not refundable | ANSWERED 08:29: drop-off service after check-in managers only; socks back to stock automatically |
| 7 | SCRUM-1277 | The three "Please confirm" lines stay English in other languages | Built-in translations for the three standard lines; optional per-language text in Admin; English fall-back | ANSWERED 08:29: Codex's wording released as written |
| 8 | SCRUM-1278 | Add nanny not visible | Pictures were staging (older build without it; production has it since 11 Dec 20:36). Show it on every order, greyed with reason and next step when not possible; check age before the form; bring staging to the production build | ANSWERED 08:29: no child ticket = "Add a child ticket first" + open Add to this order; any age (row 11) |
| 9 | SCRUM-1279 | "Add wristband credit" sits inside the payment-method grid and breaks the row | Own full-width row above the methods; Cash, Card, PromptPay back in one row | none |
| 10 | SCRUM-1280 | Returning guest cannot correct their own name and phone on the drop-off form | Fields editable on the display; saved to the member with who and when; staff see "changed by the guest"; reverses the 19 Nov SCRUM-1018 rule | ANSWERED 08:29: phone replaces the profile number; a number owned by another member (08:41): used for this visit only, profile keeps its number, staff see a notice |
| 11 | SCRUM-1278 (ruling) | Nanny for a child of any age ("fix it properly") | Nanny selectable at any age as the family's choice; age bands keep the minimum per age | ANSWERED 08:22: any age, family's choice |
| 12 | SCRUM-1281 | Wristband scan window lacks Add time | Add time button in the scan window, same flow as History | none |
| 13 | SCRUM-1282 | Nanny's name on the child's wristband | "Nanny: name" line on the kids band; reprint offered at assignment; box release | ANSWERED: nickname; till offers a reprint when reassigned |
| 14 | SCRUM-1283 | Guests scroll the drop-off form themselves | Form scrolls to the next empty required field after each answer and highlights it | none |
| 15 | SCRUM-1284 | iPad keyboard not opening on the discount field; voucher window under the keyboard | Every typed field opens the keyboard; windows sit above the keyboard | none |
| 16 | SCRUM-1285 | Customer display lock screen and first screen | No lock screen; welcome screen while waiting; language choice in English. Design for approval first | APPROVED 08:22 with changes: only the lock screen becomes Waiting (English only, no language cycling); language choice keeps its old layout with an English heading; thank-you screen yes |
| 17 | SCRUM-1286 | Vouchers on production | Install the 11 flyer types (rehearsed 11 Dec); link free-item types to products; read old web-link QR codes without opening them; booth stops printing old links | D1 ANSWERED: Free Kids Pizza, OTO CS bracelet, Mystery Box (create if missing); D2 ANSWERED 08:41: Airport, School and Google flyers work once, at reception or the restaurant, whichever first |
| 18 | SCRUM-1287 | Free pizza voucher held on the order | ฿0 held line; "Send pizza to kitchen" from History; released if unused that day | ANSWERED: unredeemed by day end = counted as used |
| 19 | SCRUM-1288 | Vouchers stack, one per child | Up to one voucher per child ticket; each applies to its own child | ANSWERED: percentage on the item the voucher offers |
| 20 | SCRUM-1289 | F&B station names | 208 → Bar 1 (+ backup), 206 → Bar 2 (+ backup); prefixes unchanged; done by Claude on the owner's yes | APPROVED: after closing 12 Dec, prefixes unchanged |

## Code facts (production build 09576cd73)

- Tick rows: `apps/pos/src/components/till/ConsentCapture.tsx` (label + checkbox per row).
- Child review and Done: `apps/pos/src/components/till/PublicConsentCapture.tsx`, `apps/pos/src/lib/consentFinish.ts`.
- Saved photo answer: `apps/pos/src/components/till/SupervisionGate.tsx`, `FormPhotoControls.tsx` (SCRUM-1018).
- F&B tabs button: `apps/pos/src/pages/History.tsx` (`GuestTabs` near the top; `WaitingFoodPickups` in the filter row).
- Refund items: `refundItemOptions` used by `apps/pos/src/components/history/SaleDetail.tsx`, `RefundModal.tsx`.
- Confirmation texts: the park's supervision policy (`packages/shared/src/supervision.ts` defaults), printed as stored.
- Add nanny: `apps/pos/src/components/history/SupervisionAdditions.tsx`, `OrderEdit.tsx`; age check in `apps/api/src/services/sale-supervision-additions.ts`.
- Locked guardian name and phone: `ConsentCapture.tsx` (~line 139, 634), `PublicConsentCapture.tsx` (~line 1019).
- Credit button: `apps/pos/src/components/fnb/FnbPayment.tsx` renders `OrderCreditBands` inside the method grid.
