# Owner's till review, 12 December 2026 (SCRUM-1271 to SCRUM-1280)

**State:** recorded and planned only. Nothing is built until the owner approves. Points 1–8 were
seen on staging, point 9 on the F&B payment screen. Pictures (personal details blacked out) are
on each Jira ticket.

| # | Ticket | What | Plan in one line | Decisions |
|---|---|---|---|---|
| 1 | SCRUM-1271 | Drop-off form: tapping a tick line's words does not tick it on the customer display | The whole row toggles; the circle only shows the state; browser test taps the words | none |
| 2 | SCRUM-1272 | "Is this still your child?" needs Continue after the last Confirm | Move on by itself after about one second; if anything is missing, scroll to it, outline it, say what to fix in the guest's language | D1 pause length |
| 3 | SCRUM-1273 | Staff answer "Still matches / Take a new one"; guest presses Done | Guest sees the saved photo and picks "Same photo" or "Take a new photo"; form finishes by itself when consent, ticks and photos are done; photo wording corrected | D1 guest alone or staff can change; D2 pause |
| 4 | SCRUM-1274 | F&B tabs button floats under the logo on History | Move it beside "Waiting for pickup" (iPad and phone) | none |
| 5 | SCRUM-1275 | Every sale is its own History row | One family row with later orders folded under it; family page groups tickets and care, F&B, Shop with today's actions; grouping only, money unchanged. Mock-up on the ticket | ANSWERED 12 Dec: D1 till-linked orders + any sale to the same member phone that day; D2–D5 yes |
| 6 | SCRUM-1276 | Refund by item refunds a whole ticket only (socks, drop-off service come with it) | Each ticket's paid parts refundable alone; child ticket takes its add-ons; included adults not refundable | D1 drop-off service after check-in; D2 socks back to stock |
| 7 | SCRUM-1277 | The three "Please confirm" lines stay English in other languages | Built-in translations for the three standard lines; optional per-language text in Admin; English fall-back | D1 who checks the wording |
| 8 | SCRUM-1278 | Add nanny not visible | Pictures were staging (older build without it; production has it since 11 Dec 20:36). Show it on every order, greyed with reason and next step when not possible; check age before the form; bring staging to the production build | D1 sell child ticket + nanny together; D2 manager age override |
| 9 | SCRUM-1279 | "Add wristband credit" sits inside the payment-method grid and breaks the row | Own full-width row above the methods; Cash, Card, PromptPay back in one row | none |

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
