// Read only: the record of party B opened afresh three times; the Deposit cell's words watched every
// 100 ms for 15 s from the page load (what a person sees, in order, with the time each first showed).
const { A, APP, st } = S;
const page = A.page;
const runs = [];
for (let run = 0; run < 3; run++) {
  const t0 = Date.now();
  await page.goto(`${APP}/studio/events/list?beo=${st.B.id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  const seen = [];
  while (Date.now() - t0 < 15000) {
    const t = (await page.getByTestId('beo-record-cell-deposit').first().innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    if (t && seen[seen.length - 1]?.text !== t) seen.push({ ms: Date.now() - t0, text: t });
    await page.waitForTimeout(100);
  }
  runs.push(seen);
}
return runs;
