// The Staff BEO from the record's own Print button: the PDF the button's tab asks for is read with
// the same session and every page turned into a picture (in the scratch folder, looked at before one
// is copied into the proof). Nothing is sent to a printer.
await S.mustRun();
const { A, st, save, APP, paper } = S;
st.phase = '06-print';
const id = st.party.id;
const page = A.page;
await page.keyboard.press('Escape').catch(() => {});
await page.goto(`${APP}/studio/events/list?beo=${id}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
await page.getByTestId('beo-record').waitFor({ timeout: 90000 });
await page.getByTestId('beo-record-print').waitFor({ timeout: 60000 });
const staff = await paper('mila-staff-beo', () => page.getByTestId('beo-record-print').click());
st.print = { pages: staff.pages, namesFound: staff.namesFound, texts: staff.texts.map((t) => t.slice(0, 2000)) };
save();
return { pages: staff.pages, namesFound: staff.namesFound, pngs: staff.pngs, texts: staff.texts };
