// Harness change made during the run: the Same as kids Save stopped at the window's existing question
// (SCRUM-1001, asked while the till's billing reading of the party has not come back): "Save the BEO
// and bill newly added priced items to this same party if its main receipt is already paid?". The
// invented party has no main receipt (no settlement, nothing paid), so its answer bills nothing; the
// question's "Save and bill" is pressed so the Save goes through, and what the BEO and the POS's
// billing then hold is read back. No payment, no link, no message.
const { A, st, save } = S;
st.phase = `04d-${st.phase}`;
const id = st.party.id;
const page = A.page;
const before = await A.call('GET', `/events/${id}/beo/till-billing`);
S.assert.ok(['quote', undefined].includes(before.body?.state ?? before.body?.billing?.state), `the party is not settled: ${before.body?.state ?? before.body?.billing?.state}`);
const put = page.waitForResponse((r) => r.url().includes(`/api/events/${id}/beo/parts/food`) && r.request().method() === 'PUT', { timeout: 120000 });
await page.getByTestId('beo-window-question-yes').click();
const res = await put;
const body = await res.json().catch(() => null);
S.assert.equal(res.status(), 200, `Save answered ${res.status()} ${JSON.stringify(body).slice(0, 300)}`);
await page.getByTestId('beo-window-food-fields').waitFor({ state: 'detached', timeout: 60000 });
await S.sleep(2500);
const beo = await A.call('GET', `/events/${id}/beo`);
const kp = beo.body.kitchenPlan ?? {};
const after = await A.call('GET', `/events/${id}/beo/till-billing`);
const out = {
  at: new Date().toISOString(),
  sentAdults: JSON.parse(res.request().postData() ?? '{}').adults ?? null,
  changed: body?.changed ?? null,
  stored: { adultsMode: kp.menus?.adultsMode ?? null, adultsDiffer: kp.menus?.adultsDiffer ?? null, adults: (kp.menus?.adults ?? []).length, kids: (kp.menus?.kids ?? []).length },
  billingState: { before: before.body?.state ?? before.body?.billing?.state ?? null, after: after.body?.state ?? after.body?.billing?.state ?? null, additionalBills: (after.body?.additionalBills ?? after.body?.billing?.additionalBills ?? []).length },
};
st.windows = { ...(st.windows ?? {}), [st.phase]: out };
save();
return out;
