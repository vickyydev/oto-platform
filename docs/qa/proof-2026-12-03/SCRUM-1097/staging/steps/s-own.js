// State 2, Own menu: Pad Thai × 4 for the adults (saved in the Food & Drinks window, step 04).
S.stateParty = null; S.withBill = true; S.billInPic = false; S.withBar = false;
S.stateTag = 'own';
S.statePic = 'p03-own-pad-thai-pos-and-slip.png';
S.stateTitle = "Own menu: Pad Thai × 4 for the adults on the POS party page and the kitchen slip";
S.expect = { card: ['Pad Thai'], cardNot: ['not chosen'], kitchen: ['Pad Thai', 'adults only'], kitchenNot: ['not chosen'], mode: 'own' };
return S.expect;
