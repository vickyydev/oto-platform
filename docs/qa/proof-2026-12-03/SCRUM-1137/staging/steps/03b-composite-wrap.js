// The harness's joined picture, redrawn so three parts wrap onto two rows instead of running past the
// page's edge (the first p01 cut the third part off). Same raw pictures, drawn on a local page, no
// network. p01 is drawn again.
const { st, save, fs, OUT, WORK } = S;
st.phase = '03b-composite-wrap';
S.composite = async (name, title, parts, what) => {
  S.assert.match(name, /^[a-z0-9-]+\.png$/);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const cells = parts.map((p) => `<figure><figcaption>${esc(p.caption)}</figcaption><img src="data:image/png;base64,${fs.readFileSync(p.path).toString('base64')}"></figure>`).join('');
  const html = `<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#f3f4f6;font:14px/1.4 system-ui,sans-serif;color:#111827;width:1600px}h1{font-size:16px;margin:12px 16px 0}main{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start;padding:12px 16px 16px}figure{margin:0;background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:8px;max-width:760px}figcaption{font-weight:600;margin:0 0 6px}img{display:block;max-width:740px;height:auto}</style><h1>${esc(title)}</h1><main>${cells}</main>`;
  const ctx = await S.browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1, javaScriptEnabled: false });
  const page = await ctx.newPage();
  await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort()));
  await page.setContent(html, { waitUntil: 'load' });
  await page.locator('body').screenshot({ path: `${OUT}/${name}`, animations: 'disabled' });
  await ctx.close();
  st.images = st.images.filter((i) => i.name !== name);
  st.images.push({ name, at: new Date().toISOString(), what, parts: parts.map((p) => p.caption) }); save();
  return name;
};
const picture = await S.composite('p01-on-floresta-nothing-to-type.png', 'ZZ TEST SCRUM-1137 on, Central Floresta (the POS takes deposits here): nothing types the deposit', [
  { caption: "Record, Money part: nothing to type; the deposit is taken at the POS", path: `${WORK}/on-record-money.png` },
  { caption: "Older form, Billing: Deposit Paid read-only, with the words", path: `${WORK}/on-older-form-billing.png` },
  { caption: 'Events page, Edit Event: Payment Details read-only, with the words', path: `${WORK}/on-edit-event-money.png` },
], 'ON: the record, the older form and Edit Event have nothing to type and say where the deposit is taken');
return { picture };
