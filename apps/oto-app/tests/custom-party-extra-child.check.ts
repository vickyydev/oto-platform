// SCRUM-1200: a Custom Party's programme carries its extra children as a priced line of category
// "programme" (source kind "programme_extra_child", ref = the programme's till line id). The build's
// schema takes it as an item, and the build is refused when the line names no programme of the party.
// No database: run from apps/oto-app with `npx tsx tests/custom-party-extra-child.check.ts`.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { customBuildProblem, customPartyBuildSchema } from "../server/directory/customPartyLines";

const programmeLine = randomUUID();
const build = (item: Record<string, unknown>) =>
  customPartyBuildSchema.parse({
    guestRate: "thai",
    rateMode: "weekday",
    kids: { lineId: randomUUID(), ticketPackageId: randomUUID(), name: "Full Day Pass", quantity: 12, unitSatang: 50_000, priceBasis: "catalogue", catalogueUnitSatang: 50_000 },
    adults: { lineId: randomUUID(), name: "Adult entry", quantity: 2, unitSatang: 35_000, priceBasis: "catalogue", catalogueUnitSatang: 35_000, freePerKid: 1, included: 2 },
    programmes: [{ lineId: programmeLine, templateId: randomUUID(), name: "ZZ TEST Clown show", unitSatang: 400_000, priceBasis: "catalogue", catalogueUnitSatang: 400_000 }],
    items: [
      {
        lineId: randomUUID(),
        category: "programme",
        sourceKind: "programme_extra_child",
        sourceRef: programmeLine,
        label: "ZZ TEST Clown show: extra child",
        quantity: 2,
        unitSatang: 15_000,
        priceBasis: "catalogue",
        catalogueUnitSatang: 15_000,
        ...item,
      },
    ],
  });

assert.equal(customBuildProblem(build({})), null, "an extra-child line under a programme of the party is taken");
assert.equal(customBuildProblem(build({ sourceRef: randomUUID() }))?.error, "custom_line_invalid", "an extra-child line of no programme is refused");
assert.equal(customBuildProblem(build({ category: "other" }))?.error, "custom_line_invalid", "an extra-child line outside Programs is refused");
assert.equal(customBuildProblem(build({ sourceKind: "typed", sourceRef: null, category: "programme" }))?.error, "custom_line_invalid", "a typed line is not a programme");
assert.equal(
  customBuildProblem(build({ category: "other", sourceKind: "typed", sourceRef: null, label: "ZZ TEST Pinata" })),
  null,
  "a typed line of Other is taken as before",
);
console.log("custom-party-extra-child.check: ok");
