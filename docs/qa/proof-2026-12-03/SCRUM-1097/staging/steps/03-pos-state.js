// One state of the adults' food, as the POS reads it: the POS party page of the invented party at
// the invented till (its Kitchen plan card, and its Party bill card when asked), the plan the POS read
// (adultsMode and the lines), and the party's kitchen and bar slips drawn on the laptop from that plan
// (sent to no printer). Set before sending: S.stateTag, S.statePic (kept picture's name), S.stateTitle,
// S.expect ({ card: [...], cardNot: [...], kitchen: [...], kitchenNot: [...], mode }). Read only.
const { st, save, raw, composite, tillParty, slipPreview } = S;
const tag = S.stateTag;
S.assert.match(tag ?? '', /^[a-z-]+$/);
st.phase = `03-pos-${tag}`;
const party = S.stateParty ?? st.party;
const r = await tillParty(party.id, party.eventDate, tag);
const kp = r.body?.kitchenPlan ?? null;
S.assert.ok(kp, 'the POS read a kitchen plan');
const card = await raw(r.till, `pos-${tag}-card.png`, { locator: r.cardBox });
let bill = null;
let billText = null;
if (S.withBill) {
  const billTitle = r.till.getByText('Party bill', { exact: true }).first();
  const billBox = billTitle.locator('xpath=ancestor::div[contains(@class,"rounded")][1]');
  await billBox.scrollIntoViewIfNeeded();
  billText = (await billBox.innerText().catch(() => '')).replace(/\s+\n/g, '\n').trim();
  bill = await raw(r.till, `pos-${tag}-bill.png`, { locator: billBox });
}
const slips = await slipPreview(tag, party.title, party.location);
const text = r.cardText;
const kitchenText = JSON.stringify(slips.kitchen ?? {});
const e = S.expect ?? {};
const misses = [
  ...(e.card ?? []).filter((w) => !text.includes(w)).map((w) => `card lacks "${w}"`),
  ...(e.cardNot ?? []).filter((w) => text.includes(w)).map((w) => `card has "${w}"`),
  ...(e.kitchen ?? []).filter((w) => !kitchenText.includes(w)).map((w) => `kitchen slip lacks "${w}"`),
  ...(e.kitchenNot ?? []).filter((w) => kitchenText.includes(w)).map((w) => `kitchen slip has "${w}"`),
  ...(e.barNot ?? []).filter((w) => JSON.stringify(slips.bar ?? {}).includes(w)).map((w) => `bar slip has "${w}"`),
  ...(e.mode !== undefined && kp.adultsMode !== e.mode ? [`adultsMode ${kp.adultsMode} not ${e.mode}`] : []),
];
const lines = (kp.setMenu ?? []).map((l) => ({ name: l.name, chosenOption: l.chosenOption ?? null, choiceGroup: l.choiceGroup ?? null, qty: l.qty ?? null, audience: l.audience ?? null, origin: l.origin ?? null, productCode: l.productCode ?? null, onTillMenu: l.onTillMenu ?? null, adultServing: l.adultServing ? true : undefined }));
st.states = st.states ?? {};
st.states[tag] = { at: new Date().toISOString(), adultsMode: kp.adultsMode ?? '(no key)', kitchen: kp.kitchen ?? null, lines, cardText: text, billText, slips: { kitchen: slips.kitchen, bar: slips.bar, composer: slips.composer }, stations: slips.stations, misses };
save();
S.assert.deepEqual(misses, [], `state ${tag}: ${misses.join('; ')}`);
if (S.statePic) {
  const parts = [{ path: card, caption: 'POS party page: Kitchen plan card (ZZ TEST SCRUM-718 path)' }];
  if (bill && S.billInPic) parts.push({ path: bill, caption: 'POS party page: Party bill card' });
  if (slips.kitchenPng) parts.push({ path: slips.kitchenPng, caption: 'Kitchen slip, preview (not printed)' });
  if (slips.barPng && S.withBar) parts.push({ path: slips.barPng, caption: 'Bar slip, preview (not printed)' });
  await composite(S.statePic, S.stateTitle, parts, `${S.stateTitle}: the POS party page and the slip preview drawn from the plan the POS read`);
}
return st.states[tag];
