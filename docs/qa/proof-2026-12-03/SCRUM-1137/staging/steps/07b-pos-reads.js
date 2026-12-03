// Read only: what the platform answers for each party (the HR app's POS billing read, in full but for
// names), and whether the invented till's own read of the Chalong party answers. Nothing written.
const { A, st, save, POS } = S;
st.phase = '07b-pos-reads';
const tb = async (id) => { const r = await A.call('GET', `/events/${id}/beo/till-billing`); return { status: r.status, body: S.scrub(JSON.stringify(r.body)).slice(0, 900) }; };
const out = { on: await tb(st.on.id), off: await tb(st.off.id) };
const { page } = await S.tillSession();
out.tillRead = await page.evaluate(async (id) => { const r = await fetch(`/api/parties/${id}`, { credentials: 'include' }); let b = null; try { b = await r.json(); } catch { b = null; } return { status: r.status, keys: b ? Object.keys(b).slice(0, 20) : null, error: b?.error ?? null }; }, st.off.id);
out.tillBranch = st.tillStation;
st.posReads = out; save();
return out;
