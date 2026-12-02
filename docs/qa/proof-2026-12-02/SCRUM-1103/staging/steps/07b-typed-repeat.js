// For K2 on staging: one row typed by hand on the invented old-keys party, "ZZ TEST Welcome" at
// 14:00 (the minute of the BEO's own "Guests arrive"), through the Day-of view's own route (a typed
// row: no source key, no tick). The Programme read then marks it as a likely repeat; K2's report is
// run after this into a folder of its own (the owner's list of real parties stays as it was).
const { A, st, save } = S;
st.phase = '07b-typed-repeat';
const p2 = st.p2.id;
const made = await A.call('POST', `/events/${p2}/beo/timeline`, { label: 'ZZ TEST Welcome', offsetFromStartMinutes: 0, sortOrder: 9 });
S.assert.equal(made.status, 201, `typed row: ${made.status} ${JSON.stringify(made.body).slice(0, 300)}`);
const prog = await A.call('GET', `/events/${p2}/beo/programme`);
const rows = prog.body.programme?.rows ?? [];
st.typedRepeat = { rowId: made.body.id, marked: rows.filter((x) => /ZZ TEST Welcome/.test(x.label ?? '')).map((x) => ({ time: x.time, label: x.label, repeatOf: x.repeatOf ?? null })) };
save();
return st.typedRepeat;
