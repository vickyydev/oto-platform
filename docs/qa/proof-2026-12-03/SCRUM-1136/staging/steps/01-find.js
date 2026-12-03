// What this proof starts from, read before anything is written: Central Floresta and its record
// switch, the park's birthday package, and whether a party of this proof's name is there already.
// Also the helpers the later steps share: the BEO's times as stored, and the picker's moves (open
// with the clock button, an hour, a minute). Read only.
const { A, st, save } = S;
st.phase = '01-find';
const branches = await A.call('GET', '/branches');
S.assert.equal(branches.status, 200);
const floresta = branches.body.find((b) => /Floresta/.test(b.name ?? ''));
S.assert.ok(floresta, 'Central Floresta');
st.floresta = { id: floresta.id, name: floresta.name };
const view = await A.call('GET', '/beo/record-view');
S.assert.equal(view.status, 200);
S.assert.ok((view.body.parks ?? []).includes(floresta.id), 'the record is switched on at Central Floresta');
st.recordViewBefore = view.body;
const pk = await A.call('GET', '/beo/birthday-packages');
S.assert.equal(pk.status, 200);
const packages = pk.body.filter((p) => p.isActive !== false && (!p.branchId || p.branchId === floresta.id));
const pkg = packages.find((p) => /birthday/i.test(p.name) && /floresta/i.test(p.name)) ?? packages.find((p) => p.branchId === floresta.id);
S.assert.ok(pkg, 'the park birthday package');
st.packageUsed = { id: pkg.id, name: pkg.name };
const list = await A.call('GET', `/admin/events?range=all&branchId=${floresta.id}`);
S.assert.equal(list.status, 200);
st.foundOurs = list.body.filter((e) => /^ZZ TEST SCRUM-1136/.test(e.title ?? '')).map((e) => ({ id: e.id, title: e.title, eventDate: e.eventDate }));

/** Every time of the party as the BEO read gives it (the record's own read). */
S.timesOf = async (id) => {
  const beo = await A.call('GET', `/events/${id}/beo`);
  S.assert.equal(beo.status, 200);
  const b = beo.body;
  const kp = b.kitchenPlan ?? {};
  const tasks = b.setupPlan?.setupTasks;
  return {
    start: b.startTime ?? null,
    end: b.endTime ?? null,
    kidsServed: kp.menus?.kidsFoodTime ?? null,
    adultsServed: kp.menus?.adultsFoodTime ?? null,
    bar: b.barPlan?.serviceTime ?? null,
    readyBy: (tasks && !Array.isArray(tasks) ? tasks.readyBy : null) ?? null,
    cake: kp.cakeTime ?? null,
    cakeMode: kp.cakeMode ?? null,
    slips: b.packageSnapshot?.slipsTime ?? null,
    stepsDoneAt: b.beoStepsDoneAt ?? null,
    partVersions: b.partVersions ?? null,
  };
};
/** The programme as the record reads it: "HH:MM label" per row. */
S.programmeOf = async (id) => {
  const p = await A.call('GET', `/events/${id}/beo/programme`);
  S.assert.equal(p.status, 200);
  return (p.body?.programme?.rows ?? p.body?.rows ?? []).map((x) => `${x.time ?? '--'} ${x.label ?? x.name ?? x.key ?? ''}`.trim());
};
/** The panel of one time box, as the page shows it: hours, minutes, the marked ones, Clear, the focus. */
S.panelOf = async (page, testId) => {
  const panel = page.getByTestId(`${testId}-panel`);
  await panel.waitFor({ timeout: 15000 });
  return panel.evaluate((el) => {
    const vals = (sel) => [...el.querySelectorAll(sel)].map((b) => b.getAttribute('data-value'));
    const marked = (sel) => [...el.querySelectorAll(sel)].filter((b) => b.getAttribute('aria-selected') === 'true').map((b) => b.getAttribute('data-value'));
    const r = el.getBoundingClientRect();
    const a = document.activeElement;
    return {
      hours: vals('[data-testid="tp-hour"]'),
      minutes: vals('[data-testid="tp-minute"]'),
      markedHour: marked('[data-testid="tp-hour"]'),
      markedMinute: marked('[data-testid="tp-minute"]'),
      clear: !!el.querySelector('[data-testid="tp-clear"]'),
      ampm: /\b(AM|PM)\b/i.test(el.textContent ?? ''),
      focus: a ? `${a.getAttribute('data-testid') ?? a.tagName}${a.getAttribute('data-value') ? `:${a.getAttribute('data-value')}` : ''}` : null,
      box: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
      inWindow: (() => {
        const layer = el.parentElement?.closest('[role="dialog"]');
        if (!layer) return null;
        const l = layer.getBoundingClientRect();
        return { layer: layer.getAttribute('data-testid'), inside: r.left >= l.left - 1 && r.right <= l.right + 1 && r.top >= l.top - 1 && r.bottom <= l.bottom + 1 };
      })(),
    };
  });
};
/** Open a box's picker with its clock button (a mouse), as a person at a computer does. */
S.openPicker = async (page, testId) => {
  await page.getByTestId(testId).scrollIntoViewIfNeeded();
  await page.getByTestId(`${testId}-pick`).click();
  return S.panelOf(page, testId);
};
/** An hour then a minute in an open panel; the panel closes on the minute. */
S.pick = async (page, testId, hh, mm, how = 'click') => {
  const panel = page.getByTestId(`${testId}-panel`);
  await panel.locator(`[data-testid="tp-hour"][data-value="${hh}"]`)[how]();
  await S.sleep(250);
  await panel.locator(`[data-testid="tp-minute"][data-value="${mm}"]`)[how]();
  await panel.waitFor({ state: 'detached', timeout: 10000 });
  await S.sleep(300);
};
save();
return { floresta: st.floresta, recordView: view.body.parks, package: st.packageUsed, ours: st.foundOurs };
