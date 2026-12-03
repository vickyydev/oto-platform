// The ten kept pictures, drawn from the raw ones (each raw picture already masked), on a local page
// with no network, into the scratch folder; each is looked at before it is copied for the record.
const { WORK } = S;
const w = (n) => `${WORK}/${n}`;
const made = {};
made.p01 = w('r01-settings.png');
made.p02 = await S.composite('c02.png', 'a. New Event at Robinson Chalong asks the start time; Create opens the new party\'s steps', [
  { caption: 'New Event, Robinson Chalong: Start time asked (empty), no preset kids or adults, no money field', path: w('r02-new-event-chalong.png') },
  { caption: 'Create opened the steps on Event ("Step 1 of 4"); the summary\'s money reads the POS: no quote', path: w('r03-steps-event.png') },
]);
made.p03 = await S.composite('c03.png', 'a and b. Review with its Change links; Finish opened the record; its Money part with deposits OFF', [
  { caption: 'Review: Event, Food & Drinks, Programme, Notes, each with Change; Finish', path: w('r05-review.png') },
  { caption: 'The record after Finish, Money part: the managers\' typed deposit ("Record a deposit paid")', path: w('r06-record-money-off.png') },
]);
made.p04 = await S.composite('c04.png', 'b. Event window: "Move the whole plan by +60 min?"; Food & Drinks window: Set at Robinson and a time picked', [
  { caption: 'Event window: start 14:00 -> 15:00 asks to move the whole plan (Move all, then one Save)', path: w('r07-event-move-plan.png') },
  { caption: 'Food & Drinks window: the set menu "Set at Robinson", the kids\' served time picked (15 then 30)', path: w('r07-time-picker-fw-kids-time.png') },
]);
made.p05 = await S.composite('c05.png', 'c. Party 1, NO quote (no package): ฿2,500 typed. Every home holds ฿2,500 except the record, which shows no figure at all', [
  { caption: 'The record: Deposit and Still to pay read "No quote from the POS"; the Money part shows no ฿2,500 anywhere', path: w('k-p1-record-2500.png') },
  { caption: '"Change the deposit paid" dialog: "It is ฿2,500 now." (the only place on the record)', path: w('k-p1-dialog-2500.png') },
  { caption: 'Older form, Billing: Deposit Paid 2500 · 2 Dec (and its own Financial Summary ฿0, Outstanding ฿0)', path: w('r11-p1-2500-older-billing.png') },
  { caption: 'Older form, Party Details: Deposit 2,500 · 2 Dec', path: w('r12-p1-2500-older-party-details.png') },
  { caption: 'Events page, Edit Event: Prepayment Amount 2500 · 2 Dec (typed, as before)', path: w('r13-p1-2500-edit-event.png') },
  { caption: 'Events calendar preview: "Deposit: ฿2,500 · Dec 2, 2026 · app estimate"; Still to pay "No quote from the POS"', path: w('k-p1-preview-2500.png') },
  { caption: 'Events list card: no money line (no total to show)', path: w('r14-p1-2500-card.png') },
], 700);
made.p06 = await S.composite('c06.png', 'Item 4. Party 2, WITH a quote (the invented package, ฿14,000): ฿2,500 typed. One figure in every home, Still to pay follows', [
  { caption: 'The record: Deposit "฿2,500 paid · 2 Dec · recorded in the BEO", Still to pay ฿11,500 from the POS', path: w('k-p2-record-2500.png') },
  { caption: 'Older form, Billing: Deposit Paid 2500 · 2 Dec', path: w('r11-p2-2500-older-billing.png') },
  { caption: 'Older form, Party Details: Deposit 2,500 · 2 Dec', path: w('r12-p2-2500-older-party-details.png') },
  { caption: 'Events page, Edit Event: Prepayment Amount 2500 · 2 Dec', path: w('r13-p2-2500-edit-event.png') },
  { caption: 'Events calendar preview: Deposit ฿2,500 · Still to pay ฿11,500', path: w('k-p2-preview-2500.png') },
  { caption: 'Events list card: ฿14,000 (what the party comes to at the POS)', path: w('r14-p2-2500-card.png') },
], 700);
made.p07 = await S.composite('c07.png', 'f and d. Party 1\'s papers as PDFs (nothing printed): programme, allergy and food; the Staff BEO\'s "deposit and bill on the POS"', [
  { caption: 'Staff BEO (PDF, page 1 of 1)', path: w('paper-staff-p1.png') },
  { caption: 'Kitchen sheet (PDF, page 1 of 1)', path: w('paper-kitchen-p1.png') },
], 760);
made.p08 = await S.composite('c08.png', 'b. Party 1 on an upright tablet (820) and a phone (390): no sideways scroll; a phone sends a typed deposit to a tablet or computer', [
  { caption: 'Upright tablet 820: the Money part with "Record a deposit paid"', path: w('r20-tablet-820-money.png') },
  { caption: 'Phone 390: the overview', path: w('r22-phone-overview.png') },
  { caption: 'Phone 390: the Money page: "recorded on a tablet or computer"', path: w('r23-phone-money.png') },
], 520);
made.p09 = await S.composite('c09.png', 'e. Family links and sending at Robinson Chalong: no chat, so every send button is off and says why; nothing was sent', [
  { caption: 'The record\'s Family links: "Send the menu link" off, with the no-chat words', path: w('r18-family-links.png') },
  { caption: 'The older form over the record: its deposit request off (no chat)', path: w('r19-older-form-send.png') },
]);
made.p10 = w('r24-floresta-money-on.png');
return made;
