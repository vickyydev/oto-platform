// Sets S.review(chatId, picture, what): AI Fill on the proof's own party, as a sales host uses it:
// the record's More, "Edit in the older BEO form", AI Fill, one of the ten invented chats pasted,
// Parse with AI. The review's Entertainment and activity rows are read and the review pictured.
// Nothing is approved: the dialog is closed with Escape. The only page write allowed is the parse
// (POST /api/ai/parse-beo, on the proof's own party). Nothing is sent to anyone.
const { st, save, APP, shot } = S;
S.review = async (chatId, picture, what) => {
  st.phase = `02-review-${chatId}`;
  const id = st.mine.id;
  const page = S.A.page;
  const chat = S.CHATS.find((c) => c.id === chatId);
  S.assert.ok(chat, chatId);
  S.allow.length = 0;
  S.allow.push({ method: 'POST', path: '/api/ai/parse-beo' });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-title').waitFor({ timeout: 90000 });
  await S.sleep(1500);
  await page.getByTestId('beo-record-more').click();
  await page.getByTestId('beo-record-more-older-form').click();
  await page.getByTestId('button-ai-fill-beo').waitFor({ timeout: 90000 });
  await S.sleep(1500);
  await page.getByTestId('button-ai-fill-beo').click();
  await page.getByTestId('textarea-ai-fill-beo').fill(chat.text);
  const parse = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ai/parse-beo' && r.request().method() === 'POST', { timeout: 240000 });
  await page.getByTestId('button-ai-parse-beo').click();
  const res = await parse;
  const body = await res.json().catch(() => null);
  const p = body?.review?.proposal ?? null;
  S.assert.equal(res.status(), 200, 'parse-beo');
  S.assert.ok(p, 'the review has a proposal');
  await page.getByTestId('button-ai-review-approve').waitFor({ timeout: 60000 });
  await S.sleep(2000);
  const rows = { shows: [], listed: [], activities: [] };
  for (const row of await page.getByTestId('ai-review-not-in-catalogue').all()) rows.shows.push(await row.locator('input').first().inputValue());
  for (const row of await page.getByTestId('ai-review-entertainment').all()) rows.listed.push(await row.locator('select option:checked').first().innerText().catch(() => null));
  for (const row of await page.getByTestId('ai-review-activity').all()) rows.activities.push(await row.getByTestId('input-ai-review-activity-name').inputValue());
  const out = {
    chatId,
    proposal: {
      shows: (p.entertainment ?? []).map((e) => ({ name: e.name, said: e.said ?? null, time: e.time ?? null, notInCatalogue: e.notInCatalogue ?? null, outsideCompany: e.outsideCompany ?? null, note: e.note ?? null })),
      activities: (p.details?.activities ?? []).map((a) => ({ name: a.name, time: a.time, note: a.note ?? null })),
    },
    reviewRows: rows,
  };
  st.reviews = { ...(st.reviews ?? {}), [chatId]: out };
  save();
  // The Entertainment section and, when there is one, the activities: pictured together.
  const first = (await page.getByTestId('ai-review-not-in-catalogue').count()) ? page.getByTestId('ai-review-not-in-catalogue').first() : page.getByTestId('ai-review-activity').first();
  await first.scrollIntoViewIfNeeded();
  await S.sleep(800);
  // Any money figure on the review (a catalogue price) is masked too.
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[role="dialog"] *')) {
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('');
      if (/฿|THB/.test(own)) el.setAttribute('data-proof-mask', '1');
    }
  });
  out.picture = await shot(page, 'SCRUM-1131', picture, { what });
  save();
  // Not approved: the review and the older form closed, nothing written.
  await page.keyboard.press('Escape');
  await S.sleep(1200);
  if (await page.getByTestId('button-ai-review-approve').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await S.sleep(1200); }
  if (await page.getByTestId('button-ai-fill-beo').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await S.sleep(1200); }
  S.allow.length = 0;
  return out;
};
return 'S.review ready';
