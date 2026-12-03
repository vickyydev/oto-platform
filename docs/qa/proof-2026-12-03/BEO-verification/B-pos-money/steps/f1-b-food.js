// Party B's food in the window: the kids' extra Pad Thai × 3 (POS menu, CF-42), the adults' OWN
// menu with Pad Thai × 4 (the same dish, another count) and Fried rice × 2 (CF-43), served 15:30,
// and Coke × 6 at the bar (CF-65-1).
S.foodEdit = { tag: 'b-first', party: S.st.B, kids: [{ code: 'CF-42', count: 3 }], adultsMode: 'own', adults: [{ code: 'CF-42', count: 4 }, { code: 'CF-43', count: 2 }], adultsTime: '15:30', bar: [{ code: 'CF-65-1', count: 6 }], pic: 'b-food-window-first.png' };
return S.foodEdit.tag;
