// The inbox's link (`?beo=<id>&fill=inbox`) on a new party in its steps. Booking a party from a chat
// is not done on staging: the inbox's Book the date now needs the family's deposit paid through the
// live gateway first (SCRUM-987), which a proof may not pay. So the link is opened on a second invented
// party made with New Event's own route at Central Floresta (no chat behind it): today's editor opens
// over the steps first with its AI Fill (which answers that the party is not from the inbox, before
// any model call: nothing read, nothing written, nothing sent), the steps wait under it; when it
// closes the party is read again and the steps open on Event.
const { A, st, save, APP, shot } = S;
st.phase = '08-inbox-link';
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
const r = { at: new Date().toISOString() };
let party = st.created.find((c) => c.by === 'New Event route (inbox link)');
if (!party) {
  const made = await A.call('POST', '/admin/events', {
    branchId: st.floresta.id, eventType: 'birthday', title: 'ZZ TEST SCRUM-1101 Inbox link', childName: 'ZZ TEST Kai', kidTurningAge: 7,
    eventDate: '2026-12-20', startTime: '11:00', status: 'upcoming',
  });
  S.assert.equal(made.status, 201, JSON.stringify(made.body).slice(0, 200));
  party = { id: made.body.id, title: made.body.title, branchId: made.body.branchId, at: new Date().toISOString(), by: 'New Event route (inbox link)' };
  st.created.push(party); save();
}
const beo0 = await A.call('GET', `/events/${party.id}/beo`);
r.party = { id: party.id, title: party.title, beoStepsDoneAt: beo0.body.beoStepsDoneAt ?? 'absent', inboxConversationId: beo0.body.inboxConversationId ?? null };
const before = st.writes.length;
const fill = page.waitForResponse((x) => /\/beo\/ai-fill\/inbox$/.test(new URL(x.url()).pathname) && x.request().method() === 'POST', { timeout: 120000 }).catch(() => null);
await page.goto(`${APP}/studio/events/list?beo=${party.id}&fill=inbox`, { waitUntil: 'domcontentloaded', timeout: 120000 });
const resp = await fill;
r.aiFill = resp ? { status: resp.status(), body: await resp.json().catch(() => null) } : null;
await page.getByTestId('button-save-beo').waitFor({ timeout: 90000 });
await S.sleep(3000);
r.underneath = { paused: await txt('beo-steps-paused'), stepTitleShown: await page.getByTestId('beo-steps-title').isVisible().catch(() => false) };
r.olderFormOpen = await page.getByTestId('button-save-beo').isVisible();
await shot(page, 'p23-inbox-link-review-window-first-1440.png', { what: 'The inbox\'s link on a party in its steps: today\'s AI Fill window opens first, the steps wait under it' });
await page.keyboard.press('Escape');
await S.sleep(1500);
const leave = page.getByRole('button', { name: /discard|leave|close without/i });
if (await leave.first().isVisible().catch(() => false)) await leave.first().click();
await page.getByTestId('beo-steps-title').waitFor({ timeout: 60000 });
await S.sleep(2500);
r.after = { kicker: await txt('beo-steps-kicker'), title: await txt('beo-steps-title'), olderFormOpen: await page.getByTestId('button-save-beo').isVisible().catch(() => false), url: new URL(page.url()).pathname + new URL(page.url()).search };
r.sent = st.writes.slice(before).map((w) => `${w.method} ${w.path} ${w.status}`);
await shot(page, 'p24-inbox-link-steps-on-event-1440.png', { what: 'When the window closes, the steps open on Event' });
st.reads.inboxLink = r; save();
return r;
