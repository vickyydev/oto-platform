// B07 / R-17 (expected extra guests and socks: on the BEO only, not sent to the POS) and M3a / R-22,
// B33 (a party settled with the real counts; an extra guest at the package's own extra price),
// on a third invented party, "ZZ TEST VERIFY party D" (Central Floresta, yesterday, the park's
// package, no food): the Event part gets +2 expected extra kids, +1 adult, socks "guests pay at
// reception" (the Event window's Save route). Then the POS (reception): its quote must not charge
// the expected extras; the Settle party form with 12 children (2 beyond the package) must price
// them at the package's extra child price (฿1,300 each on a weekday); the form is CLOSED with its
// Close button, never confirmed: no sale, no money. The party is deleted after.
const { st, save, A, raw } = S;
st.phase = '29-party-d';
const pk = (await A.call('GET', '/beo/birthday-packages')).body.find((p) => p.name === 'Birthday package, Central Floresta');
const yesterday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(new Date(Date.now() - 86400000));
const list = (await A.call('GET', `/admin/events?range=all&branchId=${st.floresta.id}`)).body;
S.assert.equal(list.filter((e) => e.title === 'ZZ TEST VERIFY party D').length, 0);
const r = await A.call('POST', '/admin/events', { branchId: st.floresta.id, eventType: 'birthday', title: 'ZZ TEST VERIFY party D', childName: 'ZZ TEST Oli', kidTurningAge: 6, eventDate: yesterday, startTime: '14:00', endTime: '17:00', numChildren: 10, numAdults: 4, locationText: 'ZZ TEST Party Room V', bookingName: 'ZZ TEST Booking', status: 'upcoming' });
S.assert.equal(r.status, 201);
st.D = { id: r.body.id, title: 'ZZ TEST VERIFY party D', eventDate: yesterday, location: 'ZZ TEST Party Room V' };
st.created = [...(st.created ?? []), { id: st.D.id, title: st.D.title, at: new Date().toISOString() }];
save();
const snap = await A.call('POST', `/beo/events/${st.D.id}/package-snapshot`, { templateId: pk.id });
S.assert.ok([200, 201].includes(snap.status));
let beo = await A.call('GET', `/events/${st.D.id}/beo`);
const ev = await A.call('PUT', `/events/${st.D.id}/beo/parts/event`, { version: beo.body.partVersions.event, event: { expectedExtraKids: 2, expectedExtraAdults: 1, socksArrangement: 'guests' } });
const fin = await A.call('POST', `/events/${st.D.id}/beo/steps/finish`, {});
const tb = await A.call('GET', `/events/${st.D.id}/beo/till-billing`);
const q = tb.body?.billing?.quote;
const out = { event: { status: ev.status, error: ev.status === 200 ? null : JSON.stringify(ev.body).slice(0, 300) }, finish: fin.status, quote: { total: q?.totalSatang ?? null, lines: (q?.lines ?? []).filter((l) => l.totalSatang > 0 || /extra|sock/i.test(l.label ?? '')).map((l) => `${l.role}:${l.label}×${l.quantity}=${l.totalSatang}`) } };
const { till, page } = await S.posParty('rec', st.D);
out.pos = { bill: page.bill, rows: page.rows };
await till.getByRole('button', { name: /Settle party/ }).first().click();
const confirm = till.getByRole('button', { name: /^Confirm/ }).first();
await confirm.waitFor({ timeout: 60000 });
for (let i = 0; i < 30; i++) { if (/฿/.test(await confirm.innerText().catch(() => ''))) break; await till.waitForTimeout(1000); }
out.formBefore = (await confirm.innerText()).replace(/\s+/g, ' ').trim();
const more = till.getByRole('button', { name: 'More children' });
await more.click(); await till.waitForTimeout(400); await more.click();
for (let i = 0; i < 30; i++) { await till.waitForTimeout(1000); const t = await confirm.innerText().catch(() => ''); if (/฿/.test(t) && t.replace(/\s+/g, ' ').trim() !== out.formBefore) break; }
await till.waitForTimeout(1500);
out.formWith12 = (await confirm.innerText()).replace(/\s+/g, ' ').trim();
out.formText = (await till.getByRole('dialog').first().innerText().catch(() => '')).split('\n').filter((l) => /extra|child|฿|beyond/i.test(l)).slice(0, 12);
await raw(till, 'd-settle-form-12-children.png');
await till.getByRole('button', { name: 'Close' }).first().click();
await till.waitForTimeout(1500);
out.settleWrites = st.writes.filter((w) => w.step === st.phase && /settle$/.test(w.path)).length;
const del = await A.call('DELETE', `/admin/events/${st.D.id}`);
const back = await A.call('GET', `/admin/events/${st.D.id}`);
out.cleanup = { delete: del.status, readBack: back.status };
st.D.result = out; save();
return out;
