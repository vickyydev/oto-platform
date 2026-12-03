// The party's bill as the record reads it from the POS (`GET …/beo/till-billing`), kept as a hash of
// the whole answer and its figures (S.billTag): read before and after the reminders, to show the POS
// bills nothing of them. Read only.
const { A, st, save } = S;
const tag = S.billTag;
st.phase = `07b-bill-${tag}`;
const r = await A.call('GET', `/events/${st.party.id}/beo/till-billing`);
S.assert.equal(r.status, 200, `till-billing ${r.status}`);
const { createHash } = await import('node:crypto');
const body = r.body ?? {};
const q = body.quote ?? body.billing?.quote ?? null;
const out = { status: r.status, state: body.state ?? body.billing?.state ?? body.status ?? null, hash: createHash('sha256').update(JSON.stringify(body)).digest('hex').slice(0, 16), totalSatang: q?.totalSatang ?? null, lines: (q?.lines ?? []).map((l) => `${l.role ?? ''}|${l.label ?? ''}|${l.quantity ?? ''}|${l.totalSatang ?? ''}`) };
st.bills = { ...(st.bills ?? {}), [tag]: out };
save();
return out;
