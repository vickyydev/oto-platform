// Harness look during the run (the Same as kids Save answered nothing for two minutes): a raw picture
// of the page as it is and the window's banners and question, read only. Nothing is pressed.
const { A, st, raw } = S;
const page = A.page;
const path = await raw(page, 'look-same.png');
const texts = {};
for (const id of ['beo-window-question', 'beo-window-banner', 'beo-window-restore', 'fw-adults-said', 'fw-adults-line']) {
  const el = page.getByTestId(id);
  texts[id] = (await el.count()) ? (await el.first().innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 300) : null;
}
const open = await page.getByTestId('beo-window-food-fields').count();
return { path, open, texts, url: page.url().replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), phase: st.phase };
