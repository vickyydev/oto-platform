// Party 1's food in the Food & Drinks window, one Save: the kids' extra Pad Thai x 3 (POS menu,
// CF-42), the adults' OWN menu with Pad Thai x 4 (the same dish, another count) and Fried rice x 2
// (CF-43), served 15:30, and Coke x 6 at the bar (CF-65-1).
S.foodEdit = { tag: 'p1-first', party: S.st.P1, kids: [{ code: 'CF-42', count: 3 }], adultsMode: 'own', adults: [{ code: 'CF-42', count: 4 }, { code: 'CF-43', count: 2 }], adultsTime: '15:30', bar: [{ code: 'CF-65-1', count: 6 }], pic: 'p1-food-window-first.png' };
return S.foodEdit.tag;
