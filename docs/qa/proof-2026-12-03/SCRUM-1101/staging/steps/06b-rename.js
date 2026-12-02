// The 820 picture of Food & Drinks shows its part 5 (Setup & table), where the stepper's Food & Drinks
// entry opened: named for what it shows.
const { st, save, OUT, fs } = S;
fs.renameSync(`${OUT}/p18-step-food-allergy-820.png`, `${OUT}/p18-step-food-setup-820.png`);
const img = st.images.find((i) => i.name === 'p18-step-food-allergy-820.png');
img.name = 'p18-step-food-setup-820.png'; img.what = 'Food & Drinks at 820: the stepper\'s entry opened its part 5 (Setup & table)';
save();
return img;
