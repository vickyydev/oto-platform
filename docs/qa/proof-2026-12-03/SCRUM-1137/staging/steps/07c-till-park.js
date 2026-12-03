// Read only: which park the invented till's station belongs to (the platform's branch it is at),
// against the platform branch each HR app park is linked to; and the till's own list of parties for
// the Chalong party's day at the station's park. Nothing written.
const { A, st, save } = S;
st.phase = '07c-till-park';
const br = await A.call('GET', '/branches');
const link = (id) => { const b = br.body.find((x) => x.id === id); return b ? (b.coreBranchId ?? b.core_branch_id ?? null) : null; };
const out = { stationBranch: st.tillStation?.branchId ?? null, florestaLinkedTo: link(st.floresta.id), chalongLinkedTo: link(st.chalong.id) };
const { page } = await S.tillSession();
out.lockedOverlay = await page.getByRole('button', { name: 'Unlock' }).isVisible().catch(() => null);
out.tillBranches = await page.evaluate(async () => { const r = await fetch('/api/me', { credentials: 'include' }); const b = await r.json().catch(() => null); return { status: r.status, branch: b?.operatorContext?.branchId ?? b?.session?.branchId ?? null, branches: (b?.branches ?? b?.operatorContext?.branches ?? []).map((x) => ({ id: x.id, name: x.name })) }; });
for (const [k, id] of [['chalong', out.chalongLinkedTo], ['station', out.stationBranch]]) {
  if (!id) continue;
  out[`partyRead_${k}`] = await page.evaluate(async ({ party, branch }) => { const r = await fetch(`/api/parties/${party}?branchId=${branch}`, { credentials: 'include' }); let b = null; try { b = await r.json(); } catch { b = null; } return { status: r.status, error: b?.error?.code ?? null, deposit: b?.party?.deposit ?? b?.deposit ?? null, keys: b ? Object.keys(b).slice(0, 15) : null }; }, { party: st.off.id, branch: id });
}
st.tillPark = out; save();
return out;
