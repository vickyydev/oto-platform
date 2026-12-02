// State 4, No adults' food: the POS says so; the slip prints nothing for the adults.
S.stateParty = null; S.withBill = false; S.billInPic = false; S.withBar = false;
S.stateTag = 'none';
S.statePic = 'p07-no-adults-food-pos-and-slip.png';
S.stateTitle = "No adults' food: the POS says so, the kitchen slip prints nothing for the adults";
S.expect = { card: ["No adults' food"], cardNot: ['Pad Thai', 'not chosen'], kitchenNot: ['Pad Thai', 'adults only', 'not chosen'], mode: 'none' };
return S.expect;
