// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record under jsdom with React,
// react-query and Radix as the app builds them.
//
// SCRUM-1095 (BEO redesign story C, C3: the Notes window; BUILD_PLAN.md 4.4 "Notes", D3, D5,
// B27/R-10, R1; PART_ROUTES.md 6 and 16; boards/C-Overview "NOTES window", C-Phone "Edit the notes"):
//
//   1. Notes' Edit opens its window (never today's side sheet), seeded from the read: the three
//      boxes with who reads each, the reminders one a line, the older POS notes read-only; opening
//      writes nothing;
//   2. the requests typed and saved send ONLY the Notes part, its version and that box; an amount
//      typed is said to wait for the owner and is still saved as typed; the window closes, "Saved.",
//      the party is read again, the device keeps no draft;
//   3. the reminders: a line left as it was keeps its stored reminder, a new line is a new one, a
//      removed line goes;
//   4. a Save refused because the part moved ("Changed by … at …") keeps the typing, on screen and
//      on the device; "Load the newest" puts the person's changes on top of the newest;
//   5. on a phone (D3) the Notes page's Edit and "Edit the notes" open the notes' own sheet, "Edit
//      the notes", which saves the Notes part; the other parts' windows do not open there.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-notes-window-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";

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
/** The screen's width as the record reads it: "wide" unless a check asks for a phone. */
let phone = false;
win.matchMedia = (query: string) => ({ matches: phone && /max-width/.test(query), addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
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
      export { BeoRecord } from './client/src/components/beo/record/BeoRecord';
      export { useBeoRecordRoute } from './client/src/components/beo/record/useRecordRoute';
      export { windowDraftKey } from './client/src/components/beo/record/useWindowDraft';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-notes-window-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-notes-window-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord, useBeoRecordRoute, windowDraftKey } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-000000003095";
const MILA = "11111111-1111-4111-8111-000000003095";
const USER = { id: "44444444-4444-4444-8444-000000003095", email: "zz-test-3095@example.com", fullName: "ZZ TEST Three Zero Nine Five", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const NEW_NOTES = "e".repeat(64);
const EVENT = {
  id: MILA, tenantId: "t", branchId: PARK, eventType: "birthday", title: "ZZ TEST Mila turns 6", eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila",
  bookingName: "ZZ TEST Family", parentName: null, numChildren: 12, numAdults: 10, programName: "", cakeNotes: "",
  totalValue: null, prepaymentAmount: 0, prepaymentDate: null, prepaymentMethod: null, status: "upcoming", isArchived: false,
  createdAt: "2099-11-22T03:00:00.000Z", updatedAt: "2099-12-01T08:42:00.000Z",
};
const frame = { id: "zz-r1", description: "ZZ TEST Photo frame", type: "extra", price: 0, notes: "bring tape" };
const balloons = { id: "zz-r2", description: "ZZ TEST Extra balloons", type: "included", price: 0, notes: "" };
/** What the read answers for the Notes part; a check may change it before mounting (or between reads). */
let notes = { specialRequests: "The family asks for a photo with the magician.", internalStaffNotes: "", items: [frame, balloons] as unknown[], posNotes: "ZZ TEST older POS words" };
let versions = { ...V };
const beoOf = () => ({
  ...EVENT,
  kidTurningAge: 6, locationId: null, locationText: "ZZ TEST Party Room 2", location: null, branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
  inboxConversationId: null, beoStepsDoneAt: "2099-11-30T00:00:00.000Z", decoration: "",
  specialRequests: notes.specialRequests, internalStaffNotes: notes.internalStaffNotes,
  partyHost: { assignmentMode: "INDIVIDUAL", assignedEmployeeId: "e-1", assignedEmployeeName: "ZZ Host A", updatedAt: "2099-11-30T00:00:00.000Z" },
  kitchenPlan: { foodRequired: true, menus: { kids: [], adults: [], adultsDiffer: false, adultsMode: "same", kidsFoodTime: "14:45" } },
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", responsibleId: "e-1", responsibleType: "employee" } },
  barPlan: null, billing: null, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [],
  partyDetails: { packageName: null, notes: notes.posNotes, items: notes.items },
  packageSnapshot: null,
  partVersions: { ...versions },
  allergy: beoAllergyOf({ allergiesNotes: "One child allergic to peanuts" }),
});
type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
/** The next answer of the Notes part's route, when a check sets one. */
let partAnswer: ((body: Record<string, unknown>) => Response) | null = null;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  asked.push({ method, path, body });
  if (path === "/api/user") return json(USER);
  if (path === "/api/beo/record-view") return json({ parks: [PARK] });
  if (path === "/api/admin/events") return json([EVENT]);
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Upcoming", value: "upcoming", color: "blue", sortOrder: 0, isDefault: true }]);
  const beo = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(path);
  if (beo) {
    const rest = beo[2] ?? "";
    if (rest === "") return json(beoOf());
    if (rest === "/parts/notes" && method === "PUT") {
      if (partAnswer) return partAnswer(body as Record<string, unknown>);
      versions = { ...versions, notes: NEW_NOTES };
      return json({ part: "notes", version: versions.notes, partVersions: versions, changed: ["specialRequests"], additionalBilling: null, paidLinesKept: [], requests: null, finalMessage: null, reminders: [], posNotes: null });
    }
    if (rest === "/till-billing") return json({ status: "unavailable", reason: "ZZ TEST no POS here" });
    if (rest === "/deposit-request") return json({ status: "ok", readAt: "2099-12-01T08:42:00.000Z", answer: { eventId: beo[1], hasConversation: false, current: null, history: [] } });
    if (rest === "/timeline/built") return json({ steps: [], untimed: [] });
    if (rest === "/billing" || rest === "/party-host") return json(null);
    return json([]);
  }
  return json([]);
};

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string, within: ParentNode = doc) => within.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
const waitFor = async (what: string, find: () => boolean, rounds = 160) => {
  for (let i = 0; i < rounds; i++) {
    if (find()) return;
    await settle(1);
  }
  assert.fail(`not seen: ${what}`);
};
const textOf = (el: Element | null) => el?.textContent?.replace(/\s+/g, " ").trim() ?? null;
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
const notesWindow = () => byTestId("beo-window-notes");
const sideSheetOpen = () => !!byTestId("beo-record-older-form");
const setValue = async (el: HTMLElement, value: string) => {
  await act(async () => {
    const proto = el instanceof dom.window.HTMLTextAreaElement ? dom.window.HTMLTextAreaElement.prototype : el instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new dom.window.Event(el instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle(2);
};
const type = async (id: string, value: string, within: ParentNode = doc) => {
  const el = byTestId(id, within);
  assert.ok(el, `no ${id}`);
  await setValue(el!, value);
};
const click = async (el: HTMLElement | null, what: string) => {
  assert.ok(el, `no ${what}`);
  await act(async () => { el!.click(); });
  await settle(3);
};
const press = async (id: string, within: ParentNode = doc) => click(byTestId(id, within), id);
const notesSaves = () => asked.filter((a) => a.method === "PUT" && a.path === `/api/events/${MILA}/beo/parts/notes`);
const writes = () => asked.filter((a) => a.method !== "GET");
const DRAFT_KEY = () => windowDraftKey(USER.id, MILA, "notes");
const valueOf = (id: string) => (byTestId(id) as HTMLTextAreaElement | null)?.value ?? null;

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
const reset = (opts: { phone?: boolean } = {}) => {
  notes = { specialRequests: "The family asks for a photo with the magician.", internalStaffNotes: "", items: [frame, balloons], posNotes: "ZZ TEST older POS words" };
  phone = !!opts.phone;
  versions = { ...V };
  partAnswer = null;
  asked.length = 0;
};
async function unmount() {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null;
}
async function mountRecord() {
  await unmount();
  queryClient.clear();
  dom.window.localStorage.clear();
  dom.window.history.replaceState(null, "", "/studio/events/kanban");
  const Host = () => {
    const route = useBeoRecordRoute();
    const { open } = route;
    React.useEffect(() => { open(MILA); }, [open]);
    return route.eventId ? React.createElement(BeoRecord, { eventId: route.eventId, onClose: route.close, setGuard: route.setGuard }) : null;
  };
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, React.createElement(Host))));
  });
  await waitFor("the record", () => !!textOf(byTestId("beo-record-title")));
}
async function openNotesWindow() {
  await press("beo-record-part-notes");
  await press("beo-record-edit-notes");
  await waitFor("the Notes window", () => !!notesWindow());
  await settle(2);
}

await check("1. Notes' Edit opens its window seeded from the read: the three boxes with who reads each, the reminders one a line, the older POS notes read-only; nothing written", async () => {
  reset();
  await mountRecord();
  await openNotesWindow();
  assert.equal(sideSheetOpen(), false, "never today's side sheet");
  assert.equal(textOf(notesWindow()!.querySelector("h2")), "Edit Notes");
  assert.equal(valueOf("nw-requests"), "The family asks for a photo with the magician.");
  assert.equal(valueOf("nw-reminders"), "ZZ TEST Photo frame · bring tape\nZZ TEST Extra balloons");
  assert.equal(valueOf("nw-final"), "");
  const fields = byTestId("beo-window-notes-fields")!;
  assert.deepEqual([...fields.querySelectorAll(":scope > .br-fld label, :scope > .br-fld > .br-fld label")].map((l) => textOf(l)), ["Requests and notes for the team", "Reminders (not billed)", "Final message to the family"]);
  assert.deepEqual([...fields.querySelectorAll(".br-fld > .br-mu")].map((s) => textOf(s)), ["Printed on the Staff BEO", "For the team. Nothing here goes on the POS bill", "For the family. Not printed"]);
  assert.equal(textOf(byTestId("nw-older-rows-pos-notes")), "POS notesZZ TEST older POS wordsStill printed", "the older box shown, read-only");
  assert.equal(byTestId("nw-older-rows")!.querySelectorAll("textarea, input").length, 0);
  assert.equal(notesWindow()!.querySelectorAll("input").length, 0, "no price, no other field");
  assert.equal(byTestId("nw-amount"), null);
  assert.equal(textOf(notesWindow()!.querySelector(".br-win-foot .br-mu")), "", "the board's Notes window has no hint");
  assert.deepEqual(writes(), [], "opening writes nothing");
  await press("beo-window-cancel");
  await waitFor("closed", () => !notesWindow());
});

await check("2. the requests typed and saved send ONLY the Notes part, its version and that box; an amount is said to wait for the owner and still saved as typed; the window closes, the party is read again", async () => {
  reset();
  await mountRecord();
  await openNotesWindow();
  await type("nw-requests", "Preordered food (฿7,290) agreed with the family.");
  assert.equal(textOf(byTestId("nw-amount")), "This note holds an amount. Whether an amount in a note prints on the Staff BEO is waiting for the owner's decision: the Staff BEO prints no money (D16), and on 19 Nov an agreed amount in a note was allowed.");
  assert.equal(notesSaves().length, 0, "nothing is saved without Save");
  assert.equal(byTestId("beo-record-part-notes")!.getAttribute("data-marker"), "changed");
  assert.notEqual(dom.window.localStorage.getItem(DRAFT_KEY()), null, "kept on the device while typed");
  const readsBefore = asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`).length;
  await press("beo-window-save");
  await waitFor("the window closed", () => !notesWindow());
  assert.deepEqual(notesSaves().map((s) => s.body), [{ version: V.notes, requests: "Preordered food (฿7,290) agreed with the family." }]);
  assert.deepEqual(writes().map((w) => `${w.method} ${w.path}`), [`PUT /api/events/${MILA}/beo/parts/notes`], "no other route is written");
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "Saved.");
  await waitFor("the party read again", () => asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`).length > readsBefore);
  assert.equal(dom.window.localStorage.getItem(DRAFT_KEY()), null, "the device holds no draft after a Save");
});

await check("3. the reminders: a line left as it was keeps its stored reminder, a new line is a new one, a removed line goes; the final message emptied is sent as none", async () => {
  reset();
  notes.internalStaffNotes = "Thank you for coming!";
  await mountRecord();
  await openNotesWindow();
  await type("nw-reminders", "ZZ TEST Extra balloons\nZZ TEST Name cards");
  await type("nw-final", "  ");
  await press("beo-window-save");
  await waitFor("closed", () => !notesWindow());
  const body = notesSaves()[0]!.body as { version: string; reminders: Array<{ id: string; description: string; notes: string }>; finalMessage: unknown };
  assert.deepEqual(Object.keys(body).sort(), ["finalMessage", "reminders", "version"]);
  assert.equal(body.finalMessage, null);
  assert.deepEqual(body.reminders[0], { id: "zz-r2", description: "ZZ TEST Extra balloons", notes: "" }, "kept: its own id");
  assert.equal(body.reminders.length, 2, "the photo frame's line removed");
  assert.notEqual(body.reminders[1]!.id, "zz-r1");
  assert.deepEqual([body.reminders[1]!.description, body.reminders[1]!.notes], ["ZZ TEST Name cards", ""]);
  assert.doesNotMatch(JSON.stringify(body), /price|type/, "never a price: the route keeps a stored line's own");
});

await check("4. a Save refused because the part moved keeps the typing on screen and on the device; \"Load the newest\" puts the person's changes on top of the newest", async () => {
  reset();
  await mountRecord();
  await openNotesWindow();
  await type("nw-final", "See you on Saturday!");
  partAnswer = () => json({ error: "Changed by ZZ TEST Host B at 15:40", code: "BEO_PART_CHANGED", part: "notes", version: NEW_NOTES, changedBy: "ZZ TEST Host B", changedAt: "2099-12-01T08:40:00.000Z" }, 409);
  await press("beo-window-save");
  await waitFor("the refusal", () => !!byTestId("beo-window-banner"));
  assert.equal(textOf(byTestId("beo-window-banner")!.querySelector(".br-win-banner-words")), "Changed by ZZ TEST Host B at 15:40. Nothing was saved; your changes are still here.");
  assert.ok(byTestId("beo-window-load-newest"));
  assert.equal(valueOf("nw-final"), "See you on Saturday!", "the typing kept");
  assert.notEqual(dom.window.localStorage.getItem(DRAFT_KEY()), null, "and on the device");
  // Another person changed the requests meanwhile: the newest read holds theirs.
  notes.specialRequests = "ZZ TEST Host B's words";
  versions = { ...versions, notes: NEW_NOTES };
  partAnswer = null;
  await press("beo-window-load-newest");
  await waitFor("loaded", () => byTestId("beo-window-banner")?.getAttribute("data-kind") === "loaded");
  assert.equal(textOf(byTestId("beo-window-banner")), "The newest Notes is loaded, with your changes on top: final message to the family. Check them, then Save.");
  assert.equal(valueOf("nw-requests"), "ZZ TEST Host B's words", "the other person's change taken");
  assert.equal(valueOf("nw-final"), "See you on Saturday!", "the person's own kept");
  await press("beo-window-save");
  await waitFor("closed", () => !notesWindow());
  assert.deepEqual(notesSaves().at(-1)!.body, { version: NEW_NOTES, finalMessage: "See you on Saturday!" }, "saved with the newest version, only their own change");
});

await check("5. on a phone (D3): the Notes page's Edit and \"Edit the notes\" open the notes' own sheet, which saves the Notes part", async () => {
  reset({ phone: true });
  await mountRecord();
  await waitFor("the phone's overview", () => !!byTestId("beo-record-phone-home"));
  await press("beo-record-part-notes");
  await waitFor("the Notes page", () => byTestId("beo-record-phone-part")?.getAttribute("data-part") === "notes");
  await press("beo-record-edit-notes");
  await waitFor("the notes' sheet", () => !!notesWindow());
  assert.equal(sideSheetOpen(), false, "never today's whole form on a phone");
  assert.equal(textOf(notesWindow()!.querySelector("h2")), "Edit the notes");
  await type("nw-requests", "ZZ TEST balloons by the door");
  await press("beo-window-save");
  await waitFor("closed", () => !notesWindow());
  assert.deepEqual(notesSaves()[0]!.body, { version: V.notes, requests: "ZZ TEST balloons by the door" });
  await press("beo-record-notes-edit-phone");
  await waitFor("the notes' sheet again", () => !!notesWindow());
  await press("beo-window-cancel");
  await waitFor("closed", () => !notesWindow());
  phone = false;
});

await unmount();
console.log(`beo-notes-window-ui.check: ${checks} checks passed`);
process.exit(checks === 5 ? 0 : 1);
