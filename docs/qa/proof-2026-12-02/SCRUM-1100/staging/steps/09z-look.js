// Read only: what the reception till shows now, and the settle calls it made.
const p = S.pos.rec.page;
await p.screenshot({ path: `${S.OUT}/../look-rec.png` });
const text = (await p.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 900);
return { url: p.url().replace(/^https?:\/\/[^/]+/, ''), text: S.scrub(text), sale: (S.settleTarget ?? S.st.p1).settleSale ?? null, writes: S.st.writes.slice(-8) };
