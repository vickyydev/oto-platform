// No adults' food: the POS says so; the slip prints nothing for the adults (as in the SCRUM-1097 proof).
S.stateParty = null; S.withBill = false; S.billInPic = false; S.withBar = false;
S.stateTag = 'none';
S.statePic = 'p08-no-adults-food-pos-and-slip.png';
S.stateTitle = "No adults' food: the POS says so, the kitchen slip prints only the kids' Pad Thai";
S.expect = { card: ["No adults' food", 'Pad Thai'], cardNot: ['Pad Thai · adults', 'not chosen'], kitchen: ['Pad Thai'], kitchenNot: ['adults only', 'not chosen'], mode: 'none' };
return S.expect;
