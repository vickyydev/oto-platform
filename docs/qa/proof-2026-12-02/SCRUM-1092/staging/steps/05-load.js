// AI Fill on a pasted ZZ TEST message, then Load into Editor (pressed twice, fast, on the first round).
// Round N: st.loadRound. Records the answer's timeline and every timeline request of this round.
const { call, st, save, page } = S;
const id = st.party.id;
st.loadRound = (st.loadRound ?? 0) + 1;
const round = st.loadRound;
const mark = `load-${round}`;
st.mark = mark;
const [h, m] = st.party.startTime.split(':').map(Number);
const at = (mins) => { const t = h * 60 + m + mins; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const text = `ZZ TEST programme for this party.\nTimeline:\n${at(60)} ZZ TEST Pinata 1092\n${at(90)} ZZ TEST Face painting 1092`;
st.pasted = text;
await page.getByTestId('button-ai-fill-beo').click();
await page.getByTestId('textarea-ai-fill-beo').fill(text);
const parsed = page.waitForResponse((r) => new URL(r.url()).pathname === '/api/ai/parse-beo', { timeout: 180000 });
await page.getByTestId('button-ai-parse-beo').click();
const parseRes = await parsed;
const body = await parseRes.json().catch(() => null);
const answer = { status: parseRes.status(), review: !!body?.review, timeline: body?.timeline ?? null, eventStart: body?.event?.startTime ?? null };
// a park with a catalogue opens the review; its "Load into Editor instead" is the path this story mended
const fallback = page.getByTestId('button-ai-review-fallback');
const confirm = page.getByTestId('button-ai-fill-confirm');
await Promise.race([fallback.waitFor({ timeout: 60000 }), confirm.waitFor({ timeout: 60000 })]);
if (await fallback.isVisible().catch(() => false)) { answer.viaReviewFallback = true; await fallback.click(); }
await confirm.waitFor({ timeout: 30000 });
await S.shot(`p${2 + round}a-load-${round}-preview.png`, page.locator('[role="dialog"]').filter({ visible: true }).last());
const storedBefore = (await call('GET', `/events/${id}/beo/timeline`)).body.length;
if (round === 1) await confirm.dblclick(); else await confirm.click();
await S.sleep(6000);
const storedAfter = (await call('GET', `/events/${id}/beo/timeline`)).body;
const reqs = st.timelineRequests.filter((r) => r.mark === mark);
const zz = storedAfter.filter((r) => /1092/.test(r.label ?? '')).map((r) => ({ id: r.id, label: r.label, offset: r.offsetFromStartMinutes }));
st.results.push({ step: mark, press: round === 1 ? 'double press' : 'one press', answer, storedRowsBefore: storedBefore, storedRowsAfter: storedAfter.length, posts: reqs.filter((r) => r.method === 'POST').length, gets: reqs.filter((r) => r.method === 'GET').length, zzRows: zz });
st.created = [...new Set([...(st.created ?? []), ...zz.map((r) => r.id)])];
save();
const part = page.getByTestId('part-other-steps');
await part.scrollIntoViewIfNeeded();
await S.sleep(1000);
await S.shot(`p${2 + round}b-after-load-${round}.png`, part);
return st.results.at(-1);
