// The first read of the POS party page showed the bill before its figures came ("—"). The page read
// again and given up to 90 s for its Outstanding to show a figure; the picture redrawn. Read only.
const { st, save, raw, composite, WORK } = S;
st.phase = '08b-on-pos-wait';
const pos = await S.tillParty(st.on.id, st.on.eventDate, 'on-2');
const out = { found: pos.found, waited: 0 };
const deadline = Date.now() + 90000;
let text = pos.cardText;
while (Date.now() < deadline && !/Outstanding\s*\n?\s*฿/.test(text)) { await S.sleep(2000); text = (await pos.cardBox.innerText().catch(() => '')).replace(/\s+\n/g, '\n').trim(); }
out.waited = Math.round((90000 - Math.max(0, deadline - Date.now())) / 1000);
out.card = text.slice(0, 600);
out.planStatus = pos.body?.planStatus ?? null;
if (/Outstanding\s*\n?\s*฿/.test(text)) {
  await S.sleep(1000);
  const p = await raw(pos.till, 'on-pos-bill.png', { locator: pos.cardBox });
  out.picture = await composite('p06-on-floresta-pos-bill-unchanged.png', 'ZZ TEST SCRUM-1137 on: the POS party page after the typed requests', [
    { caption: "The record's Money part (read after the requests)", path: `${WORK}/on-record-money-after-direct.png` },
    { caption: 'POS party page at the invented till, 1 Dec: Party bill', path: p },
  ], 'ON: the POS still reads no deposit after the requests that typed one');
}
st.onPos2 = out; save();
return out;
