// What a person does in the review before Approve and create: the outside company's show is kept
// with "Add as an activity · Outside company"; its long name (the chat's words, "A magician from an
// outside company (…) performs at 15:00") is shortened to "Magician", its note left as the review
// gives it; the Child row, which proposes the chat's "Mila", is set back to the party's invented
// "ZZ TEST Mila" so the test data keeps its prefix. Every other value is left as AI Fill gives it.
const { A, st, save, shot } = S;
st.phase = '03b-review-decide';
const page = A.page;
const child = page.getByTestId('input-ai-review-childName');
st.decide = { childBefore: await child.inputValue().catch(() => null) };
if (st.decide.childBefore !== null && st.decide.childBefore !== st.mila.childName) await child.fill(st.mila.childName);
const row = page.getByTestId('ai-review-not-in-catalogue').first();
await row.scrollIntoViewIfNeeded();
const name = row.locator('input:not([type])').first();
st.decide.showNameBefore = await name.inputValue();
await name.fill('Magician');
st.decide.noteKept = await row.locator('input').filter({ hasNot: page.locator('[type]') }).nth(1).inputValue().catch(() => null);
await row.getByTestId('button-ai-review-keep').click();
await S.sleep(1000);
st.decide.approveEnabled = await page.getByTestId('button-ai-review-approve').isEnabled();
save();
await row.scrollIntoViewIfNeeded();
await shot(page, 'p7b-review-show-kept.png', { what: 'the outside company\'s show kept as an activity, named Magician' });
return st.decide;
