// State 3, Same as kids: the adults eat the kids' dishes; nothing of their own.
S.stateParty = null; S.withBill = false; S.billInPic = false; S.withBar = false;
S.stateTag = 'same';
S.statePic = 'p06-same-as-kids-pos-and-slip.png';
S.stateTitle = "Same as kids: the kids' dishes count for both, nothing of the adults' own";
S.expect = { cardNot: ['Pad Thai', 'not chosen', "No adults' food"], kitchenNot: ['Pad Thai', 'adults only', 'kids only', 'not chosen'], mode: 'same' };
return S.expect;
