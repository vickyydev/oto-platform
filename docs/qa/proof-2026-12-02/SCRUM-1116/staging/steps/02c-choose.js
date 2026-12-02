// The parties the windows are opened on, from step 01's read (both at Central Floresta, record view on):
//  - S.chatParty, the party of 12 Nov with a chat: its menu link already stands for its saved set
//    menu (so "Send the menu link" makes nothing before the window) and no deposit request is open;
//  - S.copyParty, the party of 28 Nov booked from the inbox: it holds its RSVP link (so "Copy the
//    WhatsApp message" makes nothing) and its last payment link expired (amber on Money).
const { st, save } = S;
st.phase = '02c-choose';
const chat = st.withChat.find((r) => r.menuLinkPressWritesNothing && !r.menuLink.selection.isSubmitted && !r.deposit?.current);
const copy = st.withChat.find((r) => r.eventDate === '2026-11-28' && st.reads.tokens[r.id]?.has);
S.assert.ok(chat && copy, 'both parties found');
S.chatParty = chat.id; S.copyParty = copy.id;
st.chosen = { chatParty: { id: chat.id, eventDate: chat.eventDate }, copyParty: { id: copy.id, eventDate: copy.eventDate } }; save();
return st.chosen;
