// The party's kitchen and bar slips as the platform would print them at the slip time, drawn on
// this laptop and sent to no printer: the plan exactly as the POS read it (`GET /api/parties/:id`,
// saved by steps/08b-pos-plan.js), composed by the platform's own slip composer
// (`composePartySlips`, packages/shared) and drawn by the printers' own renderer
// (`renderPreviewPng`, packages/print) on an 80 mm ESC/POS profile. Every line of this party has
// no till code, so no station lookup is needed: food lines go to the kitchen slip and the bar's
// lines to the bar slip, as `composePartySlips` places a line with no code.
//
//   npx tsx slip-preview.mts <pos-party-read.json> <out prefix>
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = "C:/oto-lanes/beo-f-prints-1098-20261202";
const { composePartySlips } = await import(`file:///${ROOT}/packages/shared/src/index.ts`);
const { renderPreviewPng, escposProfile } = await import(`file:///${ROOT}/packages/print/src/index.ts`);

const [file, prefix] = process.argv.slice(2);
const read = JSON.parse(readFileSync(file!, "utf8"));
const plan = read.kitchenPlan;
const slips = composePartySlips({
  plan,
  partyName: "ZZ TEST Mila turns 6",
  location: "ZZ TEST Party Room A",
  prepStationOf: () => null,
  printedAt: plan.kitchen?.slipsTime ?? "11:00",
});
const device = escposProfile({ id: "preview", label: "80 mm preview", model: "preview" });
const out: Record<string, unknown> = {};
for (const station of ["kitchen", "bar"] as const) {
  const doc = slips[station];
  if (!doc) { out[station] = null; continue; }
  const png = renderPreviewPng({ kind: station === "kitchen" ? "kitchen_ticket" : "bar_ticket", data: doc }, { device });
  writeFileSync(`${prefix}-${station}.png`, png);
  out[station] = { lines: doc.lines.map((l: { qty?: number; name: string; note?: string }) => `${l.qty ?? ""} × ${l.name}${l.note ? ` · ${l.note}` : ""}`), readyBy: doc.readyBy ?? doc.readyByNote };
}
console.log(JSON.stringify(out, null, 1));
