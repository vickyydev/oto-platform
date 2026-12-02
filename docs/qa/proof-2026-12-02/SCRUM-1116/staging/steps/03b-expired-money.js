// The 28 Nov party's Money part, read only: its last payment link expired (amber "Link expired"),
// the cells as the models decide them. Nothing is pressed.
const { A, st, save, shot } = S;
st.phase = '03b-expired-money';
const page = A.page;
await page.getByTestId('beo-record-part-money').click();
await S.sleep(2000);
const r = {
  cells: await page.locator('[data-testid^="beo-record-cell-"]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-testid')?.replace('beo-record-cell-', '')}:${e.getAttribute('data-tone')}:${e.textContent?.replace(/\s+/g, ' ').trim()}`)),
  link: (await page.getByTestId('beo-record-money-link-state').innerText().catch(() => null))?.replace(/\s+/g, ' ').trim() ?? null,
  linkTone: await page.getByTestId('beo-record-money-link-state').getAttribute('data-tone').catch(() => null),
  chips: await page.locator('.br-pane .br-chip').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tone')}:${e.textContent?.trim()}`)),
};
await shot(page, 'p05-money-link-expired-1440.png', { fullPage: true, what: 'a party whose payment link expired: "Link expired" amber in Money' });
st.reads.expiredMoney = r; save();
return r;
