// seed: none — no database and no server: every HTTP answer here is local and
// synthetic. Not a Playwright file: it renders the BEO record under jsdom with React,
// react-query and Radix as the app builds them.
//
// SCRUM-1095 (BEO redesign story C, C2: the Food & Drinks window; BUILD_PLAN.md 4.4, 2.1, 2.3, 2.4,
// D3, D6, D8, D12, D16, R1; PART_ROUTES.md 5 and 16; boards/C-Food, C-Phone):
//
//   1. Food & Drinks' Edit opens its window (never today's side sheet), seeded from the read: the
//      Allergy box with the box's own words and the older places named, the kitchen notes, the
//      kids' dishes, "Always included", a set-menu choice not made, the adults' own menu, the bar,
//      setup and the cake; no price box anywhere (the cake has none, D12); opening writes nothing;
//   2. a count typed 2 to 3 (and − and +) and saved sends ONLY the Food & Drinks part, its version
//      and the kids' list, each line whole; the window closes, "Saved. The POS uses this plan now.",
//      the party is read again;
//   3. a line the POS has taken money for cannot be lowered, removed or put in the set, nor the
//      adults' own menu left, and the window says why in today's words; on the settled party the
//      Save first asks today's additional-bill question: Cancel sends nothing and keeps the typing,
//      Save and bill sends it;
//   4. the adults' food (D6): a new party reads "not chosen yet"; Own starts empty, never the kids'
//      dishes; Same as kids sends no dish;
//   5. + Add a dish searches the POS menu: Enter never picks, a tap on a match adds it with the
//      POS's name, code and price (D16); "Not on the menu? Add it with its price" adds one with its
//      typed price; a drink "Who drinks it" waits for the owner;
//   6. the allergy typed is sent as the one Allergies value, alone; the POS that cannot say what is
//      paid answers 503 and the window says it in the POS's words, the typing kept;
//   7. on a phone (D3) the allergy's pencil opens the allergy's own sheet, which sends
//      `{ version, allergies }` only; the kitchen notes' pencil opens theirs, and on a settled
//      party their Save asks today's additional-bill question first (the route bills after it);
//      the allergy alone is not asked.
//   SCRUM-1127 (in 1): the set menu's banner in the family's choices' tone, its tint across the row
//      with "Send the menu link" inside it.
//
// Run from apps/oto-app:
//   TSX_TSCONFIG_PATH=tests/tsconfig.jsx.json npx tsx tests/beo-food-window-ui.check.ts
import assert from "node:assert/strict";
import { createRequire, Module } from "node:module";
import { fileURLToPath } from "node:url";
import { buildSync } from "esbuild";
import { JSDOM } from "jsdom";
import { beoAllergyOf } from "../shared/beoAllergy";
import { BEO_PAID_LINE_REFUSAL } from "../shared/beoPaidLines";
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
      export { windowDraftKey } from './client/src/components/beo/record/useWindowDraft';
    `,
  },
});
const nativeRequire = createRequire(new URL("../package.json", import.meta.url));
const compiled = new Module(APP + "tests/beo-food-window-ui.native.cjs") as any; // eslint-disable-line @typescript-eslint/no-explicit-any -- a Module compiled from source
compiled.filename = APP + "tests/beo-food-window-ui.native.cjs";
compiled.paths = nativeRequire.resolve.paths("react");
compiled._compile(built.outputFiles[0]!.text, compiled.filename);
const { React, act, createRoot, QueryClientProvider, queryClient, AuthContext, BeoRecord, useBeoRecordRoute, windowDraftKey } = compiled.exports;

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
  if (path === "/api/beo/set-menu-templates") return json([{ id: SET, name: "ZZ TEST Floresta set", isActive: true, items: ITEMS }]);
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
/** A dish row's name and the words under it, as "name | words". */
const dishWords = (el: ParentNode) => `${textOf(el.querySelector(".br-dn"))} | ${textOf(byTestId("fw-dish-sub", el))}`;
/** A dish's row in the window, by its line's id. */
const row = (id: string) => doc.querySelector(`[data-testid="fw-dish"][data-id="${id}"]`) as HTMLElement | null;
const foodSaves = () => asked.filter((a) => a.method === "PUT" && a.path === `/api/events/${MILA}/beo/parts/food`);
const writes = () => asked.filter((a) => a.method !== "GET");
const DRAFT_KEY = () => windowDraftKey(USER.id, MILA, "food");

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

await check("1. Food & Drinks' Edit opens its window seeded from the read: the Allergy box's own words and the older places named, the menus, the set menu's open choice, setup and the cake; no price box; nothing written", async () => {
  reset();
  await mountRecord();
  await openFoodWindow();
  assert.equal(sideSheetOpen(), false, "never today's side sheet");
  assert.equal(textOf(foodWindow()!.querySelector("h2")), "Edit Food & Drinks");
  assert.equal((byTestId("fw-allergy") as HTMLTextAreaElement).value, "One child allergic to peanuts", "the box's own words");
  assert.equal(textOf(byTestId("fw-allergy-elsewhere")), "Also read from the Day-of view's Dietary Notes: No pork", "the older place named, not copied into the box");
  assert.equal((byTestId("fw-kitchen-notes") as HTMLTextAreaElement).value, "Cut the grapes in half");
  assert.equal(textOf(byTestId("fw-set-menu-words")), "Set menu: ZZ TEST Floresta set · the family's choices are in, 23 Nov 2099", "the day as the record says it");
  // SCRUM-1127: the banner in the family's choices' tone (in: green), the tint across the row with its button inside.
  assert.equal(byTestId("fw-set-menu-banner")!.getAttribute("data-tone"), "green");
  assert.ok(byTestId("fw-set-menu-banner")!.classList.contains("br-tone-green"));
  assert.ok(byTestId("fw-set-menu-banner")!.contains(byTestId("fw-menu-link")), "Send the menu link inside the tint, never beside it on white");
  const kids = allByTestId("fw-dish", byTestId("fw-kids")!).map((el) => [dishWords(el), (byTestId("fw-dish-count", el) as HTMLInputElement).value]);
  assert.deepEqual(kids, [["ZZ TEST Margherita | Extra · ฿220 each on the POS · no basil", "2"], ["ZZ TEST Hawaiian | In the set · Pizza 1", "1"]]);
  assert.deepEqual([...byTestId("fw-included")!.querySelectorAll('[role="listitem"] > span')].map((el) => textOf(el)), ["ZZ TEST French Fries", "Included", "× 3"]);
  assert.equal(textOf(byTestId("fw-open-choice")!.querySelector(".br-choice-open")), "Pizza 2: not chosen yet");
  assert.equal(byTestId("fw-adults")!.getAttribute("data-mode"), "own");
  assert.equal(textOf(byTestId("fw-adults-mode")!.querySelector('[aria-pressed="true"]')), "Own menu");
  assert.equal(textOf(byTestId("fw-adults-preorder")), "Adults' preorder: 1 dish, 4 portions · priced at the POS");
  assert.equal(allByTestId("fw-dish", byTestId("fw-bar")!).length, 1);
  assert.deepEqual([(byTestId("fw-kids-time") as HTMLInputElement).value, (byTestId("fw-adults-time") as HTMLInputElement).value, (byTestId("fw-bar-time") as HTMLInputElement).value, (byTestId("fw-ready-by") as HTMLInputElement).value], ["14:45", "15:30", "14:30", "13:30"]);
  assert.equal((byTestId("fw-who") as HTMLSelectElement).value, "employee:e-1");
  assert.equal(textOf(byTestId("fw-cake-mode")!.querySelector('[aria-pressed="true"]')), "Own cake");
  assert.equal(textOf(byTestId("fw-cake-no-price")), "Not charged from here. A cake to charge is added as a dish with its price.");
  const priced = [...foodWindow()!.querySelectorAll("input")].filter((i) => /price|฿/i.test(`${i.getAttribute("aria-label") ?? ""} ${i.id}`));
  assert.deepEqual(priced.map((i) => i.getAttribute("aria-label")), [], "no price box: the cake has none, a POS dish takes the POS's");
  assert.equal(textOf(foodWindow()!.querySelector(".br-win-foot .br-mu")), "Saving updates the kitchen plan the POS uses.");
  assert.deepEqual(writes(), [], "opening writes nothing");
  await press("beo-window-cancel");
  await waitFor("closed", () => !foodWindow());
});

await check("2. a count typed 2 to 3 (and − and +) and saved sends ONLY the Food & Drinks part: its version and the kids' list, each line whole; the window closes with the toast; the party is read again", async () => {
  reset();
  await mountRecord();
  await openFoodWindow();
  await type("fw-dish-count", "3", row("zz-k1")!);
  await press("fw-dish-more", row("zz-k1")!);
  await press("fw-dish-less", row("zz-k1")!);
  assert.equal((byTestId("fw-dish-count", row("zz-k1")!) as HTMLInputElement).value, "3");
  assert.equal(foodSaves().length, 0, "nothing is saved without Save");
  assert.equal(byTestId("beo-record-part-food")!.getAttribute("data-marker"), "changed");
  const readsBefore = asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`).length;
  await press("beo-window-save");
  await waitFor("the window closed", () => !foodWindow());
  assert.deepEqual(foodSaves().map((s) => s.body), [{ version: V.food, kids: { lines: [{ ...margherita, quantity: 3 }, choice, fries] } }]);
  assert.deepEqual(writes().map((w) => `${w.method} ${w.path}`), [`PUT /api/events/${MILA}/beo/parts/food`], "no other route is written");
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "Saved. The POS uses this plan now.");
  await waitFor("the party read again", () => asked.filter((a) => a.method === "GET" && a.path === `/api/events/${MILA}/beo`).length > readsBefore);
  assert.equal(dom.window.localStorage.getItem(DRAFT_KEY()), null, "the device holds no draft after a Save");
});

await check("3. a paid line cannot be lowered, removed or put in the set, nor the adults' own menu left: the window says why; the settled party's Save asks today's additional-bill question first", async () => {
  reset({ till: "sale" });
  await mountRecord();
  await openFoodWindow();
  const words = `${BEO_PAID_LINE_REFUSAL} ZZ TEST Margherita: 2 billed and paid at the POS.`;
  assert.match(textOf(byTestId("fw-dish-sub", row("zz-k1")!))!, /2 paid at the POS$/, "the paid count is shown before anything is tried");
  await press("fw-dish-less", row("zz-k1")!);
  assert.equal((byTestId("fw-dish-less", row("zz-k1")!) as HTMLButtonElement).disabled, false);
  assert.equal(textOf(byTestId("fw-paid-said", row("zz-k1")!)), words);
  assert.equal((byTestId("fw-dish-count", row("zz-k1")!) as HTMLInputElement).value, "2", "the count stays");
  await type("fw-dish-count", "1", row("zz-k1")!);
  assert.equal((byTestId("fw-dish-count", row("zz-k1")!) as HTMLInputElement).value, "2", "a lower count typed goes back");
  await press("fw-dish-open", row("zz-k1")!);
  await press("fw-dish-remove", row("zz-k1")!);
  assert.ok(row("zz-k1"), "not removed");
  await click(byTestId("fw-dish-set", row("zz-k1")!)!.querySelector("button"), "In the set");
  assert.match(textOf(byTestId("fw-dish-sub", row("zz-k1")!))!, /^Extra/, "not put in the set");
  await press("fw-adults-same");
  assert.equal(textOf(byTestId("fw-adults-said")), `${BEO_PAID_LINE_REFUSAL} ZZ TEST Pad Thai: 4 billed and paid at the POS.`);
  assert.equal(byTestId("fw-adults")!.getAttribute("data-mode"), "own");
  assert.equal(byTestId("beo-record-part-food")!.getAttribute("data-marker") === "changed", false, "nothing changed");
  // Raised to 3 on the settled party: today's question before anything is sent.
  await press("fw-dish-more", row("zz-k1")!);
  await press("beo-window-save");
  await waitFor("the question", () => !!byTestId("beo-window-question"));
  assert.equal(textOf(byTestId("beo-window-question")!.querySelector(".br-win-banner-words")), "Save the BEO and bill newly added priced items to this same party if its main receipt is already paid? Included/free items stay included. The original receipt stays unchanged.");
  assert.equal(foodSaves().length, 0, "nothing sent before the answer");
  await press("beo-window-question-no");
  assert.equal(foodSaves().length, 0, "Cancel sends nothing");
  assert.equal(textOf(byTestId("beo-window-banner")), "Save cancelled before billing. Your changes are still here.");
  assert.equal((byTestId("fw-dish-count", row("zz-k1")!) as HTMLInputElement).value, "3", "the typing kept");
  await press("beo-window-save");
  await waitFor("asked again", () => !!byTestId("beo-window-question"));
  await press("beo-window-question-yes");
  await waitFor("closed", () => !foodWindow());
  assert.equal(foodSaves().length, 1);
  assert.equal(((foodSaves()[0]!.body as { kids: { lines: Array<{ quantity: number }> } }).kids.lines[0]!).quantity, 3);
  assert.deepEqual(confirmed, [], "asked in the window, not by the browser");
});

await check("4. the adults' food (D6): a new party reads \"not chosen yet\"; Own starts empty, never the kids' dishes; Same as kids sends no dish", async () => {
  reset({ steps: null, plan: { ...freshPlan(), menus: { kids: [margherita, choice, fries], kidsFoodTime: "14:45" } } });
  await mountRecord();
  await openFoodWindow();
  assert.equal(byTestId("fw-adults")!.getAttribute("data-mode"), "unset");
  assert.equal(byTestId("fw-adults-mode")!.querySelector('[aria-pressed="true"]'), null, "nothing chosen");
  assert.equal(textOf(byTestId("fw-adults-line")), "Not chosen yet: choose Own menu, Same as kids or No adults' food.");
  assert.ok(byTestId("fw-adults")!.querySelector('[aria-label="Needs attention"]'), "marked, never a block");
  await press("fw-adults-own");
  assert.equal(textOf(byTestId("fw-adults-empty")), "No dishes yet. The adults' menu starts empty: nothing is copied from the kids'.");
  assert.equal(allByTestId("fw-dish", byTestId("fw-adults")!).length, 0, "no kids' dish in the adults' menu");
  await press("beo-window-save");
  await waitFor("closed", () => !foodWindow());
  assert.deepEqual(foodSaves()[0]!.body, { version: V.food, adults: { mode: "own", lines: [] } });
  await openFoodWindow();
  await press("fw-adults-same");
  assert.equal(textOf(byTestId("fw-adults-line")), "Adults eat the kids' menu. Nothing is copied into a second list; the print says so in one line.");
  await press("beo-window-save");
  await waitFor("closed", () => !foodWindow());
  assert.deepEqual(foodSaves()[1]!.body, { version: "f".repeat(64), adults: { mode: "same" } });
});

await check("5. + Add a dish searches the POS menu: Enter never picks; a tap adds the POS's name, code and price; one not on the menu takes its typed price; a drink's \"Who drinks it\" waits for the owner", async () => {
  reset();
  await mountRecord();
  await openFoodWindow();
  await press("fw-add-adults");
  await type("fw-add-adults-search", "pad");
  await waitFor("the POS menu's matches", () => allByTestId("fw-add-match").length === 2);
  assert.deepEqual(allByTestId("fw-add-match").map((m) => m.getAttribute("data-code")), ["ZZ-PAD-2", "ZZ-PAD-3"], "the kitchen's dishes only, the best match first");
  const search = byTestId("fw-add-adults-search")!;
  await act(async () => { search.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  await settle(2);
  assert.equal(allByTestId("fw-dish", byTestId("fw-adults")!).length, 1, "Enter never picks");
  await click(allByTestId("fw-add-match")[0]!, "Pad See Ew");
  const adults = allByTestId("fw-dish", byTestId("fw-adults")!);
  assert.equal(adults.length, 2);
  assert.equal(dishWords(adults[1]!), "ZZ TEST Pad See Ew | Extra · ฿190 each on the POS");
  await press("fw-add-kids");
  await type("fw-add-kids-search", "ZZ TEST Birthday platter");
  await press("fw-add-kids-with-price");
  await press("fw-add-kids-typed");
  assert.equal(textOf(byTestId("fw-add-kids-box")!.querySelector('[role="alert"]')), "Type its price in baht.");
  await type("fw-add-kids-price", "450");
  await press("fw-add-kids-typed");
  const platter = allByTestId("fw-dish", byTestId("fw-kids")!).find((el) => textOf(el)?.includes("Birthday platter"))!;
  assert.match(textOf(byTestId("fw-dish-sub", platter))!, /^Extra · ฿450 each on the POS/);
  await press("fw-dish-open", platter);
  assert.equal((byTestId("fw-dish-price", platter) as HTMLInputElement).value, "450", "a dish not on the POS menu: its price is typed here");
  await press("fw-dish-open", row("zz-k1")!);
  assert.equal(byTestId("fw-dish-price", row("zz-k1")!), null, "a POS dish: no price box");
  assert.equal(textOf(byTestId("fw-dish-pos-price", row("zz-k1")!)), "From the POS menu: the POS charges its own price.");
  await press("fw-dish-open", row("zz-b1")!);
  await click(byTestId("fw-dish-audience", row("zz-b1")!)!.querySelectorAll("button")[1] as HTMLElement, "Kids");
  assert.match(textOf(row("zz-b1"))!, /If the owner agrees, this prints on the bar line\. Waiting for the owner's decision\./);
  await press("beo-window-save");
  await waitFor("closed", () => !foodWindow());
  const body = foodSaves()[0]!.body as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the body as sent
  assert.deepEqual(Object.keys(body).sort(), ["adults", "bar", "kids", "version"]);
  const added = body.adults.lines[1];
  assert.deepEqual([added.itemName, added.productCode, added.price, added.quantity, added.chargeApproved, added.source], ["ZZ TEST Pad See Ew", "ZZ-PAD-2", 190, 1, true, "additional"]);
  assert.equal(body.adults.mode, "own");
  const typed = body.kids.lines.at(-1);
  assert.deepEqual([typed.itemName, typed.productCode, typed.price], ["ZZ TEST Birthday platter", undefined, 450]);
  assert.equal(body.bar.items[0].audience, "kids");
});

await check("6. the allergy typed is sent alone as the one Allergies value; the POS that cannot say what is paid answers 503 and the window says it in the POS's words, the typing kept", async () => {
  reset();
  await mountRecord();
  await openFoodWindow();
  await type("fw-allergy", "One child allergic to peanuts\nSesame");
  await press("beo-window-save");
  await waitFor("closed", () => !foodWindow());
  assert.deepEqual(foodSaves()[0]!.body, { version: V.food, allergies: "One child allergic to peanuts\nSesame" });
  await openFoodWindow();
  await press("fw-dish-more", row("zz-k1")!);
  partAnswer = () => json({ code: "TILL_VERIFICATION_UNAVAILABLE", message: "The till could not verify paid items. Retry the price or quantity change when the till is available." }, 503);
  await press("beo-window-save");
  await waitFor("the refusal", () => !!byTestId("beo-window-banner"));
  assert.equal(textOf(byTestId("beo-window-banner")), "The POS could not verify paid items. Retry the price or quantity change when the POS is available. Nothing was saved; your changes are still here.");
  assert.equal((byTestId("fw-dish-count", row("zz-k1")!) as HTMLInputElement).value, "3", "the typing kept");
  assert.notEqual(dom.window.localStorage.getItem(DRAFT_KEY()), null, "and kept on the device");
  partAnswer = null;
  await press("beo-window-cancel");
  await press("beo-record-leave-discard");
  await waitFor("closed", () => !foodWindow());
});

await check("7. on a phone (D3): the allergy's pencil opens its own sheet, which sends { version, allergies } only; the kitchen notes' pencil opens theirs, which on a settled party asks today's additional-bill question first", async () => {
  reset({ phone: true });
  await mountRecord();
  await waitFor("the phone's overview", () => !!byTestId("beo-record-phone-home"));
  await press("beo-record-allergy-edit");
  await waitFor("the allergy's sheet", () => !!foodWindow());
  assert.equal(textOf(foodWindow()!.querySelector("h2")), "Edit the allergy");
  assert.equal(byTestId("fw-kitchen-notes"), null, "the allergy alone");
  assert.equal(byTestId("fw-kids"), null, "no menu on a phone");
  await type("fw-allergy", "Peanuts");
  await press("beo-window-save");
  await waitFor("closed", () => !foodWindow());
  assert.deepEqual(foodSaves()[0]!.body, { version: V.food, allergies: "Peanuts" });
  await waitFor("the toast", () => textOf(doc.querySelector(".br-toast")) === "Saved. The kitchen print and the Day-of view use it now.");
  await press("beo-record-part-food");
  await press("beo-record-kitchen-notes-edit");
  await waitFor("the kitchen notes' sheet", () => !!foodWindow());
  assert.equal(textOf(foodWindow()!.querySelector("h2")), "Edit the kitchen notes");
  assert.equal(byTestId("fw-allergy"), null);
  await type("fw-kitchen-notes", "No chilli");
  await press("beo-window-save");
  await waitFor("closed", () => !foodWindow());
  assert.deepEqual(foodSaves()[1]!.body, { version: "f".repeat(64), kitchenNotes: "No chilli" });
  // The review of the lane: the kitchen notes' Save writes the kitchen plan, and the route bills the
  // party's new priced lines after it (SCRUM-1001), so on a settled party with a priced line above
  // what the POS billed (raised elsewhere: 3 Margherita, 2 billed) the phone's sheet asks today's
  // question first, as the window does; the allergy alone bills nothing and is not asked.
  const plan = freshPlan();
  reset({ phone: true, till: "sale", plan: { ...plan, menus: { ...plan.menus, kids: [{ ...margherita, quantity: 3 }, choice, fries] } } });
  await mountRecord();
  await waitFor("the phone's overview", () => !!byTestId("beo-record-phone-home"));
  await waitFor("the POS's money read", () => asked.some((a) => a.path.endsWith("/till-billing")));
  await settle(4);
  await press("beo-record-allergy-edit");
  await waitFor("the allergy's sheet", () => !!foodWindow());
  await type("fw-allergy", "Peanuts");
  await press("beo-window-save");
  await waitFor("closed", () => !foodWindow());
  assert.deepEqual(foodSaves()[0]!.body, { version: V.food, allergies: "Peanuts" }, "the allergy alone: not asked");
  await press("beo-record-part-food");
  await press("beo-record-kitchen-notes-edit");
  await waitFor("the kitchen notes' sheet", () => !!foodWindow());
  await type("fw-kitchen-notes", "No chilli");
  await press("beo-window-save");
  await waitFor("the question", () => !!byTestId("beo-window-question"));
  assert.equal(textOf(byTestId("beo-window-question")!.querySelector(".br-win-banner-words")), "Save the BEO and bill newly added priced items to this same party if its main receipt is already paid? Included/free items stay included. The original receipt stays unchanged.");
  assert.equal(foodSaves().length, 1, "nothing sent before the answer");
  await press("beo-window-question-no");
  assert.equal(foodSaves().length, 1, "Cancel sends nothing");
  assert.equal((byTestId("fw-kitchen-notes") as HTMLTextAreaElement).value, "No chilli", "the typing kept");
  await press("beo-window-save");
  await waitFor("asked again", () => !!byTestId("beo-window-question"));
  await press("beo-window-question-yes");
  await waitFor("closed", () => !foodWindow());
  assert.deepEqual(foodSaves()[1]!.body, { version: "f".repeat(64), kitchenNotes: "No chilli" });
  phone = false;
});

await check("8. the set menu's open choice is chosen here as the family's link writes it; ⋯ holds No food for this party and the slips time; setup's tasks and our cake's count go in the same one Save", async () => {
  reset();
  await mountRecord();
  await openFoodWindow();
  await type("fw-open-choice-pick", "ZZ TEST Margherita");
  assert.equal(byTestId("fw-open-choice"), null, "the choice made");
  const chosen = allByTestId("fw-dish", byTestId("fw-kids")!).map((el) => dishWords(el));
  assert.ok(chosen.includes("ZZ TEST Margherita | In the set · Pizza 2"), chosen.join("; "));
  await press("fw-task-on");
  await type("fw-task-words", "ZZ TEST table cloths");
  await press("fw-task-add");
  await click(byTestId("fw-cake-mode")!.querySelectorAll("button")[1] as HTMLElement, "Our cake");
  await type("fw-cake-qty", "2");
  await press("fw-options");
  await type("fw-slips", "10:30");
  await act(async () => { (byTestId("fw-no-food") as HTMLInputElement).click(); });
  await settle(2);
  assert.ok(byTestId("fw-food-off"), "the kitchen's part says it is off; the dishes are kept");
  assert.equal(byTestId("fw-kids"), null);
  await press("fw-food-on");
  assert.ok(byTestId("fw-kids"), "back on: the dishes as they were");
  await act(async () => { (byTestId("fw-no-food") as HTMLInputElement).click(); });
  await settle(2);
  await press("beo-window-save");
  await waitFor("closed", () => !foodWindow());
  const body = foodSaves()[0]!.body as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- the body as sent
  assert.deepEqual(Object.keys(body).sort(), ["cake", "foodRequired", "kids", "setup", "slipsTime", "version"]);
  assert.equal(body.foodRequired, false);
  assert.equal(body.slipsTime, "10:30");
  assert.deepEqual(body.cake, { mode: "INTERNAL", quantity: 2 });
  assert.deepEqual(body.setup.tasks.map((t: { itemLabel: string }) => t.itemLabel), ["Balloon arch", "ZZ TEST table cloths"]);
  const made = body.kids.lines.at(-1);
  assert.deepEqual([made.itemName, made.groupId, made.notes, made.source, made.included, made.price], ["ZZ TEST Margherita", "g-pizza-2", "(Pizza 2)", "set_menu", true, 0]);
  assert.deepEqual(body.kids.lines.slice(0, 3), [margherita, choice, fries], "the other dishes as they were");
});

await unmount();
console.log(`beo-food-window-ui.check: ${checks} checks passed`);
process.exit(checks === 8 ? 0 : 1);
