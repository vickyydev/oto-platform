// Party 1 (POS, "ZZ TEST SCRUM-718 path"), Edit party as each login uses it:
//   reception: the base price, the deposit and its date are read-only, with the words why (P17, D34);
//     closed with Cancel.
//   the branch manager: the fields are open; the deposit typed BELOW what was paid at the POS (฿100 <
//     ฿500), Save changes: refused in words, nothing changed (H2); closed with Cancel. No other change.
//   reception, through the till's own route: the same deposit change sent by a reception session
//     (as a till before the read-only form would send it): refused by the platform? (D34, H2)
const { st, save, raw, A } = S;
st.phase = '11-edit-party';
const out = {};
const field = (till, label) => till.getByLabel(label, { exact: true }).first();
// Reception.
{
  const { till } = await S.posParty('rec', st.P1);
  await till.getByRole('button', { name: 'Edit party' }).first().click();
  await till.getByText('Deposit date', { exact: true }).first().waitFor({ timeout: 60000 });
  await till.waitForTimeout(1500);
  out.rec = {};
  for (const label of ['Base price (฿)', 'Deposit paid (฿)', 'Deposit date']) out.rec[label] = { value: await field(till, label).inputValue().catch(() => null), disabled: await field(till, label).isDisabled().catch(() => null), readOnly: await field(till, label).getAttribute('readonly').catch(() => null) };
  const text = (await till.locator('body').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
  out.rec.words = (text.match(/[^\n]*(manager changes|Take a deposit)[^\n]*/gi) ?? []).slice(0, 4);
  await till.getByText('Deposit date', { exact: true }).first().scrollIntoViewIfNeeded();
  await raw(till, 'p1-edit-party-reception.png');
  await till.getByRole('button', { name: 'Cancel' }).first().click().catch(() => {});
  await till.waitForTimeout(800);
}
// The manager.
{
  const { till } = await S.posParty('mgr', st.P1);
  const patches = [];
  const onResponse = async (r) => {
    const u = new URL(r.url());
    if (u.pathname.toLowerCase() === `/api/parties/${st.P1.id}`.toLowerCase() && r.request().method() === 'PATCH') {
      let body = null; try { body = await r.json(); } catch {}
      patches.push({ status: r.status(), sent: r.request().postDataJSON(), code: body?.error?.code ?? null, message: body?.error?.message ?? null });
    }
  };
  till.on('response', onResponse);
  await till.getByRole('button', { name: 'Edit party' }).first().click();
  await till.getByText('Deposit date', { exact: true }).first().waitFor({ timeout: 60000 });
  await till.waitForTimeout(1500);
  out.mgr = { fields: {} };
  for (const label of ['Base price (฿)', 'Deposit paid (฿)', 'Deposit date']) out.mgr.fields[label] = { value: await field(till, label).inputValue().catch(() => null), disabled: await field(till, label).isDisabled().catch(() => null) };
  await field(till, 'Deposit paid (฿)').fill('100');
  await till.getByRole('button', { name: 'Save changes' }).click();
  await till.waitForTimeout(4000);
  const toasts = (await till.locator('[role=status],[data-sonner-toast],li[role=status],[role=alert]').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  await raw(till, 'p1-edit-party-manager-below-paid.png');
  out.mgr.belowPaid = { patches: patches.map((p) => ({ status: p.status, code: p.code, message: p.message })), shown: toasts };
  await till.getByRole('button', { name: 'Cancel' }).first().click().catch(() => {});
  await till.waitForTimeout(1500);
  till.off('response', onResponse);
  out.mgr.after = { depositPaid: await S.rowText(till, 'Deposit paid'), outstanding: await S.rowText(till, 'Outstanding') };
  // Reception, the same field change through the till's route (the form would not let it be typed).
  if (patches[0]?.sent) {
    const body = { ...patches[0].sent };
    const r = await S.pos.rec.api('PATCH', `/parties/${st.P1.id}`, body, { 'idempotency-key': S.randomUUID() });
    out.recRoute = { status: r.status, code: r.body?.error?.code ?? null, message: r.body?.error?.message ?? null, sentKeys: Object.keys(body) };
  }
}
const ev = await A.call('GET', `/admin/events/${st.P1.id}`);
out.hrAfter = { prepaymentAmount: ev.body?.prepaymentAmount ?? null, depositPaidAmount: ev.body?.billing?.depositPaidAmount ?? null };
st.P1.editParty = out; save();
return out;
