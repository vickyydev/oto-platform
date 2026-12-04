// seed: none: no database, no server, no browser. Not a Playwright file. Invented ZZ TEST data only.
//
// SCRUM-1096 (BEO redesign story D, D5; BUILD_PLAN.md 2.2, 4.8, D22, D36; PART_ROUTES.md 13.6):
// every reader beside the record reads the ONE list, and the boxes D36 removes have no reader left.
//
//   1. a full party, an empty party and a party stored the old way: the record's Programme part
//      (programmeRead.ts), the Staff BEO's Programme (server/pdf.ts) and the rows the Day-of view, the
//      read-only Party Details page and the calendar preview draw (beo-programme-list.tsx) are the same
//      rows, in the same order; the print has one row per moment;
//   2. a tick on a row: ticking sends each part not done yet, unticking each part done; "Party ends"
//      has no tick (the complete route toggles, so a joined row half done never unticks its done part);
//   3. the readers of the timeline of before are gone from the screens (`GET …/beo/timeline/built`,
//      `useBuiltTimeline`, `untimedBesideTimeline`); the Day-of view, the view-only page, the side
//      sheet's preview and the calendar preview read the programme;
//   4. D36: the Activities box and the POS Name are read only where an older value stays readable and
//      printed (the record's "From older boxes", the Day-of view's, the Staff BEO), in the side-sheet
//      editor until K4 retires it, and by AI Fill (story G); the calendar preview, the Day-of header,
//      the Day-of POS section and the Events card's package mark no longer read them.
//
// Run from apps/oto-app: TZ=UTC npx tsx tests/beo-programme-readers.check.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

// The print's module reads the app's settings when it loads; nothing here starts a server or a database.
process.env.APP_ENV ??= "dev";
process.env.STORAGE_ENV_PREFIX ??= "zz-test-1096";
process.env.OBJECT_STORAGE ??= "local";
process.env.DEPLOY_ENV ??= "local";
process.env.SESSION_SECRET ??= randomUUID() + randomUUID();
process.env.DATABASE_URL ??= "postgres://zz-test-1096@127.0.0.1:1/none";

const { buildBeoProgramme } = await import("../shared/beoProgramme");
const { beoPdfHtml, beoPdfProgrammeLinesOf } = await import("../server/pdf");
const { programmeReadOf } = await import("../client/src/components/beo/record/programmeRead");
const { programmeMomentOf, programmeAfterMomentOf, programmeUntimedLines, tickPathsOf, programmeRowDone } = await import("../client/src/components/beo/programmeLines");
type Source = import("../shared/beoProgramme").BeoProgrammeSource;

const APP = fileURLToPath(new URL("../", import.meta.url));
const read = (path: string) => readFileSync(APP + path, "utf8").replace(/\r\n/g, "\n");
/** The code of a source with its comments taken out, so words in a comment never pass a pin. */
const code = (text: string) => text.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1");

let checks = 0;
const failed: string[] = [];
const check = async (title: string, fn: () => Promise<void> | void) => {
  try {
    await fn();
    checks += 1;
    console.log(`  ok  ${title}`);
  } catch (error) {
    failed.push(title);
    console.log(`  FAIL  ${title}\n${error instanceof Error ? error.stack ?? error.message : String(error)}`);
  }
};

// ─── Three invented parties ──────────────────────────────────────────────────

let ids = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;
const stored = (sourceKey: string, ticked = false) => ({ id: nextId(), label: "stored", offsetFromStartMinutes: 0, isSystemGenerated: true, sourceKey, isCompleted: ticked, sortOrder: 0, assignedToType: "PARTY_HOST" });
const typed = (label: string, offset: number, ticked = false) => ({ id: nextId(), label, offsetFromStartMinutes: offset, isSystemGenerated: false, sourceKey: null, isCompleted: ticked, sortOrder: 0, assignedToType: "PARTY_HOST" });
const line = (itemName: string, over: Record<string, unknown> = {}) => ({ id: nextId(), itemName, quantity: 1, notes: "", ...over });
const kitchen = (menus: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  foodRequired: true, cakeMode: "NONE", cakeTime: null, cakeNotes: null, cakeQuantity: 1, serviceSchedule: [],
  menus: { kids: [], adults: [], adultsDiffer: false, kidsFoodTime: "", adultsFoodTime: "", ...menus },
  ...over,
});
const parties: Record<string, Source> = {
  full: {
    startTime: "14:00", endTime: "17:00",
    setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", simplifiedTasks: [] } },
    kitchenPlan: kitchen({ kids: [line("ZZ Margherita", { quantity: 2 })], kidsFoodTime: "14:30", adults: [line("ZZ Pad Thai", { quantity: 4 })], adultsDiffer: true, adultsMode: "own", adultsFoodTime: "15:30" }, { cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles" }),
    barPlan: { serviceTime: "14:30", items: [line("ZZ Lemonade", { quantity: 6 })] },
    activities: [
      { id: nextId(), customName: "ZZ TEST Magician", startTime: "15:00", people: ["ZZ Nok"], person: "ZZ Nok", notes: "photo after the show", outsideCompany: true },
      { id: nextId(), customName: "ZZ TEST Bubble Show", startTime: "15:45", people: [], person: null, outsideCompany: false },
    ],
    billedShows: [{ id: nextId(), name: "ZZ TEST Bubble Show", billable: true }],
    stepWords: [{ sourceKey: "guests_arrive", words: "photo zone, free play" }],
    rows: [stored("bar_service", true), typed("ZZ TEST speech", 80, true), typed("Birthday cake", 120)],
  },
  empty: { startTime: null, endTime: null, rows: [] },
  old: {
    startTime: "11:00", endTime: "14:00",
    kitchenPlan: kitchen({ kids: [line("ZZ Pizza"), line("ZZ Skewers", { serviceTime: "13:00", serviceGroup: "ZZ Dessert" })], kidsFoodTime: "11:30" }),
    barPlan: { serviceTime: "11:30", items: [line("ZZ Mors"), line("ZZ Coffee", { serviceTime: "13:30" })] },
    suppressedSources: ["bar_service::13:30"],
    rows: [stored("kids_food::13:00", true), typed("ZZ TEST pinata", 60)],
  },
};

// ─── 1. The same rows on every reader ────────────────────────────────────────

for (const [name, src] of Object.entries(parties)) {
  await check(`${name} party: the record, the Staff BEO and the screens beside the record show the same rows in the same order`, async () => {
    const programme = buildBeoProgramme(src);
    const timed = programme.rows.filter((r) => !!r.time);
    const record = programmeReadOf({ beo: {}, programme, till: null }).rows.filter((r) => !!r.time).map((r) => [r.time, r.name]);
    const print = beoPdfProgrammeLinesOf(programme).lines.map((l) => [l.time, l.moment]);
    const screens = timed.map((r) => [r.time, r.label]);
    assert.deepEqual(record, screens, "the record's Programme part");
    assert.deepEqual(print, screens, "the Staff BEO's Programme");
    if (name === "empty") assert.deepEqual(screens, []);
    // The Staff BEO prints one row per moment of the list.
    const html = await beoPdfHtml({ eventTitle: `ZZ TEST ${name}`, eventDate: "2099-12-12", startTime: src.startTime ?? "", endTime: src.endTime ?? "", status: "confirmed", programme });
    assert.equal((html.match(/data-programme-row/g) ?? []).length, timed.length, "one printed row per moment");
    // A typed row with no time is listed under the timeline, on the screens and the paper alike.
    assert.deepEqual(programmeUntimedLines(programme), beoPdfProgrammeLinesOf(programme).untimed.map((u) => u));
  });
}

await check("the screens' line of a row: its moment and what the BEO says, then the words put on it, the outside company and who runs it", () => {
  const programme = buildBeoProgramme(parties.full!);
  const row = (label: string) => programme.rows.find((r) => r.label === label)!;
  assert.equal(programmeMomentOf(row("Guests arrive")), "Guests arrive");
  assert.equal(programmeAfterMomentOf(row("Guests arrive")), "photo zone, free play");
  assert.equal(programmeMomentOf(row("Cake moment")), "Cake moment: Own cake: Candles");
  assert.equal(programmeAfterMomentOf(row("ZZ TEST Magician")), "photo after the show · Outside company · ZZ Nok");
  assert.equal(programmeMomentOf(row("Food and drinks: kids' menu, bar")), "Food and drinks: kids' menu, bar");
  assert.equal(programme.rows.filter((r) => r.label === "Party ends").length, 1, "the party's end, once");
});

await check("a party stored the old way: its tick under the key of before and its hidden row of before read as on the record", () => {
  const programme = buildBeoProgramme(parties.old!);
  const dessert = programme.rows.find((r) => r.time === "13:00")!;
  assert.equal(programmeRowDone(dessert), true, "the Day-of tick stored under kids_food::13:00");
  assert.equal(programme.rows.some((r) => r.time === "13:30"), false, "hidden under the key of before: still hidden");
  assert.ok(programme.rows.some((r) => r.label === "ZZ TEST pinata"), "the typed step of before");
});

await check("an older typed row in the list's own words for a row (\"Drinks\" at the bar's minute, \"Party ends\" at the end) is still shown on every reader, marked a likely repeat, its Day-of tick kept (BUILD_PLAN 1.2, D24 A)", () => {
  // Before the one list the Day-of view showed both rows, ticked as staff ticked them: the timeline of
  // before compared a typed row only with the BEO's own words ("Drinks Service") and had no "Party ends".
  const src: Source = {
    ...parties.full!,
    kitchenPlan: kitchen({ kids: [line("ZZ Margherita")], kidsFoodTime: "14:45" }),
    rows: [stored("bar_service"), typed("Drinks", 30, true), typed("Party ends", 180, true)],
  };
  const programme = buildBeoProgramme(src);
  const older = programme.rows.filter((r) => r.origin === "typed");
  assert.deepEqual(
    older.map((r) => [r.time, r.label, r.repeatOf?.label ?? null, programmeRowDone(r)]),
    [["14:30", "Drinks", "Drinks", true], ["17:00", "Party ends", "Party ends", true]],
    "both shown, marked, with the ticks staff made (nothing hidden without a person)",
  );
  const record = programmeReadOf({ beo: {}, programme, till: null }).rows.filter((r) => r.source === "Typed on the timeline");
  assert.deepEqual(record.map((r) => [r.time, r.name, r.mark]), [["14:30", "Drinks", "Looks like a repeat of \"Drinks\""], ["17:00", "Party ends", "Looks like a repeat of \"Party ends\""]], "the record marks them (Keep both · Remove this one)");
  const print = beoPdfProgrammeLinesOf(programme).lines.map((l) => [l.time, l.moment]);
  assert.ok(print.some(([t, m]) => t === "14:30" && m === "Drinks") && print.some(([t, m]) => t === "17:00" && m === "Party ends"), "still printed until a person removes one");
  // The BEO's own words of before at the same minute are said once, as before (SCRUM-1027).
  const once = buildBeoProgramme({ ...src, rows: [typed("Drinks Service", 30, true)] });
  assert.equal(once.rows.some((r) => r.origin === "typed"), false, "\"Drinks Service\" at the bar's minute: shown once, as before");
});

// ─── 2. The tick ─────────────────────────────────────────────────────────────

await check("a tick sends each part not done yet; an untick each part done; Party ends has none", () => {
  const E = "ev";
  const t = (key: string, rowId: string | null, isCompleted: boolean) => ({ key, rowId, isCompleted });
  assert.deepEqual(tickPathsOf(E, { ticks: [t("kids_food", null, false)] }), ["/api/events/ev/beo/timeline/steps/kids_food/complete"], "not stored yet: through its key");
  assert.deepEqual(tickPathsOf(E, { ticks: [t("cake", "r1", false)] }), ["/api/events/ev/beo/timeline/r1/complete"], "stored: through its row");
  assert.deepEqual(tickPathsOf(E, { ticks: [t("cake", "r1", true)] }), ["/api/events/ev/beo/timeline/r1/complete"], "done: unticked through its row");
  const half = { ticks: [t("kids_food", "r2", false), t("bar_service", "r3", true)] };
  assert.equal(programmeRowDone(half), false);
  assert.deepEqual(tickPathsOf(E, half), ["/api/events/ev/beo/timeline/r2/complete"], "a joined row half done: only the part not done (the route toggles)");
  const done = { ticks: [t("kids_food", "r2", true), t("bar_service", "r3", true)] };
  assert.deepEqual(tickPathsOf(E, done), ["/api/events/ev/beo/timeline/r2/complete", "/api/events/ev/beo/timeline/r3/complete"], "all done: each part unticked");
  assert.deepEqual(tickPathsOf(E, { ticks: [t("kids_food::grp:zz dessert", null, false)] }), ["/api/events/ev/beo/timeline/steps/kids_food%3A%3Agrp%3Azz%20dessert/complete"], "a key with :: and spaces, encoded");
  const end = buildBeoProgramme(parties.full!).rows.find((r) => r.key === "party_end")!;
  assert.deepEqual(tickPathsOf(E, end), [], "Party ends: no tick");
  assert.equal(programmeRowDone(end), false);
});

// ─── 3. No screen reads the timeline of before ───────────────────────────────

const clientFiles = (dir: string): string[] => readdirSync(APP + dir).flatMap((name) => {
  const path = `${dir}/${name}`;
  if (statSync(APP + path).isDirectory()) return clientFiles(path);
  return /\.(ts|tsx)$/.test(name) ? [path] : [];
});
const CLIENT = clientFiles("client/src");

await check("no screen reads the timeline of before; the Day-of view, Party Details, the side sheet's preview and the calendar preview read the programme", () => {
  const readers = CLIENT.filter((f) => /timeline\/built|useBuiltTimeline|BeoBuiltTimelineList|builtTimelineKey|untimedBesideTimeline|beo-built-timeline/.test(code(read(f))));
  assert.deepEqual(readers, [], "the client reads GET …/beo/timeline/built nowhere");
  const list = code(read("client/src/components/beo/beo-programme-list.tsx"));
  assert.match(list, /queryKey: programmeReadKey\(eventId\)/, "the record's own key, under the BEO's prefix");
  assert.match(code(read("client/src/components/beo/record/RecordContext.tsx")), /programmeReadKey = \(eventId: string\) => \["\/api\/events", eventId, "beo", "programme"\] as const/);
  assert.match(code(read("client/src/components/beo/beo-day-of-view.tsx")), /useProgrammeList\(eventId, \{ refetchInterval: 30000 \}\)/);
  assert.match(code(read("client/src/components/beo/beo-view-only.tsx")), /useProgrammeList\(eventId\)/);
  const editor = code(read("client/src/components/beo/beo-timeline-editor.tsx"));
  assert.match(editor, /<BeoProgrammeList programme=\{built\.programme\}/);
  assert.equal(editor.split("void invalidateProgrammeList(eventId);").length - 1, 4, "every write of the side sheet's timeline reads the preview again");
  assert.match(code(read("client/src/components/beo/beo-event-editor.tsx")), /queryClient\.invalidateQueries\(\{ queryKey: programmeReadKey\(eventId\) \}\);/);
  const events = code(read("client/src/pages/studio/events.tsx"));
  assert.match(events, /<BeoPreviewProgramme eventId=\{previewEvent\.id\} \/>/);
  assert.doesNotMatch(events, /previewEvent\.activities/, "the preview no longer shows the Activities text (D36 A, B42)");
});

// ─── 4. D36: who still reads the Activities box and the POS Name ─────────────

const SERVER = [...clientFiles("server"), ...clientFiles("shared")];
/** The Activities box (`core_events.activities`) read off an event; a list of activities (`src.activities`, `body.activities`, …) is not it. */
const ACTIVITIES_BOX = /\b(beoData|previewEvent|eventData|event|beo|data|saved|formEvent)\??\.activities\b|fill\.event\??\.activities|\bactivities: event\.activities/;
/** The POS Name box (`partyDetails.packageName`) or its AI Fill name. */
const POS_NAME = /partyDetails\??\.packageName|\bpd\??\.packageName|\bposName\b|\bpkg: packageName\b|setPackageName\(pd\.packageName/;

await check("D36: the Activities box stays readable and printable and AI Fill preserves the saved value", () => {
  const readers = [...CLIENT, ...SERVER].filter((f) => ACTIVITIES_BOX.test(code(read(f)))).sort();
  assert.deepEqual(readers, [
    "client/src/components/beo/beo-day-of-view.tsx", // "From older boxes" under the timeline, read-only (BUILD_PLAN 1.2)
    "client/src/components/beo/beo-event-editor.tsx", // the side-sheet editor, retired by K4 (R9)
    "client/src/components/beo/record/programmeRead.ts", // the record's "From older boxes" (BUILD_PLAN 1.2)
    "server/beo-routes.ts", // the Staff BEO's data: an older value still printed (D36 A)
    "client/src/lib/beo-ai-review.ts", // The record and the editor share the saved field used to protect a held value.
    "server/pdf.ts", // the Staff BEO: an older value still printed (D36 A)
  ].sort());
  const review = code(read("client/src/lib/beo-ai-review.ts"));
  assert.deepEqual(review.match(new RegExp(ACTIVITIES_BOX, "g")), ["saved?.activities"], "only the saved review baseline reads the older field");
  const dayOf = code(read("client/src/components/beo/beo-day-of-view.tsx"));
  assert.equal(dayOf.match(/beoData\.activities/g)?.length, 2, "read once, into the older box's words");
  assert.doesNotMatch(dayOf, /text-activities/, "no Activities line in the Day-of header");
});

await check("D36: the POS Name is read only where an older value stays readable and printed, in the side sheet until K4, and by AI Fill; the Day-of view and the Events card read the package", () => {
  const readers = [...CLIENT, ...SERVER].filter((f) => POS_NAME.test(code(read(f)))).sort();
  assert.deepEqual(readers, [
    "client/src/components/beo/beo-ai-review.tsx", // AI Fill's review (story G)
    "client/src/components/beo/beo-event-editor.tsx", // the side-sheet editor, retired by K4 (R9)
    "client/src/components/beo/beo-view-only.tsx", // the read-only Party Details page: an older value stays readable
    "client/src/components/beo/record/paneModel.ts", // the record's "From older boxes" (BUILD_PLAN 1.2)
    "client/src/lib/beo-ai-preview.ts", // AI Fill's preview (story G)
    "client/src/lib/beo-ai-review.ts", // AI Fill's review (story G)
    "client/src/lib/beo-fetch-from-chat.ts", // Fetch from chat (story G)
    "server/beo-routes.ts", // the Staff BEO's data: an older value still printed (D36 A)
    "server/lib/beoAiApprove.ts", // AI approval (story G)
    "server/lib/beoCatalogueFill.ts", // AI Fill (story G)
    "server/pdf.ts", // the Staff BEO: an older value still printed (D36 A)
    "shared/beoAiFill.ts", // AI Fill's shape (story G)
  ].sort());
  const dayOf = code(read("client/src/components/beo/beo-day-of-view.tsx"));
  assert.match(dayOf, /const posPackageName = packageSnapshotData\?\.packageName \|\| null;/, "the Day-of POS section names the package");
  const progress = code(read("server/routes.ts"));
  assert.match(progress, /package: packageSnapshotSet\.has\(event\.id\),/, "the Events card's package mark reads the package");
  assert.doesNotMatch(progress, /hasPartyDetails/);
});

console.log(`\nbeo-programme-readers.check: ${checks} checks passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);
