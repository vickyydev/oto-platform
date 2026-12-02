// The kitchen names and portions typed for this ZZ TEST proof (F5; the real ones wait for the
// operations lead, Q18). Keyed by the Settings screen's own boxes: an item's id, or "<group id>-<n>"
// for the n-th option of a choice group. Portions only where the set menu writes a count in its words.
const t = S.st.templates.find((x) => x.id === S.sourceTemplateId);
const kitchen = {
  Hawaii: ['Hawaiian'], Peperoni: ['Pepperoni'], Margharita: ['Margherita'],
  Chicken: ['Chicken Fried Rice'], Shrimp: ['Shrimp Fried Rice'], Veggie: ['Veggie Fried Rice'],
  'Mini Waffles': ['Mini Waffles', 2], 'Mini Pancakes': ['Mini Pancakes', 2],
  'Chicken schnitzel': ['Chicken Schnitzel'], 'Chicken Schnitzel': ['Chicken Schnitzel'], 'Fish Fingers (Sea Bass)': ['Fish Fingers'],
  'French fries x3': ['French Fries', 3], 'Fruit skewers x2': ['Fruit Skewers', 2], 'Vegetable sticks x2': ['Vegetable Sticks', 2],
  'Apple Juice': ['Apple Juice'], 'Orange Juice': ['Orange Juice'], 'Pineapple Juice': ['Pineapple Juice'], 'Mors (Berry Juice)': ['Mors'], Lemonade: ['Lemonade'],
};
S.kitchenNames = {};
for (const item of t.items) {
  if (item.type === 'always_included') {
    const [name, portions] = kitchen[item.label];
    S.kitchenNames[item.id] = { name, portions: portions ?? null };
  } else {
    item.options.forEach((opt, i) => {
      const [name, portions] = kitchen[opt];
      S.kitchenNames[`${item.id}-${i}`] = { name, portions: portions ?? null };
    });
  }
}
return { boxes: Object.keys(S.kitchenNames).length };
