// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record under jsdom with React,
// react-query and Radix as the app builds them (the harness of beo-food-window-ui.check.ts).
//
// SCRUM-1138 (the verification of 3 December 2026) in the record's Food & Drinks window:
//
//   1. fault 1: a choice made in the window stores the choice only, and "Always included" still
//      lists the dish the set always includes (from the set menu), never sent by the Save;
//   2. fault 2: the set menu changed in ⋯ to another: the old set's choice and its dish always
//      included leave the window, its footer says "Changing the set menu removes the choices made
//      for ZZ TEST Floresta set" before Save, and the Save sends the new set menu with the kids'
//      list without them; the extra stays;
//   3. changed back to the first set menu: its lines are all there, nothing is said, the Save sends
//      no kids' list;
//   4. switched off: the same words, and the Save sends the set menu off and the kids' list
//      without the old set's lines.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-set-menu-window-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
import { quoteAnswer, saleAnswer } from "./fixtures/till-billing";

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
const confirmed: string[] = [];
win.confirm = (words: string) => { confirmed.push(words); return true; };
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
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-set-menu-window-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-set-menu-window-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord, useBeoRecordRoute } = compiled.exports;

// ─── The server, as the screens see it ───────────────────────────────────────

const PARK = "33333333-3333-4333-8333-000000002095";
const MILA = "11111111-1111-4111-8111-000000002095";
const SET = "55555555-5555-4555-8555-000000002095";
const USER = { id: "44444444-4444-4444-8444-000000002095", email: "zz-test-2095@example.com", fullName: "ZZ TEST Two Zero Nine Five", role: "manager", tenantId: "t", isActive: true, hasAllBranchesAccess: true, allowedBranchIds: [PARK], mustChangePassword: false, phoneVerified: true };
const V = { event: "a".repeat(64), food: "b".repeat(64), notes: "c".repeat(64), programme: "d".repeat(64) };
const margherita = { id: "zz-k1", itemName: "ZZ TEST Margherita", quantity: 2, productCode: "ZZ-PIZ-1", source: "additional", chargeApproved: true, included: false, price: 220, notes: "no basil" };
const choice = { id: "zz-k2", itemName: "ZZ TEST Hawaiian", quantity: 1, notes: "(Pizza 1)", source: "set_menu", groupId: "g-pizza-1", included: true, price: 0 };
const fries = { id: "zz-k3", itemName: "ZZ TEST French Fries", quantity: 3, source: "set_menu", groupId: "g-fries", included: true, price: 0 };
const padThai = { id: "zz-a1", itemName: "ZZ TEST Pad Thai", quantity: 4, source: "additional", chargeApproved: true, included: false, price: 180, productCode: "ZZ-PAD-1" };
const lemonade = { id: "zz-b1", itemName: "ZZ TEST Lemonade", quantity: 6, productCode: "ZZ-LEM-1", chargeApproved: true, included: false, price: 60 };
const SET_B = "66666666-6666-4666-8666-000000002095";
const ITEMS_B = [{ id: "g-b-pizza", type: "choice_group", label: "Pizza", options: ["ZZ TEST Peperoni", "ZZ TEST Margharita"], allowMultiple: false }];
const ITEMS = [
  { id: "g-pizza-1", type: "choice_group", label: "Pizza 1", options: ["ZZ TEST Margherita", "ZZ TEST Hawaiian"], allowMultiple: false },
  { id: "g-pizza-2", type: "choice_group", label: "Pizza 2", options: ["ZZ TEST Margherita", "ZZ TEST Hawaiian"], allowMultiple: false },
  { id: "g-fries", type: "always_included", label: "ZZ TEST French Fries", qty: 3 },
];
const EVENT = {
  id: MILA, tenantId: "t", branchId: PARK, eventType: "birthday", title: "ZZ TEST Mila turns 6", eventDate: "2099-12-12", startTime: "14:00", endTime: "17:00", childName: "ZZ TEST Mila",
  bookingName: "ZZ TEST Family", parentName: null, numChildren: 12, numAdults: 10, programName: "", cakeNotes: "",
  totalValue: null, prepaymentAmount: 3000, prepaymentDate: "2099-11-23", prepaymentMethod: null, status: "upcoming", isArchived: false,
  createdAt: "2099-11-22T03:00:00.000Z", updatedAt: "2099-12-01T08:42:00.000Z",
};
/** The kitchen plan the read answers; a check may change it before mounting. */
let kitchenPlan: Record<string, unknown> = {};
let stepsDone: string | null = "2099-11-30T00:00:00.000Z";
let versions = { ...V };
/** The POS's billing reading: a quote, or the settled party with what it has billed and paid. */
let till: "quote" | "sale" = "quote";
const PAID_LINES = [{ lineId: "zz-k1", billedQuantity: 2, paidQuantity: 2 }, { lineId: "zz-a1", billedQuantity: 4, paidQuantity: 4 }, { lineId: "zz-b1", billedQuantity: 6, paidQuantity: 6 }];
const freshPlan = () => ({
  foodRequired: true,
  kitchenNotes: "Cut the grapes in half",
  setMenuEnabled: true,
  setMenuTemplateId: SET,
  setMenuTemplate: { id: SET, name: "ZZ TEST Floresta set", items: ITEMS },
  setMenuSelectionStatus: { isSubmitted: true, submittedAt: "2099-11-23T05:00:00.000Z" },
  menus: { kids: [margherita, choice, fries], adults: [padThai], adultsDiffer: true, adultsMode: "own", kidsFoodTime: "14:45", adultsFoodTime: "15:30" },
  cakeMode: "EXTERNAL", cakeTime: "16:00", cakeNotes: "Candles", cakeQuantity: 1,
});
const beoOf = () => ({
  ...EVENT,
  kidTurningAge: 6, locationId: null, locationText: "ZZ TEST Party Room 2", location: null, branch: { name: "ZZ TEST park", timezone: "Asia/Bangkok" },
  inboxConversationId: null, beoStepsDoneAt: stepsDone, decoration: "ZZ TEST balloons",
  partyHost: { assignmentMode: "INDIVIDUAL", assignedEmployeeId: "e-1", assignedEmployeeName: "ZZ Host A", updatedAt: "2099-11-30T00:00:00.000Z" },
  kitchenPlan,
  setupPlan: { setupRequired: true, setupTasks: { readyBy: "13:30", responsible: "ZZ TEST Host A", responsibleId: "e-1", responsibleType: "employee", simplifiedTasks: [{ id: "t1", itemLabel: "Balloon arch" }] } },
  barPlan: { serviceTime: "14:30", items: [lemonade] }, billing: null, timeline: [], lineItems: [], entertainmentSelections: [], beoTasks: [], partyDetails: null,
  packageSnapshot: { templateId: "p-1", packageName: "ZZ TEST Gold Birthday", kidsIncluded: 12, adultsIncluded: 4, slipsTime: "11:00", items: [] },
  oneDeposit: { amountThb: 3000, date: "2099-11-23" },
  partVersions: { ...versions },
  allergy: beoAllergyOf({ allergiesNotes: "One child allergic to peanuts", dietaryNotes: "No pork" }),
});
const MENU = [
  { code: "ZZ-PAD-2", name: "ZZ TEST Pad See Ew", category: "Noodles", parentCategory: null, station: "kitchen", priceSatang: 19_000, priceWeekendSatang: 21_000, beoOnly: false },
  { code: "ZZ-PAD-3", name: "ZZ TEST Pad Krapow", category: "Rice", parentCategory: null, station: "kitchen", priceSatang: 17_000, priceWeekendSatang: 19_000, beoOnly: false },
  { code: "ZZ-ICE-1", name: "ZZ TEST Iced tea", category: "Drinks", parentCategory: null, station: "bar", priceSatang: 6_000, priceWeekendSatang: 6_000, beoOnly: false },
];
type Asked = { method: string; path: string; body: unknown };
const asked: Asked[] = [];
/** The next answer of the Food & Drinks part's route, when a check sets one. */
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
  if (path === "/api/beo/till-menu") return json({ parks: [{ parkId: PARK, parkName: "ZZ TEST park", status: "ok", message: null, items: MENU, readAt: "2099-12-01T08:00:00.000Z" }] });
  if (path === "/api/beo/set-menu-templates") return json([{ id: SET, name: "ZZ TEST Floresta set", isActive: true, items: ITEMS }, { id: SET_B, name: "ZZ TEST Set Central", isActive: true, items: ITEMS_B }]);
  if (path === "/api/beo/party-hosts") return json({ source: "employee", items: [{ id: "e-1", fullName: "ZZ TEST Host A", nickname: "ZZ Host A" }] });
  if (path === "/api/departments") return json([{ id: "d-1", name: "ZZ TEST Kitchen" }]);
  const beo = /^\/api\/events\/([^/]+)\/beo(\/.*)?$/.exec(path);
  if (beo) {
    const rest = beo[2] ?? "";
    if (rest === "") return json(beoOf());
    if (rest === "/parts/food" && method === "PUT") {
      if (partAnswer) return partAnswer(body as Record<string, unknown>);
      versions = { ...versions, food: "f".repeat(64) };
      return json({ part: "food", version: versions.food, partVersions: versions, changed: ["kitchenPlan"], additionalBilling: { status: "plan_only", message: "x" }, paidLinesKept: [] });
    }
    if (rest === "/till-billing") {
      return json({ status: "ok", billing: till === "sale" ? { ...saleAnswer(beo[1]!), beoLines: PAID_LINES } : quoteAnswer(beo[1]!), readAt: new Date().toISOString() });
    }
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
const foodWindow = () => byTestId("beo-window-food");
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
const foodSaves = () => asked.filter((a) => a.method === "PUT" && a.path === `/api/events/${MILA}/beo/parts/food`);

let checks = 0;
const check = async (title: string, fn: () => Promise<void> | void) => {
  await fn();
  checks += 1;
  console.log(`  ok  ${title}`);
};

let root: ReturnType<typeof createRoot> | null = null;
let host: HTMLElement | null = null;
const reset = (opts: { plan?: Record<string, unknown>; steps?: string | null; till?: "quote" | "sale"; phone?: boolean } = {}) => {
  kitchenPlan = opts.plan ?? freshPlan();
  stepsDone = opts.steps === undefined ? "2099-11-30T00:00:00.000Z" : opts.steps;
  till = opts.till ?? "quote";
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
    // SCRUM-1101: the record's own window, a new party's steps open (check 4) as on a phone or for staff.
    return route.eventId ? React.createElement(BeoRecord, { eventId: route.eventId, onClose: route.close, setGuard: route.setGuard, recordOnly: true }) : null;
  };
  host = doc.createElement("div");
  doc.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(React.createElement(QueryClientProvider, { client: queryClient }, React.createElement(AuthContext.Provider, { value: auth }, React.createElement(Host))));
  });
  await waitFor("the record", () => !!textOf(byTestId("beo-record-title")));
}
async function openFoodWindow() {
  await press("beo-record-part-food");
  await press("beo-record-edit-food");
  await waitFor("the Food & Drinks window", () => !!foodWindow());
  await waitFor("the POS's money read", () => asked.some((a) => a.path.endsWith("/till-billing")));
  await settle(4);
}

/** The plan of the verification's party: the Floresta set, its Pizza 1 chosen in the window (the choice only: no fries stored), an extra. */
const windowPlan = () => ({ ...freshPlan(), setMenuSelectionStatus: null, menus: { kids: [margherita, choice], adults: [], adultsDiffer: false, adultsMode: "none", kidsFoodTime: "14:45", adultsFoodTime: "" } });
const includedNames = () => [...(byTestId("fw-included")?.querySelectorAll('[role="listitem"] > .br-dn') ?? [])].map((el) => textOf(el));
const kidsDishIds = () => allByTestId("fw-dish", byTestId("fw-kids")!).map((el) => el.getAttribute("data-id"));
const footWords = () => textOf(foodWindow()!.querySelector(".br-win-foot .br-mu"));
const CHANGE = "Changing the set menu removes the choices made for ZZ TEST Floresta set";
async function chooseSetMenu(id: string) {
  if (!byTestId("fw-set-menu")) await press("fw-options");
  await type("fw-set-menu", id);
}
async function saveAndRead() {
  await press("beo-window-save");
  await waitFor("the Save", () => foodSaves().length > 0);
  return foodSaves()[0]!.body as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the body as sent
}

await check("1. fault 1: the window's choice stored alone; 'Always included' lists the set's fries × 3 all the same, and a Save of another field sends no kids' list", async () => {
  reset({ plan: windowPlan() });
  await mountRecord();
  await openFoodWindow();
  assert.deepEqual(includedNames(), ["ZZ TEST French Fries"]);
  assert.equal(textOf(byTestId("fw-included")!.querySelector(".br-dc")), "× 3");
  await type("fw-kitchen-notes", "ZZ TEST no nuts");
  const body = await saveAndRead();
  assert.equal("kids" in body, false, "the dish the window only lists is never sent");
});

await check("2. fault 2: the set menu changed to Set Central: the old choice and its fries leave the window, the footer says so before Save, the Save sends Set Central and the kids' list without them", async () => {
  reset({ plan: windowPlan() });
  await mountRecord();
  await openFoodWindow();
  assert.equal(footWords(), "Saving updates the kitchen plan the POS uses.");
  await chooseSetMenu(SET_B);
  await waitFor("the line before Save", () => footWords() === CHANGE);
  assert.equal(textOf(byTestId("fw-set-menu-change")), CHANGE, "said in ⋯ beside the set menu too");
  assert.deepEqual(kidsDishIds(), ["zz-k1"], "the extra stays; the Floresta set's choice is gone");
  assert.deepEqual(includedNames(), [], "Set Central always includes nothing");
  assert.equal(textOf(byTestId("fw-open-choice")!.querySelector(".br-choice-open")), "Pizza: not chosen yet");
  const body = await saveAndRead();
  assert.deepEqual(body.setMenu, { enabled: true, templateId: SET_B });
  assert.deepEqual(body.kids.lines.map((l: { id: string }) => l.id), ["zz-k1"]);
});

await check("3. changed to Set Central and back: the Floresta set's lines are all there, nothing is said, the Save sends no kids' list", async () => {
  reset({ plan: windowPlan() });
  await mountRecord();
  await openFoodWindow();
  await chooseSetMenu(SET_B);
  await waitFor("the line", () => footWords() === CHANGE);
  await chooseSetMenu(SET);
  await waitFor("nothing said", () => footWords() === "Saving updates the kitchen plan the POS uses.");
  assert.deepEqual(kidsDishIds(), ["zz-k1", "zz-k2"]);
  assert.deepEqual(includedNames(), ["ZZ TEST French Fries"]);
  await type("fw-kitchen-notes", "ZZ TEST no nuts");
  const body = await saveAndRead();
  assert.equal("kids" in body, false);
  assert.equal("setMenu" in body, false);
});

await check("4. switched off: the same words before Save; the Save sends the set menu off and the kids' list without the Floresta set's lines", async () => {
  reset({ plan: windowPlan() });
  await mountRecord();
  await openFoodWindow();
  await press("fw-options");
  await click(byTestId("fw-set-menu-on"), "the set menu's switch");
  await waitFor("the line", () => footWords() === CHANGE);
  const body = await saveAndRead();
  assert.deepEqual(body.setMenu, { enabled: false, templateId: null });
  assert.deepEqual(body.kids.lines.map((l: { id: string }) => l.id), ["zz-k1"]);
});

await unmount();
console.log(`beo-set-menu-window-ui.check: ${checks} checks passed`);
process.exit(checks === 4 ? 0 : 1);
