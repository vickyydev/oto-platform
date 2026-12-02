// After `undo <run id> --party <the allergy party>`: its three fields and its saved time exactly as
// before the move (step 04's read); its Notes holds the Allergy line again; the old-keys party
// stays moved. Read only.
const { shot } = S;
st.phase = '06-after-undo';
const p1 = st.p1.id;
const was = st.reads.before.p1.data;
const now = await dataOf(p1);
const same = (k) => JSON.stringify(now[k]) === JSON.stringify(was[k]);
const r = {
  exact: { allergiesNotes: same('allergiesNotes'), specialRequests: same('specialRequests'), dietaryNotes: same('dietaryNotes'), updatedAt: same('updatedAt') },
  now,
  p2StillMoved: (await A.call('GET', `/events/${st.p2.id}/beo/programme`)).body.programme?.rows?.filter((x) => x.time === '16:30').map((x) => ({ key: x.key, isCompleted: x.isCompleted ?? null })),
};
const page = await openRecord(p1);
r.cell = await cellOf(page);
await part(page, 'notes');
r.notes = await text(page.getByTestId('beo-record'));
await shot(page, 'p07-after-undo-allergy-party-notes.png', { what: 'after the undo of the allergy party alone: Notes holds the Allergy line again, as typed' });
st.reads.afterUndo = r; save();
return r;
