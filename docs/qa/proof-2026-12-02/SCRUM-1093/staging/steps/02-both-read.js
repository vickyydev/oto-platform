// Both sessions open the party's BEO page and read the BEO: the same Food & Drinks version.
const { A, B, st, save, APP, panel, shot, redact } = S;
const id = st.party.id;
st.mark = 'both-read';
const short = (v) => `${v.slice(0, 12)}…`;
for (const s of [A, B]) {
  await s.page.goto(`${APP}/studio/events/list`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await S.sleep(2500);
  const r = await s.inPage('GET', `/events/${id}/beo`);
  S.assert.equal(r.status, 200);
  st[`read${s.tag}`] = { at: new Date().toISOString(), food: r.body.partVersions.food, allergy: r.body.allergy };
  await panel(s, `Session ${s.tag} reads the BEO of "${r.body.title ?? st.party.title}"`, [
    { method: 'GET', path: `/api/events/${id}/beo`, status: r.status, answer: JSON.stringify({ partVersions: { food: short(r.body.partVersions.food), event: short(r.body.partVersions.event), notes: short(r.body.partVersions.notes), programme: short(r.body.partVersions.programme) }, allergy: r.body.allergy, allergiesNotes: r.body.allergiesNotes ?? null }, null, 1) },
  ], 'Both sessions now hold the same Food & Drinks version.');
  await shot(s, `p1-session-${s.tag.toLowerCase()}-reads.png`);
}
S.assert.equal(st.readA.food, st.readB.food, 'both sessions hold the same food version');
save();
return redact({ readA: st.readA, readB: st.readB });
