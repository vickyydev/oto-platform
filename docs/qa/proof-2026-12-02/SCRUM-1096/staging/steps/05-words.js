// Words on a row the BEO makes: "Guests arrive" gets "ZZ TEST photo zone, free play".
const { A, st, save, panel, shot, redact, rowCells } = S;
const id = st.party.id;
st.mark = 'words';
const now = await A.inPage('GET', `/events/${id}/beo/programme`);
const words = 'ZZ TEST photo zone, free play';
const sent = { version: now.body.version, words: [{ key: 'guests_arrive', words }] };
const r = await A.inPage('PUT', `/events/${id}/beo/programme`, sent);
st.words = { at: new Date().toISOString(), before: st.setup.stepWords.guests_arrive ?? null, sent, status: r.status, changed: r.body?.changed ?? null, error: r.body?.error ?? null };
save();
S.assert.equal(r.status, 200, JSON.stringify(redact(r.body)).slice(0, 400));
const row = r.body.programme.rows.find((x) => (x.keys ?? []).includes('guests_arrive'));
S.assert.ok(row, 'Guests arrive');
S.assert.equal(row.words, words);
st.words.row = { time: row.time, label: row.label, words: row.words };
save();
const short = (v) => `${v.slice(0, 12)}…`;
await panel(A, 'Words on "Guests arrive", in the same Save window', [
  {
    method: 'PUT', path: `/api/events/${id}/beo/programme`, status: r.status,
    sent: JSON.stringify({ ...sent, version: short(sent.version) }),
    answer: JSON.stringify({ part: r.body.part, version: short(r.body.version), changed: r.body.changed, guestsArrive: st.words.row }),
    list: r.body.programme.rows.map((x) => ({ cells: rowCells(x), mark: (x.keys ?? []).includes('guests_arrive') })),
  },
], 'Saved: the row reads "Guests arrive · ZZ TEST photo zone, free play".');
await shot(A, 'p5-words-on-guests-arrive.png');
return redact(st.words);
