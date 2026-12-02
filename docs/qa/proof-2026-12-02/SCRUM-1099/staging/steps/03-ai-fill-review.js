// The plan's ZZ TEST chat pasted into AI Fill on the Mila party (BUILD_PLAN.md story G's proof:
// "drinks at 14:30, a magician from an outside company at 15:00, one child allergic to peanuts"):
// the record's More, "Edit in the older BEO form" (the record's own AI Fill item is the client
// lane's, PART_ROUTES 19.7), AI Fill, the text, Fill. Nothing is written by a read: the review
// opens and its sections are pictured.
const { A, st, save, APP, shot } = S;
st.phase = '03-ai-fill-review';
const page = A.page;
const CHAT = 'ZZ TEST confirmation for Mila\'s 6th birthday party on Saturday 12 December, 14:00 to 17:00. Drinks at 14:30. A magician from an outside company (ZZ TEST Magic Co, the family booked him themselves) performs at 15:00. One child is allergic to peanuts. Thank you!';
st.chat = CHAT;
if (!(await page.getByTestId('beo-record-title').isVisible().catch(() => false))) {
  await page.goto(`${APP}/studio/events/list?beo=${st.mila.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record-title').waitFor({ timeout: 90000 });
}
await page.getByTestId('beo-record-more').click();
await page.getByTestId('beo-record-more-older-form').click();
await page.getByTestId('button-ai-fill-beo').waitFor({ timeout: 90000 });
await S.sleep(1500);
await page.getByTestId('button-ai-fill-beo').click();
await page.getByTestId('textarea-ai-fill-beo').fill(CHAT);
await S.sleep(500);
await shot(page, 'p3-ai-fill-pasted.png', { what: 'AI Fill on the older form with the ZZ TEST chat pasted' });
const parse = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ai/parse-beo' && r.request().method() === 'POST', { timeout: 240000 });
await page.getByTestId('button-ai-parse-beo').click();
const res = await parse;
const body = await res.json().catch(() => null);
const p = body?.review?.proposal ?? null;
st.parse = {
  status: res.status(),
  review: !!p,
  bar: p?.event?.barServiceTime?.value ?? null,
  kidsFood: p?.event?.kidsFoodTime?.value ?? null,
  shows: (p?.entertainment ?? []).map((e) => ({ name: e.name, time: e.time ?? null, notInCatalogue: e.notInCatalogue ?? null, outsideCompany: e.outsideCompany ?? null, note: e.note ?? null })),
  activities: p?.details?.activities ?? [],
  stepWords: p?.details?.stepWords ?? [],
  timeline: (p?.details?.timeline ?? []).length,
  requests: (p?.details?.requests ?? []).map((r) => `${r.kind}: ${r.text}`),
  held: body?.review?.held ?? null,
};
save();
S.assert.equal(res.status(), 200, 'parse-beo');
S.assert.ok(p, 'the review has a proposal');
await page.getByTestId('button-ai-review-approve').waitFor({ timeout: 60000 });
await S.sleep(2000);
await shot(page, 'p4-review-top.png', { what: 'the review as it opens' });
const section = (title) => page.locator('div.border.rounded-lg').filter({ has: page.getByText(title, { exact: true }) }).first();
for (const [title, name] of [['Kitchen Plan', 'p5-review-kitchen-plan.png'], ['Entertainment', 'p6-review-entertainment.png'], ['Programme', 'p7-review-programme.png']]) {
  const s = section(title);
  if (await s.count()) {
    await s.scrollIntoViewIfNeeded();
    await S.sleep(800);
    await shot(page, name, { what: `the review's ${title} section` });
  } else {
    st.odd.push({ kind: 'no-section', title });
  }
}
save();
return st.parse;
