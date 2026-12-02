// What the editor's untouched Save moved, as its own activity row records it (field names only).
const { A, st, save, redact } = S;
const id = st.party.id;
const api = await A.inPage('GET', `/activity-logs?types=beo_part_saved&search=${encodeURIComponent('ZZ TEST Mila')}&limit=20&offset=0`);
S.assert.equal(api.status, 200);
const rows = (api.body.logs ?? []).filter((l) => (l.metadataJson ?? '').includes(id)).map((l) => {
  let m = {}; try { m = JSON.parse(l.metadataJson); } catch { m = {}; }
  return { createdAt: l.createdAt, summary: l.summaryText, part: m.part ?? null, parts: m.parts ?? null, fields: m.fields ?? null, before: m.before ?? null, after: m.after ?? null };
});
st.editorRow = rows.find((r) => r.part === 'beo') ?? null;
st.editorRowAll = rows;
save();
return redact(rows);
