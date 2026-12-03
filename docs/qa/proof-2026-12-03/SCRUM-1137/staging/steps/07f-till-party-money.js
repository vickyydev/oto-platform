// Read only: the money of the till's party read of the Chalong party (its `party` part), as the POS
// party page reads it. Nothing written.
const { st, save } = S;
st.phase = '07f-till-party-money';
const { page } = await S.tillSession();
const read = await page.evaluate(async ({ party, branch }) => { const r = await fetch(`/api/parties/${party}?branchId=${branch}`, { credentials: 'include' }); return { status: r.status, body: await r.json().catch(() => null) }; }, { party: st.off.id, branch: st.tillPark.chalongLinkedTo });
const p = read.body?.event?.party ?? {};
const keys = Object.keys(p);
const money = Object.fromEntries(Object.entries(p).filter(([k, v]) => /deposit|prepay|paid|price|total|outstanding|balance|package|bill|line/i.test(k) && (typeof v !== 'object' || v === null || Array.isArray(v) && v.length < 5)));
const out = { status: read.status, keys, money };
st.tillPartyMoney = out; save();
return out;
