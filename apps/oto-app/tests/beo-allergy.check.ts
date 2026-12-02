// seed: none. Not a Playwright file: pure functions, no database, no server.
//
// SCRUM-1093 (BEO redesign story A, A5; BUILD_PLAN.md 2.3, 4.6, D8): the party's one
// Allergies value, which the record's header, the kitchen print and the Day-of view read.
//
//   - nothing recorded anywhere (or only blanks) is "none_recorded", with no text: the
//     reader's words are "No allergy recorded. Ask the family.", never "all clear";
//   - the Allergies box (`allergies_notes`) is read first, then the Day-of view's
//     "Dietary Notes" (`beo_kitchen_plans.dietary_notes`), then the "Allergy: …" lines of
//     Special Requests (AI Fill's), each place named in `sources`;
//   - only Special Requests' allergy lines are read from it, their "Allergy:" taken off;
//   - one allergy written in two places is one line (case, spacing and "Allergy:" aside);
//   - every line of the text is words someone wrote: nothing is invented.
//
// Run from apps/oto-app:
//   npx tsx tests/beo-allergy.check.ts
import assert from "node:assert/strict";
import { allergyLinesOfRequests, beoAllergyOf, NO_ALLERGY_RECORDED, saysNoAllergy } from "../shared/beoAllergy";

let checks = 0;
const check = (title: string, fn: () => void) => {
  fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

check("nothing recorded anywhere is 'none_recorded' with no text; the words to show say to ask, never 'all clear'", () => {
  for (const party of [{}, { allergiesNotes: null, dietaryNotes: null, specialRequests: null }, { allergiesNotes: "  \n ", dietaryNotes: "", specialRequests: "ZZ TEST a photo with the magician" }, { allergiesNotes: 5, dietaryNotes: { a: 1 }, specialRequests: ["Allergy: nuts"] }]) {
    assert.deepEqual(beoAllergyOf(party), { text: null, sources: [], state: "none_recorded" }, JSON.stringify(party));
  }
  assert.equal(NO_ALLERGY_RECORDED, "No allergy recorded. Ask the family.");
  assert.doesNotMatch(NO_ALLERGY_RECORDED, /all clear|none|no allergies/i);
});

check("the Allergies box alone: recorded, its lines as typed, the box named as the source", () => {
  assert.deepEqual(beoAllergyOf({ allergiesNotes: "  One child allergic to peanuts \n\n No chilli for the kids " }), {
    text: "One child allergic to peanuts\nNo chilli for the kids",
    sources: [{ source: "allergies", text: "One child allergic to peanuts\nNo chilli for the kids" }],
    state: "recorded",
  });
});

check("Special Requests: only its 'Allergy:' lines are read (any case, 'Allergies:' too), their 'Allergy:' taken off; an empty one is nothing", () => {
  const requests = "ZZ TEST a photo with the magician\nAllergy: sesame\nallergies : shellfish\nPlease keep the allergy list at the bar\nAllergy:   \nALLERGY: Gluten";
  assert.deepEqual(allergyLinesOfRequests(requests), ["sesame", "shellfish", "Gluten"]);
  assert.deepEqual(beoAllergyOf({ specialRequests: requests }), {
    text: "sesame\nshellfish\nGluten",
    sources: [{ source: "special_requests", text: "sesame\nshellfish\nGluten" }],
    state: "recorded",
  });
  assert.deepEqual(allergyLinesOfRequests(null), []);
});

check("SCRUM-1103 (D8): a line that says there is no allergy ('Allergy: none', 'No allergies', Thai, Russian, '-') is no allergy: never red with the word none, never 'all clear', 'No allergy recorded. Ask the family.'; 'No nuts' still names one", () => {
  for (const line of ["none", "None.", "NO", "N/A", "Nil", "No allergies", "no known allergies", "None known", "Allergy: none", "allergies: No allergy", "ไม่มี", "ไม่แพ้", "Нет", "нет аллергии", "-", "—", "?"]) {
    assert.equal(saysNoAllergy(line), true, line);
  }
  for (const line of ["No nuts", "no pork", "None known (ZZ TEST)", "none, but no ZZ TEST pork", "ZZ peanuts", "Allergy: ZZ kiwi", "ไม่กินหมู", "нет орехов"]) {
    assert.equal(saysNoAllergy(line), false, line);
  }
  const none = { text: null, sources: [], state: "none_recorded" };
  assert.deepEqual(beoAllergyOf({ specialRequests: "ZZ TEST balloons\nAllergy: none" }), none);
  assert.deepEqual(beoAllergyOf({ allergiesNotes: "None", dietaryNotes: "-\nNo allergies", specialRequests: "Allergies: no" }), none);
  assert.deepEqual(beoAllergyOf({ allergiesNotes: "None", specialRequests: "Allergy: none\nAllergy: ZZ peanuts" }), {
    text: "ZZ peanuts",
    sources: [{ source: "special_requests", text: "ZZ peanuts" }],
    state: "recorded",
  });
});

check("the Day-of view's Dietary Notes are read as allergies too, after the box", () => {
  assert.deepEqual(beoAllergyOf({ dietaryNotes: "Vegetarian child (ZZ TEST)" }).sources, [{ source: "day_of_dietary_notes", text: "Vegetarian child (ZZ TEST)" }]);
  assert.equal(beoAllergyOf({ dietaryNotes: "Vegetarian child (ZZ TEST)" }).state, "recorded");
});

check("all three joined in the order box, Day-of, Special Requests; the same allergy written twice is one line", () => {
  const value = beoAllergyOf({
    allergiesNotes: "One child allergic to peanuts",
    dietaryNotes: "one child  allergic to PEANUTS\nNo pork",
    specialRequests: "Allergy: One child allergic to peanuts\nAllergy: no pork\nAllergy: Lactose\nZZ TEST balloons",
  });
  assert.equal(value.state, "recorded");
  assert.equal(value.text, "One child allergic to peanuts\nNo pork\nLactose");
  assert.deepEqual(value.sources.map((s) => s.source), ["allergies", "day_of_dietary_notes", "special_requests"]);
  assert.equal(value.sources[2]!.text, "One child allergic to peanuts\nno pork\nLactose", "each place keeps its own words");
  // A box line typed with "Allergy:" in front is the same allergy as the request's line.
  assert.equal(beoAllergyOf({ allergiesNotes: "Allergy: kiwi", specialRequests: "Allergy: Kiwi" }).text, "Allergy: kiwi");
});

check("nothing is invented: every line of the text is a line someone wrote in one of the places", () => {
  const parties = [
    { allergiesNotes: "None known (ZZ TEST)", specialRequests: "Allergy: nuts" },
    { dietaryNotes: "Halal", specialRequests: "Allergies: egg\nZZ TEST cake at 16:00" },
    { allergiesNotes: "ZZ TEST\nsoy", dietaryNotes: "SOY" },
  ];
  for (const party of parties) {
    const value = beoAllergyOf(party);
    const written = [party.allergiesNotes, party.dietaryNotes, ...(allergyLinesOfRequests(party.specialRequests))].filter((v): v is string => typeof v === "string").flatMap((v) => v.split("\n").map((l) => l.trim()));
    for (const line of (value.text ?? "").split("\n")) assert.ok(written.includes(line), `${line} in ${JSON.stringify(written)}`);
    assert.doesNotMatch(value.text ?? "", /all clear/i);
  }
});

console.log(`beo-allergy.check: ${checks} checks passed`);
