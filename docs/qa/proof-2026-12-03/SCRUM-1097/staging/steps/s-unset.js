// State 1, Not chosen (a party made since the release, the adults' food not picked yet).
S.stateParty = null; S.withBill = false; S.billInPic = false; S.withBar = false;
S.stateTag = 'unset';
S.statePic = 'p01-not-chosen-pos-and-slip.png';
S.stateTitle = "Not chosen: the POS party page and the kitchen slip say the adults' food is not chosen yet";
S.expect = { card: ["Adults' food not chosen yet: ask the birthday manager"], kitchen: ["Adults' food not chosen yet: ask the birthday manager"], barNot: ['not chosen'], mode: 'unset' };
return S.expect;
