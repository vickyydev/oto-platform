// (c) AI Fill on the proof's own party, as a sales host uses it: the record's More, "Edit in the
// older BEO form", AI Fill, the ten chats' C01 pasted (the plan's own example: an outside magician
// at 15:00), Parse with AI. The review's Entertainment row is read and pictured: the show's short
// name, the rest of the chat's words in its note, the "chat says" quote. Then, as a person would:
// the show kept with "Add as an activity · Outside company", the child's name kept as the invented
// party's, Approve and create. Only two page writes are allowed, both on the proof's own party:
// the parse (POST /api/ai/parse-beo) and this party's approval. Nothing is sent to anyone.
const { A, st, save, APP, shot } = S;
st.phase = '04-mine-ai-fill';
const id = st.mine.id;
const page = A.page;
const CHAT = "Hi! ZZ TEST confirmation for Mila's 6th birthday party on Saturday 12 December, 14:00 to 17:00. 15 kids and 10 adults. Drinks at 14:30. Kids' menu at 14:45. A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves) performs at 15:00. One child is allergic to peanuts. The family brings their own cake, cake at 16:00. Thank you!";
S.allow.length = 0;
S.allow.push({ method: 'POST', path: '/api/ai/parse-beo' }, { method: 'POST', path: `/api/events/${id}/beo/ai-fill/approve` });
const norm = (t) => (t ?? '').replace(/\s+/g, ' ').trim();
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record-title').waitFor({ timeout: 90000 });
await S.sleep(1500);
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-older-form').click();
await page.getByTestId('button-ai-fill-beo').waitFor({ timeout: 90000 });
await S.sleep(1500);
await page.getByTestId('button-ai-fill-beo').click();
await page.getByTestId('textarea-ai-fill-beo').fill(CHAT);
const parse = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ai/parse-beo' && r.request().method() === 'POST', { timeout: 240000 });
await page.getByTestId('button-ai-parse-beo').click();
const res = await parse;
const body = await res.json().catch(() => null);
const p = body?.review?.proposal ?? null;
S.assert.equal(res.status(), 200, 'parse-beo');
S.assert.ok(p, 'the review has a proposal');
st.fill = {
  shows: (p.entertainment ?? []).map((e) => ({ name: e.name, said: e.said ?? null, time: e.time ?? null, notInCatalogue: e.notInCatalogue ?? null, outsideCompany: e.outsideCompany ?? null, note: e.note ?? null, quote: e.from?.quote ?? null })),
  bar: { value: p.event?.barServiceTime?.value ?? null, quote: p.event?.barServiceTime?.from?.quote ?? null },
  kids: { value: p.event?.kidsFoodTime?.value ?? null, quote: p.event?.kidsFoodTime?.from?.quote ?? null },
  activities: p.details?.activities ?? [],
  stepWords: (p.details?.stepWords ?? []).map((w) => ({ key: w.key, time: w.time, words: w.words, quote: w.from?.quote ?? null })),
  timeline: (p.details?.timeline ?? []).length,
};
save();
await page.getByTestId('button-ai-review-approve').waitFor({ timeout: 60000 });
await S.sleep(2000);
const row = page.getByTestId('ai-review-not-in-catalogue').first();
S.assert.ok(await row.count(), 'the outside company\'s show is a row of the review');
await row.scrollIntoViewIfNeeded();
await S.sleep(600);
st.fill.reviewRow = {
  name: await row.locator('input').first().inputValue(),
  note: await row.getByTestId('input-ai-review-outside-note').inputValue().catch(() => null),
  time: await row.getByTestId('input-ai-review-outside-time').inputValue().catch(() => null),
  chatSays: norm(await row.getByTestId('text-ai-review-chat-says').first().innerText().catch(() => '')),
  outside: norm(await row.getByTestId('text-ai-review-outside-company').innerText().catch(() => '')),
};
save();
// The section around the row, pictured: the Entertainment section of the review.
const section = page.locator('div.border.rounded-lg').filter({ has: row }).first();
await shot(page, 'p02-ai-fill-review-show.png', { locator: (await section.count()) ? section : undefined, what: 'AI Fill\'s review on the proof\'s own party: the outside show named "Magician" (short), the rest of the chat\'s words in its Note, the chat says quote its own sentence' });
// What a person does: keep the show as an activity; the child as the invented party's.
const child = page.getByTestId('input-ai-review-childName');
st.fill.childBefore = await child.inputValue().catch(() => null);
if (st.fill.childBefore !== null && st.fill.childBefore !== st.mine.childName) await child.fill(st.mine.childName);
await row.getByTestId('button-ai-review-keep').click();
await S.sleep(800);
S.assert.ok(await page.getByTestId('button-ai-review-approve').isEnabled(), 'Approve and create is enabled');
const approve = page.waitForResponse((r) => new URL(r.url()).pathname === `/api/events/${id}/beo/ai-fill/approve` && r.request().method() === 'POST', { timeout: 180000 });
await page.getByTestId('button-ai-review-approve').click();
const ares = await approve;
const abody = await ares.json().catch(() => null);
st.fill.approve = { status: ares.status(), written: abody?.written ?? null, notWritten: abody?.notWritten ?? null };
save();
S.assert.equal(ares.status(), 200, 'the approval');
await S.sleep(2500);
await page.keyboard.press('Escape');
await S.sleep(1500);
if (await page.getByTestId('button-save-beo').isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await S.sleep(1500); }
const beo = await A.call('GET', `/events/${id}/beo`);
const prog = await A.call('GET', `/events/${id}/beo/programme`);
st.fill.after = {
  title: beo.body.title, childName: beo.body.childName,
  bar: beo.body.barPlan?.serviceTime ?? null, kids: beo.body.kitchenPlan?.menus?.kidsFoodTime ?? beo.body.kitchenPlan?.kidsFoodTime ?? null,
  cake: { mode: beo.body.kitchenPlan?.cakeMode ?? null, time: beo.body.kitchenPlan?.cakeTime ?? null },
  allergy: beo.body.allergy?.state ?? null,
  programme: (prog.body?.programme?.rows ?? []).map((x) => ({ time: x.time, label: x.label, outsideCompany: !!x.outsideCompany, note: x.note ?? null, words: x.words ?? null, origin: x.origin ?? null })),
  typedRows: (beo.body.timeline ?? []).filter((t) => !t.isSystemGenerated && !t.sourceKey).length,
  partVersions: beo.body.partVersions,
};
save();
return { fill: st.fill, blocked: st.blockedWrites.filter((b) => b.step === st.phase), allowed: st.allowedWrites.filter((b) => b.step === st.phase) };
