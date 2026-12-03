// SCRUM-1129 (d), before and after the release, read-only: the kitchen's read is untouched. The POS
// party page of the invented "ZZ TEST SCRUM-1100 cards" party at the invented till "ZZ TEST
// SCRUM-718 path" (reception): the till's own read of the party (GET /api/parties/:id, the plan the
// kitchen plan card and the slips read), its Kitchen plan card and money rows, photographed; the
// read's answer fingerprinted (sha256) and kept whole outside the repository. After the release the
// fingerprint and the card's words are compared with the reading before. Nothing is pressed on the
// POS but the day arrows.
const { A, st, save } = S;
const { createHash } = await import('node:crypto');
st.phase = 'p3-pos-party';
const FLORESTA = '6427e84d-723f-4dbd-be58-8ef89cf7dc99';
const title = 'ZZ TEST SCRUM-1100 cards';
const found = (await A.call('GET', `/admin/events?range=all&branchId=${FLORESTA}`)).body.filter((e) => e.title === title && !e.isArchived);
S.assert.equal(found.length, 1, 'one invented cards party');
const party = { id: found[0].id, title, eventDate: found[0].eventDate };
await S.posSession('rec', 'RECEPTION');
if (S.unlockIfLocked) await S.unlockIfLocked('rec');
const till = S.pos.rec.page;
const reads = [];
const onResponse = async (r) => {
  try {
    const u = new URL(r.url());
    if (r.request().method() === 'GET' && u.pathname.toLowerCase() === `/api/parties/${party.id}`.toLowerCase()) reads.push({ status: r.status(), body: await r.json() });
  } catch { /* not JSON */ }
};
till.on('response', onResponse);
await S.openParty('rec', party);
await S.sleep(2500);
till.off('response', onResponse);
S.assert.ok(reads.length > 0 && reads[reads.length - 1].status === 200, 'the till read the party');
const body = reads[reads.length - 1].body;
// Fields that say when the answer was made, not what it holds, are left out of the fingerprint.
const strip = (v) => (Array.isArray(v) ? v.map(strip) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([k]) => !/^(readAt|servedAt|now|generatedAt)$/.test(k)).map(([k, x]) => [k, strip(x)])) : v);
const canon = JSON.stringify(strip(body));
const sha = createHash('sha256').update(canon).digest('hex');
const card = till.getByText('Kitchen plan', { exact: true }).first();
const kitchenCard = (await card.locator('xpath=ancestor::*[contains(@class,"rounded")][1]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
const rows = await S.partyRows('rec');
await card.scrollIntoViewIfNeeded().catch(() => {});
await S.sleep(800);
const masks = [till.locator('[data-proof-mask]'), ...S.needles().map((x) => till.getByText(x, { exact: false }).filter({ visible: true }))];
const picture = `${S.ATTEMPT}-pos-party-kitchen-card.png`;
await till.screenshot({ path: `${S.OUT}/${picture}`, animations: 'disabled', mask: masks, maskColor: '#111827', fullPage: false });
st.images.push({ name: picture, at: new Date().toISOString(), what: `${title}: the POS party page with its Kitchen plan card` });
S.fs.writeFileSync(`${S.PRIVATE}/pos-party-${S.ATTEMPT}.json`, JSON.stringify({ at: new Date().toISOString(), sha, kitchenCard, rows, body }, null, 1));
let compared = null;
if (S.ATTEMPT !== 'before') {
  const before = JSON.parse(S.fs.readFileSync(`${S.PRIVATE}/pos-party-before.json`, 'utf8'));
  compared = { readEqual: before.sha === sha, kitchenCardEqual: before.kitchenCard === kitchenCard, moneyRowsEqual: JSON.stringify([before.rows.total, before.rows.depositPaid, before.rows.outstanding]) === JSON.stringify([rows.total, rows.depositPaid, rows.outstanding]) };
}
st.posParty = { party: `${title} ${party.eventDate}`, reads: reads.length, sha, kitchenCardChars: kitchenCard.length, rows: [rows.total, rows.depositPaid, rows.outstanding], compared };
save();
return st.posParty;
