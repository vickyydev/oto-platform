// seed: none — no database and no server: every HTTP answer here is local and
// synthetic, made by the server's own builder of the one list
// (shared/beoProgramme.ts `buildBeoProgramme`). Not a Playwright file: it renders the
// BEO's real Day-of view and the calendar preview's programme under jsdom with React,
// react-query and Radix as the app builds them. Invented ZZ TEST data only.
//
// SCRUM-1096 (BEO redesign story D, D5; BUILD_PLAN.md 2.2, 4.8, D22, D24, D36;
// PART_ROUTES.md 13.6): the Day-of view and the calendar preview read the ONE list
// (`GET /api/events/:eventId/beo/programme`), never the timeline of before
// (`GET …/beo/timeline/built`):
//
//   1. a full party: the Day-of view shows the record's rows in the record's order, the
//      words put on a row, an activity's outside company and person, Party ends with no
//      tick, a tick made before this release still ticked, an older typed row's repeat;
//   2. an empty party: nothing to show, and the first step can still be added;
//   3. a party stored the old way (its stored tick under a key of before): its tick is
//      shown, as on the record;
//   4. a tick on a joined row (food and drinks at one minute) ticks only its part not done
//      yet; unticked, it sends only its done parts;
//   5. the Day-of view's own "Add" row stores a step ONCE when Enter is followed by a blur
//      (the box closing): the fault SCRUM-1092 repaired in the side-sheet editor;
//   6. a row the BEO makes hides through the hide route (its tick kept), a typed row is
//      removed through its row;
//   7. D36: the Activities box is no longer a line of the Day-of header (the older text is
//      shown read-only under the timeline, "From older boxes"), and the POS section names
//      the package, not the POS Name;
//   8. the calendar preview shows the programme's rows, the same as the record.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-day-of-programme-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";

const APP = fileURLToPath(new URL("../", import.meta.url));
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/studio/events", pretendToBeVisual: true });
/* eslint-disable @typescript-eslint/no-explicit-any -- the jsdom globals and the compiled bundle's exports are read untyped */
const g = globalThis as Record<string, any>;
const win = dom.window as unknown as Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLFormElement", "HTMLTextAreaElement", "Node", "Element", "Event", "CustomEvent", "UIEvent", "MouseEvent", "KeyboardEvent", "FocusEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "DocumentFragment", "NodeFilter", "HTMLAnchorElement", "SVGElement", "location", "history", "localStorage", "sessionStorage"]) {
  try { g[key] = win[key]; } catch { /* a read-only global */ }
}
for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) g[key] = win[key].bind(dom.window);
g.IS_REACT_ACT_ENVIRONMENT = true;
class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
g.ResizeObserver = win.ResizeObserver = ResizeObserverStub;
class PointerEventStub extends dom.window.MouseEvent {
  pointerId = 1;
  pointerType = "mouse";
  isPrimary = true;
}
g.PointerEvent = win.PointerEvent = PointerEventStub;
Object.assign(dom.window.HTMLElement.prototype, { scrollIntoView() {}, hasPointerCapture() { return false; }, setPointerCapture() {}, releasePointerCapture() {} });
win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
const doc = dom.window.document;

const built = buildSync({
  absWorkingDir: APP,
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  write: false,
  tsconfig: APP + "tests/tsconfig.jsx.json",
  define: { "import.meta.env": "{}", "import.meta.env.DEV": "false", "import.meta.env.MODE": '"test"' },
  logLevel: "silent",
  stdin: {
    resolveDir: APP,
    loader: "tsx",
    contents: `
      export * as React from 'react';
      export { act } from 'react';
      export { createRoot } from 'react-dom/client';
      export { QueryClientProvider } from '@tanstack/react-query';
      export { queryClient } from './client/src/lib/queryClient';
      export { AuthContext } from './client/src/hooks/use-auth';
      export { BeoDayOfView } from './client/src/components/beo/beo-day-of-view';
      export { BeoPreviewProgramme } from './client/src/components/beo/beo-programme-list';
      export { buildBeoProgramme } from './shared/beoProgramme';
      export { programmeReadOf } from './client/src/components/beo/record/programmeRead';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-day-of-programme-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-day-of-programme-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0].text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoDayOfView, BeoPreviewProgramme, buildBeoProgramme, programmeReadOf } = compiled.exports;

// ─── Three invented parties, as the server stores them ───────────────────────

type Row = { id: string; label: string; offsetFromStartMinutes: number; isSystemGenerated: boolean; sourceKey: string | null; isCompleted: boolean; sortOrder: number; assignedToType: string };
let ids = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++ids).padStart(12, "0")}`;
const stored = (sourceKey: string, ticked = false): Row => ({ id: nextId(), label: "stored", offsetFromStartMinutes: 0, isSystemGenerated: true, sourceKey, isCompleted: ticked, sortOrder: 0, assignedToType: "PARTY_HOST" });
const typed = (label: string, offset: number, ticked = false): Row => ({ id: nextId(), label, offsetFromStartMinutes: offset, isSystemGenerated: false, sourceKey: null, isCompleted: ticked, sortOrder: 0, assignedToType: "PARTY_HOST" });
const line = (itemName: string, over: Record<string, unknown> = {}) => ({ id: nextId(), itemName, quantity: 1, notes: "", ...over });
const kitchen = (menus: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
  foodRequired: true, cakeMode: "NONE", cakeTime: null, cakeNotes: null, cakeQuantity: 1, serviceSchedule: [],
  menus: { kids: [], adults: [], adultsDiffer: false, kidsFoodTime: "", adultsFoodTime: "", ...menus },
  ...over,
});

const FULL = "11111111-1111-4111-8111-000000000501";
const EMPTY = "11111111-1111-4111-8111-000000000502";
const OLD = "11111111-1111-4111-8111-000000000503";
const barRow = stored("bar_service", true); // ticked on the Day-of view before this release
const speech = typed("ZZ TEST speech", 80, true); // a typed step, ticked before this release
const repeat = typed("Birthday cake", 120); // an older typed row that repeats the cake moment
const magician = nextId();
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the builder's source, as the server reads it
const sources: Record<string, any> = {
  [FULL]: {
    startTime: "14:00", endTime: "17:00",
    setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", simplifiedTasks: [] } },
    kitchenPlan: kitchen({ kids: [line("ZZ Margherita", { quantity: 2 })], kidsFoodTime: "14:30", adults: [line("ZZ Pad Thai", { quantity: 4 })], adultsDiffer: true, adultsMode: "own", adultsFoodTime: "15:30" }, { cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles" }),
    barPlan: { serviceTime: "14:30", items: [line("ZZ Lemonade", { quantity: 6 })] },
    activities: [{ id: magician, customName: "ZZ TEST Magician", startTime: "15:00", people: ["ZZ Nok"], person: "ZZ Nok", notes: "photo after the show", outsideCompany: true }],
    stepWords: [{ sourceKey: "guests_arrive", words: "photo zone, free play" }],
    rows: [barRow, speech, repeat],
  },
  [EMPTY]: { startTime: null, endTime: null, rows: [] },
  [OLD]: {
    startTime: "11:00", endTime: "14:00",
    kitchenPlan: kitchen({ kids: [line("ZZ Pizza"), line("ZZ Skewers", { serviceTime: "13:00", serviceGroup: "ZZ Dessert" })], kidsFoodTime: "11:30" }),
    rows: [stored("kids_food::13:00", true), typed("ZZ TEST pinata", 60)],
  },
};
const programmeOf = (event: string) => buildBeoProgramme(sources[event]);
const beoOf = (event: string) => ({
  id: event, title: `ZZ TEST ${event.slice(-3)}`, eventDate: "2099-12-12", startTime: sources[event].startTime ?? "", endTime: sources[event].endTime ?? "",
  numChildren: 10, numAdults: 6, branchId: "33333333-3333-4333-8333-333333333333", eventType: "birthday",
  activities: event === FULL ? "ZZ TEST games and face painting" : null,
  kitchenPlan: null, setupPlan: null, barPlan: null, partyHost: null, timeline: [], beoTasks: [],
  partyDetails: event === FULL ? { packageName: "ZZ TEST POS name", items: [] } : null,
  packageSnapshot: event === FULL ? { packageName: "ZZ TEST Birthday package" } : null,
});

// ─── The server, as the view sees it ─────────────────────────────────────────

type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const rowsOf = (event: string): Row[] => sources[event].rows;
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the view asks only its own server");
  const method = init?.method ?? "GET";
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  asked.push({ method, path: url.pathname, body });
  const m = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(url.pathname);
  if (url.pathname === "/api/user") return json(USER);
  if (!m) return json([]);
  const [, event, rest = ""] = m;
  if (!sources[event!]) return json({ error: "Event not found" }, 404);
  if (rest === "" && method === "GET") return json(beoOf(event!));
  if (rest === "/programme" && method === "GET") return json({ version: "v1", partVersions: { programme: "v1" }, programme: programmeOf(event!) });
  if (rest === "/timeline/built") return json({ error: "gone" }, 410);
  const madeTick = /^\/timeline\/steps\/([^/]+)\/complete$/.exec(rest);
  if (madeTick && method === "POST") {
    const key = decodeURIComponent(madeTick[1]!);
    const row = stored(key, true);
    rowsOf(event!).push(row);
    return json({ id: row.id, sourceKey: key, isCompleted: true });
  }
  const rowTick = /^\/timeline\/([^/]+)\/complete$/.exec(rest);
  if (rowTick && method === "POST") {
    const row = rowsOf(event!).find((r) => r.id === rowTick[1])!;
    row.isCompleted = !row.isCompleted;
    return json({ id: row.id, isCompleted: row.isCompleted });
  }
  if (rest === "/timeline" && method === "POST") {
    const row = typed(String(body?.label), Number(body?.offsetFromStartMinutes));
    rowsOf(event!).push(row);
    return json(row, 201);
  }
  if (rest === "/timeline/hidden" && method === "POST") {
    sources[event!].suppressedSources = [...(sources[event!].suppressedSources ?? []), body?.key];
    return json({ key: body?.key, hidden: true, programme: programmeOf(event!) });
  }
  const remove = /^\/timeline\/([^/]+)$/.exec(rest);
  if (remove && method === "DELETE") {
    sources[event!].rows = rowsOf(event!).filter((r) => r.id !== remove[1]);
    return new Response(null, { status: 204 });
  }
  if (rest === "/till-billing") return json({ status: "not_reachable", message: "The POS did not answer." });
  if (rest === "/billing") return json(null);
  return json([]);
};
const USER = { id: "44444444-4444-4444-8444-444444444444", role: "manager", fullName: "ZZ TEST manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [] };
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 6) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const all = (id: string) => [...doc.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const required = (id: string) => { const el = byTestId(id); assert.ok(el, `the screen shows ${id}`); return el; };
const click = async (el: HTMLElement) => { await act(async () => { el.click(); }); await settle(10); };
const posts = () => asked.filter((a) => a.method !== "GET").map((a) => `${a.method} ${a.path}`);
/** The Day-of view's timeline rows, as shown: their time and their moment. */
const dayOfRows = () => all("day-of-programme-row").map((el) => [el.dataset.time ?? "", el.querySelector("[data-moment]")?.textContent ?? ""]);
/** The same rows by their time and their own words (the record names a row by these). */
const dayOfLabels = () => all("day-of-programme-row").map((el) => [el.dataset.time ?? "", el.dataset.label ?? ""]);
const rowByKey = (key: string) => doc.querySelector(`[data-testid="day-of-programme-row"][data-key="${key}"]`) as HTMLElement | null;
/** The joined row of the drinks and the kids' menu at 14:30 (keyed by its first part's key). */
const joined = () => all("day-of-programme-row").find((el) => el.dataset.label === "Food and drinks: kids' menu, bar") ?? null;
const ticked = (row: HTMLElement) => !!row.querySelector("[data-testid^='button-complete'] .text-green-500");
/** The record's Programme part's rows (programmeRead.ts), from the same list. */
const recordRows = (event: string) => programmeReadOf({ beo: {}, programme: programmeOf(event), till: null }).rows.filter((r: { time: string | null }) => !!r.time).map((r: { time: string; name: string }) => [r.time, r.name]);
const momentsOf = (event: string) => programmeOf(event).rows.map((r: { time: string; label: string; detail: string | null }) => [r.time, `${r.label}${r.detail ? `: ${r.detail}` : ""}`]);

const host = doc.createElement("div");
doc.body.appendChild(host);
const root = createRoot(host);
const render = async (element: unknown) => {
  await act(async () => {
    root.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, element)));
  });
  await settle(14);
};
const dayOf = async (event: string) => {
  queryClient.clear();
  asked.length = 0;
  await render(React.createElement(BeoDayOfView, { key: event, eventId: event, onClose: () => undefined }));
};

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

// ─── 1. A full party ─────────────────────────────────────────────────────────

await dayOf(FULL);

await check("a full party: the Day-of view reads the one list, not the timeline of before", () => {
  assert.ok(asked.some((a) => a.method === "GET" && a.path === `/api/events/${FULL}/beo/programme`), "it asks for the programme");
  assert.equal(asked.some((a) => a.path.endsWith("/timeline/built")), false, "it no longer reads the built timeline");
});

await check("a full party: the same rows as the record, in the same order, Party ends last", () => {
  assert.deepEqual(dayOfRows(), momentsOf(FULL));
  assert.deepEqual(dayOfLabels(), recordRows(FULL), "the record's Programme part shows these rows");
  assert.deepEqual(dayOfRows().map(([, m]) => m), ["Setup ready", "Guests arrive", "Food and drinks: kids' menu, bar", "ZZ TEST Magician", "ZZ TEST speech", "Adults' menu served", "Cake moment: Own cake: Candles", "Birthday cake", "Party ends"]);
});

await check("the words put on a row, the outside company and its person show on the row", () => {
  assert.match(rowByKey("guests_arrive")!.textContent ?? "", /photo zone, free play/);
  const act = rowByKey(`entertainment::${magician}`)!.textContent ?? "";
  assert.match(act, /photo after the show · Outside company · ZZ Nok/);
});

await check("Party ends has no tick; a tick made before this release is still ticked; an older repeat is marked", () => {
  assert.equal(rowByKey("party_end")!.querySelector("[data-testid^='button-complete']"), null, "no tick on Party ends");
  assert.equal(ticked(rowByKey(`row:${speech.id}`)!), true, "the typed step's tick of before");
  assert.equal(ticked(joined()!), false, "half done: the joined row reads not done");
  assert.match(rowByKey(`row:${repeat.id}`)!.textContent ?? "", /Looks like a repeat of "Cake moment"/);
});

await check("a tick on a joined row ticks only its part not done yet; unticked, it sends only its done parts", async () => {
  asked.length = 0;
  const button = () => joined()!.querySelector("[data-testid^='button-complete']") as HTMLElement;
  await click(button());
  assert.deepEqual(posts(), [`POST /api/events/${FULL}/beo/timeline/steps/kids_food/complete`], "the drinks, done already, are not sent (the row route toggles)");
  assert.equal(ticked(joined()!), true, "read again: both parts done");
  assert.equal(barRow.isCompleted, true, "the drinks' tick of before is kept");
  asked.length = 0;
  await click(button());
  const kidsRow = rowsOf(FULL).find((r) => r.sourceKey === "kids_food")!;
  assert.deepEqual(posts().sort(), [`POST /api/events/${FULL}/beo/timeline/${barRow.id}/complete`, `POST /api/events/${FULL}/beo/timeline/${kidsRow.id}/complete`].sort());
  assert.equal(ticked(joined()!), false);
  assert.deepEqual([barRow.isCompleted, kidsRow.isCompleted], [false, false]);
});

await check("the Day-of view's own Add row stores a step once when Enter is followed by a blur", async () => {
  asked.length = 0;
  await click(required("button-add-timeline-step"));
  const rows = all("day-of-programme-local");
  assert.equal(rows.length, 1, "one new row to type in");
  // As before Party ends was a row of the list: 15 minutes after the last moment, never after the party's end.
  assert.equal(required("input-timeline-time-new-0").textContent, "16:15", "the new step's time follows the last moment before the end");
  await click(rows[0]!.querySelector("[data-testid^='input-timeline-label']") as HTMLElement);
  const input = rows[0]!.querySelector("input:not([type='time'])") as HTMLInputElement;
  assert.ok(input, "the new row's words are typed in a box");
  const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setValue.call(input, "ZZ TEST group photo");
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  // Enter saves the row and closes the box; the blur that follows as the box closes must not save it again.
  await act(async () => {
    input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    input.dispatchEvent(new dom.window.FocusEvent("focusout", { bubbles: true }));
    input.dispatchEvent(new dom.window.FocusEvent("blur"));
  });
  await settle(10);
  assert.deepEqual(posts(), [`POST /api/events/${FULL}/beo/timeline`], "one step posted");
  assert.equal(rowsOf(FULL).filter((r) => r.label === "ZZ TEST group photo").length, 1, "stored once");
  assert.equal(all("day-of-programme-local").length, 0, "the typed row left the screen's own list");
  assert.equal(all("day-of-programme-row").filter((el) => el.textContent?.includes("ZZ TEST group photo")).length, 1, "shown once, read from the list");
});

await check("a row the BEO makes hides through the hide route (its tick kept); a typed row is removed through its row", async () => {
  asked.length = 0;
  await click(rowByKey("cake")!.querySelector("[data-testid^='button-hide-timeline']") as HTMLElement);
  assert.deepEqual(asked.filter((a) => a.method !== "GET").map((a) => [a.method, a.path, a.body]), [["POST", `/api/events/${FULL}/beo/timeline/hidden`, { key: "cake" }]]);
  assert.equal(rowByKey("cake"), null, "hidden from the timeline");
  assert.equal(rowByKey("guests_arrive")!.querySelector("[data-testid^='button-hide-timeline']"), null, "the start is changed in Event, not hidden here");
  asked.length = 0;
  await click(rowByKey(`row:${repeat.id}`)!.querySelector("[data-testid^='button-delete-timeline']") as HTMLElement);
  assert.deepEqual(posts(), [`DELETE /api/events/${FULL}/beo/timeline/${repeat.id}`]);
});

await check("D36: the Activities box is no header line; its older text shows read-only under the timeline; the POS section names the package", async () => {
  assert.equal(byTestId("text-activities"), null, "no Activities line in the header");
  const older = required("day-of-older-activities");
  assert.match(older.textContent ?? "", /From older boxes/);
  assert.match(older.textContent ?? "", /ZZ TEST games and face painting/);
  assert.match(older.textContent ?? "", /Still printed/);
  assert.equal(older.querySelector("input, textarea, button"), null, "read-only");
  await click(required("button-toggle-pos"));
  assert.equal(required("badge-pos-package").textContent, "ZZ TEST Birthday package", "the package, not the POS Name");
  assert.equal((doc.body.textContent ?? "").includes("ZZ TEST POS name"), false, "the POS Name is read nowhere on the Day-of view");
});

// ─── 2. An empty party ───────────────────────────────────────────────────────

await dayOf(EMPTY);

await check("an empty party: nothing in the list, as on the record; the first step can still be added", () => {
  assert.deepEqual(dayOfRows(), []);
  assert.deepEqual(recordRows(EMPTY), []);
  assert.ok(byTestId("button-add-first-timeline-item"));
  assert.equal(byTestId("day-of-older-activities"), null, "no older box to show");
});

// ─── 3. A party stored the old way ───────────────────────────────────────────

await dayOf(OLD);

await check("a party stored the old way: the same rows as the record, its tick under the key of before still ticked", () => {
  assert.deepEqual(dayOfRows(), momentsOf(OLD));
  assert.deepEqual(dayOfLabels(), recordRows(OLD));
  assert.equal(ticked(rowByKey("kids_food::grp:zz dessert")!), true, "the Day-of tick stored under kids_food::13:00");
  assert.ok(rowByKey(`row:${rowsOf(OLD)[1]!.id}`), "the typed step of before is shown");
});

// ─── 4. The calendar preview ─────────────────────────────────────────────────

const preview = async (event: string) => {
  queryClient.clear();
  asked.length = 0;
  await render(React.createElement(BeoPreviewProgramme, { key: `p-${event}`, eventId: event }));
};

await preview(OLD);
await check("the calendar preview shows the programme's rows, the same as the record", () => {
  const rows = all("preview-programme-row").map((el) => [el.dataset.time ?? "", el.querySelector("[data-moment]")?.textContent ?? ""]);
  assert.deepEqual(rows, momentsOf(OLD));
  assert.equal(asked.some((a) => a.path.endsWith("/timeline/built")), false);
});

await preview(EMPTY);
await check("the calendar preview of an empty party shows no programme", () => {
  assert.equal(byTestId("preview-programme"), null);
});

await act(async () => { root.unmount(); });
console.log(`\nbeo-day-of-programme-ui.check: ${checks} checks passed${failed.length ? `, ${failed.length} failed` : ""}`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join("\n"));
  process.exit(1);
}
process.exit(0);
