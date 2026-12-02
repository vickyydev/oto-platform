// Installed in the running harness after the first try of 06-papers stopped before any picture:
// the new tab had already followed the route's answer (a five-minute signed link to the file), so
// its address was the link, not the route. `paper` now reads the route the new tab navigated to (its
// first request), as
// driver.mjs does from here on. Nothing else changes.
const { execFileSync } = await import('node:child_process');
const { A, APP, WORK, st, save, fs, needles, assert } = S;
const PY = 'C:/Python313/python.exe';
const RASTER = process.env.PROOF_RASTER;
S.paper = async (tag, open) => {
  assert.match(tag, /^[a-z0-9-]+$/);
  const asked = A.page.context().waitForEvent('request', { predicate: (q) => { try { return /\/api\/events\/[0-9a-f-]{36}\/beo\/(pdf|kitchen-pdf)$/.test(new URL(q.url()).pathname) && q.isNavigationRequest(); } catch { return false; } }, timeout: 60000 });
  const popup = A.page.context().waitForEvent('page', { timeout: 60000 });
  await open();
  const route = new URL((await asked).url()).pathname;
  const tab = await popup;
  await tab.close().catch(() => {});
  assert.match(route, /^\/api\/events\/[0-9a-f-]{36}\/beo\/(pdf|kitchen-pdf)$/, `the button opened ${route}`);
  const r = await A.ctx.request.fetch(`${APP}${route}`, { method: 'GET', timeout: 180000 });
  assert.equal(r.status(), 200, `${route} answered ${r.status()}`);
  const body = await r.body();
  assert.equal(body.subarray(0, 5).toString(), '%PDF-', 'a PDF came back');
  const file = `${WORK}/${tag}.pdf`;
  fs.writeFileSync(file, body);
  const info = JSON.parse(execFileSync(PY, ['-I', RASTER, file, `${WORK}/${tag}`], { encoding: 'utf8' }));
  const leaked = needles().filter((n) => info.pages.some((p) => p.text.toLowerCase().includes(n.toLowerCase())));
  const rec = { tag, route: route.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id'), bytes: body.length, pages: info.pages.length, at: new Date().toISOString(), namesFound: leaked.length };
  st.pdfs.push(rec); save();
  return { ...rec, file, texts: info.pages.map((p) => p.text), pngs: info.pages.map((p) => ({ colour: p.colour, grey: p.grey })) };
};
return 'paper reads the route the new tab asked for';
