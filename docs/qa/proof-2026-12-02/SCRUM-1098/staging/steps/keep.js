// A page picture of a paper, looked at in the scratch folder first, kept in the proof folder under
// its proof name. The papers hold only invented ZZ TEST data and the park's own name and address
// (the harness found no account name in their text), so nothing on them is masked.
const { st, save, OUT, WORK, fs } = S;
const kept = [];
for (const k of S.keep) {
  S.assert.ok(k.from.startsWith(WORK), 'from the scratch folder');
  S.assert.match(k.name, /^[a-z0-9-]+\.png$/);
  fs.copyFileSync(k.from, `${OUT}/${k.name}`);
  st.images.push({ name: k.name, at: new Date().toISOString(), what: k.what, masked: 'nothing: a paper with invented data only' });
  kept.push(k.name);
}
save();
return kept;
