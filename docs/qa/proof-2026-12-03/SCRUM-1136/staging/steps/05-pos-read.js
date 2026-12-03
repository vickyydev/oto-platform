// Read only: the times the Food & Drinks window saved, as the record's Food part shows them and as the
// POS reads the party's plan (the till's party page on the party's day, at the invented till; the read
// it takes is `GET /api/parties/:id`, the read the slip job takes too). One kept picture: the record's
// Food part beside the POS's Kitchen plan card. S.posTag names the read; S.posPic the kept picture.
const { A, st, save, raw, composite } = S;
const tag = S.posTag ?? 'after-food';
st.phase = `05-pos-read-${tag}`;
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1100 });
await page.goto(`${S.APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await S.sleep(1500);
await page.getByTestId('beo-record-part-food').click();
await S.sleep(1200);
const pane = page.getByTestId('beo-record-pane-food');
await pane.waitFor({ timeout: 30000 });
const recordText = (await pane.innerText()).replace(/\s+/g, ' ').trim();
const recordPng = await raw(page, `record-food-${tag}.png`, { locator: pane });
const pos = await S.tillParty(id, st.party.eventDate, tag);
const kp = pos.body?.kitchenPlan ?? null;
const posRead = kp ? Object.fromEntries(Object.entries(kp).filter(([k, v]) => /time|readyBy|slips/i.test(k) && (typeof v === 'string' || v === null))) : null;
const posPng = await raw(pos.till, `pos-card-${tag}.png`, { locator: pos.cardBox });
const out = { at: new Date().toISOString(), recordText: recordText.slice(0, 700), posCard: pos.cardText.slice(0, 700), posRead, posReadKeys: kp ? Object.keys(kp) : null, days: pos.days, stored: await S.timesOf(id) };
if (S.posPic) {
  out.picture = await composite(S.posPic, 'ZZ TEST SCRUM-1136 times: the saved times, read back (read only)', [
    { caption: "HR app: the record's Food & Drinks part", path: recordPng },
    { caption: "POS: the party's Kitchen plan card on 17 Dec", path: posPng },
  ], S.posWhat ?? 'the record and the POS read back the picked times');
}
st.posReads = { ...(st.posReads ?? {}), [tag]: out };
save();
return out;
