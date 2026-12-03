// Story step 4 (POS, the branch manager's till login, "ZZ TEST SCRUM-718 path"): Edit party on
// party B as the manager uses it.
//   (a) The base price, the deposit and its date are open to the manager.
//   (b) The deposit typed below what was paid at the POS (฿1,000 < ฿2,000), Save changes: the
//       refusal in words; nothing changed (the page and the HR app read again).
//   (c) A change the manager may make that moves no money: the deposit's date set to 1 Dec, Save:
//       written back to the HR app; the same request sent again exactly (a till whose answer was
//       lost): answered from the first, and the HR app's logbook gains one entry, not two.
const { st, save, raw, A } = S;
st.phase = '12-manager-edit';
const out = {};
const logCount = async () => {
  const r = await A.call('GET', `/activity-logs?branchId=${st.floresta.id}&search=${encodeURIComponent('ZZ TEST VERIFY party B')}&limit=200&sinceDays=2`);
  const list = Array.isArray(r.body) ? r.body : (r.body?.logs ?? r.body?.items ?? r.body?.data ?? []);
  return { status: r.status, n: list.length, kinds: list.slice(0, 12).map((l) => `${l.type ?? l.activityType ?? ''}|${(l.description ?? l.message ?? l.summary ?? '').slice(0, 90)}`) };
};
const eventRead = async () => { const ev = await A.call('GET', `/admin/events/${st.B.id}`); return { prepaymentAmount: ev.body?.prepaymentAmount ?? null, prepaymentDate: ev.body?.prepaymentDate ?? null, depositDate: ev.body?.depositDate ?? ev.body?.billing?.depositPaidDate ?? null, depositPaidAmount: ev.body?.billing?.depositPaidAmount ?? null }; };
out.logBefore = await logCount();
out.eventBefore = await eventRead();
const { till } = await S.posParty('mgr', st.B);
const patches = [];
const onResponse = async (r) => {
  const u = new URL(r.url());
  if (u.pathname.toLowerCase() === `/api/parties/${st.B.id}`.toLowerCase() && r.request().method() === 'PATCH') {
    let body = null; try { body = await r.json(); } catch {}
    patches.push({ status: r.status(), sent: r.request().postDataJSON(), headers: { 'idempotency-key': r.request().headers()['idempotency-key'], 'x-oto-action-id': r.request().headers()['x-oto-action-id'] }, code: body?.error?.code ?? null, message: body?.error?.message ?? null, syncState: body?.edit?.syncState ?? null, ignored: body?.edit?.ignored ?? null });
  }
};
till.on('response', onResponse);
const openForm = async () => {
  await till.getByRole('button', { name: 'Edit party' }).first().click();
  await till.getByText('Deposit date', { exact: true }).first().waitFor({ timeout: 60000 });
  await till.waitForTimeout(1500);
};
await openForm();
const field = (label) => till.getByLabel(label, { exact: true }).first();
out.fields = {};
for (const label of ['Base price (฿)', 'Deposit paid (฿)', 'Deposit date']) out.fields[label] = { value: await field(label).inputValue().catch(() => null), disabled: await field(label).isDisabled().catch(() => null) };
out.wordsShown = await till.getByText('A manager changes the base price and the deposit', { exact: false }).count();
await till.getByText('Deposit date', { exact: true }).first().scrollIntoViewIfNeeded();
await raw(till, 'edit-party-mgr.png');
// (b) below what was paid.
await field('Deposit paid (฿)').fill('1000');
await till.getByRole('button', { name: 'Save changes' }).click();
await till.waitForTimeout(4000);
const toasts = async () => (await till.locator('[role=status],[data-sonner-toast],li[role=status],[role=alert]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
out.belowPaid = { patches: patches.map((p) => ({ status: p.status, code: p.code, message: p.message, sentKeys: Object.keys(p.sent ?? {}) })), shown: await toasts(), formStillOpen: await till.getByText('Deposit date', { exact: true }).first().isVisible().catch(() => false) };
await raw(till, 'edit-party-mgr-below-paid.png');
await till.getByRole('button', { name: 'Cancel' }).first().click().catch(() => {});
await till.waitForTimeout(1500);
out.afterRefusal = { rows: { depositPaid: await S.rowText(till, 'Deposit paid'), outstanding: await S.rowText(till, 'Outstanding') }, event: await eventRead() };
// (c) the deposit's date.
patches.length = 0;
await openForm();
await field('Deposit date').fill('2026-12-01');
await till.getByRole('button', { name: 'Save changes' }).click();
for (let i = 0; i < 60 && patches.length === 0; i++) await till.waitForTimeout(500);
await till.waitForTimeout(3000);
out.dateChange = { patches: patches.map((p) => ({ status: p.status, code: p.code, message: p.message, syncState: p.syncState, ignored: p.ignored, sent: p.sent })), shown: await toasts() };
till.off('response', onResponse);
await S.sleep(2000);
out.eventAfterDate = await eventRead();
out.logAfterDate = await logCount();
// The same request again.
const first = patches.find((p) => p.status === 200);
if (first) {
  const again = await S.pos.mgr.api('PATCH', `/parties/${st.B.id}`, first.sent, first.headers);
  out.sameAgain = { status: again.status, replay: again.replay, syncState: again.body?.edit?.syncState ?? null, error: again.body?.error ?? null };
  await S.sleep(3000);
  out.logAfterAgain = await logCount();
  out.eventAfterAgain = await eventRead();
}
out.recordAfter = await S.recordMoney(st.B, 'b-record-after-manager-date.png');
st.B.manager = out;
save();
return out;
