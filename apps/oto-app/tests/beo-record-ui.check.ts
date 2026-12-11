// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders Studio > Events and the BEO record under
// jsdom with React, react-query and Radix as the app builds them.
//
// SCRUM-1094 (BEO redesign story B; BUILD_PLAN.md 4.1 to 4.3, R9): the BEO record behind
// the per-park switch `beo_record_view`.
//
//   1. the switch off: a party's card opens today's side sheet exactly as before; the
//      address does not change; the record never opens;
//   2. the switch on for the party's park: the card opens the record, one history entry
//      with ?beo=<id> added; the header, the five key facts and the part list read the
//      party (the POS's deposit and balance, the allergy in red), each part with its
//      marker; a park whose switch is off still opens the side sheet;
//   3. ×, Esc and the browser's Back each close the record and take the address back;
//   4. a reload's address (?beo=<id>) opens the right party's record, keeps ?beo while it
//      is open and takes it off in place when it closes; `fill` is taken off at once;
//   5. a party this person may not see (another park, deleted) shows "This party is not
//      available to you" with Back; with the switch off everywhere the link says "Event not
//      found" as before;
//   6. markers follow the data: a party with no allergy and no host opens on Event with
//      "1 open", Food & Drinks "1 open", and the allergy cell grey "Not recorded";
//   7. a part with no edit window yet opens today's side-sheet editor over the record (R9;
//      Event's own window is SCRUM-1095's, tests/beo-event-window-ui.check.ts), and the More
//      menu reaches it too; the record stays underneath; what is typed in that editor stays
//      when the window comes back (the record does not read the BEO again under it), and the
//      record reads the party afresh once the sheet closes;
//   8. Edit Event's "Edit BEO" opens the record where the switch is on; the calendar
//      preview's button says "Open BEO";
//   9. the leave question: a window's unsaved draft (story C's windows report it) marks its
//      part "Changed" and the header "Unsaved changes"; ×, Esc and Back ask first, Back with
//      the address put back; Stay, Close without saving and Save and close do what they say.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-record-ui.check.ts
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
for (const key of ["window", "document", "navigator", "HTMLElement", "HTMLInputElement", "HTMLButtonElement", "HTMLFormElement", "HTMLTextAreaElement", "Node", "Element", "Event", "CustomEvent", "UIEvent", "MouseEvent", "KeyboardEvent", "FocusEvent", "PopStateEvent", "getComputedStyle", "requestAnimationFrame", "cancelAnimationFrame", "MutationObserver", "DocumentFragment", "NodeFilter", "HTMLAnchorElement", "SVGElement", "location", "history", "localStorage", "sessionStorage"]) {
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
const opened: string[] = [];
win.open = (url: string) => { opened.push(String(url)); return null; };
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
      export { QueryClientProvider, focusManager } from '@tanstack/react-query';
      export { queryClient } from './client/src/lib/queryClient';
      export { AuthContext } from './client/src/hooks/use-auth';
      export { BranchProvider } from './client/src/hooks/use-branch-context';
      export { TooltipProvider } from './client/src/components/ui/tooltip';
      export { Toaster } from './client/src/components/ui/toaster';
      export { default as StudioEventsPage } from './client/src/pages/studio/events';
      export { BeoRecord } from './client/src/components/beo/record/BeoRecord';
      export { useBeoRecordRoute } from './client/src/components/beo/record/useRecordRoute';
      export { useRecord } from './client/src/components/beo/record/RecordContext';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-record-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-record-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, focusManager, queryClient, AuthContext, BranchProvider, TooltipProvider, Toaster, StudioEventsPage, BeoRecord, useBeoRecordRoute, useRecord } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-000000001094";
const OTHER_PARK = "66666666-6666-4666-8666-000000001094";
const MILA = "11111111-1111-4111-8111-000000001094";
const LINA = "22222222-2222-4222-8222-000000001094";
const BARE = "77777777-7777-4777-8777-000000001094";
const NOT_YOURS = "99999999-9999-4999-8999-000000001094";
const USER = { id: "44444444-4444-4444-8444-000000001094", email: "zz-test-1094@example.com", fullName: "ZZ TEST One Zero Nine Four", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK, OTHER_PARK], mustChangePassword: false, phoneVerified: true };
const event = (id: string, branchId: string, title: string, over: Record<string, unknown> = {}) => ({
  id, tenantId: "t", branchId, eventType: "birthday", title, eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST child",
  bookingName: "ZZ TEST Family", parentName: null, whatsappPhoneRaw: null, numChildren: 12, numAdults: 10, programName: "", allergiesNotes: null, cakeNotes: "",
  specialRequests: "", totalValue: null, prepaymentAmount: 3000, prepaymentDate: "2099-11-23", prepaymentMethod: null, status: "upcoming", isArchived: false,
  createdAt: "2099-11-22T03:00:00.000Z", updatedAt: "2099-12-01T08:42:00.000Z", ...over,
});
let eventsUnavailable = false;
const EVENTS = [
  event(MILA, PARK, "ZZ TEST Mila turns 6"),
  event(LINA, OTHER_PARK, "ZZ TEST Lina turns 7"),
  event(BARE, PARK, "ZZ TEST Bare party"),
];
/** A party saved elsewhere meanwhile: what the server answers for it from then on. */
const savedElsewhere: Record<string, Record<string, unknown>> = {};
/** Whether the BEO names the inbox chat it was booked from (More's AI Fill reads that chat). */
let chatOnRecord = true;
const beoOf = (id: string) => {
  const e = { ...EVENTS.find((x) => x.id === id)!, ...(savedElsewhere[id] ?? {}) };
  const bare = id === BARE;
  return {
    ...e,
    kidTurningAge: 6, locationId: "loc-a", locationText: null, location: { name: "Party Room A" }, branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
    inboxConversationId: chatOnRecord ? "conv-1" : null, beoStepsDoneAt: "2099-11-30T00:00:00.000Z",
    partyHost: bare ? null : { assignedEmployeeId: "emp-a", updatedAt: "2099-11-30T00:00:00.000Z" },
    kitchenPlan: { foodRequired: true, menus: { adultsMode: "own", adultsDiffer: true, kids: [], adults: [] }, setMenuEnabled: false, updatedAt: "2099-12-01T08:42:00.000Z" },
    setupPlan: { setupRequired: true, setupResponsibleUserId: "user-a" },
    barPlan: null, billing: null, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [], partyDetails: null,
    packageSnapshot: { packageName: "ZZ TEST Gold Birthday", items: [] },
    oneDeposit: { amountThb: 3000, date: "2099-11-23" },
    partVersions: { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) },
    allergy: bare ? beoAllergyOf({}) : beoAllergyOf({ allergiesNotes: "One child is allergic to peanuts\nNo nuts at the kids' table" }),
  };
};
let recordParks: string[] = [];
/** When the POS was read: now, so the cell says the time alone ("From the POS at 15:42"). */
const READ_AT = new Date().toISOString();
const READ_CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(READ_AT));
type Asked = { method: string; path: string };
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  asked.push({ method, path });
  if (path === "/api/user") return json(USER);
  if (path === "/api/branches") return json([{ id: PARK, name: "ZZ TEST park", timezone: "Asia/Bangkok", operatorId: null, isActive: true }, { id: OTHER_PARK, name: "ZZ TEST other park", timezone: "Asia/Bangkok", operatorId: null, isActive: true }]);
  if (path === "/api/beo/record-view") return json({ parks: recordParks });
  if (path === "/api/admin/events") return eventsUnavailable ? json({}, 500) : json(EVENTS);
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Upcoming", value: "upcoming", color: "blue", sortOrder: 0, isDefault: true }]);
  if (path === "/api/events/activities/recent") {
    return json([{ id: MILA, title: "ZZ TEST Mila turns 6", eventType: "birthday", eventDate: "2099-12-12", status: "upcoming", branchId: PARK, description: "ZZ TEST BEO created", userName: "ZZ TEST", employeeNickname: null, updatedAt: "2099-12-01T08:42:00.000Z" }]);
  }
  const one = /^\/api\/admin\/events\/([^/]+)$/.exec(path);
  if (one) {
    const found = EVENTS.find((e) => e.id === one[1]);
    return found ? json(found) : json({ error: "Event not found" }, 404);
  }
  const beo = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(path);
  if (beo) {
    const known = EVENTS.some((e) => e.id === beo[1]);
    if (!known) return json({ error: "Event not found" }, 404);
    const rest = beo[2] ?? "";
    if (rest === "") return json(beoOf(beo[1]!));
    if (rest === "/till-billing") return json({ status: "ok", billing: quoteAnswer(beo[1]!), readAt: READ_AT });
    if (rest === "/deposit-request") return json({ status: "ok", readAt: "2099-12-01T08:42:00.000Z", answer: { eventId: beo[1], hasConversation: true, current: null, history: [] } });
    if (rest === "/billing" || rest === "/party-host") return json(null);
    // The inbox's AI Fill is not run in this check: the editor says so in its one line.
    if (rest === "/ai-fill/inbox") return json({ error: "ZZ TEST: AI Fill is not run in this check" }, 503);
    if (rest === "/timeline/built") return json({ steps: [], untimed: [] });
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
/** A key fact's label, value and sub-line. */
const cellWords = (id: string) => [".br-cell-label", ".br-cell-value", ".br-cell-sub"].map((sel) => textOf(byTestId(`beo-record-cell-${id}`)!.querySelector(sel)));
const auth = { user: USER, isLoading: false, error: null, loginMutation: {}, logoutMutation: {}, registerMutation: {} };
const Passthrough = ({ children }: { children: unknown }) => React.createElement("div", null, children);
const record = () => byTestId("beo-record");
/** The record has read its party: its header names it (while it reads, the header has no title). */
const recordRead = () => !!textOf(byTestId("beo-record-title"));
const sideSheetOpen = () => [...doc.querySelectorAll('[role="dialog"]')].some((d) => textOf(d.querySelector("h2.sr-only, .sr-only"))?.startsWith("BEO editor") || d.textContent?.includes("BEO editor"));

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
async function mount(address: string, parks: string[], shows = `card-event-${MILA}`) {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  recordParks = parks;
  opened.length = 0;
  asked.length = 0;
  queryClient.clear();
  dom.window.history.replaceState(null, "", address);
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
  await waitFor("the party on the page", () => !!byTestId(shows));
}
const pressCard = async (id: string) => {
  await act(async () => { byTestId(`card-event-${id}`)!.click(); });
  await settle();
};
const addressNow = () => `${dom.window.location.pathname}${dom.window.location.search}`;
const closeSideSheet = async () => {
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
};

await check("a failed events request replaces the empty board and retry reads the party again", async () => {
  eventsUnavailable = true;
  await mount("/studio/events/kanban", [], "events-list-error");
  assert.match(textOf(host)!, /The events list could not be read/);
  assert.doesNotMatch(textOf(host)!, /No events/);
  eventsUnavailable = false;
  await act(async () => { byTestId("events-list-error")!.querySelector("button")!.click(); });
  await waitFor("the recovered list", () => !!byTestId(`card-event-${MILA}`));
  assert.equal(byTestId("events-list-error"), null);
});

await check("the switch off: the card opens today's side sheet exactly as before, the address unchanged, never the record", async () => {
  await mount("/studio/events/kanban", []);
  const before = dom.window.history.length;
  await pressCard(MILA);
  await waitFor("the side-sheet editor", sideSheetOpen);
  assert.equal(record(), null, "no record");
  assert.equal(addressNow(), "/studio/events/kanban", "no ?beo= in the address");
  assert.equal(dom.window.history.length, before, "no history entry");
  assert.equal(asked.some((a) => a.path === "/api/beo/record-view"), true, "the switch was read");
  assert.equal(byTestId("beo-record-scrim"), null, "nothing of the record on the page");
  await closeSideSheet();
  assert.equal(sideSheetOpen(), false);
});

await check("the switch on for the party's park: the record opens with one history entry; header, key facts and parts read the party", async () => {
  await mount("/studio/events/kanban", [PARK]);
  const before = dom.window.history.length;
  await pressCard(MILA);
  await waitFor("the record", recordRead);
  await waitFor("the money read", () => textOf(byTestId("beo-record-cell-still"))?.includes("฿14,025") ?? false);
  assert.equal(addressNow(), `/studio/events/kanban?beo=${MILA}`);
  assert.equal(dom.window.history.length, before + 1, "one history entry");
  assert.equal(sideSheetOpen(), false, "the side sheet stays closed");
  assert.equal(textOf(byTestId("beo-record-title")), "ZZ TEST Mila turns 6");
  assert.equal(textOf(byTestId("beo-record-when")), "Sat 12 Dec 2099, 14:00–17:00");
  // SCRUM-1116: the status is a chip in its tone beside the kind of party. SCRUM-1200: an upcoming
  // birthday with a deposit paid reads its booking label, Confirmed.
  assert.match(textOf(byTestId("beo-record-status"))!, /^Birthday party Confirmed · Booked from the inbox, 22 Nov 2099 · Saved /);
  assert.deepEqual([textOf(byTestId("beo-record-state")), byTestId("beo-record-state")!.getAttribute("data-tone")], ["Confirmed", "green"]);
  assert.deepEqual(
    ["when", "guests", "allergy", "deposit", "still"].map((id) => cellWords(id)),
    [
      ["When", "Sat 12 Dec, 14:00–17:00", "Party Room A · 3 h"],
      ["Guests", "12 kids · 10 adults", "ZZ TEST Gold Birthday"],
      ["Allergy", "One child is allergic to peanuts", "No nuts at the kids' table"],
      ["Deposit", "฿3,000 paid", "23 Nov 2099 · recorded in the BEO"],
      ["Still to pay", "฿14,025", `From the POS at ${READ_CLOCK}`],
    ],
  );
  assert.equal(byTestId("beo-record-cell-allergy")!.getAttribute("data-state"), "recorded");
  // SCRUM-1116: each key fact a tile in its tone, with its words.
  assert.deepEqual(
    ["when", "guests", "allergy", "deposit", "still"].map((id) => byTestId(`beo-record-cell-${id}`)!.getAttribute("data-tone")),
    ["neutral", "neutral", "red", "green", "amber"],
  );
  assert.ok(byTestId("beo-record-cell-still")!.querySelector(".br-cell-tile.br-tone-amber .br-cell-icon"), "the tile and its icon");
  assert.equal(byTestId("beo-record-part-event")!.getAttribute("data-tone"), "green", "a complete part's ✓ is green");
  assert.deepEqual(
    ["event", "food", "programme", "notes", "money", "family"].map((p) => [byTestId(`beo-record-part-${p}`)!.getAttribute("data-marker"), byTestId(`beo-record-part-${p}`)!.getAttribute("aria-label")]),
    [["done", "Event, complete"], ["done", "Food & Drinks, complete"], ["done", "Programme, complete"], ["done", "Notes, complete"], ["none", "Money"], ["none", "Family links"]],
  );
  assert.equal(byTestId("beo-record-part-event")!.getAttribute("aria-current"), "true", "opens on Event when nothing is open");
  assert.ok(byTestId("beo-record-pane-event"));
  // A key fact shows its part.
  await act(async () => { byTestId("beo-record-cell-deposit")!.click(); });
  assert.ok(byTestId("beo-record-pane-money"));
  assert.equal(byTestId("beo-record-part-money")!.getAttribute("aria-current"), "true");
  // The look is the record's own: its tokens and fonts, served with the app.
  const style = record()!.querySelector("style")!.textContent!;
  assert.match(style, /--br-accent:#C04F15/);
  // SCRUM-1116: the tones beside the record's own style sheet.
  assert.ok([...record()!.querySelectorAll("style")].some((s) => /\.beo-rec \.br-tone-amber,\.beo-send \.br-tone-amber\{--br-t-fill:#FFF4DB/.test(s.textContent ?? "")), "the tones' style sheet");
  assert.match(style, /font-family:'BEO Prompt'.*url\('\/beo-record\/fonts\/prompt-600-latin\.woff2'\)/);
  assert.doesNotMatch(style, /fonts\.googleapis|gstatic/, "no outside font host");
  // Print opens the Staff BEO.
  await act(async () => { byTestId("beo-record-print")!.click(); });
  assert.deepEqual(opened, [`/api/events/${MILA}/beo/pdf`]);
});

await check("× closes the record and takes the history entry back", async () => {
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle();
  await waitFor("the record closed", () => record() === null);
  assert.equal(addressNow(), "/studio/events/kanban");
});

await check("the browser's Back closes the record, as Esc does", async () => {
  await pressCard(MILA);
  await waitFor("the record", recordRead);
  await act(async () => { dom.window.history.back(); });
  await settle();
  await waitFor("closed by Back", () => record() === null);
  assert.equal(addressNow(), "/studio/events/kanban");
  await pressCard(MILA);
  await waitFor("the record again", recordRead);
  await act(async () => { record()!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  await waitFor("closed by Esc", () => record() === null);
  assert.equal(addressNow(), "/studio/events/kanban");
});

await check("a park whose switch is off opens the side sheet though another park's is on", async () => {
  await pressCard(LINA);
  await waitFor("the side-sheet editor", sideSheetOpen);
  assert.equal(record(), null);
  assert.equal(addressNow(), "/studio/events/kanban");
  await closeSideSheet();
});

await check("a reload's address opens the right party's record and keeps ?beo; fill goes at once; closing takes ?beo off in place", async () => {
  await mount(`/studio/events/kanban?beo=${MILA}`, [PARK]);
  await waitFor("the record from the address", recordRead);
  assert.equal(record()!.getAttribute("data-event-id"), MILA);
  assert.equal(textOf(byTestId("beo-record-title")), "ZZ TEST Mila turns 6");
  assert.equal(addressNow(), `/studio/events/kanban?beo=${MILA}`);
  const before = dom.window.history.length;
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle();
  assert.equal(record(), null);
  assert.equal(addressNow(), "/studio/events/kanban");
  assert.equal(dom.window.history.length, before, "taken off in place: Back never reopens it");
  // The inbox's Create BEO (`fill=inbox`): fill is taken off at once, the record opens with
  // the same input as More, awaiting a choice.
  await mount(`/studio/events/kanban?beo=${MILA}&fill=inbox`, [PARK]);
  await waitFor("the record from the inbox's link", recordRead);
  assert.equal(addressNow(), `/studio/events/kanban?beo=${MILA}`);
  await waitFor("the record AI Fill input", () => !!byTestId("textarea-ai-fill-beo"));
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  await waitFor("the editor closed", () => !byTestId("textarea-ai-fill-beo"));
  assert.ok(record(), "the record stays");
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle();
  assert.equal(addressNow(), "/studio/events/kanban");
});

await check("a party this person may not see: 'This party is not available to you' with Back; switch off everywhere: 'Event not found' as before", async () => {
  await mount(`/studio/events/kanban?beo=${NOT_YOURS}`, [PARK]);
  await waitFor("the not-yours state", () => !!byTestId("beo-record-not-yours"));
  assert.equal(textOf(byTestId("beo-record-not-yours")!.querySelector("h2")), "This party is not available to you");
  assert.equal(textOf(byTestId("beo-record-back")), "Back");
  assert.equal(asked.some((a) => a.path.startsWith(`/api/events/${NOT_YOURS}/beo/`)), false, "nothing else of it is asked");
  await act(async () => { byTestId("beo-record-back")!.click(); });
  await settle();
  assert.equal(record(), null);
  assert.equal(addressNow(), "/studio/events/kanban");
  await mount(`/studio/events/kanban?beo=${NOT_YOURS}&fill=inbox`, []);
  await waitFor("today's toast", () => (doc.body.textContent ?? "").includes("Event not found"));
  assert.equal(record(), null);
  assert.equal(addressNow(), "/studio/events/kanban", "both parameters off at once, as before");
});

await check("markers follow the data: no allergy and no host open on Event with '1 open'; Food & Drinks '1 open'; the allergy cell amber (SCRUM-1116), never green", async () => {
  await mount("/studio/events/kanban", [PARK]);
  await pressCard(BARE);
  await waitFor("the record", recordRead);
  await waitFor("the markers", () => byTestId("beo-record-part-event")?.getAttribute("data-marker") === "open");
  assert.equal(byTestId("beo-record-part-event")!.getAttribute("aria-label"), "Event, 1 open item");
  assert.equal(byTestId("beo-record-part-food")!.getAttribute("aria-label"), "Food & Drinks, 1 open item");
  assert.match(textOf(byTestId("beo-record-part-food"))!, /1 open$/);
  assert.equal(byTestId("beo-record-part-event")!.getAttribute("aria-current"), "true", "the first part with a mark");
  assert.equal(byTestId("beo-record-cell-allergy")!.getAttribute("data-state"), "none_recorded");
  assert.equal(byTestId("beo-record-cell-allergy")!.getAttribute("data-tone"), "amber");
  assert.equal(byTestId("beo-record-part-food")!.getAttribute("data-tone"), "amber", "'1 open' is an amber pill");
  assert.deepEqual(cellWords("allergy"), ["Allergy", "Not recorded", "Ask the family"]);
  assert.doesNotMatch(record()!.textContent ?? "", /all clear/i);
});

/** More's "Edit in the older BEO form": today's side-sheet editor over the record (R9). */
async function openOlderForm() {
  const trigger = byTestId("beo-record-more")!;
  await act(async () => {
    trigger.dispatchEvent(new PointerEventStub("pointerdown", { bubbles: true, button: 0 }));
    trigger.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  await settle();
  await waitFor("the More menu", () => !!byTestId("beo-record-more-older-form"));
  await act(async () => { byTestId("beo-record-more-older-form")!.click(); });
  await settle();
}

await check("today's side-sheet editor opens over the record from More (R9), every part's Edit opening its own window; the record stays underneath", async () => {
  // Every part with an Edit has its window now (SCRUM-1095; the Programme's, SCRUM-1096 D4): today's
  // side sheet is reached from More's "Edit in the older BEO form" until K4.
  await act(async () => { byTestId("beo-record-part-programme")!.click(); });
  await settle(2);
  await act(async () => { byTestId("beo-record-edit-programme")!.click(); });
  await settle();
  await waitFor("the Programme's own window", () => !!byTestId("beo-window-programme") || !!byTestId("beo-window-programme-reading"));
  assert.equal(byTestId("beo-record-older-form"), null, "never the side sheet from a part's Edit");
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  await waitFor("the window closed", () => !byTestId("beo-window-programme") && !byTestId("beo-window-programme-reading"));
  await openOlderForm();
  await waitFor("the older form over the record", () => !!byTestId("beo-record-older-form"));
  assert.ok(record(), "the record stays");
  assert.equal(addressNow(), `/studio/events/kanban?beo=${BARE}`);
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  await waitFor("the older form closed", () => !byTestId("beo-record-older-form"));
  assert.ok(record(), "Esc closed the side sheet only");
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle();
  assert.equal(record(), null);
});

await check("More opens AI Fill on the record without a read, with an explicit chat choice only for a linked party", async () => {
  const pressAiFill = async () => {
    const trigger = byTestId("beo-record-more")!;
    await act(async () => {
      trigger.dispatchEvent(new PointerEventStub("pointerdown", { bubbles: true, button: 0 }));
      trigger.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    });
    await settle();
    await waitFor("More's AI Fill", () => !!byTestId("beo-record-more-ai-fill"));
    await act(async () => { byTestId("beo-record-more-ai-fill")!.click(); });
    await settle();
    await waitFor("the paste box", () => !!byTestId("textarea-ai-fill-beo"));
  };
  const writes = () => asked.filter((a) => a.method !== "GET").map((a) => `${a.method} ${a.path}`);
  const closeAll = async () => {
    for (let i = 0; i < 3 && (byTestId("beo-record-older-form") || record()); i++) {
      await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
      await settle();
    }
    if (record()) {
      await act(async () => { byTestId("beo-record-close")!.click(); });
      await settle();
    }
  };
  await pressCard(MILA);
  await waitFor("the record", recordRead);
  asked.length = 0;
  await pressAiFill();
  assert.equal(byTestId("beo-record-older-form"), null);
  assert.deepEqual(writes(), []);
  assert.equal((byTestId("button-ai-parse-beo") as HTMLButtonElement).disabled, true);
  await act(async () => { byTestId("button-ai-read-chat")!.click(); });
  await waitFor("AI Fill reading the chat", () => writes().includes(`POST /api/events/${MILA}/beo/ai-fill/inbox`));
  assert.ok(record(), "the record stays underneath");
  assert.deepEqual(writes(), [`POST /api/events/${MILA}/beo/ai-fill/inbox`], "only the chat's reading; nothing saved");
  await closeAll();
  chatOnRecord = false;
  try {
    queryClient.clear();
    await pressCard(MILA);
    await waitFor("the record", recordRead);
    asked.length = 0;
    await pressAiFill();
    await waitFor("AI Fill's paste box", () => !!byTestId("textarea-ai-fill-beo"));
    assert.equal(byTestId("button-ai-read-chat"), null);
    assert.deepEqual(writes(), [], "no chat to read; nothing saved");
    await closeAll();
  } finally {
    chatOnRecord = true;
    queryClient.clear();
  }
});

await check("today's editor over the record keeps what is typed: the BEO is not read again under it when the window comes back; the record reads it afresh once the sheet closes", async () => {
  // Today's editor reads the BEO under the record's own key and fills its whole form again from
  // every new read (beo-event-editor.tsx). The record reads afresh when the window comes back; under
  // the editor that read would wipe what was typed and not saved, once the party changed elsewhere.
  const reads = () => asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`).length;
  // The editor's title is a text that opens for typing when pressed, and keeps what Enter commits.
  const titleShown = () => textOf(byTestId("input-event-title"));
  const comeBack = async () => {
    await act(async () => { focusManager.setFocused(false); focusManager.setFocused(true); });
    await settle();
  };
  await pressCard(MILA);
  await waitFor("the record", recordRead);
  // Today's editor over the record (R9), from More's "Edit in the older BEO form".
  await openOlderForm();
  await waitFor("the older form filled from the read", () => titleShown() === "ZZ TEST Mila turns 6");
  await act(async () => { byTestId("input-event-title")!.click(); });
  await settle(2);
  await act(async () => {
    const box = byTestId("input-event-title") as HTMLInputElement;
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, "value")!.set!.call(box, "ZZ TEST typed, not saved yet");
    box.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  });
  await act(async () => { byTestId("input-event-title")!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await settle(2);
  assert.equal(titleShown(), "ZZ TEST typed, not saved yet");
  const before = reads();
  savedElsewhere[MILA] = { title: "ZZ TEST Mila turns 6, saved elsewhere" };
  try {
    await comeBack();
    assert.equal(reads(), before, "the BEO is not read again under today's editor");
    assert.equal(titleShown(), "ZZ TEST typed, not saved yet", "what was typed and not saved stays");
    // The sheet closes, nothing saved: the record reads the party afresh.
    await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await settle();
    await waitFor("the older form closed", () => !byTestId("beo-record-older-form"));
    await waitFor("the record read afresh", () => textOf(byTestId("beo-record-title")) === "ZZ TEST Mila turns 6, saved elsewhere");
  } finally {
    delete savedElsewhere[MILA];
  }
  // With no sheet over it the record is live again: the window coming back reads the party.
  const live = reads();
  await comeBack();
  await waitFor("read when the window comes back", () => reads() > live);
  await waitFor("the party as stored", () => textOf(byTestId("beo-record-title")) === "ZZ TEST Mila turns 6");
  await act(async () => { focusManager.setFocused(undefined); });
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle();
  assert.equal(record(), null);
});

await check("the More menu reaches today's editor, the kitchen sheet, the PDF and the Day-of view; no Open in POS (D35)", async () => {
  await pressCard(MILA);
  await waitFor("the record", recordRead);
  const trigger = byTestId("beo-record-more")!;
  await act(async () => {
    trigger.dispatchEvent(new PointerEventStub("pointerdown", { bubbles: true, button: 0 }));
    trigger.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  await settle();
  await waitFor("the More menu", () => !!byTestId("beo-record-more-menu"));
  // SCRUM-1095 (story C): Rename, Change park and Archive… close the menu for a manager (beo-record-actions-ui.check.ts holds them).
  assert.deepEqual([...byTestId("beo-record-more-menu")!.querySelectorAll('[role="menuitem"]')].map((el) => textOf(el)), ["AI Fill", "Edit in the older BEO form", "Print the kitchen sheet", "Download PDF", "Day-of view", "Rename", "Change park · ZZ TEST park", "Archive…"]);
  assert.doesNotMatch(byTestId("beo-record-more-menu")!.textContent ?? "", /Open in POS/);
  // SCRUM-1098 (F3): the kitchen sheet opens in a new tab, as Print opens the Staff BEO.
  opened.length = 0;
  await act(async () => { byTestId("beo-record-more-kitchen-sheet")!.click(); });
  await settle();
  assert.deepEqual(opened, [`/api/events/${MILA}/beo/kitchen-pdf`]);
  await act(async () => {
    trigger.dispatchEvent(new PointerEventStub("pointerdown", { bubbles: true, button: 0 }));
    trigger.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  });
  await settle();
  await waitFor("the More menu again", () => !!byTestId("beo-record-more-menu"));
  await act(async () => { byTestId("beo-record-more-older-form")!.click(); });
  await settle();
  await waitFor("the older form", () => !!byTestId("beo-record-older-form"));
  await act(async () => { doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle();
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle();
  assert.equal(record(), null);
});

await check("Edit Event's 'Edit BEO' opens the record where the switch is on", async () => {
  // Recent Updates opens Edit Event with the event's own values (SCRUM-978).
  await waitFor("the Recent Updates row", () => !!byTestId(`events-activity-${MILA}`));
  await act(async () => { byTestId(`events-activity-${MILA}`)!.click(); });
  await waitFor("Edit Event", () => !!byTestId("button-open-beo-from-edit"));
  await act(async () => { byTestId("button-open-beo-from-edit")!.click(); });
  await settle();
  await waitFor("the record", recordRead);
  assert.equal(byTestId("button-open-beo-from-edit"), null, "Edit Event closed");
  assert.equal(addressNow(), `/studio/events/kanban?beo=${MILA}`);
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle();
});

await check("the calendar preview says 'Open BEO' where the switch is on and opens the record; elsewhere 'Open Full Details' as before", async () => {
  await mount("/studio/events/calendar/2099-12", [PARK], `calendar-event-${MILA}`);
  for (const [id, words, opens] of [[MILA, "Open BEO", "record"], [LINA, "Open Full Details", "sheet"]] as const) {
    await waitFor(`the calendar chip ${id}`, () => !!byTestId(`calendar-event-${id}`));
    await act(async () => { byTestId(`calendar-event-${id}`)!.click(); });
    await waitFor("the preview", () => !!byTestId("button-open-full-editor"));
    assert.equal(textOf(byTestId("button-open-full-editor")), words);
    await act(async () => { byTestId("button-open-full-editor")!.click(); });
    await settle();
    if (opens === "record") {
      await waitFor("the record", recordRead);
      assert.equal(addressNow(), `/studio/events/calendar/2099-12?beo=${MILA}`);
      await act(async () => { byTestId("beo-record-close")!.click(); });
      await settle();
      assert.equal(addressNow(), "/studio/events/calendar/2099-12");
    } else {
      await waitFor("the side-sheet editor", sideSheetOpen);
      assert.equal(record(), null);
      await closeSideSheet();
    }
  }
});

await check("the leave question: a window's unsaved draft reads 'Changed'; ×, Esc and Back ask first; Stay, Close without saving, Save and close", async () => {
  // A pane standing in for story C's window: it reports a draft as a window will (RecordContext.setDraft).
  let saved = 0;
  const DraftPane = () => {
    const r = useRecord();
    return React.createElement("button", { type: "button", "data-testid": "zz-draft", onClick: () => r.setDraft("notes", { save: async () => { saved += 1; return true; } }) }, "ZZ TEST change a note");
  };
  const Host = () => {
    const route = useBeoRecordRoute();
    const { open } = route;
    // Opened once, as a card press opens it (`open` keeps its identity).
    React.useEffect(() => { open(MILA); }, [open]);
    return route.eventId
      ? React.createElement(BeoRecord, { eventId: route.eventId, onClose: route.close, setGuard: route.setGuard, panes: { event: DraftPane } })
      : React.createElement("p", { "data-testid": "zz-closed" }, "closed");
  };
  const mountHost = async () => {
    if (root) await act(async () => { root!.unmount(); });
    host?.remove();
    queryClient.clear();
    dom.window.history.replaceState(null, "", "/studio/events/kanban");
    host = doc.createElement("div");
    doc.body.appendChild(host);
    root = createRoot(host);
    await act(async () => {
      root!.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, React.createElement(Host))));
    });
    await waitFor("the record", recordRead);
    await waitFor("the stand-in window", () => !!byTestId("zz-draft"));
    await act(async () => { byTestId("zz-draft")!.click(); });
    await settle(2);
  };
  const asking = () => !!byTestId("beo-record-leave-question");

  await mountHost();
  assert.equal(addressNow(), `/studio/events/kanban?beo=${MILA}`);
  assert.equal(byTestId("beo-record-part-notes")!.getAttribute("data-marker"), "changed");
  assert.match(textOf(byTestId("beo-record-part-notes"))!, /Changed$/);
  assert.match(textOf(byTestId("beo-record-status"))!, /Unsaved changes$/);
  // ×: asked; Stay keeps everything.
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle(2);
  assert.equal(asking(), true);
  assert.equal(textOf(byTestId("beo-record-leave-question")!.querySelector("h2")), "Leave with unsaved changes?");
  await act(async () => { byTestId("beo-record-leave-stay")!.click(); });
  await settle(2);
  assert.equal(asking(), false);
  assert.ok(record(), "Stay: the record stays");
  // Esc: asked too.
  await act(async () => { record()!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
  await settle(2);
  assert.equal(asking(), true, "Esc asks");
  await act(async () => { byTestId("beo-record-leave-stay")!.click(); });
  await settle(2);
  // Back: the address is put back and the question asked; Close without saving closes.
  await act(async () => { dom.window.history.back(); });
  await settle();
  await waitFor("the question after Back", asking);
  assert.equal(addressNow(), `/studio/events/kanban?beo=${MILA}`, "the address names the party again");
  assert.ok(record());
  await act(async () => { byTestId("beo-record-leave-discard")!.click(); });
  await settle();
  await waitFor("closed without saving", () => !!byTestId("zz-closed"));
  assert.equal(addressNow(), "/studio/events/kanban");
  assert.equal(saved, 0, "nothing saved");
  // Save and close: the window's Save runs, then the record closes.
  await mountHost();
  await act(async () => { byTestId("beo-record-close")!.click(); });
  await settle(2);
  await act(async () => { byTestId("beo-record-leave-save")!.click(); });
  await settle();
  await waitFor("saved and closed", () => !!byTestId("zz-closed"));
  assert.equal(saved, 1);
  assert.equal(addressNow(), "/studio/events/kanban");
});

if (root) await act(async () => { root!.unmount(); });
console.log(`beo-record-ui.check: ${checks} checks passed`);
process.exit(checks === 16 ? 0 : 1);
