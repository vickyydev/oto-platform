// Story step 5 (HR app, after the deposit): the adults' Pad Thai counted up from 4 to 5, and a dish
// added to the kids' menu from the POS menu, Hotdog × 2 (CF-55, ฿210).
S.foodEdit = { tag: 'b-change', party: S.st.B, kids: [{ code: 'CF-55', count: 2 }], adults: [{ code: 'CF-42', count: 5 }], pic: 'b-food-window-change.png' };
return S.foodEdit.tag;
