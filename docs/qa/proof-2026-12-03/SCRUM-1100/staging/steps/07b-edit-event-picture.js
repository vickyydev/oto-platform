// (e) the picture again, of the Edit Event dialog alone (the page behind it lists other people's
// updates, so only the dialog is photographed). Closed with Cancel; Update is never pressed.
const { st, save, A, APP } = S;
st.phase = '07b-edit-event-picture';
const page = A.page;
const target = st.editParty;
await page.goto(`${APP}/studio/events/kanban`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('input-search-events').waitFor({ timeout: 90000 });
await S.sleep(3000);
await page.getByTestId(`events-activity-${target.id}`).first().click();
const ro = page.getByTestId('event-money-read-only');
await ro.waitFor({ timeout: 30000 });
await ro.scrollIntoViewIfNeeded();
await S.sleep(800);
const dialog = page.getByRole('dialog').filter({ has: ro });
await dialog.screenshot({ path: `${S.OUT}/p09-edit-event-money-read-only.png`, animations: 'disabled', mask: [...S.needles().map((n) => page.getByText(n, { exact: false })), page.locator('input[type=tel]')], maskColor: '#111827' });
st.images.push({ name: 'p09-edit-event-money-read-only.png', what: 'Edit Event on an invented birthday: Payment Details read-only, the words naming the POS\'s Take a deposit' });
await page.getByRole('button', { name: 'Cancel' }).last().click().catch(async () => page.keyboard.press('Escape'));
await S.sleep(800);
save();
return { writes: st.writes.filter((w) => w.step === '07b-edit-event-picture') };
