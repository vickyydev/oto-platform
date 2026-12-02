// Harness change made during the run (attempt-02): a picture of three parts was cut at the right edge
// of the 1600-wide page it is drawn on; the drawing page is now as wide as its parts need, and the
// family picture (step 06) is drawn again from the same three raw pictures. Nothing is read again.
const { st, save, fs, OUT, WORK, browser, assert } = S;
S.composite = async (name, title, parts, what) => {
  assert.match(name, /^[a-z0-9-]+\.png$/);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const max = parts.length > 2 ? 620 : 760;
  const cells = parts.map((p) => `<figure><figcaption>${esc(p.caption)}</figcaption><img src="data:image/png;base64,${fs.readFileSync(p.path).toString('base64')}"></figure>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f3f4f6;font:14px/1.4 system-ui,sans-serif;color:#111827;width:max-content}h1{font-size:16px;margin:12px 16px 0}main{display:flex;gap:16px;align-items:flex-start;padding:12px 16px 16px}figure{margin:0;background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:8px}figcaption{font-weight:600;margin:0 0 6px}img{display:block;max-width:${max}px;height:auto}</style><h1>${esc(title)}</h1><main>${cells}</main>`;
  const ctx = await browser.newContext({ viewport: { width: 32 + parts.length * (max + 34), height: 900 }, deviceScaleFactor: 1, javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
  await page.setContent(html, { waitUntil: 'load' });
  await page.locator('body').screenshot({ path: `${OUT}/${name}`, animations: 'disabled' });
  await ctx.close();
  st.images = st.images.filter((i) => i.name !== name);
  st.images.push({ name, at: new Date().toISOString(), what, parts: parts.map((p) => p.caption) }); save();
  return name;
};
await S.composite('p05-family-answered-adults-unchanged.png', "The family answers the kids' set menu: the adults' own menu stays Pad Thai × 4", [
  { path: `${WORK}/family-received.png`, caption: "The family's menu page (ZZ TEST choices), sent" },
  { path: `${WORK}/pos-family-card.png`, caption: 'POS party page after: Kitchen plan card' },
  { path: `${WORK}/slip-family-kitchen.png`, caption: 'Kitchen slip, preview (not printed)' },
], "the family's set-menu answer lands in the kids' list; the adults' list is unchanged; the POS and the slip preview after it");
return 'drawn again';
