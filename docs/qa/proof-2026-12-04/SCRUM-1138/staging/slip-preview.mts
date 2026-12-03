// The party's kitchen and bar slips as the platform would print them at the slip time, drawn on
// this laptop and sent to no printer (as the proofs of SCRUM-1095, SCRUM-1098 and SCRUM-1097 drew them): the
// plan exactly as the POS read it (`GET /api/parties/:id`, saved by the driver's tillParty), composed
// by the platform's own slip composer (`composePartySlips`, packages/shared, composer 7 with the
// adults' food) and drawn by the printers' own renderer (`renderPreviewPng`, packages/print) on an
// 80 mm ESC/POS profile. A till code's station is the one the park's till menu names for it (the
// effective prep station, the rule the platform's slips take); a code it does not name prints in the
// kitchen by name, as on the platform.
//
//   npx tsx slip-preview.mts <pos-party-read.json> <out prefix> <stations.json> <party name> <room>
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = "C:/oto-lanes/beo-papers-fixes-1138-20261203";
const { composePartySlips, PARTY_SLIP_COMPOSER } = await import(`file:///${ROOT}/packages/shared/src/index.ts`);
const { renderPreviewPng, escposProfile } = await import(`file:///${ROOT}/packages/print/src/index.ts`);

const [file, prefix, stationsFile, partyName, location] = process.argv.slice(2);
const read = JSON.parse(readFileSync(file!, "utf8"));
const plan = read.kitchenPlan;
const stations: Record<string, "kitchen" | "bar" | "none" | null> = JSON.parse(readFileSync(stationsFile!, "utf8"));
const slips = composePartySlips({
  plan,
  partyName: partyName!,
  location: location || null,
  prepStationOf: (code: string) => stations[code] ?? null,
  printedAt: plan.kitchen?.slipsTime ?? "11:00",
});
const device = escposProfile({ id: "preview", label: "80 mm preview", model: "preview" });
const out: Record<string, unknown> = { composer: PARTY_SLIP_COMPOSER ?? null, adultsMode: plan.adultsMode ?? null };
for (const station of ["kitchen", "bar"] as const) {
  const doc = slips[station];
  if (!doc) { out[station] = null; continue; }
  const png = renderPreviewPng({ kind: station === "kitchen" ? "kitchen_ticket" : "bar_ticket", data: doc }, { device });
  writeFileSync(`${prefix}-${station}.png`, png);
  out[station] = {
    details: doc.details,
    readyBy: doc.readyBy ?? doc.readyByNote ?? null,
    lines: doc.lines.map((l: { qty?: number | null; name: string; note?: string; time?: string }) => `${l.qty ?? ""} × ${l.name}${l.note ? ` · ${l.note}` : ""}${l.time ? ` @ ${l.time}` : ""}`),
  };
}
console.log(JSON.stringify(out));
