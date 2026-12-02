// Approve and create, then what the party holds: the bar at 14:30 in its own field, the magician
// at 15:00 as an activity marked Outside company, the peanut allergy in the Allergies box, and
// no extra timeline row. Read back through the app's own routes and pictured on the record.
const { A, st, save, APP, shot } = S;
st.phase = '04-approve';
const page = A.page;
const id = st.mila.id;
const approve = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/events/${id}/beo/ai-fill/approve` && r.request().method() === 'POST', { timeout: 180000 });
await page.getByTestId('button-ai-review-approve').click();
const res = await approve;
const body = await res.json().catch(() => null);
st.approve = { status: res.status(), written: body?.written ?? null, notWritten: body?.notWritten ?? null };
save();
S.assert.equal(res.status(), 200, 'the approval');
await S.sleep(3000);
await shot(page, 'p8-approved-older-form.png', { what: 'the older form after Approve and create' });
// The party read back.
const beo = await A.call('GET', `/events/${id}/beo`);
const prog = await A.call('GET', `/events/${id}/beo/programme`);
const rows = prog.body.programme.rows.map((r) => ({ time: r.time, label: r.label, origin: r.origin, outsideCompany: !!r.outsideCompany, words: r.words ?? null, key: r.key }));
st.after = {
  allergiesNotes: beo.body.allergiesNotes ?? null, allergy: beo.body.allergy,
  barServiceTime: beo.body.barPlan?.serviceTime ?? null, kidsFoodTime: beo.body.kitchenPlan?.menus?.kidsFoodTime ?? null,
  specialRequests: beo.body.specialRequests ?? null, activities: beo.body.activities ?? null,
  internalStaffNotes: beo.body.internalStaffNotes ?? null,
  numChildren: beo.body.numChildren, numAdults: beo.body.numAdults, childName: beo.body.childName, kidTurningAge: beo.body.kidTurningAge,
  title: beo.body.title, eventDate: beo.body.eventDate, startTime: beo.body.startTime, endTime: beo.body.endTime,
  cake: { mode: beo.body.kitchenPlan?.cakeMode ?? null, time: beo.body.kitchenPlan?.cakeTime ?? null },
  adultsMode: beo.body.kitchenPlan?.menus?.adultsMode ?? null,
  partVersions: beo.body.partVersions,
  programme: rows, hidden: prog.body.programme.hidden.map((r) => r.key), untimed: prog.body.programme.untimed.map((r) => r.label),
  typedTimelineRows: (beo.body.timeline ?? []).filter((t) => !t.isSystemGenerated && !t.sourceKey).map((t) => `${t.time ?? t.startTime ?? ''} ${t.label ?? t.title ?? ''}`),
};
save();
// Close the older form: the record reads the party again.
await page.keyboard.press('Escape');
await S.sleep(1500);
if (await page.getByTestId('button-save-beo').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await S.sleep(1500); }
await page.getByTestId('beo-record-title').waitFor({ timeout: 60000 });
await S.sleep(2500);
await shot(page, 'p9-record-after.png', { what: 'the record after the approval: the allergy in the summary bar' });
for (const [part, name] of [['Food & Drinks', 'p10-record-food.png'], ['Programme', 'p11-record-programme.png']]) {
  const b = page.getByRole('button', { name: new RegExp(`^${part.replace(/[&]/g, '\\$&')}`) }).first();
  if (await b.isVisible().catch(() => false)) {
    await b.click();
    await S.sleep(1500);
    await shot(page, name, { what: `the record's ${part} part after the approval` });
  } else st.odd.push({ kind: 'no-part-button', part });
}
save();
return { approve: st.approve, after: st.after };
