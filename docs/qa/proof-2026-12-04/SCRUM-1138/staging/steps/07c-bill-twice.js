// The bill's answer read twice, a second apart, with nothing written between: which keys move by themselves.
const { A, st, save } = S;
st.phase = '07c-bill-twice';
const read = async () => (await A.call('GET', `/events/${st.party.id}/beo/till-billing`)).body ?? {};
const a = await read();
await S.sleep(1500);
const b = await read();
const flat = (o, p = '', out = {}) => { if (o && typeof o === 'object') { for (const [k, v] of Object.entries(o)) flat(v, p ? `${p}.${k}` : k, out); } else out[p] = o; return out; };
const fa = flat(a), fb = flat(b);
const moved = [...new Set([...Object.keys(fa), ...Object.keys(fb)])].filter((k) => JSON.stringify(fa[k]) !== JSON.stringify(fb[k]));
st.billTwice = { moved, topKeys: Object.keys(a) };
save();
return st.billTwice;
