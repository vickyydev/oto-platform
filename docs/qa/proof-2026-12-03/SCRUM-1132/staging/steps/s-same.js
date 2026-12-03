// Same as kids: the adults eat the kids' dishes; nothing of their own (as in the SCRUM-1097 proof).
S.stateParty = null; S.withBill = false; S.billInPic = false; S.withBar = false;
S.stateTag = 'same';
S.statePic = 'p07-same-as-kids-pos-and-slip.png';
S.stateTitle = "Same as kids: the kids' Pad Thai counts for both, nothing of the adults' own";
S.expect = { card: ['Pad Thai'], cardNot: ['not chosen', "No adults' food", 'Pad Thai · adults', 'kids only'], kitchen: ['Pad Thai'], kitchenNot: ['adults only', 'kids only', 'not chosen'], mode: 'same' };
return S.expect;
