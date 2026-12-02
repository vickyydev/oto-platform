// Hide one key of a joined row from the timeline, read its record, then show it again: the
// stored row and its tick are kept, and the record names the key's own row.
const { A, st, save, panel, shot, redact, rowCells } = S;
const id = st.party.id;
st.mark = 'hide-show';
const p = await A.inPage('GET', `/events/${id}/beo/programme`);
const joined = p.body.programme.rows.find((x) => (x.keys ?? []).length > 1);
S.assert.ok(joined, 'a joined row on the party');
const member = joined.members[joined.members.length - 1];
const hide = await A.inPage('POST', `/events/${id}/beo/timeline/hidden`, { key: member.key });
S.assert.equal(hide.status, 200, JSON.stringify(redact(hide.body)).slice(0, 300));
const hiddenRow = hide.body.programme.hidden.find((x) => (x.keys ?? []).includes(member.key));
const logs = await A.inPage('GET', `/activity-logs?types=beo_timeline_row_hidden&search=${encodeURIComponent('ZZ TEST Mila')}&limit=5&offset=0`);
const rec = (logs.body?.logs ?? []).find((l) => String(l.metadataJson ?? '').includes(member.key));
const show = await A.inPage('DELETE', `/events/${id}/beo/timeline/hidden/${encodeURIComponent(member.key)}`);
S.assert.equal(show.status, 200, JSON.stringify(redact(show.body)).slice(0, 300));
const back = show.body.programme.rows.find((x) => (x.keys ?? []).includes(member.key));
st.hideShow = {
  at: new Date().toISOString(), joined: { time: joined.time, label: joined.label, keys: joined.keys }, member: { key: member.key, label: member.label },
  hide: { status: hide.status, hidden: hide.body.hidden, inHiddenList: !!hiddenRow, ticksKept: hiddenRow ? (hiddenRow.ticks ?? []).length : null },
  record: rec ? { summary: rec.summaryText ?? rec.description ?? null, createdAt: rec.createdAt } : null,
  show: { status: show.status, shown: show.body.shown, backInRow: back ? { time: back.time, label: back.label, keys: back.keys, ticks: (back.ticks ?? []).length } : null },
  hiddenAfter: show.body.programme.hidden.map((x) => x.key),
};
save();
S.assert.equal(hide.body.hidden, true);
S.assert.ok(hiddenRow, 'listed apart as hidden');
S.assert.ok(rec, 'a record of the hide');
S.assert.equal(show.body.shown, true);
S.assert.deepEqual(back.keys, joined.keys, 'joined again as before');
S.assert.equal((back.ticks ?? []).length, (joined.ticks ?? []).length, 'its stored rows kept');
await panel(A, `Hide one key of a joined row ("${member.label}" of "${joined.label}"), read its record, show it again`, [
  { method: 'POST', path: `/api/events/${id}/beo/timeline/hidden`, status: hide.status, sent: JSON.stringify({ key: member.key }), answer: JSON.stringify({ hidden: hide.body.hidden, hiddenList: hide.body.programme.hidden.map((x) => ({ time: x.time, label: x.label, keys: x.keys, ticks: (x.ticks ?? []).length })) }), list: hide.body.programme.rows.filter((x) => x.time === joined.time).map((x) => ({ cells: rowCells(x) })) },
  { method: 'GET', path: '/api/activity-logs?types=beo_timeline_row_hidden', status: logs.status, answer: JSON.stringify(st.hideShow.record) },
  { method: 'DELETE', path: `/api/events/${id}/beo/timeline/hidden/${encodeURIComponent(member.key)}`, status: show.status, answer: JSON.stringify({ shown: show.body.shown, hiddenNow: st.hideShow.hiddenAfter }), list: show.body.programme.rows.filter((x) => x.time === joined.time).map((x) => ({ cells: rowCells(x), mark: true })) },
], 'The record names the key\'s own row; shown again, the row is joined as before with its stored rows.');
await shot(A, 'p6b-hide-show-one-key.png');
return redact(st.hideShow);
