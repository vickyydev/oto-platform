// (e) Money, second part, read only: the invented till "ZZ TEST SCRUM-718 path" is read first (its
// devices: a settlement's receipt and bands print at the till that takes it, so it must not be a
// till with the park's printers), then the party page's "Settle party" is opened and its form read:
// the package, the counts and the figure to pay, with the extra on it. Nothing is confirmed here.
const { st, save, POS, shot } = S;
st.phase = '07b-e-settle-open';
const id = st.party.id;
const till = S.pos.page;
const stationId = st.tillStation?.stationId;
const station = stationId ? await till.evaluate(async (sid) => { const r = await fetch(`/api/stations/${sid}`, { credentials: 'include' }); return { status: r.status, body: await r.json().catch(() => null) }; }, stationId) : null;
const s = station?.body?.station ?? null;
st.stationRead = s ? { status: station.status, name: s.name, kind: s.kind ?? null, branchId: s.branchId ?? null, boxId: s.boxId ?? null, devices: (s.devices ?? []).map((d) => ({ kind: d.kind ?? d.role ?? null, role: d.role ?? null, name: d.name ?? d.label ?? null, model: d.model ?? null, boxId: d.boxId ?? null, address: d.address ? '(set)' : null })) } : { status: station?.status ?? null };
save();
await till.goto(`${POS}/parties?party=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await till.getByRole('button', { name: 'Unlock' }).or(till.getByRole('button', { name: 'Next day' })).first().waitFor({ timeout: 60000 });
if (await till.getByRole('button', { name: 'Unlock' }).isVisible()) {
  await till.locator('input[type="password"]').first().fill(S.need('STAGING_ADMIN_PASSWORD'));
  await till.getByRole('button', { name: 'Unlock' }).click();
  await till.waitForTimeout(2000);
}
for (let i = 0; i < st.pos.a.daysAhead; i++) { await till.getByRole('button', { name: 'Next day' }).click(); await till.waitForTimeout(250); }
const settle = till.getByRole('button', { name: /Settle party|Resume settlement|Settled, receipt/ }).first();
await settle.waitFor({ timeout: 90000 });
const label = (await settle.innerText()).trim();
if (/^Settle party$/.test(label)) {
  await settle.click();
  await till.getByRole('button', { name: /^Confirm/ }).first().waitFor({ timeout: 60000 });
  for (let i = 0; i < 40; i++) { if (/to pay/.test(await till.getByRole('button', { name: /^Confirm/ }).first().innerText())) break; await till.waitForTimeout(1000); }
}
const confirmWords = (await till.getByRole('button', { name: /^Confirm/ }).first().innerText().catch(() => '')).trim();
const dialogText = (await till.locator('[role="dialog"]').last().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 2000);
await shot(till, 'p15-pos-settle-party-form.png', { what: 'the POS: Settle party for the ZZ TEST party at the invented till, the package, the counts and the extra, before Confirm' });
st.e2 = { at: new Date().toISOString(), label, confirmWords, dialogText };
save();
return { station: st.stationRead, ...st.e2 };
