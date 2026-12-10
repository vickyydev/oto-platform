// SCRUM-1200 — a Custom Party's price bounds, no database needed: ฿2,000,000
// a unit (raised from ฿200,000 on 10 December 2026) and ฿20,000,000 for a
// party's lines, the same figures as the platform's (`@oto/shared`
// custom-party.ts). The party's bound keeps every price this app writes
// inside its 32-bit satang column. Every name here is invented test data.
//
// Run from apps/oto-app: npx tsx tests/custom-party-bounds.check.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  CUSTOM_PARTY_TOTAL_MAX_SATANG,
  CUSTOM_PARTY_UNIT_MAX_SATANG,
  customBuildProblem,
  customPartyBuildSchema,
  type CustomPartyBuildInput,
} from "../server/directory/customPartyLines";

const INT4_MAX = 2_147_483_647;

const build = (items: CustomPartyBuildInput["items"]): CustomPartyBuildInput => ({
  guestRate: "tourist",
  rateMode: "weekday",
  kids: {
    lineId: randomUUID(),
    ticketPackageId: randomUUID(),
    name: "ZZ TEST Kids",
    quantity: 10,
    unitSatang: 50_000,
    priceBasis: "catalogue",
    catalogueUnitSatang: 50_000,
  },
  adults: {
    lineId: randomUUID(),
    name: "ZZ TEST Adults",
    quantity: 10,
    unitSatang: 20_000,
    priceBasis: "catalogue",
    catalogueUnitSatang: 20_000,
    freePerKid: 1,
    included: 10,
  },
  items,
});

const item = (unitSatang: number, quantity = 1) => ({
  lineId: randomUUID(),
  category: "other" as const,
  sourceKind: "typed" as const,
  sourceRef: null,
  label: "ZZ TEST Whole park",
  quantity,
  unitSatang,
  priceBasis: "agreed" as const,
  catalogueUnitSatang: null,
});

// The figures.
assert.equal(CUSTOM_PARTY_UNIT_MAX_SATANG, 200_000_000, "฿2,000,000 a unit");
assert.equal(CUSTOM_PARTY_TOTAL_MAX_SATANG, 2_000_000_000, "฿20,000,000 a party");
assert.ok(CUSTOM_PARTY_TOTAL_MAX_SATANG <= INT4_MAX, "a party's bound fits the 32-bit satang columns");

// A unit at the new ceiling is taken, beside the kids' admission.
const atCeiling = customPartyBuildSchema.parse(build([item(CUSTOM_PARTY_UNIT_MAX_SATANG)]));
assert.equal(customBuildProblem(atCeiling), null, "฿2,000,000 a unit with the kids' admission is a sound build");

// One satang above it is refused by the schema.
assert.equal(customPartyBuildSchema.safeParse(build([item(CUSTOM_PARTY_UNIT_MAX_SATANG + 1)])).success, false, "above ฿2,000,000 a unit is refused");

// A party whose lines come to more than ฿20,000,000 is refused in words, before anything is written.
const tooMuch = customPartyBuildSchema.parse(build([item(CUSTOM_PARTY_UNIT_MAX_SATANG, 10)]));
const refused = customBuildProblem(tooMuch);
assert.ok(refused && !refused.ok);
assert.equal(refused.status, 422);
assert.equal(refused.message, "The party's lines come to more than ฿20,000,000. Check the prices.");

console.log("custom-party-bounds: all checks passed");
