// Leave the party as it was made: the test steps removed, the editor closed with no Save.
const { call, st, save, page, APP } = S;
const id = st.party.id;
st.mark = 'cleanup';
await page.keyboard.press('Escape');
await S.sleep(1000);
const stored = (await call('GET', `/events/${id}/beo/timeline`)).body;
const mine = stored.filter((r) => st.created.includes(r.id) && !r.isSystemGenerated && /^ZZ TEST .*1092/.test(r.label ?? ''));
const deleted = [];
for (const r of mine) { const d = await call('DELETE', `/events/${id}/beo/timeline/${r.id}`); deleted.push({ label: r.label, status: d.status }); }
const after = (await call('GET', `/events/${id}/beo/timeline`)).body.map((r) => ({ id: r.id, label: r.label, offset: r.offsetFromStartMinutes, system: !!r.isSystemGenerated }));
const ev = (await call('GET', `/admin/events/${id}`)).body;
st.cleanup = { deleted, after, sameAsBefore: JSON.stringify(after) === JSON.stringify(st.before), event: { title: ev.title, childName: ev.childName, eventDate: ev.eventDate, startTime: ev.startTime, endTime: ev.endTime, specialRequests: ev.specialRequests ?? null, internalStaffNotes: ev.internalStaffNotes ?? null } };
save();
st.mark = 'reopen';
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.locator('[role="dialog"]').filter({ visible: true }).last().waitFor({ timeout: 90000 });
await page.getByTestId('accordion-entertainment').click();
const part = page.getByTestId('part-other-steps');
await part.waitFor({ timeout: 30000 });
await part.scrollIntoViewIfNeeded();
await S.sleep(1500);
await S.shot('p5-after-cleanup.png', part);
await page.keyboard.press('Escape');
return st.cleanup;
