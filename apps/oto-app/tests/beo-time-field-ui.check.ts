// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record, its edit windows and a new party's
// steps under jsdom with React, react-query and Radix as the app builds them.
//
// SCRUM-1136: a time picker on every time field of the record's windows and steps
// (client/src/components/beo/record/windows/TimeField.tsx). For each kind of box, a choice in the
// picker is the same event as typing that time and leaving the box:
//
//   1. Food & Drinks' served time: the clock button inside the box opens the panel in the window (the
//      box's focus never does); 24 hours 00 to 23 and minutes in 5-minute steps under the device's
//      12-hour language; the value marked; an hour keeps it open and changes nothing; a minute sets
//      the time, closes it and gives the focus back to the box; the record says "Changed", the device
//      keeps the same draft and the Save sends the same body as typing "1500" and leaving the box; a
//      409 "Changed by" then "Load the newest" says the same as for typing;
//   2. typing still works with the picker closed: focus, typing and leaving never open it; a time
//      typed is written as HH:MM on leaving; a wrong one is marked; the box keeps its input, id,
//      data-testid, aria-label and placeholder, the clock button beside it in the box;
//   3. Clear only where the field may stay empty (a served time, an activity's time; never the slips
//      time, the start, a row the BEO makes, the new moment's time), and it sends what emptying the box
//      sends; Escape closes the panel with no change and the window only on a second press; a press
//      outside closes it with no change;
//   4. the keyboard: the button opens it on the marked hour, the arrows move, Enter on an hour keeps
//      it open and goes to the minutes, Enter on a minute sets the time, Tab stays in the panel, the
//      focus comes back to the box;
//   5. a typed 14:47 is kept: its hour marked, no minute marked, nothing changed until a choice; a
//      dish's own "Serve at" picked sends what typing it does; an empty one opens at the menu's hour;
//   6. the Event window: the start picked asks "Move the whole plan by +60 min?" once, as typing does,
//      and Move all and the Save are the same; the end may be cleared, the start may not; an empty end
//      opens at the start's hour;
//   7. the Programme window: a row's time picked moves the row once and sends what typing and leaving
//      sends; a row the BEO makes has no Clear, an activity's time has; the new moment's time picked
//      makes the same-moment offer as typing it;
//   8. a new party's step: the panel is drawn inside the record, and Next saves what typing saves;
//   9. by pointer: a tap on the box opens the picker without the keypad (the box takes no focus; the
//      focus goes to the clock button after a choice); a tap while it is open types; a mouse press on
//      the box never opens it;
//  10. the window's body scrolled while the panel is open: it stays with its box while the box shows,
//      and closes with no change once the box has left the body's view; its own columns scroll freely.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-time-field-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
import { buildBeoProgramme, type BeoProgrammeSource } from "../shared/beoProgramme";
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
// The device's language is a 12-hour one (en-US): the picker still reads 00 to 23.
assert.equal(dom.window.navigator.language, "en-US");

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
const compiled = new Module(APP + "tests/beo-time-field-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-time-field-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord, useBeoRecordRoute, windowDraftKey } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-000000001136";
const MILA = "11111111-1111-4111-8111-000000001136";
const MAGIC = "a1a1a1a1-0000-4000-8000-000000001136";
const USER = { id: "44444444-4444-4444-8444-000000001136", email: "zz-test-1136@example.com", fullName: "ZZ TEST One One Three Six", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const EVENT = {
  id: MILA, tenantId: "t", branchId: PARK, eventType: "birthday", title: "ZZ TEST Mila turns 6", eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila",
  bookingName: "ZZ TEST Family", parentName: null, numChildren: 12, numAdults: 10, programName: "", cakeNotes: "",
  totalValue: null, prepaymentAmount: 0, prepaymentDate: null, prepaymentMethod: null, status: "upcoming", isArchived: false,
  createdAt: "2099-11-22T03:00:00.000Z", updatedAt: "2099-12-01T08:42:00.000Z",
};
const margherita = { id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2, productCode: "ZZ-PIZ-1", source: "additional", chargeApproved: true, included: false, price: 220 };
const padThai = { id: "zz-a1", itemName: "ZZ TEST Pad Thai", quantity: 4, productCode: "ZZ-PAD-1", source: "additional", chargeApproved: true, included: false, price: 180 };
const lemonade = { id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6, productCode: "ZZ-LEM-1", chargeApproved: true, included: false, price: 60 };
const source = (): BeoProgrammeSource => ({
  startTime: "14:00",
  endTime: "17:00",
  suppressedSources: [],
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", responsibleId: "e-1", responsibleType: "employee" } },
  kitchenPlan: {
    foodRequired: true, setMenuEnabled: false, cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles", cakeQuantity: 1,
    menus: { adultsMode: "own", adultsDiffer: true, kidsFoodTime: "14:45", adultsFoodTime: "15:30", kids: [margherita], adults: [padThai] },
  },
  barPlan: { serviceTime: "14:30", items: [lemonade] },
  activities: [{ id: MAGIC, customName: "Magician", startTime: "15:00", notes: null, outsideCompany: false, people: [], peopleEntries: [] }],
  rows: [],
  stepWords: [],
  billedShows: [],
});
let stepsDone: string | null = "2099-11-30T00:00:00.000Z";
let versions = { ...V };
/** The next answer of a part's route, when a check sets one (taken once). */
const answers: Record<string, ((body: Record<string, unknown>) => Response) | undefined> = {};
const beoOf = () => {
  const s = source();
  return {
    ...EVENT,
    kidTurningAge: 6, locationId: null, locationText: "ZZ TEST Party Room 2", location: null, branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
    inboxConversationId: null, beoStepsDoneAt: stepsDone, decoration: "",
    partyHost: { assignmentMode: "INDIVIDUAL", assignedEmployeeId: "e-1", assignedEmployeeName: "ZZ Host A", updatedAt: "2099-11-30T00:00:00.000Z" },
    kitchenPlan: s.kitchenPlan, setupPlan: s.setupPlan, barPlan: s.barPlan,
    billing: null, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [], partyDetails: null,
    packageSnapshot: { templateId: "p-1", packageName: "ZZ TEST Gold Birthday", kidsIncluded: 12, adultsIncluded: 4, slipsTime: "11:00", items: [] },
    oneDeposit: { amountThb: 0, date: null },
    partVersions: { ...versions },
    allergy: beoAllergyOf({ allergiesNotes: "One child allergic to peanuts" }),
  };
};
const programmeAnswer = () => ({ version: versions.programme, partVersions: { ...versions }, programme: buildBeoProgramme(source()) });
type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const saved = (part: string) => {
  versions = { ...versions, [part]: part[0]!.repeat(1) + "9".repeat(63) };
  return { part, version: versions[part as keyof typeof versions], partVersions: versions, changed: ["x"], additionalBilling: null, paidLinesKept: [] };
};
g.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://localhost");
  assert.equal(url.origin, "http://localhost", "the screens ask only their own server");
  const method = init?.method ?? "GET";
  const path = url.pathname;
  const body = typeof init?.body === "string" ? JSON.parse(init.body) : null;
  asked.push({ method, path, body });
  if (path === "/api/user") return json(USER);
  if (path === "/api/branches") return json([{ id: PARK, name: "ZZ TEST park", timezone: "Asia/Bangkok", operatorId: null, isActive: true }]);
  if (path === "/api/beo/record-view") return json({ parks: [PARK] });
  if (path === "/api/admin/events") return json([EVENT]);
  if (path === "/api/admin/event-statuses") return json([{ id: "s1", name: "Upcoming", value: "upcoming", color: "blue", sortOrder: 0, isDefault: true }]);
  if (path === "/api/beo/till-menu") return json({ parks: [{ parkId: PARK, parkName: "ZZ TEST park", status: "ok", message: null, items: [], readAt: "2099-12-01T08:00:00.000Z" }] });
  if (path === "/api/beo/party-hosts") return json({ source: "employee", items: [{ id: "e-1", fullName: "ZZ TEST Host A", nickname: "ZZ Host A" }] });
  if (path === "/api/beo/roles") return json([{ id: "role-anim", name: "ZZ TEST Animator" }]);
  if (path === "/api/departments") return json([{ id: "d-1", name: "ZZ TEST Kitchen" }]);
  const beo = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(path);
  if (beo) {
    const rest = beo[2] ?? "";
    if (rest === "" && method === "GET") return json(beoOf());
    for (const part of ["food", "event"] as const) {
      if (rest === `/parts/${part}` && method === "PUT") {
        const next = answers[part];
        answers[part] = undefined;
        if (next) return next(body as Record<string, unknown>);
        return json(saved(part));
      }
    }
    if (rest === "/programme" && method === "GET") return json(programmeAnswer());
    if (rest === "/programme" && method === "PUT") return json({ ...saved("programme"), programme: programmeAnswer().programme });
    if (rest === "/steps" && method === "GET") return json({ open: stepsDone === null, beoStepsDoneAt: stepsDone, saved: [] });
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
const box = (id: string, within: ParentNode = doc) => {
  const el = byTestId(id, within) as HTMLInputElement | null;
  assert.ok(el, `no ${id}`);
  assert.equal(el!.tagName, "INPUT", `${id} is still the input itself`);
  return el!;
};
const setValue = async (el: HTMLElement, value: string) => {
  await act(async () => {
    const proto = el instanceof dom.window.HTMLSelectElement ? dom.window.HTMLSelectElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
    el.dispatchEvent(new dom.window.Event(el instanceof dom.window.HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
  await settle(2);
};
/** Typed and left, as a person does: the focus in, the typing, the focus out. */
const typeAndLeave = async (el: HTMLInputElement, value: string) => {
  await act(async () => { el.focus(); });
  await setValue(el, value);
  await act(async () => { el.blur(); });
  await settle(2);
};
const click = async (el: HTMLElement | null, what: string) => {
  assert.ok(el, `no ${what}`);
  await act(async () => { el!.click(); });
  await settle(3);
};
const press = async (id: string, within: ParentNode = doc) => click(byTestId(id, within), id);
const key = async (el: Element | null, keyName: string, opts: { shiftKey?: boolean } = {}) => {
  assert.ok(el, `no element for ${keyName}`);
  await act(async () => { el!.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: keyName, bubbles: true, cancelable: true, ...opts })); });
  await settle(2);
};
/** Enter on a button, as a browser does: the key, then the button's own click. */
const enterOn = async (el: HTMLElement | null) => {
  await key(el, "Enter");
  await click(el, "the focused button");
};
const pointerDown = async (el: Element, pointerType: "mouse" | "touch") => {
  await act(async () => { el.dispatchEvent(Object.assign(new PointerEventStub("pointerdown", { bubbles: true, cancelable: true }), { pointerType })); });
  await settle(2);
};
const touch = (el: Element, type: "touchstart" | "touchend", at = { clientX: 20, clientY: 20 }) => {
  const ev = new dom.window.Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(ev, "touches", { value: type === "touchstart" ? [at] : [] });
  Object.defineProperty(ev, "changedTouches", { value: [at] });
  return ev;
};
/** A tap with a finger on an element; answers whether the page kept the tap's own default (focus, keypad). */
const tap = async (el: Element): Promise<boolean> => {
  let kept = true;
  await act(async () => {
    el.dispatchEvent(touch(el, "touchstart"));
    const end = touch(el, "touchend");
    el.dispatchEvent(end);
    kept = !end.defaultPrevented;
  });
  await settle(3);
  return kept;
};

/** The open picker (one at a time). */
const panel = () => doc.querySelector('[data-testid$="-panel"].br-tp') as HTMLElement | null;
const hourOption = (hh: string) => panel()!.querySelector(`[data-testid="tp-hour"][data-value="${hh}"]`) as HTMLElement | null;
const minuteOption = (mm: string) => panel()!.querySelector(`[data-testid="tp-minute"][data-value="${mm}"]`) as HTMLElement | null;
const marked = (testId: "tp-hour" | "tp-minute") => [...panel()!.querySelectorAll(`[data-testid="${testId}"][aria-selected="true"]`)].map((el) => el.getAttribute("data-value"));
const openPicker = async (id: string, within: ParentNode = doc) => {
  await press(`${id}-pick`, within);
  await waitFor(`the picker of ${id}`, () => !!panel());
};
/** A time chosen in the picker: the hour, then the minute. */
const pick = async (id: string, clock: string, within: ParentNode = doc) => {
  await openPicker(id, within);
  const [hh, mm] = clock.split(":") as [string, string];
  await click(hourOption(hh), `the hour ${hh}`);
  assert.ok(panel(), "an hour keeps the panel open");
  await click(minuteOption(mm), `the minute ${mm}`);
  await waitFor("the picker closed", () => !panel());
  await settle(2);
};

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
const reset = (opts: { steps?: boolean } = {}) => {
  stepsDone = opts.steps ? null : "2099-11-30T00:00:00.000Z";
  versions = { ...V };
  for (const k of Object.keys(answers)) answers[k] = undefined;
  asked.length = 0;
};
async function unmount() {
  if (root) await act(async () => { root!.unmount(); });
  host?.remove();
  root = null;
}
/** The record opened on the party (`steps`: a new party's steps, as a manager on a computer sees them). */
async function mountRecord(steps = false) {
  await unmount();
  queryClient.clear();
  dom.window.localStorage.clear();
  dom.window.history.replaceState(null, "", "/studio/events/kanban");
  const Host = () => {
    const route = useBeoRecordRoute();
    const { open } = route;
    React.useEffect(() => { open(MILA); }, [open]);
    return route.eventId ? React.createElement(BeoRecord, { eventId: route.eventId, onClose: route.close, setGuard: route.setGuard, recordOnly: !steps }) : null;
  };
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, React.createElement(Host))));
  });
  if (steps) await waitFor("the steps", () => !!byTestId("beo-steps") && !!byTestId("ew-start"));
  else await waitFor("the record", () => !!textOf(byTestId("beo-record-title")));
}
const windowOf = (part: string) => byTestId(`beo-window-${part}`);
async function openWindow(part: "food" | "event" | "programme") {
  await press(`beo-record-part-${part}`);
  await waitFor(`the ${part} part`, () => !!byTestId(`beo-record-edit-${part}`));
  await press(`beo-record-edit-${part}`);
  await waitFor(`the ${part} window`, () => !!windowOf(part));
  if (part === "food") await waitFor("the POS's money read", () => asked.some((a) => a.path.endsWith("/till-billing")));
  if (part === "programme") await waitFor("the list", () => !!byTestId("pw-rows") && (byTestId("pw-add-who") as HTMLSelectElement | null)?.querySelectorAll("option").length === 4);
  await settle(4);
}
const saves = (part: "food" | "event" | "programme") => asked.filter((a) => a.method === "PUT" && a.path === `/api/events/${MILA}/beo/${part === "programme" ? "programme" : `parts/${part}`}`).map((a) => a.body);
const storedDraft = (part: "food" | "event" | "programme") => {
  const raw = dom.window.localStorage.getItem(windowDraftKey(USER.id, MILA, part));
  return raw ? (JSON.parse(raw) as { draft: unknown }).draft : null;
};
/** One window opened afresh, a change made in it, saved: what the device kept before the Save and what the Save sent. */
async function run(part: "food" | "event" | "programme", change: () => Promise<void>) {
  reset();
  await mountRecord();
  await openWindow(part);
  await change();
  const draft = storedDraft(part);
  const marker = textOf(byTestId(`beo-record-part-${part}`));
  await press("beo-window-save");
  await waitFor("the window closed", () => !windowOf(part));
  return { draft, marker, bodies: saves(part) };
}
const rowOf = (rowKey: string) => (windowOf("programme") ?? doc).querySelector(`[data-testid="pw-row"][data-key="${rowKey}"]`) as HTMLElement | null;

await check("1. Food & Drinks' served time: the clock button opens the panel in the window (the box's focus never does); 24-hour; the value marked; an hour keeps it open; a minute sets it, closes it, the focus back on the box; the same draft, mark and Save as typing it; a 409's Load the newest says the same", async () => {
  const typed = await run("food", async () => {
    await typeAndLeave(box("fw-kids-time"), "1500");
    assert.equal(box("fw-kids-time").value, "15:00");
  });
  const picked = await run("food", async () => {
    const input = box("fw-kids-time");
    await act(async () => { input.focus(); });
    await settle(2);
    assert.equal(panel(), null, "the box's focus opens nothing");
    // The clock button sits inside the box, after the input.
    assert.equal(input.parentElement!.classList.contains("br-tf"), true);
    assert.equal(input.nextElementSibling, byTestId("fw-kids-time-pick"));
    assert.equal(byTestId("fw-kids-time-pick")!.getAttribute("aria-label"), "Pick a time: Kids' menu served at");
    await openPicker("fw-kids-time");
    assert.ok(panel()!.closest('[data-testid="beo-window-food"]'), "drawn inside the window, above its body and footer");
    assert.deepEqual(allByTestId("tp-hour", panel()!).map(textOf), ["00", "01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11", "12", "13", "14", "15", "16", "17", "18", "19", "20", "21", "22", "23"], "24-hour under a 12-hour language");
    assert.deepEqual(allByTestId("tp-minute", panel()!).map(textOf), ["00", "05", "10", "15", "20", "25", "30", "35", "40", "45", "50", "55"]);
    assert.equal(/AM|PM/i.test(textOf(panel())!), false);
    assert.deepEqual([marked("tp-hour"), marked("tp-minute")], [["14"], ["45"]], "the value 14:45 marked");
    assert.equal(doc.activeElement, hourOption("14"), "the focus on the marked hour");
    const before = asked.length;
    await click(hourOption("15"), "the hour 15");
    assert.ok(panel(), "an hour keeps the panel open");
    assert.deepEqual(marked("tp-hour"), ["15"]);
    assert.equal(box("fw-kids-time").value, "14:45", "an hour sets nothing");
    assert.equal(asked.length, before, "nothing sent");
    await click(minuteOption("00"), "the minute 00");
    await waitFor("the picker closed", () => !panel());
    await settle(2);
    assert.equal(box("fw-kids-time").value, "15:00");
    assert.equal(doc.activeElement, box("fw-kids-time"), "the focus back on the box");
  });
  assert.deepEqual(picked.draft, typed.draft, "the device keeps the same draft");
  assert.equal(picked.marker, typed.marker, "the record marks it the same");
  assert.match(picked.marker!, /Changed/);
  assert.deepEqual(picked.bodies, typed.bodies, "the same Save");
  assert.equal(picked.bodies.length, 1);
  // A Save refused because another person changed the part: Load the newest puts the same change back, in the same words.
  const refused = async (change: () => Promise<void>) => {
    reset();
    await mountRecord();
    await openWindow("food");
    await change();
    answers.food = () => json({ error: "Changed by ZZ TEST Host B at 15:40", code: "BEO_PART_CHANGED", part: "food" }, 409);
    await press("beo-window-save");
    await waitFor("the refusal", () => /Changed by ZZ TEST Host B/.test(textOf(byTestId("beo-window-banner")) ?? ""));
    const refusal = textOf(byTestId("beo-window-banner"));
    await press("beo-window-load-newest");
    await waitFor("the newest loaded", () => /your changes on top/.test(textOf(byTestId("beo-window-banner")) ?? ""));
    return [refusal, textOf(byTestId("beo-window-banner")), box("fw-kids-time").value];
  };
  const afterTyping = await refused(() => typeAndLeave(box("fw-kids-time"), "15:00"));
  const afterPicking = await refused(() => pick("fw-kids-time", "15:00"));
  assert.deepEqual(afterPicking, afterTyping);
  assert.equal(afterPicking[2], "15:00");
});

await check("2. typing still works with the picker closed: focus, typing and leaving never open it; HH:MM on leaving; a wrong time marked; the box keeps its input, id, test id, aria-label and placeholder", async () => {
  reset();
  await mountRecord();
  await openWindow("food");
  const bar = box("fw-bar-time");
  assert.deepEqual([bar.getAttribute("aria-label"), bar.getAttribute("placeholder"), bar.getAttribute("inputmode"), bar.className], ["Bar drinks served at", "–", "numeric", "br-in br-tm"]);
  assert.equal(box("fw-ready-by").id, "fw-ready-by");
  await typeAndLeave(bar, "1615");
  assert.equal(bar.value, "16:15");
  await typeAndLeave(bar, "25:00");
  assert.equal(bar.classList.contains("br-wrong"), true, "a wrong time marked as before");
  await typeAndLeave(bar, "14.30");
  assert.equal(bar.value, "14:30");
  assert.equal(bar.classList.contains("br-wrong"), false);
  // A mouse press on the box types; it never opens the picker.
  await pointerDown(bar, "mouse");
  await click(bar, "the box");
  await settle(2);
  assert.equal(panel(), null, "never opened by the box");
});

await check("3. Clear only where the field may stay empty, and it sends what emptying the box sends; Escape closes the panel with no change and the window only on a second press; a press outside closes it with no change", async () => {
  const typed = await run("food", async () => { await typeAndLeave(box("fw-adults-time"), ""); });
  const cleared = await run("food", async () => {
    await openPicker("fw-adults-time");
    await press("tp-clear", panel()!);
    await waitFor("closed", () => !panel());
    assert.equal(box("fw-adults-time").value, "");
  });
  assert.deepEqual(cleared.bodies, typed.bodies, "Clear is emptying the box");
  assert.deepEqual(cleared.draft, typed.draft);
  // The slips time is never empty (its window refuses it): no Clear.
  reset();
  await mountRecord();
  await openWindow("food");
  await press("fw-options");
  await openPicker("fw-slips");
  assert.deepEqual(marked("tp-hour"), ["11"]);
  assert.equal(byTestId("tp-clear", panel()!), null, "no Clear on the slips time");
  // Escape: the panel only, with no change; the window stays.
  await click(hourOption("09"), "an hour");
  await key(doc.activeElement, "Escape");
  await waitFor("the picker closed", () => !panel());
  assert.ok(windowOf("food"), "the window stays");
  assert.equal(box("fw-slips").value, "11:00", "no change");
  assert.equal(doc.activeElement, box("fw-slips"), "the focus back on the box");
  // A press outside: closed, no change, the focus where the person put it.
  await openPicker("fw-cake-time");
  await click(hourOption("17"), "an hour");
  const notes = byTestId("fw-kitchen-notes")!;
  await pointerDown(notes, "mouse");
  await waitFor("the picker closed", () => !panel());
  assert.equal(box("fw-cake-time").value, "16:00", "no change");
  assert.equal(storedDraft("food"), null, "nothing changed in the window");
  // The second Escape is the window's: nothing changed, so it closes.
  await key(box("fw-cake-time"), "Escape");
  await waitFor("the window closed", () => !windowOf("food"));
  assert.deepEqual(saves("food"), [], "nothing sent");
});

await check("4. the keyboard: the button opens it on the marked hour; the arrows move; Enter on an hour keeps it open and goes to the minutes; Tab stays in the panel; Enter on a minute sets the time and the focus comes back to the box", async () => {
  const typed = await run("food", async () => { await typeAndLeave(box("fw-ready-by"), "1235"); });
  const keyed = await run("food", async () => {
    const button = byTestId("fw-ready-by-pick")!;
    await act(async () => { button.focus(); });
    await enterOn(button);
    await waitFor("the picker", () => !!panel());
    assert.equal(doc.activeElement, hourOption("13"), "on the marked hour (13:30)");
    await key(doc.activeElement, "ArrowDown");
    assert.equal(doc.activeElement, hourOption("14"));
    await key(doc.activeElement, "ArrowUp");
    await key(doc.activeElement, "ArrowUp");
    assert.equal(doc.activeElement, hourOption("12"));
    assert.deepEqual(marked("tp-hour"), ["13"], "moving chooses nothing");
    await enterOn(doc.activeElement as HTMLElement);
    assert.ok(panel(), "an hour keeps it open");
    assert.deepEqual(marked("tp-hour"), ["12"]);
    assert.equal(doc.activeElement, minuteOption("30"), "on to the minutes, at the marked one");
    // Tab stays in the panel: from its last stop (Clear) back to its first, and back again.
    const clear = byTestId("tp-clear", panel()!)!;
    await act(async () => { clear.focus(); });
    await key(clear, "Tab");
    assert.ok(panel()!.contains(doc.activeElement), "Tab never leaves the panel (nor the window)");
    assert.equal(doc.activeElement?.getAttribute("data-testid"), "tp-hour");
    await key(doc.activeElement, "Tab", { shiftKey: true });
    assert.equal(doc.activeElement, byTestId("tp-clear", panel()!));
    await act(async () => { minuteOption("30")!.focus(); });
    await key(doc.activeElement, "ArrowDown");
    assert.equal(doc.activeElement, minuteOption("35"));
    await key(doc.activeElement, "ArrowLeft");
    assert.equal(doc.activeElement?.getAttribute("data-testid"), "tp-hour");
    await key(doc.activeElement, "ArrowRight");
    assert.equal(doc.activeElement, minuteOption("35"));
    await enterOn(doc.activeElement as HTMLElement);
    await waitFor("the picker closed", () => !panel());
    await settle(2);
    assert.equal(box("fw-ready-by").value, "12:35");
    assert.equal(doc.activeElement, box("fw-ready-by"), "the focus back on the box");
  });
  assert.deepEqual(keyed.bodies, typed.bodies);
  assert.deepEqual(keyed.draft, typed.draft);
});

await check("5. a typed 14:47 is kept: its hour marked and no minute; nothing changes until a choice. A dish's own Serve at picked sends what typing it sends; empty, it opens at its menu's hour", async () => {
  reset();
  await mountRecord();
  await openWindow("food");
  await typeAndLeave(box("fw-cake-time"), "14:47");
  const draftBefore = storedDraft("food");
  await openPicker("fw-cake-time");
  assert.deepEqual([marked("tp-hour"), marked("tp-minute")], [["14"], []], "14 marked, no minute");
  await key(doc.activeElement, "Escape");
  await waitFor("closed", () => !panel());
  assert.equal(box("fw-cake-time").value, "14:47", "kept as typed");
  assert.deepEqual(storedDraft("food"), draftBefore);
  // A dish's own serving time.
  const dish = async () => {
    const row = doc.querySelector('[data-testid="fw-dish"][data-id="zz-k1"]') as HTMLElement;
    await press("fw-dish-open", row);
    return row;
  };
  const typed = await run("food", async () => {
    const row = await dish();
    await typeAndLeave(box("fw-dish-at", row), "1620");
  });
  const picked = await run("food", async () => {
    const row = await dish();
    assert.equal(box("fw-dish-at", row).getAttribute("placeholder"), "14:45", "the menu's time as before");
    await openPicker("fw-dish-at", row);
    assert.deepEqual(marked("tp-hour"), ["14"], "an empty Serve at opens at its menu's hour");
    assert.deepEqual(marked("tp-minute"), []);
    await click(hourOption("16"), "16");
    await click(minuteOption("20"), "20");
    await waitFor("closed", () => !panel());
    assert.equal(box("fw-dish-at", row).value, "16:20");
  });
  assert.deepEqual(picked.bodies, typed.bodies);
  assert.deepEqual(picked.draft, typed.draft);
});

await check("6. the Event window: the start picked asks \"Move the whole plan by +60 min?\" once, as typing does; Move all and the Save the same; the end may be cleared, the start may not; an empty end opens at the start's hour", async () => {
  const moveAll = async () => {
    await waitFor("the question", () => !!byTestId("ew-move-question"));
    assert.equal(allByTestId("ew-move-question").length, 1, "asked once");
    const words = textOf(byTestId("ew-move-question"));
    await press("ew-move-all");
    return words;
  };
  let typedWords: string | null = null;
  let pickedWords: string | null = null;
  const typed = await run("event", async () => {
    await typeAndLeave(box("ew-start"), "1500");
    typedWords = await moveAll();
  });
  const picked = await run("event", async () => {
    assert.equal(box("ew-start").getAttribute("aria-label"), null, "named by its label, as before");
    await openPicker("ew-start");
    assert.equal(byTestId("tp-clear", panel()!), null, "the start is required: no Clear");
    assert.deepEqual(marked("tp-hour"), ["14"]);
    await click(hourOption("15"), "15");
    assert.equal(byTestId("ew-move-question"), null, "an hour moves nothing yet");
    await click(minuteOption("00"), "00");
    await waitFor("closed", () => !panel());
    pickedWords = await moveAll();
  });
  assert.equal(pickedWords, typedWords);
  assert.match(pickedWords!, /^The start moved from 14:00 to 15:00\. Move the whole plan by \+60 min\?/);
  assert.deepEqual(picked.bodies, typed.bodies, "the same Save with the same move");
  assert.deepEqual(picked.bodies[0], { version: V.event, event: { startTime: "15:00", endTime: "18:00" }, movePlan: { minutes: 60, foodVersion: V.food, programmeVersion: V.programme } });
  // The end may stay empty: Clear is emptying it; empty, it opens at the start's hour.
  const typedEnd = await run("event", async () => { await typeAndLeave(box("ew-end"), ""); });
  const clearedEnd = await run("event", async () => {
    await openPicker("ew-end");
    await press("tp-clear", panel()!);
    await waitFor("closed", () => !panel());
    assert.equal(box("ew-end").value, "");
    await openPicker("ew-end");
    assert.deepEqual([marked("tp-hour"), marked("tp-minute")], [["14"], []], "an empty end opens at the start's hour, nothing set");
    await key(doc.activeElement, "Escape");
    await waitFor("closed", () => !panel());
    assert.equal(box("ew-end").value, "");
  });
  assert.deepEqual(clearedEnd.bodies, typedEnd.bodies);
});

await check("7. the Programme window: a row's time picked moves the row once and sends what typing and leaving sends; a row the BEO makes has no Clear, an activity's has; the new moment's time picked makes the same-moment offer as typing it", async () => {
  const order = () => allByTestId("pw-row", windowOf("programme")!).map((r) => r.getAttribute("data-key"));
  let typedOrder: Array<string | null> = [];
  let pickedOrder: Array<string | null> = [];
  const typed = await run("programme", async () => {
    await typeAndLeave(box("pw-row-time", rowOf("cake")!), "1615");
    typedOrder = order();
  });
  const picked = await run("programme", async () => {
    await openPicker("pw-row-time", rowOf("cake")!);
    assert.equal(byTestId("tp-clear", panel()!), null, "a row the BEO makes leaves through Hide or remove…, not by emptying");
    assert.deepEqual([marked("tp-hour"), marked("tp-minute")], [["16"], ["00"]]);
    await click(hourOption("16"), "16");
    await click(minuteOption("15"), "15");
    await waitFor("closed", () => !panel());
    assert.equal(box("pw-row-time", rowOf("cake")!).value, "16:15");
    pickedOrder = order();
  });
  assert.deepEqual(pickedOrder, typedOrder, "the row moved once, to the same place");
  assert.deepEqual(picked.bodies, typed.bodies);
  assert.deepEqual(picked.draft, typed.draft);
  // An activity's time may be emptied: Clear sends what emptying it sends.
  const activity = `entertainment::${MAGIC}`;
  const typedEmpty = await run("programme", async () => { await typeAndLeave(box("pw-row-time", rowOf(activity)!), ""); });
  const cleared = await run("programme", async () => {
    await openPicker("pw-row-time", rowOf(activity)!);
    await press("tp-clear", panel()!);
    await waitFor("closed", () => !panel());
  });
  assert.deepEqual(cleared.bodies, typedEmpty.bodies);
  // The new moment's time: the same-moment offer, as typed.
  const offer = async (setTime: () => Promise<void>) => {
    reset();
    await mountRecord();
    await openWindow("programme");
    await setTime();
    assert.equal(box("pw-add-time").value, "16:00");
    await setValue(box("pw-add-name"), "Birthday cake");
    await press("pw-add");
    await waitFor("the offer", () => !!byTestId("pw-add-same"));
    return textOf(byTestId("pw-add-same"));
  };
  const typedOffer = await offer(() => typeAndLeave(box("pw-add-time"), "1600"));
  const pickedOffer = await offer(async () => {
    await openPicker("pw-add-time");
    assert.equal(byTestId("tp-clear", panel()!), null, "a new moment needs its time: no Clear");
    await click(hourOption("16"), "16");
    await click(minuteOption("00"), "00");
    await waitFor("closed", () => !panel());
  });
  assert.equal(pickedOffer, typedOffer);
  assert.match(pickedOffer!, /This is already “Cake moment” at 16:00\. Add your words to it\?/);
});

await check("8. a new party's step: the panel is drawn inside the record, and Next saves what typing saves", async () => {
  const stepRun = async (change: () => Promise<void>) => {
    reset({ steps: true });
    await mountRecord(true);
    await change();
    await press("beo-steps-next");
    await waitFor("the Event step saved", () => saves("event").length > 0);
    return saves("event");
  };
  const typed = await stepRun(() => typeAndLeave(box("ew-end"), "1830"));
  const picked = await stepRun(async () => {
    await openPicker("ew-end");
    assert.ok(panel()!.closest('[data-testid="beo-record"]') ?? panel()!.closest('[role="dialog"]'), "inside the record");
    assert.equal(byTestId("beo-steps")!.contains(panel()), false, "not cut by the step's scrolling body");
    await click(hourOption("18"), "18");
    await click(minuteOption("30"), "30");
    await waitFor("closed", () => !panel());
    assert.equal(box("ew-end").value, "18:30");
  });
  assert.deepEqual(picked, typed);
  assert.deepEqual(picked[0], { version: V.event, event: { endTime: "18:30" } });
});

await check("9. by pointer: a tap on the box opens the picker without the keypad (the box takes no focus; the clock button has it after a choice); a tap while it is open types; a mouse press on the box never opens it", async () => {
  reset();
  await mountRecord();
  await openWindow("food");
  const kids = box("fw-kids-time");
  const kept = await tap(kids);
  assert.equal(kept, false, "the tap's own default (the focus, the keypad) is held back");
  await waitFor("the picker", () => !!panel());
  assert.notEqual(doc.activeElement, kids, "the box takes no focus: no keypad");
  await click(hourOption("16"), "16");
  await click(minuteOption("10"), "10");
  await waitFor("closed", () => !panel());
  await settle(2);
  assert.equal(kids.value, "16:10");
  assert.equal(doc.activeElement, byTestId("fw-kids-time-pick"), "the focus on the clock button, never back into the box");
  // A tap while it is open: the box types (the tap keeps its default, the panel closes).
  await tap(kids);
  await waitFor("the picker", () => !!panel());
  await pointerDown(kids, "touch");
  const typing = await tap(kids);
  assert.equal(typing, true, "the tap keeps its default: the box takes the focus and the keypad");
  await act(async () => { kids.focus(); kids.click(); });
  await waitFor("closed", () => !panel());
  await settle(2);
  assert.equal(doc.activeElement, kids);
  // A tap on a box already being typed in types on.
  assert.equal(await tap(kids), true);
  assert.equal(panel(), null);
  // A finger on the clock button opens it as well.
  await act(async () => { kids.blur(); });
  await pointerDown(byTestId("fw-kids-time-pick")!, "touch");
  await press("fw-kids-time-pick");
  await waitFor("the picker", () => !!panel());
  await key(doc.activeElement, "Escape");
  await waitFor("closed", () => !panel());
  await settle(2);
  assert.equal(doc.activeElement, byTestId("fw-kids-time-pick"), "opened by touch: the focus on the button");
});

await check("10. the window's body scrolled while the panel is open: it follows its box while the box shows; once the box has left the body's view it closes with no change (never floating over the header or the footer); its own columns scroll freely", async () => {
  reset();
  await mountRecord();
  await openWindow("food");
  const cake = box("fw-cake-time");
  const body = byTestId("beo-window-body", windowOf("food")!)!;
  // jsdom lays nothing out: the body's view and the box's place are given here, as a browser measures them.
  const rect = (top: number, height: number) => ({ top, bottom: top + height, left: 100, right: 188, width: 88, height, x: 100, y: top, toJSON() { return this; } });
  let boxTop = 600;
  Object.defineProperty(body, "getBoundingClientRect", { configurable: true, value: () => ({ ...rect(160, 560), right: 1100, width: 1000 }) });
  Object.defineProperty(cake, "getBoundingClientRect", { configurable: true, value: () => rect(boxTop, 44) });
  const scrolled = async (el: Element) => {
    await act(async () => { el.dispatchEvent(new dom.window.Event("scroll")); });
    await settle(2);
  };
  await openPicker("fw-cake-time");
  await click(hourOption("17"), "an hour");
  // Its own hours scrolled: open.
  await scrolled(byTestId("tp-hours", panel()!)!);
  assert.ok(panel(), "the panel's own column scrolls freely");
  // The body scrolled with the box still in its view: open, following the box.
  boxTop = 300;
  await scrolled(body);
  assert.ok(panel(), "the box still shows: the panel stays with it");
  // The box half under the body's top edge still shows.
  boxTop = 140;
  await scrolled(body);
  assert.ok(panel(), "the box partly shown: the panel stays");
  // The box scrolled out of the body's view (under the header): closed, no change.
  boxTop = 90;
  await scrolled(body);
  await waitFor("the picker closed", () => !panel());
  assert.equal(cake.value, "16:00", "no change");
  assert.equal(storedDraft("food"), null, "nothing changed in the window");
  assert.notEqual(doc.activeElement, cake, "the focus is not put into a box out of view");
  assert.ok(windowOf("food"), "the window stays");
  // Out of view below the body (behind the footer) the same.
  boxTop = 600;
  await openPicker("fw-cake-time");
  boxTop = 730;
  await scrolled(body);
  await waitFor("the picker closed", () => !panel());
  assert.equal(cake.value, "16:00");
  assert.deepEqual(saves("food"), [], "nothing sent");
});

await unmount();
console.log(`\nbeo-time-field-ui.check: ${checks} checks passed`);
process.exit(0);
