// The record's Notes window: two reminders typed under "Reminders (not billed)" (S.reminders, one a
// line), one Save. S.notesPic keeps a picture of the window before Save. What was sent and what the
// party's Party Details then hold (kind and label, no price) are recorded.
const { A, st, save, APP, shot, raw } = S;
st.phase = '07-notes';
const id = st.party.id;
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-notes').click();
await page.getByTestId('beo-record-edit-notes').click();
await page.getByTestId('beo-window-notes-fields').waitFor({ timeout: 60000 });
S.assert.ok(Array.isArray(S.reminders) && S.reminders.length === 2, 'S.reminders');
await page.getByTestId('nw-reminders').fill(S.reminders.join('\n'));
await S.sleep(600);
if (S.notesPic) await shot(page, S.notesPic, { what: 'the Notes window: two reminders under "Reminders (not billed)", before Save' });
else await raw(page, 'notes-window.png');
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/notes`) && r.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-window-save').click();
const res = await put;
const body = await res.json().catch(() => null);
S.assert.equal(res.status(), 200, `Save answered ${res.status()} ${JSON.stringify(body).slice(0, 300)}`);
await page.getByTestId('beo-window-notes-fields').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(1500);
const billing = await A.call('GET', `/events/${id}/beo/billing`);
const items = billing.body?.addOns?.partyDetails?.items ?? [];
st.notes = { at: new Date().toISOString(), sent: JSON.parse(res.request().postData() ?? '{}'), partyDetails: items.map((i) => ({ type: i.type ?? null, label: i.label ?? i.description ?? null })) };
save();
return st.notes;
