// seed: none — no database, no server, no browser: the wristband window's words on their own.
//
// SCRUM-1221 — CHECK-INS' "SCAN WRISTBAND" SHOWS WHAT THE TILL SHOWS FOR THE BAND, READ ONLY.
//
// The platform answers a scanned band (`GET /otoapp/bands/scan`); this app's route
// (`GET /api/core/band-scan`) passes it on, and the window says it in the till's words
// (`WristbandLookup` and `ChildPickupLookup` in apps/pos): the band, the child's drop-off or
// nanny stay with its times, and the ticket. Pinned here: the answer's shape, the rows a
// drop-off child and a nanny child read, an adult's band, a band not found or matched twice,
// the route's guard, and that the window offers no action. Every name is invented.
//
// Usage, from apps/oto-app:  npx tsx tests/band-scan.check.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  BAND_SCAN_AMBIGUOUS,
  BAND_SCAN_NOT_FOUND,
  BandScanAnswerSchema,
  bandScanView,
  type BandScanAnswer,
  type BandScanView,
} from "../shared/bandScan";

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

const TZ = "Asia/Bangkok";
// 14:00 in Bangkok on 11 Dec 2026.
const NOW = Date.parse("2026-12-11T07:00:00Z");

const kid = (over: Partial<Extract<BandScanAnswer, { found: true }>> = {}): BandScanAnswer => ({
  found: true,
  kind: "kid",
  status: "active",
  name: "ZZ TEST Child",
  shortCode: "T1-7KMQ4X",
  discarded: false,
  timed: true,
  entryAt: "2026-12-11T06:00:00Z",
  validUntil: "2026-12-11T08:00:00Z",
  exitGraceUntil: "2026-12-11T08:10:00Z",
  stay: {
    service: "drop_off",
    status: "in_park",
    childAge: 6,
    nannyName: null,
    bookedMinutes: 120,
    scheduledFor: null,
    checkedInAt: "2026-12-11T06:00:00Z",
    checkedOutAt: null,
  },
  ticket: { receiptNumber: "T1-000123", saleStatus: "finalised", label: "2 Hours Play", stayHours: 2, stayDurationLabel: null },
  ...over,
});

const shown = (answer: BandScanAnswer) => {
  const view = bandScanView(answer, TZ, NOW);
  assert.ok(!("message" in view), "a found band is shown");
  return view as BandScanView;
};
const rows = (view: BandScanView, id: string) =>
  Object.fromEntries((view.sections.find((s) => s.id === id)?.rows ?? []).map((r) => [r.label, r.value]));

await check("the platform's answer parses as the app reads it, found and not found", () => {
  assert.equal(BandScanAnswerSchema.safeParse(kid()).success, true);
  assert.equal(BandScanAnswerSchema.safeParse({ found: false, ambiguous: false }).success, true);
  assert.equal(BandScanAnswerSchema.safeParse({ found: true, kind: "kid" }).success, false);
});

await check("a drop-off child in the park: the band, the stay's times as the till's pick-up window says them, the ticket", () => {
  const view = shown(kid());
  assert.equal(view.title, "ZZ TEST Child");
  assert.equal(view.subtitle, "Child wristband");
  assert.deepEqual(view.sections.map((s) => s.heading), ["Wristband", "Drop-off", "Ticket"]);
  assert.deepEqual(rows(view, "band"), { Wristband: "Child wristband", Code: "T1-7KMQ4X", Status: "Active", "Play started": "13:00", "Play time ends": "15:00" });
  assert.deepEqual(rows(view, "stay"), {
    Service: "Drop-off",
    Age: "6",
    Status: "In park",
    "Entry time": "13:00",
    "Booked time": "120 min",
    "Time in park": "60 min",
    "Remaining time": "60 min",
    "Pickup due": "15:00",
  });
  assert.deepEqual(rows(view, "ticket"), { Receipt: "T1-000123", Ticket: "2 Hours Play", Duration: "2 h" });
  assert.deepEqual(view.notes, ["Verify the collecting guardian through the usual pickup procedure at reception."]);
});

await check("a nanny child names the nanny, and says when none is assigned yet; overdue is said and marked", () => {
  const nanny = kid({ stay: { ...(kid() as Extract<BandScanAnswer, { found: true }>).stay!, service: "nanny", nannyName: "ZZ TEST Nanny", bookedMinutes: 30 } });
  const view = shown(nanny);
  assert.equal(view.sections[1]!.heading, "Nanny");
  assert.equal(rows(view, "stay").Nanny, "ZZ TEST Nanny");
  assert.equal(rows(view, "stay")["Remaining time"], "30 min overdue");
  assert.equal(view.sections[1]!.rows.find((r) => r.label === "Remaining time")!.warn, true);
  const unassigned = shown(kid({ stay: { ...(nanny as Extract<BandScanAnswer, { found: true }>).stay!, nannyName: null } }));
  assert.equal(rows(unassigned, "stay").Nanny, "Not assigned yet");
});

await check("a booked child not yet through the Entrance: no time is made up", () => {
  const view = shown(kid({
    entryAt: null,
    validUntil: null,
    exitGraceUntil: null,
    stay: { ...(kid() as Extract<BandScanAnswer, { found: true }>).stay!, status: "registered", checkedInAt: null },
  }));
  assert.equal(rows(view, "band")["Play started"], "Not yet: awaiting the Entrance gate");
  assert.equal(rows(view, "stay")["Entry time"], "Awaiting entrance scan");
  assert.equal(rows(view, "stay")["Remaining time"], "Starts at entry");
  assert.equal(rows(view, "stay")["Pickup due"], undefined);
});

await check("an adult's band and a child with no stay: no stay section, the child's is said", () => {
  const adult = shown(kid({ kind: "adult", name: null, stay: null }));
  assert.equal(adult.title, "Name not recorded");
  assert.deepEqual(adult.sections.map((s) => s.id), ["band", "ticket"]);
  assert.deepEqual(adult.notes, []);
  const playOnly = shown(kid({ stay: null }));
  assert.deepEqual(playOnly.notes, ["This child is not on drop-off or nanny care with this wristband."]);
});

await check("a discarded band and a refunded ticket are said and marked", () => {
  const view = shown(kid({ status: "revoked", discarded: true, ticket: { ...(kid() as Extract<BandScanAnswer, { found: true }>).ticket!, saleStatus: "refunded" } }));
  assert.equal(rows(view, "band").Status, "Discarded");
  assert.equal(rows(view, "ticket").Refund, "This admission was refunded");
});

await check("not found and matched twice say why and what to do", () => {
  assert.deepEqual(bandScanView({ found: false, ambiguous: false }, TZ, NOW), { message: BAND_SCAN_NOT_FOUND });
  assert.deepEqual(bandScanView({ found: false, ambiguous: true }, TZ, NOW), { message: BAND_SCAN_AMBIGUOUS });
});

await check("the route is guarded as the check-ins list, and the window offers no action", () => {
  const routes = readFileSync(new URL("../server/checkin-routes.ts", import.meta.url), "utf8");
  assert.match(routes, /router\.get\("\/api\/core\/band-scan", requireAuthOrKiosk, requireKioskPermissionIfKiosk\("core\.checkin\.read"\)/);
  assert.match(routes, /canAccessCheckinBranch\(req, branchId\)/);
  const dialog = readFileSync(new URL("../client/src/components/core/BandScanDialog.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(dialog, /method:\s*"(POST|PATCH|PUT|DELETE)"/);
  for (const action of ["Check out", "Refund", "Extend", "Release", "Discard", "Allow exit"]) assert.ok(!dialog.includes(`>${action}<`), action);
});

console.log(`band-scan.check: ${checks} checks passed`);
process.exit(checks === 8 ? 0 : 1);
