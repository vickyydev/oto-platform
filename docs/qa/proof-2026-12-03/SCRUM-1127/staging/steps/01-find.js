// What this proof looks at, read before anything is opened. Read only (GET).
//  - the invented party "ZZ TEST Mila turns 6" (12 Dec 2026, Central Floresta): its BEO, its part
//    versions, its programme and its deposit state, kept to compare at the end;
//  - the park's record switch;
//  - parties at a park where the record is on whose newest payment link is closed (expired, failed
//    or cancelled): Money is opened read only on one of them;
//  - parties with a set menu chosen: the Food & Drinks window is opened on one and cancelled;
//  - that no party of the proof's own title is left from an earlier run.
const { A, st, save, walkNames, addName, OWN_TITLE } = S;
st.phase = '01-find';
const MILA = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const ev = await A.call('GET', `/admin/events/${MILA}`);
S.assert.equal(ev.status, 200, 'the Mila party');
S.assert.match(ev.body.title, /^ZZ TEST Mila/);
const branches = await A.call('GET', '/branches');
const parkOf = (id) => branches.body.find((b) => b.id === id)?.name ?? null;
const view = await A.call('GET', '/beo/record-view');
const beo = await A.call('GET', `/events/${MILA}/beo`);
const prog = await A.call('GET', `/events/${MILA}/beo/programme`);
const dep = await A.call('GET', `/events/${MILA}/beo/deposit-request`);
const progRows = (p) => ({
  rows: (p?.programme?.rows ?? []).map((r) => `${r.time ?? '--:--'} ${r.label}${r.outsideCompany ? ' (outside)' : ''}${r.words ? ` [${r.words}]` : ''}`),
  hidden: (p?.programme?.hidden ?? []).map((r) => r.key),
  untimed: (p?.programme?.untimed ?? []).map((r) => r.label),
});
st.mila = {
  id: MILA, title: ev.body.title, eventDate: ev.body.eventDate, park: parkOf(ev.body.branchId), branchId: ev.body.branchId,
  childName: ev.body.childName ?? null,
  partVersions: beo.body.partVersions, beoStepsDoneAt: beo.body.beoStepsDoneAt ?? null, allergy: beo.body.allergy,
  programme: progRows(prog.body),
  setMenu: { on: !!beo.body.kitchenPlan?.setMenuEnabled, template: beo.body.kitchenPlan?.setMenuTemplateId ?? null },
  deposit: { status: dep.status, current: dep.body?.answer?.current ? { state: dep.body.answer.current.state } : null },
};
st.recordViewBefore = view.body;
const onParks = new Set((view.body?.parks ?? []).map((p) => (typeof p === 'string' ? p : p.id ?? p.branchId)));
const all = await A.call('GET', '/admin/events?range=all');
S.assert.equal(all.status, 200, 'the events list');
st.leftOver = all.body.filter((e) => e.title === OWN_TITLE).map((e) => e.id);
const recent = all.body.filter((e) => onParks.has(e.branchId) && e.eventDate >= '2026-11-01' && !e.archivedAt);
const closed = [];
const withSet = [];
for (const e of recent) {
  const d = await A.call('GET', `/events/${e.id}/beo/deposit-request`);
  const cur = d.body?.answer?.current ?? null;
  const reqs = d.body?.answer?.requests ?? [];
  if (cur && ['expired', 'cancelled', 'failed'].includes(cur.state)) {
    walkNames(e); addName(e.title);
    closed.push({ id: e.id, eventDate: e.eventDate, park: parkOf(e.branchId), state: cur.state, closeReason: cur.closeReason ?? null, paidBefore: reqs.some((r) => r.state === 'paid'), title: e.title });
  }
  const b = await A.call('GET', `/events/${e.id}/beo`);
  const kp = b.body?.kitchenPlan ?? null;
  if (kp?.setMenuEnabled && kp?.setMenuTemplateId) {
    walkNames(e); addName(e.title);
    withSet.push({ id: e.id, eventDate: e.eventDate, park: parkOf(e.branchId), title: e.title, chat: Boolean(e.inboxConversationId) });
  }
}
st.closedLinks = closed;
st.withSetMenu = withSet;
save();
return {
  mila: { ...st.mila, childName: undefined },
  recordView: view.body,
  leftOver: st.leftOver,
  recent: recent.length,
  closedLinks: closed.map((c) => ({ ...c, title: /^ZZ/i.test(c.title) ? c.title : '[not ZZ]' })),
  withSetMenu: withSet.map((c) => ({ ...c, title: /^ZZ/i.test(c.title) ? c.title : '[not ZZ]' })),
};
