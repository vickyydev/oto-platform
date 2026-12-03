// (d) A page SCRUM-1115 closed to a manager is still closed: the manager opens /contracts by its
// address and is told Access Denied; their menu shows what a manager has (Branches among it).
const { st, save, APP, shot } = S;
st.phase = '07-manager-closed-page';
const page = S.M.page;
await page.goto(`${APP}/contracts`, { waitUntil: 'domcontentloaded' });
await page.getByText(/Access Denied/i).first().waitFor({ timeout: 60000 });
await S.sleep(1000);
const seen = { accessDenied: await page.getByText(/Access Denied/i).count() };
seen.picture = await shot(page, 'p05-manager-contracts-refused.png', { what: 'The ZZ TEST manager opens Contracts by its address: Access Denied, as SCRUM-1115 left it' });
st.managerClosedPage = seen;
save();
return seen;
