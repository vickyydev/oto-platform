// Step 6 again, every read of the BEO timed against what was done (no picture, no write): which
// moment brings a read while today's editor is open over the record.
const { A, st, save, APP } = S;
st.phase = '06b-reads-timed';
const id = st.party.id;
const page = A.page;
const t0 = Date.now();
const log = [];
const mark = (what) => log.push({ ms: Date.now() - t0, what });
const onReq = (r) => { const u = new URL(r.url()); if (r.method() === 'GET' && u.pathname.startsWith(`/api/events/${id}/beo`)) log.push({ ms: Date.now() - t0, read: u.pathname.replace(id, ':id') + (u.search || '') }); };
page.on('request', onReq);
const comeBack = async () => page.evaluate(() => { window.dispatchEvent(new Event('visibilitychange')); document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
try {
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await S.sleep(4000); mark('record open, settled');
  await page.getByTestId('beo-record-part-event').click();
  await page.getByTestId('beo-record-edit-event').click(); mark('Edit pressed');
  await page.getByTestId('input-event-title').waitFor({ timeout: 60000 });
  await S.sleep(6000); mark('sheet open, settled 6 s');
  await S.sleep(8000); mark('8 s more, nothing done');
  await page.getByTestId('input-event-title').click();
  const box = page.locator('input[data-testid="input-event-title"]');
  await box.fill('ZZ TEST Mila turns 6 ZZ typed, not saved'); await box.press('Enter'); mark('typed + Enter');
  await S.sleep(5000); mark('5 s after typing');
  await comeBack(); mark('come back 1');
  await S.sleep(5000); mark('5 s after come back 1');
  await comeBack(); mark('come back 2');
  await S.sleep(5000); mark('5 s after come back 2');
  const kept = (await page.getByTestId('input-event-title').innerText().catch(() => '')).trim();
  await page.keyboard.press('Escape'); mark('Escape');
  await S.sleep(4000); mark('4 s after close');
  await comeBack(); mark('come back, sheet closed');
  await S.sleep(4000); mark('4 s after');
  const after = await A.call('GET', `/admin/events/${id}`);
  st.readsTimed = { log, kept, storedTitle: after.body.title };
  save();
  return st.readsTimed;
} finally { page.off('request', onReq); }
