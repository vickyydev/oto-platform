// Story steps 2 and 4 (POS): Edit party as a till login sees it (S.editTag: "rec" or "mgr"): is
// there an Activities box, are the base price, the deposit and its date open or read-only, and the
// words under them; the kitchen card of the form. Closed with Cancel: nothing saved here.
const { st, save, raw } = S;
const tag = S.editTag ?? 'rec';
st.phase = `06-edit-form-${tag}`;
const { till } = await S.posParty(tag, st.B);
await till.getByRole('button', { name: 'Edit party' }).first().click();
await till.getByText('Deposit date', { exact: true }).first().waitFor({ timeout: 60000 });
await till.waitForTimeout(1500);
const state = {};
for (const label of ['Base price (฿)', 'Deposit paid (฿)', 'Deposit date']) {
  const input = till.getByLabel(label, { exact: true }).first();
  state[label] = { found: (await input.count()) > 0, value: await input.inputValue().catch(() => null), disabled: await input.isDisabled().catch(() => null), readOnly: await input.getAttribute('readonly').catch(() => null) };
}
const form = till.locator('body');
const formText = (await form.innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
state.activitiesBox = await till.getByLabel(/^Activities/i).count();
state.activitiesWord = /Activities/i.test(formText);
state.words = (formText.match(/[^\n]*(manager changes|Take a deposit)[^\n]*/gi) ?? []).slice(0, 4);
await till.getByText('Deposit date', { exact: true }).first().scrollIntoViewIfNeeded();
await raw(till, `edit-party-${tag}.png`);
await till.getByRole('button', { name: 'Cancel' }).first().click().catch(() => {});
await till.waitForTimeout(800);
st.editForms = { ...(st.editForms ?? {}), [tag]: { ...state, formText: S.scrub(formText).slice(0, 2500) } };
save();
return st.editForms[tag];
