// Read only: whether the parties already hold their RSVP (guest invite) token, which "Copy the
// WhatsApp message" carries; with none, opening it would make one (a write this proof does not make).
const { A, st, save } = S;
st.phase = '02b-tokens';
const out = {};
for (const id of [st.mila.id, ...st.withChat.map((r) => r.id)]) {
  const g = await A.call('GET', `/events/${id}/guest-invite-token`);
  out[id] = { status: g.status, has: Boolean(g.body?.token) };
}
st.reads.tokens = out; save();
return out;
