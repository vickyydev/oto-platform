// The review's finding 3: a party with "Kitchen required" off is never "not chosen".
S.stateParty = S.st.noFood; S.withBill = false; S.billInPic = false; S.withBar = false;
S.stateTag = 'nofood';
S.statePic = 'p08-kitchen-off-no-warning-pos-and-slip.png';
S.stateTitle = "A party with \"Kitchen required\" off (cake only): no \"not chosen\" warning";
S.expect = { cardNot: ['not chosen'], kitchenNot: ['not chosen'], mode: 'same' };
return S.expect;
