// The pictures kept (each raw picture looked at before; every staff, account or guest name met,
// phone-shaped and email-shaped text and the account corner masked; a park's own party never
// pictured). BROKEN items first, then at most ten key WORKS screens. Drawn on this laptop.
const { composite, keep, WORK } = S;
const w = (n) => `${WORK}/${n}`;
const made = [];
await composite('x1-party-c-pos-fully-paid-beside-record.png', 'Party C (no package): the POS party page says Outstanding ฿0 and "Fully paid"; the BEO record says No quote from the POS', [{ path: w('c-pos-party.png'), caption: 'POS party page, reception, ZZ TEST SCRUM-718 path' }, { path: w('c-record-money.png'), caption: 'BEO record, Money part (HR app, administrator, 1440)' }]);
made.push(keep('x1-party-c-pos-fully-paid-beside-record.png', 'x1-party-c-pos-fully-paid-beside-record.png', 'BROKEN: party C on the POS (฿0, Fully paid) beside its record (No quote from the POS, the reason)'));
await composite('x2-settled-pos-deposit-zero-beside-record.png', 'Party B settled: the POS party page reads Total ฿0 · Deposit paid −฿0; the record reads Deposit ฿2,000 paid and the POS breakdown ฿21,610', [{ path: w('b-pos-after-settle.png'), caption: 'POS party page after Settle (reception)' }, { path: w('b-record-breakdown-after-settle.png'), caption: 'BEO record, Money part with the POS breakdown' }]);
made.push(keep('x2-settled-pos-deposit-zero-beside-record.png', 'x2-settled-pos-deposit-zero-beside-record.png', 'BROKEN: settled party B, the POS party bill (฿0, deposit −฿0) beside the record (฿2,000 paid, ฿21,610 on the POS bill)'));
await composite('k01-pos-party-b-and-slips.png', 'Party B on the POS: the bill, the programme (outside company), the kitchen plan with Pad Thai for the kids (3) and the adults (4) on two lines, and the slips drawn from the plan the POS read (not printed)', [{ path: w('b-pos-first-kitchen.png'), caption: 'POS party page (reception)' }, { path: w('slip-b-first-kitchen.png'), caption: 'Kitchen slip, preview' }, { path: w('slip-b-first-bar.png'), caption: 'Bar slip, preview' }]);
made.push(keep('k01-pos-party-b-and-slips.png', 'k01-pos-party-b-and-slips.png', 'WORKS: POS party page B and the slip previews'));
await composite('k02-deposit-pos-beside-record.png', 'Take a deposit ฿2,000 cash: the POS page at once (no reload) and the BEO record the same minute', [{ path: w('b-pos-after-deposit-no-reload.png'), caption: 'POS party page right after Done' }, { path: w('b-record-after-deposit.png'), caption: 'BEO record, Money part' }]);
made.push(keep('k02-deposit-pos-beside-record.png', 'k02-deposit-pos-beside-record.png', 'WORKS: the deposit on the POS and the record'));
made.push(keep('edit-party-rec.png', 'k03-edit-party-reception-read-only.png', 'WORKS: Edit party as reception, base price and deposit read-only with the words'));
made.push(keep('edit-party-mgr-below-paid.png', 'k04-edit-party-manager-below-paid-refused.png', 'WORKS: Edit party as the manager, fields open, a deposit below what was paid refused in words'));
await composite('k05-end-of-day.png', 'End of Day, Central Floresta, 3 Dec (read only, Close Day never pressed): after the deposit, after the settlement, after the refund', [{ path: w('eod-after-deposit.png'), caption: 'After the ฿2,000 deposit' }, { path: w('eod-after-settle.png'), caption: 'After the ฿19,610 cash settlement' }, { path: w('eod-after-refund.png'), caption: 'After the same-day refund' }]);
made.push(keep('k05-end-of-day.png', 'k05-end-of-day.png', 'WORKS: End of Day party prepayments and cash'));
made.push(keep('b-after-refund-sale.png', 'k06-settlement-receipt-and-refund.png', 'WORKS: the settlement sale (deposit and cash), refunded whole, the deposit staying with the party'));
made.push(keep('b-older-form-billing.png', 'k07-older-form-billing-read-only.png', 'WORKS: the older BEO form, Billing: the deposit read-only'));
made.push(keep('b-after-settle-add-dish-question.png', 'k08-after-settlement-bill-question.png', 'WORKS: a dish added after settlement asks the bill question (answered Cancel)'));
made.push(keep('lock-screen-reset-no-account.png', 'k09-lock-screen-reset-refused.png', 'WORKS: the till lock screen refuses a reset for an invented number in words and stays on the phone step'));
S.save();
return made;
