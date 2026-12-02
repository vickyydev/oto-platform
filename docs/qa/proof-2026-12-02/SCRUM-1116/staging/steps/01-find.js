// What this proof looks at, read before anything is opened. Read only (GET).
//  - the invented party "ZZ TEST Mila turns 6" (made for SCRUM-1092's proof), its BEO, its
//    deposit state and the park's record switch;
//  - the parties that have a family's chat linked (inboxConversationId), with their park, date
//    and deposit state, so the send windows are opened on one of them and the state read again
//    afterwards (no request, no link that did not exist before).
const { A, st, save, walkNames, addName } = S;
st.phase = '01-find';
const MILA = '5745ae2d-031a-4465-bfa4-696e271f3ace';
const ev = await A.call('GET', `/admin/events/${MILA}`);
S.assert.equal(ev.status, 200, 'the Mila party');
S.assert.match(ev.body.title, /^ZZ TEST Mila/);
const branches = await A.call('GET', '/branches');
const parkOf = (id) => branches.body.find((b) => b.id === id)?.name ?? null;
const view = await A.call('GET', '/beo/record-view');
const milaDeposit = await A.call('GET', `/events/${MILA}/beo/deposit-request`);
st.mila = { id: MILA, title: ev.body.title, eventDate: ev.body.eventDate, park: parkOf(ev.body.branchId), status: ev.body.status, chat: Boolean(ev.body.inboxConversationId) };
st.recordView = view.body;
const all = await A.call('GET', '/admin/events?range=all');
S.assert.equal(all.status, 200, 'the events list');
const withChat = all.body.filter((e) => e.inboxConversationId);
const rows = [];
for (const e of withChat) {
  walkNames(e);
  addName(e.title);
  const dep = await A.call('GET', `/events/${e.id}/beo/deposit-request`);
  const cur = dep.body?.answer?.current ?? null;
  // The family's menu link and the set menu the BEO has saved: the record's "Send the menu link"
  // makes a link first when the saved set menu has none, so only a party whose link already stands
  // for its saved set menu (or one with a link and no set menu saved) is pressed: nothing written.
  const sel = await A.call('GET', `/beo/set-menu-selections/${e.id}`);
  const beo = await A.call('GET', `/events/${e.id}/beo`);
  walkNames(beo.body);
  const kp = beo.body?.kitchenPlan ?? null;
  const selection = sel.status === 200 && sel.body ? { templateId: sel.body.templateId ?? null, isSubmitted: Boolean(sel.body.isSubmitted) } : null;
  const savedSet = kp?.setMenuEnabled && kp?.setMenuTemplateId ? kp.setMenuTemplateId : null;
  rows.push({
    id: e.id,
    eventDate: e.eventDate,
    park: parkOf(e.branchId),
    branchId: e.branchId,
    status: e.status,
    type: e.eventType ?? e.type ?? null,
    archived: Boolean(e.archivedAt),
    menuLink: { selection, savedSet: Boolean(savedSet), sameSet: Boolean(selection && (!savedSet || selection.templateId === savedSet)) },
    menuLinkPressWritesNothing: Boolean(selection && (!savedSet || selection.templateId === savedSet)),
    deposit: dep.status === 200 ? { status: dep.body.status, hasConversation: dep.body.answer?.hasConversation ?? null, current: cur && { id: cur.id, state: cur.state, amountSatang: cur.amountSatang, linkExpiresAt: cur.linkExpiresAt } } : { status: dep.status },
  });
}
st.withChat = rows;
st.before = { at: new Date().toISOString(), milaDeposit: milaDeposit.body, withChat: rows.map((r) => ({ id: r.id, deposit: r.deposit })) };
save();
return {
  mila: st.mila,
  milaDeposit: { status: milaDeposit.body?.status, hasConversation: milaDeposit.body?.answer?.hasConversation ?? null, current: milaDeposit.body?.answer?.current ? { state: milaDeposit.body.answer.current.state } : null },
  recordView: view.body,
  withChat: rows.map((r) => ({ id: r.id, eventDate: r.eventDate, park: r.park, status: r.status, type: r.type, archived: r.archived, menuLink: r.menuLink, menuLinkPressWritesNothing: r.menuLinkPressWritesNothing, deposit: r.deposit })),
};
