// Read only: the till's own party read of the Chalong party (`GET /api/parties/:id?branchId=<Chalong>`,
// the read its party page takes), its money keys; and whether the till's Parties page can open it at
// this station (the station is at Central Floresta's park). Nothing pressed but the day buttons.
const { st, save, POS } = S;
st.phase = '07e-till-party-read';
const { page } = await S.tillSession();
const chalongCore = st.tillPark?.chalongLinkedTo;
const read = await page.evaluate(async ({ party, branch }) => { const r = await fetch(`/api/parties/${party}?branchId=${branch}`, { credentials: 'include' }); return { status: r.status, body: await r.json().catch(() => null) }; }, { party: st.off.id, branch: chalongCore });
const ev = read.body?.event ?? {};
const money = Object.fromEntries(Object.entries(ev).filter(([k]) => /deposit|prepay|paid|price|total|outstanding|balance|package/i.test(k)));
const out = { status: read.status, eventKeys: Object.keys(ev).slice(0, 60), money, planStatus: read.body?.planStatus ?? null, title: ev.title ?? ev.name ?? null };
st.tillPartyRead = out; save();
return out;
