// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record (and Studio > Events for the
// switch) under jsdom with React, react-query and Radix as the app builds them; the one list
// is built by the server's own builder (shared/beoProgramme.ts).
//
// SCRUM-1096 (BEO redesign story D, D4: the Programme part and its window; BUILD_PLAN.md 4.5,
// 4.4, D22 to D26, D28, R1; PART_ROUTES.md 13.6 and 16.14; boards/C-Programme):
//
//   1. the switch off: the Events page opens today's side sheet as before; the one list is never
//      read and nothing is saved through the Programme's route;
//   2. the part shows one row per moment from the one list (GET …/beo/programme, never the built
//      timeline): food and drinks at one minute one row, Party ends, words on a row; its Edit opens
//      the Programme window (never the side sheet), read afresh, seeded from that read: the start
//      fixed, the joined row one row, the count, the board's words; opening writes nothing;
//   3. add a moment: Enter in the box and then a click on Add make ONE row (one id made on the
//      device); a Save that did not reach the app and is pressed again sends the SAME id; the
//      window closes, "Saved. …", the part reads the list again;
//   4. the same moment: "Birthday cake" at 16:00 offers "Add these words to “Cake moment”" (no new
//      row, the words on the cake's row) or "Keep as its own activity"; the server's own refusal at
//      Save is answered the same way, and the Save sent again;
//   5. change, hide, show, words: words on Guests arrive, Drinks hidden after its question, the
//      cake re-timed (a new time of its field, with the Food & Drinks version), Magician's people,
//      its outside company and its note; one Save, only what changed;
//   6. a show on the POS bill cannot be renamed or removed (its charge is the POS's, D26 B); an
//      older typed row that repeats a moment is marked, and "Remove this one" removes it at Save;
//   7. a refusal keeps the typing: "Changed by … at …" with Load the newest, which reads the newest
//      list and keeps the person's own change on top; the next Save sends the newest version;
//   8. the device draft: typed, the page reloaded: the window comes back offering the draft, the
//      new row under the id it had;
//   9. the server's "Already in the plan" at Save: the new row dropped, its words shown, the rest
//      of the typing kept;
//  10. SCRUM-1127: the window in SCRUM-1116's light colours: each row's marks as chips inside their
//      line (an outside company neutral, a show on the POS bill green, a likely repeat amber, an
//      activity's "Not set" amber), rows the BEO makes untinted, the party's end plain, the count
//      in strong ink; the same-moment offer and a likely repeat as amber note boxes with their
//      answers; "Changed by … at …" an amber banner, a refusal a red one, what Load the newest
//      kept neutral.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-programme-window-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildBeoProgramme, type BeoProgrammeSource } from "../shared/beoProgramme";
import { beoAllergyOf } from "../shared/beoAllergy";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { quoteAnswer } from "./fixtures/till-billing";

const APP = fileURLToPath(new URL("../", import.meta.url));
const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "http://localhost/studio/events/kanban", pretendToBeVisual: true });
/* eslint-disable @typescript-eslint/no-explicit-any -- the jsdom globals and the compiled bundle's exports are read untyped */
const g = globalThis as Record<string, any>;
const win = dom.window as unknown as Record<string, any>;
/* eslint-enable @typescript-eslint/no-explicit-any */
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLFormElement", "HTMLTextAreaElement", "HTMLSelectElement", "Node", "Element", "Event", "CustomEvent", "UIEvent", "MouseEvent", "KeyboardEvent", "FocusEvent", "PopStateEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "DocumentFragment", "NodeFilter", "HTMLAnchorElement", "SVGElement", "location", "history", "localStorage", "sessionStorage"]) {
  try { g[key] = win[key]; } catch { /* a read-only global */ }
}
for (const key of ["addEventListener", "removeEventListener", "dispatchEvent"]) g[key] = win[key].bind(dom.window);
g.IS_REACT_ACT_ENVIRONMENT = true;
class ResizeObserverStub { observe() {} unobserve() {} disconnect() {} }
g.ResizeObserver = win.ResizeObserver = ResizeObserverStub;
class IntersectionObserverStub { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } }
g.IntersectionObserver = win.IntersectionObserver = IntersectionObserverStub;
class PointerEventStub extends dom.window.MouseEvent {
  pointerId = 1;
  pointerType = "mouse";
  isPrimary = true;
}
g.PointerEvent = win.PointerEvent = PointerEventStub;
Object.assign(dom.window.HTMLElement.prototype, { scrollIntoView() {}, hasPointerCapture() { return false; }, setPointerCapture() {}, releasePointerCapture() {} });
win.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
win.confirm = () => true;
g.confirm = win.confirm;
win.open = () => null;
const doc = dom.window.document;

const built = buildSync({
  absWorkingDir: APP,
  bundle: true,
  platform: "node",
  format: "cjs",
  packages: "external",
  write: false,
  tsconfig: APP + "tests/tsconfig.jsx.json",
  define: { "import.meta.env": '{"DEV":false,"PROD":true,"MODE":"production"}' },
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
      export { BranchProvider } from './client/src/hooks/use-branch-context';
      export { TooltipProvider } from './client/src/components/ui/tooltip';
      export { Toaster } from './client/src/components/ui/toaster';
      export { default as StudioEventsPage } from './client/src/pages/studio/events';
      export { BeoRecord } from './client/src/components/beo/record/BeoRecord';
      export { useBeoRecordRoute } from './client/src/components/beo/record/useRecordRoute';
      export { windowDraftKey } from './client/src/components/beo/record/useWindowDraft';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-programme-window-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-programme-window-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BranchProvider, TooltipProvider, Toaster, StudioEventsPage, BeoRecord, useBeoRecordRoute, windowDraftKey } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-000000001096";
const MILA = "11111111-1111-4111-8111-000000001096";
const MAGIC = "a1a1a1a1-0000-4000-8000-000000001096";
const BUBBLE = "b2b2b2b2-0000-4000-8000-000000001096";
const TYPED = "d4d4d4d4-0000-4000-8000-000000001096";
const HOST_A = "62626262-6262-4626-8626-000000001096";
const HOST_B = "63636363-6363-4636-8636-000000001096";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const USER = { id: "44444444-4444-4444-8444-000000001096", email: "zz-test-1096@example.com", fullName: "ZZ TEST One Zero Nine Six", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const NEW_PROGRAMME = "e".repeat(64);
const EVENT = {
  id: MILA, tenantId: "t", branchId: PARK, eventType: "birthday", title: "ZZ TEST Mila turns 6", eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila",
  bookingName: "ZZ TEST Family", parentName: null, numChildren: 12, numAdults: 10, programName: "", cakeNotes: "",
  totalValue: null, prepaymentAmount: 0, prepaymentDate: null, prepaymentMethod: null, status: "upcoming", isArchived: false,
  createdAt: "2099-11-22T03:00:00.000Z", updatedAt: "2099-12-01T08:42:00.000Z",
};

/** The party as the server stores it: changed by the Saves this check makes. */
let src: BeoProgrammeSource;
let versions = { ...V };
const freshSource = (): BeoProgrammeSource => ({
  startTime: "14:00",
  endTime: "17:00",
  suppressedSources: [],
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30" } },
  kitchenPlan: {
    foodRequired: true, cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles",
    menus: { adultsMode: "own", adultsDiffer: true, kidsFoodTime: "14:45", adultsFoodTime: "15:30", kids: [{ id: "k1", itemName: "Margherita", quantity: 2 }], adults: [{ id: "a1", itemName: "Pad Thai", quantity: 4 }] },
  },
  barPlan: { serviceTime: "14:45", items: [{ id: "d1", itemName: "Lemonade", quantity: 6 }] },
  activities: [
    { id: MAGIC, customName: "Magician", startTime: "15:00", notes: null, outsideCompany: false, people: [], peopleEntries: [] },
    {
      id: BUBBLE, customName: "ZZ TEST Bubble Show", startTime: "15:45", notes: "Near the stage", outsideCompany: false,
      person: "ZZ Host B", people: ["ZZ Host B"], peopleEntries: [{ type: "employee", id: HOST_B, targetId: "t-b", label: "ZZ Host B", count: null }],
    },
  ],
  rows: [],
  stepWords: [{ sourceKey: "guests_arrive", words: "photo zone, free play" }],
  billedShows: [{ id: "sel-1", name: "ZZ TEST Bubble Show", billable: true }],
});
const programmeAnswer = () => ({ version: versions.programme, partVersions: { ...versions }, programme: buildBeoProgramme(src) });
const beoOf = () => ({
  ...EVENT,
  kidTurningAge: 6, locationId: null, locationText: "ZZ TEST Party Room 2", location: null, branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
  inboxConversationId: null, beoStepsDoneAt: "2099-11-30T00:00:00.000Z", decoration: "",
  partyHost: { assignmentMode: "INDIVIDUAL", assignedEmployeeId: HOST_A, assignedEmployeeName: "ZZ Host A", updatedAt: "2099-11-30T00:00:00.000Z" },
  kitchenPlan: src.kitchenPlan, setupPlan: src.setupPlan, barPlan: src.barPlan,
  billing: null, timeline: [], lineItems: [], entertainmentSelections: [{ id: "sel-1", name: "ZZ TEST Bubble Show", price: 150_000, billable: true }], beoTasks: [],
  partyDetails: null, packageSnapshot: null, suppressedTimelineSources: src.suppressedSources,
  partVersions: { ...versions },
  allergy: beoAllergyOf({ allergiesNotes: "One child allergic to peanuts" }),
});

/** The Save as the server applies it (only what this check sends), the Programme's version moved. */
function applySave(body: Record<string, unknown>) {
  const acts = [...(src.activities ?? [])];
  for (const a of (body.activities as Array<Record<string, unknown>> | undefined) ?? []) {
    const at = acts.findIndex((x) => x.id === a.id);
    const was = at >= 0 ? acts[at]! : { id: String(a.id), customName: "", startTime: null, notes: null, outsideCompany: false, people: [], peopleEntries: [] };
    const next = { ...was, ...(a.name !== undefined ? { customName: String(a.name) } : {}), ...(a.time !== undefined ? { startTime: (a.time as string) || null } : {}), ...(a.note !== undefined ? { notes: a.note as string | null } : {}), ...(a.outsideCompany !== undefined ? { outsideCompany: !!a.outsideCompany } : {}) };
    if (at >= 0) acts[at] = next;
    else acts.push(next);
  }
  const removing = new Set((body.removeActivities as string[] | undefined) ?? []);
  const words = new Map((src.stepWords ?? []).map((w) => [w.sourceKey, w.words] as const));
  for (const w of (body.words as Array<{ key: string; words: string | null }> | undefined) ?? []) {
    if (w.words) words.set(w.key, w.words);
    else words.delete(w.key);
  }
  const hidden = new Set(src.suppressedSources ?? []);
  for (const k of (body.hide as string[] | undefined) ?? []) hidden.add(k);
  for (const k of (body.show as string[] | undefined) ?? []) hidden.delete(k);
  const kitchen = { ...src.kitchenPlan! };
  for (const t of (body.times as Array<{ key: string; time: string }> | undefined) ?? []) if (t.key === "cake") kitchen.cakeTime = t.time || null;
  const gone = new Set((body.removeRows as string[] | undefined) ?? []);
  src = {
    ...src,
    kitchenPlan: kitchen,
    activities: acts.filter((a) => !removing.has(a.id)),
    stepWords: [...words].map(([sourceKey, w]) => ({ sourceKey, words: w })),
    suppressedSources: [...hidden],
    rows: (src.rows ?? []).filter((r) => !gone.has(r.id)),
  };
  versions = { ...versions, programme: NEW_PROGRAMME, ...(body.times ? { food: "f".repeat(64) } : {}) };
}

let recordParks: string[] = [PARK];
type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
/** The next answers of the Programme's route, when a check sets them (each taken once). */
let saveAnswers: Array<(body: Record<string, unknown>) => Response | Promise<Response>> = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  asked.push({ method, path, body });
  if (path === "/api/user") return json(USER);
  if (path === "/api/branches") return json([{ id: PARK, name: "ZZ TEST park", timezone: "Asia/Bangkok", operatorId: null, isActive: true }]);
  if (path === "/api/beo/record-view") return json({ parks: recordParks });
  if (path === "/api/admin/events") return json([EVENT]);
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Upcoming", value: "upcoming", color: "blue", sortOrder: 0, isDefault: true }]);
  if (path === "/api/beo/party-hosts") return json({ source: "employee", items: [{ id: HOST_A, fullName: "ZZ TEST Host A", nickname: "ZZ Host A" }, { id: HOST_B, fullName: "ZZ TEST Host B", nickname: "ZZ Host B" }] });
  if (path === "/api/beo/roles") return json([{ id: "role-anim", name: "ZZ TEST Animator" }]);
  const one = /^\/api\/admin\/events\/([^/]+)$/.exec(path);
  if (one) return json(EVENT);
  const beo = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(path);
  if (beo) {
    const rest = beo[2] ?? "";
    if (rest === "") return json(beoOf());
    if (rest === "/programme" && method === "GET") return json(programmeAnswer());
    if (rest === "/programme" && method === "PUT") {
      const next = saveAnswers.shift();
      if (next) return next(body as Record<string, unknown>);
      applySave(body as Record<string, unknown>);
      return json({ part: "programme", ...programmeAnswer(), changed: ["activities"], additionalBilling: null, paidLinesKept: [] });
    }
    if (rest === "/till-billing") {
      const q = quoteAnswer(beo[1]!);
      q.quote.lines.push({ role: "entertainment", label: "ZZ TEST Bubble Show", quantity: 1, unitSatang: 150_000, totalSatang: 150_000 });
      return json({ status: "ok", billing: q, readAt: new Date().toISOString() });
    }
    if (rest === "/deposit-request") return json({ status: "ok", readAt: "2099-12-01T08:42:00.000Z", answer: { eventId: beo[1], hasConversation: false, current: null, history: [] } });
    if (rest === "/timeline/built") return json({ steps: [], untimed: [] });
    if (rest === "/entertainment-items") return json((src.activities ?? []).map((a) => ({ id: a.id, customName: a.customName, startTime: a.startTime, notes: a.notes, outsideCompany: a.outsideCompany })));
    if (rest === "/billing" || rest === "/party-host") return json(null);
    return json([]);
  }
  if (path.startsWith("/api/beo/set-menu-selections/")) return json(null);
  return json([]);
};

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string, within: ParentNode = doc) => within.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const allByTestId = (id: string, within: ParentNode = doc) => [...within.querySelectorAll(`[data-testid="${id}"]`)] as HTMLElement[];
const waitFor = async (what: string, find: () => boolean, rounds = 160) => {
  for (let i = 0; i < rounds; i++) {
    if (find()) return;
    await settle(1);
  }
  assert.fail(`not seen: ${what}`);
};
const textOf = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
const Passthrough = ({ children }: { children: unknown }) => React.createElement("div", null, children);
const record = () => byTestId("beo-record");
const progWindow = () => byTestId("beo-window-programme");
const sideSheetOpen = () => !!byTestId("beo-record-older-form") || [...doc.querySelectorAll('[role="dialog"]')].some((d) => d.textContent?.includes("BEO editor"));
const setValue = async (el: HTMLElement, value: string) => {
  await act(async () => {
    const proto = el instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new dom.window.Event(el instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle(1);
};
const type = async (id: string, value: string, within: ParentNode = doc) => {
  const el = byTestId(id, within);
  assert.ok(el, `no ${id}`);
  await setValue(el!, value);
};
/** A row's time typed and left (the box gives its time to the draft when it is left). */
const typeTime = async (row: HTMLElement, value: string) => {
  const box = byTestId("pw-row-time", row) as HTMLInputElement;
  assert.ok(box, "no time box on the row");
  await act(async () => { box.focus(); });
  await setValue(box, value);
  await act(async () => { box.blur(); });
  await settle(2);
};
const click = async (el: HTMLElement | null, what: string) => {
  assert.ok(el, `no ${what}`);
  await act(async () => { el!.click(); });
  await settle(3);
};
const press = async (id: string, within: ParentNode = doc) => click(byTestId(id, within), id);
const rowOf = (key: string) => (progWindow() ?? doc).querySelector(`[data-testid="pw-row"][data-key="${key}"]`) as HTMLElement | null;
const chooseRow = async (key: string) => click(byTestId("pw-row-pick", rowOf(key)!), `the row ${key}`);
const programmeSaves = () => asked.filter((a) => a.method === "PUT" && a.path === `/api/events/${MILA}/beo/programme`);
const programmeReads = () => asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo/programme`).length;
const writes = () => asked.filter((a) => a.method !== "GET");
const DRAFT_KEY = () => windowDraftKey(USER.id, MILA, "programme");

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
const reset = () => {
  src = freshSource();
  versions = { ...V };
  saveAnswers = [];
  recordParks = [PARK];
  asked.length = 0;
};
async function unmount() {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null;
}
/** The record alone, opened on the party as a card press opens it (the switch on). */
async function mountRecord(clearStorage = true) {
  await unmount();
  queryClient.clear();
  if (clearStorage) dom.window.localStorage.clear();
  dom.window.history.replaceState(null, "", "/studio/events/kanban");
  const Host = () => {
    const route = useBeoRecordRoute();
    const { open } = route;
    React.useEffect(() => { open(MILA); }, [open]);
    return route.eventId
      ? React.createElement(BeoRecord, { eventId: route.eventId, onClose: route.close, setGuard: route.setGuard })
      : React.createElement("p", { "data-testid": "zz-closed" }, "closed");
  };
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, React.createElement(Host))));
  });
  await waitFor("the record", () => !!textOf(byTestId("beo-record-title")));
}
async function openProgrammeWindow() {
  await press("beo-record-part-programme");
  await waitFor("the Programme part", () => !!byTestId("beo-record-edit-programme"));
  await press("beo-record-edit-programme");
  await waitFor("the Programme window", () => !!progWindow());
  await waitFor("the staff read", () => (byTestId("pw-add-who") as HTMLSelectElement | null)?.querySelectorAll("option").length === 5);
}
const listKeys = () => allByTestId("pw-row", progWindow()!).map((r) => r.getAttribute("data-key"));

await check("1. the switch off: the Events page opens today's side sheet as before; the one list is never read and nothing is saved through the Programme's route", async () => {
  reset();
  recordParks = [];
  await unmount();
  queryClient.clear();
  dom.window.history.replaceState(null, "", "/studio/events/kanban");
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      React.createElement(QueryClientProvider, { client: queryClient },
        React.createElement(AuthContext.Provider, { value: auth },
          React.createElement(BranchProvider, null,
            React.createElement(TooltipProvider, null,
              React.createElement(StudioEventsPage, { Layout: Passthrough }),
              React.createElement(Toaster))))),
    );
  });
  await waitFor("the party's card", () => !!byTestId(`card-event-${MILA}`));
  await press(`card-event-${MILA}`);
  await waitFor("the side-sheet editor", sideSheetOpen);
  await settle();
  assert.equal(record(), null);
  assert.equal(progWindow(), null);
  assert.equal(asked.some((a) => a.path.endsWith("/beo/programme")), false, "the one list is not read where the switch is off");
  assert.equal(asked.some((a) => a.method === "PUT" && a.path.includes("/beo/programme")), false);
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  recordParks = [PARK];
});

await check("2. the part shows one row per moment from the one list; its Edit opens the Programme window read afresh and seeded from it: the start fixed, the joined row one row, the board's words; opening writes nothing", async () => {
  reset();
  await mountRecord();
  await press("beo-record-part-programme");
  await waitFor("the part's rows", () => allByTestId("beo-record-programme-row").length > 0);
  const paneRows = allByTestId("beo-record-programme-row");
  assert.deepEqual(paneRows.map((r) => r.getAttribute("data-key")), ["setup_ready", "guests_arrive", "kids_food", `entertainment::${MAGIC}`, "adults_food", `entertainment::${BUBBLE}`, "cake", "party_end"]);
  assert.match(textOf(paneRows[1]!)!, /^14:00Guests arrivephoto zone, free play/, "the words a manager put on the row, under its name");
  assert.match(textOf(paneRows[2]!)!, /Food and drinks: kids' menu, bar/);
  assert.match(textOf(paneRows[5]!)!, /On the POS bill ฿1,500/);
  assert.equal(textOf(byTestId("beo-record-programme-summary")), "8 moments, 13:30 to 17:00 · in time order. Grey rows come from the BEO's own times.");
  assert.equal(asked.some((a) => a.path.endsWith("/timeline/built")), false, "the part no longer reads the built timeline");
  const readsBefore = programmeReads();
  await openProgrammeWindow();
  assert.equal(sideSheetOpen(), false, "never today's side sheet");
  assert.ok(programmeReads() > readsBefore, "read afresh as the window opens");
  assert.equal(textOf(progWindow()!.querySelector("h2")), "Edit Programme");
  assert.equal(textOf(byTestId("pw-count")), "8 moments, 13:30 to 17:00");
  assert.deepEqual(listKeys(), ["setup_ready", "guests_arrive", "kids_food", `entertainment::${MAGIC}`, "adults_food", `entertainment::${BUBBLE}`, "cake", "party_end"]);
  assert.equal(byTestId("pw-row-time", rowOf("guests_arrive")!), null, "the start is Event's");
  assert.equal(textOf(byTestId("pw-row-time-fixed", rowOf("guests_arrive")!)), "14:00");
  assert.equal((byTestId("pw-row-time", rowOf("kids_food")!) as HTMLInputElement).value, "14:45");
  assert.equal(textOf(byTestId("pw-none")), "Choose a moment on the left to say who runs it, add a note, or hide it.");
  assert.equal(textOf(progWindow()!.querySelector(".br-win-foot .br-mu")), "Saving updates the Staff BEO's programme and the Day-of view.");
  assert.match(textOf(progWindow())!, /A show added here is not charged\. To charge a show, add it in Event as an extra with its price\./);
  await chooseRow("guests_arrive");
  assert.equal(textOf(byTestId("pw-lock")), "The party's start. Change it in Event, where moving the start offers to move the whole plan.");
  assert.equal(byTestId("pw-hide"), null, "the start's row is not hidden here");
  assert.deepEqual(writes(), [], "opening writes nothing");
  await press("beo-window-cancel");
  await waitFor("closed", () => !progWindow());
});

await check("3. add a moment: Enter and then a click on Add make ONE row under one device-made id; a Save that did not reach the app, pressed again, sends the SAME id; the window closes, the part reads the list again", async () => {
  reset();
  await mountRecord();
  await openProgrammeWindow();
  await type("pw-add-time", "1630");
  await type("pw-add-name", "Face painting");
  await type("pw-add-who", "role:role-anim");
  await act(async () => { byTestId("pw-add-name")!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await settle(2);
  await press("pw-add");
  const added = listKeys().filter((k) => k!.startsWith("entertainment::") && k !== `entertainment::${MAGIC}` && k !== `entertainment::${BUBBLE}`);
  assert.equal(added.length, 1, "one row, though Enter and a click both pressed");
  const id = added[0]!.slice("entertainment::".length);
  assert.match(id, UUID, "an id made on the device");
  assert.equal(textOf(byTestId("pw-add-alert")), "Type a time, for example 15:00.", "the second press found the box emptied: nothing added");
  assert.equal(textOf(byTestId("pw-chosen-title")), "16:30 · Face painting", "the new row is chosen");
  assert.equal(allByTestId("pw-person").map(textOf).join(), "1 × ZZ TEST Animator");
  // The first Save never reaches the app; the second sends the same id.
  saveAnswers = [() => { throw new TypeError("ZZ TEST: the network dropped"); }];
  await press("beo-window-save");
  await waitFor("the words", () => /did not reach the app/.test(textOf(byTestId("beo-window-banner")) ?? ""));
  assert.ok(progWindow(), "the typing kept");
  const readsBefore = programmeReads();
  await press("beo-window-save");
  await waitFor("closed", () => !progWindow());
  const sent = programmeSaves().map((s) => s.body as { version: string; activities: Array<{ id: string }> });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0], sent[1], "the same body, the same id: stored once");
  assert.deepEqual(sent[1], { version: V.programme, activities: [{ id, name: "Face painting", time: "16:30", people: [{ type: "role", id: "role-anim", count: 1 }] }] });
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "Saved. The print and the Day-of view use this programme now.");
  await waitFor("the list read again", () => programmeReads() > readsBefore);
  await waitFor("the part shows it", () => allByTestId("beo-record-programme-row").some((r) => r.getAttribute("data-key") === `entertainment::${id}`));
  assert.equal(dom.window.localStorage.getItem(DRAFT_KEY()), null, "no draft kept after a Save");
});

await check("4. the same moment: \"Birthday cake\" at 16:00 offers the Cake moment; Add these words makes no row; the server's own refusal at Save is answered the same way and the Save sent again", async () => {
  reset();
  await mountRecord();
  await openProgrammeWindow();
  await type("pw-add-time", "16:00");
  await type("pw-add-name", "Birthday cake");
  await press("pw-add");
  assert.equal(textOf(byTestId("pw-add-same")!.querySelector(".br-ask-q")), "This is already “Cake moment” at 16:00. Add your words to it?");
  assert.equal(textOf(byTestId("pw-add-same-words")), "Add these words to “Cake moment”");
  assert.equal(textOf(byTestId("pw-add-same-keep")), "Keep as its own activity");
  await press("pw-add-same-words");
  assert.equal(listKeys().length, 8, "no new row");
  assert.equal(textOf(byTestId("pw-chosen-title")), "16:00 · Cake moment");
  assert.equal((byTestId("pw-words") as HTMLInputElement).value, "Birthday cake");
  // A moment the window did not take for the same: the server refuses it at Save; Keep as its own activity sends it again, marked.
  await type("pw-add-time", "15:30");
  await type("pw-add-name", "ZZ TEST song");
  await press("pw-add");
  const id = listKeys().find((k) => k!.startsWith("entertainment::") && ![MAGIC, BUBBLE].some((x) => k === `entertainment::${x}`))!.slice("entertainment::".length);
  saveAnswers = [(body) => json({ error: "This is already \"Adults' menu served\" at 15:30.", code: "BEO_PROGRAMME_SAME_MOMENT", activityId: id, key: "adults_food", rowKey: "adults_food", label: "Adults' menu served", time: "15:30", words: String((body.activities as Array<{ name: string }>)[0]!.name) }, 409)];
  await press("beo-window-save");
  await waitFor("the server's offer", () => !!byTestId("pw-save-same"));
  assert.equal(textOf(byTestId("pw-save-same")!.querySelector(".br-ask-q")), "This is already “Adults' menu served” at 15:30. Add your words to it?");
  assert.equal(byTestId("beo-window-banner"), null, "the window answers it itself");
  await press("pw-save-same-keep");
  await waitFor("closed", () => !progWindow());
  const sent = programmeSaves().map((s) => s.body as Record<string, unknown>);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0], { version: V.programme, activities: [{ id, name: "ZZ TEST song", time: "15:30" }], words: [{ key: "cake", words: "Birthday cake" }] });
  assert.deepEqual(sent[1], { version: V.programme, activities: [{ id, name: "ZZ TEST song", time: "15:30", keepAsActivity: true }], words: [{ key: "cake", words: "Birthday cake" }] });
});

await check("5. change, hide, show and words: one Save, only what changed; a new time of a row the BEO makes goes with the Food & Drinks version; Drinks hidden after its question", async () => {
  reset();
  src = { ...freshSource(), barPlan: { serviceTime: "14:30", items: [{ id: "d1", itemName: "Lemonade", quantity: 6 }] }, suppressedSources: ["adults_food"] };
  await mountRecord();
  await openProgrammeWindow();
  assert.match(textOf(byTestId("pw-row-pick", rowOf("adults_food")!))!, /Hidden from the print/);
  await chooseRow("guests_arrive");
  await type("pw-words", "photos at the photo zone");
  await chooseRow("bar_service");
  await press("pw-hide");
  assert.equal(textOf(byTestId("pw-hide-ask")!.querySelector(".br-ask-q")), "The drinks are still planned for 14:30. Hide the row on the print only, or remove the time?");
  await press("pw-hide-only");
  assert.match(textOf(byTestId("pw-row-pick", rowOf("bar_service")!))!, /Hidden from the print/);
  await chooseRow("adults_food");
  assert.equal(textOf(byTestId("pw-hide")), "Show on the print again");
  await press("pw-hide");
  await typeTime(rowOf("cake")!, "1615");
  assert.equal((byTestId("pw-row-time", rowOf("cake")!) as HTMLInputElement).value, "16:15");
  await chooseRow(`entertainment::${MAGIC}`);
  await type("pw-person-add", `employee:${HOST_A}`);
  await press("pw-outside");
  await type("pw-note", "Photo after the show");
  assert.equal(allByTestId("pw-person").map(textOf).join(), "ZZ Host A");
  await press("beo-window-save");
  await waitFor("closed", () => !progWindow());
  assert.deepEqual(programmeSaves().map((s) => s.body), [{
    version: V.programme,
    activities: [{ id: MAGIC, note: "Photo after the show", outsideCompany: true, people: [{ type: "employee", id: HOST_A }] }],
    words: [{ key: "guests_arrive", words: "photos at the photo zone" }],
    hide: ["bar_service"],
    show: ["adults_food"],
    times: [{ key: "cake", time: "16:15" }],
    foodVersion: V.food,
  }]);
  assert.deepEqual(writes().map((w) => `${w.method} ${w.path}`), [`PUT /api/events/${MILA}/beo/programme`], "no other route is written (no activity route, no timeline route)");
});

await check("6. a show on the POS bill is not renamed or removed (D26 B); an older typed row that repeats a moment is marked, and \"Remove this one\" removes it at Save", async () => {
  reset();
  src = { ...freshSource(), rows: [{ id: TYPED, label: "Birthday cake", offsetFromStartMinutes: 120, isSystemGenerated: false, sortOrder: 1 }] };
  await mountRecord();
  await openProgrammeWindow();
  await chooseRow(`entertainment::${BUBBLE}`);
  assert.equal(textOf(byTestId("pw-chosen-source")), "On the POS bill ฿1,500");
  assert.equal(byTestId("pw-name"), null, "its name is the bill's");
  assert.equal(byTestId("pw-remove"), null, "not removed here");
  assert.equal(byTestId("pw-outside"), null);
  assert.equal(textOf(byTestId("pw-lock")), "Charged on the POS bill. Its charge is changed at the POS, so it is not removed here.");
  assert.match(textOf(byTestId("pw-row-pick", rowOf(`row:${TYPED}`)!))!, /Looks like a repeat of "Cake moment"/);
  await chooseRow(`row:${TYPED}`);
  assert.equal(textOf(byTestId("pw-repeat")!.querySelector(".br-ask-q")), "Looks like a repeat of \"Cake moment\". Both are printed until one is removed.");
  await press("pw-repeat-remove");
  assert.equal(rowOf(`row:${TYPED}`), null);
  await press("beo-window-save");
  await waitFor("closed", () => !progWindow());
  assert.deepEqual(programmeSaves().map((s) => s.body), [{ version: V.programme, removeRows: [TYPED] }]);
});

await check("7. a refusal keeps the typing: \"Changed by … at …\" with Load the newest, which reads the newest list and keeps the person's change on top; the next Save sends the newest version", async () => {
  reset();
  await mountRecord();
  await openProgrammeWindow();
  await chooseRow("cake");
  await type("pw-words", "Candles on the left");
  saveAnswers = [() => json({ error: "Changed by ZZ TEST Host B at 15:40", code: "BEO_PART_CHANGED", part: "programme", version: NEW_PROGRAMME, changedBy: "ZZ TEST Host B", changedAt: "2099-12-01T08:40:00.000Z" }, 409)];
  await press("beo-window-save");
  await waitFor("the refusal", () => !!byTestId("beo-window-banner"));
  assert.equal(textOf(byTestId("beo-window-banner")!.querySelector(".br-win-banner-words")), "Changed by ZZ TEST Host B at 15:40. Nothing was saved; your changes are still here.");
  assert.equal((byTestId("pw-words") as HTMLInputElement).value, "Candles on the left", "the typing kept");
  assert.notEqual(dom.window.localStorage.getItem(DRAFT_KEY()), null, "and on the device");
  // Another person put words on Guests arrive meanwhile.
  src = { ...src, stepWords: [{ sourceKey: "guests_arrive", words: "ZZ TEST Host B's words" }] };
  versions = { ...versions, programme: NEW_PROGRAMME };
  await press("beo-window-load-newest");
  await waitFor("loaded", () => byTestId("beo-window-banner")?.getAttribute("data-kind") === "loaded");
  assert.equal(textOf(byTestId("beo-window-banner")), "The newest Programme is loaded, with your changes on top: words on the timeline. Check them, then Save.");
  assert.match(textOf(byTestId("pw-row-pick", rowOf("guests_arrive")!))!, /ZZ TEST Host B's words/, "the other person's words taken");
  assert.equal((byTestId("pw-words") as HTMLInputElement).value, "Candles on the left", "the person's own kept");
  await press("beo-window-save");
  await waitFor("closed", () => !progWindow());
  assert.deepEqual(programmeSaves().at(-1)!.body, { version: NEW_PROGRAMME, words: [{ key: "cake", words: "Candles on the left" }] }, "only their own change, with the newest version");
});

await check("8. the device draft: a moment added, the page reloaded: the window comes back offering the draft; Restore brings the new row back under the id it had", async () => {
  reset();
  await mountRecord();
  await openProgrammeWindow();
  await type("pw-add-time", "16:40");
  await type("pw-add-name", "Disco");
  await press("pw-add");
  const id = listKeys().find((k) => k!.startsWith("entertainment::") && ![MAGIC, BUBBLE].some((x) => k === `entertainment::${x}`))!.slice("entertainment::".length);
  assert.notEqual(dom.window.localStorage.getItem(DRAFT_KEY()), null);
  await mountRecord(false);
  await waitFor("the window back", () => !!progWindow());
  await waitFor("the offer", () => !!byTestId("beo-window-restore"));
  assert.match(textOf(byTestId("beo-window-restore"))!, /^Restore your unsaved changes from \d{2}:\d{2}\?/);
  await press("beo-window-restore-yes");
  await waitFor("the row back", () => !!rowOf(`entertainment::${id}`));
  await press("beo-window-save");
  await waitFor("closed", () => !progWindow());
  assert.deepEqual(programmeSaves().at(-1)!.body, { version: V.programme, activities: [{ id, name: "Disco", time: "16:40" }] }, "the id it had before the reload");
});

await check("9. the server's \"Already in the plan\" at Save: the new row is dropped and its words shown, the rest of the typing kept; the next Save sends only that", async () => {
  reset();
  await mountRecord();
  await openProgrammeWindow();
  await chooseRow("cake");
  await type("pw-words", "Candles on the left");
  await type("pw-add-time", "16:50");
  await type("pw-add-name", "ZZ TEST Goodbye bags");
  await press("pw-add");
  const id = listKeys().find((k) => k!.startsWith("entertainment::") && ![MAGIC, BUBBLE].some((x) => k === `entertainment::${x}`))!.slice("entertainment::".length);
  saveAnswers = [() => json({ error: "Already in the plan: 16:50 ZZ TEST Goodbye bags. Nothing was added.", code: "BEO_PROGRAMME_ALREADY_IN_PLAN", activityId: id, existingId: MAGIC, time: "16:50" }, 409)];
  await press("beo-window-save");
  await waitFor("the words", () => !!byTestId("beo-window-banner"));
  assert.equal(textOf(byTestId("beo-window-banner")!.querySelector(".br-win-banner-words")), "Already in the plan: 16:50 ZZ TEST Goodbye bags. Nothing was added.");
  assert.equal(rowOf(`entertainment::${id}`), null, "the new row dropped");
  await chooseRow("cake");
  assert.equal((byTestId("pw-words") as HTMLInputElement).value, "Candles on the left", "the rest kept");
  await press("beo-window-save");
  await waitFor("closed", () => !progWindow());
  assert.deepEqual(programmeSaves().at(-1)!.body, { version: V.programme, words: [{ key: "cake", words: "Candles on the left" }] });
});

await check("10. SCRUM-1127: the window in its colours: marks as chips inside their line, rows the BEO makes untinted, the party's end plain; the same-moment offer and a likely repeat amber note boxes with their answers; banners amber, red and neutral", async () => {
  reset();
  const UNTIMED = "e5e5e5e5-0000-4000-8000-000000001127";
  const fresh = freshSource();
  src = {
    ...fresh,
    activities: [
      ...(fresh.activities ?? []).map((a) => (a.id === MAGIC ? { ...a, outsideCompany: true } : a)),
      { id: UNTIMED, customName: "ZZ TEST Face painting", startTime: null, notes: null, outsideCompany: false, people: [], peopleEntries: [] },
    ],
    rows: [{ id: TYPED, label: "Birthday cake", offsetFromStartMinutes: 120, isSystemGenerated: false, sortOrder: 1 }],
  };
  await mountRecord();
  await openProgrammeWindow();
  const chips = (key: string) => [...rowOf(key)!.querySelectorAll(".br-chip")].map((c) => [textOf(c), c.getAttribute("data-tone"), c.classList.contains("br-chip-line")]);
  assert.deepEqual(chips(`entertainment::${MAGIC}`), [["Outside company · not on the POS bill", "neutral", true]]);
  assert.deepEqual(chips(`entertainment::${BUBBLE}`), [["On the POS bill ฿1,500", "green", true]]);
  assert.deepEqual(chips(`row:${TYPED}`), [['Looks like a repeat of "Cake moment"', "amber", true]]);
  assert.deepEqual(chips(`entertainment::${UNTIMED}`), [["Time not set", "amber", true]]);
  for (const key of ["guests_arrive", "cake", "party_end"]) assert.deepEqual(chips(key), [], `${key}: quiet, no tint`);
  assert.ok(rowOf("party_end")!.classList.contains("br-pw-end"), "the party's end plain");
  assert.equal(allByTestId("pw-row", progWindow()!).filter((r) => r.classList.contains("br-pw-end")).length, 1);
  assert.ok(byTestId("pw-count")!.querySelector(".br-strong"), "the count in strong ink");
  // The chosen moment's line, toned as its row.
  await chooseRow(`entertainment::${BUBBLE}`);
  assert.deepEqual([...byTestId("pw-chosen-source")!.querySelectorAll(".br-chip")].map((c) => c.getAttribute("data-tone")), ["green"]);
  // A likely repeat: an amber note box, its answers as they are.
  await chooseRow(`row:${TYPED}`);
  const repeat = byTestId("pw-repeat")!;
  assert.equal(repeat.getAttribute("data-tone"), "amber");
  assert.ok(repeat.classList.contains("br-tone-amber") && repeat.querySelector(".br-note-icon"), "the note's tint and icon");
  assert.deepEqual([textOf(byTestId("pw-repeat-keep")), textOf(byTestId("pw-repeat-remove"))], ["Keep both", "Remove this one"]);
  // The same moment: an amber note box in the record's note style, its two answers as they are.
  await type("pw-add-time", "16:00");
  await type("pw-add-name", "Birthday cake");
  await press("pw-add");
  const same = byTestId("pw-add-same")!;
  assert.equal(same.getAttribute("data-tone"), "amber");
  assert.ok(same.querySelector(".br-note-icon") && !same.querySelector(".br-dot"), "the note's icon, not the accent dot");
  assert.match(textOf(same)!, /This is already “Cake moment” at 16:00\. Add your words to it\?/);
  assert.deepEqual([textOf(byTestId("pw-add-same-words")), textOf(byTestId("pw-add-same-keep"))], ["Add these words to “Cake moment”", "Keep as its own activity"]);
  await press("pw-add-same-words");
  // "Changed by … at …": amber; a refusal: red; what Load the newest kept: neutral.
  saveAnswers = [() => json({ error: "Changed by ZZ TEST Host B at 15:40", code: "BEO_PART_CHANGED", part: "programme", version: NEW_PROGRAMME, changedBy: "ZZ TEST Host B", changedAt: "2099-12-01T08:40:00.000Z" }, 409)];
  await press("beo-window-save");
  await waitFor("the refusal", () => !!byTestId("beo-window-banner"));
  assert.deepEqual([byTestId("beo-window-banner")!.getAttribute("data-kind"), byTestId("beo-window-banner")!.getAttribute("data-tone")], ["refused", "amber"]);
  assert.ok(byTestId("beo-window-banner")!.querySelector(".br-note-icon"));
  versions = { ...versions, programme: NEW_PROGRAMME };
  await press("beo-window-load-newest");
  await waitFor("loaded", () => byTestId("beo-window-banner")?.getAttribute("data-kind") === "loaded");
  assert.equal(byTestId("beo-window-banner")!.getAttribute("data-tone"), "neutral");
  saveAnswers = [() => json({ error: "ZZ TEST: the words are too long" }, 422)];
  await press("beo-window-save");
  await waitFor("the server's refusal", () => byTestId("beo-window-banner")?.getAttribute("data-kind") === "error");
  assert.equal(byTestId("beo-window-banner")!.getAttribute("data-tone"), "red");
  assert.equal(textOf(byTestId("beo-window-banner")!.querySelector(".br-win-banner-words")), "ZZ TEST: the words are too long");
});

await unmount();
console.log(`beo-programme-window-ui.check: ${checks} checks passed`);
process.exit(checks === 10 ? 0 : 1);
