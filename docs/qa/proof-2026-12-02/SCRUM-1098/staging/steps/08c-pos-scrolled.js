// The rest of the POS party page's Kitchen plan card (the page scrolls inside its own frame, so a
// whole-page picture stops at the window): scrolled to its last line and the cake. Read only. The
// two pictures that showed no more than p08-pos-party-page-named.png are dropped.
const { st, save, fs, OUT } = S;
st.phase = '08c-pos-scrolled';
for (const n of ['p08-pos-party-page-named-full.png', 'p08-pos-kitchen-plan-card-named.png']) {
  if (fs.existsSync(`${OUT}/${n}`)) fs.unlinkSync(`${OUT}/${n}`);
  st.images = st.images.filter((i) => i.name !== n);
}
const till = S.pos.page;
const last = till.getByText('Customer brings their own', { exact: false }).first();
await last.scrollIntoViewIfNeeded();
await till.waitForTimeout(800);
await S.shot(till, 'p08b-pos-party-page-named-scrolled.png', { what: "the POS party page scrolled: the Kitchen plan card's last lines (the adults' dishes) and the cake" });
save();
return st.images.map((i) => i.name).filter((n) => n.startsWith('p08'));
