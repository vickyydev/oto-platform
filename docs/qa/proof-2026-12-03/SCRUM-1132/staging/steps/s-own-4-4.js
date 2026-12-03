// The POS reads the party: Pad Thai 4 for the kids and 4 for the adults (same name, count and POS code): still two lines.
S.stateParty = null; S.withBill = true; S.billInPic = false; S.withBar = false;
S.stateTag = 'own-four-four';
S.statePic = 'p05-pos-card-and-kitchen-slip-4-and-4.png';
S.stateTitle = 'The same dish, the same count and POS code on both lists (4 and 4): two lines on the POS party page and the kitchen slip';
S.expect = { card: ['Pad Thai · kids only', 'Pad Thai · adults'], cardNot: ['not chosen'], kitchen: ['Pad Thai', 'kids only', 'adults only'], kitchenNot: ['not chosen', 'adults: '], mode: 'own' };
return S.expect;
