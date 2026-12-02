// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record (and Studio > Events for the
// switch) under jsdom with React, react-query and Radix as the app builds them.
//
// SCRUM-1095 (BEO redesign story C: the window frame and C1, the Event window; BUILD_PLAN.md
// 4.4, 2.1, R1, D10, D11, D25; PART_ROUTES.md 4 and 14):
//
//   1. the switch off: the Events page opens today's side sheet as before, no window, nothing
//      saved through a part route;
//   2. the switch on: Event's Edit opens the Event window (never the side sheet), seeded from the
//      read; More keeps "Edit in the older BEO form" (R9), the side sheet's one way in now that every
//      part has its window (the Programme's since SCRUM-1096 D4); opening writes nothing;
//   3. Save sends ONLY the Event part, with its version and only what changed, to
//      PUT …/beo/parts/event; the window closes, "Saved.", the record reads the party again and
//      shows what was stored; nothing is saved without Save;
//   4. the package is applied at Save, not before: choosing another package asks first, sends no
//      request, and the Save carries the package and the add-on counts by the package's lines;
//   5. a refusal keeps the typing: 409 "Changed by ZZ TEST Host B at 15:40" is shown as it is,
//      every typed value stays; Load the newest reads the party again and puts the typing back
//      on top of it, listed, and the next Save sends the newest version;
//   6. the device draft: typed, then the page reloaded: the window comes back offering "Restore
//      your unsaved changes from 15:42?"; Restore brings the typing back; after the Save the
//      device holds nothing; Cancel with changes asks the leave question, and Close without
//      saving forgets the draft;
//   7. Move all (D25): the start 14:00 → 15:00 asks "Move the whole plan by +60 min?"; Move all
//      moves the end in the window and the Save carries the move with the Food & Drinks and
//      Programme versions; Only the start sends no move; Save waits for the answer;
//   8. Other extra (D10): "+ Add an extra with its price" fills the package's typed line, sent
//      with its name and price; an add-on's count, price and billing are changed (D11).
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-event-window-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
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
const compiled = new Module(APP + "tests/beo-event-window-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-event-window-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BranchProvider, TooltipProvider, Toaster, StudioEventsPage, BeoRecord, useBeoRecordRoute, windowDraftKey } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-000000001095";
const MILA = "11111111-1111-4111-8111-000000001095";
const GOLD = "55555555-5555-4555-8555-000000001095";
const SILVER = "56565656-5656-4565-8565-000000001095";
const GOLD_ARCH = "57575757-5757-4575-8575-000000001095";
const GOLD_TYPED = "58585858-5858-4585-8585-000000001095";
const SILVER_ARCH = "59595959-5959-4595-8595-000000001095";
const ITEM_ARCH = "60606060-6060-4606-8606-000000001095";
const ITEM_TYPED = "61616161-6161-4616-8616-000000001095";
const HOST_A = "62626262-6262-4626-8626-000000001095";
const HOST_B = "63636363-6363-4636-8636-000000001095";
const USER = { id: "44444444-4444-4444-8444-000000001095", email: "zz-test-1095@example.com", fullName: "ZZ TEST One Zero Nine Five", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const EVENT = {
  id: MILA, tenantId: "t", branchId: PARK, eventType: "birthday", title: "ZZ TEST Mila turns 6", eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila",
  bookingName: "ZZ TEST Family", parentName: null, whatsappPhoneRaw: "+66 00 000 0000", numChildren: 12, numAdults: 10, programName: "", cakeNotes: "",
  totalValue: null, prepaymentAmount: 3000, prepaymentDate: "2099-11-23", prepaymentMethod: null, status: "upcoming", isArchived: false,
  createdAt: "2099-11-22T03:00:00.000Z", updatedAt: "2099-12-01T08:42:00.000Z",
};
/** What the server stores, changed by the Saves this check makes. */
let stored: Record<string, unknown> = {};
let versions = { ...V };
const beoOf = () => ({
  ...EVENT,
  ...stored,
  kidTurningAge: 6, locationId: null, locationText: "ZZ TEST Party Room 2", location: null, branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
  expectedExtraKids: 2, expectedExtraAdults: null, socksArrangement: "guests", socksNote: null,
  inboxConversationId: null, beoStepsDoneAt: "2099-11-30T00:00:00.000Z",
  partyHost: { assignmentMode: "INDIVIDUAL", assignedEmployeeId: HOST_A, assignedEmployeeName: "ZZ Host A", backupEmployeeId: null, updatedAt: "2099-11-30T00:00:00.000Z" },
  kitchenPlan: { foodRequired: true, menus: { adultsMode: "own", adultsDiffer: true, kids: [], adults: [] }, setMenuEnabled: false },
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A" } },
  barPlan: null, billing: null, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [], partyDetails: null,
  packageSnapshot: {
    templateId: GOLD, packageName: "ZZ TEST Gold Birthday", kidsIncluded: 12, adultsIncluded: 4, includedSummary: "play, programme, cake", templateUpdatedAtAtApply: "2099-11-01T00:00:00.000Z",
    items: [
      { id: ITEM_ARCH, sourceTemplateLineItemId: GOLD_ARCH, label: "ZZ TEST Balloon arch", qty: 1, unitPrice: 50000, billable: true, included: false, sortOrder: 1 },
      { id: ITEM_TYPED, sourceTemplateLineItemId: GOLD_TYPED, label: "Other extra (type its price)", qty: 0, unitPrice: 0, billable: true, included: false, sortOrder: 2 },
    ],
  },
  oneDeposit: { amountThb: 3000, date: "2099-11-23" },
  partVersions: { ...versions },
  allergy: beoAllergyOf({ allergiesNotes: "One child is allergic to peanuts" }),
});
let recordParks: string[] = [PARK];
type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
/** The next answer of the Event part's route, when a check sets one. */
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
  if (path === "/api/branches") return json([{ id: PARK, name: "ZZ TEST park", timezone: "Asia/Bangkok", operatorId: null, isActive: true }]);
  if (path === "/api/beo/record-view") return json({ parks: recordParks });
  if (path === "/api/admin/events") return json([{ ...EVENT, ...stored }]);
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Upcoming", value: "upcoming", color: "blue", sortOrder: 0, isDefault: true }]);
  if (path === "/api/beo/birthday-packages") {
    return json([
      { id: GOLD, name: "ZZ TEST Gold Birthday", isActive: true, kidsIncluded: 12, adultsIncluded: 4, includedSummary: "play, programme, cake", updatedAt: "2099-11-01T00:00:00.000Z" },
      { id: SILVER, name: "ZZ TEST Silver Birthday", isActive: true, kidsIncluded: 10, adultsIncluded: 2, includedSummary: "play", updatedAt: "2099-11-01T00:00:00.000Z" },
    ]);
  }
  if (path === `/api/beo/birthday-packages/${GOLD}`) {
    return json({ id: GOLD, updatedAt: "2099-11-01T00:00:00.000Z", lineItems: [
      { id: GOLD_ARCH, label: "ZZ TEST Balloon arch", qtyDefault: 0, defaultUnitPrice: 50000, billableByDefault: true, included: false, nameTypedPerParty: false, sortOrder: 1 },
      { id: GOLD_TYPED, label: "Other extra (type its price)", qtyDefault: 0, defaultUnitPrice: 0, billableByDefault: true, included: false, nameTypedPerParty: true, sortOrder: 2 },
    ] });
  }
  if (path === `/api/beo/birthday-packages/${SILVER}`) {
    return json({ id: SILVER, updatedAt: "2099-11-01T00:00:00.000Z", lineItems: [
      { id: SILVER_ARCH, label: "ZZ TEST Bubble machine", qtyDefault: 0, defaultUnitPrice: 30000, billableByDefault: true, included: false, nameTypedPerParty: false, sortOrder: 1 },
    ] });
  }
  if (path === "/api/beo/party-hosts") return json({ source: "employee", items: [{ id: HOST_A, fullName: "ZZ TEST Host A", nickname: "ZZ Host A" }, { id: HOST_B, fullName: "ZZ TEST Host B", nickname: "ZZ Host B" }] });
  if (path === "/api/beo/roles") return json([{ id: "role-1", name: "ZZ TEST Animator" }]);
  if (path === "/api/beo/locations") return json([{ id: "loc-1", name: "ZZ TEST Party Room 1" }, { id: "loc-2", name: "ZZ TEST Party Room 2" }]);
  const one = /^\/api\/admin\/events\/([^/]+)$/.exec(path);
  if (one) return json({ ...EVENT, ...stored });
  const beo = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(path);
  if (beo) {
    const rest = beo[2] ?? "";
    if (rest === "") return json(beoOf());
    if (rest === "/parts/event" && method === "PUT") {
      if (partAnswer) return partAnswer(body as Record<string, unknown>);
      const sent = (body as { event?: Record<string, unknown> }).event ?? {};
      stored = { ...stored, ...sent };
      versions = { ...versions, event: "e".repeat(64) };
      return json({ part: "event", version: versions.event, partVersions: versions, changed: Object.keys(sent), additionalBilling: null, paidLinesKept: [] });
    }
    if (rest === "/till-billing") return json({ status: "ok", billing: quoteAnswer(beo[1]!), readAt: new Date().toISOString() });
    if (rest === "/deposit-request") return json({ status: "ok", readAt: "2099-12-01T08:42:00.000Z", answer: { eventId: beo[1], hasConversation: false, current: null, history: [] } });
    if (rest === "/timeline/built") return json({ steps: [], untimed: [] });
    if (rest === "/billing" || rest === "/party-host") return json(null);
    return json([]);
  }
  if (path.startsWith("/api/beo/set-menu-selections/")) return json(null);
  return json([]);
};

// ─── Rendering ───────────────────────────────────────────────────────────────

const settle = async (rounds = 8) => { for (let i = 0; i < rounds; i++) await act(async () => { await new Promise((r) => setTimeout(r, 15)); }); };
const byTestId = (id: string) => doc.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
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
const recordRead = () => !!textOf(byTestId("beo-record-title"));
const eventWindow = () => byTestId("beo-window-event");
const sideSheetOpen = () => !!byTestId("beo-record-older-form") || [...doc.querySelectorAll('[role="dialog"]')].some((d) => d.textContent?.includes("BEO editor"));
const valueOf = (id: string) => (byTestId(id) as HTMLInputElement | HTMLSelectElement | null)?.value ?? null;
const type = async (id: string, value: string) => {
  await act(async () => {
    const box = byTestId(id) as HTMLInputElement;
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(box, value);
    box.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await settle(1);
};
const choose = async (id: string, value: string) => {
  await act(async () => {
    const box = byTestId(id) as HTMLSelectElement;
    Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, "value")!.set!.call(box, value);
    box.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  });
  await settle(2);
};
const press = async (id: string) => {
  const el = byTestId(id);
  assert.ok(el, `no ${id}`);
  await act(async () => { el!.click(); });
  await settle(3);
};
const partSaves = () => asked.filter((a) => a.method === "PUT" && a.path === `/api/events/${MILA}/beo/parts/event`);
const writes = () => asked.filter((a) => a.method !== "GET");
const DRAFT_KEY = () => windowDraftKey(USER.id, MILA, "event");

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
const reset = () => {
  stored = {};
  versions = { ...V };
  partAnswer = null;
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
  await waitFor("the record", recordRead);
  await waitFor("the Event part", () => !!byTestId("beo-record-edit-event"));
}
async function openEventWindow() {
  await press("beo-record-edit-event");
  await waitFor("the Event window", () => !!eventWindow());
  await waitFor("the hosts read", () => (byTestId("ew-host") as HTMLSelectElement | null)?.querySelectorAll("option").length === 4);
  await waitFor("the package's lines read", () => doc.querySelectorAll('[data-testid="ew-addon"]').length === 1);
}

await check("1. the switch off: the Events page opens today's side sheet as before; no window, nothing saved through a part route", async () => {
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
  assert.equal(record(), null);
  assert.equal(eventWindow(), null);
  assert.equal(asked.some((a) => a.path.includes("/beo/parts/")), false);
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  recordParks = [PARK];
});

await check("2. the switch on: Event's Edit opens the Event window seeded from the read, never the side sheet; More still reaches the side sheet; opening writes nothing", async () => {
  reset();
  await mountRecord();
  await openEventWindow();
  assert.equal(sideSheetOpen(), false, "no side sheet");
  assert.equal(textOf(eventWindow()!.querySelector("h2")), "Edit Event");
  assert.deepEqual(
    ["ew-child", "ew-turns", "ew-date", "ew-start", "ew-end", "ew-kids", "ew-adults", "ew-booking", "ew-phone", "ew-xkids", "ew-host", "ew-package"].map(valueOf),
    ["ZZ TEST Mila", "6", "2099-12-12", "14:00", "17:00", "12", "10", "ZZ TEST Family", "+66 00 000 0000", "2", `employee:${HOST_A}`, GOLD],
  );
  assert.equal(valueOf("ew-room"), "ZZ TEST Party Room 2", "the typed room, picked from the park's rooms");
  assert.equal(byTestId("ew-socks")!.querySelector('[aria-pressed="true"]')!.textContent, "Guests pay at reception");
  assert.equal(textOf(byTestId("ew-guests-hint")), "The package includes 12 kids + 4 adults. 6 adults beyond the package, priced at the POS.");
  assert.equal(textOf(byTestId("ew-package-words")), "12 kids + 4 adults · Included: play, programme, cake");
  assert.equal(textOf(eventWindow()!.querySelector(".br-win-foot .br-mu")), "Choosing another package applies it at Save.");
  assert.deepEqual(writes(), [], "opening writes nothing");
  // Cancel with nothing changed closes at once.
  await press("beo-window-cancel");
  await waitFor("the window closed", () => !eventWindow());
  assert.equal(byTestId("beo-record-leave-question"), null);
  // Every part's Edit opens its own window (the Programme's since SCRUM-1096 D4): today's side sheet,
  // over the record, from More's "Edit in the older BEO form" (R9).
  const trigger = byTestId("beo-record-more")!;
  await act(async () => {
    trigger.dispatchEvent(new PointerEventStub("pointerdown", { bubbles: true, button: 0 }));
    trigger.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  await settle();
  await waitFor("the More menu", () => !!byTestId("beo-record-more-older-form"));
  await press("beo-record-more-older-form");
  await waitFor("the side sheet from More", sideSheetOpen);
  assert.equal(eventWindow(), null);
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  await waitFor("the side sheet closed", () => !byTestId("beo-record-older-form"));
});

await check("3. Save sends ONLY the Event part with its version and only what changed; the window closes, \"Saved.\", the part shows what was stored", async () => {
  reset();
  await mountRecord();
  await openEventWindow();
  await type("ew-kids", "14");
  await type("ew-booking", "ZZ TEST Family Two");
  await choose("ew-host", `employee:${HOST_B}`);
  assert.equal(partSaves().length, 0, "nothing is saved without Save");
  assert.equal(byTestId("beo-record-part-event")!.getAttribute("data-marker"), "changed", "the part reads Changed");
  const readsBefore = asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`).length;
  await press("beo-window-save");
  await waitFor("the window closed", () => !eventWindow());
  assert.equal(partSaves().length, 1);
  assert.deepEqual(partSaves()[0]!.body, {
    version: V.event,
    event: { numChildren: 14, bookingName: "ZZ TEST Family Two" },
    partyHost: { type: "employee", id: HOST_B },
  });
  assert.deepEqual(writes().map((w) => `${w.method} ${w.path}`), [`PUT /api/events/${MILA}/beo/parts/event`], "no other route is written: no side-sheet Save, no package route");
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "Saved.");
  await waitFor("the party read again", () => asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`).length > readsBefore);
  await waitFor("the pane shows what was stored", () => (textOf(byTestId("beo-record-event-facts-guests")) ?? "").includes("14 kids"));
  assert.equal(dom.window.localStorage.getItem(DRAFT_KEY()), null, "the device holds no draft after a Save");
  // A window opened again starts from the Save's version.
  await openEventWindow();
  await type("ew-adults", "11");
  await press("beo-window-save");
  await waitFor("closed", () => !eventWindow());
  assert.equal((partSaves()[1]!.body as { version: string }).version, "e".repeat(64));
});

await check("4. the package is applied at Save, not before: choosing another asks first and sends nothing; the Save carries it with the add-on counts by the package's lines", async () => {
  reset();
  await mountRecord();
  await openEventWindow();
  await choose("ew-package", SILVER);
  await waitFor("the question", () => !!byTestId("ew-package-ask"));
  assert.match(textOf(byTestId("ew-package-ask"))!, /^Change the package to ZZ TEST Silver Birthday at Save\? Its lines, prices and slips time are copied again, and the add-ons chosen for ZZ TEST Gold Birthday go\./);
  assert.equal(valueOf("ew-package"), GOLD, "nothing chosen before the answer");
  await press("ew-package-ask-yes");
  await waitFor("the Silver lines", () => textOf(byTestId("ew-addons"))?.includes("ZZ TEST Bubble machine") ?? false);
  assert.equal(textOf(byTestId("ew-package-at-save")), "Applied when you save.");
  assert.deepEqual(writes(), [], "no package route, no Save: nothing is applied before Save");
  const qty = doc.querySelector('[data-testid="ew-addon"][data-key="t:' + SILVER_ARCH + '"] [data-testid="ew-addon-qty"]') as HTMLInputElement;
  qty.setAttribute("data-testid", "zz-silver-qty");
  await type("zz-silver-qty", "2");
  await press("beo-window-save");
  await waitFor("closed", () => !eventWindow());
  assert.deepEqual(partSaves()[0]!.body, { version: V.event, package: { templateId: SILVER }, addOns: [{ templateLineId: SILVER_ARCH, qty: 2 }] });
  assert.equal(asked.some((a) => a.path.includes("package-snapshot")), false, "today's package routes are not called");
});

await check("5. a refusal keeps the typing: 409 \"Changed by …\" shown as it is; Load the newest puts the typing back on top, listed; the next Save sends the newest version", async () => {
  reset();
  await mountRecord();
  await openEventWindow();
  await type("ew-kids", "15");
  await type("ew-child", "ZZ TEST Mila Rose");
  partAnswer = () => json({ error: "Changed by ZZ TEST Host B at 15:40", code: "BEO_PART_CHANGED", part: "event", version: "f".repeat(64), changedBy: "ZZ TEST Host B", changedAt: "2099-12-02T08:40:00.000Z" }, 409);
  await press("beo-window-save");
  await waitFor("the refusal", () => byTestId("beo-window-banner")?.getAttribute("data-kind") === "refused");
  assert.equal(textOf(byTestId("beo-window-banner")!.querySelector(".br-win-banner-words")), "Changed by ZZ TEST Host B at 15:40. Nothing was saved; your changes are still here.");
  assert.equal(textOf(byTestId("beo-window-load-newest")), "Load the newest");
  assert.ok(eventWindow(), "the window stays open");
  assert.deepEqual([valueOf("ew-kids"), valueOf("ew-child")], ["15", "ZZ TEST Mila Rose"], "what was typed stays");
  assert.notEqual(dom.window.localStorage.getItem(DRAFT_KEY()), null, "and stays on the device");
  // Meanwhile the other window saved the adults, the start and the end.
  stored = { numAdults: 9, startTime: "14:30", endTime: "17:30" };
  versions = { ...versions, event: "f".repeat(64) };
  partAnswer = null;
  await press("beo-window-load-newest");
  await waitFor("the newest loaded", () => byTestId("beo-window-banner")?.getAttribute("data-kind") === "loaded");
  assert.equal(textOf(byTestId("beo-window-banner")), "The newest Event is loaded, with your changes on top: birthday child, kids. Check them, then Save.");
  assert.deepEqual([valueOf("ew-kids"), valueOf("ew-child"), valueOf("ew-adults"), valueOf("ew-start"), valueOf("ew-end")], ["15", "ZZ TEST Mila Rose", "9", "14:30", "17:30"]);
  assert.equal(byTestId("ew-move-question"), null, "another person's new start is not asked about as the person's own move");
  await press("beo-window-save");
  await waitFor("closed", () => !eventWindow());
  assert.deepEqual(partSaves().at(-1)!.body, { version: "f".repeat(64), event: { childName: "ZZ TEST Mila Rose", numChildren: 15 } }, "only the person's own changes, on the newest version");
});

await check("6. the device draft: a reload offers it back (\"Restore your unsaved changes from …?\"), Restore brings the typing back, a Save leaves nothing on the device; Cancel asks; Close without saving forgets it", async () => {
  reset();
  await mountRecord();
  await openEventWindow();
  await type("ew-booking", "ZZ TEST typed before the reload");
  await settle(2);
  const kept = JSON.parse(dom.window.localStorage.getItem(DRAFT_KEY()) ?? "null");
  assert.equal(kept?.draft?.booking, "ZZ TEST typed before the reload", "kept on the device as it is typed");
  assert.equal(kept?.versions?.event, V.event, "with the version it was made from");
  // The page is reloaded: the record opens again, and so does the window, offering the draft back.
  await mountRecord(false);
  await waitFor("the window again", () => !!eventWindow());
  await waitFor("the offer", () => !!byTestId("beo-window-restore"));
  assert.match(textOf(byTestId("beo-window-restore")!.querySelector(".br-win-banner-words"))!, /^Restore your unsaved changes from \d{2}:\d{2}\?$/);
  assert.equal(valueOf("ew-booking"), "ZZ TEST Family", "the read, until the person answers");
  // Closed without an answer: the draft stays on the device and is offered again.
  await press("beo-window-cancel");
  await waitFor("closed", () => !eventWindow());
  assert.equal(byTestId("beo-record-leave-question"), null, "nothing typed: no question");
  assert.notEqual(dom.window.localStorage.getItem(DRAFT_KEY()), null, "kept, not answered");
  await mountRecord(false);
  await waitFor("the offer again", () => !!byTestId("beo-window-restore"));
  await press("beo-window-restore-yes");
  assert.equal(valueOf("ew-booking"), "ZZ TEST typed before the reload");
  assert.equal(byTestId("beo-window-restore"), null);
  await press("beo-window-save");
  await waitFor("closed", () => !eventWindow());
  assert.deepEqual(partSaves()[0]!.body, { version: V.event, event: { bookingName: "ZZ TEST typed before the reload" } });
  assert.equal(dom.window.localStorage.getItem(DRAFT_KEY()), null, "gone after the Save");
  // Cancel with changes asks the leave question; Close without saving forgets the draft.
  await openEventWindow();
  await type("ew-kids", "16");
  await press("beo-window-cancel");
  await waitFor("the leave question", () => !!byTestId("beo-record-leave-question"));
  await press("beo-record-leave-stay");
  assert.ok(eventWindow(), "Stay keeps the window");
  assert.equal(valueOf("ew-kids"), "16");
  await press("beo-window-close");
  await waitFor("asked again", () => !!byTestId("beo-record-leave-question"));
  await press("beo-record-leave-discard");
  await waitFor("closed", () => !eventWindow());
  assert.equal(dom.window.localStorage.getItem(DRAFT_KEY()), null, "forgotten");
  assert.equal(partSaves().length, 1, "nothing more was saved");
  await mountRecord(false);
  await settle(4);
  assert.equal(eventWindow(), null, "no window comes back for a draft closed without saving");
});

await check("7. Move all (D25): the start 14:00 → 15:00 asks to move the whole plan; Move all moves the end and the Save carries the move; Only the start sends none; Save waits for the answer, after a reload too", async () => {
  reset();
  await mountRecord();
  await openEventWindow();
  await type("ew-start", "15:00");
  await waitFor("the question", () => !!byTestId("ew-move-question"));
  assert.deepEqual(
    [...byTestId("ew-move-question")!.children].map((el) => textOf(el)),
    ["The start moved from 14:00 to 15:00. Move the whole plan by +60 min?", "Setup, both menus, the bar, the cake, the shows and the end move with it.", "Move allOnly the start"],
  );
  await press("beo-window-save");
  assert.equal(textOf(byTestId("beo-window-banner")), "The start moved: choose Move all or Only the start first.");
  assert.equal(partSaves().length, 0, "Save waits for the answer");
  await press("ew-move-all");
  assert.equal(valueOf("ew-end"), "18:00", "the end moves in the window");
  assert.equal(textOf(byTestId("ew-move-said")), "The whole plan moved by +60 min. Save to keep it.");
  await press("beo-window-save");
  await waitFor("closed", () => !eventWindow());
  assert.deepEqual(partSaves()[0]!.body, {
    version: V.event,
    event: { startTime: "15:00", endTime: "18:00" },
    movePlan: { minutes: 60, foodVersion: V.food, programmeVersion: V.programme },
  });
  // Only the start: the start alone.
  reset();
  await mountRecord();
  await openEventWindow();
  await type("ew-start", "13:30");
  await waitFor("the question", () => textOf(byTestId("ew-move-question"))?.includes("by −30 min?") ?? false);
  await press("ew-move-only-start");
  assert.equal(textOf(byTestId("ew-move-said")), "Only the start moved. The other times stay as they were.");
  assert.equal(valueOf("ew-end"), "17:00");
  await press("beo-window-save");
  await waitFor("closed", () => !eventWindow());
  assert.deepEqual(partSaves()[0]!.body, { version: V.event, event: { startTime: "13:30" } });
  // The review of the lane: the page reloaded before the question was answered. The restored start is
  // asked about again (the answer is not kept on the device), never saved as "Only the start" unasked.
  reset();
  await mountRecord();
  await openEventWindow();
  await type("ew-start", "15:00");
  await waitFor("the question", () => !!byTestId("ew-move-question"));
  await settle(2);
  await mountRecord(false);
  await waitFor("the offer", () => !!byTestId("beo-window-restore"));
  await press("beo-window-restore-yes");
  await waitFor("asked again", () => textOf(byTestId("ew-move-question"))?.startsWith("The start moved from 14:00 to 15:00. Move the whole plan by +60 min?") ?? false);
  await press("beo-window-save");
  assert.equal(textOf(byTestId("beo-window-banner")), "The start moved: choose Move all or Only the start first.");
  assert.equal(partSaves().length, 0, "nothing sent unasked");
  await press("ew-move-all");
  // Move all chosen, then the page reloaded again: the answer is in the draft, so it is not asked a second time.
  await settle(2);
  await mountRecord(false);
  await waitFor("the offer", () => !!byTestId("beo-window-restore"));
  await press("beo-window-restore-yes");
  await settle(2);
  assert.equal(byTestId("ew-move-question"), null, "Move all was chosen before the reload");
  await press("beo-window-save");
  await waitFor("closed", () => !eventWindow());
  assert.deepEqual(partSaves()[0]!.body, {
    version: V.event,
    event: { startTime: "15:00", endTime: "18:00" },
    movePlan: { minutes: 60, foodVersion: V.food, programmeVersion: V.programme },
  });
});

await check("8. Other extra (D10) fills the package's typed line with its name and price; an add-on's count, price and billing change (D11); nothing else is priced in the window", async () => {
  reset();
  await mountRecord();
  await openEventWindow();
  await press("ew-extra-on");
  await press("ew-extra-add");
  assert.equal(textOf(doc.querySelector('[data-testid="ew-addons"] [role="alert"]')), "Type the extra's name.");
  await type("ew-extra-name", "ZZ TEST Photographer, outside company");
  await press("ew-extra-add");
  assert.equal(textOf(doc.querySelector('[data-testid="ew-addons"] [role="alert"]')), "Type its price in baht.");
  await type("ew-extra-price", "1,500");
  await press("ew-extra-add");
  await waitFor("the extra's row", () => doc.querySelectorAll('[data-testid="ew-addon"]').length === 2);
  assert.equal(byTestId("ew-extra-on"), null, "the package's one typed line is used");
  // The arch: two of them, at ฿450 each, not billed.
  const arch = doc.querySelector(`[data-testid="ew-addon"][data-key="${ITEM_ARCH}"]`)!;
  arch.querySelector('[data-testid="ew-addon-qty"]')!.setAttribute("data-testid", "zz-arch-qty");
  await type("zz-arch-qty", "2");
  await act(async () => { (arch.querySelector('[data-testid="ew-addon-price-edit"]') as HTMLElement).click(); });
  await settle(2);
  arch.querySelector('[data-testid="ew-addon-price"]')!.setAttribute("data-testid", "zz-arch-price");
  await type("zz-arch-price", "450");
  await act(async () => { (arch.querySelector('[data-testid="ew-addon-billable"]') as HTMLElement).click(); });
  await settle(2);
  await press("beo-window-save");
  await waitFor("closed", () => !eventWindow());
  assert.deepEqual(partSaves()[0]!.body, {
    version: V.event,
    addOns: [
      { id: ITEM_ARCH, qty: 2, unitPrice: 45000, billable: false },
      { id: ITEM_TYPED, qty: 1, unitPrice: 150000, label: "ZZ TEST Photographer, outside company" },
    ],
  });
  // The window has no other price box: only the add-ons' own and the Other extra's.
  await openEventWindow();
  const priced = [...eventWindow()!.querySelectorAll("input")].filter((i) => /price|฿/i.test(`${i.getAttribute("aria-label") ?? ""} ${i.id}`));
  assert.deepEqual(priced.map((i) => i.id || i.getAttribute("aria-label")), [], "no price box until an add-on's price is opened");
  await press("beo-window-cancel");
});

await unmount();
console.log(`beo-event-window-ui.check: ${checks} checks passed`);
process.exit(checks === 8 ? 0 : 1);
