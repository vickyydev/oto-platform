// Shared by the look steps (prepended by run.sh look <step>): open an invented party's record and
// read what its Allergy cell, its Food & Drinks part and its Notes part say. Read only: nothing is
// typed and no Save is pressed.
const { A, APP, st, save } = S;
const text = async (loc) => (await loc.innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null;
const openRecord = async (id) => {
  const page = A.page;
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
  await page.getByTestId('beo-record-summary').waitFor({ timeout: 60000 });
  await S.sleep(2500);
  return page;
};
const part = async (page, name) => {
  await page.getByTestId(`beo-record-part-${name}`).first().click();
  await S.sleep(1800);
};
const cellOf = async (page) => {
  const cell = page.getByTestId('beo-record-cell-allergy');
  return { words: await text(cell), tone: await cell.getAttribute('data-tone').catch(() => null) };
};
const lineOf = async (page) => {
  const line = page.getByTestId('beo-record-allergy-line').first();
  return { words: await text(line), state: await line.getAttribute('data-state').catch(() => null), tone: await line.getAttribute('data-tone').catch(() => null) };
};
const partsOf = async (page) => page.locator('[data-testid^="beo-record-part-"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')));
const dataOf = async (id) => {
  const ev = await A.call('GET', `/admin/events/${id}`);
  const beo = await A.call('GET', `/events/${id}/beo`);
  return {
    allergiesNotes: ev.body.allergiesNotes ?? null,
    specialRequests: ev.body.specialRequests ?? null,
    dietaryNotes: beo.body.kitchenPlan?.dietaryNotes ?? null,
    allergy: beo.body.allergy ?? null,
    updatedAt: ev.body.updatedAt ?? null,
    partVersions: beo.body.partVersions ?? null,
  };
};
