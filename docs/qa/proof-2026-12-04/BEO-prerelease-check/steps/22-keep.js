// The ninth picture drawn again with a caption that says what is in view, then the ten pictures
// (each looked at) copied to the kept folder under their final names.
const { WORK } = S;
const w = (n) => `${WORK}/${n}`;
const c09 = await S.composite('c09b.png', 'e. Family links and sending at Robinson Chalong: no chat, so the send buttons are off and say why; nothing was sent', [
  { caption: 'The record\'s Family links: "Send the menu link" off, with the no-chat words', path: w('r18-family-links.png') },
  { caption: 'The older form over the record (party 1 after the clear): the reminders listed as EXTRA line items, "No quote from the till", Deposit 0 typed', path: w('r19-older-form-send.png') },
]);
const kept = [
  ['r01-settings.png', 'p01-settings-chalong-record-on-deposits-off.png', 'Event Settings, BEO record tab: the record ON at Robinson Chalong (switched by this check), "The POS takes deposits here" OFF there; Central Floresta both ON'],
  ['c02.png', 'p02-new-event-and-steps-chalong.png', 'a: New Event at Robinson Chalong asks the start; Create opens the steps'],
  ['c03.png', 'p03-review-and-record-money-off.png', 'a, b: Review and the record after Finish, Money part with the typed-deposit block'],
  ['c04.png', 'p04-windows-move-plan-time-picker.png', 'b: Event window move-the-plan question; Food & Drinks window with Set at Robinson and the time picker'],
  ['c05.png', 'p05-no-quote-typed-2500-not-on-record.png', 'c: party with no quote, ฿2,500 typed: every home holds it except the record'],
  ['c06.png', 'p06-with-quote-typed-2500-one-figure.png', '4: party with the invented package, ฿2,500 typed: one figure everywhere'],
  ['c07.png', 'p07-papers-staff-beo-kitchen-sheet.png', 'f, d: the two papers as PDFs (nothing printed)'],
  ['c08.png', 'p08-tablet-820-phone-390.png', 'b: the record at 820 and 390'],
  ['c09b.png', 'p09-family-links-no-chat.png', 'e: send buttons at a park with no chat'],
  ['r24-floresta-money-on.png', 'p10-floresta-deposits-on-nothing-to-type.png', 'g: Central Floresta (record ON, deposits ON), read only: nothing to type'],
];
const out = [];
for (const [from, to, what] of kept) out.push(S.keep(w(from), to, what));
return { c09, kept: out };
