// The parties (b), (c) and (d), chosen from what 01-find and x-look read at the invented till
// (read only; each is an invented party of an earlier proof, left exactly as found):
//   (b) "ZZ TEST SCRUM-1100 deposit": settled, receipt Z718-000009, ฿17,600 with a ฿3,000 deposit.
//   (c) "ZZ TEST SCRUM-1100 refund": settled and refunded the same day, receipt Z718-000010.
//   (c2) "ZZ TEST VERIFY C party 1" (archived): the BEO verification's own party, Z718-000012,
//        ฿20,410 with a ฿500 deposit, settled and refunded on 3 December; read if the till lists it.
//   (d) "ZZ TEST SCRUM-1100 typed": priced by its package, no settlement.
const { st, save } = S;
st.phase = '03b-select';
const by = (t) => st.found.parties.find((p) => p.title === t);
const pick = (t) => { const p = by(t); S.assert.ok(p, `found ${t}`); return { id: p.id, title: p.title, date: p.date, archived: p.archived }; };
st.B = pick('ZZ TEST SCRUM-1100 deposit');
st.C = pick('ZZ TEST SCRUM-1100 refund');
st.C2 = pick('ZZ TEST VERIFY C party 1');
st.D = pick('ZZ TEST SCRUM-1100 typed');
save();
return { B: st.B, C: st.C, C2: st.C2, D: st.D };
