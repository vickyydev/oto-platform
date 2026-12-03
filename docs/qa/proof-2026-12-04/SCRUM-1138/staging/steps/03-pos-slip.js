// The party as the POS reads it (S.stateTag): the POS party page of the invented party at the
// invented till (its Kitchen plan card), the plan the POS read, and the party's kitchen slip drawn on
// this laptop from that plan by the platform's own composer (slip-preview.mts; sent to no printer).
// Read only. Each name in S.watch is counted on the card and on the slip.
const { st, save, raw, tillParty, slipPreview } = S;
const tag = S.stateTag;
S.assert.match(tag ?? '', /^[a-z0-9-]+$/);
st.phase = `03-pos-${tag}`;
const party = st.party;
const r = await tillParty(party.id, party.eventDate, tag);
const kp = r.body?.kitchenPlan ?? null;
S.assert.ok(kp, 'the POS read a kitchen plan');
const card = await raw(r.till, `pos-${tag}-card.png`, { locator: r.cardBox });
const slips = await slipPreview(tag, party.title, party.location);
const watch = S.watch ?? [];
const countIn = (text, name) => (String(text).toLowerCase().match(new RegExp(name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length;
const slipText = (slips.kitchen?.lines ?? []).join('\n');
st.states = st.states ?? {};
st.states[tag] = {
  at: new Date().toISOString(),
  planLines: (kp.setMenu ?? []).map((l) => ({ name: l.name, chosenOption: l.chosenOption ?? null, choiceGroup: l.choiceGroup ?? null, qty: l.qty ?? null, audience: l.audience ?? null, origin: l.origin ?? null })),
  cardCounts: Object.fromEntries(watch.map((n) => [n, countIn(r.cardText, n)])),
  slipLines: slips.kitchen?.lines ?? [],
  slipCounts: Object.fromEntries(watch.map((n) => [n, countIn(slipText, n)])),
  composer: slips.composer,
};
save();
return { ...st.states[tag], card, slip: slips.kitchenPng };
