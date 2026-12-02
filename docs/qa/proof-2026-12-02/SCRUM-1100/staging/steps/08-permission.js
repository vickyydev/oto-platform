// (f) Who may change a party's money on Edit party, on the deposit party after its deposit:
//   - reception opens Edit party: the base price, the deposit and its date are shown read-only
//     with the words why; Cancel, nothing saved;
//   - reception sends the PATCH itself, naming the deposit (the figure it already has): 403
//     PARTY_DEPOSIT_EDIT_FORBIDDEN in words, nothing changed;
//   - the manager (staging branch-manager login) opens Edit party: the three can be changed;
//     the SAME PATCH from the manager's session is taken (200); and a deposit below what was paid
//     at the POS is refused 409 PARTY_DEPOSIT_BELOW_PAID in words, nothing changed.
// The manager's accepted PATCH carries the deposit the party already has (฿3,000), so the money
// recorded does not move.
const { st, save } = S;
st.phase = '08-permission';
const mgr = await S.posSession('mgr', 'MANAGER');
const permsOf = async (s) => { const r = await s.api('GET', '/me/permissions'); const t = JSON.stringify(r.body ?? {}); return { status: r.status, depositUpdate: t.includes('pos:party:deposit_update'), update: t.includes('pos:party:update'), payment: t.includes('pos:party:payment') }; };
const out = { perms: { reception: await permsOf(S.pos.rec), manager: await permsOf(mgr) } };
const editForm = async (tag, picture, what) => {
  const till = await S.openParty(tag, st.p1);
  await till.getByRole('button', { name: 'Edit party' }).first().click();
  await till.getByText('Deposit date', { exact: true }).first().waitFor({ timeout: 30000 });
  const state = {};
  for (const label of ['Base price (฿)', 'Deposit paid (฿)', 'Deposit date']) {
    const input = till.getByLabel(label, { exact: true }).first();
    state[label] = { value: await input.inputValue().catch(() => null), disabled: await input.isDisabled().catch(() => null) };
  }
  state.words = await till.getByText('A manager changes the base price and the deposit', { exact: false }).first().isVisible().catch(() => false);
  await till.getByText('Deposit date', { exact: true }).first().scrollIntoViewIfNeeded();
  await S.shot(till, picture, { what });
  await till.getByRole('button', { name: 'Cancel' }).first().click().catch(() => {});
  return state;
};
out.receptionForm = await editForm('rec', 'p06a-edit-party-reception.png', 'reception on Edit party: base price, deposit and deposit date read-only, with the words why');
out.managerForm = await editForm('mgr', 'p06b-edit-party-manager.png', 'the manager on Edit party: the same three fields can be changed');
const branchId = S.platformBranchId;
const body = (s) => ({ branchId, editId: S.randomUUID(), depositSatang: s });
const rec = await S.pos.rec.api('PATCH', `/parties/${st.p1.id}`, body(300000), { 'idempotency-key': S.randomUUID() });
out.receptionPatch = { status: rec.status, code: rec.body?.error?.code ?? null, message: rec.body?.error?.message ?? null };
const same = await mgr.api('PATCH', `/parties/${st.p1.id}`, body(300000), { 'idempotency-key': S.randomUUID() });
out.managerSamePatch = { status: same.status, syncState: same.body?.edit?.syncState ?? null, depositSatang: same.body?.party?.party?.depositSatang ?? null, error: same.body?.error ?? null };
const low = await mgr.api('PATCH', `/parties/${st.p1.id}`, body(200000), { 'idempotency-key': S.randomUUID() });
out.managerBelowPaid = { status: low.status, code: low.body?.error?.code ?? null, message: low.body?.error?.message ?? null };
await S.openParty('rec', st.p1);
out.posAfter = await S.partyRows('rec');
st.permissionProof = out; save();
// A labelled test-run card for the three requests: a refusal has no screen of its own.
S.card = async (picture, title, rows) => {
  const page = await S.pos.adm.ctx.newPage();
  const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
  await page.setViewportSize({ width: 1100, height: 200 });
  await page.setContent(`<!doctype html><meta charset="utf-8"><body style="margin:0;background:#0f172a;color:#e2e8f0;font:15px/1.45 Inter,Segoe UI,Arial,sans-serif"><div style="padding:24px 28px">
    <div style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#94a3b8">Staging test run · ${esc(new Date().toISOString().replace('T', ' ').slice(0, 16))} UTC · oto-api-staging</div>
    <h1 style="font-size:22px;margin:6px 0 16px">${esc(title)}</h1>
    <table style="border-collapse:collapse;width:100%">${rows.map((r) => `<tr><td style="padding:10px 12px;border-top:1px solid #334155;vertical-align:top;width:34%;color:#cbd5e1">${esc(r[0])}</td><td style="padding:10px 12px;border-top:1px solid #334155;vertical-align:top;font-family:Consolas,monospace;font-size:13px">${esc(r[1])}</td><td style="padding:10px 12px;border-top:1px solid #334155;vertical-align:top">${esc(r[2])}</td></tr>`).join('')}</table></div></body>`);
  await page.screenshot({ path: `${S.OUT}/${picture}`, fullPage: true });
  st.images.push({ name: picture, at: new Date().toISOString(), what: title }); save();
  await page.close();
  return picture;
};
await S.card('p06c-edit-party-requests.png', 'Edit party: the deposit on the deposit party, sent straight to the platform (PATCH /parties/:id)', [
  ['Reception (no pos:party:deposit_update): deposit ฿3,000, the figure it already has', `${out.receptionPatch.status} ${out.receptionPatch.code ?? ''}`, out.receptionPatch.message ?? ''],
  ['Branch manager: the same request', `${out.managerSamePatch.status}${out.managerSamePatch.syncState ? ` · write-back ${out.managerSamePatch.syncState}` : ''}`, 'Taken: the deposit stays ฿3,000'],
  ['Branch manager: deposit ฿2,000, below the ฿3,000 taken at the POS', `${out.managerBelowPaid.status} ${out.managerBelowPaid.code ?? ''}`, out.managerBelowPaid.message ?? ''],
  ['The POS party page afterwards', '', `${out.posAfter.depositPaid} · ${out.posAfter.outstanding}`],
]);
return out;
