// (d) The Event window: the start moved from 14:00 to 15:00, the window asks "Move the whole plan
// by +60 min?", Move all, Save. Every time of the plan and of the programme is read before and
// after: each must have moved by one hour (the slips time stays: PART_ROUTES 16.4).
const { A, st, save, APP, shot } = S;
st.phase = '06-d-move-all';
const id = st.party.id;
const timesOf = async () => {
  const beo = (await A.call('GET', `/events/${id}/beo`)).body;
  const prog = (await A.call('GET', `/events/${id}/beo/programme`)).body;
  const kp = beo.kitchenPlan ?? {};
  return {
    start: beo.startTime, end: beo.endTime,
    setupReadyBy: beo.setupPlan?.readyBy ?? beo.setupPlan?.setupTasks?.readyBy ?? null,
    kidsFood: kp.kidsFoodTime ?? null, adultsFood: kp.adultsFoodTime ?? null, cake: kp.cakeTime ?? null,
    bar: beo.barPlan?.serviceTime ?? null,
    slips: beo.packageSnapshot?.slipsTime ?? beo.slipsTime ?? null,
    programme: (prog.programme?.rows ?? []).map((r) => ({ time: r.time, label: r.label })),
  };
};
const before = await timesOf();
const page = A.page;
await page.setViewportSize({ width: 1440, height: 1000 });
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-part-programme').click();
await S.sleep(1500);
await shot(page, 'p10-programme-before-move.png', { what: 'the Programme part before the move: setup 13:30, guests 14:00, drinks 14:30, kids 14:45, Magician 15:00, cake 16:00, end 17:00' });
await page.getByTestId('beo-record-part-event').click();
await page.getByTestId('beo-record-edit-event').click();
await page.getByTestId('ew-start').waitFor({ timeout: 60000 });
await page.getByTestId('ew-start').fill('15:00');
await page.getByTestId('ew-start').blur();
await page.getByTestId('ew-move-question').waitFor({ timeout: 30000 });
const question = (await page.getByTestId('ew-move-question').innerText()).replace(/\s+/g, ' ').trim();
await page.getByTestId('ew-move-question').scrollIntoViewIfNeeded();
await shot(page, 'p11-event-window-move-question.png', { what: 'the Event window: start 14:00 → 15:00, "The start moved from 14:00 to 15:00. Move the whole plan by +60 min?"' });
await page.getByTestId('ew-move-all').click();
await S.sleep(600);
const endInWindow = await page.getByTestId('ew-end').inputValue();
const said = (await page.getByTestId('ew-move-said').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
await shot(page, 'p12-event-window-move-all.png', { what: 'Move all chosen: the end moved to 18:00 in the window, before Save' });
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/event`) && r.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-window-save').click();
const res = await put;
const body = await res.json().catch(() => null);
const sent = JSON.parse(res.request().postData() ?? '{}');
await page.getByTestId('ew-start').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(3000);
await page.getByTestId('beo-record-part-programme').click();
await S.sleep(2000);
await shot(page, 'p13-programme-after-move.png', { what: 'the Programme part after the Save: every time one hour later' });
const after = await timesOf();
const mins = (t) => (t ? Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) : null);
const moved = (a, b) => (a === null || b === null ? (a === b ? 'both empty' : 'one empty') : mins(b) - mins(a));
const fields = ['start', 'end', 'setupReadyBy', 'kidsFood', 'adultsFood', 'cake', 'bar', 'slips'];
const diff = Object.fromEntries(fields.map((f) => [f, { before: before[f], after: after[f], moved: moved(before[f], after[f]) }]));
const progDiff = before.programme.map((r, i) => ({ label: r.label, before: r.time, after: after.programme[i]?.time ?? null, afterLabel: after.programme[i]?.label ?? null, moved: moved(r.time, after.programme[i]?.time ?? null) }));
st.d = { at: new Date().toISOString(), question, endInWindow, said, status: res.status(), sentMovePlan: sent.movePlan ? { minutes: sent.movePlan.minutes } : null, sentEvent: sent.event ?? null, changed: body?.changed ?? null, diff, programme: progDiff };
save();
return st.d;
