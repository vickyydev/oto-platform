const { A, st, shot } = S;
const page = A.page;
const txt = async (tid) => (await page.getByTestId(tid).innerText().catch(() => ''))?.replace(/\s+/g, ' ').trim();
await shot(page, 'zz-debug-05c.png', { what: 'debug' });
return { kicker: await txt('beo-steps-kicker'), title: await txt('beo-steps-title'), primary: await txt('beo-steps-next'), banner: await txt('beo-window-banner'), question: await txt('beo-window-question'), review: await page.getByTestId('beo-steps-review').isVisible().catch(() => false) };
