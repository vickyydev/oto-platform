// The POS reads the party: Pad Thai for the kids (3) and the adults' own menu (4), two lines; the bill read too.
S.stateParty = null; S.withBill = true; S.billInPic = false; S.withBar = false;
S.stateTag = 'own-three-four';
S.statePic = 'p02-pos-card-and-kitchen-slip-3-and-4.png';
S.stateTitle = 'Pad Thai for the kids (3) and the adults (4): two lines on the POS party page and the kitchen slip';
S.expect = { card: ['Pad Thai · kids only', 'Pad Thai · adults'], cardNot: ['not chosen'], kitchen: ['Pad Thai', 'kids only', 'adults only'], kitchenNot: ['not chosen', 'kids 3'], mode: 'own' };
return S.expect;
