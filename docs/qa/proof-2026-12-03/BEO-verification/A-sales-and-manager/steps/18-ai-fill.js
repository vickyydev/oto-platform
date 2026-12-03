// 3h. More's AI Fill on party A with two of the ten invented chats (C01 English, C08 Russian, the
// SCRUM-1099 set reused by SCRUM-1131): More -> AI Fill opens today's editor with its paste box; the
// chat pasted; Parse with AI; the review read (times in their own fields, the outside show as an
// activity marked Outside company, a capital on the name AI Fill makes, the allergy in its box).
// Nothing is approved: Escape closes the review and the editor. The only write is the parse.
const { st, save, APP, shot } = S;
const A = S.A;
st.phase = '18-ai-fill';
const page = A.page;
const id = st.party.id;
const { CHATS } = await import('file:///C:/oto-lanes/beo-verify-a-20261203/docs/qa/proof-2026-12-02/SCRUM-1099/ten-chats/chats.mjs');
const versionsBefore = (await A.call('GET', `/events/${id}/beo`)).body.partVersions;
const out = { at: new Date().toISOString(), runs: [] };
for (const chatId of ['C01', 'C08']) {
  const chat = CHATS.find((c) => c.id === chatId);
  st.phase = `18-ai-fill-${chatId}`;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-title').waitFor({ timeout: 90000 });
  await S.sleep(2000);
  await page.getByTestId('beo-record-more').click();
  await page.getByTestId('beo-record-more-ai-fill').click();
  const box = page.getByTestId('textarea-ai-fill-beo');
  await box.waitFor({ timeout: 90000 });
  await box.fill(chat.text);
  const parse = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ai/parse-beo' && r.request().method() === 'POST', { timeout: 300000 });
  await page.getByTestId('button-ai-parse-beo').click();
  const res = await parse;
  const body = await res.json().catch(() => null);
  const p = body?.review?.proposal ?? {};
  await page.getByTestId('button-ai-review-approve').waitFor({ timeout: 90000 });
  await S.sleep(2000);
  const det = p.details ?? {};
  const timeKeys = Object.fromEntries(Object.entries(det).filter(([k, v]) => /time|Time/.test(k) && (typeof v === 'string' || v === null)));
  const run = {
    chatId, lang: chat.lang, status: res.status(),
    shows: (p.entertainment ?? []).map((e) => ({ name: e.name, time: e.time ?? null, outsideCompany: e.outsideCompany ?? null, note: e.note ?? null, said: e.said ?? null })),
    activities: (det.activities ?? []).map((a) => ({ name: a.name, time: a.time, note: a.note ?? null })),
    times: timeKeys,
    allergies: det.allergies ?? p.allergies ?? null,
    adultsMode: det.adultsMode ?? p.adultsMode ?? null,
    timelineSteps: (det.timeline ?? p.timeline ?? []).length,
    ui: {
      outside: await page.getByTestId('ai-review-outside-activity').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim().slice(0, 200))),
      acts: await page.getByTestId('input-ai-review-activity-name').evaluateAll((els) => els.map((e) => e.value)),
      allergyBox: (await page.getByTestId('ai-review-allergies').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300),
      timeOffers: await page.getByTestId('ai-review-time-offer').evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, ' ').trim().slice(0, 200))),
      noTimeline: (await page.getByTestId('text-ai-review-no-timeline').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200),
      tickedInFields: await page.locator('[data-ai-tick], [data-testid^="ai-value-tick"]').count(),
    },
  };
  const first = (await page.getByTestId('ai-review-outside-activity').count()) ? page.getByTestId('ai-review-outside-activity').first() : page.getByTestId('ai-review-allergies');
  await first.scrollIntoViewIfNeeded().catch(() => {});
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[role="dialog"] *')) {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
      if (/฿|THB/.test(own)) el.setAttribute('data-proof-mask', '1');
    }
  });
  await shot(page, `a22-ai-fill-${chatId.toLowerCase()}.png`, { what: `AI Fill review of invented chat ${chatId}: times in their fields, the outside show as an activity, not approved` });
  await page.keyboard.press('Escape');
  await S.sleep(1200);
  if (await page.getByTestId('button-ai-review-approve').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await S.sleep(1200); }
  if (await page.getByTestId('button-ai-fill-beo').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await S.sleep(1200); }
  run.closed = !(await page.getByTestId('button-ai-review-approve').isVisible().catch(() => false));
  out.runs.push(run);
  save();
}
out.versionsUnchanged = JSON.stringify(versionsBefore) === JSON.stringify((await A.call('GET', `/events/${id}/beo`)).body.partVersions);
out.writes = st.writes.filter((w) => /^18-ai-fill/.test(w.step)).map((w) => `${w.method} ${w.path} ${w.status}`);
st.aiFill = out; save();
return out;
